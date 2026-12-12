import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 演讲者页 (docs/design/presenter-view.md «The deck's own presenter page»; owner 2026-12-03): a deck that names its own
// presenter page (`<link rel="presenter-page">`, same origin) or asks for the audience only (`<meta name="cutex-presenter"
// content="audience-only">`) keeps its tab; a second page of the deck is the audience window, placed full screen on another
// display without taking focus.
const electron = vi.hoisted(() => ({ displays: [] as any[], primary: 0, screen: null as any }));
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  const screen = Object.assign(new EventEmitter(), {
    getAllDisplays: () => electron.displays,
    getPrimaryDisplay: () => electron.displays.find(d => d.id === electron.primary) ?? electron.displays[0],
    getDisplayMatching: (b: { x: number; y: number }) => electron.displays.find(d => b.x >= d.bounds.x && b.x < d.bounds.x + d.bounds.width) ?? electron.displays[0],
  });
  electron.screen = screen;
  return { screen, BrowserWindow: class {}, app: {}, ipcMain: { handle: () => {} } };
});
import { hashScript, presenterLinks, PRESENTER_LINKS_SCRIPT, PRESENTER_PROBE_SCRIPT, restorableHash } from "../src/main/presenter/audience";
import { FULL_SCREEN_SETTLE_MS, PagePresentation, singleDisplayBounds, singleDisplayPresenterBounds, type PageAudience } from "../src/main/presenter/page";
import { mergeDeck, parsePageSlides } from "../src/shared/presenter";
import { PRESENTER_PROBE_WINDOW_MS } from "../src/main/browser/install";

const display = (id: number, x: number) => ({ id, label: `D${id}`, size: { width: 1920, height: 1080 }, bounds: { x, y: 0, width: 1920, height: 1080 }, workArea: { x, y: 0, width: 1920, height: 1040 } });

describe("the deck's presenter hints", () => {
  const DECK = "http://127.0.0.1:4100/index.html#p7";
  it("a presenter page only on the deck's own http(s) origin, never the deck itself or one with credentials", () => {
    expect(presenterLinks({ page: "http://127.0.0.1:4100/presenter.html", audienceOnly: false }, DECK)).toEqual({ page: "http://127.0.0.1:4100/presenter.html", audienceOnly: false, inTab: false });
    expect(presenterLinks({ page: "http://127.0.0.1:4101/presenter.html" }, DECK).page).toBeNull();
    expect(presenterLinks({ page: "https://evil.example/presenter.html" }, DECK).page).toBeNull();
    expect(presenterLinks({ page: "http://u:p@127.0.0.1:4100/presenter.html" }, DECK).page).toBeNull();
    expect(presenterLinks({ page: "http://127.0.0.1:4100/index.html#other" }, DECK).page).toBeNull();
    expect(presenterLinks({ page: "javascript:alert(1)" }, DECK).page).toBeNull();
    expect(presenterLinks({ page: "x".repeat(2001) }, DECK).page).toBeNull();
    expect(presenterLinks("nonsense", DECK)).toEqual({ page: null, audienceOnly: false, inTab: false });
  });
  it("audience only: the meta hint (a presenter page wins when both are there)", () => {
    expect(presenterLinks({ page: null, audienceOnly: true }, DECK)).toEqual({ page: null, audienceOnly: true, inTab: false });
    expect(presenterLinks({ page: "http://127.0.0.1:4100/p.html", audienceOnly: true }, DECK)).toEqual({ page: "http://127.0.0.1:4100/p.html", audienceOnly: false, inTab: false });
    // R10: own window by default; `page-in-tab` keeps the presenter page in the deck tab (only with a page).
    expect(presenterLinks({ page: "http://127.0.0.1:4100/p.html", inTab: true }, DECK)).toEqual({ page: "http://127.0.0.1:4100/p.html", audienceOnly: false, inTab: true });
    expect(presenterLinks({ page: null, inTab: true }, DECK).inTab).toBe(false);
    expect(presenterLinks({ audienceOnly: "yes" }, DECK).audienceOnly).toBe(false);
  });
  it("the fixed scripts read the link (resolved) and the meta; the probe accepts either without progressReview", () => {
    const doc = (link: string | null, meta: string | null) => ({
      querySelector: (sel: string) => sel.startsWith("link") ? (link === null ? null : { href: new URL(link, "http://127.0.0.1:4100/talk/").href })
        : sel.startsWith("meta") ? (meta === null || (sel.includes("[content=") && meta !== "audience-only") ? null : { content: meta }) : null,
    });
    const run = (script: string, d: unknown, window: unknown = {}) => runInNewContext(script, { document: d, window });
    expect(run(PRESENTER_LINKS_SCRIPT, doc("presenter.html", null))).toEqual({ page: "http://127.0.0.1:4100/talk/presenter.html", audienceOnly: false, inTab: false });
    expect(run(PRESENTER_LINKS_SCRIPT, doc(null, " Audience-Only "))).toEqual({ page: null, audienceOnly: true, inTab: false });
    expect(run(PRESENTER_LINKS_SCRIPT, doc("presenter.html", "page-in-tab"))).toEqual({ page: "http://127.0.0.1:4100/talk/presenter.html", audienceOnly: false, inTab: true });
    expect(run(PRESENTER_LINKS_SCRIPT, doc(null, null))).toEqual({ page: null, audienceOnly: false, inTab: false });
    expect(run(PRESENTER_PROBE_SCRIPT, doc("presenter.html", null))).toBe(true);
    expect(run(PRESENTER_PROBE_SCRIPT, doc(null, "audience-only"))).toBe(true);
    expect(run(PRESENTER_PROBE_SCRIPT, doc(null, null))).toBe(false);
    expect(PRESENTER_PROBE_SCRIPT).toContain('link[rel~="presenter-page" i][href]');
  });
  it("the #fragment survives: kept short, without controls, and set as JSON (never spliced as code)", () => {
    expect(restorableHash("http://h/x#p7/panel=a")).toBe("#p7/panel=a");
    expect(restorableHash("http://h/x#")).toBeNull();
    expect(restorableHash("http://h/x")).toBeNull();
    expect(restorableHash(`http://h/x#${"a".repeat(2000)}`)).toBeNull();
    const evil = `#"); fetch("//evil"); ("`;
    expect(hashScript(evil)).toContain(`location.hash = ${JSON.stringify(evil)}`);
    const location = { hash: "" };
    expect(runInNewContext(hashScript("#p7"), { location })).toBe(true);
    expect(location.hash).toBe("#p7");
  });
  it("deck detection keeps trying for 10 s after a load", () => {
    expect(PRESENTER_PROBE_WINDOW_MS).toBe(10_000);
  });
});

describe("the browser module (source contract)", () => {
  const source = readFileSync(join(__dirname, "../src/main/browser/install.ts"), "utf8");
  it("a page's own full-screen request in main's audience / background window never touches the app window", () => {
    expect(source).toMatch(/enter-html-full-screen", \(\) => \{\s+if \(carriers\.get\(record\.guestId\)\?\.guest === guest \|\| nativeAudiences\.has\(record\.guestId\)\) return;/);
  });
  it("the audience page's record is never one of the app's tabs: no events, no list entry, no claims", () => {
    expect(source).toContain("if (disposed || owner.isDestroyed() || audienceRecords.has(record.guestId)) return;");
    expect(source).toContain("registry.list(hostId).filter(record => !audienceRecords.has(record.guestId))");
    expect(source).toMatch(/function claimTab\(record: BrowserGuestRecord\): BrowserClaimTab \| null \{\n\s+if \(audienceRecords\.has\(record\.guestId\)\) return null;/);
  });
  it("the audience page runs in the deck tab's own identity (main's registry, same partition)", () => {
    expect(source).toContain('registry.ensure(record.hostId, `${kind}:${randomUUID()}`, "owner", record.identityId)');
    expect(source).toContain('audience = await openPage("presenter-audience");');
    expect(source).toContain('if (ownWindow) own = await openPage("presenter-page");');
  });
});

describe("page labels (R9)", () => {
  it("the deck's `page` label is the number the presenter reads; the index otherwise", () => {
    const page = parsePageSlides([{ id: "a", title: "A", page: 7 }, { id: "b", title: "B", page: "13a" }, { id: "c", title: "C" }, { id: "d", page: "x".repeat(13) }]);
    const deck = mergeDeck(["a", "b", "c", "d"], page, null);
    expect(deck.slides.map(s => [s.index, s.label])).toEqual([[1, "7"], [2, "13a"], [3, "3"], [4, "4"]]);
  });
});

// ---------- the audience window's placement ----------

function fakeWindow(x = 0) {
  const win: any = {
    bounds: { x, y: 0, width: 1280, height: 720 }, full: false, visible: false, destroyed: false, listeners: new Map<string, () => void>(),
    isDestroyed: () => win.destroyed, isFullScreen: () => win.full, isVisible: () => win.visible,
    setFullScreen: vi.fn((on: boolean) => { win.full = on; if (on) win.listeners.get("enter-full-screen")?.(); }),
    setBounds: vi.fn((b: any) => { win.bounds = b; }), getBounds: () => win.bounds,
    show: vi.fn(() => { win.visible = true; win.focused = true; }), showInactive: vi.fn(() => { win.visible = true; }), hide: vi.fn(() => { win.visible = false; }),
    focus: vi.fn(), once: (event: string, fn: () => void) => { win.listeners.set(event, fn); }, webContents: { focus: vi.fn() },
  };
  return win;
}
function audience(over: Partial<PageAudience> = {}, own = false) {
  const audienceWin = fakeWindow(), appWin = fakeWindow(100), ownWin = own ? fakeWindow(200) : null;
  let gone: (() => void) | null = null;
  const handle = {
    window: () => audienceWin, presenter: () => appWin, focusPresenterPage: vi.fn(), ...(ownWin ? { presenterWindow: () => ownWin } : {}),
    onGone: (fn: () => void) => { gone = fn; return () => { gone = null; }; }, changed: vi.fn(), end: vi.fn(), ...over,
  };
  return { handle, audienceWin, appWin, ownWin, gone: () => gone?.() };
}

describe("placing the audience window", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); electron.screen.removeAllListeners(); });

  it("two displays: full screen on the other one, shown without focus; the app window keeps focus and the presenter page the keys", () => {
    electron.displays = [display(1, 0), display(2, 1920)];
    const a = audience();
    const onEnd = vi.fn();
    const show = new PagePresentation(a.handle, onEnd);
    expect(a.audienceWin.setBounds).toHaveBeenCalledWith(display(2, 1920).workArea);
    expect(a.audienceWin.showInactive).toHaveBeenCalled();
    expect(a.audienceWin.show).not.toHaveBeenCalled();
    expect(a.audienceWin.setFullScreen).toHaveBeenLastCalledWith(true);
    expect(a.appWin.focus).toHaveBeenCalled();
    expect(a.handle.focusPresenterPage).toHaveBeenCalled();
    // The app window's own full-screen state is never touched.
    expect(a.appWin.setFullScreen).not.toHaveBeenCalled();
    a.appWin.focus.mockClear();
    vi.advanceTimersByTime(700);
    expect(a.appWin.focus).toHaveBeenCalledTimes(1);
    expect(show.state()).toEqual({ displayLost: false, single: false });
  });
  it("one display: at the bottom right, never over the whole presenter page, not full screen", () => {
    electron.displays = [display(1, 0)];
    const a = audience();
    new PagePresentation(a.handle, vi.fn());
    const b = a.audienceWin.bounds, area = display(1, 0).workArea;
    expect(b).toEqual(singleDisplayBounds(area));
    expect(b.width).toBeLessThan(area.width / 2);
    expect(b.x + b.width).toBe(area.x + area.width);
    expect(b.y + b.height).toBe(area.y + area.height);
    expect(a.audienceWin.setFullScreen).not.toHaveBeenCalledWith(true);
    expect(a.audienceWin.showInactive).toHaveBeenCalled();
  });
  it("the projector goes away: the audience hides and waits; 「重新放置」 shows it again", () => {
    electron.displays = [display(1, 0), display(2, 1920)];
    const a = audience();
    const show = new PagePresentation(a.handle, vi.fn());
    electron.displays = [display(1, 0)];
    electron.screen.emit("display-removed");
    expect(a.audienceWin.hide).toHaveBeenCalled();
    expect(a.audienceWin.full).toBe(false);
    expect(a.handle.changed).toHaveBeenLastCalledWith({ displayLost: true, single: true });
    // Plugged in again: nothing moves until the owner asks.
    electron.displays = [display(1, 0), display(3, 1920)];
    electron.screen.emit("display-added");
    expect(a.audienceWin.visible).toBe(false);
    show.reshow();
    expect(a.audienceWin.bounds).toEqual(display(3, 1920).workArea);
    expect(a.audienceWin.full).toBe(true);
    expect(a.handle.changed).toHaveBeenLastCalledWith({ displayLost: false, single: false });
  });
  it("ends once: the audience page gone, or the owner's end", () => {
    electron.displays = [display(1, 0), display(2, 1920)];
    const a = audience(), onEnd = vi.fn();
    const show = new PagePresentation(a.handle, onEnd);
    a.gone();
    show.end();
    expect(a.handle.end).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(electron.screen.listenerCount("display-removed")).toBe(0);
  });
});

describe("the renderer keeps main's page-mode state (the tab's bar)", () => {
  it("presenter \"page\" and a lost display pass through; never for an agent-pool tab", async () => {
    const { createBrowserCache } = await import("../src/renderer/src/modules/browser/browserCache");
    const cache = createBrowserCache();
    const base = { hostId: "local", tabKey: "t1", guestId: "g1", pageGeneration: 1, status: "attached" as const, loading: false, canGoBack: false, canGoForward: false,
      url: "http://127.0.0.1:4790/presenter.html", title: "Presenter", pool: "owner" as const };
    cache.update({ ...base, presenter: "page", presenterDisplayLost: true });
    expect(cache.get("local", "t1")).toMatchObject({ presenter: "page", presenterDisplayLost: true });
    cache.update({ ...base, pageGeneration: 2, presenter: "page" });
    expect(cache.get("local", "t1")?.presenterDisplayLost).toBeUndefined();
    cache.update({ ...base, tabKey: "t2", pool: "agent", presenter: "page", presenterDisplayLost: true });
    expect(cache.get("local", "t2")).toMatchObject({ presenter: undefined, presenterDisplayLost: undefined });
  });
});

describe("R10: the presenter page in its own window", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); electron.screen.removeAllListeners(); });

  it("two displays: the audience goes full screen first, then the presenter window full screen on the presenter's display, with the keyboard", () => {
    electron.displays = [display(1, 0), display(2, 1920)];
    const a = audience({}, true);
    const order: string[] = [];
    a.audienceWin.setFullScreen.mockImplementation((on: boolean) => { a.audienceWin.full = on; order.push(`audience:${on}`); });
    a.ownWin.setFullScreen.mockImplementation((on: boolean) => { a.ownWin.full = on; order.push(`presenter:${on}`); });
    new PagePresentation(a.handle, vi.fn());
    // The presenter window is up and focused before the audience goes full screen; the audience never takes focus.
    expect(a.ownWin.show).toHaveBeenCalled();
    expect(a.ownWin.bounds).toEqual(display(1, 0).workArea);
    expect(a.audienceWin.show).not.toHaveBeenCalled();
    expect(a.audienceWin.showInactive).toHaveBeenCalled();
    expect(order).toEqual(["audience:true"]);
    // macOS: one full-screen transition at a time — the presenter's starts when the audience's is done.
    a.audienceWin.listeners.get("enter-full-screen")!();
    expect(order).toEqual(["audience:true", "presenter:true"]);
    expect(a.ownWin.focus).toHaveBeenCalled();
    expect(a.ownWin.webContents.focus).toHaveBeenCalled();
    // Never the app window or the deck tab, and the app window's full screen is never touched.
    expect(a.appWin.focus).not.toHaveBeenCalled();
    expect(a.handle.focusPresenterPage).not.toHaveBeenCalled();
    expect(a.appWin.setFullScreen).not.toHaveBeenCalled();
  });
  it("no full-screen event (another platform's timing): the presenter window still goes full screen after a moment", () => {
    electron.displays = [display(1, 0), display(2, 1920)];
    const a = audience({}, true);
    a.audienceWin.setFullScreen.mockImplementation((on: boolean) => { a.audienceWin.full = on; });
    new PagePresentation(a.handle, vi.fn());
    expect(a.ownWin.full).toBe(false);
    vi.advanceTimersByTime(FULL_SCREEN_SETTLE_MS);
    expect(a.ownWin.full).toBe(true);
  });
  it("one display: presenter window windowed on most of the screen, the audience at the bottom right, never overlapping", () => {
    electron.displays = [display(1, 0)];
    const a = audience({}, true);
    new PagePresentation(a.handle, vi.fn());
    const area = display(1, 0).workArea, p = a.ownWin.bounds, b = a.audienceWin.bounds;
    expect(p).toEqual(singleDisplayPresenterBounds(area));
    expect(p.width).toBeGreaterThan(area.width / 2);
    expect(p.x + p.width).toBeLessThanOrEqual(b.x);
    expect(a.ownWin.full).toBe(false);
    expect(a.audienceWin.full).toBe(false);
    expect(a.ownWin.focus).toHaveBeenCalled();
  });
  it("the projector goes away: the audience hides, the presenter window stays as it is", () => {
    electron.displays = [display(1, 0), display(2, 1920)];
    const a = audience({}, true);
    new PagePresentation(a.handle, vi.fn());
    vi.advanceTimersByTime(FULL_SCREEN_SETTLE_MS);
    const before = { ...a.ownWin.bounds };
    a.ownWin.setFullScreen.mockClear(); a.ownWin.setBounds.mockClear();
    electron.displays = [display(1, 0)];
    electron.screen.emit("display-removed");
    expect(a.audienceWin.visible).toBe(false);
    expect(a.ownWin.visible).toBe(true);
    expect(a.ownWin.full).toBe(true);
    expect(a.ownWin.setFullScreen).not.toHaveBeenCalled();
    expect(a.ownWin.setBounds).not.toHaveBeenCalled();
    expect(a.ownWin.bounds).toEqual(before);
  });
  it("the browser module: closing the presenter window ends the show, Esc only leaves its full screen, ending closes both", () => {
    const source = readFileSync(join(__dirname, "../src/main/browser/install.ts"), "utf8");
    expect(source).toContain('input.key === "Escape" && !ownWindowRef.isDestroyed() && ownWindowRef.isFullScreen()) ownWindowRef.setFullScreen(false);');
    expect(source).toContain("presenting.set(page.guestId, carrier);");
    expect(source).toContain("if (show.presenterId) closeAudience(show.presenterId);");
    expect(source).toContain("ownCarrier?.guest.once(\"destroyed\", gone);");
  });
});

describe("R10: the deck tab's bar knows the presenter page is in its own window", () => {
  it("presenterWindow passes through for owner tabs in page mode only", async () => {
    const { createBrowserCache } = await import("../src/renderer/src/modules/browser/browserCache");
    const cache = createBrowserCache();
    const base = { hostId: "local", tabKey: "t1", guestId: "g1", pageGeneration: 1, status: "attached" as const, loading: false, canGoBack: false, canGoForward: false,
      url: "http://127.0.0.1:4790/", title: "Deck", pool: "owner" as const };
    cache.update({ ...base, presenter: "page", presenterWindow: true });
    expect(cache.get("local", "t1")?.presenterWindow).toBe(true);
    cache.update({ ...base, pageGeneration: 2, presenter: "available", presenterWindow: true });
    expect(cache.get("local", "t1")?.presenterWindow).toBeUndefined();
  });
});
