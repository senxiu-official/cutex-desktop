import { afterEach, describe, expect, it, vi } from "vitest";
import { evaluateBrowserAttach } from "../src/main/browser/attachPolicy";

// Guard tests for the background carrier (owner option C, 2026-10-18): main's offscreen window of an
// agent-pool tab must get exactly the hardened webview guest preferences plus offscreen rendering,
// the agent partition only, its popup guard before any URL, and never a visible surface.
const electron = vi.hoisted(() => ({ windows: [] as any[] }));
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  class ContentsMock extends EventEmitter {
    destroyed = false;
    loads: string[] = [];
    setFrameRate = vi.fn();
    isDestroyed() { return this.destroyed; }
    close = vi.fn(() => { if (!this.destroyed) { this.destroyed = true; this.emit("destroyed"); } });
    loadURL = vi.fn(async (url: string) => { this.loads.push(url); });
  }
  class BrowserWindow extends EventEmitter {
    destroyed = false;
    readonly webContents = new ContentsMock();
    hide = vi.fn();
    constructor(readonly options: Record<string, any>) { super(); electron.windows.push(this); }
    isDestroyed() { return this.destroyed; }
    destroy = vi.fn(() => { if (!this.destroyed) { this.destroyed = true; this.emit("closed"); } });
  }
  return { BrowserWindow };
});
import { browserCarrierPreferences, BROWSER_THUMBNAIL_INTERVAL_MS, BROWSER_THUMBNAIL_QUALITY, createBrowserCarrier } from "../src/main/browser/carrier";
import { PreviewQueue } from "../src/main/browser/carrierPreview";
import { MAX_BROWSER_THUMBNAIL_BYTES } from "../src/shared/browser";

afterEach(() => { electron.windows.length = 0; vi.useRealTimers(); });

/** The exact preference bag main enforces for a webview guest of the same pool (attachPolicy). */
function webviewPreferences(partition: string): Record<string, unknown> {
  const prefs: Record<string, unknown> = { preload: "file:///forbidden.js", nodeIntegration: true, partition };
  const result = evaluateBrowserAttach({ moduleEnabled: true, popupGuardInstalled: true, registeredHostIds: ["local"], appWebContentsId: 1, senderWebContentsId: 1,
    reservation: { attachId: "a".repeat(64), hostId: "local", partition }, params: { partition, src: `about:blank#cutex-browser-attach=${"a".repeat(64)}` }, webPreferences: prefs });
  expect(result.allowed).toBe(true);
  return prefs;
}

describe("background carrier preferences", () => {
  it("are the webview guest hardening plus offscreen rendering, in the host's agent partition only", () => {
    const carrier = browserCarrierPreferences("local") as Record<string, unknown>;
    const webview = webviewPreferences("persist:browser-agent-local");
    // disablePopups is a <webview>-only switch; a window's popups go to setWindowOpenHandler (guarded).
    const { disablePopups: _popups, ...shared } = webview;
    // disableDialogs (P0 2026-12-28): a page's alert/confirm in a background tab never opens a native dialog that takes the
    // owner's focus; the agent still sees and answers it over CDP (Page.javascriptDialogOpening, measured in Electron 44.5.1).
    expect(carrier).toEqual({ ...shared, offscreen: true, backgroundThrottling: false, disableDialogs: true });
    expect(carrier.partition).toBe("persist:browser-agent-local");
    for (const key of ["preload", "nodeIntegration", "nodeIntegrationInWorker", "nodeIntegrationInSubFrames", "webviewTag", "plugins", "allowRunningInsecureContent"])
      expect(carrier[key] === undefined || carrier[key] === false).toBe(true);
    expect(carrier).not.toHaveProperty("preload");
    expect(carrier).toMatchObject({ sandbox: true, contextIsolation: true, webSecurity: true });
  });
  it("cannot be built for an owner partition or an unregistered host id", () => {
    expect(browserCarrierPreferences("ssh-box").partition).toBe("persist:browser-agent-ssh-box");
    expect(browserCarrierPreferences("ssh-box", 1, "ag-0123456789abcdef0123456789abcdef").partition).toBe("persist:browser-ag-0123456789abcdef0123456789abcdef-ssh-box");
    for (const host of ["", "../x", "persist:browser-local", "local\n"]) expect(() => browserCarrierPreferences(host)).toThrow();
  });
});

describe("createBrowserCarrier", () => {
  it("creates a hidden, task-bar-less offscreen window, guards it before any URL and never shows it", () => {
    const guard = vi.fn();
    const carrier = createBrowserCarrier({ hostId: "local", viewport: { width: 1280, height: 720 }, guard });
    const window = electron.windows[0];
    expect(window.options).toMatchObject({ show: false, skipTaskbar: true, frame: false, fullscreenable: false, width: 1280, height: 720, useContentSize: true });
    expect(window.options.webPreferences).toEqual(browserCarrierPreferences("local"));
    expect(guard).toHaveBeenCalledExactlyOnceWith(carrier.guest);
    expect(carrier.guest.loadURL).not.toHaveBeenCalled();
    expect(carrier.guest.setFrameRate).toHaveBeenCalledWith(15);
    window.emit("show");
    expect(window.hide).toHaveBeenCalledOnce();
  });
  it("paints at the chosen 「后台网页帧率」 and changes it live; never after destroy", () => {
    const carrier = createBrowserCarrier({ hostId: "local", viewport: { width: 800, height: 600 }, frameRate: 30, guard: () => {} });
    expect(carrier.guest.setFrameRate).toHaveBeenLastCalledWith(30);
    carrier.setFrameRate(15); expect(carrier.guest.setFrameRate).toHaveBeenLastCalledWith(15);
    carrier.destroy(); carrier.setFrameRate(30);
    expect(carrier.guest.setFrameRate).toHaveBeenCalledTimes(2);
  });
  it("a failing guard destroys the window at once", () => {
    expect(() => createBrowserCarrier({ hostId: "local", viewport: { width: 800, height: 600 }, guard: () => { throw new Error("guard failed"); } })).toThrow("guard failed");
    expect(electron.windows[0].destroyed).toBe(true);
    expect(electron.windows[0].webContents.destroyed).toBe(true);
  });
  it("closing the page destroys its window, and destroy is idempotent", () => {
    const carrier = createBrowserCarrier({ hostId: "local", viewport: { width: 800, height: 600 }, guard: () => {} });
    carrier.guest.close();
    expect(electron.windows[0].destroyed).toBe(true);
    carrier.destroy(); carrier.destroy();
    expect(electron.windows[0].destroy).toHaveBeenCalledOnce();
  });
  it("renders at the owner's display scale and sends the frame at that size, high quality (sharp at 150%)", () => {
    vi.useFakeTimers();
    const thumbnail = vi.fn();
    const carrier = createBrowserCarrier({ hostId: "local", viewport: { width: 1280, height: 720 }, scaleFactor: 1.5, guard: () => {}, thumbnail, wanted: () => true });
    expect(electron.windows[0].options.webPreferences.offscreen).toEqual({ deviceScaleFactor: 1.5 });
    const resize = vi.fn(), toJPEG = vi.fn((quality: number) => Buffer.from(`q${quality}`));
    carrier.guest.emit("paint", {}, {}, { getSize: () => ({ width: 1920, height: 1080 }), resize, toJPEG });
    vi.advanceTimersByTime(0);
    expect(resize).not.toHaveBeenCalled();
    expect(toJPEG).toHaveBeenCalledExactlyOnceWith(BROWSER_THUMBNAIL_QUALITY);
    expect(BROWSER_THUMBNAIL_QUALITY).toBeGreaterThanOrEqual(85);
    expect(thumbnail).toHaveBeenCalledExactlyOnceWith(`data:image/jpeg;base64,${Buffer.from(`q${BROWSER_THUMBNAIL_QUALITY}`).toString("base64")}`);
    // A scale outside 1..3 (or none) renders at 1, as before.
    for (const scaleFactor of [undefined, 0, Number.NaN, 9]) {
      createBrowserCarrier({ hostId: "local", viewport: { width: 800, height: 600 }, guard: () => {}, ...(scaleFactor === undefined ? {} : { scaleFactor }) });
      expect(electron.windows.at(-1).options.webPreferences.offscreen).toBe(true);
    }
  });
  it("keeps a frame within the size bound: lower quality first, then a smaller frame", () => {
    vi.useFakeTimers();
    const thumbnail = vi.fn();
    const carrier = createBrowserCarrier({ hostId: "local", viewport: { width: 1280, height: 720 }, scaleFactor: 2, guard: () => {}, thumbnail, wanted: () => true });
    const big = Buffer.alloc(MAX_BROWSER_THUMBNAIL_BYTES + 1), small = Buffer.from("ok");
    const smaller = { toJPEG: vi.fn(() => small) };
    const image = { getSize: () => ({ width: 2560, height: 1440 }), toJPEG: vi.fn((_quality: number) => big), resize: vi.fn(() => smaller) };
    carrier.guest.emit("paint", {}, {}, image);
    vi.advanceTimersByTime(0);
    expect(image.toJPEG.mock.calls.map(c => c[0])).toEqual([BROWSER_THUMBNAIL_QUALITY, 70]);
    expect(image.resize).toHaveBeenCalledExactlyOnceWith({ width: 1280, quality: "best" });
    expect(thumbnail).toHaveBeenCalledExactlyOnceWith(`data:image/jpeg;base64,${small.toString("base64")}`);
  });
  it("shares the encoder fairly, drops retired jobs, and resizes only the newest image to card pixels", () => {
    vi.useFakeTimers();
    const queue = new PreviewQueue(), encoded: string[] = [];
    const card = () => createBrowserCarrier({ hostId: "local", viewport: { width: 1280, height: 720 }, guard() {},
      queue, edge: () => 900, thumbnail() {}, wanted: () => true });
    const a = card(), b = card(), c = card();
    const paint = (guest: typeof a.guest, tag: string) => guest.emit("paint", {}, {}, {
      getSize: () => ({ width: 2560, height: 1440 }),
      resize: ({ width }: { width: number }) => ({ getSize: () => ({ width, height: 506 }),
        toJPEG: () => { encoded.push(tag + width); return Buffer.from("ok"); } }),
    });
    paint(a.guest, "a"); paint(b.guest, "b"); paint(c.guest, "c");
    vi.advanceTimersByTime(2);
    expect(encoded).toEqual(["a900"]);
    paint(b.guest, "new");
    c.destroy();
    vi.advanceTimersByTime(180);
    expect(encoded).toEqual(["a900", "new900"]);
    a.destroy(); b.destroy();
  });
  it("sends at most one bounded JPEG thumbnail per interval, only while wanted", () => {
    vi.useFakeTimers();
    let now = 10_000, wanted = true;
    const thumbnail = vi.fn();
    const carrier = createBrowserCarrier({ hostId: "local", viewport: { width: 800, height: 600 }, guard: () => {}, thumbnail, wanted: () => wanted, now: () => now });
    const image = (tag: string) => ({ getSize: () => ({ width: 960, height: 540 }), resize: vi.fn(() => ({ toJPEG: () => Buffer.from(tag) })), toJPEG: () => Buffer.from(tag) });
    carrier.guest.emit("paint", {}, {}, image("one"));
    carrier.guest.emit("paint", {}, {}, image("two"));
    vi.advanceTimersByTime(0);
    expect(thumbnail.mock.calls).toEqual([[`data:image/jpeg;base64,${Buffer.from("two").toString("base64")}`]]);
    now += 100; carrier.guest.emit("paint", {}, {}, image("three"));
    vi.advanceTimersByTime(BROWSER_THUMBNAIL_INTERVAL_MS - 200);
    expect(thumbnail).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(200);
    expect(thumbnail).toHaveBeenCalledTimes(2);
    wanted = false; now += 5_000; carrier.guest.emit("paint", {}, {}, image("hidden"));
    vi.advanceTimersByTime(5_000);
    expect(thumbnail).toHaveBeenCalledTimes(2);
  });
});
