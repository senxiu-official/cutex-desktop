// 置顶 for message popouts through DeskShell (main/deskShell.ts setOnTop / onTopState), on fake windows: the IPC answer, the
// state event and the remembered choice follow what the window actually took; only popouts have a pin; the next popout
// opens pinned at once (no wait for a focus); Linux Wayland offers no pin (no onTop in the state, every request refused).
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ saved: [] as boolean[], lastOnTop: false }));

vi.mock("electron", () => ({
  app: { on: vi.fn() },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false },
  screen: {
    on: vi.fn(),
    getAllDisplays: () => [{ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getPrimaryDisplay: () => ({ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getDisplayMatching: () => ({ id: 1 }),
  },
  shell: { openExternal: vi.fn() },
}));
vi.mock("../src/main/windowState", () => ({
  forgetDeskBounds: vi.fn(),
  initialDeskBounds: () => ({ bounds: { x: 0, y: 0, width: 800, height: 600 }, maximized: false }),
  lastPopoutState: () => null,
  lastPopoutOnTop: () => fx.lastOnTop,
  savePopoutOnTop: (on: boolean) => fx.saved.push(on),
  settleRestoredBounds: vi.fn(),
  trackWindowState: vi.fn(),
  workAreas: () => [{ x: 0, y: 0, width: 1920, height: 1080 }],
}));

const MAIN = 7;

class FakeContents extends EventEmitter {
  constructor(readonly id: number) {
    super();
  }
  setWindowOpenHandler = vi.fn();
  setZoomFactor = vi.fn();
  setBackgroundThrottling = vi.fn();
  isDestroyed = () => false;
}
class FakeWindow extends EventEmitter {
  readonly webContents: FakeContents;
  top = false;
  refuses = false;
  shown = false;
  constructor(id: number) {
    super();
    this.webContents = new FakeContents(id);
  }
  isDestroyed = () => false;
  destroy = vi.fn();
  isVisible = () => true;
  isMinimized = () => false;
  isMaximized = () => false;
  isFullScreen = () => false;
  setBounds = vi.fn();
  maximize = vi.fn();
  show = () => void (this.shown = true);
  setAlwaysOnTop = (on: boolean) => void (this.refuses || (this.top = on));
  isAlwaysOnTop = () => this.top;
}

async function setup(kind: "popout" | "desk" = "popout", onTopSupported = true) {
  const { DeskShell } = await import("../src/main/deskShell");
  const emit = vi.fn();
  const shell = new DeskShell({
    mainWindow: () => null,
    icon: () => ({}) as never,
    background: () => "#000",
    ownsFrameUrl: () => false,
    releaseFrames: vi.fn(),
    emit,
    contextMenu: vi.fn(),
    created: vi.fn(),
    enabled: () => true,
    // Explicit: never the host's platform or session (main/popoutOnTop popoutOnTopSupported has its own table).
    onTopSupported,
  });
  const ticket = shell.registry.issue(MAIN, undefined, kind)!;
  shell.registry.admit({ url: "about:blank", frameName: ticket.name, openerId: MAIN });
  const win = new FakeWindow(30);
  shell.adopt(new FakeWindow(MAIN) as never, win as never, ticket.name);
  const states = () => emit.mock.calls.map(([e]) => e).filter((e) => e.kind === "state");
  return { shell, win, deskId: ticket.deskId, states };
}

afterEach(() => {
  fx.saved = [];
  fx.lastOnTop = false;
  vi.resetModules();
});

describe("DeskShell 置顶", () => {
  it("taken: true, the state says so, the choice is remembered", async () => {
    const s = await setup();
    expect(s.shell.setOnTop(MAIN, s.deskId, true)).toBe(true);
    expect(s.win.top).toBe(true);
    expect(s.states().at(-1)).toMatchObject({ deskId: s.deskId, onTop: true });
    expect(fx.saved).toEqual([true]);
    expect(s.shell.onTopState(s.win as never)).toEqual({ onTop: true });
  });

  it("refused by the window: false, the state says not pinned, nothing remembered", async () => {
    const s = await setup();
    s.win.refuses = true;
    expect(s.shell.setOnTop(MAIN, s.deskId, true)).toBe(false);
    expect(s.states().at(-1)).toMatchObject({ deskId: s.deskId, onTop: false });
    expect(fx.saved).toEqual([]);
  });

  it("only a popout this window opened: a desk, another opener or a bad id is refused", async () => {
    const desk = await setup("desk");
    expect(desk.shell.setOnTop(MAIN, desk.deskId, true)).toBe(false);
    const s = await setup();
    expect(s.shell.setOnTop(99, s.deskId, true)).toBe(false);
    expect(s.shell.setOnTop(MAIN, "p-not-an-id", true)).toBe(false);
    expect(s.win.top).toBe(false);
  });

  it("the last popout was pinned: this one is pinned as it shows, without waiting for a focus", async () => {
    fx.lastOnTop = true;
    const s = await setup();
    s.win.emit("ready-to-show");
    expect([s.win.shown, s.win.top]).toEqual([true, true]);
    expect(s.states().at(-1)).toMatchObject({ onTop: true });
  });

  it("native Wayland (not supported): no pin (no onTop in the state), every request refused, nothing pinned on open", async () => {
    fx.lastOnTop = true;
    const s = await setup("popout", false);
    s.win.emit("ready-to-show");
    expect(s.win.top).toBe(false);
    expect(s.shell.onTopState(s.win as never)).toEqual({});
    expect(s.shell.setOnTop(MAIN, s.deskId, true)).toBe(false);
    expect(s.states().every((e) => !("onTop" in e))).toBe(true);
    expect(fx.saved).toEqual([]);
  });

  it("asked for while a dialog is open: accepted, not saved yet; confirmed when it closes (saved, state true)", async () => {
    const s = await setup();
    s.shell.onTop.enter();
    expect(s.shell.setOnTop(MAIN, s.deskId, true)).toBe(true);
    expect([s.win.top, fx.saved]).toEqual([false, []]);
    s.shell.onTop.leave();
    expect([s.win.top, fx.saved]).toEqual([true, [true]]);
    expect(s.states().at(-1)).toMatchObject({ deskId: s.deskId, onTop: true });
  });

  it("asked for while a dialog is open and refused when it closes: not saved, the state says not pinned", async () => {
    const s = await setup();
    s.win.refuses = true;
    s.shell.onTop.enter();
    expect(s.shell.setOnTop(MAIN, s.deskId, true)).toBe(true);
    s.shell.onTop.leave();
    expect(fx.saved).toEqual([]);
    expect(s.states().at(-1)).toMatchObject({ deskId: s.deskId, onTop: false });
    expect(s.shell.onTopState(s.win as never)).toEqual({ onTop: false });
  });

  it("pinned, then not back on top after a dialog: the state says not pinned; the saved choice stays the owner's", async () => {
    const s = await setup();
    s.shell.setOnTop(MAIN, s.deskId, true);
    s.shell.onTop.enter();
    s.win.refuses = true;
    s.shell.onTop.leave();
    expect(s.states().at(-1)).toMatchObject({ onTop: false });
    expect(fx.saved).toEqual([true]);
  });

  it("a read-back that throws while the popout opens pinned does not escape the show", async () => {
    fx.lastOnTop = true;
    const s = await setup();
    s.win.isAlwaysOnTop = () => {
      throw new Error("gone");
    };
    expect(() => s.win.emit("ready-to-show")).not.toThrow();
    expect(s.win.shown).toBe(true);
    expect(s.states().at(-1)).toMatchObject({ onTop: false });
  });
});
