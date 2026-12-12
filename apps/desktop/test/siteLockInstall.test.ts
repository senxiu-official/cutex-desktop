// 站点锁定浏览器 (owner 2026-12-05, ChatGPT): main keeps a locked owner tab on its site — on-site navigation goes on,
// an off-site click opens in the ordinary browser (「个人」), a new window on the site is a new tab of the locked browser.
// Fixture: installBrowser's IPC/event boundary with the Electron mock (copied from servicePopupPost.test.ts).
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { networkInterfaces, tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { HostManager } from "../src/main/hosts";
import type { BrowserEvent, BrowserRequest, BrowserTabMount, BrowserTabView } from "../src/shared/browser";
import { BROWSER_CHANNEL, DEFAULT_BROWSER_CONTROL_SETTINGS } from "../src/shared/browser";
import { BROWSER_PAUSE_MEDIA_SCRIPT, browserAppZoom, browserDisplayUrl, installBrowser, navigationFailure, syncBrowserHosts } from "../src/main/browser/install";
import { BrowserLeases } from "../src/main/browser/leases";
import { InAppProvider } from "../src/main/browser/provider";
import { BrowserLanTargets } from "../src/main/browser/lanTargets";

// Exercise installBrowser's public IPC/event boundary, not private functions or an alternate adapter.
const electron = vi.hoisted(() => ({
  userData: "",
  handlers: new Map<string, (...args: any[]) => Promise<any>>(),
  sessions: new Map<string, unknown>(),
  requested: [] as string[],
  appListeners: new Map<string, Set<(...args: any[]) => void>>(),
  nativeWindows: vi.fn(),
  packaged: false,
  proxies: [] as any[],
  startProxy: vi.fn(),
  menus: [] as { popup: ReturnType<typeof vi.fn> }[],
  buildFromTemplate: vi.fn((template: any[]) => { const menu = { popup: vi.fn() }; electron.menus.push(menu); return menu; }),
  messageBox: vi.fn(async (..._args: any[]) => ({ response: 1, checkboxChecked: false })),
}));
vi.mock("../src/main/browser/guestView", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/main/browser/guestView")>();
  // In-memory store: tests never write browser-zoom.json under the cwd.
  return { ...actual, BrowserZoomStore: class extends actual.BrowserZoomStore { constructor() { super(null); } } };
});
vi.mock("../src/main/browser/sitePermissions", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/main/browser/sitePermissions")>();
  // In-memory store: tests never write browser-site-permissions.json under the cwd.
  return { ...actual, BrowserSitePermissionStore: class extends actual.BrowserSitePermissionStore { constructor() { super(null); } } };
});
vi.mock("../src/main/browser/externalPages", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/main/browser/externalPages")>();
  // In-memory store (default on): tests never write a browser-external.json under the cwd.
  return { ...actual, BrowserExternalPagesStore: class extends actual.BrowserExternalPagesStore { constructor() { super(null); } } };
});
vi.mock("../src/main/browser/desktopLoopback", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/main/browser/desktopLoopback")>();
  return { ...actual, BrowserDesktopLoopbackStore: class extends actual.BrowserDesktopLoopbackStore { constructor() { super(null); } } };
});
vi.mock("../src/main/browser/certificateExceptions", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/main/browser/certificateExceptions")>();
  // In-memory store: tests never write browser-certificate-exceptions.json under the cwd.
  return { ...actual, BrowserCertificateExceptionStore: class extends actual.BrowserCertificateExceptionStore { constructor() { super(null); } } };
});
vi.mock("../src/main/browser/egressProxy", () => ({ startBrowserEgressProxy: electron.startProxy }));
vi.mock("../src/main/browser/tabIdentity", async importOriginal => {
  const original = await importOriginal<typeof import("../src/main/browser/tabIdentity")>();
  return { ...original, browserTabIdentityStorage: () => { let value: string | undefined; return { read: () => value, write: (next: string) => { value = next; } }; } };
});
vi.mock("electron", () => ({
  BrowserWindow: electron.nativeWindows,
  nativeTheme: { shouldUseDarkColors: false, on: vi.fn(), off: vi.fn() },
  dialog: { showMessageBox: electron.messageBox },
  Menu: { buildFromTemplate: electron.buildFromTemplate },
  ipcMain: {
    handle: (name: string, handler: (...args: any[]) => Promise<any>) => { electron.handlers.set(name, handler); },
    removeHandler: (name: string) => { electron.handlers.delete(name); },
  },
  session: { fromPartition: (name: string) => {
    electron.requested.push(name);
    const value = electron.sessions.get(name);
    if (!value) throw new Error(`Unexpected partition ${name}`);
    return value;
  } },
  app: {
    getPath: (name: string) => name === "downloads" ? "memory-only-user-data" : electron.userData,
    get isPackaged() { return electron.packaged; },
    on: (name: string, fn: (...args: any[]) => void) => {
      let listeners = electron.appListeners.get(name);
      if (!listeners) electron.appListeners.set(name, listeners = new Set());
      listeners.add(fn);
    },
    removeListener: (name: string, fn: (...args: any[]) => void) => { electron.appListeners.get(name)?.delete(fn); },
  },
}));

function sameOrigin(url: string): string { const parsed = new URL(url); return `${parsed.protocol.replace(/^ws/, "http")}//${parsed.host}`; }
class SessionMock extends EventEmitter {
  setProxy = vi.fn(async (_options: unknown) => {});
  closeAllConnections = vi.fn(async () => {});
  setPermissionRequestHandler = vi.fn();
  setPermissionCheckHandler = vi.fn();
  setDevicePermissionHandler = vi.fn();
  setCertificateVerifyProc = vi.fn();
  before?: (details: any, callback: (response: { cancel?: boolean }) => void) => void;
  headers?: (details: any, callback: (response: unknown) => void) => void;
  webRequest = {
    onBeforeRequest: (_filter: unknown, fn: SessionMock["before"]) => { this.before = fn; },
    onHeadersReceived: (_filter: unknown, fn: SessionMock["headers"]) => { this.headers = fn; },
    onCompleted: (_filter: unknown, fn: SessionMock["ended"]) => { this.ended = fn; },
    onErrorOccurred: (_filter: unknown, fn: SessionMock["ended"]) => { this.ended = fn; },
  };
  ended?: (details: any) => void;
  /** initiator: Electron's initiatorOrigin. Default = a same-origin subresource / browser-started main frame. */
  denied(webContentsId: number, url = "http://localhost:26180/", resourceType = "mainFrame", initiator: string | null = resourceType === "mainFrame" ? null : sameOrigin(url)): boolean {
    const result: { cancel?: boolean }[] = [];
    if (!this.before) throw new Error("Session was not configured");
    this.before({ webContentsId, url, resourceType, ...(initiator === null ? {} : { initiatorOrigin: initiator }) }, value => result.push(value));
    expect(result).toHaveLength(1);
    return result[0]!.cancel === true;
  }
  response(guest: ContentsMock, url: string, statusCode: number, responseHeaders: Record<string, string[]>, resourceType = "mainFrame"): void {
    if (!this.headers) throw new Error("Missing headers handler");
    this.headers({ webContentsId: guest.id, resourceType, url, statusCode, responseHeaders }, () => {});
  }
}
class DebuggerMock extends EventEmitter {
  attached = false;
  isAttached = () => this.attached;
  attach = vi.fn(() => { this.attached = true; });
  detach = vi.fn(() => { if (this.attached) { this.attached = false; this.emit("detach", {}, "detached"); } });
  sendCommand = vi.fn(async (_method: string, _params?: unknown): Promise<any> => ({}));
}
class ContentsMock extends EventEmitter {
  dead = false;
  url = "about:blank";
  mainFrame = {};
  hostWebContents?: ContentsMock;
  loads: string[] = [];
  reload = vi.fn(() => { this.emit("did-start-loading"); this.emit("did-navigate", {}, this.url); });
  stop = vi.fn();
  debugger = new DebuggerMock();
  executeJavaScriptInIsolatedWorld = vi.fn(async () => ({ width: 640, height: 360 }));
  setWebRTCIPHandlingPolicy = vi.fn();
  setZoomFactor = vi.fn();
  audioMuted = false;
  isAudioMuted = () => this.audioMuted;
  setBackgroundThrottling = vi.fn();
  setAudioMuted = vi.fn((muted: boolean) => { this.audioMuted = muted; });
  copyImageAt = vi.fn();
  downloadURL = vi.fn();
  undo = vi.fn(); redo = vi.fn(); cut = vi.fn(); copy = vi.fn(); paste = vi.fn(); selectAll = vi.fn();
  openHandler?: (details: any) => { action: string };
  setWindowOpenHandler = vi.fn((fn: (details: any) => { action: string }) => { this.openHandler = fn; });
  navigationHistory = { canGoBack: () => false, canGoForward: () => false, getAllEntries: () => [], getActiveIndex: () => 0, goToOffset: vi.fn() };
  constructor(readonly id: number, readonly session: SessionMock) { super(); }
  isDestroyed() { return this.dead; }
  getType() { return "webview"; }
  isLoading() { return false; }
  getURL() { return this.url; }
  getTitle() { return "Fixture page"; }
  popup(url: string, extra: Record<string, unknown> = {}) {
    if (!this.openHandler) throw new Error("No early popup guard");
    return this.openHandler({ url, frameName: "_blank", features: "", disposition: "new-window", referrer: { url: "", policy: "default" }, ...extra });
  }
  async loadURL(url: string) { this.loads.push(url); this.url = url; this.emit("did-navigate", {}, url); }
  close() { if (!this.dead) { this.dead = true; this.emit("destroyed"); } }
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
function ownerReceipt(guest: ContentsMock, url: string, kind: "navigation" | "popup" = "navigation") {
  guest.emit("before-mouse-event", {}, { type: "mouseUp" });
  const call = guest.executeJavaScriptInIsolatedWorld.mock.calls.find((call: any[]) => call[0] === 1012) as any;
  const prefix = JSON.parse(/prefix=("[^"]+")/.exec(call[1][0].code)![1]!);
  guest.emit("console-message", { frame: guest.mainFrame, message: prefix + JSON.stringify({ url, kind }) });
}
async function flush() { for (let i = 0; i < 40; i++) await Promise.resolve(); }
async function until(predicate: () => boolean) {
  for (let i = 0; i < 100 && !predicate(); i++) await Promise.resolve();
  expect(predicate()).toBe(true);
}
const cleanup: (() => void)[] = [];
let nextContentsId = 1;
function fixture(session = new SessionMock(), permissiveAppSender = false, localKind: "local" | "ssh" = "local") {
  const userData = mkdtempSync(join(tmpdir(), "cutex-browser-popup-"));
  electron.userData = userData;
  cleanup.push(() => rmSync(userData, { recursive: true, force: true }));
  electron.sessions.set("persist:browser-local", session);
  const owner = new ContentsMock(nextContentsId++, session);
  const events: BrowserEvent[] = [];
  const request = vi.fn(async (_method: string, path: string, _options?: { body?: unknown }): Promise<unknown> => {
    const slug = path.split("/")[3];
    if (path.endsWith("view-ticket")) return { hostLabel: `${slug}.svc.localhost`, authPath: "/__cutex/auth?ticket=fixture-one-use&next=%2F" };
    return { leaseId: `lease-${slug}` };
  });
  const client = { endpoint: { baseUrl: "http://127.0.0.1:26111" }, request };
  const daemon = { generation: 1, currentState: { kind: "connected" }, activeClient: () => client,
    capabilities: vi.fn(async () => ({ featureList: ["services-proxy", "services-lifetime"] })) };
  const conns = new Map([["local", { routingEpoch: "epoch-a", daemon }]]);
  const hosts = { connection: (hostId: string) => conns.get(hostId), focus: () => "local",
    state: () => ({ hosts: [...conns.keys()].map(id => ({ id, kind: id === "local" ? localKind : id.startsWith("ssh-") ? "ssh" : "dev-direct" })) }) };
  const windowState = { visible: true, focused: true, flashFrame: vi.fn() };
  installBrowser(Object.assign(new EventEmitter(), { webContents: owner, isDestroyed: () => owner.dead, isVisible: () => windowState.visible, isMinimized: () => false,
    isFocused: () => windowState.focused, flashFrame: windowState.flashFrame, isFullScreen: () => false, setFullScreen: vi.fn() }) as unknown as BrowserWindow,
    () => hosts as unknown as HostManager,
    event => permissiveAppSender || (event.sender === owner as unknown && event.senderFrame === owner.mainFrame as unknown),
    (_name, event) => { events.push(event); });
  const ipc = (raw: unknown, options: { epoch?: string; hostId?: string; sender?: ContentsMock; frame?: unknown } = {}): Promise<any> => {
    const handler = electron.handlers.get(BROWSER_CHANNEL);
    if (!handler) throw new Error("Missing browser IPC handler");
    return handler({ sender: options.sender ?? owner, senderFrame: Object.hasOwn(options, "frame") ? options.frame : owner.mainFrame } as unknown as IpcMainInvokeEvent,
      raw, { hostId: options.hostId ?? "local", epoch: options.epoch ?? conns.get("local")?.routingEpoch ?? "" });
  };
  const reserve = (tabKey = "side-one", url = "http://localhost:26180/") => ipc({ op: "open", tabKey, url }) as Promise<BrowserTabMount>;
  const willAttach = (mount: BrowserTabMount, overrides: Record<string, unknown> = {}) => {
    const event = { sender: owner, preventDefault: vi.fn() };
    const params = { partition: mount.partition, src: mount.src, ...overrides };
    const preferences = { partition: params.partition, nodeIntegration: true, preload: "file:///forbidden.js" };
    owner.emit("will-attach-webview", event, preferences, params);
    return { denied: event.preventDefault.mock.calls.length > 0, params, preferences };
  };
  const didAttach = (guest = new ContentsMock(nextContentsId++, session), created = true) => {
    guest.hostWebContents = owner;
    if (created) for (const listener of electron.appListeners.get("web-contents-created") ?? []) listener({}, guest);
    owner.emit("did-attach-webview", {}, guest);
    return guest;
  };
  const receipt = (mount: BrowserTabMount, guest: ContentsMock, url = "http://localhost:26180/") =>
    ipc({ op: "open", tabKey: mount.tabKey, url, receipt: { src: mount.src, webContentsId: guest.id } });
  const mount = async (tabKey = "side-one", url = "http://localhost:26180/") => {
    const reserved = await reserve(tabKey, url);
    expect(willAttach(reserved).denied).toBe(false);
    const guest = didAttach(); await receipt(reserved, guest, url); await flush();
    return { reserved, guest };
  };
  cleanup.push(() => owner.close());
  return { session, owner, events, request, client, daemon, conns, ipc, reserve, willAttach, didAttach, receipt, mount, windowState };
}
beforeEach(() => {
  electron.handlers.clear(); electron.sessions.clear(); electron.appListeners.clear(); electron.nativeWindows.mockClear(); electron.packaged = false;
  electron.menus.length = 0; electron.buildFromTemplate.mockClear();
  electron.proxies.length = 0;
  // Baseline: the local-only tier (development override). N2 tests opt in with "n2" or packaged mode.
  vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "off");
  electron.startProxy.mockReset().mockImplementation(async () => {
    let active = true;
    const proxy = { port: 26291 + electron.proxies.length, credentials: { username: "test-only", password: "not-a-real-credential", realm: "test-realm" },
      isPublicBrowserUrl: (url: string) => active && /^https:\/\/example\.test\//.test(url), close: vi.fn(async () => { active = false; }) };
    electron.proxies.push(proxy); return proxy;
  });
});
afterEach(() => { for (const dispose of cleanup.splice(0).reverse()) dispose(); vi.unstubAllEnvs(); });

const HOME = "https://chatgpt.com/";
const lockedIdentity = { browserIdentityId: "default", siteLock: "chatgpt" as const };
async function lockedFixture() {
  vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
  // Every https page is public for this fixture's proxy (chatgpt.com, example.org …).
  electron.startProxy.mockImplementation(async () => {
    const proxy = { port: 26391, credentials: { username: "test-only", password: "not-a-real-credential", realm: "test-realm" },
      isPublicBrowserUrl: (url: string) => /^https:\/\//.test(url), close: vi.fn(async () => {}) };
    electron.proxies.push(proxy); return proxy;
  });
  const f = fixture();
  await f.ipc({ op: "setEnabled", enabled: true });
  const mountLocked = async (tabKey: string, url: string) => {
    const reserved = await f.ipc({ op: "open", tabKey, url, identity: lockedIdentity }) as BrowserTabMount;
    expect(f.willAttach(reserved).denied).toBe(false);
    const guest = f.didAttach(); await f.ipc({ op: "open", tabKey, url, identity: lockedIdentity, receipt: { src: reserved.src, webContentsId: guest.id } }); await flush();
    return { reserved, guest };
  };
  return { ...f, mountLocked };
}
const navigate = (guest: ContentsMock, url: string) => { const event = { url, isMainFrame: true, preventDefault: vi.fn() }; guest.emit("will-navigate", event); return event.preventDefault.mock.calls.length > 0; };

describe("site-locked browser in main", () => {
  it("first load: an on-site address loads; an off-site one starts at the site's home", async () => {
    const f = await lockedFixture();
    const on = await f.mountLocked("site-a", "https://chatgpt.com/c/abc");
    expect(on.guest.loads).toEqual(["https://chatgpt.com/c/abc"]);
    const off = await f.mountLocked("site-b", "https://example.org/");
    expect(off.guest.loads).toEqual([HOME]);
  });

  it("three navigation outcomes: on-site goes on; an owner click off-site opens in the ordinary browser; a script's off-site navigation waits for the owner", async () => {
    const f = await lockedFixture();
    const { guest } = await f.mountLocked("site-a", HOME);
    guest.url = HOME; guest.emit("did-navigate", {}, HOME);
    // On-site (sub-domain included): this tab goes on.
    expect(navigate(guest, "https://help.openai.com/en/")).toBe(false);
    expect(f.events.some(e => e.kind === "new-tab")).toBe(false);
    // Off-site with the owner's click: this tab stays; a new owner tab outside the lock.
    ownerReceipt(guest, "https://example.org/docs");
    expect(navigate(guest, "https://example.org/docs")).toBe(true);
    const outside = f.events.findLast(e => e.kind === "new-tab")!;
    expect(outside).toMatchObject({ newTabUrl: "https://example.org/docs", newTabOutside: true });
    expect(outside.newTabSite).toBeUndefined();
    // The opener's current page generation (the renderer drops an older one as stale; isolated run 2026-12-05).
    const latest = f.events.filter(e => e.tabKey === "site-a" && e.kind !== "new-tab").at(-1)!;
    expect(outside.pageGeneration).toBe(latest.pageGeneration);
    expect(outside.pageGeneration).toBeGreaterThan(0);
    // The outside tab is not locked: it loads its address as an ordinary owner tab.
    const out = await f.mount(outside.newTabKey!, outside.newTabUrl!);
    expect(out.guest.loads).toEqual(["https://example.org/docs"]);
    // Off-site with no owner gesture (the page's script, a look-alike host): refused here, no tab by itself.
    const before = f.events.filter(e => e.kind === "new-tab").length;
    expect(navigate(guest, "https://chatgpt.com.evil.test/")).toBe(true);
    expect(f.events.filter(e => e.kind === "new-tab").length).toBe(before);
  });

  it("a new window on the site is a new locked tab of this browser; off the site it goes to the ordinary browser", async () => {
    const f = await lockedFixture();
    const { guest } = await f.mountLocked("site-a", HOME);
    guest.url = HOME; guest.emit("did-navigate", {}, HOME);
    ownerReceipt(guest, "https://platform.openai.com/docs", "popup");
    expect(guest.popup("https://platform.openai.com/docs")).toEqual({ action: "deny" });
    const site = f.events.findLast(e => e.kind === "new-tab")!;
    expect(site).toMatchObject({ newTabSite: "chatgpt" });
    expect(site.newTabOutside).toBeUndefined();
    // The new tab is locked by main even when the renderer asks for no lock.
    const child = await f.mount(site.newTabKey!, site.newTabUrl!);
    expect(child.guest.loads).toEqual(["https://platform.openai.com/docs"]);
    child.guest.url = "https://platform.openai.com/docs"; child.guest.emit("did-navigate", {}, child.guest.url);
    ownerReceipt(child.guest, "https://example.org/");
    expect(navigate(child.guest, "https://example.org/")).toBe(true);
    expect(f.events.findLast(e => e.kind === "new-tab")).toMatchObject({ newTabOutside: true, newTabUrl: "https://example.org/" });
  });

  // Its own fixture: a second popup of one tab right away is the existing popup rate limit.
  it("an off-site new window of a locked tab opens in the ordinary browser", async () => {
    const f = await lockedFixture();
    const { guest } = await f.mountLocked("site-a", HOME);
    guest.url = HOME; guest.emit("did-navigate", {}, HOME);
    ownerReceipt(guest, "https://example.org/x", "popup");
    guest.popup("https://example.org/x");
    expect(f.events.findLast(e => e.kind === "new-tab")).toMatchObject({ newTabOutside: true, newTabUrl: "https://example.org/x" });
  });

  it("the owner's typed off-site address opens in the ordinary browser; this tab stays", async () => {
    const f = await lockedFixture();
    const { guest } = await f.mountLocked("site-a", HOME);
    guest.url = HOME; guest.emit("did-navigate", {}, HOME);
    const loads = guest.loads.length;
    await f.ipc({ op: "navigate", tabKey: "site-a", url: "https://example.org/typed" });
    expect(guest.loads.length).toBe(loads);
    expect(f.events.findLast(e => e.kind === "new-tab")).toMatchObject({ newTabOutside: true, newTabUrl: "https://example.org/typed" });
  });

  it("an unlocked owner tab is unchanged (no site flags on its popups)", async () => {
    const f = await lockedFixture();
    const { guest } = await f.mount("plain", "https://example.org/");
    guest.url = "https://example.org/"; guest.emit("did-navigate", {}, guest.url);
    ownerReceipt(guest, "https://chatgpt.com/", "popup");
    guest.popup("https://chatgpt.com/");
    const event = f.events.findLast(e => e.kind === "new-tab")!;
    expect(event.newTabSite).toBeUndefined(); expect(event.newTabOutside).toBeUndefined();
  });
});

// ChatGPT's Shelf page reloaded on every tab switch (owner 2026-12-06). Main never lets a locked tab go by itself: the
// owner UI keeps a hidden tab mounted (the renderer's view cache) and only its close { unmount } lets the guest go; the
// next sight reopens the tab at its last on-site address, in the same locked default identity.
describe("a locked tab's view lifecycle in main", () => {
  it("hidden or shown, main never reloads, re-navigates or closes it by itself", async () => {
    const f = await lockedFixture();
    const { guest, reserved } = await f.mountLocked("site-life", "https://chatgpt.com/c/abc");
    guest.url = "https://chatgpt.com/c/abc"; guest.emit("did-navigate", {}, guest.url);
    f.windowState.visible = false; f.windowState.focused = false;
    await flush();
    f.windowState.visible = true; f.windowState.focused = true;
    // The card asks main for its memory share while hidden (the view cache's tick): a read only.
    await f.ipc({ op: "viewMemory", tabKey: "site-life" });
    await flush();
    expect(guest.loads).toEqual(["https://chatgpt.com/c/abc"]);
    expect(guest.reload).not.toHaveBeenCalled();
    expect(guest.isDestroyed()).toBe(false);
    expect(f.events.findLast(e => e.tabKey === "site-life")).toMatchObject({ status: "attached", guestId: reserved.guestId });
  });

  it("let go (close { unmount }) and shown again: the tab reopens at its last on-site address, locked, in the same partition", async () => {
    const f = await lockedFixture();
    const first = await f.mountLocked("site-again", HOME);
    first.guest.url = "https://chatgpt.com/c/xyz"; first.guest.emit("did-navigate", {}, first.guest.url);
    await f.ipc({ op: "close", tabKey: "site-again", unmount: true });
    await flush();
    expect(f.events.findLast(e => e.tabKey === "site-again")).toMatchObject({ status: "unmounted" });
    // The card's next mount asks for its own address (the instance's url, kept from main's view).
    const second = await f.mountLocked("site-again", "https://chatgpt.com/c/xyz");
    expect(second.guest.loads).toEqual(["https://chatgpt.com/c/xyz"]);
    expect(second.reserved.partition).toBe(first.reserved.partition);
    // Still locked: an off-site script navigation is held for the owner.
    second.guest.url = "https://chatgpt.com/c/xyz"; second.guest.emit("did-navigate", {}, second.guest.url);
    expect(navigate(second.guest, "https://example.org/")).toBe(true);
  });
});
