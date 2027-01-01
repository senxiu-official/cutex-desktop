import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, vi, type Mock } from "vitest";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import type { HostManager } from "../../src/main/hosts";
import type { BrowserRelayOptions, RelayExecutionContext } from "../../src/main/browser/relay";
import type { RelayBinding, RelayCommand, RelayGrant, RelayLease } from "../../src/main/browser/relayTypes";
import type { BrowserEvent, BrowserMountIdentity, BrowserTabMount, BrowserTabView } from "../../src/shared/browser";
import { BROWSER_CHANNEL, DEFAULT_BROWSER_CONTROL_SETTINGS } from "../../src/shared/browser";
import { installBrowser } from "../../src/main/browser/install";
import { BROWSER_NATIVE_CHANNEL } from "../../src/shared/browserNativeTabs";
import { browserPartition } from "../../src/main/browser/attachPolicy";
import { DebuggerMock } from "./debuggerMock";

// This suite exercises the installed owner IPC boundary and the real registry, lease
// coordinator, provider, network and visibility guards. Only Electron primitives,
// device/provenance persistence and the already independently tested relay transport
// are replaced. A private fixture contains the browser identity state.
interface RelayStub {
  options: BrowserRelayOptions;
  negotiated: Mock<(capability: string) => boolean>;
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
vi.mock("../../src/main/browser/carrier", async importOriginal => ({ ...await importOriginal<typeof import("../../src/main/browser/carrier")>(),
  createBrowserCarrier: (options: unknown) => mocks.createCarrier(options) }));
// 「后台网页帧率」 in memory: never a file under the fake userData path.
vi.mock("../../src/main/browser/carrierPreferences", async importOriginal => {
  const { BrowserCarrierPreferencesStore } = await importOriginal<typeof import("../../src/main/browser/carrierPreferences")>();
  return { BrowserCarrierPreferencesStore: class extends BrowserCarrierPreferencesStore { constructor() { super(null); } } };
});
vi.mock("../../src/main/browser/egressProxy", () => ({ startBrowserEgressProxy: mocks.startProxy }));
vi.mock("../../src/main/browser/externalPages", async importOriginal => {
  const actual = await importOriginal<typeof import("../../src/main/browser/externalPages")>();
  // In-memory store (default on): tests never write a browser-external.json under the cwd.
  return { ...actual, BrowserExternalPagesStore: class extends actual.BrowserExternalPagesStore { constructor() { super(null); } } };
});
vi.mock("../../src/main/browser/desktopLoopback", async importOriginal => {
  const actual = await importOriginal<typeof import("../../src/main/browser/desktopLoopback")>();
  return { ...actual, BrowserDesktopLoopbackStore: class extends actual.BrowserDesktopLoopbackStore { constructor() { super(null); } } };
});
vi.mock("../../src/main/browser/device", () => ({ loadBrowserDeviceId: mocks.device }));
vi.mock("../../src/main/browser/tabIdentity", async importOriginal => {
  const original = await importOriginal<typeof import("../../src/main/browser/tabIdentity")>();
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
vi.mock("../../src/main/browser/relay", () => ({ BrowserRelay: class {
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
  View: class {
    children: { webContents: ContentsMock; setBounds: Mock; setVisible: Mock }[] = [];
    addChildView(view: (typeof this.children)[number]) { this.children.push(view); }
    get webContents() { return this.children[0]!.webContents; }
    readonly setVisible = vi.fn();
    readonly setBounds = vi.fn();
  },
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
  ipcMain: { handle: (name: string, fn: (...args: any[]) => Promise<any>) => {
    if (mocks.handlers.has(name)) throw Error(`Duplicate handler: ${name}`);
    mocks.handlers.set(name, fn);
  },
    removeHandler: (name: string) => mocks.handlers.delete(name) },
  safeStorage: { isEncryptionAvailable: mocks.encryptionAvailable, encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString() },
  app: { isPackaged: false, getPath: (name: string) => name === "downloads" ? "memory-only-user-data" : mocks.userData,
    on(name: string, fn: (...args: any[]) => void) { let set = mocks.appListeners.get(name); if (!set) mocks.appListeners.set(name, set = new Set()); set.add(fn); },
    removeListener(name: string, fn: (...args: any[]) => void) { mocks.appListeners.get(name)?.delete(fn); } },
  // r308: agents' own and one-time identities get a session on first use, as Electron does.
  session: { fromPartition(name: string) { let session = mocks.sessions.get(name); if (!session && /^(?:persist:browser-ag-[a-f0-9]{32}|browser-once-[a-f0-9]{32}|persist:browser-id-[A-Za-z0-9_-]+)-/.test(name)) mocks.sessions.set(name, session = new SessionMock()); if (!session) throw Error(`Unexpected test partition ${name}`); return session; } },
}));

export class SessionMock extends EventEmitter {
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
let nextContents = 1;
export class ContentsMock extends EventEmitter {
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
export function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
export async function flush() { for (let i = 0; i < 80; i++) await Promise.resolve(); }
export async function until(predicate: () => boolean) {
  for (let i = 0; i < 200 && !predicate(); i++) await Promise.resolve();
  expect(predicate()).toBe(true);
}
export const cleanups: (() => void)[] = [];
export function fixture(hostIds = ["local"], relayCapability = true, kinds: Record<string, "local" | "ssh" | "dev-direct"> = {}, nativeViews = false, seed?: (userData: string) => void) {
  const userData = mkdtempSync(join(tmpdir(), "cutex-browser-relay-install-"));
  mocks.userData = userData;
  cleanups.push(() => rmSync(userData, { recursive: true, force: true }));
  seed?.(userData);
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
  const contentView = { addChildView: vi.fn<(view: { webContents: ContentsMock; setVisible: Mock; setBounds: Mock; children: { setBounds: Mock }[] }) => void>(), removeChildView: vi.fn() };
  const window = Object.assign(new EventEmitter(), { webContents: owner, isDestroyed: () => owner.dead, isVisible: vi.fn(() => true), isFocused: vi.fn(() => false), isMinimized: () => false, getBounds: () => ({ x: 0, y: 0, width: 1500, height: 940 }), getContentSize: () => [1500, 900],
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
  return { hosts, connections, owner, window, events, ipc, nativeIpc, list, attach, mount, enable, peer, native, contentView };
}
export function command(peer: RelayStub, operation: RelayCommand["operation"], overrides: Partial<RelayCommand> = {}): RelayCommand {
  return { version: 1, providerId: "browser", deviceId: peer.options.deviceId, connectionGeneration: peer.binding().connectionGeneration,
    kind: "command", requestId: "request-one", dispatchSeq: 1, remainingMs: 30_000, cutexSessionId: "session-one", turnId: "turn-one",
    target: { hostId: peer.options.hostId, deviceId: peer.options.deviceId, guestId: null }, title: "Fixture action", purpose: "agent", operation, ...overrides };
}
export function context() {
  const controller = new AbortController(), deadline = Date.now() + 30_000;
  const value: RelayExecutionContext = { signal: controller.signal, deadline, remainingMs: () => Math.max(0, deadline - Date.now()), stage: vi.fn() };
  return { controller, value };
}
export async function pendingOwnerGrant(f: ReturnType<typeof fixture>, tabKey = "owner-one", hostId = "local") {
  const target = (await f.list(hostId)).find(item => item.tabKey === tabKey)!;
  const expected = { guestId: target.guestId, pageGeneration: target.pageGeneration };
  const grant = f.ipc({ op: "grantAgent", tabKey, sessionId: "session-one", settings: DEFAULT_BROWSER_CONTROL_SETTINGS, expected }, { hostId });
  // Attach a rejection handler immediately; race tests deliberately revoke before awaiting.
  void grant.catch(() => {});
  await until(() => f.events.some(event => event.tabKey === tabKey && event.hostId === hostId && event.lease?.state === "pending"));
  const row = (await f.list(hostId)).find(item => item.tabKey === tabKey)!;
  return { grant, leaseId: row.lease!.leaseId, row };
}
// Tests that drive the webview receipt by hand request an embedded foreground page.
export async function pendingAgentOpen(f: ReturnType<typeof fixture>, url = "http://localhost:26180/new?token=private&view=one#private", hostId = "local", visible = true) {
  const peer = f.peer(hostId), ctx = context(), request = command(peer, { kind: "tabs.open", url, visible });
  const result = peer.options.execute(request, ctx.value); void result.catch(() => {});
  await until(() => f.events.some(event => event.kind === "agent-open" && event.openIntent?.requestId === request.requestId));
  const event = f.events.findLast(event => event.kind === "agent-open" && event.openIntent?.requestId === request.requestId)!;
  return { peer, ctx, request, result, event, intent: event.openIntent! };
}
export async function mountDesktopLoopback(f: ReturnType<typeof fixture>, remembered: boolean, tabKey = "owner-one", hostId = "ssh-one") {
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

export { mocks };

export function registerRelayHooks(): void {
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
}
