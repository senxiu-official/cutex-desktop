// 置顶 for message popouts (owner 2026-12-14), main side: main/popoutOnTop.ts pins with the 项目看板's level ("floating"),
// reports whether the window took it, keeps the owner alert in front, steps down while a native dialog is open
// (installDialogYield) — all of that best effort, never in the dialog's way — and is not offered where windows cannot be
// kept on top (Linux Wayland). The next popout opens pinned (shared/windowBounds popoutOnTop). DeskShell: popoutOnTopShell.
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { installDialogYield, PopoutOnTop, popoutOnTopSupported } from "../src/main/popoutOnTop";
import { parseWindowStates } from "../src/shared/windowBounds";

class FakeWin extends EventEmitter {
  top = false;
  level: string | null = null;
  raised = 0;
  visible = true;
  destroyed = false;
  /** The OS refuses: setAlwaysOnTop leaves it as it was. */
  refuses = false;
  /** setAlwaysOnTop throws (a window going away mid-call). */
  throws = false;
  moveTopThrows = false;
  setAlwaysOnTop(on: boolean, level?: string) {
    if (this.throws) throw new Error("gone");
    if (this.refuses) return;
    this.top = on;
    this.level = on ? (level ?? "floating") : null;
  }
  isAlwaysOnTop = () => this.top;
  moveTop() {
    if (this.moveTopThrows) throw new Error("no");
    this.raised++;
  }
  isVisible = () => this.visible;
  isDestroyed = () => this.destroyed;
}

function setup(supported = true) {
  const alert = new FakeWin();
  const onTop = new PopoutOnTop({ above: () => [alert as never], supported });
  return { onTop, alert };
}

describe("popoutOnTopSupported: the window backend Electron runs with, not the session alone", () => {
  const linux = (ozonePlatform: string, env: Record<string, string | undefined>) => popoutOnTopSupported({ platform: "linux", ozonePlatform, env });
  it.each([
    ["Windows / macOS", () => popoutOnTopSupported({ platform: "win32", ozonePlatform: "", env: { WAYLAND_DISPLAY: "wayland-0" } }) && popoutOnTopSupported({ platform: "darwin", ozonePlatform: "", env: {} }), true],
    ["X11 session, no Wayland", () => linux("", { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" }), true],
    ["Wayland session (auto)", () => linux("", { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" }), false],
    ["Wayland session, --ozone-platform=auto", () => linux("auto", { WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" }), false],
    ["Wayland session, --ozone-platform=x11 (XWayland)", () => linux("x11", { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0", DISPLAY: ":0" }), true],
    ["X11 session with a nested WAYLAND_DISPLAY, --ozone-platform=x11", () => linux("X11", { XDG_SESSION_TYPE: "x11", WAYLAND_DISPLAY: "wayland-1", DISPLAY: ":0" }), true],
    ["the removed ELECTRON_OZONE_PLATFORM_HINT=x11 left over, default switch", () => linux("", { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-0", ELECTRON_OZONE_PLATFORM_HINT: "x11", DISPLAY: ":0" }), false],
    ["the removed hint left over, --ozone-platform=wayland", () => linux("wayland", { XDG_SESSION_TYPE: "x11", ELECTRON_OZONE_PLATFORM_HINT: "x11", DISPLAY: ":0" }), false],
    ["unsure: another backend", () => linux("headless", { DISPLAY: ":0" }), false],
    ["unsure: no display at all", () => linux("", {}), false],
  ])("%s", (_name, run, expected) => {
    expect(run()).toBe(expected);
  });
});

describe("PopoutOnTop", () => {
  it("pins at the 项目看板's level and unpins; the owner alert comes up again over a pinned popout", () => {
    const { onTop, alert } = setup();
    const popout = new FakeWin();
    expect(onTop.set(popout as never, true)).toBe("done");
    expect([popout.top, popout.level, onTop.isOnTop(popout as never)]).toEqual([true, "floating", true]);
    expect(alert.raised).toBe(1);
    onTop.focused(popout as never);
    expect(alert.raised).toBe(2);
    expect(onTop.set(popout as never, false)).toBe("done");
    expect([popout.top, onTop.isOnTop(popout as never)]).toEqual([false, false]);
    onTop.focused(popout as never);
    expect(alert.raised).toBe(2);
  });

  it("says so when the window did not take it (or is gone): not recorded as pinned", () => {
    const { onTop } = setup();
    const refuses = Object.assign(new FakeWin(), { refuses: true });
    expect(onTop.set(refuses as never, true)).toBe("failed");
    expect(onTop.isOnTop(refuses as never)).toBe(false);
    const throws = Object.assign(new FakeWin(), { throws: true });
    expect(onTop.set(throws as never, true)).toBe("failed");
    const gone = Object.assign(new FakeWin(), { destroyed: true });
    expect(onTop.set(gone as never, true)).toBe("failed");
  });

  it("not offered where windows cannot be kept on top (Linux Wayland): nothing is touched", () => {
    const { onTop } = setup(false);
    const popout = new FakeWin();
    expect(onTop.supported).toBe(false);
    expect(onTop.set(popout as never, true)).toBe("failed");
    expect([popout.top, onTop.isOnTop(popout as never)]).toEqual([false, false]);
  });

  it("one closed listener per window however often it is pinned; a closed popout is forgotten", () => {
    const { onTop } = setup();
    const popout = new FakeWin();
    for (let i = 0; i < 15; i++) {
      onTop.set(popout as never, true);
      onTop.set(popout as never, false);
    }
    onTop.set(popout as never, true);
    expect(popout.listenerCount("closed")).toBe(1);
    popout.emit("closed");
    expect(onTop.isOnTop(popout as never)).toBe(false);
  });

  it("a hidden alert is left alone; an alert that fails to come up does not stop the pin", () => {
    const { onTop, alert } = setup();
    alert.visible = false;
    onTop.set(new FakeWin() as never, true);
    expect(alert.raised).toBe(0);
    alert.visible = true;
    alert.moveTopThrows = true;
    const popout = new FakeWin();
    expect(onTop.set(popout as never, true)).toBe("done");
    expect(popout.top).toBe(true);
  });

  it("steps down while native dialogs are open (nested) and goes back on top after the last", () => {
    const { onTop, alert } = setup();
    const a = new FakeWin();
    const b = new FakeWin();
    onTop.set(a as never, true);
    onTop.enter();
    onTop.enter();
    expect(a.top).toBe(false);
    // Pinned while a dialog is open: on top only once it closes.
    expect(onTop.set(b as never, true)).toBe("pending");
    expect(b.top).toBe(false);
    onTop.leave();
    expect([a.top, b.top]).toEqual([false, false]);
    const raised = alert.raised;
    onTop.leave();
    expect([a.top, a.level, b.top]).toEqual([true, "floating", true]);
    expect(alert.raised).toBe(raised + 1);
    onTop.leave(); // unbalanced: nothing
    expect(a.top).toBe(true);
  });

  it("a pin asked for during a dialog waits: confirmed by read-back when the last dialog closes, or refused", () => {
    const settled: [FakeWin, boolean, boolean][] = [];
    const onTop = new PopoutOnTop({ above: () => [], supported: true, settled: (w, on, requested) => settled.push([w as never, on, requested]) });
    const takes = new FakeWin();
    const refuses = Object.assign(new FakeWin(), { refuses: true });
    onTop.enter();
    expect(onTop.set(takes as never, true)).toBe("pending");
    expect(onTop.set(refuses as never, true)).toBe("pending");
    // The owner's choice while waiting (the pin shows it), nothing touched yet.
    expect([onTop.isOnTop(takes as never), takes.top]).toEqual([true, false]);
    onTop.leave();
    expect(settled).toEqual([[takes, true, true], [refuses, false, true]]);
    expect([onTop.isOnTop(takes as never), takes.top, onTop.isOnTop(refuses as never), refuses.top]).toEqual([true, true, false, false]);
  });

  it("waiting pins cancelled or closed before the dialog closes are dropped", () => {
    const settled: unknown[] = [];
    const onTop = new PopoutOnTop({ above: () => [], supported: true, settled: (...a) => settled.push(a) });
    const cancelled = new FakeWin();
    const closed = new FakeWin();
    onTop.enter();
    onTop.set(cancelled as never, true);
    expect(onTop.set(cancelled as never, false)).toBe("done");
    onTop.set(closed as never, true);
    closed.emit("closed");
    onTop.leave();
    expect(settled).toEqual([]);
    expect([cancelled.top, closed.top, onTop.isOnTop(cancelled as never), onTop.isOnTop(closed as never)]).toEqual([false, false, false, false]);
  });

  it("a pinned window that does not go back up after the dialog is reported unpinned (not a request)", () => {
    const settled: [FakeWin, boolean, boolean][] = [];
    const onTop = new PopoutOnTop({ above: () => [], supported: true, settled: (w, on, requested) => settled.push([w as never, on, requested]) });
    const fine = new FakeWin();
    const stuck = new FakeWin();
    onTop.set(fine as never, true);
    onTop.set(stuck as never, true);
    onTop.enter();
    stuck.refuses = true;
    onTop.leave();
    expect(settled).toEqual([[stuck, false, false]]);
    expect([onTop.isOnTop(fine as never), fine.top, onTop.isOnTop(stuck as never)]).toEqual([true, true, false]);
  });

  it("a read-back that throws counts as not taken and never escapes", () => {
    const { onTop } = setup();
    const win = new FakeWin();
    win.isAlwaysOnTop = () => {
      throw new Error("gone");
    };
    expect(() => onTop.set(win as never, true)).not.toThrow();
    expect(onTop.set(win as never, true)).toBe("failed");
    expect(onTop.isOnTop(win as never)).toBe(false);
  });

  it("a window that fails to step down or back up is skipped: the others follow and the count stays paired", () => {
    const { onTop } = setup();
    const bad = new FakeWin();
    const good = new FakeWin();
    onTop.set(bad as never, true);
    onTop.set(good as never, true);
    bad.throws = true;
    expect(() => onTop.enter()).not.toThrow();
    expect(good.top).toBe(false);
    expect(() => onTop.leave()).not.toThrow();
    expect(good.top).toBe(true);
    // Paired: the next dialog steps down again and the next pin goes on top at once.
    onTop.enter();
    expect(good.top).toBe(false);
    onTop.leave();
    const late = new FakeWin();
    onTop.set(late as never, true);
    expect(late.top).toBe(true);
  });
});

describe("installDialogYield", () => {
  const dialog = () => ({
    showMessageBox: vi.fn(async (_o: unknown) => ({ response: 2 })),
    showOpenDialog: vi.fn(async (_o: unknown) => {
      throw new Error("open failed");
    }),
    showSaveDialog: vi.fn(async (_o: unknown) => ({ canceled: true })),
    showMessageBoxSync: vi.fn((_o: unknown) => 1),
    showOpenDialogSync: vi.fn((_o: unknown) => ["a"]),
    showSaveDialogSync: vi.fn((_o: unknown) => {
      throw new Error("save failed");
    }),
    showErrorBox: vi.fn((_t: string, _c: string) => undefined),
  });

  it("wraps the async and sync dialogs: down while open, up after (also when one fails)", async () => {
    const log: string[] = [];
    let release!: (v: { response: number }) => void;
    const d = { ...dialog(), showMessageBox: vi.fn((_o: unknown) => new Promise<{ response: number }>((r) => (release = r))) };
    installDialogYield(d as never, { enter: () => log.push("enter"), leave: () => log.push("leave") });
    const box = d.showMessageBox({ message: "x" });
    expect(log).toEqual(["enter"]);
    release({ response: 0 });
    expect(await box).toEqual({ response: 0 });
    expect(log).toEqual(["enter", "leave"]);
    await expect(d.showOpenDialog({})).rejects.toThrow("open failed");
    expect(d.showMessageBoxSync({})).toBe(1);
    expect(() => d.showSaveDialogSync({})).toThrow("save failed");
    expect(log).toEqual(["enter", "leave", "enter", "leave", "enter", "leave", "enter", "leave"]);
  });

  it("the stepping failing never blocks a dialog nor changes its result or error; each dialog runs once", async () => {
    const d = dialog();
    const originals = { ...d };
    installDialogYield(d as never, {
      enter: () => {
        throw new Error("enter broke");
      },
      leave: () => {
        throw new Error("leave broke");
      },
    });
    expect(await d.showMessageBox({ a: 1 })).toEqual({ response: 2 });
    await expect(d.showOpenDialog({})).rejects.toThrow("open failed");
    expect(await d.showSaveDialog({})).toEqual({ canceled: true });
    expect(d.showMessageBoxSync({})).toBe(1);
    expect(d.showOpenDialogSync({})).toEqual(["a"]);
    expect(() => d.showSaveDialogSync({})).toThrow("save failed");
    d.showErrorBox("t", "c");
    for (const name of Object.keys(originals) as (keyof typeof originals)[]) expect(originals[name]).toHaveBeenCalledTimes(1);
    expect(originals.showMessageBox).toHaveBeenCalledWith({ a: 1 });
    expect(originals.showErrorBox).toHaveBeenCalledWith("t", "c");
  });

  it("with the real PopoutOnTop and a window that throws, the dialog still opens and the count returns to zero", async () => {
    const { onTop } = setup();
    const bad = new FakeWin();
    const good = new FakeWin();
    onTop.set(bad as never, true);
    onTop.set(good as never, true);
    bad.throws = true;
    const d = dialog();
    installDialogYield(d as never, onTop);
    expect(await d.showSaveDialog({})).toEqual({ canceled: true });
    expect(good.top).toBe(true);
    onTop.enter();
    expect(good.top).toBe(false);
    onTop.leave();
    expect(good.top).toBe(true);
  });
});

describe("the next popout opens pinned (window-state.json popoutOnTop)", () => {
  it("only a literal true counts; absent stays absent", () => {
    const state = { bounds: { x: 0, y: 0, width: 560, height: 640 }, maximized: false };
    expect(parseWindowStates({ main: null, desks: {}, popout: state, popoutOnTop: true })).toEqual({ main: null, desks: {}, popout: state, popoutOnTop: true });
    expect(parseWindowStates({ main: null, desks: {}, popoutOnTop: "yes" })).toEqual({ main: null, desks: {} });
    expect(parseWindowStates({ main: null, desks: {} })).toEqual({ main: null, desks: {} });
  });
});
