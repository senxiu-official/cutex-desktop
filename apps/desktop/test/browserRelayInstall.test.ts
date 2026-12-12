import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { HostManager } from "../src/main/hosts";
import type { BrowserRelayOptions, RelayExecutionContext } from "../src/main/browser/relay";
import type { RelayBinding, RelayCommand, RelayGrant, RelayLease } from "../src/main/browser/relayTypes";
import type { BrowserEvent, BrowserMountIdentity, BrowserTabMount, BrowserTabView } from "../src/shared/browser";
import { BROWSER_CHANNEL, BROWSER_OWNER_INPUT_KINDS, DEFAULT_BROWSER_CONTROL_SETTINGS } from "../src/shared/browser";
import { BROWSER_IDENTITY_CHANNEL, DEFAULT_BROWSER_IDENTITY_ACCESS, type BrowserIdentityAccess } from "../src/shared/browserIdentity";
import { browserHostEvent, installBrowser, syncBrowserHosts } from "../src/main/browser/install";
import { nativeBrowserViewsEnabled } from "../src/main/browser/nativeTab";
import { BROWSER_NATIVE_CHANNEL } from "../src/shared/browserNativeTabs";
import { browserPartition } from "../src/main/browser/attachPolicy";
import { InAppProvider } from "../src/main/browser/provider";
import { WHATSAPP_WORLD } from "../src/main/browser/whatsAppUnread";
import type { ApprovalRecord } from "../src/shared/ipc";

// This suite exercises the installed owner IPC boundary and the real registry, lease
// coordinator, provider, network and visibility guards. Only Electron primitives,
// device/provenance persistence and the already independently tested relay transport
// are replaced. A private fixture contains the browser identity state.
interface RelayStub {
  options: BrowserRelayOptions;
  online: boolean;
  binding(): RelayBinding;
  start: Mock<() => Promise<void>>;
  dispose: Mock<() => void>;
  grantLease: Mock<(input: RelayGrant) => Promise<RelayLease>>;
  activateLease: Mock<(id: string) => Promise<RelayLease>>;
  revokeLease: Mock<(id: string) => Promise<void>>;
  noteOwnerActivity: Mock<() => void>;
}
const mocks = vi.hoisted(() => ({
  userData: "",
  scale: 1.5,
  displayListeners: [] as Array<() => void>,
  handlers: new Map<string, (...args: any[]) => Promise<any>>(),
  sessions: new Map<string, unknown>(),
  appListeners: new Map<string, Set<(...args: any[]) => void>>(),
  relays: [] as RelayStub[],
  identity: undefined as string | undefined,
  identityOwnerRouting: false,
  storageWrites: [] as string[],
  storageArchives: [] as string[],
  storageFailure: false,
  device: vi.fn(() => "device-fixture"),
  // Background carriers (carrier.ts) as created by main; the real module is guard-tested in browserCarrier.test.ts.
  createCarrier: vi.fn(),
  carriers: [] as { options: any; guest: any; destroy: Mock; setFrameRate: Mock }[],
  startProxy: vi.fn(),
  encryptionAvailable: vi.fn(() => false),
}));
vi.mock("../src/main/browser/carrier", async importOriginal => ({ ...await importOriginal<typeof import("../src/main/browser/carrier")>(),
  createBrowserCarrier: (options: unknown) => mocks.createCarrier(options) }));
// 「后台网页帧率」 in memory: never a file under the fake userData path.
vi.mock("../src/main/browser/carrierPreferences", async importOriginal => {
  const { BrowserCarrierPreferencesStore } = await importOriginal<typeof import("../src/main/browser/carrierPreferences")>();
  return { BrowserCarrierPreferencesStore: class extends BrowserCarrierPreferencesStore { constructor() { super(null); } } };
});
vi.mock("../src/main/browser/egressProxy", () => ({ startBrowserEgressProxy: mocks.startProxy }));
vi.mock("../src/main/browser/externalPages", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/main/browser/externalPages")>();
  // In-memory store (default on): tests never write a browser-external.json under the cwd.
  return { ...actual, BrowserExternalPagesStore: class extends actual.BrowserExternalPagesStore { constructor() { super(null); } } };
});
vi.mock("../src/main/browser/desktopLoopback", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/main/browser/desktopLoopback")>();
  return { ...actual, BrowserDesktopLoopbackStore: class extends actual.BrowserDesktopLoopbackStore { constructor() { super(null); } } };
});
vi.mock("../src/main/browser/device", () => ({ loadBrowserDeviceId: mocks.device }));
vi.mock("../src/main/browser/tabIdentity", async importOriginal => {
  const original = await importOriginal<typeof import("../src/main/browser/tabIdentity")>();
  return { ...original,
    browserTabIdentityStorage: () => ({
      read: () => mocks.identity,
      write: (value: string) => { if(mocks.storageFailure) throw Error("disk"); mocks.identity = value; mocks.storageWrites.push(value); },
      reset: (value: string) => { if(mocks.storageFailure) throw Error("archive"); if (mocks.identity !== undefined) mocks.storageArchives.push(mocks.identity); mocks.identity = value; mocks.storageWrites.push(value); },
    }),
    // Optional routing override: classify canonical tabs as owner-intended without proof, the
    // identity state whose failing first proof must close the record ensured just before it.
    createBrowserTabIdentity: (storage: Parameters<typeof original.createBrowserTabIdentity>[0]) => {
      const real = original.createBrowserTabIdentity(storage);
      return mocks.identityOwnerRouting ? { ...real, unproven: () => false, agent: () => false, requiresProof: () => false } : real;
    } };
});
vi.mock("../src/main/browser/relay", () => ({ BrowserRelay: class {
  online = false;
  readonly grants = new Map<string, RelayLease>();
  constructor(readonly options: BrowserRelayOptions) { mocks.relays.push(this); }
  binding(): RelayBinding { return { deviceId: this.options.deviceId, hostId: this.options.hostId,
    providerId: "browser", executor: "inApp", connectionGeneration: "11111111-2222-4333-8444-555555555555" }; }
  start = vi.fn(async () => { this.online = true; });
  // r308: what the registration offered (options.capabilities) is what the connection speaks.
  negotiated = vi.fn((capability: string) => this.online && (this.options.capabilities?.() ?? []).includes(capability));
  noteOwnerActivity = vi.fn(() => {});
  dispose = vi.fn(() => {
    if (!this.online) return;
    this.online = false;
    for (const lease of this.options.localLeases()) this.options.revokeLocal(lease.leaseId, "stale_connection");
    this.grants.clear();
  });
  grantLease = vi.fn(async (input: RelayGrant): Promise<RelayLease> => {
    const lease: RelayLease = { leaseId: `lease-${this.options.hostId}-${this.grantLease.mock.calls.length}`,
      cutexSessionId: input.cutexSessionId, target: { hostId: this.options.hostId, deviceId: input.deviceId, guestId: input.guestId },
      state: "pending", title: input.title, url: input.url, agentName: "Fixture agent",
      origin: input.source.kind === "agent-open" ? "agent" : "owner" };
    this.grants.set(lease.leaseId, lease); return lease;
  });
  activateLease = vi.fn(async (id: string): Promise<RelayLease> => {
    const lease = this.grants.get(id); if (!lease) throw Error("Unknown fixture lease");
    const active: RelayLease = { ...lease, state: "active" }; this.grants.set(id, active); return active;
  });
  revokeLease = vi.fn(async (id: string) => { this.grants.delete(id); });
} }));
vi.mock("electron", () => ({
  WebContentsView: class {
    readonly webContents: ContentsMock;
    readonly setVisible = vi.fn();
    readonly setBounds = vi.fn();
    constructor(readonly options: { webPreferences: { partition: string } }) {
      this.webContents = new ContentsMock(mocks.sessions.get(options.webPreferences.partition) as SessionMock);
      this.webContents.getType = () => "webContentsView";
    }
  },
  BrowserWindow: vi.fn(), screen: { getDisplayMatching: vi.fn(() => ({ scaleFactor: mocks.scale })),
    on: (name: string, run: () => void) => { if (name === "display-metrics-changed") mocks.displayListeners.push(run); },
    removeListener: (name: string, run: () => void) => { if (name === "display-metrics-changed") mocks.displayListeners.splice(mocks.displayListeners.indexOf(run) >>> 0, 1); } }, nativeTheme: { shouldUseDarkColors: false, on: vi.fn(), off: vi.fn() }, nativeImage: { createFromBuffer: vi.fn(() => { throw Error("No image expected in wiring test"); }) },
  ipcMain: { handle: (name: string, fn: (...args: any[]) => Promise<any>) => mocks.handlers.set(name, fn),
    removeHandler: (name: string) => mocks.handlers.delete(name) },
  safeStorage: { isEncryptionAvailable: mocks.encryptionAvailable, encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString() },
  app: { isPackaged: false, getPath: (name: string) => name === "downloads" ? "memory-only-user-data" : mocks.userData,
    on(name: string, fn: (...args: any[]) => void) { let set = mocks.appListeners.get(name); if (!set) mocks.appListeners.set(name, set = new Set()); set.add(fn); },
    removeListener(name: string, fn: (...args: any[]) => void) { mocks.appListeners.get(name)?.delete(fn); } },
  // r308: agents' own and one-time identities get a session on first use, as Electron does.
  session: { fromPartition(name: string) { let session = mocks.sessions.get(name); if (!session && /^(?:persist:browser-ag-[a-f0-9]{32}|browser-once-[a-f0-9]{32}|persist:browser-id-[A-Za-z0-9_-]+)-/.test(name)) mocks.sessions.set(name, session = new SessionMock()); if (!session) throw Error(`Unexpected test partition ${name}`); return session; } },
}));

class SessionMock extends EventEmitter {
  clearData = vi.fn(async () => {});
  clearStorageData = vi.fn(async () => {});
  clearCache = vi.fn(async () => {});
  clearAuthCache = vi.fn(async () => {});
  setProxy = vi.fn(async () => {});
  closeAllConnections = vi.fn(async () => {});
  setPermissionRequestHandler = vi.fn();
  setPermissionCheckHandler = vi.fn();
  setDevicePermissionHandler = vi.fn();
  setCertificateVerifyProc = vi.fn();
  headers?: (details: any, done: (value: unknown) => void) => void;
  webRequest = { onBeforeRequest: vi.fn(), onHeadersReceived: vi.fn((_filter: unknown, callback: SessionMock["headers"]) => { this.headers = callback; }), onCompleted: vi.fn(), onErrorOccurred: vi.fn() };
  response(guest: ContentsMock, url: string, statusCode: number, responseHeaders: Record<string, string[]>) {
    this.headers?.({ webContentsId: guest.id, resourceType: "mainFrame", url, statusCode, responseHeaders }, () => {});
  }
}
class DebuggerMock extends EventEmitter {
  attached = false;
  isAttached = () => this.attached;
  attach = vi.fn(() => { this.attached = true; });
  detach = vi.fn(() => { if (this.attached) { this.attached = false; this.emit("detach", {}, "detached"); } });
  sendCommand = vi.fn(async (_method: string, _params?: unknown): Promise<any> => ({}));
}
let nextContents = 1;
class ContentsMock extends EventEmitter {
  id = nextContents++;
  dead = false;
  url = "about:blank";
  mainFrame = {};
  hostWebContents?: ContentsMock;
  debugger = new DebuggerMock();
  loads: string[] = [];
  stop = vi.fn();
  reload = vi.fn();
  setWindowOpenHandler = vi.fn();
  setWebRTCIPHandlingPolicy = vi.fn();
  executeJavaScriptInIsolatedWorld = vi.fn(async (_world?: number): Promise<any> => ({ width: 640, height: 360 }));
  navigationHistory = { canGoBack: () => false, canGoForward: () => false, getAllEntries: () => [], getActiveIndex: () => 0, goToOffset: vi.fn() };
  constructor(readonly session: SessionMock) { super(); }
  isDestroyed() { return this.dead; }
  getType() { return "webview"; }
  getURL() { return this.url; }
  getTitle() { return "Fixture page"; }
  isAudioMuted() { return false; }
  setBackgroundThrottling = vi.fn();
  isLoading() { return false; }
  isLoadingMainFrame() { return this.isLoading(); }
  async loadURL(url: string) { this.loads.push(url); this.url = url; this.emit("did-navigate", {}, url); }
  close() { if (!this.dead) { this.dead = true; this.emit("destroyed"); } }
  zoom = 1;
  getZoomFactor() { return this.zoom; }
  focus = vi.fn();
  isFocused = vi.fn(() => false);
  sendInputEvent = vi.fn();
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function flush() { for (let i = 0; i < 80; i++) await Promise.resolve(); }
async function until(predicate: () => boolean) {
  for (let i = 0; i < 200 && !predicate(); i++) await Promise.resolve();
  expect(predicate()).toBe(true);
}
const cleanups: (() => void)[] = [];
function fixture(hostIds = ["local"], relayCapability = true, kinds: Record<string, "local" | "ssh" | "dev-direct"> = {}, nativeViews = false) {
  const userData = mkdtempSync(join(tmpdir(), "cutex-browser-relay-install-"));
  mocks.userData = userData;
  cleanups.push(() => rmSync(userData, { recursive: true, force: true }));
  const connections = new Map(hostIds.map((id, index) => {
    mocks.sessions.set(`persist:browser-${id}`, new SessionMock());
    mocks.sessions.set(`persist:browser-agent-${id}`, new SessionMock());
    const request = vi.fn(async (_method: string, _path: string, _options?: unknown): Promise<unknown> => { throw Error("Unexpected daemon HTTP: mocked relay transport must own these calls"); });
    const client = { endpoint: { baseUrl: `http://127.0.0.1:${26111 + index}` }, request };
    const connection = { routingEpoch: `epoch-${id}`, daemon: { generation: 1, currentState: { kind: "connected" }, activeClient: () => client, stopTurn: vi.fn(async () => ({})),
      capabilities: vi.fn(async () => ({ featureList: relayCapability ? ["browser-relay-v1"] : [] })) } };
    return [id, connection] as const;
  }));
  const owner = new ContentsMock(new SessionMock()), events: BrowserEvent[] = [];
  const contentView = { addChildView: vi.fn<(view: { webContents: ContentsMock; setVisible: Mock }) => void>(), removeChildView: vi.fn() };
  const window = Object.assign(new EventEmitter(), { webContents: owner, isDestroyed: () => owner.dead, isVisible: vi.fn(() => true), isMinimized: () => false, getBounds: () => ({ x: 0, y: 0, width: 1500, height: 940 }), getContentSize: () => [1500, 900],
    isFullScreen: () => false, setFullScreen: vi.fn(), contentView });
  const hosts = { connection: (id: string) => connections.get(id), focus: () => hostIds[0]!,
    state: () => ({ hosts: [...connections.keys()].map(id => ({ id, kind: kinds[id] ?? (id === "local" ? "local" : "dev-direct") })) }) };
  // The application predicate is intentionally permissive: install must independently
  // require this exact WebContents and mainFrame, including cleanup/hold IPC.
  const native = installBrowser(window as unknown as BrowserWindow, () => hosts as unknown as HostManager, () => true, (_name, event) => events.push(event), undefined, { nativeViews });
  const ipc = (request: unknown, options: { hostId?: string; epoch?: string; sender?: ContentsMock; frame?: unknown } = {}): Promise<any> => {
    const hostId = options.hostId ?? hostIds[0]!;
    const handler = mocks.handlers.get(BROWSER_CHANNEL); if (!handler) throw Error("Missing installed channel");
    return handler({ sender: options.sender ?? owner, senderFrame: Object.hasOwn(options, "frame") ? options.frame : owner.mainFrame } as unknown as IpcMainInvokeEvent,
      request, { hostId, epoch: options.epoch ?? connections.get(hostId)?.routingEpoch ?? "" });
  };
  const list = (hostId = hostIds[0]!) => ipc({ op: "list" }, { hostId }) as Promise<BrowserTabView[]>;
  const attach = (mount: BrowserTabMount) => {
    const before = { sender: owner, preventDefault: vi.fn() }, params = { partition: mount.partition, src: mount.src };
    owner.emit("will-attach-webview", before, { partition: mount.partition }, params);
    expect(before.preventDefault).not.toHaveBeenCalled();
    const guest = new ContentsMock(mocks.sessions.get(mount.partition) as SessionMock); guest.hostWebContents = owner;
    for (const fn of mocks.appListeners.get("web-contents-created") ?? []) fn({}, guest);
    owner.emit("did-attach-webview", {}, guest); return guest;
  };
  const mount = async (tabKey = "owner-one", url = "http://localhost:26180/", hostId = hostIds[0]!, identity?: BrowserMountIdentity) => {
    const reserved = await ipc({ op: "open", tabKey, url, ...(identity ? { identity } : {}) }, { hostId }) as BrowserTabMount;
    const guest = attach(reserved);
    await ipc({ op: "open", tabKey, url, ...(identity ? { identity } : {}), receipt: { src: reserved.src, webContentsId: guest.id } }, { hostId });
    await flush(); return { reserved, guest };
  };
  const enable = async () => { await ipc({ op: "setEnabled", enabled: true }); await until(() => hostIds.every(id => mocks.relays.some(peer => peer.options.hostId === id && peer.online))); };
  const peer = (hostId = hostIds[0]!) => { const value = mocks.relays.findLast(p => p.options.hostId === hostId); if (!value) throw Error("Relay not started"); return value; };
  cleanups.push(() => owner.close());
  const nativeIpc = (request: unknown, options: { sender?: ContentsMock; frame?: unknown } = {}): Promise<any> => {
    const handler = mocks.handlers.get(BROWSER_NATIVE_CHANNEL); if (!handler) throw Error("Missing native channel");
    return Promise.resolve().then(() => handler({ sender: options.sender ?? owner, senderFrame: Object.hasOwn(options, "frame") ? options.frame : owner.mainFrame } as unknown as IpcMainInvokeEvent, request));
  };
  return { connections, owner, window, events, ipc, nativeIpc, list, attach, mount, enable, peer, native, contentView };
}
function command(peer: RelayStub, operation: RelayCommand["operation"], overrides: Partial<RelayCommand> = {}): RelayCommand {
  return { version: 1, providerId: "browser", deviceId: peer.options.deviceId, connectionGeneration: peer.binding().connectionGeneration,
    kind: "command", requestId: "request-one", dispatchSeq: 1, remainingMs: 30_000, cutexSessionId: "session-one", turnId: "turn-one",
    target: { hostId: peer.options.hostId, deviceId: peer.options.deviceId, guestId: null }, title: "Fixture action", purpose: "agent", operation, ...overrides };
}
function context() {
  const controller = new AbortController(), deadline = Date.now() + 30_000;
  const value: RelayExecutionContext = { signal: controller.signal, deadline, remainingMs: () => Math.max(0, deadline - Date.now()), stage: vi.fn() };
  return { controller, value };
}
async function pendingOwnerGrant(f: ReturnType<typeof fixture>, tabKey = "owner-one", hostId = "local") {
  const target = (await f.list(hostId)).find(item => item.tabKey === tabKey)!;
  const expected = { guestId: target.guestId, pageGeneration: target.pageGeneration };
  const grant = f.ipc({ op: "grantAgent", tabKey, sessionId: "session-one", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected }, { hostId });
  // Attach a rejection handler immediately; race tests deliberately revoke before awaiting.
  void grant.catch(() => {});
  await until(() => f.events.some(event => event.tabKey === tabKey && event.hostId === hostId && event.lease?.state === "pending"));
  const row = (await f.list(hostId)).find(item => item.tabKey === tabKey)!;
  return { grant, leaseId: row.lease!.leaseId, row };
}
async function pendingAgentOpen(f: ReturnType<typeof fixture>, url = "http://localhost:26180/new?token=private&view=one#private", hostId = "local") {
  const peer = f.peer(hostId), ctx = context(), request = command(peer, { kind: "tabs.open", url });
  const result = peer.options.execute(request, ctx.value); void result.catch(() => {});
  await until(() => f.events.some(event => event.kind === "agent-open" && event.openIntent?.requestId === request.requestId));
  const event = f.events.findLast(event => event.kind === "agent-open" && event.openIntent?.requestId === request.requestId)!;
  return { peer, ctx, request, result, event, intent: event.openIntent! };
}
async function mountDesktopLoopback(f: ReturnType<typeof fixture>, remembered: boolean, tabKey = "owner-one", hostId = "ssh-one") {
  const url = "http://127.0.0.1:59273/";
  let nonce: string | undefined;
  if (remembered) await f.ipc({ op: "desktopLoopback", enabled: true }, { hostId });
  else {
    await expect(f.ipc({ op: "open", tabKey, url }, { hostId })).rejects.toMatchObject({ code: "remote_loopback" });
    nonce = (await f.ipc({ op: "desktopLoopbackChallenge", tabKey, url }, { hostId })).nonce;
  }
  const reserved = await f.ipc({ op: "open", tabKey, url, ...(nonce ? { desktopLoopback: nonce } : {}) }, { hostId }) as BrowserTabMount;
  const guest = f.attach(reserved);
  await f.ipc({ op: "open", tabKey, url, receipt: { src: reserved.src, webContentsId: guest.id } }, { hostId });
  await flush();
  return { reserved, guest, url };
}
beforeEach(() => {
  mocks.handlers.clear(); mocks.sessions.clear(); mocks.appListeners.clear(); mocks.relays.length = 0;
  mocks.carriers.length = 0; mocks.scale = 1.5; mocks.displayListeners.length = 0;
  mocks.encryptionAvailable.mockReset().mockReturnValue(false);
  mocks.createCarrier.mockReset().mockImplementation((options: any) => {
    // The tab's own partition: an agent identity's, or (owner 2026-12-02) an owner identity's for a tab an agent holds.
    const partition = options.identityId !== undefined ? browserPartition(options.hostId, "owner", options.identityId) : browserPartition(options.hostId, "agent", undefined, options.agentIdentity);
    const guest = new ContentsMock(mocks.sessions.get(partition) as SessionMock);
    guest.getType = () => "window";
    const destroy = vi.fn(() => guest.close()), setFrameRate = vi.fn();
    options.guard(guest);
    mocks.carriers.push({ options, guest, destroy, setFrameRate });
    return { guest, partition, destroy, setFrameRate };
  });
  mocks.startProxy.mockReset().mockImplementation(async () => ({ port: 26391, credentials: { username: "test-only", password: "not-a-real-credential", realm: "test-realm" },
    isPublicBrowserUrl: (url: string) => /^https:\/\/example\.test\//.test(url), close: vi.fn(async () => {}) }));
  mocks.identity = undefined; mocks.identityOwnerRouting = false; mocks.storageWrites.length = 0; mocks.storageArchives.length = 0; mocks.storageFailure=false; mocks.device.mockClear();
  // These relay tests pin the local-only tier (development override); N2 coverage is in browserInstall.
  vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "off");
});
afterEach(async () => { for (const dispose of cleanups.splice(0).reverse()) dispose(); await flush(); vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("relay refusals say what happened (owner 2026-12-12)", () => {
  it("a withdrawn command is cancelled, not browser_disabled; a module that is off still says so", async () => {
    const f = fixture(); await f.enable();
    const peer = f.peer(), withdrawn = context(); withdrawn.controller.abort();
    await expect(peer.options.execute(command(peer, { kind: "tabs.open", url: "http://localhost:26180/" }), withdrawn.value)).rejects.toMatchObject({ code: "cancelled" });
    await f.ipc({ op: "setEnabled", enabled: false });
    await expect(peer.options.execute(command(peer, { kind: "tabs.open", url: "http://localhost:26180/" }), context().value)).rejects.toMatchObject({ code: "browser_disabled" });
  });
});

describe("native tab cards (route C phase 2)", () => {
  const rect = { x: 10, y: 20, width: 400, height: 300 };
  it("「原生网页标签」 is off by default; new tabs keep the webview path until it is turned on", async () => {
    const f = fixture(); await f.enable();
    await expect(f.ipc({ op: "nativeTabs" })).resolves.toEqual({ enabled: false, held: false, features: {}, supported: process.platform === "win32" });
    await expect(f.ipc({ op: "nativeTabs", held: true })).resolves.toMatchObject({ enabled: false, held: false });
    const mount = await f.ipc({ op: "open", tabKey: "plain", url: "http://localhost:26180/" }) as BrowserTabMount;
    expect(mount.engine).toBeUndefined(); expect(mount.src).not.toBe("");
    await expect(f.ipc({ op: "nativeTabs", enabled: true })).resolves.toEqual({ enabled: true, held: false, features: {}, supported: process.platform === "win32" });
    const next = await f.ipc({ op: "open", tabKey: "next", url: "http://localhost:26180/" }) as BrowserTabMount;
    expect(next.engine).toBe(process.platform === "win32" ? "native" : undefined);
    await expect(f.ipc({ op: "nativeTabs", enabled: "yes" })).rejects.toThrow();
    await expect(f.ipc({ op: "nativeTabs", held: "yes" })).rejects.toThrow();
    await expect(f.ipc({ op: "nativeTabs", held: true })).resolves.toMatchObject({ enabled: true, held: true });
    await expect(f.ipc({ op: "nativeTabs", enabled: false })).resolves.toMatchObject({ enabled: false, held: false });
    await expect(f.ipc({ op: "nativeTabs", enabled: true })).resolves.toMatchObject({ enabled: true, held: false });
    await expect(f.ipc({ op: "nativeTabs", features: { deskMoves: true } })).resolves.toMatchObject({ features: { deskMoves: true } });
    await expect(f.ipc({ op: "nativeTabs", features: { services: true } })).resolves.toMatchObject({ features: { deskMoves: true, services: true } });
    await expect(f.ipc({ op: "nativeTabs", features: { thumbnails: "yes" } })).rejects.toThrow();
    await expect(f.ipc({ op: "nativeTabs", features: { arbitrary: true } })).rejects.toThrow();
  });
  it.runIf(process.platform === "win32")("a new owner tab opens in main's view; the card presents it, reports its area, and app overlays hide it first", async () => {
    const f = fixture(["local"], true, {}, true); await f.enable();
    const mount = await f.ipc({ op: "open", tabKey: "card-one", url: "http://localhost:26180/" }) as BrowserTabMount;
    expect(mount).toMatchObject({ engine: "native", src: "", pool: "owner" });
    const view = f.contentView.addChildView.mock.calls[0]![0] as unknown as { webContents: ContentsMock; setVisible: Mock; setBounds: Mock };
    await until(() => view.webContents.loads.length === 1);
    expect(view.setBounds).not.toHaveBeenCalled();
    expect(view.webContents.loads).toEqual(["http://localhost:26180/"]);
    expect((await f.list()).map(tab => tab.tabKey)).toContain("card-one");
    // The card re-mounting (switching back) gets the same page, no new view or load.
    await expect(f.ipc({ op: "open", tabKey: "card-one", url: "http://localhost:26180/" })).resolves.toMatchObject({ engine: "native", guestId: mount.guestId });
    expect(f.contentView.addChildView).toHaveBeenCalledOnce();
    const presented = await f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: null });
    expect(presented).toEqual({ generation: expect.any(Number) });
    const g = presented.generation;
    f.owner.zoom = 1.25;
    await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-one", generation: g, seq: 1, rect, clip: rect })).resolves.toBe("shown");
    // CSS × app zoom = DIP (13, 25, 500 × 375), then each edge inward to a whole pixel of this display (scale 1.5: even DIP).
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 14, y: 26, width: 498, height: 374 });
    expect(view.setVisible).toHaveBeenLastCalledWith(true);
    // An app overlay: hidden before the reply; back when it closes.
    view.setVisible.mockClear();
    await expect(f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:1", open: true })).resolves.toBe(true);
    expect(view.setVisible).toHaveBeenLastCalledWith(false);
    await f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:1", open: false });
    expect(view.setVisible).toHaveBeenLastCalledWith(true);
    // Stale generation / repeated sequence: refused, nothing moves.
    view.setBounds.mockClear();
    await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-one", generation: g + 99, seq: 2, rect, clip: rect })).resolves.toBe("refused");
    await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-one", generation: g, seq: 1, rect, clip: rect })).resolves.toBe("refused");
    expect(view.setBounds).not.toHaveBeenCalled();
    // Parked: hidden, same page (no reload).
    await expect(f.nativeIpc({ op: "park", hostId: "local", tabKey: "card-one", generation: g, seq: 2 })).resolves.toBe(true);
    expect(view.setVisible).toHaveBeenLastCalledWith(false);
    expect(f.contentView.removeChildView).not.toHaveBeenCalled(); expect(view.webContents.loads).toHaveLength(1);
    // Only the main window's app frame; exact shapes only.
    await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: null }, { sender: new ContentsMock(new SessionMock()) })).rejects.toMatchObject({ code: "permission_denied" });
    await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: null }, { frame: {} })).rejects.toMatchObject({ code: "permission_denied" });
    await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: null, webContentsId: view.webContents.id })).rejects.toMatchObject({ code: "invalid_request" });
    // An unknown desk / tab is not presented.
    await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-one", desk: "desk-x" })).resolves.toBeNull();
    await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey: "nope", desk: null })).resolves.toBeNull();
    // Agents cannot hold it in this phase; the presenter keeps the webview path.
    await expect(f.ipc({ op: "grantAgent", tabKey: "card-one", sessionId: "s", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected: { guestId: mount.guestId, pageGeneration: (await f.list()).find(tab => tab.tabKey === "card-one")!.pageGeneration } })).rejects.toMatchObject({ code: "unsupported_operation" });
    await expect(f.ipc({ op: "presenterStart", tabKey: "card-one" })).rejects.toMatchObject({ code: "unsupported_operation" });
    // Closing the tab removes the view.
    await f.ipc({ op: "close", tabKey: "card-one" });
    expect(f.contentView.removeChildView).toHaveBeenCalledExactlyOnceWith(view); expect(view.webContents.dead).toBe(true);
  });
  it.runIf(process.platform === "win32").each([false, true])("turning held preview off returns the same native guest to its card (paused: %s)", async paused => {
    const f = fixture(["local"], true, {}, true); await f.enable();
    await f.ipc({ op: "nativeTabs", enabled: true, held: true });
    const tabKey = "held-native", url = "http://localhost:26180/";
    const mount = await f.ipc({ op: "open", tabKey, url }) as BrowserTabMount;
    const view = f.contentView.addChildView.mock.calls[0]![0];
    const guest = view.webContents;
    await until(() => guest.loads.length === 1);
    const card = await f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null });
    const report = (generation: number, seq: number) => f.nativeIpc({ op: "report", hostId: "local", tabKey, generation, seq, rect, clip: rect });
    await expect(report(card.generation, 1)).resolves.toBe("shown");
    const pending = await pendingOwnerGrant(f, tabKey);
    await f.ipc({ op: "holdReady", tabKey, leaseId: pending.leaseId, held: true });
    await pending.grant;
    guest.debugger.sendCommand.mockImplementation(async method => method === "Page.getFrameTree" ? { frameTree: { frame: { id: "main", url } } } : {});
    const peer = f.peer(), target = { leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: mount.guestId } };
    const wait = () => peer.options.execute(command(peer, { kind: "tab.act", action: { kind: "wait", condition: { kind: "url", url } } }, target), context().value);
    await expect(wait()).resolves.toMatchObject({ kind: "tab.act" });
    await f.ipc({ op: "toBackground", tabKey });
    await expect(report(card.generation, 2)).resolves.toBe("refused");
    await expect(f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null })).resolves.toBeNull();
    expect(view.setVisible).toHaveBeenLastCalledWith(false);
    await f.ipc({ op: "close", tabKey, unmount: true });
    await expect(f.ipc({ op: "open", tabKey, url, identity: { carrier: "background" } })).resolves.toMatchObject({ engine: "native", carrier: "background", guestId: mount.guestId });
    if (paused) await f.ipc({ op: "pauseLease", tabKey, leaseId: pending.leaseId });
    const generationBeforeOff = (await f.list()).find(tab => tab.tabKey === tabKey)!.pageGeneration;
    await f.ipc({ op: "nativeTabs", held: false });
    expect(f.events.findLast(event => event.tabKey === tabKey && event.kind === "reveal")).toMatchObject({ guestId: mount.guestId });
    const returned = (await f.list()).find(tab => tab.tabKey === tabKey);
    expect(returned?.carrier).toBeUndefined();
    expect(returned).toMatchObject({ nativeReturning: true, ownerNotices: [expect.objectContaining({ kind: "show" })] });
    expect(returned?.pageGeneration).toBe(generationBeforeOff);
    if (paused) await f.ipc({ op: "resumeLease", tabKey, leaseId: pending.leaseId, settings: DEFAULT_BROWSER_CONTROL_SETTINGS });
    await expect(f.ipc({ op: "toBackground", tabKey })).rejects.toMatchObject({ code: "unsupported_operation" });
    await expect(wait()).rejects.toMatchObject({ code: "target_hidden", detail: { reason: "owner_asked_to_show" } });
    await expect(f.ipc({ op: "open", tabKey, url, identity: { recoverGuestId: "browser-another-guest" } })).rejects.toMatchObject({ code: "target_closed" });
    const front = await f.ipc({ op: "open", tabKey, url, identity: { recoverGuestId: mount.guestId } }) as BrowserTabMount;
    expect(front).toMatchObject({ engine: "native", guestId: mount.guestId });
    expect(front.carrier).toBeUndefined();
    const shown = await f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null });
    await expect(report(shown.generation, 1)).resolves.toBe("shown");
    await expect(wait()).resolves.toMatchObject({ kind: "tab.act" });
    expect((await f.list()).find(tab => tab.tabKey === tabKey)).toMatchObject({ lease: { leaseId: pending.leaseId, state: "active" } });
    expect(view.setVisible).toHaveBeenLastCalledWith(true);
    expect(guest.loads).toEqual([url]);
    expect(guest.debugger.attach).toHaveBeenCalledTimes(paused ? 2 : 1);
    expect(mocks.createCarrier).not.toHaveBeenCalled();
    const remounted = await f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null });
    await f.ipc({ op: "close", tabKey, unmount: true });
    await expect(report(shown.generation, 2)).resolves.toBe("refused");
    await expect(report(remounted.generation, 1)).resolves.toBe("shown");
    await expect(f.nativeIpc({ op: "park", hostId: "local", tabKey, generation: remounted.generation, seq: 2 })).resolves.toBe(true);
    expect(view.setVisible).toHaveBeenLastCalledWith(false);
    expect(guest.dead).toBe(false);
    await f.ipc({ op: "close", tabKey });
    expect(guest.dead).toBe(true);
  });
  it.runIf(process.platform === "win32")("native host services use private tickets and independent owner identity partitions", async () => {
    const f = fixture(["local"], true, {}, true);
    const daemon = f.connections.get("local")!.daemon, client = daemon.activeClient();
    daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy", "services-lifetime"] });
    let lease = 0, ticket = 0;
    client.request.mockImplementation(async (method, path) => {
      if (method === "POST" && path.endsWith("/lease")) return { leaseId: `lease-${++lease}` };
      if (method === "POST" && path.endsWith("/view-ticket"))
        return { hostLabel: `${path.split("/")[3]}.svc.localhost`, authPath: `/__cutex/auth?ticket=fixture-${++ticket}` };
      return {};
    });
    await f.enable();
    const url = "cutex:service/docs/overview", first = crypto.randomUUID(), second = crypto.randomUUID();
    const open = (tabKey: string, identity?: BrowserMountIdentity) => f.ipc({ op: "open", tabKey, url, identity }) as Promise<BrowserTabMount>;
    expect((await open("service-legacy")).engine).toBeUndefined();
    await f.ipc({ op: "close", tabKey: "service-legacy" });
    await f.ipc({ op: "open", tabKey: "native-web", url: "http://localhost:26180/" });
    await f.ipc({ op: "navigate", tabKey: "native-web", url });
    await f.ipc({ op: "navigate", tabKey: "native-web", url: "cutex:service/notes/overview" });
    expect(client.request.mock.calls.some(([method, path]) => method === "POST" && path === "/v2/services/notes/view-ticket")).toBe(true);
    await f.ipc({ op: "close", tabKey: "native-web" });
    lease = 0; ticket = 0;
    f.contentView.addChildView.mockClear();
    await f.ipc({ op: "nativeTabs", features: { services: true } });
    const identity = await mocks.handlers.get(BROWSER_IDENTITY_CHANNEL)!({ sender: f.owner, senderFrame: f.owner.mainFrame },
      { op: "create", name: "Service fixture", color: "teal" });
    await expect(open(first)).resolves.toMatchObject({ engine: "native", partition: "persist:browser-local" });
    await expect(open(second, { browserIdentityId: identity.id })).resolves.toMatchObject({ engine: "native", partition: `persist:browser-id-${identity.id}-local` });
    const [a, b] = f.contentView.addChildView.mock.calls.map(([view]) => view.webContents);
    await until(() => !!a?.loads.length && !!b?.loads.length);
    expect(a!.session).not.toBe(b!.session);
    expect(a!.loads).toEqual(["http://docs.svc.localhost:26111/__cutex/auth?ticket=fixture-1"]);
    expect(b!.loads).toEqual(["http://docs.svc.localhost:26111/__cutex/auth?ticket=fixture-2"]);
    expect(JSON.stringify(f.events)).not.toContain("ticket=fixture");
    expect(JSON.stringify(await f.list())).not.toContain("ticket=fixture");
    await f.ipc({ op: "close", tabKey: first });
    expect(client.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/lease-1");
    expect(b!.dead).toBe(false);
  });
  it.runIf(process.platform === "win32").each(["visible", "parked", "paused"])("services off preserves the native service when %s", async state => {
    const f = fixture(["local"], true, {}, true);
    const daemon = f.connections.get("local")!.daemon, client = daemon.activeClient();
    daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy"] });
    client.request.mockResolvedValue({ hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=fixture" });
    await f.enable();
    await f.ipc({ op: "nativeTabs", enabled: true, held: true, features: { services: true } });
    const tabKey = crypto.randomUUID(), url = "cutex:service/docs/overview";
    const mount = await f.ipc({ op: "open", tabKey, url }) as BrowserTabMount;
    const guest = f.contentView.addChildView.mock.lastCall![0].webContents;
    await until(() => guest.loads.length === 1);
    const pending = await pendingOwnerGrant(f, tabKey);
    const leaseId = pending.leaseId;
    await f.ipc({ op: "holdReady", tabKey, leaseId, held: true }); await pending.grant;
    const present = () => f.nativeIpc({ op: "present", hostId: "local", tabKey, desk: null });
    const report = (generation: number, seq: number) => f.nativeIpc({ op: "report", hostId: "local", tabKey, generation, seq, rect, clip: rect });
    const shown = state === "visible" ? await present() : null;
    if (shown) await expect(report(shown.generation, 1)).resolves.toBe("shown");
    else await f.ipc({ op: "toBackground", tabKey });
    if (state === "paused") await f.ipc({ op: "pauseLease", tabKey, leaseId });
    await f.ipc({ op: "nativeTabs", features: { services: false } });
    expect(f.events.findLast(event => event.tabKey === tabKey && event.kind === "reveal")?.guestId).toBe(shown ? undefined : mount.guestId);
    if (state === "paused") await f.ipc({ op: "resumeLease", tabKey, leaseId, settings: DEFAULT_BROWSER_CONTROL_SETTINGS });
    await expect(f.ipc({ op: "toBackground", tabKey })).rejects.toMatchObject({ code: "unsupported_operation" });
    const front = shown ?? await present();
    await expect(report(front.generation, shown ? 2 : 1)).resolves.toBe("shown");
    expect((await f.list()).find(tab => tab.tabKey === tabKey)).toMatchObject({ guestId: mount.guestId, lease: { leaseId, state: "active" } });
    expect(guest.loads).toHaveLength(1);
    const legacy = await f.ipc({ op: "open", tabKey: crypto.randomUUID(), url }) as BrowserTabMount;
    expect(legacy.engine).toBeUndefined();
  });
  it.runIf(process.platform === "win32")("native WhatsApp reads only its designated owner tab and stops when the preview is switched off", async () => {
    vi.useFakeTimers();
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    mocks.encryptionAvailable.mockReturnValue(true);
    mocks.startProxy.mockResolvedValue({ port: 26391, credentials: { username: "fixture", password: "fixture", realm: "fixture" },
      isPublicBrowserUrl: (url: string) => url === "https://web.whatsapp.com/", close: vi.fn(async () => {}) });
    const f = fixture(["local"], true, {}, true), client = f.connections.get("local")!.daemon.activeClient();
    client.request.mockImplementation(async (_method, path) => {
      if (path.endsWith("/notification-settings")) return { settings: {}, credentialConfigured: false };
      if (path.endsWith("/notification-credential")) return { token: "ctsvc1_" + "a".repeat(43) };
      return { service: { runtime: "integration" } };
    });
    await f.enable();
    const url = "https://web.whatsapp.com/";
    expect((await f.ipc({ op: "open", tabKey: "wa-legacy", url })).engine).toBeUndefined();
    await f.ipc({ op: "close", tabKey: "wa-legacy" });
    await f.ipc({ op: "nativeTabs", features: { whatsApp: true } });
    await f.ipc({ op: "whatsAppModule", enabled: true });
    const watchKey = crypto.randomUUID(), otherKey = crypto.randomUUID();
    for (const tabKey of [watchKey, otherKey])
      await expect(f.ipc({ op: "open", tabKey, url })).resolves.toMatchObject({ engine: "native" });
    const [watch, other] = f.contentView.addChildView.mock.calls.map(([view]) => view.webContents);
    await until(() => watch?.getURL() === url && other?.getURL() === url);
    watch!.executeJavaScriptInIsolatedWorld.mockResolvedValue({ state: "ready", total: 0, rows: [] });
    await expect(f.ipc({ op: "setWhatsAppWatch", tabKey: watchKey, enabled: true, preview: false }))
      .resolves.toMatchObject({ tabKey: watchKey, enabled: true });
    await vi.advanceTimersByTimeAsync(300);
    const reads = (guest: ContentsMock) =>
      guest.executeJavaScriptInIsolatedWorld.mock.calls.filter(([world]) => world === WHATSAPP_WORLD).length;
    const before = reads(watch!);
    expect(before).toBeGreaterThan(0);
    expect(reads(other!)).toBe(0);
    expect(watch!.setBackgroundThrottling).toHaveBeenLastCalledWith(false);
    await f.ipc({ op: "nativeTabs", features: { whatsApp: false } });
    expect(watch!.setBackgroundThrottling).toHaveBeenLastCalledWith(true);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(reads(watch!)).toBe(before);
    expect(reads(other!)).toBe(0);
  });
  it.runIf(process.platform === "win32")("Esc in a focused native page returns focus to the app; the app's shortcuts reach the app, not the page", async () => {
    const f = fixture(["local"], true, {}, true); await f.enable();
    await f.ipc({ op: "open", tabKey: "card-keys", url: "http://localhost:26180/" });
    const view = f.contentView.addChildView.mock.calls[0]![0] as unknown as { webContents: ContentsMock };
    await f.nativeIpc({ op: "shortcuts", desk: null, combos: ["Mod+KeyK", "Alt+Digits", "Slash"] });
    const key = (input: Record<string, unknown>) => { const event = { preventDefault: vi.fn() }; view.webContents.emit("before-input-event", event, input); return event.preventDefault.mock.calls.length > 0; };
    expect(key({ type: "keyDown", key: "k", code: "KeyK", control: true })).toBe(true);
    expect(f.owner.focus).toHaveBeenCalled();
    expect(f.owner.sendInputEvent).toHaveBeenCalledWith({ type: "keyDown", keyCode: "K", modifiers: ["control"] });
    expect(key({ type: "keyDown", key: "3", code: "Digit3", alt: true })).toBe(true);
    // Typing stays in the page: bare keys (a bare-key app binding included), Shift, editing combos.
    f.owner.sendInputEvent.mockClear();
    expect(key({ type: "keyDown", key: "/", code: "Slash" })).toBe(false);
    expect(key({ type: "keyDown", key: "c", code: "KeyC", control: true })).toBe(false);
    expect(key({ type: "keyDown", key: "K", code: "KeyK", shift: true })).toBe(false);
    expect(f.owner.sendInputEvent).not.toHaveBeenCalled();
    f.owner.focus.mockClear();
    key({ type: "keyDown", key: "Escape", code: "Escape" });
    expect(f.owner.focus).toHaveBeenCalledOnce();
  });
  it.runIf(process.platform === "win32")("a press on the page right after an app click waits for the app: dropped under its overlay, replayed otherwise (VM 2026-12-08)", async () => {
    const f = fixture(["local"], true, {}, true); await f.enable();
    await f.ipc({ op: "open", tabKey: "card-hold", url: "http://localhost:26180/" });
    const view = f.contentView.addChildView.mock.calls[0]![0] as unknown as { webContents: ContentsMock };
    const { generation } = await f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-hold", desk: null });
    await expect(f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-hold", generation, seq: 1, rect, clip: rect })).resolves.toBe("shown");
    const press = (type = "mouseDown") => { const event = { preventDefault: vi.fn() }; view.webContents.emit("before-mouse-event", event, { type, x: 30, y: 40, button: "left", clickCount: 1 }); return event.preventDefault.mock.calls.length > 0; };
    // No app input just before: the page gets it at once.
    expect(press()).toBe(false); expect(press("mouseUp")).toBe(false);
    // The app renderer's long poll; an app click; a fast press on the page is held and the poll answers with a probe.
    const wait = f.nativeIpc({ op: "hold-wait", desk: null }); await new Promise(resolve => setTimeout(resolve, 0));
    f.owner.emit("before-mouse-event", {}, { type: "mouseDown" }); f.owner.emit("before-mouse-event", {}, { type: "mouseUp" });
    expect(press()).toBe(true); expect(press("mouseUp")).toBe(true);
    const { nonce } = await wait;
    expect(nonce).toEqual(expect.any(Number));
    // The app's overlay opened (main hid the page): the held click never reaches the page.
    await f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:9", open: true });
    await f.nativeIpc({ op: "settled", desk: null, nonce });
    expect(view.webContents.sendInputEvent).not.toHaveBeenCalled();
    await f.nativeIpc({ op: "occlusion", desk: null, reason: "menu:9", open: false });
    // Next time nothing opens: replayed in order once the app settled.
    const next = f.nativeIpc({ op: "hold-wait", desk: null }); await new Promise(resolve => setTimeout(resolve, 0));
    f.owner.emit("before-input-event", {}, { type: "keyDown" });
    expect(press()).toBe(true); expect(press("mouseUp")).toBe(true);
    const probe = await next;
    await f.nativeIpc({ op: "settled", desk: null, nonce: probe.nonce });
    expect(view.webContents.sendInputEvent.mock.calls.map(([input]) => (input as { type: string }).type)).toEqual(["mouseDown", "mouseUp"]);
    expect(view.webContents.sendInputEvent).toHaveBeenCalledWith({ type: "mouseDown", x: 30, y: 40, button: "left", clickCount: 1 });
    // Bad shapes are refused.
    await expect(f.nativeIpc({ op: "settled", desk: null, nonce: "1" })).rejects.toMatchObject({ code: "invalid_request" });
  });
  // r49 P3 3 / 4: a display's scale changes under the window; the module goes away with a press held and a poll open.
  it.runIf(process.platform === "win32")("re-snaps on display-metrics-changed; dispose ends the hold timers, the open poll and the display listener", async () => {
    const f = fixture(["local"], true, {}, true); await f.enable();
    await f.ipc({ op: "open", tabKey: "card-scale", url: "http://localhost:26180/" });
    const view = f.contentView.addChildView.mock.calls[0]![0] as unknown as { webContents: ContentsMock; setBounds: Mock };
    const { generation } = await f.nativeIpc({ op: "present", hostId: "local", tabKey: "card-scale", desk: null });
    f.owner.zoom = 1.25;
    await f.nativeIpc({ op: "report", hostId: "local", tabKey: "card-scale", generation, seq: 1, rect, clip: rect });
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 14, y: 26, width: 498, height: 374 });
    expect(mocks.displayListeners).toHaveLength(1);
    // The display goes to 125 %: DIP (13, 25)–(513, 400) inward to multiples of 4.
    mocks.scale = 1.25;
    for (const run of mocks.displayListeners) run();
    expect(view.setBounds).toHaveBeenLastCalledWith({ x: 16, y: 28, width: 496, height: 372 });
    // A held press (the renderer never answers) and an open poll when the module is disposed.
    const wait = f.nativeIpc({ op: "hold-wait", desk: null }); await new Promise(resolve => setTimeout(resolve, 0));
    vi.useFakeTimers();
    f.owner.emit("before-mouse-event", {}, { type: "mouseDown" });
    const event = { preventDefault: vi.fn() };
    view.webContents.emit("before-mouse-event", event, { type: "mouseDown", x: 30, y: 40, button: "left", clickCount: 1 });
    expect(event.preventDefault).toHaveBeenCalled();
    await expect(wait).resolves.toEqual({ nonce: expect.any(Number) });
    const poll = f.nativeIpc({ op: "hold-wait", desk: null }); await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    f.owner.close();
    await expect(poll).resolves.toBeNull();
    expect(mocks.displayListeners).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(view.webContents.sendInputEvent).not.toHaveBeenCalled();
  });
});

describe("internal native browser engine", () => {
  const binding = { hostId: "local", epoch: "epoch-local" };
  const request = { binding, tabKey: "native-test", url: "http://localhost:26180/" };

  it("is Windows-only and preserves the default webview entry", async () => {
    expect(nativeBrowserViewsEnabled(false, "win32")).toBe(false);
    expect(nativeBrowserViewsEnabled(true, "win32")).toBe(true);
    expect(nativeBrowserViewsEnabled(true, "linux")).toBe(false);
    expect(nativeBrowserViewsEnabled(true, "darwin")).toBe(false);
    const f = fixture();
    await f.enable();
    await expect(f.native.openNativeTab(request)).rejects.toMatchObject({ code: "unsupported_operation" });
    expect((await f.mount()).guest.loads).toEqual([request.url]);
    expect(f.contentView.addChildView).not.toHaveBeenCalled();
  });

  it.runIf(process.platform === "win32")("keeps native tabs private, authenticates exact guests, and retires the old epoch", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(["local"], true, {}, true);
    await f.enable();
    const opened = await f.native.openNativeTab(request);
    const view = f.contentView.addChildView.mock.calls[0]![0];
    expect(view.setVisible).toHaveBeenCalledWith(false);
    expect(view.webContents.id).toBe(opened.webContentsId);
    expect(view.webContents.session).toBe(mocks.sessions.get("persist:browser-local"));
    expect(await f.list()).toEqual([]);
    expect(f.events.filter(event => event.tabKey === request.tabKey)).toEqual([]);
    await expect(f.ipc({ op: "close", tabKey: request.tabKey })).rejects.toMatchObject({ code: "target_closed" });
    const challenge = (contents: ContentsMock) => {
      const callback = vi.fn();
      const info = { isProxy: true, host: "127.0.0.1", port: 26391, scheme: "basic", realm: "test-realm" };
      for (const fn of mocks.appListeners.get("login") ?? []) fn({ preventDefault() {} }, contents, {}, info, callback);
      return callback.mock.calls;
    };
    expect(challenge(view.webContents)).toEqual([["test-only", "not-a-real-credential"]]);
    expect(challenge(new ContentsMock(view.webContents.session))).toEqual([[]]);
    expect(challenge(f.owner)).toEqual([[]]);
    f.connections.get("local")!.routingEpoch = "epoch-next";
    expect(challenge(view.webContents)).toEqual([]);
    syncBrowserHosts();
    expect(f.contentView.removeChildView).toHaveBeenCalledExactlyOnceWith(view);
    expect(view.webContents.dead).toBe(true);
    const next = await f.native.openNativeTab({ ...request, binding: { ...binding, epoch: "epoch-next" } });
    expect(next.guestId).not.toBe(opened.guestId);
    f.native.closeNativeTab(opened.guestId);
    expect(f.contentView.addChildView.mock.lastCall![0].webContents.dead).toBe(false);
  });

  it.runIf(process.platform === "win32")("cancels deferred creation if the owning renderer crashes, and reclaims a crashed page", async () => {
    const f = fixture(["local"], true, {}, true);
    await f.enable();
    const gate = deferred<void>();
    const browserSession = mocks.sessions.get("persist:browser-local") as SessionMock;
    browserSession.setProxy.mockImplementationOnce(() => gate.promise);
    const pending = f.native.openNativeTab(request);
    const rejected = expect(pending).rejects.toMatchObject({ code: "lease_revoked" });
    await until(() => browserSession.setProxy.mock.calls.length > 0);
    f.owner.emit("render-process-gone", {}, { reason: "crashed" });
    gate.resolve();
    await rejected;
    expect(f.contentView.addChildView).not.toHaveBeenCalled();
    f.owner.emit("did-start-navigation", {}, "app://desktop", false, true);
    await f.enable();
    const opened = await f.native.openNativeTab(request);
    const first = f.contentView.addChildView.mock.lastCall![0];
    first.webContents.emit("render-process-gone", {}, { reason: "crashed" });
    expect(f.contentView.removeChildView).toHaveBeenCalledWith(first);
    expect(first.webContents.dead).toBe(true);
    const reclaimed = await f.native.openNativeTab(request);
    expect(reclaimed.guestId).toBe(opened.guestId);
    expect(reclaimed.webContentsId).not.toBe(opened.webContentsId);
    const second = f.contentView.addChildView.mock.lastCall![0];
    first.webContents.emit("destroyed");
    expect(second.webContents.dead).toBe(false);
    f.native.closeNativeTab(reclaimed.guestId);
    expect(second.webContents.dead).toBe(true);
  });
});

async function serviceModelFixture(kind: "local" | "ssh" | "dev-direct" = "local") {
  const f = fixture(["local"], true, { local: kind }), connection = f.connections.get("local")!, client = connection.daemon.activeClient();
  connection.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy", "services-lifetime"] });
  const tickets = new Map<string, string>(); let sequence = 0;
  const respond = async (method: string, path: string, options?: unknown): Promise<unknown> => {
    const slug = path.split("/")[3]!;
    if (path.endsWith("/view-ticket")) {
      const body = (options as { body: { path: string; start: boolean } }).body;
      const authPath = `/__cutex/auth?ticket=dummy-${++sequence}`;
      tickets.set(`http://${slug}.svc.localhost:26111${authPath}`, `http://${slug}.svc.localhost:26111${body.path}`);
      return { hostLabel: `${slug}.svc.localhost`, authPath };
    }
    if (method === "POST" && path.endsWith("/lease")) return { leaseId: `svc-${slug}` };
    return {};
  };
  client.request.mockImplementation(respond);
  // Remote browser bootstrap must not use a direct desktop-loopback document.
  await f.enable(); const { guest, reserved } = await f.mount("owner-one", kind === "ssh" ? "about:blank" : "http://localhost:26180/");
  const commit = (url: string) => { guest.url = tickets.get(url) ?? url; guest.emit("did-navigate", {}, guest.url); };
  vi.spyOn(guest, "loadURL").mockImplementation(async url => { guest.loads.push(url); commit(url); });
  guest.debugger.sendCommand.mockImplementation(async (method, params: any) => { if (method === "Page.navigate") commit(params.url); return {}; });
  const pending = await pendingOwnerGrant(f);
  await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
  const run = (url: string, ctx = context()) => ({ ctx, result: f.peer().options.execute(command(f.peer(), { kind: "tab.navigate", url },
    { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }), ctx.value) });
  return { ...f, connection, client, guest, reserved, pending, run, respond };
}

describe("model service navigation uses guarded main bootstrap", () => {
  it.each([true, false])("a navigation start fences the batch before commit when mainFrame=%s", async isMainFrame => {
    const f = await serviceModelFixture("local");
    const originalUrl = f.guest.url;
    const nextUrl = new URL("/next", originalUrl).href;
    let emitted = false;
    f.guest.debugger.sendCommand.mockImplementation(async method => {
      if (method === "Page.createIsolatedWorld") return { executionContextId: 1 };
      if (method === "Runtime.evaluate") return { result: { value: "complete" } };
      if (method !== "Page.getFrameTree") return {};
      if (!emitted) {
        emitted = true;
        f.guest.emit("did-start-navigation", { url: nextUrl, isSameDocument: false, isMainFrame });
      }
      return { frameTree: { frame: { id: "main", url: originalUrl } } };
    });
    const wait = { kind: "wait", condition: { kind: "load", state: "load" } } as const;
    const result = await f.peer().options.execute(command(f.peer(), { kind: "tab.actBatch", actions: [wait, wait, wait] },
      { leaseId: f.pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: f.reserved.guestId } }), context().value);
    expect(f.guest.url).toBe(originalUrl);
    expect(result).toMatchObject(isMainFrame ? { stopReason: "navigation_started",
      steps: [{ status: "done" }, { status: "not_run" }, { status: "not_run" }] }
      : { steps: [{ status: "done" }, { status: "done" }, { status: "done" }] });
  });

  it.each(["local", "ssh", "dev-direct"] as const)("%s resolves a cutex:service wait URL to its live port without performing navigation", async kind => {
    const f = await serviceModelFixture(kind), alias="cutex:service/docs/encoded%252Fpart%3Fq%3Da%2526b";
    await f.run(alias).result;
    f.guest.debugger.sendCommand.mockClear(); f.client.request.mockClear();
    f.guest.debugger.sendCommand.mockImplementation(async method => method === "Page.getFrameTree"
      ? {frameTree:{frame:{id:"main",url:f.guest.url}}} : {});
    const result=await f.peer().options.execute(command(f.peer(), {kind:"tab.act",action:{kind:"wait",condition:{kind:"url",url:alias}}},
      {leaseId:f.pending.leaseId,target:{hostId:"local",deviceId:f.peer().options.deviceId,guestId:f.reserved.guestId}}),context().value);
    expect(result).toMatchObject({kind:"tab.act"});
    expect(f.guest.debugger.sendCommand.mock.calls.some(([method])=>method==="Page.getFrameTree")).toBe(true);
    expect(f.guest.debugger.sendCommand.mock.calls.some(([method])=>method==="Page.navigate" || method.startsWith("Input."))).toBe(false);
    expect(f.client.request).not.toHaveBeenCalled();
  });
  it.each(["http://docs.svc.localhost:26111/__cutex/auth", "http://docs.svc.localhost:26111/a/../%5f%5fcutex/auth",
    "cutex:service/docs/a/../%255f%255fcutex/auth", "cutex:service/docs/%252e%252e/__cutex/auth"])("agent open rejects normalized private service endpoint before allocating: %s", async url => {
    const f=fixture(); await f.enable(); const peer=f.peer();
    await expect(peer.options.execute(command(peer,{kind:"tabs.open",url}),context().value)).rejects.toMatchObject({code:"permission_denied"});
    expect(await f.list()).toEqual([]); expect(mocks.storageWrites).toEqual([]); expect(peer.grantLease).not.toHaveBeenCalled();
    expect(f.events.some(event=>event.kind==="agent-open")).toBe(false);
  });
  it.each(["local", "ssh", "dev-direct"] as const)("%s resolves cutex:service navigate through its current connection port without double decoding", async kind => {
    const f = await serviceModelFixture(kind);
    const result = await f.run("cutex:service/docs/encoded%252Fpart%3Fq%3Da%2526b").result;
    expect(result).toMatchObject({ kind: "tab.navigate", url: "http://docs.svc.localhost:26111/encoded%2Fpart?q=a%26b" });
    expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/encoded%2Fpart?q=a%26b", start: true, routing: "host" } });
    expect(JSON.stringify(result)).not.toMatch(/__cutex|ticket|dummy/);
  });
  it("an intermediate private auth navigation never becomes the public URL or service retry path", async () => {
    const f = await serviceModelFixture();
    f.guest.debugger.sendCommand.mockImplementation(async (method, params: any) => {
      if (method === "Page.navigate") { f.guest.url = params.url; f.guest.emit("did-navigate", {}, params.url); }
      return {};
    });
    const result = await f.run("http://docs.svc.localhost:26111/next?q=one").result;
    expect(f.guest.url).toContain("/__cutex/auth?ticket=dummy-");
    expect(result).toMatchObject({ url: "http://docs.svc.localhost:26111/next?q=one" });
    expect(JSON.stringify(await f.list())).not.toMatch(/__cutex|ticket|dummy-/);
    const publicUrl = "http://docs.svc.localhost:26111/next?q=one";
    f.guest.session.response(f.guest, publicUrl, 401, { "X-Cutex-Service-Auth": ["ticket-required"] }); await flush();
    expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/next?q=one", start: false, routing: "host" } });
  });
  it("starts a stopped/new service before navigating, keeps auth URL private, and transfers renewal on a new slug", async () => {
    const f = await serviceModelFixture();
    f.client.request.mockImplementation(async (method, path, options) => {
      if (path.endsWith("/view-ticket") && !(options as { body: { start: boolean } }).body.start) throw Error("stopped service requires explicit start");
      return f.respond(method, path, options);
    });
    const result = await f.run("http://docs.svc.localhost:26111/first").result;
    expect(result).toMatchObject({ kind: "tab.navigate", url: "http://docs.svc.localhost:26111/first" });
    expect(JSON.stringify(result)).not.toContain("ticket");
    expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/lease", { body: { holder: "desktop-browser" } });
    expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/first", start: true, routing: "host" } });
    const nav = f.guest.debugger.sendCommand.mock.calls.find(([method]) => method === "Page.navigate")!;
    expect(nav[1]).toEqual({ url: "http://docs.svc.localhost:26111/__cutex/auth?ticket=dummy-1" });
    expect(f.owner.executeJavaScriptInIsolatedWorld).toHaveBeenCalled();
    await f.run("http://reports.svc.localhost:26111/next").result;
    expect(f.client.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/svc-docs");
    expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/reports/lease", { body: { holder: "desktop-browser" } });
  });
  it("each explicit model navigation resets both bounded authentication retry counters", async () => {
    const f = await serviceModelFixture();
    for (const path of ["/first", "/second"]) {
      const url = `http://docs.svc.localhost:26111${path}`;
      await f.run(url).result;
      f.guest.session.response(f.guest, url, 401, { "X-Cutex-Service-Auth": ["ticket-required"] }); await flush();
      expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path, start: false, routing: "host" } });
      const count = f.client.request.mock.calls.filter(([, route]) => route.endsWith("/view-ticket")).length;
      f.guest.session.response(f.guest, url, 401, { "X-Cutex-Service-Auth": ["ticket-required"] }); await flush();
      expect(f.client.request.mock.calls.filter(([, route]) => route.endsWith("/view-ticket"))).toHaveLength(count);
    }
    expect(f.client.request.mock.calls.filter(([, route]) => route.endsWith("/view-ticket"))).toHaveLength(4);
  });
  it("service renewal outlives the completed tool deadline without retaining tool authority", async () => {
    vi.useFakeTimers(); const f = await serviceModelFixture(); await f.run("http://docs.svc.localhost:26111/").result;
    await vi.advanceTimersByTimeAsync(60_001);
    expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/lease/svc-docs");
    expect(f.client.request).not.toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/svc-docs");
  });
  it.each(["cancel", "epoch"])("a late bootstrap after %s cannot dispatch a ticket or reacquire control", async mode => {
    const f = await serviceModelFixture(), reply = deferred<unknown>();
    f.client.request.mockImplementation(async (method, path, options) => path.endsWith("/view-ticket") ? reply.promise : f.respond(method, path, options));
    const run = f.run("http://docs.svc.localhost:26111/"); const rejected = expect(run.result).rejects.toBeDefined();
    await until(() => f.client.request.mock.calls.some(([, path]) => path.endsWith("/view-ticket")));
    if (mode === "cancel") run.ctx.controller.abort();
    else { f.connection.routingEpoch = "replacement-epoch"; syncBrowserHosts(); }
    reply.resolve({ hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=dummy-late" }); await rejected; await flush();
    expect(f.guest.debugger.sendCommand.mock.calls.some(([method]) => method === "Page.navigate")).toBe(false);
    expect(f.client.request).toHaveBeenCalledWith("DELETE", "/v2/services/docs/lease/svc-docs");
  });
  it("recovers host capabilities but requires a fresh owner grant before any service command", async () => {
    const f = await serviceModelFixture();
    f.connection.daemon.currentState.kind = "unreachable"; syncBrowserHosts(); await flush();
    f.connection.daemon.currentState.kind = "connected"; syncBrowserHosts(); await until(() => f.peer().online);
    await expect(f.run("http://docs.svc.localhost:26111/").result).rejects.toMatchObject({ code: "lease_revoked" });
    expect(f.client.request).not.toHaveBeenCalled();
    const pending = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    const peer = f.peer();
    await peer.options.execute(command(peer, { kind: "tab.navigate", url: "http://docs.svc.localhost:26111/recovered" },
      { leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: f.reserved.guestId } }), context().value);
    expect(f.connection.daemon.capabilities.mock.calls.length).toBeGreaterThan(1);
    expect(f.client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/recovered", start: true, routing: "host" } });
  });
});

describe("installed I3 per-host relay lifetime", () => {
  it("stays absent while disabled and creates one relay per actual HostConnection/client", async () => {
    const f = fixture(["local", "dev-b"]); syncBrowserHosts(); await flush(); expect(mocks.relays).toHaveLength(0);
    await f.enable(); expect(mocks.relays).toHaveLength(2); expect(mocks.device).toHaveBeenCalledOnce();
    for (const id of ["local", "dev-b"]) expect(f.peer(id).options.client).toBe(f.connections.get(id)!.daemon.activeClient());
    expect(f.peer("local").options.client).not.toBe(f.peer("dev-b").options.client);
    syncBrowserHosts(); syncBrowserHosts(); await flush(); expect(mocks.relays).toHaveLength(2);
    await f.ipc({ op: "setEnabled", enabled: false });
    for (const peer of mocks.relays) { expect(peer.dispose).toHaveBeenCalledOnce(); expect(peer.online).toBe(false); }
    await expect(f.ipc({ op: "list" })).rejects.toThrow("module_disabled");
  });
  it("missing capability never constructs a relay or writes device storage", async () => {
    const f = fixture(["local"], false); await f.ipc({ op: "setEnabled", enabled: true }); await flush();
    expect(mocks.relays).toHaveLength(0); expect(mocks.device).not.toHaveBeenCalled();
  });
  it.each(["epoch", "generation", "disconnect", "remove"])("%s retires only the affected host relay and its authority", async change => {
    const f = fixture(["local", "dev-b"]); await f.enable();
    const first = await f.mount(), second = await f.mount("other", "http://localhost:26181/", "dev-b");
    const pending = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    const old = f.peer(), unaffected = f.peer("dev-b"), conn = f.connections.get("local")!;
    if (change === "epoch") conn.routingEpoch = "epoch-replaced";
    if (change === "generation") conn.daemon.generation++;
    if (change === "disconnect") conn.daemon.currentState.kind = "unreachable";
    if (change === "remove") f.connections.delete("local");
    syncBrowserHosts(); await flush();
    expect(old.dispose).toHaveBeenCalledOnce(); expect(old.options.localLeases()).toEqual([]);
    expect(f.events.filter(event => event.guestId === first.reserved.guestId).at(-1)?.control).toBeUndefined();
    expect(first.guest.debugger.isAttached()).toBe(false);
    expect(unaffected.dispose).not.toHaveBeenCalled(); expect(second.guest.dead).toBe(false);
    // Daemon health/generation revokes agent authority but preserves the owner's DOM.
    // A different host connection still retires the old page.
    expect(first.guest.dead).toBe(change !== "disconnect" && change !== "generation");
  });
});

describe("installed I3 owner two-phase grants and IPC identity", () => {
  it.each([false, true])("SSH desktop loopback cannot be owner- or claim-granted (remembered=%s)", async remembered => {
    const f = fixture(["ssh-one"], true, { "ssh-one": "ssh" }); await f.enable();
    await mountDesktopLoopback(f, remembered);
    const row = (await f.list())[0]!;
    expect(row.desktopLoopback).toBe(true);
    for (const approvalId of [undefined, "apr-desktop"]) {
      await expect(f.ipc({ op: "grantAgent", tabKey: row.tabKey, sessionId: "session-one", settings: DEFAULT_BROWSER_CONTROL_SETTINGS,
        ...(approvalId ? { approvalId } : {}), expected: { guestId: row.guestId, pageGeneration: row.pageGeneration } })).rejects.toMatchObject({ code: "remote_loopback" });
    }
    expect(f.peer().grantLease).not.toHaveBeenCalled();
  });
  it.each([false, true])("agent tabs exclude an SSH desktop loopback page (remembered=%s)", async remembered => {
    const f = fixture(["ssh-one"], true, { "ssh-one": "ssh" }); await f.enable();
    if (remembered) await f.ipc({ op: "desktopLoopback", enabled: true });
    const { guest, reserved } = await f.mount("owner-one", "about:blank"), pending = await pendingOwnerGrant(f, "owner-one", "ssh-one");
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    guest.url = "http://127.0.0.1:59273/"; guest.emit("did-navigate", {}, guest.url);
    expect((await f.list())[0]).toMatchObject({ desktopLoopback: true, lease: { leaseId: pending.leaseId } });
    guest.debugger.sendCommand.mockClear();
    await expect(f.peer().options.execute(command(f.peer(), { kind: "tab.snapshot" }, { leaseId: pending.leaseId,
      target: { hostId: "ssh-one", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }), context().value)).rejects.toMatchObject({ code: "permission_denied" });
    expect(guest.debugger.sendCommand).not.toHaveBeenCalled();
  });
  it("owner navigation to SSH desktop loopback revokes an existing grant before loading", async () => {
    const f = fixture(["ssh-one"], true, { "ssh-one": "ssh" }); await f.enable();
    const { guest, reserved } = await f.mount("owner-one", "about:blank"), pending = await pendingOwnerGrant(f, "owner-one", "ssh-one");
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    await f.ipc({ op: "desktopLoopback", enabled: true });
    await f.ipc({ op: "navigate", tabKey: "owner-one", url: "http://127.0.0.1:59273/" });
    expect(guest.loads.at(-1)).toBe("http://127.0.0.1:59273/");
    expect((await f.list())[0]).toMatchObject({ desktopLoopback: true });
    expect((await f.list())[0]?.lease).toBeUndefined();
    expect(f.peer().revokeLease).toHaveBeenCalledWith(pending.leaseId);
    await expect(f.peer().options.execute(command(f.peer(), { kind: "tab.snapshot" }, { leaseId: pending.leaseId,
      target: { hostId: "ssh-one", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }), context().value)).rejects.toMatchObject({ code: "lease_revoked" });
  });
  it("main rejects a consented old document before contacting the lease peer", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(); const row = (await f.list())[0]!;
    guest.emit("did-navigate", {}, guest.getURL());
    await expect(f.ipc({ op: "grantAgent", tabKey: row.tabKey, sessionId: "session-one", settings: DEFAULT_BROWSER_CONTROL_SETTINGS,
      expected: { guestId: row.guestId, pageGeneration: row.pageGeneration } })).rejects.toMatchObject({ code: "stale_request" });
    expect(f.peer().grantLease).not.toHaveBeenCalled();
  });
  it("main detects same-URL reload while the pending grant waits for a hold", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(); const pending = await pendingOwnerGrant(f);
    guest.emit("did-start-navigation", {}, guest.getURL(), false, true);
    await expect(f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true })).rejects.toMatchObject({ code: "stale_connection" });
    // The owner's grant call learns why it ended, not a bare revocation.
    await expect(pending.grant).rejects.toMatchObject({ code: "stale_connection" });
    expect(f.peer().activateLease).not.toHaveBeenCalled(); expect(guest.debugger.attach).not.toHaveBeenCalled();
  });
  it.each(BROWSER_OWNER_INPUT_KINDS)("0.1.3 co-control: owner %s (capture IPC, guest mouse / keyboard) never pauses the grant", async kind => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    const input = { op: "ownerInput", tabKey: "owner-one", kind };
    for (const source of [{ frame: {} }, { frame: null }, { sender: guest }])
      await expect(f.ipc(input, source)).rejects.toThrow("untrusted_sender");
    await f.ipc(input, { epoch: "old" }); await flush();
    for (const type of ["mouseDown", "mouseUp", "mouseMove", "mouseWheel"]) guest.emit("before-mouse-event", {}, { type });
    guest.emit("before-input-event", {}, { type: "keyDown" });
    expect((await f.list())[0]?.control?.state).toBe("granted");
    expect(f.peer().revokeLease).not.toHaveBeenCalled();
  });

  it("0.1.3: explicit pause keeps the lease; one-click resume continues the same lease; revoke is separate; pause stops the agent's turn (059)", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    await f.ipc({ op: "pauseLease", tabKey: "owner-one", leaseId: "someone-else" });
    expect((await f.list())[0]?.control?.state).toBe("granted");
    const stopTurn = (f.connections.get("local")!.daemon as unknown as { stopTurn: Mock }).stopTurn;
    expect(stopTurn).not.toHaveBeenCalled();
    await f.ipc({ op: "pauseLease", tabKey: "owner-one", leaseId: pending.leaseId }); await flush();
    expect(stopTurn).toHaveBeenCalledExactlyOnceWith("session-one");
    const paused = (await f.list())[0]!;
    expect(paused.control?.state).toBe("paused"); expect(paused.lease?.leaseId).toBe(pending.leaseId);
    expect(guest.debugger.isAttached()).toBe(false); expect(f.peer().revokeLease).not.toHaveBeenCalled();
    await f.ipc({ op: "resumeLease", tabKey: "owner-one", leaseId: pending.leaseId, settings: DEFAULT_BROWSER_CONTROL_SETTINGS });
    const resumed = (await f.list())[0]!;
    expect(resumed.control?.state).toBe("granted"); expect(resumed.lease?.leaseId).toBe(pending.leaseId);
    expect(f.peer().activateLease).toHaveBeenCalledOnce();
    await f.ipc({ op: "pauseLease", tabKey: "missing", leaseId: pending.leaseId }); // idempotent no-op
    expect(stopTurn).toHaveBeenCalledOnce();
  });
  it("requires pending lease then exact holdReady before provider preparation and activation", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
    expect(pending.row.pool).toBe("owner"); expect(pending.row.lease?.state).toBe("pending");
    expect(guest.debugger.attach).not.toHaveBeenCalled(); expect(peer.activateLease).not.toHaveBeenCalled();
    expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    expect(peer.grantLease).toHaveBeenCalledWith(expect.objectContaining({ source: { kind: "owner" }, cutexSessionId: "session-one", guestId: pending.row.guestId }));
    const activation = deferred<RelayLease>(); peer.activateLease.mockReturnValueOnce(activation.promise);
    const held = f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
    await until(() => peer.activateLease.mock.calls.length === 1);
    expect(guest.debugger.attach).toHaveBeenCalledOnce(); expect(f.owner.executeJavaScriptInIsolatedWorld).toHaveBeenCalled();
    expect(peer.options.localLeases()[0]?.state).toBe("active"); // Relay may receive commands; execution still awaits HTTP confirmation.
    expect((await f.list())[0]?.lease?.state).toBe("pending"); // UI waits for confirmation.
    activation.resolve({ ...peer.options.localLeases()[0]!, state: "active" }); await held; await pending.grant;
    expect((await f.list())[0]?.lease?.state).toBe("active");
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
    expect(peer.activateLease).toHaveBeenCalledOnce(); expect(guest.debugger.attach).toHaveBeenCalledOnce();
  });
  it("rejects wrong frames, guest senders, forged leases and cross-host readiness without activating", async () => {
    const f = fixture(["local", "dev-b"]); await f.enable(); const { guest } = await f.mount();
    await f.mount("owner-one", "http://localhost:26181/", "dev-b"); const pending = await pendingOwnerGrant(f);
    const hold = { op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true };
    for (const source of [{ frame: {} }, { frame: null }, { sender: guest }]) {
      await expect(f.ipc({ op: "grantAgent", tabKey: "owner-one", sessionId: "session-two", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected: { guestId: pending.row.guestId, pageGeneration: pending.row.pageGeneration } }, source)).rejects.toThrow("untrusted_sender");
      await expect(f.ipc(hold, source)).rejects.toThrow("untrusted_sender");
      await expect(f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId: pending.leaseId }, source)).rejects.toThrow("untrusted_sender");
    }
    await expect(f.ipc({ ...hold, leaseId: "forged" })).rejects.toMatchObject({ code: "lease_revoked" });
    await expect(f.ipc(hold, { hostId: "dev-b" })).rejects.toMatchObject({ code: "lease_revoked" });
    await expect(f.ipc(hold, { epoch: "stale" })).rejects.toThrow("host binding");
    await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId: "forged" });
    expect((await f.list())[0]?.lease?.state).toBe("pending"); expect(f.peer().activateLease).not.toHaveBeenCalled();
    expect(guest.debugger.attach).not.toHaveBeenCalled();
    await f.ipc({ ...hold, held: false }, { epoch: "stale" }); await expect(pending.grant).rejects.toMatchObject({ code: "lease_limit" });
    expect(f.peer().options.localLeases()).toEqual([]);
  });
  it.each([false, true])("waits for activation before executing a racing command; aborted=%s", async aborted => {
    const f = fixture(); await f.enable(); const { reserved } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
    const activation = deferred<RelayLease>(); peer.activateLease.mockReturnValueOnce(activation.promise);
    const held = f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
    await until(() => peer.activateLease.mock.calls.length === 1);
    const ctx = context(), request = command(peer, { kind: "tab.release" }, { leaseId: pending.leaseId,
      target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId } });
    const execution = peer.options.execute(request, ctx.value); void execution.catch(() => {});
    await flush();
    expect(peer.revokeLease).not.toHaveBeenCalled();
    expect((await f.list())[0]?.lease?.state).toBe("pending");
    if (aborted) ctx.controller.abort();
    activation.resolve({ ...peer.options.localLeases()[0]!, state: "active" });
    await held; await pending.grant;
    if (aborted) {
      await expect(execution).rejects.toMatchObject({ code: "cancelled" });
      expect((await f.list())[0]?.lease?.state).toBe("active");
      expect(peer.revokeLease).not.toHaveBeenCalled();
    } else {
      await expect(execution).resolves.toEqual({ kind: "tab.release" });
      expect((await f.list())[0]?.lease).toBeUndefined();
      expect(peer.revokeLease).toHaveBeenCalledOnce();
    }
  });
  it("forged renderer pool and lease authority are rejected before relay calls", async () => {
    const f = fixture(); await f.enable(); await f.mount();
    await expect(f.ipc({ op: "grantAgent", tabKey: "owner-one", sessionId: "session-one", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, leaseId: "forged" })).rejects.toThrow("invalid_browser_request");
    await expect(f.ipc({ op: "open", tabKey: "new-owner", url: "http://localhost/", identity: { agentOpened: true } })).rejects.toMatchObject({ code: "permission_denied" });
    await expect(f.ipc({ op: "open", tabKey: "new-owner", url: "http://localhost/", identity: { pendingOpen: "forged" } })).rejects.toMatchObject({ code: "stale_request" });
    expect(f.peer().grantLease).not.toHaveBeenCalled(); expect(mocks.storageWrites).toEqual([]);
  });
  // Owner 2026-11-10 (「修吧」): a card tab an agent holds a lease on keeps running at full speed off screen.
  it("a leased card tab is unthrottled from grant until release; owner tabs without a lease are untouched", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), other = (await f.mount("owner-two", "http://localhost:26181/")).guest;
    expect(guest.setBackgroundThrottling).not.toHaveBeenCalled();
    const pending = await pendingOwnerGrant(f);
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
    guest.emit("did-navigate-in-page", {}, "http://localhost:26180/#two"); await flush();
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
    guest.emit("did-navigate", {}, "http://localhost:26180/two"); await flush();
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [false]]);
    await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId: pending.leaseId });
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [false], [true]]);
    guest.emit("did-navigate", {}, "http://localhost:26180/three"); await flush();
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [false], [true]]);
    expect(other.setBackgroundThrottling).not.toHaveBeenCalled();
  });
  it("a leased card tab is throttled again when the agent releases it or its host disconnects", async () => {
    const f = fixture(); await f.enable(); const { guest, reserved } = await f.mount(), peer = f.peer();
    let pending = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    const request = command(peer, { kind: "tab.release" }, { leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId } });
    await expect(peer.options.execute(request, context().value)).resolves.toEqual({ kind: "tab.release" });
    expect((await f.list())[0]?.lease).toBeUndefined();
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [true]]);
    pending = await pendingOwnerGrant(f);
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [true], [false]]);
    peer.options.revokeLocal(pending.leaseId, "stale_connection"); await flush();
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false], [true], [false], [true]]);
  });
  it("closing a leased card tab ends its lease without touching the destroyed guest", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount();
    const pending = await pendingOwnerGrant(f);
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
    guest.close(); await flush(); await expect(pending.grant).rejects.toBeTruthy();
    expect((await f.list()).some(row => row.lease)).toBe(false);
    expect(guest.setBackgroundThrottling.mock.calls).toEqual([[false]]);
  });
  it("late activation cannot resurrect a released lease or attached debugger", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
    const activation = deferred<RelayLease>(); peer.activateLease.mockReturnValueOnce(activation.promise);
    const held = f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); void held.catch(() => {});
    await until(() => peer.activateLease.mock.calls.length === 1); const active = peer.options.localLeases()[0]!;
    await f.ipc({ op: "releaseLease", tabKey: "owner-one", leaseId: pending.leaseId });
    await expect(pending.grant).rejects.toMatchObject({ code: "lease_revoked" });
    activation.resolve(active); await expect(held).rejects.toMatchObject({ code: "lease_revoked" }); await flush();
    expect(peer.options.localLeases()).toEqual([]); expect((await f.list())[0]?.lease).toBeUndefined();
    expect((await f.list()).find((row: any) => row.guestId === pending.row.guestId)?.control).toBeUndefined(); expect(guest.debugger.isAttached()).toBe(false);
  });
  it("a grant to a tab the owner cannot see ends with target_hidden, not a bare revocation (Windows E5)", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
    f.window.isVisible.mockReturnValue(false); // e.g. a Windows window fully covered by another app (Chromium occlusion)
    await expect(f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true })).rejects.toMatchObject({ code: "target_hidden" });
    await expect(pending.grant).rejects.toMatchObject({ code: "target_hidden" }); await flush();
    expect(peer.activateLease).not.toHaveBeenCalled(); expect(peer.revokeLease).toHaveBeenCalledWith(pending.leaseId);
    expect((await f.list())[0]?.lease).toBeUndefined(); expect(guest.debugger.isAttached()).toBe(false);
  });
  it("activation refusal cleans provider and local lease without retrying grant or activation", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), pending = await pendingOwnerGrant(f), peer = f.peer();
    peer.activateLease.mockRejectedValueOnce(Object.assign(Error("approval_denied"), { code: "approval_denied" }));
    await expect(f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true })).rejects.toMatchObject({ code: "approval_denied" });
    await expect(pending.grant).rejects.toMatchObject({ code: "approval_denied" }); await flush();
    expect(peer.grantLease).toHaveBeenCalledOnce(); expect(peer.activateLease).toHaveBeenCalledOnce(); expect(peer.revokeLease).toHaveBeenCalledWith(pending.leaseId);
    expect((await f.list())[0]?.control).toBeUndefined(); expect(guest.debugger.isAttached()).toBe(false);
  });
});

describe("installed I3 held background agent-open", () => {
  // 2026-11-29: the card of an agent's open let go before it mounted (close with unmount) is the desktop dropping the
  // request before it ran — stale_request, which the agent may send again; the owner closing that tab is target_closed.
  it("a pending open whose card unmounts before mounting is stale_request; the owner closing it is target_closed", async () => {
    const f = fixture(); await f.enable();
    const dropped = await pendingAgentOpen(f);
    await f.ipc({ op: "close", tabKey: dropped.intent.tabKey, unmount: true });
    await expect(dropped.result).rejects.toMatchObject({ code: "stale_request" });
    expect((await f.list()).some(row => row.tabKey === dropped.intent.tabKey)).toBe(false);
    const closed = await pendingAgentOpen(f, "http://localhost:26180/other");
    await f.ipc({ op: "close", tabKey: closed.intent.tabKey });
    await expect(closed.result).rejects.toMatchObject({ code: "target_closed" });
    expect((await f.list()).some(row => row.tabKey === closed.intent.tabKey)).toBe(false);
  });
  it("an explicit retry from an agent tab opens an owner tab without granting the agent's pool the target", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
    await until(() => open.peer.options.localLeases().length === 1);
    const lease = open.peer.options.localLeases()[0]!;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
    const previous = guest.url, target = "http://localhost:26190/private";
    const event = { url: target, isMainFrame: true, preventDefault: vi.fn() };
    guest.emit("will-navigate", event); expect(event.preventDefault).toHaveBeenCalledOnce();
    const notice = f.events.at(-1)!.blockedNavigation!; expect(notice.canOpen).toBe(true);
    await f.ipc({ op: "openBlockedNavigation", tabKey: open.intent.tabKey, id: notice.id });
    const recovery = f.events.findLast(event => event.kind === "new-tab")!;
    expect(recovery).toMatchObject({ newTabOwner: true, pool: "agent", newTabUrl: target });
    expect(guest.url).toBe(previous);
    const owner = await f.mount(recovery.newTabKey!, target);
    expect(owner.reserved.partition).toBe("persist:browser-local"); expect(owner.guest.url).toBe(target);
    expect((await f.list()).find(row => row.tabKey === open.intent.tabKey)?.pool).toBe("agent");
    expect((await f.list()).find(row => row.tabKey === recovery.newTabKey)?.pool).toBe("owner");
  });
  it.each(["local", "ssh", "dev-direct"] as const)("%s opens a main-resolved service alias and never sends its private bootstrap URL to the relay", async kind => {
    const f = fixture(["local"], true, { local: kind }), conn = f.connections.get("local")!;
    conn.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy", "services-lifetime"] });
    const client = conn.daemon.activeClient();
    client.request.mockImplementation(async (method, path) => path.endsWith("/view-ticket")
      ? { hostLabel: "docs.svc.localhost", authPath: "/__cutex/auth?ticket=private-bootstrap" }
      : method === "POST" && path.endsWith("/lease") ? { leaseId: "service-lease" } : {});
    await f.enable();
    const open = await pendingAgentOpen(f, "cutex:service/docs/encoded%252Fpart%3Fq%3Da%2526b");
    const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
    await until(() => open.peer.options.localLeases().length === 1);
    const lease = open.peer.options.localLeases()[0]!;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true });
    const result = await open.result;
    expect(result).toMatchObject({ kind: "tabs.open", tab: { url: "http://docs.svc.localhost:26111/encoded%2Fpart?q=a%26b" } });
    expect(client.request).toHaveBeenCalledWith("POST", "/v2/services/docs/view-ticket", { body: { path: "/encoded%2Fpart?q=a%26b", start: true, routing: "host" } });
    expect(guest.loads).toEqual(["http://docs.svc.localhost:26111/__cutex/auth?ticket=private-bootstrap"]);
    expect(JSON.stringify([result, f.events, open.peer.grantLease.mock.calls])).not.toMatch(/__cutex|ticket|private-bootstrap/);
    expect(guest.debugger.attach).not.toHaveBeenCalled();
  });
  it.each([["https://example.com/", "external_pages_off"], ["http://100.64.0.27:8765/", "private_address_blocked"], ["http://nas.local/", "private_address_blocked"], ["http://docs.svc.localhost/first", "service_proxy_required"],
    ["cutex:service/docs/first", "service_proxy_required"]])("pre-dispatch refusal of %s is immediate and allocates no card/provenance", async (url, code) => {
    // A host without browser-refusal-reasons gets the established external_pages_unavailable.
    const legacy = code === "external_pages_off" || code === "private_address_blocked" ? "external_pages_unavailable" : code;
    const f = fixture(); await f.enable(); const peer = f.peer();
    await expect(peer.options.execute(command(peer, { kind: "tabs.open", url }), context().value)).rejects.toMatchObject({ code: legacy });
    expect(f.events.some(event => event.kind === "agent-open")).toBe(false); expect(await f.list()).toEqual([]);
    expect(mocks.storageWrites).toEqual([]); expect(peer.grantLease).not.toHaveBeenCalled();
  });
  it.each([["https://example.com/", "external_pages_off"], ["http://nas.local/", "private_address_blocked"]])("a host advertising browser-refusal-reasons receives the precise refusal for %s", async (url, code) => {
    const f = fixture(), conn = f.connections.get("local")!;
    conn.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "browser-refusal-reasons"] });
    await f.enable(); const peer = f.peer();
    await expect(peer.options.execute(command(peer, { kind: "tabs.open", url }), context().value)).rejects.toMatchObject({ code });
  });
  it("a forged receipt from the main frame rejects the pending open immediately and rolls back only its unconfirmed provenance", async () => {
    const original = JSON.stringify([["local", "12345678-1234-4234-8234-123456789abc"]]); mocks.identity = original;
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    const identity = { pendingOpen: open.intent.requestId, agentOpened: true as const };
    const reserved = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }); const guest = f.attach(reserved);
    await expect(f.ipc({ op: "open", tabKey: open.intent.tabKey, url: "http://localhost:26180/forged", identity,
      receipt: { src: reserved.src, webContentsId: guest.id } })).rejects.toMatchObject({ code: "invalid_request" });
    await expect(open.result).rejects.toMatchObject({ code: "invalid_request" });
    expect(await f.list()).toEqual([]); expect(mocks.identity).toBe(original); expect(guest.loads).toEqual([]);
    expect(open.peer.grantLease).not.toHaveBeenCalled();
  });
  it("a failed guest navigation reports navigation_failed, destroys the pending card and does not wait for its deadline", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    const identity = { pendingOpen: open.intent.requestId, agentOpened: true as const };
    const reserved = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }); const guest = f.attach(reserved);
    vi.spyOn(guest, "loadURL").mockRejectedValueOnce(Error("private native navigation failure"));
    await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } });
    await expect(open.result).rejects.toMatchObject({ code: "navigation_failed" });
    expect(guest.dead).toBe(true); expect(await f.list()).toEqual([]); expect(mocks.identity).toBe("[]");
    expect(JSON.stringify(f.events)).not.toContain("private native");
  });
  // 2026-10-15 (Windows audit, agent on an SSH host): an agent opened cutex:service/<slug> after its
  // ephemeral service had been reclaimed. The daemon's 404 service_not_found is not a relay code, so
  // it became browser_unavailable and the relay reported the write as outcome_unknown, while the card
  // flashed and was discarded. A daemon refusal about the service is a definite service_unavailable.
  it.each(["service_not_found", "service_reclaimed", "service_start_failed"])("a %s from the daemon fails the open as service_unavailable, not an uncertain outcome", async daemonCode => {
    const f = fixture(["local", "ssh-a"], true, { "ssh-a": "ssh" }), connection = f.connections.get("ssh-a")!;
    connection.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "services-proxy", "services-lifetime"] });
    connection.daemon.activeClient().request.mockImplementation(async () => { throw Object.assign(Error("private daemon detail"), { code: daemonCode }); });
    await f.enable(); const open = await pendingAgentOpen(f, "cutex:service/ccusage-flow/", "ssh-a");
    const identity = { pendingOpen: open.intent.requestId, agentOpened: true as const };
    const reserved = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }, { hostId: "ssh-a" }); const guest = f.attach(reserved);
    await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } }, { hostId: "ssh-a" });
    await expect(open.result).rejects.toMatchObject({ code: "service_unavailable" });
    expect(open.peer.grantLease).not.toHaveBeenCalled(); expect(await f.list("ssh-a")).toEqual([]);
    expect(f.events.some(event => event.kind === "agent-open-cancel" && event.openRequestId === open.intent.requestId)).toBe(true);
    expect(JSON.stringify(f.events)).not.toContain("private daemon");
  });
  it("main deadline also cancels a post-mount grant before its own longer hold timeout", async () => {
    vi.useFakeTimers(); const f = fixture(); await f.enable(); const peer = f.peer(), ctx = context();
    ctx.value.remainingMs = () => 1000;
    const result = peer.options.execute(command(peer, { kind: "tabs.open", url: "http://localhost:26180/" }), ctx.value); void result.catch(() => {});
    await until(() => f.events.some(event => event.kind === "agent-open")); const intent = f.events.find(event => event.openIntent)!.openIntent!;
    const { guest } = await f.mount(intent.tabKey, intent.url, "local", { pendingOpen: intent.requestId, agentOpened: true });
    await until(() => peer.options.localLeases().length === 1);
    await vi.advanceTimersByTimeAsync(1000); await expect(result).rejects.toMatchObject({ code: "deadline_exceeded" });
    expect(await f.list()).toEqual([]); expect(guest.dead).toBe(true); expect(peer.activateLease).not.toHaveBeenCalled();
    expect(mocks.identity).toBe("[]");
  });
  it("a lost renderer confirmation followed by fallback discard closes the confirmed main record too", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
    await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
    await f.ipc({ op: "openRefused", requestId: open.intent.requestId, code: "stale_connection" });
    expect(await f.list()).toEqual([]); expect(guest.dead).toBe(true); expect(open.peer.options.localLeases()).toEqual([]);
    // Confirmed provenance is retained, naming the agent's own identity (r308 store v4).
    expect(JSON.parse(mocks.identity!)).toEqual({ version: 4, strict: false, agent: [["local", open.intent.tabKey, expect.stringMatching(/^ag-[a-f0-9]{32}$/)]], owner: [] });
  });
  it("corrupt provenance keeps its original bytes and recovers unknown owner cards only in the isolated pool", async () => {
    mocks.identity = "{broken-original"; const f = fixture(); await f.enable();
    const { reserved, guest } = await f.mount();
    // r308: an unproven tab gets a fresh one-time identity, never the old shared pool's logins.
    expect(reserved).toMatchObject({ pool: "agent", partition: expect.stringMatching(/^browser-once-[a-f0-9]{32}-local$/), recovery: "browser_identity_recovered" });
    expect(guest.dead).toBe(false); expect((await f.list())[0]?.pool).toBe("agent");
    expect(mocks.identity).toBe("{broken-original"); expect(mocks.storageWrites).toEqual([]);
  });
  it("new main-reserved owner tabs stay owner when degraded; reset/restart cannot promote an old unproven tab", async () => {
    mocks.identity="{broken-original"; const f=fixture(); await f.enable();
    const old="00000000-0000-4000-8000-000000000001", unknown="00000000-0000-4000-8000-000000000002";
    const recovered=await f.mount(old); expect(recovered.reserved.pool).toBe("agent");
    const fresh=await f.ipc({op:"reserveOwnerTab"}); expect(fresh).toEqual({tabKey:expect.stringMatching(/^[0-9a-f-]{36}$/)}); expect(fresh.tabKey).not.toBe(old);
    const owner=await f.mount(fresh.tabKey); expect(owner.reserved).toMatchObject({pool:"owner",partition:"persist:browser-local"});
    expect(owner.reserved.recovery).toBeUndefined(); expect(mocks.identity).toBe("{broken-original");
    await expect(f.ipc({op:"resetOrigins"},{frame:{}})).rejects.toThrow("untrusted_sender"); expect(mocks.storageArchives).toEqual([]);
    await f.ipc({op:"resetOrigins"}); expect(mocks.storageArchives).toEqual(["{broken-original"]);
    expect(recovered.guest.dead).toBe(false); expect(owner.guest.dead).toBe(false); // no repartition/reload
    f.owner.close(); const restarted=fixture(); await restarted.enable();
    expect((await restarted.mount(old)).reserved.pool).toBe("agent");
    expect((await restarted.mount(fresh.tabKey)).reserved.pool).toBe("owner");
    expect((await restarted.mount(unknown)).reserved).toMatchObject({pool:"agent",recovery:"browser_identity_recovered"});
    await expect(restarted.ipc({op:"reserveOwnerTab",tabKey:old})).rejects.toThrow("invalid_browser_request");
  });
  it("a full strict owner store admits new tabs and isolates the evicted restored tab", async () => {
    const rows = Array.from({ length: 4096 }, (_, n) => ["local", `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`]);
    mocks.identity = JSON.stringify({ version: 2, strict: true, agent: [], owner: rows });
    const f = fixture(); await f.enable();
    expect((await f.mount(rows[0]![1]!)).reserved.pool).toBe("owner");
    const fresh = await f.ipc({ op: "reserveOwnerTab" });
    expect((await f.mount(fresh.tabKey)).reserved.pool).toBe("owner");
    expect(JSON.parse(mocks.identity!).owner).toHaveLength(4096);
    f.owner.close(); const restarted = fixture(); await restarted.enable();
    expect((await restarted.mount(rows[1]![1]!)).reserved).toMatchObject({ pool: "agent", recovery: "browser_identity_recovered" });
    expect((await restarted.mount(rows[0]![1]!)).reserved.pool).toBe("owner");
  });
  it("renderer crash retires reserved owner rows before re-enabling", async () => {
    const f = fixture(); await f.enable();
    await f.ipc({ op: "reserveOwnerTab" });
    expect(await f.list()).toHaveLength(1);
    f.owner.emit("render-process-gone", {}, { reason: "crashed" });
    await f.enable(); expect(await f.list()).toEqual([]);
    await f.ipc({ op: "reserveOwnerTab" }); expect(await f.list()).toHaveLength(1);
  });
  it("failed provenance writes do not publish a fresh owner record; reset failure leaves the original and isolation intact", async () => {
    mocks.identity=JSON.stringify({version:2,strict:true,agent:[],owner:[]});
    const f=fixture(); await f.enable(); mocks.storageFailure=true;
    await expect(f.ipc({op:"reserveOwnerTab"})).rejects.toMatchObject({code:"browser_identity_unavailable"});
    expect(await f.list()).toEqual([]); expect(mocks.storageWrites).toEqual([]);
    f.owner.close(); mocks.identity="broken"; const next=fixture();await next.enable();
    await expect(next.ipc({op:"resetOrigins"})).rejects.toMatchObject({code:"browser_identity_unavailable"});
    expect(mocks.identity).toBe("broken"); expect(mocks.storageArchives).toEqual([]);
    expect((await next.mount()).reserved.pool).toBe("agent");
  });
  it("ignores a proven owner's LRU refresh write failure", async () => {
    const proven = "12345678-1234-4234-8234-123456789abc";
    mocks.identity = JSON.stringify({ version: 2, strict: true, agent: [], owner: [["local", proven], ["local", "12345678-1234-4234-8234-123456789abd"]] });
    const f = fixture(); await f.enable(); mocks.storageFailure = true;
    await expect(f.ipc({ op: "open", tabKey: proven, url: "http://localhost/" })).resolves.toMatchObject({ tabKey: proven, pool: "owner" });
    expect(await f.list()).toHaveLength(1);
  });
  it("closes the record ensured just before a failing first owner proof", async () => {
    // Strict routing sends an unproven canonical tab to the agent recovery pool before
    // registerOwner, so the first-proof failure path needs identity routing that treats the tab
    // as owner-intended without proof (identityOwnerRouting) — a strict first proof then writes
    // and must fail before owner cookies are mounted, closing the record registry.ensure made.
    mocks.identityOwnerRouting = true;
    const fresh = "12345678-1234-4234-8234-123456789abe";
    mocks.identity = JSON.stringify({ version: 2, strict: true, agent: [], owner: [] });
    const f = fixture(); await f.enable(); mocks.storageFailure = true;
    await expect(f.ipc({ op: "open", tabKey: fresh, url: "http://localhost/" })).rejects.toMatchObject({ code: "browser_identity_unavailable" });
    expect(await f.list()).toEqual([]); // not left behind for the next mount to adopt
    expect(mocks.storageWrites).toEqual([]);
  });
  it("only native embedder input/window focus marks device activity; guest/CDP input and owner IPC do not", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), peer = f.peer();
    guest.emit("before-input-event", {}, { type: "keyDown" }); guest.emit("before-mouse-event", {}, { type: "mouseDown" });
    await f.ipc({ op: "ownerInput", tabKey: "owner-one", kind: "pointerdown" }); expect(peer.noteOwnerActivity).not.toHaveBeenCalled();
    f.owner.emit("before-input-event", {}, { type: "keyDown" }); f.owner.emit("before-mouse-event", {}, { type: "mouseDown" }); f.window.emit("focus");
    expect(peer.noteOwnerActivity).toHaveBeenCalledTimes(3);
    await f.ipc({ op: "setEnabled", enabled: false }); f.window.emit("focus"); expect(peer.noteOwnerActivity).toHaveBeenCalledTimes(3);
    f.owner.close(); expect(f.window.listenerCount("focus")).toBe(0);
  });
  it("a native listener-removal failure cannot interrupt the remaining authority-reducing cleanup", async () => {
    const f = fixture(); await f.enable(); const { guest } = await f.mount(), peer = f.peer();
    vi.spyOn(f.owner, "removeListener").mockImplementation(() => { throw Error("native already destroyed"); });
    expect(() => f.owner.close()).not.toThrow();
    expect(guest.dead).toBe(true); expect(peer.dispose).toHaveBeenCalledOnce(); expect(mocks.handlers.has(BROWSER_CHANNEL)).toBe(false);
    expect(f.window.listenerCount("focus")).toBe(0); expect(mocks.appListeners.get("login")?.size).toBe(0);
    expect(mocks.appListeners.get("web-contents-created")?.size).toBe(0); expect(mocks.appListeners.get("before-quit")?.size).toBe(0);
  });
  it("mounts the exact receipt in agent partition, preserves raw URL only for navigation, confirms after hold without revealing or attaching CDP", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f), intent = open.intent;
    const raw = (open.request.operation as { kind: "tabs.open"; url: string }).url;
    expect(intent.url).toBe("http://localhost:26180/new?view=one"); expect(open.event.pool).toBe("agent");
    expect(mocks.storageWrites).toHaveLength(1); expect(JSON.parse(mocks.storageWrites[0]!)).toEqual({ version: 4, strict: false, agent: [["local", intent.tabKey, expect.stringMatching(/^ag-[a-f0-9]{32}$/)]], owner: [] });
    f.window.isVisible.mockReturnValue(false); // A truly hidden host cannot accidentally pass visibility.
    const identity = { pendingOpen: intent.requestId, agentOpened: true as const };
    const reserved = await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url, identity }) as BrowserTabMount;
    expect(reserved.partition).toMatch(/^persist:browser-ag-[a-f0-9]{32}-local$/); const guest = f.attach(reserved);
    const receipt = { op: "open", tabKey: intent.tabKey, url: intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } };
    await expect(f.ipc(receipt, { frame: {} })).rejects.toThrow("untrusted_sender");
    expect(guest.loads).toEqual([]); await f.ipc(receipt);
    await until(() => open.peer.grantLease.mock.calls.length === 1);
    expect(guest.loads).toEqual([raw]); const pending = (await f.list())[0]!;
    expect(pending.url).toBe(intent.url); expect(pending.pool).toBe("agent"); expect(pending.lease?.state).toBe("pending");
    expect(open.peer.grantLease).toHaveBeenCalledWith(expect.objectContaining({ source: { kind: "agent-open", requestId: intent.requestId }, url: intent.url }));
    expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
    await f.ipc({ op: "holdReady", tabKey: intent.tabKey, leaseId: pending.lease!.leaseId, held: true });
    await expect(open.result).resolves.toMatchObject({ kind: "tabs.open", tab: { guestId: reserved.guestId, url: intent.url } });
    expect((open.ctx.value.stage as Mock).mock.calls.map(([stage]) => stage)).toEqual([
      "mount_wait", "mount", "navigation", "grant_http", "hold_prepare", "prepare", "activate_http", "open_confirm",
    ]);
    expect(f.events.filter(event => event.kind === "agent-open-confirm").map(event => event.openRequestId)).toEqual([intent.requestId]);
    expect(f.events.some(event => event.kind === "reveal")).toBe(false); expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    expect(guest.debugger.attach).not.toHaveBeenCalled(); expect(guest.debugger.sendCommand).not.toHaveBeenCalled();
    expect((await f.list())[0]?.control?.state).toBe("granted"); expect((await f.list())[0]?.lease?.state).toBe("active");
    expect(JSON.stringify(f.events)).not.toContain("private");
    await expect(f.ipc(receipt)).rejects.toMatchObject({ code: "invalid_request" }); // Receipt is one-use.
  });
  it("staged open (browser-open-stages-v1): answers loading once the first navigation commits; legacy hosts get no loadState", async () => {
    for (const staged of [true, false]) {
      const f = fixture();
      f.connections.get("local")!.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", ...(staged ? ["browser-open-stages-v1"] : [])] });
      await f.enable(); const open = await pendingAgentOpen(f), intent = open.intent;
      const identity = { pendingOpen: intent.requestId, agentOpened: true as const };
      const reserved = await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url, identity }) as BrowserTabMount;
      const guest = f.attach(reserved);
      // The response commits but the load never finishes.
      let finish!: () => void;
      vi.spyOn(guest, "loadURL").mockImplementation(async url => { guest.loads.push(url); guest.url = url; guest.emit("did-navigate", {}, url); await new Promise<void>(yes => { finish = yes; }); });
      await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } });
      if (!staged) {
        await flush(); expect(open.peer.grantLease).not.toHaveBeenCalled(); finish();
      }
      await until(() => open.peer.grantLease.mock.calls.length === 1);
      const pending = (await f.list())[0]!;
      await f.ipc({ op: "holdReady", tabKey: intent.tabKey, leaseId: pending.lease!.leaseId, held: true });
      const result = await open.result as { kind: string; loadState?: string };
      expect(result).toMatchObject({ kind: "tabs.open", tab: { guestId: reserved.guestId } });
      if (staged) { expect(result.loadState).toBe("loading"); finish(); }
      else expect(result).not.toHaveProperty("loadState");
      expect((await f.list())[0]?.lease?.state).toBe("active");
    }
  });
  it.each(["scope_invalid", "scope_unsupported"] as const)("renderer %s refusal preserves its typed result and closes the pending guest", async code => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    await expect(f.ipc({ op: "openRefused", requestId: open.intent.requestId, code }, { frame: {} })).rejects.toThrow("untrusted_sender");
    await f.ipc({ op: "openRefused", requestId: open.intent.requestId, code });
    await expect(open.result).rejects.toMatchObject({ code }); expect(await f.list()).toEqual([]);
    expect(open.peer.grantLease).not.toHaveBeenCalled(); expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
    expect(f.events.some(event => event.kind === "agent-open-cancel" && event.openRequestId === open.intent.requestId)).toBe(true);
  });
  it("an owner click in a shared agent tab opens its popup in the agent pool, without inheriting a lease or opener", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
    await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
    const handler = (guest.setWindowOpenHandler.mock.calls as unknown as [(details: { url: string }) => { action: string }][])[0]![0];
    // Co-control: the owner's own click during the lease is the owner's gesture (not the agent's).
    guest.emit("before-mouse-event", {}, { type: "mouseDown" });
    expect(handler({ url: "http://localhost:26180/popup?code=secret" })).toEqual({ action: "deny" });
    const event = f.events.findLast(event => event.kind === "new-tab")!;
    expect(event.pool).toBe("agent"); expect(event.newTabKey).not.toBe(open.intent.tabKey); expect(event.newTabAgent).toBeUndefined();
    expect(event.newTabUrl).toBe("http://localhost:26180/popup"); // display URL only; main keeps the exact one
    const next = await f.mount(event.newTabKey!, event.newTabUrl!, "local", { agentOpened: true });
    expect(next.reserved.partition).toMatch(/^persist:browser-ag-[a-f0-9]{32}-local$/); // the opener agent's own identity
    expect(next.guest.loads.at(-1)).toBe("http://localhost:26180/popup?code=secret");
    // Same-origin owner inheritance must not give this agent-pool popup private redirect intent.
    const redirect = { url: "http://localhost:26190/private", isMainFrame: true, preventDefault: vi.fn() };
    next.guest.emit("will-redirect", redirect); expect(redirect.preventDefault).toHaveBeenCalledOnce();
    expect(next.guest.loads).not.toContain(redirect.url);
    expect((await f.list()).find(row => row.tabKey === event.newTabKey)?.lease).toBeUndefined();
    expect(f.peer().grantLease).toHaveBeenCalledOnce();
    expect(guest.setWindowOpenHandler).toHaveBeenCalledOnce();
  });
  it("the leased agent's own click opens a tab granted to it under the opener lease when the host has browser-popup-grant", async () => {
    const f = fixture(), conn = f.connections.get("local")!;
    conn.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", "browser-popup-grant"] });
    await f.enable(); const open = await pendingAgentOpen(f);
    const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
    await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
    const handler = (guest.setWindowOpenHandler.mock.calls as unknown as [(details: { url: string }) => { action: string }][])[0]![0];
    const acting = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
    try { expect(handler({ url: "http://localhost:26180/child" })).toEqual({ action: "deny" }); } finally { acting.mockRestore(); }
    const event = f.events.findLast(item => item.kind === "new-tab")!;
    expect(event).toMatchObject({ pool: "agent", newTabAgent: true, newTabGranted: true });
    await f.mount(event.newTabKey!, event.newTabUrl!, "local", { agentOpened: true });
    await until(() => open.peer.grantLease.mock.calls.length === 2);
    expect(open.peer.grantLease.mock.calls[1]![0]).toMatchObject({ cutexSessionId: lease.cutexSessionId, source: { kind: "popup", openerLeaseId: lease.leaseId } });
  });
  it("without browser-popup-grant the agent's popup tab stays ungranted", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
    await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
    const handler = (guest.setWindowOpenHandler.mock.calls as unknown as [(details: { url: string }) => { action: string }][])[0]![0];
    const acting = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
    try { handler({ url: "http://localhost:26180/child" }); } finally { acting.mockRestore(); }
    const event = f.events.findLast(item => item.kind === "new-tab")!;
    expect(event.newTabAgent).toBe(true); expect(event.newTabGranted).toBeUndefined();
    await f.mount(event.newTabKey!, event.newTabUrl!, "local", { agentOpened: true }); await flush();
    expect(open.peer.grantLease).toHaveBeenCalledOnce();
  });
  it("abort before receipt rejects the old intent and closes pending registry state", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f); open.ctx.controller.abort();
    await expect(open.result).rejects.toMatchObject({ code: "cancelled" }); expect(await f.list()).toEqual([]);
    await expect(f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity: { pendingOpen: open.intent.requestId, agentOpened: true } })).rejects.toMatchObject({ code: "stale_request" });
    expect(open.peer.grantLease).not.toHaveBeenCalled(); expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
  });
  it("abort while awaiting hold revokes the pending relay lease and destroys the mounted agent guest", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    const { guest } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
    await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
    open.ctx.controller.abort(); await expect(open.result).rejects.toMatchObject({ code: "cancelled" }); await flush();
    expect(open.peer.revokeLease).toHaveBeenCalledWith(lease.leaseId); expect(open.peer.options.localLeases()).toEqual([]);
    expect(guest.dead).toBe(true); expect(await f.list()).toEqual([]); expect(guest.debugger.attach).not.toHaveBeenCalled();
    expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
  });
  it("module disable aborts pending open and cannot be undone by late renderer receipt", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f);
    await f.ipc({ op: "setEnabled", enabled: false }); await expect(open.result).rejects.toMatchObject({ code: "browser_disabled" });
    await expect(f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity: { pendingOpen: open.intent.requestId } })).rejects.toThrow("module_disabled");
    expect(open.peer.grantLease).not.toHaveBeenCalled(); expect(open.peer.dispose).toHaveBeenCalledOnce();
    expect(f.events.some(event => event.kind === "agent-open-confirm")).toBe(false);
  });
  it("forged command lease/session cannot reach the real provider through the installed execute callback", async () => {
    const f = fixture(); await f.enable(); const { reserved, guest } = await f.mount(), peer = f.peer();
    const pending = await pendingOwnerGrant(f); await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    guest.debugger.sendCommand.mockClear(); const ctx = context();
    for (const overrides of [{ leaseId: "forged" }, { leaseId: pending.leaseId, cutexSessionId: "other-session" },
      { leaseId: pending.leaseId, target: { hostId: "local", deviceId: peer.options.deviceId, guestId: "browser-other-guest" } }]) {
      const request = command(peer, { kind: "tab.snapshot" }, {
        target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId }, ...overrides });
      await expect(peer.options.execute(request, ctx.value)).rejects.toMatchObject({ code: "lease_revoked" });
    }
    expect(guest.debugger.sendCommand).not.toHaveBeenCalled();
    const release = command(peer, { kind: "tab.release" }, { leaseId: pending.leaseId,
      target: { hostId: "local", deviceId: peer.options.deviceId, guestId: reserved.guestId } });
    await expect(peer.options.execute(release, ctx.value)).resolves.toEqual({ kind: "tab.release" });
    expect((await f.list())[0]?.lease).toBeUndefined(); expect((await f.list())[0]?.control).toBeUndefined();
  });
});

// browser_claim policy in main (owner decision 2026-10-13): main grants local pages itself, by the
// same exact owner-tab selection (lease source claim) — cutex's approval record is never bypassed.
describe("browser claims decided in main", () => {
  const digest = "c".repeat(64);
  const claim = (id: string, session: string, urlHint?: string): ApprovalRecord => ({ approvalId: id, kind: "browser_claim", state: "pending",
    reason: "browser_owner_tab_selection", requesterCutexSessionId: session, requesterName: "Reader", summary: "Select an owner browser tab",
    requestSha256: digest, createdAt: new Date().toISOString(), details: { version: 1, cutexSessionId: session, agentName: "Reader",
      requestId: "request", deviceId: "device", hostId: "local", connectionGeneration: "connection", threadId: "thread", runtimeGeneration: 1,
      intentDigest: digest, reason: "Read the page", sharesOwnerLogin: true, ...(urlHint ? { urlHint } : {}) } });
  const feed = (record: ApprovalRecord) => browserHostEvent("local", { cutex: { method: "cutex/approvals/changed", params: { reason: "requested", approval: record } } } as never);
  async function holdLease(f: ReturnType<typeof fixture>, tabKey: string) {
    await until(() => f.events.some(event => event.tabKey === tabKey && event.lease?.state === "pending"));
    const leaseId = f.events.findLast(event => event.tabKey === tabKey && event.lease)!.lease!.leaseId;
    await f.ipc({ op: "holdReady", tabKey, leaseId, held: true }); return leaseId;
  }
  it("auto-grants a loopback owner tab matching the urlHint with the claim's approval, then tells the owner", async () => {
    const f = fixture(); await f.enable(); await f.mount("owner-one", "http://localhost:26180/");
    feed(claim("apr-local", "session-local", "http://localhost:26180/"));
    await holdLease(f, "owner-one");
    await until(() => f.events.some(event => event.kind === "claim-granted"));
    expect(f.peer().grantLease).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cutexSessionId: "session-local", source: { kind: "claim", approvalId: "apr-local" } }));
    expect(f.events.findLast(event => event.kind === "claim-granted")?.claimGrant).toEqual({ agentName: "Reader", reason: "local" });
    expect((await f.list())[0]?.lease?.auto).toBe("local");
    expect(await f.ipc({ op: "claimAudit" })).toEqual([expect.objectContaining({ approvalId: "apr-local", reason: "local", origin: "http://localhost:26180" })]);
  });
  it("leaves a non-local claim to the owner card: no lease, no new tab", async () => {
    const f = fixture(); await f.enable(); await f.mount("owner-one", "http://localhost:26180/");
    feed(claim("apr-mail", "session-mail", "https://mail.example.com/inbox")); await flush(); await new Promise(resolve => setTimeout(resolve, 20));
    expect(f.peer().grantLease).not.toHaveBeenCalled();
    expect(f.events.some(event => event.kind === "claim-open" || event.kind === "claim-granted")).toBe(false);
  });
  it("opens a claim's local urlHint in a new owner tab, waits for it to attach, then grants that exact tab", async () => {
    const f = fixture(); await f.enable();
    feed(claim("apr-open", "session-open", "http://localhost:26180/yemao"));
    await until(() => f.events.some(event => event.kind === "claim-open"));
    const intent = f.events.find(event => event.kind === "claim-open")!.claimOpen!;
    expect(intent).toMatchObject({ url: "http://localhost:26180/yemao", sessionId: "session-open" });
    await f.mount(intent.tabKey, intent.url); // the renderer's held card mounting main's reserved owner key
    for (let i = 0; i < 40 && !f.peer().grantLease.mock.calls.length; i++) await new Promise(resolve => setTimeout(resolve, 50));
    expect(f.peer().grantLease).toHaveBeenCalledWith(expect.objectContaining({ cutexSessionId: "session-open", source: { kind: "claim", approvalId: "apr-open" } }));
    await holdLease(f, intent.tabKey);
    expect((await f.list()).find(tab => tab.tabKey === intent.tabKey)).toMatchObject({ pool: "owner", lease: { auto: "local" } });
  });
  it("a forged renderer cannot grant beyond policy", async () => {
    const f = fixture(); await f.enable(); await f.mount("owner-one", "http://localhost:26180/");
    const target = (await f.list())[0]!, expected = { guestId: target.guestId, pageGeneration: target.pageGeneration };
    // 一直允许 only rides on a claim cutex consumes; a page URL is never renderer-chosen.
    await expect(f.ipc({ op: "grantAgent", tabKey: "owner-one", sessionId: "s", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected, remember: true })).rejects.toThrow("invalid_browser_request");
    await expect(f.ipc({ op: "claimOpen", approvalId: "apr-x", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, url: "https://mail.example.com/" })).rejects.toThrow("invalid_browser_request");
    await expect(f.ipc({ op: "claimPolicy", profile: "p", mode: "everything" })).rejects.toThrow("invalid_browser_request");
    // claimOpen reads the record from cutex: a non-local hint is refused, an unknown claim too.
    const daemon = f.connections.get("local")!.daemon as unknown as { approvals: Mock };
    daemon.approvals = vi.fn(async () => [claim("apr-ext", "session-ext", "https://mail.example.com/")]);
    await expect(f.ipc({ op: "claimOpen", approvalId: "apr-ext", settings: DEFAULT_BROWSER_CONTROL_SETTINGS })).rejects.toMatchObject({ code: "external_pages_unavailable" });
    await expect(f.ipc({ op: "claimOpen", approvalId: "apr-missing", settings: DEFAULT_BROWSER_CONTROL_SETTINGS })).rejects.toMatchObject({ code: "approval_denied" });
    expect(f.peer().grantLease).not.toHaveBeenCalled(); expect(f.events.some(event => event.kind === "claim-open")).toBe(false);
  });
});

// Owner option C (2026-10-18): agent-opened tabs run in main's offscreen background carrier and are
// operated while hidden; owner tabs (and owner tabs granted to an agent) keep the visible-only rule.
describe("background carrier for agent tabs", () => {
  const PAGE = "http://localhost:26180/page?token=private-one";
  async function backgroundAgentTab(f: ReturnType<typeof fixture>, url = PAGE) {
    const open = await pendingAgentOpen(f, url);
    const identity = { pendingOpen: open.intent.requestId, agentOpened: true as const, carrier: "background" as const };
    const mount = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }) as BrowserTabMount;
    const carrier = mocks.carriers.at(-1)!;
    await until(() => open.peer.options.localLeases().length === 1);
    const lease = open.peer.options.localLeases()[0]!;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true });
    await open.result;
    const frame = (guest: ContentsMock, wait?: Promise<void>) => guest.debugger.sendCommand.mockImplementation(async (method: string) => {
      if (method === "Page.getFrameTree") { await wait; return { frameTree: { frame: { id: "main", url: guest.url } } }; }
      return {};
    });
    const act = (url = PAGE) => open.peer.options.execute(command(open.peer, { kind: "tab.act", action: { kind: "wait", condition: { kind: "url", url } } },
      { leaseId: lease.leaseId, requestId: `request-${Math.random()}`, target: { hostId: "local", deviceId: open.peer.options.deviceId, guestId: mount.guestId } }), context().value);
    return { open, mount, carrier, guest: carrier.guest as ContentsMock, lease, act, frame, tabKey: open.intent.tabKey };
  }
  it("main creates the carrier itself: agent partition session, popup / WebRTC guard, exact main-only URL, no webview", async () => {
    const f = fixture(); await f.enable();
    const { mount, carrier, guest } = await backgroundAgentTab(f);
    expect(mount).toMatchObject({ carrier: "background", pool: "agent", partition: expect.stringMatching(/^persist:browser-ag-[a-f0-9]{32}-local$/), src: "" });
    expect(mocks.createCarrier).toHaveBeenCalledOnce(); expect(carrier.options.hostId).toBe("local");
    expect(guest.session).toBe(mocks.sessions.get(mount.partition));
    expect(guest.setWindowOpenHandler).toHaveBeenCalledOnce(); expect(guest.setWebRTCIPHandlingPolicy).toHaveBeenCalledWith("disable_non_proxied_udp");
    expect(guest.loads).toEqual([PAGE]);
    expect(guest.setBackgroundThrottling).not.toHaveBeenCalled(); // created unthrottled; the lease sync leaves it alone
    // The same partition session hooks attribute (and only admit) the carrier by its webContents id.
    const agentSession = mocks.sessions.get(mount.partition) as SessionMock;
    const before = agentSession.webRequest.onBeforeRequest.mock.calls[0]![1] as (details: unknown, done: (value: { cancel?: boolean }) => void) => void;
    const denied = (webContentsId: number, url: string) => { let cancel: boolean | undefined; before({ webContentsId, url, resourceType: "script", initiatorOrigin: "http://localhost:26180" }, value => { cancel = value.cancel; }); return cancel === true; };
    expect(denied(guest.id, "http://localhost:26180/app.js")).toBe(false);
    expect(denied(guest.id + 999, "http://localhost:26180/app.js")).toBe(true);
    expect(denied(guest.id, "http://localhost:26111/v2/sessions")).toBe(true); // the host's control endpoint
    expect((await f.list())[0]).toMatchObject({ carrier: "background", pool: "agent" });
    expect(JSON.stringify(f.events)).not.toContain("private-one");
    // The card's re-render gets the same carrier back, never a second one.
    await expect(f.ipc({ op: "open", tabKey: mount.tabKey, url: "http://localhost:26180/page", identity: { agentOpened: true, carrier: "background" } })).resolves.toMatchObject({ carrier: "background", guestId: mount.guestId });
    expect(mocks.createCarrier).toHaveBeenCalledOnce();
  });
  it("「后台网页帧率」: new carriers start at the stored rate, a change reaches the open ones at once through main", async () => {
    const f = fixture(); await f.enable();
    const { carrier } = await backgroundAgentTab(f);
    expect(carrier.options.frameRate).toBe(15);
    await expect(f.ipc({ op: "carrierFrameRate" })).resolves.toEqual({ frameRate: 15 });
    await expect(f.ipc({ op: "carrierFrameRate", frameRate: 30 })).resolves.toEqual({ frameRate: 30 });
    expect(carrier.setFrameRate).toHaveBeenCalledExactlyOnceWith(30);
    await expect(f.ipc({ op: "carrierFrameRate", frameRate: 15 })).resolves.toEqual({ frameRate: 15 });
    expect(carrier.setFrameRate).toHaveBeenLastCalledWith(15);
  });
  it("the agent acts while the app window is hidden; the visibility probe never runs and app focus is untouched", async () => {
    const f = fixture(); await f.enable();
    const { guest, act, frame } = await backgroundAgentTab(f);
    f.window.isVisible.mockReturnValue(false); f.owner.executeJavaScriptInIsolatedWorld.mockClear(); frame(guest);
    await expect(act()).resolves.toMatchObject({ kind: "tab.act" });
    // The carrier's dialog guard held the debugger and handed it to the provider (no tab_busy).
    expect(guest.debugger.attach).toHaveBeenCalledTimes(2); expect(guest.debugger.detach).toHaveBeenCalledOnce();
    expect(guest.debugger.sendCommand).toHaveBeenCalledWith("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false, scale: 1 });
    expect(f.owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
  });
  it("while no agent binding holds it, the carrier's guard dismisses page dialogs (none reaches the owner's desktop)", async () => {
    const f = fixture(); await f.enable();
    const { guest, act, frame } = await backgroundAgentTab(f);
    expect(guest.debugger.isAttached()).toBe(true);
    expect(guest.debugger.sendCommand.mock.calls.some(([method]) => method === "Page.enable")).toBe(true);
    guest.debugger.emit("message", {}, "Page.javascriptDialogOpening", { type: "confirm", message: "page dialog" });
    expect(guest.debugger.sendCommand).toHaveBeenCalledWith("Page.handleJavaScriptDialog", { accept: false });
    // Bound: the guard is out of the way; exactly one answer comes (the executor's own dismissal).
    frame(guest); await act(); guest.debugger.sendCommand.mockClear();
    guest.debugger.emit("message", {}, "Page.javascriptDialogOpening", { type: "alert", message: "x" });
    await vi.waitFor(() => expect(guest.debugger.sendCommand.mock.calls.filter(([method]) => method === "Page.handleJavaScriptDialog")).toHaveLength(1));
  });
  it("an owner tab never gets a background carrier and keeps target_hidden when granted", async () => {
    const f = fixture(); await f.enable();
    await expect(f.ipc({ op: "open", tabKey: "owner-x", url: "http://localhost:26180/", identity: { carrier: "background" } })).rejects.toMatchObject({ code: "permission_denied" });
    await expect(f.ipc({ op: "open", tabKey: "owner-x", url: "http://localhost:26180/", identity: { carrier: "background" }, receipt: { src: "x", webContentsId: 1 } })).rejects.toThrow("invalid_browser_request");
    expect(mocks.createCarrier).not.toHaveBeenCalled();
    const { guest, reserved } = await f.mount();
    await expect(f.ipc({ op: "toBackground", tabKey: "owner-one" })).rejects.toMatchObject({ code: "permission_denied" });
    const pending = await pendingOwnerGrant(f); await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    f.window.isVisible.mockReturnValue(false);
    guest.debugger.sendCommand.mockImplementation(async (method: string) => method === "Page.getFrameTree" ? { frameTree: { frame: { id: "main", url: guest.url } } } : {});
    await expect(f.peer().options.execute(command(f.peer(), { kind: "tab.act", action: { kind: "wait", condition: { kind: "url", url: guest.url } } },
      { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } }), context().value)).rejects.toMatchObject({ code: "target_hidden" });
    expect(mocks.createCarrier).not.toHaveBeenCalled();
  });
  // Owner 2026-12-02: every agent may click and type in a tab it holds that is not on screen. A held owner tab moves into
  // a carrier in its own identity's partition (a reload); the write answers busy (moving_to_background), the lease stays.
  it("a held owner tab that is not on screen moves into a carrier of its own identity when the agent writes", async () => {
    const f = fixture(); await f.enable();
    const { guest, reserved } = await f.mount();
    const pending = await pendingOwnerGrant(f); await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    f.window.isVisible.mockReturnValue(false);
    const target = { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } };
    await expect(f.peer().options.execute(command(f.peer(), { kind: "tab.act", action: { kind: "press", key: "Enter" } as never }, target), context().value)) // ref-less: a real agent read the page first (refs are checked before visibility)
      .rejects.toMatchObject({ code: "busy", reason: "moving_to_background" });
    // Refused before any input (PA dr-7f73a5): the agent's retry on the moved page cannot act twice.
    expect(guest.debugger.sendCommand.mock.calls.filter(([method]) => String(method).startsWith("Input."))).toEqual([]);
    await until(() => mocks.carriers.length === 1);
    const carrier = mocks.carriers[0]!;
    expect(carrier.options.identityId).toBe(reserved.browserIdentityId ?? "default"); expect(carrier.options.agentIdentity).toBeUndefined();
    await until(() => carrier.guest.loads.length === 1); await flush();
    expect(carrier.guest.loads).toEqual([guest.url]);
    const view = (await f.list()).find(item => item.tabKey === "owner-one")!;
    expect(view).toMatchObject({ pool: "owner", carrier: "background", lease: { leaseId: pending.leaseId, state: "active" } });
    // Its card re-renders as background (no webview); a plain owner tab nobody holds is still refused the carrier.
    await expect(f.ipc({ op: "open", tabKey: "owner-one", url: guest.url, identity: { carrier: "background" } })).resolves.toMatchObject({ carrier: "background", pool: "owner" });
    await expect(f.ipc({ op: "open", tabKey: "owner-x", url: "http://localhost:26180/", identity: { carrier: "background" } })).rejects.toMatchObject({ code: "permission_denied" });
  });
  // PA dr-9212239 / route B (owner 2026-12-08): the owner brought the carried tab to the front between two presses. The
  // agent's next press used to carry it back (a second reload under the owner, the page's state lost each way). On screen
  // without the app's focus, its keys now go through the page's own input path (hostKeyboard): no move, no reload. Only a
  // page that is not on screen goes to the carrier again.
  it("a held owner tab the owner brought to the front stays there for the agent's next keystroke while on screen", async () => {
    const f = fixture(); await f.enable();
    const { guest, reserved } = await f.mount();
    const pending = await pendingOwnerGrant(f); await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    f.window.isVisible.mockReturnValue(false);
    const target = { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } };
    const press = () => f.peer().options.execute(command(f.peer(), { kind: "tab.act", action: { kind: "press", key: "ArrowUp" } as never }, target), context().value);
    await expect(press()).rejects.toMatchObject({ code: "busy", reason: "moving_to_background" });
    await until(() => mocks.carriers.length === 1); await flush();
    await f.ipc({ op: "open", tabKey: "owner-one", url: guest.url, identity: { carrier: "background" } });
    // The owner's 显示到前台 (the card is on screen): the card mounts a webview again (a front hand-over, the lease kept).
    f.window.isVisible.mockReturnValue(true);
    const front = await f.ipc({ op: "open", tabKey: "owner-one", url: guest.url }) as BrowserTabMount;
    const webview = f.attach(front);
    await f.ipc({ op: "open", tabKey: "owner-one", url: guest.url, receipt: { src: front.src, webContentsId: webview.id } });
    await until(() => webview.loads.length === 1); await flush();
    expect((await f.list())[0]).toMatchObject({ pool: "owner", lease: { leaseId: pending.leaseId, state: "active" } });
    expect((await f.list())[0]!.carrier).toBeUndefined();
    // On screen (the probe gives the card's size), not focused (not `true`): the press goes to the page itself. This
    // ref-less press stops at the executor's own action check; it is never a move, a reload or a CDP key.
    const onScreen = await press().then(() => null, (error: { code?: string; reason?: string }) => error);
    expect(onScreen).toMatchObject({ code: "invalid_request" }); // the executor's own check: main let the press through
    await flush();
    expect(mocks.carriers.length).toBe(1);
    expect(webview.loads).toEqual([guest.url]);
    expect(webview.debugger.sendCommand.mock.calls.filter(([method]) => String(method).startsWith("Input."))).toEqual([]);
    // The owner minimises / hides the window: the page is not on screen, so it is carried again.
    f.window.isVisible.mockReturnValue(false);
    await expect(press()).rejects.toMatchObject({ code: "busy", reason: "moving_to_background" });
    await until(() => mocks.carriers.length === 2);
  });
  it("bring to front: the running action finishes first, new ones are busy, the lease survives and the webview reopens the exact URL", async () => {
    const f = fixture(); await f.enable();
    const { guest, act, frame, tabKey, lease, mount } = await backgroundAgentTab(f);
    const gate = deferred<void>(); frame(guest, gate.promise);
    const running = act(); let runningDone = false; void running.then(() => { runningDone = true; }, () => {});
    await until(() => guest.debugger.sendCommand.mock.calls.some(([method]) => method === "Page.getFrameTree"));
    let reserved: BrowserTabMount | undefined;
    const front = f.ipc({ op: "open", tabKey, url: "http://localhost:26180/page", identity: { agentOpened: true } }).then((value: BrowserTabMount) => { reserved = value; });
    await flush();
    expect(reserved).toBeUndefined(); expect((await f.list())[0]?.handover).toBe(true);
    await expect(act()).rejects.toMatchObject({ code: "busy" });
    gate.resolve(); await running; expect(runningDone).toBe(true);
    await front;
    expect(reserved).toMatchObject({ guestId: mount.guestId, pool: "agent" }); expect(reserved!.carrier).toBeUndefined();
    const webview = f.attach(reserved!);
    await f.ipc({ op: "open", tabKey, url: "http://localhost:26180/page", identity: { agentOpened: true }, receipt: { src: reserved!.src, webContentsId: webview.id } });
    await until(() => webview.loads.length === 1); await flush();
    expect(webview.loads).toEqual([PAGE]); expect(guest.dead).toBe(true);
    expect(f.peer().options.localLeases().map(item => item.leaseId)).toEqual([lease.leaseId]);
    const row = (await f.list())[0]!;
    expect(row).toMatchObject({ guestId: mount.guestId, pool: "agent", lease: { leaseId: lease.leaseId, state: "active" }, control: { state: "granted" } });
    expect(row.carrier).toBeUndefined(); expect(row.handover).toBeUndefined();
    // In front the visible-only rule applies again.
    f.window.isVisible.mockReturnValue(false); frame(webview);
    await expect(act()).rejects.toMatchObject({ code: "target_hidden" });
  });
  it("run in background: the webview page moves into a new carrier, the lease and a pause survive", async () => {
    const f = fixture(); await f.enable(); const open = await pendingAgentOpen(f, PAGE);
    const { guest: webview, reserved } = await f.mount(open.intent.tabKey, open.intent.url, "local", { pendingOpen: open.intent.requestId, agentOpened: true });
    await until(() => open.peer.options.localLeases().length === 1); const lease = open.peer.options.localLeases()[0]!;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId: lease.leaseId, held: true }); await open.result;
    await f.ipc({ op: "pauseLease", tabKey: open.intent.tabKey, leaseId: lease.leaseId });
    await f.ipc({ op: "toBackground", tabKey: open.intent.tabKey });
    const carrier = mocks.carriers.at(-1)!;
    expect(webview.dead).toBe(true); expect(carrier.guest.loads).toEqual([PAGE]);
    const row = (await f.list())[0]!;
    expect(row).toMatchObject({ guestId: reserved.guestId, carrier: "background", lease: { leaseId: lease.leaseId }, control: { state: "paused" } });
    await f.ipc({ op: "resumeLease", tabKey: open.intent.tabKey, leaseId: lease.leaseId, settings: DEFAULT_BROWSER_CONTROL_SETTINGS });
    f.window.isVisible.mockReturnValue(false);
    carrier.guest.debugger.sendCommand.mockImplementation(async (method: string) => method === "Page.getFrameTree" ? { frameTree: { frame: { id: "main", url: carrier.guest.url } } } : {});
    await expect(open.peer.options.execute(command(open.peer, { kind: "tab.act", action: { kind: "wait", condition: { kind: "url", url: PAGE } } },
      { leaseId: lease.leaseId, target: { hostId: "local", deviceId: open.peer.options.deviceId, guestId: reserved.guestId } }), context().value)).resolves.toMatchObject({ kind: "tab.act" });
    // Closing the tab destroys the carrier and ends the lease.
    await f.ipc({ op: "close", tabKey: open.intent.tabKey });
    expect(carrier.guest.dead).toBe(true); expect(open.peer.options.localLeases()).toEqual([]);
  });
  it("N2 answers the proxy challenge for the exact carrier only (no hostWebContents), never for a stray window", async () => {
    vi.stubEnv("CUTEX_DESKTOP_BROWSER_EGRESS", "n2");
    const f = fixture(); await f.enable();
    const { guest } = await backgroundAgentTab(f, "https://example.test/page");
    expect(guest.hostWebContents).toBeUndefined(); await flush();
    const info = { isProxy: true, host: "127.0.0.1", port: 26391, scheme: "basic", realm: "test-realm" };
    const challenge = (contents: unknown) => { const callback = vi.fn(); for (const fn of mocks.appListeners.get("login") ?? []) fn({ preventDefault() {} }, contents, {}, info, callback); return callback.mock.calls; };
    expect(challenge(guest)).toEqual([["test-only", "not-a-real-credential"]]);
    const stray = new ContentsMock(mocks.sessions.get("persist:browser-agent-local") as SessionMock);
    expect(challenge(stray)).toEqual([[]]); expect(challenge(f.owner)).toEqual([[]]);
  });
});


const loginFixture = () => {
  mocks.identity = JSON.stringify([["local", "11111111-2222-4333-8444-555555555501"], ["local", "11111111-2222-4333-8444-555555555502"], ["local", "11111111-2222-4333-8444-555555555503"], ["local", "11111111-2222-4333-8444-555555555504"], ["local", "11111111-2222-4333-8444-555555555505"]]);
  return fixture();
};

describe("agent-pool login warning boundary", () => {
  it("warns only after actual owner input, ignores agent dispatch and clears on navigation", async () => {
    const f = loginFixture(); await f.enable();
    const { guest } = await f.mount("11111111-2222-4333-8444-555555555501", "http://localhost:26180/login", "local", { agentOpened: true });
    expect((await f.list())[0]?.loginOrigin).toBeNull();
    guest.executeJavaScriptInIsolatedWorld.mockResolvedValue(true);
    const agentInput = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
    guest.emit("before-input-event", {}, { type: "keyDown", key: "a" }); await flush();
    expect(guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    agentInput.mockRestore();
    guest.emit("before-mouse-event", {}, { type: "mouseDown" }); await flush();
    expect((await f.list())[0]?.loginOrigin).toBe("http://localhost:26180");
    expect(f.events.findLast(event => event.tabKey === "11111111-2222-4333-8444-555555555501")?.loginOrigin).toBe("http://localhost:26180");
    guest.emit("did-start-navigation", {}, guest.getURL(), false, true);
    expect((await f.list())[0]?.loginOrigin).toBeNull();
    const owner = await f.mount("real-owner", "http://localhost:26180/login");
    owner.guest.executeJavaScriptInIsolatedWorld.mockClear().mockResolvedValue(true);
    owner.guest.emit("before-input-event", {}, { type: "keyDown", key: "a" }); await flush();
    expect(owner.guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
  });
  it("does not lose the first login keystroke while a mouse-focus probe is pending", async () => {
    const f = loginFixture(); await f.enable();
    const { guest } = await f.mount("11111111-2222-4333-8444-555555555501", "http://localhost:26184/login", "local", { agentOpened: true });
    const focus = deferred<boolean>();
    guest.executeJavaScriptInIsolatedWorld.mockReturnValueOnce(focus.promise).mockResolvedValue(true);
    guest.emit("before-mouse-event", {}, { type: "mouseDown" });
    guest.emit("before-input-event", {}, { type: "keyDown", key: "a" });
    focus.resolve(false); await flush();
    expect(guest.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(2);
    expect((await f.list())[0]?.loginOrigin).toBe("http://localhost:26184");
  });
  it.each([true, false])("drops a late same-URL navigation result (main frame %s) and page messages cannot trigger detection", async mainFrame => {
    const f = loginFixture(); await f.enable();
    const { guest } = await f.mount("11111111-2222-4333-8444-555555555502", "http://localhost:26181/login", "local", { agentOpened: true });
    const pending = deferred<boolean>();
    guest.executeJavaScriptInIsolatedWorld.mockReturnValue(pending.promise);
    guest.emit("ipc-message", { channel: "login-intent", args: [true] });
    expect(guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    guest.emit("before-input-event", {}, { type: "keyDown", key: "a" });
    guest.emit("did-start-navigation", {}, guest.getURL(), false, mainFrame);
    pending.resolve(true); await flush();
    expect((await f.list())[0]?.loginOrigin).toBeNull();
  });
  it("dismisses by host and origin across agent tabs and rejects forged or stale owner requests", async () => {
    const f = loginFixture(); await f.enable();
    const a = await f.mount("11111111-2222-4333-8444-555555555503", "http://localhost:26182/a", "local", { agentOpened: true });
    const b = await f.mount("11111111-2222-4333-8444-555555555504", "http://localhost:26182/b", "local", { agentOpened: true });
    for (const { guest } of [a, b]) { guest.executeJavaScriptInIsolatedWorld.mockResolvedValue(true); guest.emit("before-mouse-event", {}, { type: "mouseUp" }); }
    await flush();
    const request = { op: "dismissLoginWarning", tabKey: "11111111-2222-4333-8444-555555555503", origin: "http://localhost:26182" };
    await expect(f.ipc(request, { sender: a.guest })).rejects.toThrow("untrusted_sender");
    await expect(f.ipc(request, { frame: {} })).rejects.toThrow("untrusted_sender");
    await expect(f.ipc({ ...request, origin: "http://elsewhere.invalid" })).rejects.toMatchObject({ code: "invalid_request" });
    await f.ipc(request);
    expect((await f.list()).every(row => row.loginOrigin === null)).toBe(true);
    b.guest.executeJavaScriptInIsolatedWorld.mockClear();
    b.guest.emit("before-input-event", {}, { type: "keyDown", key: "a" }); await flush();
    expect(b.guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
  });
  it("opens a fresh owner-pool copy with the exact current URL kept only in main", async () => {
    const f = loginFixture(); await f.enable();
    const raw = "http://localhost:26183/login?token=copy-secret&view=one#return-secret";
    const source = await f.mount("11111111-2222-4333-8444-555555555505", raw, "local", { agentOpened: true });
    const before = (await f.list()).find(row => row.tabKey === "11111111-2222-4333-8444-555555555505")!;
    await expect(f.ipc({ op: "openOwnerCopy", tabKey: "11111111-2222-4333-8444-555555555505" }, { sender: source.guest })).rejects.toThrow("untrusted_sender");
    await expect(f.ipc({ op: "openOwnerCopy", tabKey: "11111111-2222-4333-8444-555555555505" }, { epoch: "stale" })).rejects.toThrow();
    const copy = await f.ipc({ op: "openOwnerCopy", tabKey: "11111111-2222-4333-8444-555555555505" });
    expect(copy.tabKey).not.toBe("11111111-2222-4333-8444-555555555505");
    expect(copy.url).toBe("http://localhost:26183/login?view=one");
    const mounted = await f.mount(copy.tabKey, copy.url);
    expect(mounted.reserved.pool).toBe("owner");
    expect(mounted.reserved.partition).toBe("persist:browser-local");
    expect(mounted.guest.loads.at(-1)).toBe(raw);
    expect((await f.list()).find(row => row.tabKey === "11111111-2222-4333-8444-555555555505")).toEqual(before);
    expect(source.guest.getURL()).toBe(raw);
    expect(JSON.stringify(f.events)).not.toContain("copy-secret");
    expect(JSON.stringify(mocks.storageWrites)).not.toContain("copy-secret");
    await expect(f.ipc({ op: "openOwnerCopy", tabKey: copy.tabKey })).rejects.toMatchObject({ code: "permission_denied" });
  });
});

// r308 browser identities (docs/research/browser-identities-r308-contract.md): negotiation, identities.list, the identity
// of an agent's new tab, the direct claim and the send confirmation, through the installed relay executor.
describe("browser-identities-v1 (r308)", () => {
  const IDS = "browser-identities-v1";
  async function identitiesFixture(listed = true, nativeViews = false) {
    const f = fixture(["local"], true, {}, nativeViews);
    f.connections.get("local")!.daemon.capabilities.mockResolvedValue({ featureList: ["browser-relay-v1", ...(listed ? [IDS] : [])] });
    await f.enable(); return f;
  }
  const identityIpc = (f: ReturnType<typeof fixture>, request: unknown): Promise<any> =>
    mocks.handlers.get(BROWSER_IDENTITY_CHANNEL)!({ sender: f.owner, senderFrame: f.owner.mainFrame }, request);
  async function setAccess(f: ReturnType<typeof fixture>, access: Partial<BrowserIdentityAccess>, id = "default") {
    const row = (await identityIpc(f, { op: "state" })).identities.find((item: { id: string }) => item.id === id);
    await identityIpc(f, { op: "setAccess", id, expectedRevision: row.revision, access: { ...DEFAULT_BROWSER_IDENTITY_ACCESS, ...access } });
    return row.name as string;
  }
  const PA = { kind: "assistant", assistantId: "pa-one" } as const;
  let sequence = 0;
  const run = (f: ReturnType<typeof fixture>, operation: RelayCommand["operation"], overrides: Partial<RelayCommand> = {}, ctx = context()) =>
    f.peer().options.execute(command(f.peer(), operation, { requestId: `r308-${++sequence}`, ...overrides }), ctx.value);
  async function openAs(f: ReturnType<typeof fixture>, identity: string | undefined, actor?: unknown, url = "http://localhost:26180/r308") {
    const peer = f.peer(), ctx = context();
    const request = command(peer, { kind: "tabs.open", url, ...(identity !== undefined ? { identity } : {}) } as RelayCommand["operation"],
      { requestId: `r308-open-${++sequence}`, ...(actor ? { actor } : {}) });
    const result = peer.options.execute(request, ctx.value); void result.catch(() => {});
    await until(() => f.events.some(event => event.kind === "agent-open" && event.openIntent?.requestId === request.requestId));
    const event = f.events.findLast(event => event.kind === "agent-open" && event.openIntent?.requestId === request.requestId)!;
    return { request, result, event, intent: event.openIntent! };
  }
  /** The renderer side of an agent open: mount, receipt, hold. Resolves with the relay result. */
  async function completeOpen(f: ReturnType<typeof fixture>, open: Awaited<ReturnType<typeof openAs>>, identity: Record<string, unknown>) {
    const reserved = await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity }) as BrowserTabMount;
    const guest = f.attach(reserved);
    await f.ipc({ op: "open", tabKey: open.intent.tabKey, url: open.intent.url, identity, receipt: { src: reserved.src, webContentsId: guest.id } });
    await until(() => f.events.some(event => event.tabKey === open.intent.tabKey && event.lease?.state === "pending"));
    const leaseId = f.events.findLast(event => event.tabKey === open.intent.tabKey && event.lease)!.lease!.leaseId;
    await f.ipc({ op: "holdReady", tabKey: open.intent.tabKey, leaseId, held: true });
    return { reserved, guest, result: await open.result };
  }

  it.each([true, false])("registration offers browser-identities-v1 only when the host lists it (listed=%s)", async listed => {
    const f = await identitiesFixture(listed);
    expect(f.peer().options.capabilities?.()).toEqual(listed ? [IDS] : []);
  });
  it("identities.list: own and once first, owner identities only as their access allows the caller", async () => {
    const f = await identitiesFixture();
    const ids = async (actor?: unknown) => ((await run(f, { kind: "identities.list" } as RelayCommand["operation"], actor ? { actor } : {})) as any).identities;
    expect(await ids()).toEqual([{ id: "own", kind: "own", name: "own", confirmSends: false }, { id: "once", kind: "once", name: "once", confirmSends: false }]);
    expect(await ids(PA)).toHaveLength(2); // default access: no assistant
    const name = await setAccess(f, { assistants: "all" });
    const listed = await ids(PA);
    expect(listed.map((item: { kind: string }) => item.kind)).toEqual(["own", "once", "owner"]);
    expect(listed[2]).toMatchObject({ id: "default", kind: "owner", name, confirmSends: true });
    expect(await ids()).toHaveLength(2); // a plain agent never
    expect(await ids({ kind: "director", projectId: "p" })).toHaveLength(2); // directors not ticked
    await setAccess(f, { assistants: "chosen", chosen: [{ hostId: "local", assistantId: "pa-other" }], directors: true });
    expect(await ids(PA)).toHaveLength(2);
    expect(await ids({ kind: "director", projectId: "p" })).toHaveLength(3);
  });
  it("without negotiation identities.list and the direct claim are unsupported_operation", async () => {
    const f = await identitiesFixture(false);
    await expect(run(f, { kind: "identities.list" } as RelayCommand["operation"])).rejects.toMatchObject({ code: "unsupported_operation" });
    await expect(run(f, { kind: "tabs.claim", reason: "read the page" } as RelayCommand["operation"])).rejects.toMatchObject({ code: "unsupported_operation" });
  });
  it.each([true, false])("tabs.open: an omitted identity is the agent's own, reported on the result only when negotiated (negotiated=%s)", async listed => {
    const f = await identitiesFixture(listed), open = await openAs(f, listed ? undefined : "default", listed ? undefined : PA);
    expect(open.event.pool).toBe("agent");
    const { reserved, result } = await completeOpen(f, open, { pendingOpen: open.intent.requestId, agentOpened: true });
    expect(reserved.partition).toMatch(/^persist:browser-ag-[a-f0-9]{32}-local$/); // an old host's identity field is ignored
    expect((result as any).tab.identity).toEqual(listed ? { kind: "own" } : undefined);
  });
  it("tabs.open identity once: a fresh in-memory identity; a fifth live one is lease_limit once_identity_limit", async () => {
    const f = await identitiesFixture();
    const first = await openAs(f, "once");
    const reserved = await f.ipc({ op: "open", tabKey: first.intent.tabKey, url: first.intent.url, identity: { pendingOpen: first.intent.requestId, agentOpened: true } }) as BrowserTabMount;
    expect(reserved.partition).toMatch(/^browser-once-[a-f0-9]{32}-local$/);
    for (let i = 0; i < 3; i++) await openAs(f, "once");
    const storage = mocks.storageWrites.length;
    await expect(run(f, { kind: "tabs.open", url: "http://localhost:26180/fifth", identity: "once" } as RelayCommand["operation"]))
      .rejects.toMatchObject({ code: "lease_limit", detail: { reason: "once_identity_limit" } });
    expect(mocks.storageWrites).toHaveLength(storage);
  });
  it("tabs.open into an owner identity: by id or exact name when access allows, an owner-pool tab, in a carrier of that identity when its card asks", async () => {
    const f = await identitiesFixture(), name = await setAccess(f, { assistants: "all" });
    const open = await openAs(f, `  ${name.toUpperCase()} `, PA);
    expect(open.event.pool).toBe("owner"); expect(open.intent).toMatchObject({ pool: "owner", identity: { kind: "owner", name } });
    const { reserved, result } = await completeOpen(f, open, { pendingOpen: open.intent.requestId });
    expect(reserved).toMatchObject({ pool: "owner", partition: "persist:browser-local" });
    expect(mocks.createCarrier).not.toHaveBeenCalled();
    expect(result).toMatchObject({ kind: "tabs.open", tab: { guestId: reserved.guestId, identity: { kind: "owner", name } } });
    expect(mocks.identity ?? "").not.toContain(open.intent.tabKey); // never agent provenance (absent rows are owner tabs)
    // By id too. Owner 2026-12-02: the agent's own open may run in the background carrier, in the owner identity's partition.
    const second = await openAs(f, "default", PA);
    expect(second.event.pool).toBe("owner");
    await expect(f.ipc({ op: "open", tabKey: second.intent.tabKey, url: second.intent.url, identity: { pendingOpen: second.intent.requestId, carrier: "background" } }))
      .resolves.toMatchObject({ carrier: "background", pool: "owner", partition: "persist:browser-local" });
    expect(mocks.createCarrier).toHaveBeenCalledOnce(); expect(mocks.carriers[0]!.options.identityId).toBeDefined();
  });
  it.runIf(process.platform === "win32")("agent open in an allowed owner identity starts parked and access revocation keeps the native page for its owner", async () => {
    const f = await identitiesFixture(true, true); await f.ipc({ op: "nativeTabs", enabled: true, held: true });
    const name = await setAccess(f, { assistants: "all" });
    const open = await openAs(f, "default", PA);
    const { tabKey, url } = open.intent;
    const identity = { pendingOpen: open.intent.requestId, carrier: "background" };
    const mount = await f.ipc({ op: "open", tabKey, url, identity }) as BrowserTabMount;
    expect(mount).toMatchObject({ pool: "owner", partition: "persist:browser-local", engine: "native", src: "", carrier: "background" });
    const view = f.contentView.addChildView.mock.calls[0]![0];
    await until(() => f.events.some(event => event.tabKey === tabKey && event.lease?.state === "pending"));
    const leaseId = f.events.findLast(event => event.tabKey === tabKey && event.lease)!.lease!.leaseId;
    await f.ipc({ op: "holdReady", tabKey, leaseId, held: true });
    await expect(open.result).resolves.toMatchObject({ kind: "tabs.open", tab: { guestId: mount.guestId, identity: { kind: "owner", name } } });
    expect(view.setVisible).toHaveBeenLastCalledWith(false);
    expect(mocks.createCarrier).not.toHaveBeenCalled();
    await setAccess(f, {});
    await expect(run(f, { kind: "tab.snapshot" }, { actor: PA, leaseId,
      target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: mount.guestId } })).rejects.toMatchObject({ code: "identity_not_allowed" });
    expect(view.webContents.dead).toBe(false);
    await expect(f.ipc({ op: "open", tabKey, url })).resolves.toMatchObject({ engine: "native", guestId: mount.guestId });
    expect(view.webContents.loads).toEqual([url]);
  });
  it.runIf(process.platform === "win32")("unmount cancels a parked native open before the agent lease is confirmed", async () => {
    const f = await identitiesFixture(true, true);
    await f.ipc({ op: "nativeTabs", enabled: true, held: true });
    await setAccess(f, { assistants: "all" });
    const { intent, result } = await openAs(f, "default", PA);
    await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url, identity: { pendingOpen: intent.requestId, carrier: "background" } });
    const view = f.contentView.addChildView.mock.lastCall![0];
    await until(() => f.events.some(event => event.tabKey === intent.tabKey && event.lease?.state === "pending"));
    await f.ipc({ op: "close", tabKey: intent.tabKey, unmount: true });
    await expect(result).rejects.toMatchObject({ code: "stale_request" });
    expect(view.webContents.dead).toBe(true);
    expect(f.contentView.removeChildView).toHaveBeenCalledWith(view);
  });
  it.runIf(process.platform === "win32").each(["identity removed", "guest crashed"])("parked native page and lease are retired when %s", async reason => {
    const f = await identitiesFixture(true, true);
    await f.ipc({ op: "nativeTabs", enabled: true, held: true });
    const identity = await identityIpc(f, { op: "create", name: "Work", color: "teal" });
    await setAccess(f, { assistants: "all" }, identity.id);
    const { intent, result } = await openAs(f, identity.id, PA);
    const mount = await f.ipc({ op: "open", tabKey: intent.tabKey, url: intent.url,
      identity: { pendingOpen: intent.requestId, carrier: "background" } }) as BrowserTabMount;
    const view = f.contentView.addChildView.mock.lastCall![0];
    await until(() => f.events.some(event => event.tabKey === intent.tabKey && event.lease?.state === "pending"));
    const leaseId = f.events.findLast(event => event.tabKey === intent.tabKey && event.lease)!.lease!.leaseId;
    await f.ipc({ op: "holdReady", tabKey: intent.tabKey, leaseId, held: true });
    await result;
    expect(mount.carrier).toBe("background");
    expect(view.webContents.setBackgroundThrottling).toHaveBeenCalledWith(false);
    if (reason === "identity removed") await identityIpc(f, { op: "remove", id: identity.id });
    else view.webContents.emit("render-process-gone", {}, { reason: "crashed" });
    await until(() => f.peer().revokeLease.mock.calls.some(([id]) => id === leaseId));
    expect(view.webContents.dead).toBe(true);
    expect(f.contentView.removeChildView).toHaveBeenCalledWith(view);
  });
  it("tabs.open refuses an owner identity the caller may not use, or a name that matches none, before any tab", async () => {
    const f = await identitiesFixture();
    await expect(run(f, { kind: "tabs.open", url: "http://localhost:26180/x", identity: "default" } as RelayCommand["operation"], { actor: PA }))
      .rejects.toMatchObject({ code: "identity_not_allowed" });
    await setAccess(f, { assistants: "all" });
    await expect(run(f, { kind: "tabs.open", url: "http://localhost:26180/x", identity: "default" } as RelayCommand["operation"]))
      .rejects.toMatchObject({ code: "identity_not_allowed" }); // a plain agent never
    await expect(run(f, { kind: "tabs.open", url: "http://localhost:26180/x", identity: "nobody" } as RelayCommand["operation"], { actor: PA }))
      .rejects.toMatchObject({ code: "identity_unknown" });
    expect(await f.list()).toEqual([]); expect(mocks.storageWrites).toEqual([]); expect(f.peer().grantLease).not.toHaveBeenCalled();
  });
  it("direct claim: main grants the matching owner tab (source agent-claim) before replying; nothing matching is no_matching_tab", async () => {
    const f = await identitiesFixture();
    await expect(run(f, { kind: "tabs.claim", reason: "read the page" } as RelayCommand["operation"])).rejects.toMatchObject({ code: "no_matching_tab" });
    expect(f.peer().grantLease).not.toHaveBeenCalled();
    const name = await setAccess(f, { assistants: "all" });
    const { reserved } = await f.mount("owner-one", "http://localhost:26180/");
    const claimed = run(f, { kind: "tabs.claim", reason: "read the page", urlHint: "http://localhost:26180/" } as RelayCommand["operation"], { actor: PA, requestId: "claim-one" });
    await until(() => f.events.some(event => event.tabKey === "owner-one" && event.lease?.state === "pending"));
    const leaseId = f.events.findLast(event => event.tabKey === "owner-one" && event.lease)!.lease!.leaseId;
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId, held: true });
    await expect(claimed).resolves.toEqual({ kind: "tabs.claim", tab: expect.objectContaining({ guestId: reserved.guestId, identity: { kind: "owner", name } }) });
    expect(f.peer().grantLease).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ guestId: reserved.guestId, cutexSessionId: "session-one", source: { kind: "agent-claim", requestId: "claim-one" } }));
    expect((await f.ipc({ op: "claimAudit" }))[0]).toMatchObject({ sessionId: "session-one", reason: "direct", origin: "http://localhost:26180" }); // newest first
    // A granted tab is no longer a candidate; a non-local hint is never opened for the agent.
    await expect(run(f, { kind: "tabs.claim", reason: "again", urlHint: "https://mail.example.com/" } as RelayCommand["operation"], { actor: PA })).rejects.toMatchObject({ code: "no_matching_tab" });
    expect(f.peer().grantLease).toHaveBeenCalledOnce();
  });

  // Audit 2026-12-01 P1: removing an agent from an identity's 「谁可以用」 ends the leases that list admitted, at once.
  async function claimedAs(f: ReturnType<typeof fixture>, actor: unknown = PA) {
    const { reserved } = await f.mount("owner-one", "http://localhost:26180/");
    const claimed = run(f, { kind: "tabs.claim", reason: "read the page", urlHint: "http://localhost:26180/" } as RelayCommand["operation"], { actor: actor as RelayCommand["actor"], requestId: `claim-${++sequence}` });
    await until(() => f.events.some(event => event.tabKey === "owner-one" && event.lease?.state === "pending"));
    const leaseId = f.events.findLast(event => event.tabKey === "owner-one" && event.lease)!.lease!.leaseId;
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId, held: true });
    await claimed;
    const target = { leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } };
    vi.spyOn(InAppProvider.prototype, "snapshot").mockResolvedValue({ pageGeneration: (await f.list())[0]!.pageGeneration, snapshotId: 1, url: "http://localhost:26180/", nodes: [], truncated: false } as any);
    return { leaseId, target, snapshot: (overrides: Partial<RelayCommand> = {}) => run(f, { kind: "tab.snapshot" }, { ...target, actor: actor as RelayCommand["actor"], ...overrides }) };
  }
  it("removing an agent from the list revokes its claimed lease at once; its next command is identity_not_allowed", async () => {
    const f = await identitiesFixture();
    await setAccess(f, { assistants: "chosen", chosen: [{ hostId: "local", assistantId: "pa-one" }] });
    const c = await claimedAs(f);
    await expect(c.snapshot()).resolves.toMatchObject({ kind: "tab.snapshot" });
    expect(f.peer().revokeLease).not.toHaveBeenCalled();
    await setAccess(f, { assistants: "chosen", chosen: [] });
    await until(() => f.peer().revokeLease.mock.calls.some(([id]) => id === c.leaseId));
    await expect(c.snapshot()).rejects.toMatchObject({ code: "identity_not_allowed" });
    // The tab stays the owner's (open, no agent lease): nothing is closed.
    expect((await f.list()).map(t => t.tabKey)).toContain("owner-one");
    expect(f.events.findLast(event => event.tabKey === "owner-one")?.lease).toBeUndefined();
  });
  it("an access edit that still allows the agent keeps its lease working", async () => {
    const f = await identitiesFixture();
    await setAccess(f, { assistants: "all" });
    const c = await claimedAs(f);
    await setAccess(f, { assistants: "chosen", chosen: [{ hostId: "local", assistantId: "pa-one" }], directors: true });
    await flush();
    await expect(c.snapshot()).resolves.toMatchObject({ kind: "tab.snapshot" });
    expect(f.peer().revokeLease).not.toHaveBeenCalled();
  });
  it("dispatch re-checks the authenticated actor: a command from an actor the list does not allow is refused and revokes", async () => {
    const f = await identitiesFixture();
    await setAccess(f, { assistants: "all" });
    const c = await claimedAs(f);
    await expect(c.snapshot({ actor: { kind: "agent" } as RelayCommand["actor"] })).rejects.toMatchObject({ code: "identity_not_allowed" });
    expect(f.peer().revokeLease).toHaveBeenCalledWith(c.leaseId);
  });
  it("the owner's own hand-over is the owner's per-tab decision: an access edit does not revoke it", async () => {
    const f = await identitiesFixture();
    await setAccess(f, { assistants: "all" });
    await f.mount("owner-one", "http://localhost:26180/");
    const pending = await pendingOwnerGrant(f);
    await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
    await setAccess(f, {});
    await flush();
    expect(f.peer().revokeLease).not.toHaveBeenCalled();
  });

  describe("send confirmation", () => {
    const SEND = { tag: "button", type: "submit", role: "button", name: "Send", editable: false, formOwner: true, formHasSubmit: true, formTextFields: 1 };
    const OTHER = { tag: "div", type: null, role: null, name: "Next", editable: false, formOwner: false, formHasSubmit: false, formTextFields: 0 };
    async function grantedOwnerTab(target: typeof SEND | typeof OTHER = SEND) {
      const f = await identitiesFixture();
      const { guest, reserved } = await f.mount("owner-one", "http://localhost:26180/");
      const pending = await pendingOwnerGrant(f);
      await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true }); await pending.grant;
      const pageGeneration = (await f.list())[0]!.pageGeneration;
      const spies: { mockRestore(): void }[] = [
        vi.spyOn(InAppProvider.prototype, "snapshot").mockResolvedValue({ pageGeneration, snapshotId: 1, url: "http://localhost:26180/", nodes: [{ ref: "send-ref", role: "button", name: "Send" }], truncated: false } as any),
        vi.spyOn(InAppProvider.prototype, "describeCommit").mockResolvedValue(target as any),
      ];
      const action = vi.spyOn(InAppProvider.prototype, "action").mockResolvedValue({ status: "dispatched", pageGeneration } as any); spies.push(action);
      cleanups.push(() => { for (const spy of spies) spy.mockRestore(); });
      const target_ = { leaseId: pending.leaseId, target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId } };
      await run(f, { kind: "tab.snapshot" }, target_);
      const click = (ctx = context()) => run(f, { kind: "tab.act", action: { kind: "click", ref: "send-ref" } }, target_, ctx);
      const gesture = () => f.owner.emit("before-mouse-event", {}, { type: "mouseDown" });
      return { ...f, guest, reserved, action, click, gesture };
    }
    const cards = (f: ReturnType<typeof fixture>) => f.ipc({ op: "sendConfirms" }) as Promise<any[]>;
    it("holds a recognised send in an identity with 发送/提交前问我; allow needs the owner's native gesture", async () => {
      const f = await grantedOwnerTab();
      const acting = f.click(); void acting.catch(() => {});
      await until(() => f.events.some(event => event.kind === "send-confirm"));
      const [card] = await cards(f);
      expect(card).toMatchObject({ tabKey: "owner-one", sessionId: "session-one", identityId: "default", action: "click", label: "Send" });
      expect(f.events.find(event => event.kind === "send-confirm")?.sendConfirm).toMatchObject({ confirmId: card.confirmId });
      expect(f.action).not.toHaveBeenCalled();
      await expect(f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true })).rejects.toMatchObject({ code: "permission_denied", message: "owner_gesture_required" });
      expect(f.action).not.toHaveBeenCalled();
      f.gesture();
      await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
      await expect(acting).resolves.toMatchObject({ kind: "tab.act" });
      expect(f.action).toHaveBeenCalledOnce();
      expect(f.events.find(event => event.kind === "send-confirm-ended")?.sendConfirm).toMatchObject({ confirmId: card.confirmId, outcome: "allowed" });
      expect(await cards(f)).toEqual([]);
    });
    it("a refusal is approval_denied and nothing runs", async () => {
      const f = await grantedOwnerTab();
      const acting = f.click(); void acting.catch(() => {});
      await until(() => f.events.some(event => event.kind === "send-confirm"));
      const [card] = await cards(f);
      await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: false }); // no gesture needed to refuse
      await expect(acting).rejects.toMatchObject({ code: "approval_denied" });
      expect(f.action).not.toHaveBeenCalled(); expect(await cards(f)).toEqual([]);
    });
    it("unanswered before the deadline is approval_required; the card stays and its allow lets the identical retry through once", async () => {
      const f = await grantedOwnerTab();
      const controller = new AbortController(), deadline = Date.now() + 1_200;
      const short = { controller, value: { signal: controller.signal, deadline, remainingMs: () => Math.max(0, deadline - Date.now()), stage: vi.fn() } as RelayExecutionContext };
      await expect(f.click(short)).rejects.toMatchObject({ code: "approval_required" });
      expect(f.action).not.toHaveBeenCalled();
      const [card] = await cards(f);
      f.gesture(); await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
      await expect(f.click()).resolves.toMatchObject({ kind: "tab.act" });
      expect(f.action).toHaveBeenCalledOnce();
      expect(f.events.filter(event => event.kind === "send-confirm")).toHaveLength(1);
      // One-shot: the next identical send asks again.
      const again = f.click(); void again.catch(() => {});
      await until(() => f.events.filter(event => event.kind === "send-confirm").length === 2);
    });
    // Audit 2026-12-01 P2: an allow covers the facts the owner was shown; a changed target asks again.
    it("allowed, but the target changed before dispatch (same ref and generation): nothing runs and the owner is asked again", async () => {
      const f = await grantedOwnerTab();
      const acting = f.click(); void acting.catch(() => {});
      await until(() => f.events.some(event => event.kind === "send-confirm"));
      const [card] = await cards(f);
      vi.spyOn(InAppProvider.prototype, "describeCommit").mockResolvedValue({ ...SEND, name: "Delete account" } as any);
      f.gesture(); await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
      await until(() => f.events.filter(event => event.kind === "send-confirm").length === 2);
      expect(f.events.filter(event => event.kind === "send-confirm")[1]!.sendConfirm).toMatchObject({ label: "Delete account" });
      expect(f.action).not.toHaveBeenCalled();
      const [second] = await cards(f);
      await f.ipc({ op: "sendConfirmAnswer", confirmId: second.confirmId, allow: false });
      await expect(acting).rejects.toMatchObject({ code: "approval_denied" });
      expect(f.action).not.toHaveBeenCalled();
    });
    it("an allow kept for the retry expires when the page navigated meanwhile; the retry asks again", async () => {
      const f = await grantedOwnerTab();
      const controller = new AbortController(), deadline = Date.now() + 1_200;
      const short = { controller, value: { signal: controller.signal, deadline, remainingMs: () => Math.max(0, deadline - Date.now()), stage: vi.fn() } as RelayExecutionContext };
      await expect(f.click(short)).rejects.toMatchObject({ code: "approval_required" });
      const [card] = await cards(f);
      f.gesture(); await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
      // Another origin now (the ref and page generation the agent holds are unchanged).
      (f.guest as unknown as { url: string }).url = "http://localhost:26181/other";
      const retry = f.click(); void retry.catch(() => {});
      await until(() => f.events.filter(event => event.kind === "send-confirm").length === 2);
      expect(f.events.findLast(event => event.kind === "send-confirm-ended" && event.sendConfirm?.confirmId === card.confirmId)?.sendConfirm).toMatchObject({ outcome: "expired" });
      expect(f.action).not.toHaveBeenCalled();
    });
    it("an unheld action followed within 2 s by a page write is recorded (never blocked); reads are not", async () => {
      const f = await grantedOwnerTab(OTHER);
      await expect(f.click()).resolves.toMatchObject({ kind: "tab.act" });
      expect(f.events.some(event => event.kind === "send-confirm")).toBe(false);
      const ownerSession = mocks.sessions.get("persist:browser-local") as SessionMock;
      const before = ownerSession.webRequest.onBeforeRequest.mock.calls.at(-1)![1] as (details: unknown, done: (value: { cancel?: boolean }) => void) => void;
      const request = (method: string, url: string) => { let cancel: boolean | undefined; before({ id: ++sequence, webContentsId: f.guest.id, url, method, resourceType: "xhr", initiatorOrigin: "http://localhost:26180" }, value => { cancel = value.cancel; }); return cancel; };
      expect(request("GET", "http://localhost:26180/api/read")).not.toBe(true);
      expect(request("POST", "http://localhost:26180/api/send?token=private")).not.toBe(true);
      expect(await f.ipc({ op: "sendAudit" })).toEqual([expect.objectContaining({ sessionId: "session-one", origin: "http://localhost:26180", path: "/api/send", method: "POST" })]);
      expect(JSON.stringify(await f.ipc({ op: "sendAudit" }))).not.toContain("private");
    });
  });
});
