import { afterEach, describe, expect, it, vi } from "vitest";

// 演讲者视图's audience window (main/browser/carrier.ts createBrowserAudienceCarrier): the tab's page in a visible window
// with the carrier's hardened guest preferences (no preload, sandbox, the tab's owner partition), guarded before any
// URL, no menu, not one of the app's windows; closing it asks main to end the presentation instead of closing the page.
const electron = vi.hoisted(() => ({ windows: [] as any[] }));
vi.mock("electron", async () => {
  const { EventEmitter } = await import("node:events");
  class ContentsMock extends EventEmitter {
    destroyed = false;
    isDestroyed() { return this.destroyed; }
    close = vi.fn(() => { if (!this.destroyed) { this.destroyed = true; this.emit("destroyed"); } });
    loadURL = vi.fn(async () => {});
  }
  class BrowserWindow extends EventEmitter {
    destroyed = false;
    readonly webContents = new ContentsMock();
    setMenu = vi.fn();
    static getAllWindows() { return [...electron.windows]; }
    constructor(readonly options: Record<string, any>) { super(); electron.windows.push(this); }
    isDestroyed() { return this.destroyed; }
    destroy = vi.fn(() => { if (!this.destroyed) { this.destroyed = true; this.emit("closed"); } });
  }
  return { BrowserWindow };
});
import { browserCarrierPreferences, createBrowserAudienceCarrier } from "../src/main/browser/carrier";
import { appWindows } from "../src/main/appWindows";
import { parseBrowserRequest } from "../src/main/browser/channel";

afterEach(() => { electron.windows.length = 0; });

describe("audience window", () => {
  const open = (onCloseRequest = vi.fn(), guard = vi.fn()) => ({ carrier: createBrowserAudienceCarrier({ hostId: "local", identityId: "default", title: "Talk", guard, onCloseRequest }), onCloseRequest, guard });

  it("the carrier's hardened guest preferences in the tab's owner partition, rendered on screen (not offscreen)", () => {
    const { carrier } = open();
    const window = electron.windows[0];
    const { offscreen: _offscreen, ...expected } = browserCarrierPreferences("local", undefined, undefined, "default");
    expect(window.options.webPreferences).toEqual({ ...expected, backgroundThrottling: false });
    expect(window.options.webPreferences).not.toHaveProperty("preload");
    expect(window.options.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false });
    expect(carrier.partition).toBe(expected.partition);
    expect(window.options).toMatchObject({ show: false, fullscreenable: true, backgroundColor: "#000000" });
    expect(window.setMenu).toHaveBeenCalledWith(null);
  });
  it("guarded before any URL; not one of the app's windows (no app dialogs, notifications or activation there)", () => {
    const { carrier, guard } = open();
    expect(guard).toHaveBeenCalledExactlyOnceWith(carrier.guest);
    expect(carrier.guest.loadURL).not.toHaveBeenCalled();
    expect(appWindows()).not.toContain(carrier.window);
  });
  it("closing the window asks to end the presentation and keeps the page", () => {
    const { carrier, onCloseRequest } = open();
    const event = { preventDefault: vi.fn() };
    carrier.window.emit("close", event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(onCloseRequest).toHaveBeenCalledTimes(1);
    expect(carrier.guest.isDestroyed()).toBe(false);
  });
  it("destroy closes page and window once; a failing guard destroys it", () => {
    const { carrier } = open();
    carrier.destroy(); carrier.destroy();
    expect(carrier.guest.close).toHaveBeenCalledTimes(1);
    expect(carrier.window.destroy).toHaveBeenCalledTimes(1);
    expect(() => createBrowserAudienceCarrier({ hostId: "local", identityId: "default", title: "", guard: () => { throw new Error("no"); }, onCloseRequest: () => {} })).toThrow("no");
    expect(electron.windows[1].destroyed).toBe(true);
  });
});

describe("browser channel: 演讲者视图 ops", () => {
  it("tab key only", () => {
    for (const op of ["presenterStart", "presenterEnd", "presenterFocus"]) {
      expect(parseBrowserRequest({ op, tabKey: "t1" })).toEqual({ op, tabKey: "t1" });
      expect(() => parseBrowserRequest({ op, tabKey: "t1", url: "https://x" })).toThrow();
      expect(() => parseBrowserRequest({ op })).toThrow();
    }
  });
});
