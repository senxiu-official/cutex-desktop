import { DEBUG_CHANNEL } from "../src/shared/debug";
/// <reference path="../src/main/env.d.ts" />
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { INVOKE_CHANNEL, SHELL_CHANNEL, UPDATE_CHANNEL, WINDOW_CHANNEL } from "../src/shared/ipc";
import { FRAMES_CHANNEL } from "../src/shared/frames";
import { MODULE_DATA_CHANNEL } from "../src/shared/moduleData";
import { KNOWN_ISSUES_CHANNEL } from "../src/shared/knownIssues";
import type { DaemonService } from "../src/main/daemon";
import type { PreloadBridge } from "../src/shared/ipc";
import type { HostsState } from "../src/shared/hosts";
type TestContents = { id: number; mainFrame: { url: string } };
/** The one host connection of these tests (multi-host P0: main routes by the binding's host). */
type TestConn = { hostId: string; routingEpoch: string; daemon: DaemonService };
/** One shown, connected host (the transport shape; P0 scope = that host). */
function shownHost(host: string, epoch: string): HostsState {
  return {
    scope: { kind: "host", id: host },
    active: host,
    hosts: [{ id: host, kind: host === "local" ? "local" : "ssh", label: host, target: null, remotePort: null, cutexPath: null, paired: true, lastConnectedAt: null, conn: { epoch, tunnel: null, daemon: { kind: "connecting", baseUrl: "" }, cutexBuild: null } }],
    groups: [],
    startOn: "local",
    tunnel: null,
    weakSecretStorage: false
  };
}
type ResourceRequest = { url: string; webContentsId: number; resourceType: string };
const fake = vi.hoisted(() => ({
  ApiError: class extends Error {},
  recoverLaunch: vi.fn(() => true),
  migrateLoginItem: vi.fn(),
  credentialRequest: null as null | ((method: string, path: string) => unknown),
  logError: vi.fn(),
  clearPickedImageReads: vi.fn(),
  userData: "",
  contents: null as TestContents | null,
  windowActions: [] as string[],
  openExternal: vi.fn(),
  openWindow: null as null | ((details: { url: string; frameName: string }) => { action: string }),
  menuAutoHide: true,
  menuVisible: true,
  windowEvents: new Map<string, (...args: unknown[]) => void>(),
  respond: null as null | ((request: Request) => Response),
  beforeRequest: null as null | ((request: ResourceRequest, callback: (result: { cancel: boolean }) => void) => void),
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  event: null as null | ((event: unknown, name: string, payload: unknown, sentAt?: unknown) => void),
  daemon: null as DaemonService | null,
  create: null as null | ((hostId: string, epoch: string) => DaemonService),
  conn: null as TestConn | null,
  /** Other connected hosts (multi-host P0: outside the scope). */
  extra: [] as TestConn[],
  sent: [] as unknown[][],
  bridge: null as PreloadBridge | null,
  current: null as unknown as HostsState,
  calls: [] as {
    endpoint: string;
    session: string;
    input: unknown;
  }[],
  reply: null as null | Promise<unknown>,
  handshake: null as null | Promise<HostsState>,
  appEvents: new Map<string, ((...args: unknown[]) => void)[]>(),
  proxies: [] as unknown[],
  resolvers: [] as unknown[],
  proxyFailures: 0,
  hostsEmit: null as null | ((event: "hostsState", payload: HostsState) => void),
  browserSyncs: [] as { sent: number; snapshot: HostsState | undefined }[]
}));
vi.mock("../src/main/browser/install", async original => ({
  ...(await original<typeof import("../src/main/browser/install")>()),
  syncBrowserHosts: (snapshot?: HostsState) => void fake.browserSyncs.push({ sent: fake.sent.length, snapshot })
}));
vi.mock("electron", () => ({
  app: {
    requestSingleInstanceLock: () => true,
    commandLine: { appendSwitch() {} },
    on: (name: string, callback: (...args: unknown[]) => void) => {
      const listeners = fake.appEvents.get(name) ?? [];
      listeners.push(callback);
      fake.appEvents.set(name, listeners);
    },
    removeListener: (name: string, callback: (...args: unknown[]) => void) => {
      fake.appEvents.set(name, (fake.appEvents.get(name) ?? []).filter(listener => listener !== callback));
    },
    configureHostResolver: (options: unknown) => fake.resolvers.push(options),
    whenReady: () => Promise.resolve(),
    setPath() {},
    getPath: () => fake.userData,
    getAppPath: () => fake.userData
  },
  ipcMain: {
    on() {},
    handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => fake.handlers.set(channel, fn),
    removeHandler: (channel: string) => void fake.handlers.delete(channel)
  },
  ipcRenderer: {
    sendSync: () => false,
    on: (_channel: string, callback: typeof fake.event) => {
      fake.event = callback;
    },
    invoke: async (channel: string, ...args: unknown[]) => fake.handlers.get(channel)!({
      sender: fake.contents,
      senderFrame: fake.contents!.mainFrame
    }, ...args)
  },
  contextBridge: {
    exposeInMainWorld: (_name: string, bridge: PreloadBridge) => {
      fake.bridge = bridge;
    }
  },
  BrowserWindow: class {
    webContents = {
      id: 42,
      mainFrame: { url: "about:blank" },
      setWindowOpenHandler(handler: typeof fake.openWindow) { fake.openWindow = handler; },
      on: (name: string, callback: (...args: unknown[]) => void) => fake.windowEvents.set(name, callback),
      send: (...args: unknown[]) => void fake.sent.push(args)
    };
    constructor() { fake.contents = this.webContents; }
    setAutoHideMenuBar(on: boolean) { fake.menuAutoHide = on; }
    setMenuBarVisibility(shown: boolean) { fake.menuVisible = shown; }
    static fromWebContents() {
      return { minimize: () => fake.windowActions.push("minimize") };
    }
    once() {}
    on() {}
    loadFile(path: string) { this.webContents.mainFrame.url = pathToFileURL(path).href; }
  },
  nativeTheme: {},
  powerMonitor: { on: () => undefined },
  screen: { on() {} },
  protocol: {
    registerSchemesAsPrivileged() {},
    // Plugin frame documents only; the module-pack scheme has its own tests (modulePacks*.test.ts).
    handle: (scheme: string, respond: (request: Request) => Response) => { if (scheme === "cutex-plugin") fake.respond = respond; }
  },
  session: {
    defaultSession: {
      setPermissionRequestHandler() {},
      setProxy: async (config: unknown) => {
        if (fake.proxyFailures > 0) { fake.proxyFailures--; throw new Error("proxy service unavailable"); }
        fake.proxies.push(config);
      },
      webRequest: {
        onBeforeRequest: (filter: { urls: string[] }, listener: typeof fake.beforeRequest) => { if (filter.urls.some((u) => u.startsWith("cutex-plugin:"))) fake.beforeRequest = listener; }
      }
    }
  },
  Menu: {},
  dialog: {},
  shell: { openExternal: fake.openExternal }
}));
vi.mock("@cutex-desktop/cutex-client", async () => ({
  messageSettlementCloseBody: (await import("../../../packages/cutex-client/src/messageSettlement")).messageSettlementCloseBody,
  messageSettlementEvidenceBody: (await import("../../../packages/cutex-client/src/messageSettlement")).messageSettlementEvidenceBody,
  CutexClient: class {
    constructor(public endpoint: {
      baseUrl: string;
    }) {}
    host() {
      return new Promise(() => {});
    }
    closeBusMessage(input: unknown) {
      fake.calls.push({ endpoint: this.endpoint.baseUrl, session: "settlement", input });
      return fake.reply ?? Promise.resolve({ messageId: "m1", changed: true, settlement: { state: "closed" } });
    }
    busMessageEvidence(input: unknown) {
      fake.calls.push({ endpoint: this.endpoint.baseUrl, session: "evidence", input });
      return Promise.resolve({ messageId: "m1", settlement: null });
    }
    updateClaudeAccount(id: string, body: unknown) {
      return this.request("PATCH", `/v2/claude/accounts/${id}`, { body });
    }
    request(method: string, path: string, options?: {body: unknown}) {
      if (fake.credentialRequest) return Promise.resolve(fake.credentialRequest(method, path));
      if (path === "/v2/profile-login-hints") return Promise.resolve({codexAuthPresent:true, extra:"private"});
      if (path === "/v2/profile-presets/check-key") {
        fake.calls.push({endpoint:this.endpoint.baseUrl, session:method + " " + path, input:options?.body});
        const body = options?.body as {preset?: string; baseUrl?: string};
        if (body?.preset === "custom") {
          const legacy = body.baseUrl === "https://old.example/v1";
          const code = legacy || body.baseUrl === "https://invalid-gateway.example/v1" ? "invalid_request" : "gateway_destination_restricted";
          const message = legacy ? "invalid_request: invalid key check request or missing confirmation" : "private";
          throw Object.assign(new fake.ApiError(message), {status:400, code});
        }
        return Promise.resolve({status:"failed",failureKind:"key_invalid", extra:"private"});
      }
      if (path === "/v2/profiles") throw new Error("echoed private credential");
      throw new Error("network prohibited");
    }
    submitInput(session: string, input: unknown) {
      fake.calls.push({
        endpoint: this.endpoint.baseUrl,
        session,
        input
      });
      return fake.reply ?? Promise.resolve({
        disposition: "started",
        turnId: "fake-turn"
      });
    }
  },
  CutexApiError: fake.ApiError,
  CutexUnreachableError: class extends Error {},
  EventFeed: class {},
  openStream() {
    throw Error("network prohibited");
  }
}));
vi.mock("../src/main/daemon", async original => {
  const actual = await original<typeof import("../src/main/daemon")>();
  return {
    ...actual,
    DaemonService: class extends actual.DaemonService {
      constructor(...args: ConstructorParameters<typeof actual.DaemonService>) {
        super(...args);
        fake.daemon = this;
      }
    }
  };
});
vi.mock("../src/main/hosts", () => ({
  HostManager: class {
    clearPickedImageReads = fake.clearPickedImageReads;
    constructor(emit: (event: "hostsState", payload: HostsState) => void, create: (hostId: string, epoch: string) => DaemonService) {
      fake.hostsEmit = emit;
      fake.create = create;
    }
    start() {}
    onDaemonState() {}
    connection(hostId: string | null | undefined) {
      return fake.conn && fake.conn.hostId === hostId ? fake.conn : fake.extra.find(conn => conn.hostId === hostId);
    }
    focus() {
      return fake.current.active;
    }
    state() {
      return fake.current;
    }
    hosts() {
      return fake.handshake ?? Promise.resolve(fake.current);
    }
  }
}));
vi.mock("../src/main/shell", () => ({
  DesktopShell: class {
    start() {}
    attach() {}
    appIcon() {}
    state() {
      return {
        prefs: {
          updateCheckMinutes: 0
        }
      };
    }
  }
}));
// Each test boots a new main. Avoid process-wide listeners and background writes after teardown.
vi.mock("../src/main/mainExitDiagnostics", () => ({ installMainExitDiagnostics() {} }));
vi.mock("../src/main/portraitCollections", async original => {
  const mod = await original<typeof import("../src/main/portraitCollections")>();
  return { ...mod, PortraitCollectionStore: class extends mod.PortraitCollectionStore {
    override async ready() {}
  } };
});
vi.mock("../src/main/loginItem", async original => ({
  ...await original<object>(),
  migrateLoginItem: fake.migrateLoginItem,
}));
vi.mock("../src/main/updater", () => ({
  realExecPath: () => process.execPath,
  Updater: class {
    recoverLaunch() { return fake.recoverLaunch(); }
    schedule() {}
    watchLaunch() {}
    sourceDir() { return null; }
    releaseDir() { return null; }
    state() { return { status: "idle" }; }
    // The known-issues fetch rides on the updater's transport: here an offline one.
    transport() { return () => Promise.reject(new Error("offline")); }
  }
}));
vi.mock("../src/main/errorLog", () => ({
  // appendErrorSync: main/mainExitDiagnostics (quit phases), installed by main/index.
  appendErrorSync() {},
  errorFields: () => ({}),
  logDir: () => "",
  logError: fake.logError
}));
vi.mock("../src/main/winShortcuts", () => ({
  setWindowsAppId() {},
  setWindowAppDetails() {},
  syncWindowsShortcuts: () => null,
  styleIcoPath: () => null
}));
vi.mock("../src/main/ownerAlert", () => ({
  demoOwnerAlertRequested: () => false,
  OwnerAlerts: class {
    start() {}
    isAlertSender() {
      return false;
    }
    onDaemonState() {}
    onHostEvent() {}
    forgetHost() {}
  }
}));
/** A new connection to `host` replaces the current one (main HostManager: a fresh daemon per connection). */
function endpoint(host: string, epoch: string) {
  fake.conn?.daemon.stop();
  fake.conn = { hostId: host, routingEpoch: epoch, daemon: fake.create!(host, epoch) };
  fake.current = shownHost(host, epoch);
  fake.daemon!.suspend({
    kind: "connecting",
    baseUrl: `fake://${host}`
  }, {
    remote: host !== "local"
  });
  fake.daemon!.useEndpoint({
    baseUrl: `fake://${host}`,
    token: "mock-only",
    configPath: "fake"
  }, {
    remote: host !== "local"
  });
}
function deliver() {
  fake.event!({}, "hostsState", fake.current);
}
const submit = () => fake.bridge!.api.submit("same-session", "old intent", "auto");
/** Boots a fresh main + preload (vi.resetModules()) against the fakes; each test needs its own. */
async function boot() {
  fake.daemon?.stop();
  vi.resetModules();
  fake.handlers.clear();
  fake.recoverLaunch.mockClear();
  fake.migrateLoginItem.mockClear();
  fake.userData = mkdtempSync(join(tmpdir(), "cutex-ipc-boundary-"));
  fake.contents = null;
  fake.windowEvents.clear();
  fake.clearPickedImageReads.mockClear();
  fake.windowActions.length = 0;
  fake.respond = null;
  fake.beforeRequest = null;
  fake.calls.length = 0;
  fake.reply = null;
  fake.handshake = null;
  fake.appEvents.clear();
  fake.proxies.length = 0;
  fake.resolvers.length = 0;
  fake.proxyFailures = 0;
  fake.create = null;
  fake.conn = null;
  fake.extra.length = 0;
  fake.sent.length = 0;
  fake.current = shownHost("local", "epoch-a");
  await import("../src/main/index");
  await import("../src/preload/index");
  // HostManager is created once the app is ready (main/index.ts whenReady).
  for (let i = 0; i < 20 && !fake.create; i++) await Promise.resolve();
  endpoint("local", "epoch-a");
}
function teardown() {
  fake.daemon?.stop();
  for (const conn of fake.extra) conn.daemon.stop();
  fake.conn?.daemon.stop();
  // Windows: main's files in userData can still be open a moment after the stop; rm retries EBUSY / EPERM / ENOTEMPTY.
  rmSync(fake.userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
// Warm-up: one boot before all tests, so the first load of the main + preload graph is not billed to the first test's
// hook (it neared the limits under the full suite's load); each test still boots fresh modules from the cache.
beforeAll(async () => {
  await boot();
  teardown();
}, 60_000);
beforeEach(boot);
afterEach(teardown);
it("recovers the launcher before migrating the login item once", () => {
  expect(fake.recoverLaunch).toHaveBeenCalledOnce();
  expect(fake.migrateLoginItem).toHaveBeenCalledOnce();
  expect(fake.recoverLaunch).toHaveBeenCalledBefore(fake.migrateLoginItem);
});

describe("main admission checks renderer-observed host binding", () => {
  it("rejects a batch over the drop limit without misclassifying the overflow as pathless", async () => {
    await expect(fake.bridge!.shell!.addFiles!("local", "s1", Array(65).fill({}))).rejects.toThrow("file_selection_too_many");
  });

  it.skipIf(process.platform === "darwin")("keeps the native menu hidden on bare Alt", () => {
    expect(fake.menuAutoHide).toBe(false);
    expect(fake.menuVisible).toBe(false);
  });
  it("rejects daemon requests before explicit startup handshake", async () => {
    await expect(submit()).rejects.toThrow("host binding");
    expect(fake.calls).toEqual([]);
  });
  it("delivers tagged events past throwing listeners and still ignores stale epochs", () => {
    fake.bridge!.on("hostsState", () => {});
    deliver();
    const seen = vi.fn();
    const failure = Error("listener error");
    fake.bridge!.on("hostEvent", () => { throw failure; });
    fake.bridge!.on("hostEvent", seen);
    const emit = (epoch: string) => fake.event!({}, "hostEvent", { hostId: "local", epoch, envelope: {} });
    emit("old");
    expect(seen).not.toHaveBeenCalled();
    expect(() => emit("epoch-a")).toThrow(failure);
    expect(seen).toHaveBeenCalledOnce();
    fake.bridge!.on("hostEvent", () => { throw Error("second"); });
    expect(() => emit("epoch-a")).toThrow("hostEvent listeners failed");
    expect(seen).toHaveBeenCalledTimes(2);
  });

  it("startup handshake first delivers host state to renderer, then authorizes current binding", async () => {
    let observed = "";
    fake.bridge!.on("hostsState", state => {
      observed = state.active;
    });
    await fake.bridge!.api.hosts();
    expect(observed).toBe("local");
    await submit();
    expect(fake.calls[0]?.endpoint).toBe("fake://local");
  });
  it.each([false, true])("rejects old renderer requests before host notification (ABA=%s)", async aba => {
    fake.bridge!.on("hostsState", () => {});
    await fake.bridge!.api.hosts();
    endpoint("remote", "epoch-b");
    if (aba) endpoint("local", "epoch-c");
    await expect(submit()).rejects.toThrow("host binding");
    expect(fake.calls).toEqual([]);
    deliver();
    await submit();
    expect(fake.calls[0]?.endpoint).toBe(aba ? "fake://local" : "fake://remote");
  });
  it("blocks reentrant requests during host callbacks; a throwing listener neither starves others nor leaves the binding closed", async () => {
    let reentrant: Promise<unknown> | undefined;
    const seen: string[] = [];
    const unsubscribe = fake.bridge!.on("hostsState", () => {
      reentrant = submit().catch(error => error);
      throw Error("UI reset failed");
    });
    fake.bridge!.on("hostsState", state => { seen.push(state.active); });
    expect(deliver).toThrow("UI reset failed");
    expect(await reentrant).toBeInstanceOf(Error);
    expect(seen).toEqual(["local"]);
    await submit();
    expect(fake.calls).toHaveLength(1);
    unsubscribe();
  });
  it("reports several failing listeners together, still authorizing the binding", async () => {
    fake.bridge!.on("hostsState", () => { throw Error("first"); });
    fake.bridge!.on("hostsState", () => { throw Error("second"); });
    expect(deliver).toThrow("hostsState listeners failed");
    await submit();
    expect(fake.calls).toHaveLength(1);
  });
  it("does not authorize a notification with no renderer listener", async () => {
    deliver();
    await expect(submit()).rejects.toThrow("host binding");
    await fake.bridge!.api.hosts();
    await expect(submit()).rejects.toThrow("host binding");
  });
  it("late handshake cannot roll back a newer host event binding", async () => {
    fake.bridge!.on("hostsState", () => {});
    const old = fake.current;
    let release!: (value: HostsState) => void;
    fake.handshake = new Promise(resolve => {
      release = resolve;
    });
    const pending = fake.bridge!.api.hosts();
    endpoint("remote", "epoch-b");
    deliver();
    release(old);
    expect((await pending).active).toBe("remote");
    await submit();
    expect(fake.calls[0]?.endpoint).toBe("fake://remote");
  });
  it("preserves late-response generation rejection after the original-host request was dispatched", async () => {
    fake.bridge!.on("hostsState", () => {});
    await fake.bridge!.api.hosts();
    let release!: (value: unknown) => void;
    fake.reply = new Promise(resolve => {
      release = resolve;
    });
    const pending = submit();
    await Promise.resolve();
    expect(fake.calls[0]?.endpoint).toBe("fake://local");
    endpoint("remote", "epoch-b");
    release({
      disposition: "started"
    });
    await expect(pending).rejects.toThrow("host switched");
  });
  it("nested newer host event cannot authorize requests while an outer old-host callback is running", async () => {
    let reentrant: Promise<unknown> | undefined;
    const unsubscribe = fake.bridge!.on("hostsState", () => {
      endpoint("remote", "epoch-b");
      deliver();
      reentrant = submit().catch(error => error);
    });
    deliver();
    expect(await reentrant).toBeInstanceOf(Error);
    await expect(submit()).rejects.toThrow("host binding");
    expect(fake.calls).toEqual([]);
    unsubscribe();
    fake.bridge!.on("hostsState", () => {});
    await fake.bridge!.api.hosts();
    await submit();
    expect(fake.calls[0]?.endpoint).toBe("fake://remote");
  });
});

describe("multi-host P0: every connected host has its own binding", () => {
  /** A second host connected outside the scope (its own daemon service and routing epoch). */
  function connectBackground(host: string, epoch: string): DaemonService {
    const daemon = fake.create!(host, epoch);
    fake.extra.push({ hostId: host, routingEpoch: epoch, daemon });
    daemon.suspend({ kind: "connecting", baseUrl: `fake://${host}` }, { remote: true });
    daemon.useEndpoint({ baseUrl: `fake://${host}`, token: "mock-only", configPath: "fake" }, { remote: true });
    fake.current = { ...fake.current, hosts: [...fake.current.hosts, ...shownHost(host, epoch).hosts] };
    return daemon;
  }
  const focusOn = (host: string) => {
    fake.current = { ...fake.current, scope: { kind: "host", id: host }, active: host };
  };

  it("apiFor(host) calls go to that host's connection, bridge.api calls to the focus host", async () => {
    fake.bridge!.on("hostsState", () => {});
    connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    await fake.bridge!.apiFor!("ssh-t").submit("same-session", "background intent", "auto");
    await submit();
    expect(fake.calls.map(call => call.endpoint)).toEqual(["fake://ssh-t", "fake://local"]);
    await expect(fake.bridge!.apiFor!("ssh-unknown").submit("same-session", "x", "auto")).rejects.toThrow("host binding");
  });

  it("routes first-chat checks to the bound host with a closed request and result shape", async () => {
    fake.bridge!.on("hostsState", () => {});
    connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    const host = fake.bridge!.apiFor!("ssh-t");
    const input = {preset:"deepseek", apiKey:"dummy", confirmSend:true} as const;
    expect(await host.profileLoginHints()).toEqual({codexAuthPresent:true, claudeCredentialsPresent:false,
      openaiApiKeyPresent:false, anthropicApiKeyPresent:false});
    const result = await host.checkProfileKey({...input, extra:"unsafe"} as typeof input);
    expect(result).toMatchObject({status:"failed",failureKind:"key_invalid"});
    expect(result).not.toHaveProperty("extra");
    expect(fake.calls).toEqual([{endpoint:"fake://ssh-t", session:"POST /v2/profile-presets/check-key",input}]);
    await expect(host.checkProfileKey({...input, baseUrl:"https://invalid.example"})).rejects.toThrow("credential request failed");
    expect(fake.calls).toHaveLength(1);
    await expect(host.createProfile({kind:"apiKey",name:"trial",apiKey:"dummy"})).rejects.toThrow("credential request failed");
    await expect(fake.bridge!.apiFor!("unknown").profileLoginHints()).rejects.toThrow("host binding");
  });

  it("keeps reflected credential write failures out of IPC and both diagnostic paths", async () => {
    fake.bridge!.on("hostsState", () => {});
    connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    const api = fake.bridge!.apiFor!("ssh-t");
    const { DebugMode } = await import("../src/main/debugMode");
    const debugError = vi.spyOn(DebugMode.prototype, "recordError");
    fake.logError.mockClear();
    const key = "fixture-credential-marker";
    const gateway = { protocol: "openaiResponses", baseUrl: "https://relay.invalid/v1", model: "fixture", apiKey: key } as const;
    const feature = { ...gateway, name: "fixture", quotaType: "balance" } as const;
    fake.credentialRequest = (_method, path) => {
      const code = path.endsWith("/test") ? "feature_profile_control_port" : key;
      throw Object.assign(new fake.ApiError(`reflected ${key}`), { code, status: 502, details: { apiKey: key } });
    };
    try {
      for (const call of [
        () => api.patchProfile("fixture", { apiKey: key }),
        () => api.profileLogin("fixture", { type: "apiKey", apiKey: key }),
        () => api.setClaudeAccountKey("default", key),
        () => api.createFeatureProfile(feature),
        () => api.patchFeatureProfile("fp-fixture", { apiKey: key }),
      ]) {
        await expect(call()).rejects.toThrow(/^credential request failed$/);
      }
      await expect(api.testFeatureProfile({ draft: gateway }))
        .rejects.toThrow(/^feature_profile_control_port: credential request failed$/);
      expect(fake.logError).not.toHaveBeenCalled();
      expect(debugError).not.toHaveBeenCalled();

      await expect(api.patchProfile("fixture", { model: "other" })).rejects.toThrow(key);
      expect(fake.logError).toHaveBeenCalledWith(expect.objectContaining({ method: "patchProfile" }));
      expect(debugError).toHaveBeenCalledWith(expect.any(Error), "invoke.patchProfile");
    } finally {
      fake.credentialRequest = null;
      debugError.mockRestore();
    }
  });

  it("projects structured credential failures including API-key login reads", async () => {
    fake.bridge!.on("hostsState", () => {});
    connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    const api = fake.bridge!.apiFor!("ssh-t");
    const key = "fixture-credential-marker";
    const login = {
      loginId: "login-fixture", profileId: "fixture", type: "apiKey", status: "failed", startedAt: "2026-12-30",
      error: key, warning: key, authUrl: key, apiKey: key,
    };
    fake.credentialRequest = (_method, path) => {
      if (path.includes("/claude/accounts/")) {
        throw Object.assign(new fake.ApiError(key), { code: "claude_account_is_default", status: 409, details: { apiKey: key } });
      }
      if (path.endsWith("/account")) return { activeLogin: login };
      if (path.endsWith("/test")) return { ok: false, error: { class: "auth", message: key } };
      return { login };
    };
    try {
      const refusal = await api.setClaudeAccountKey("default", key);
      expect(refusal).toEqual({ ok: false, error: { code: "claude_account_is_default", message: "credential request failed" } });
      const views = [
        await api.profileLogin("fixture", { type: "apiKey", apiKey: key }),
        await api.profileLoginStatus("fixture", login.loginId),
        await api.profileLoginCancel("fixture", login.loginId),
        (await api.profileAccount("fixture"))?.activeLogin,
      ];
      for (const view of views) {
        expect(view).toMatchObject({ status: "failed", error: null, warning: null, authUrl: null });
        expect(JSON.stringify(view)).not.toContain(key);
      }
      const test = await api.testFeatureProfile({ profileId: "fp-fixture" });
      expect(test).toMatchObject({ ok: false, error: { class: "auth", message: "" } });
      const chatgpt = { ...login, type: "chatgpt", status: "pending", authUrl: "https://login.invalid/authorize", error: null, warning: null, apiKey: undefined };
      fake.credentialRequest = () => ({ login: chatgpt });
      expect(await api.profileLogin("fixture", { type: "chatgpt" })).toEqual(chatgpt);
    } finally {
      fake.credentialRequest = null;
    }
  });

  it("keeps the public gateway guard on the wire and never retries old or restricted hosts", async () => {
    fake.bridge!.on("hostsState", () => {});
    connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    const host = fake.bridge!.apiFor!("ssh-t");
    for (const baseUrl of ["https://old.example/v1", "https://restricted.example/v1", "https://invalid-gateway.example/v1"]) {
      const input = {preset:"custom", apiKey:"dummy", confirmSend:true, baseUrl} as const;
      const result = await host.checkProfileKey(input);
      expect(result).toMatchObject({[baseUrl.includes("old.example") ? "gatewayUpgradeRequired" : "gatewayRestricted"]:true, status:"unknown"});
      expect(JSON.stringify(result)).not.toContain("private");
      expect(fake.calls.splice(0)).toEqual([{endpoint:"fake://ssh-t", session:"POST /v2/profile-presets/check-key",
        input:{...input, publicGatewayOnly:true}}]);
    }
  });

  it("routes settlement through narrow preload/main IPC to the bound host and rebuilds its strict body", async () => {
    fake.bridge!.on("hostsState", () => {});
    connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    const request = { messageId: "m1", expectedEvidenceToken: "proof", requestId: "owner-close-key", reason: "Owner has finished following up" };
    const close = fake.bridge!.apiFor!("ssh-t").closeBusMessage;
    expect(await close({ ...request, allowProtected: true } as typeof request)).toMatchObject({ ok: true, result: { changed: true } });
    expect(fake.calls).toEqual([{ endpoint: "fake://ssh-t", session: "settlement", input: request }]);
    await expect(close({ ...request, reason: " " })).rejects.toThrow("bad settlement reason");
    expect(fake.calls).toHaveLength(1);
  });

  it("routes on-demand evidence to its bound host and sends only the exact message ID", async () => {
    fake.bridge!.on("hostsState", () => {});
    connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    const read = fake.bridge!.apiFor!("ssh-t").busMessageEvidence;
    expect(await read({ messageId: "m1", extra: "ignored" } as { messageId: string })).toEqual({ ok: true, result: { messageId: "m1", settlement: null } });
    expect(fake.calls).toEqual([{ endpoint: "fake://ssh-t", session: "evidence", input: { messageId: "m1" } }]);
    await expect(read({ messageId: " " })).rejects.toThrow("bad settlement messageId");
    expect(fake.calls).toHaveLength(1);
  });

  it("a focus call is refused once the focus moved, even though the old focus host stays connected", async () => {
    fake.bridge!.on("hostsState", () => {});
    connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    let release!: (value: unknown) => void;
    fake.reply = new Promise(resolve => {
      release = resolve;
    });
    const pending = submit();
    await Promise.resolve();
    expect(fake.calls[0]?.endpoint).toBe("fake://local");
    focusOn("ssh-t");
    release({ disposition: "started" });
    await expect(pending).rejects.toThrow("host switched");
    fake.reply = null;
    // Not yet observed by the renderer: its focus binding still names local.
    await expect(submit()).rejects.toThrow("host binding");
    // Background work of the old focus host keeps its binding.
    await fake.bridge!.apiFor!("local").submit("same-session", "background", "auto");
    expect(fake.calls.at(-1)?.endpoint).toBe("fake://local");
    deliver();
    await submit();
    expect(fake.calls.at(-1)?.endpoint).toBe("fake://ssh-t");
  });

  it("main tags each connection's events; preload drops those of a replaced connection", async () => {
    const seen: unknown[] = [];
    fake.bridge!.on("hostsState", () => {});
    fake.bridge!.on("hostEvent", payload => void seen.push(payload));
    const background = connectBackground("ssh-t", "epoch-t");
    await fake.bridge!.api.hosts();
    const envelope = { cutexSessionId: "w1", source: "cutex", correlation: {} };
    (background as unknown as { emit: (event: string, payload: unknown) => void }).emit("hostEvent", envelope);
    const tagged = fake.sent.filter(args => args[1] === "hostEvent");
    // Stamped with main's send time (shared/eventTiming: the preload measures each event's wait for freeze records).
    expect(tagged).toEqual([["cutex-desktop:event", "hostEvent", { hostId: "ssh-t", epoch: "epoch-t", envelope }, expect.any(Number)]]);
    fake.event!({}, "hostEvent", tagged[0]![2], tagged[0]![3]);
    expect(seen).toEqual([{ hostId: "ssh-t", epoch: "epoch-t", envelope }]);
    // An event of an older connection of that host, or of a host the renderer has not seen: dropped.
    fake.event!({}, "hostEvent", { hostId: "ssh-t", epoch: "epoch-old", envelope });
    fake.event!({}, "hostEvent", { hostId: "ssh-x", epoch: "epoch-t", envelope });
    expect(seen).toHaveLength(1);
    // Once main replaced the connection, the old daemon service says nothing more.
    fake.extra.length = 0;
    fake.sent.length = 0;
    (background as unknown as { emit: (event: string, payload: unknown) => void }).emit("hostEvent", envelope);
    expect(fake.sent).toEqual([]);
    background.stop();
  });
});

function appEvent() {
  return { sender: fake.contents, senderFrame: fake.contents!.mainFrame };
}
function invokeAs(event: unknown, channel: string, ...args: unknown[]) {
  return Promise.resolve().then(() => fake.handlers.get(channel)!(event, ...args));
}
const senderCases = [
  {
    name: "opaque frame subframe",
    event: () => ({ sender: fake.contents, senderFrame: { url: "cutex-plugin://frame/untrusted/index.html" } })
  },
  {
    name: "subframe with the app URL",
    event: () => ({ sender: fake.contents, senderFrame: { url: fake.contents!.mainFrame.url } })
  },
  { name: "missing sender frame", event: () => ({ sender: fake.contents }) },
  { name: "null sender frame", event: () => ({ sender: fake.contents, senderFrame: null }) },
  { name: "blank subframe URL", event: () => ({ sender: fake.contents, senderFrame: { url: "" } }) },
  {
    name: "different window with the app URL",
    event: () => {
      const sender = { id: 43, mainFrame: { url: fake.contents!.mainFrame.url } };
      return { sender, senderFrame: sender.mainFrame };
    }
  },
  {
    name: "different window borrowing the main frame object",
    event: () => ({ sender: { ...fake.contents }, senderFrame: fake.contents!.mainFrame })
  },
  {
    name: "app top frame after an untrusted navigation",
    event: () => {
      fake.contents!.mainFrame.url = "https://untrusted.invalid/";
      return appEvent();
    }
  }
];
const channelCases = [
  ...["state", "enable", "save", "reveal", "devtools", "report"].map(op => ({ name: `debug ${op}`, channel: DEBUG_CHANNEL, args: [{ op, ...(op === "enable" ? { value: true } : op === "report" ? { entries: [] } : {}) }] })),
  { name: "host API", channel: INVOKE_CHANNEL, args: ["hosts", [], null] },
  {
    name: "daemon API with a valid host binding",
    channel: INVOKE_CHANNEL,
    args: ["submit", ["same-session", "untrusted intent", "auto"], { hostId: "local", epoch: "epoch-a" }]
  },
  { name: "desktop shell", channel: SHELL_CHANNEL, args: [{ op: "state" }] },
  { name: "updater", channel: UPDATE_CHANNEL, args: [{ op: "state" }] },
  { name: "known issues", channel: KNOWN_ISSUES_CHANNEL, args: [{ op: "get" }] },
  { name: "window controls", channel: WINDOW_CHANNEL, args: ["control", "minimize"] },
  { name: "frame page preparation", channel: FRAMES_CHANNEL, args: [{ op: "filePage", hostId: "page-host", path: "/p/index.html" }] },
  { name: "frame release", channel: FRAMES_CHANNEL, args: [{ op: "release", id: "foreign-lease" }] },
  { name: "module data read", channel: MODULE_DATA_CHANNEL, args: [{ op: "read", id: "notes", path: "a.txt" }] },
  { name: "module file pick", channel: MODULE_DATA_CHANNEL, args: [{ op: "pick", id: "notes", filters: [] }] }
];

describe("main IPC authority belongs to the app's exact top frame", () => {
  describe.each(senderCases)("$name", ({ event }) => {
    it.each(channelCases)("cannot invoke $name", async ({ channel, args }) => {
      await expect(invokeAs(event(), channel, ...args)).rejects.toThrow("untrusted sender");
      expect(fake.calls).toEqual([]);
      expect(fake.windowActions).toEqual([]);
    });
  });

  it("debug mode refuses a caller-selected output/reveal path and remains off by default", async () => {
    await expect(invokeAs(appEvent(), DEBUG_CHANNEL, { op: "state" })).resolves.toMatchObject({ enabled: false, frames: 0 });
    await expect(invokeAs(appEvent(), DEBUG_CHANNEL, { op: "save", path: "/private" })).rejects.toThrow("unknown debug field");
    await expect(invokeAs(appEvent(), DEBUG_CHANNEL, { op: "reveal", path: "/private" })).rejects.toThrow("unknown debug field");
    await expect(invokeAs(appEvent(), DEBUG_CHANNEL, { op: "enable", value: "true" })).rejects.toThrow("invalid debug switch");
  });
  it("keeps non-daemon interfaces available to the legitimate app frame", async () => {
    await expect(invokeAs(appEvent(), SHELL_CHANNEL, { op: "state" })).resolves.toMatchObject({ prefs: {} });
    await expect(invokeAs(appEvent(), UPDATE_CHANNEL, { op: "state" })).resolves.toEqual({ status: "idle" });
    await expect(fake.bridge!.knownIssues!.get()).resolves.toEqual({ source: "none", error: "offline" });
    await expect(invokeAs(appEvent(), KNOWN_ISSUES_CHANNEL, { op: "drop" })).rejects.toThrow("unknown known-issues op");
    // 桌面立绘 is gone (owner 2026-12-04): no launch-art channel, no bridge.
    expect(fake.handlers.has("cutex-desktop:launch-art")).toBe(false);
    expect("launchArt" in fake.bridge!).toBe(false);
    await expect(invokeAs(appEvent(), WINDOW_CHANNEL, "control", "minimize")).resolves.toBeUndefined();
    expect(fake.windowActions).toEqual(["minimize"]);
    await expect(fake.bridge!.moduleData!.folders()).resolves.toEqual([]);
    // The frame plugin catalog is retired: no channel, no bridge.
    expect(fake.handlers.has("cutex-desktop:plugins")).toBe(false);
    expect("plugins" in fake.bridge!).toBe(false);
  });
});

/** An HTML file page (file view): the same one-use frame store, leases and network containment as agent pages. */
async function preparePage(): Promise<{ id: string; url: string }> {
  if (!fake.extra.some((conn) => conn.hostId === "page-host")) {
    const daemon = {
      currentState: { kind: "connected" },
      fileWindow: async (_scope: unknown, path: string, offset: number) => ({ path, size: 29, modifiedAt: "2026-11-08T00:00:00Z", encoding: "utf8", content: "<p>isolated local fixture</p>", truncated: false, mime: "text/html", offset }),
      stop() {}
    };
    fake.extra.push({ hostId: "page-host", routingEpoch: "epoch-p", daemon: daemon as unknown as DaemonService });
  }
  const result = await fake.bridge!.frames!.prepareFilePage({ hostId: "page-host", path: "/p/index.html" });
  if (!result.ok) throw new Error(`file page refused: ${result.reason}`);
  return result.frame;
}
function requestAllowed(url: string, resourceType = "subFrame", webContentsId = fake.contents!.id): boolean {
  let result: { cancel: boolean } | undefined;
  fake.beforeRequest!({ url, resourceType, webContentsId }, response => { result = response; });
  expect(result).toBeDefined();
  return !result!.cancel;
}
function navigationAllowed(url: string, isMainFrame = false): boolean {
  const preventDefault = vi.fn();
  fake.windowEvents.get("will-frame-navigate")!({ url, isMainFrame, preventDefault });
  return preventDefault.mock.calls.length === 0;
}

describe("frame documents use the owning window and a restricted navigation lifetime", () => {
  it("never forwards a service proxy address to the external browser", () => {
    fake.openExternal.mockClear();
    for (const url of ["http://docs.svc.localhost:26001/page", "https://docs.svc.localhost./", "https://public.example/"])
      expect(fake.openWindow!({ url, frameName: "" })).toEqual({ action: "deny" });
    expect(fake.openExternal).toHaveBeenCalledExactlyOnceWith("https://public.example/");
  });
  it("keeps arbitrary files and local sockets outside the app renderer", () => {
    const index = fake.contents!.mainFrame.url;
    expect(navigationAllowed(index, true)).toBe(true);
    expect(navigationAllowed("file:///isolated/index.html", true)).toBe(false);
    expect(requestAllowed(index, "mainFrame")).toBe(true);
    expect(requestAllowed("file:///isolated/index.html", "xhr")).toBe(false);
    expect(requestAllowed("ws://localhost:26199/", "webSocket")).toBe(false);
  });
  it("serves the owned document once, only as a subframe, and releases its navigation lease", async () => {
    const prepared = await preparePage();
    expect(requestAllowed(prepared.url)).toBe(true);
    expect(navigationAllowed(prepared.url)).toBe(true);
    for (const kind of ["mainFrame", "xhr", "script", "other"]) {
      expect(requestAllowed(prepared.url, kind)).toBe(false);
    }
    expect(requestAllowed(prepared.url, "subFrame", 43)).toBe(false);
    expect(requestAllowed(prepared.url + "?forged")).toBe(false);
    expect(navigationAllowed(prepared.url, true)).toBe(false);
    const response = fake.respond!(new Request(prepared.url));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
    expect(await response.text()).toContain("isolated local fixture");
    expect(fake.respond!(new Request(prepared.url)).status).toBe(404);
    await fake.bridge!.frames!.release(prepared.id);
    expect(requestAllowed(prepared.url)).toBe(false);
    expect(navigationAllowed(prepared.url)).toBe(false);
  });

  it.each([
    "https://untrusted.invalid/?leak=private",
    "file:///private/secret.html",
    "data:text/html,<script>untrusted</script>",
    "about:blank",
    "cutex-plugin://frame/00000000-0000-0000-0000-000000000000/index.html"
  ])("blocks unowned subframe navigation before dispatch: %s", url => {
    expect(navigationAllowed(url)).toBe(false);
  });

  it.each(["render-process-gone", "destroyed"])("revokes prepared documents on %s", async event => {
    const prepared = await preparePage();
    // A clean exit: the crash reload (main/crashResilience.ts) has its own tests; the documents go either way.
    fake.windowEvents.get(event)!({}, { reason: "clean-exit", exitCode: 0 });
    expect(fake.clearPickedImageReads).toHaveBeenCalledOnce();
    expect(requestAllowed(prepared.url)).toBe(false);
    expect(fake.respond!(new Request(prepared.url)).status).toBe(404);
  });

  it("revokes on main reload while preserving leases during child loads and in-place navigation", async () => {
    const prepared = await preparePage();
    const navigation = fake.windowEvents.get("did-start-navigation")!;
    navigation({}, prepared.url, false, false);
    expect(fake.clearPickedImageReads).not.toHaveBeenCalled();
    expect(requestAllowed(prepared.url)).toBe(true);
    navigation({}, `${fake.contents!.mainFrame.url}#section`, true, true);
    expect(fake.clearPickedImageReads).not.toHaveBeenCalled();
    expect(requestAllowed(prepared.url)).toBe(true);
    navigation({}, fake.contents!.mainFrame.url, false, true);
    expect(fake.clearPickedImageReads).toHaveBeenCalledOnce();
    expect(requestAllowed(prepared.url)).toBe(false);
    expect(fake.respond!(new Request(prepared.url)).status).toBe(404);
  });
});

describe("opaque frames cannot reach the network outside CSP (WebRTC, DNS prefetch)", () => {
  it("disables non-proxied UDP WebRTC on every webContents", () => {
    const policies: string[] = [];
    const popupGuard = vi.fn();
    const listeners = fake.appEvents.get("web-contents-created")!;
    for (const listener of listeners) listener({}, {
      getType: () => "webview",
      on: () => undefined,
      setWindowOpenHandler: popupGuard,
      setWebRTCIPHandlingPolicy: (policy: string) => policies.push(policy)
    });
    expect(policies).toEqual(["disable_non_proxied_udp"]);
    expect({ listeners: listeners.length, popupGuards: popupGuard.mock.calls.length }).toEqual({ listeners: 3, popupGuards: 1 }); // + the crash log's hang listener (main/crashResilience.ts)
  });

  it("leaves Chromium networking alone until the first frame document, then contains it before serving one", async () => {
    await fake.bridge!.frames!.pageDataUsage();
    expect(fake.proxies).toEqual([]);
    expect(fake.resolvers).toEqual([]);
    await preparePage();
    expect(fake.proxies).toEqual([{ mode: "fixed_servers", proxyRules: "socks5://127.0.0.1:9", proxyBypassRules: "<-loopback>" }]);
    expect(fake.resolvers).toEqual([{ enableBuiltInResolver: true, secureDnsMode: "secure", secureDnsServers: ["https://127.0.0.1:9/dns-query{?dns}"] }]);
    await preparePage();
    expect(fake.proxies).toHaveLength(1);
  });

  it("does not hand out a frame document when containment fails, and retries next time", async () => {
    fake.proxyFailures = 1;
    await expect(preparePage()).rejects.toThrow("proxy service unavailable");
    expect(fake.proxies).toEqual([]);
    const prepared = await preparePage();
    expect(fake.proxies).toHaveLength(1);
    expect(requestAllowed(prepared.url)).toBe(true);
  });
});

describe("browser host revocation is wired into host-state publication (I2a B)", () => {
  it("syncs before either host event reaches the renderer and forwards the hostsState snapshot", () => {
    fake.browserSyncs.length = 0;
    fake.sent.length = 0;
    fake.hostsEmit!("hostsState", fake.current);
    expect(fake.browserSyncs).toEqual([{ sent: 0, snapshot: fake.current }]);
    expect(fake.browserSyncs[0]?.snapshot).toBe(fake.sent[0]?.[2]);
    expect(fake.sent.map(args => args[1])).toEqual(["hostsState"]);
    const daemon = fake.daemon as unknown as { emit: (event: string, payload: unknown) => void };
    daemon.emit("daemonState", { kind: "unreachable", baseUrl: "fake://local", message: "down" });
    expect(fake.browserSyncs).toEqual([{ sent: 0, snapshot: fake.current }, { sent: 1, snapshot: undefined }]);
    expect(fake.sent.map(args => args[1])).toEqual(["hostsState", "daemonState"]);
    daemon.emit("hostEvent", { cutexSessionId: "w1", source: "cutex", correlation: {} });
    expect(fake.browserSyncs).toHaveLength(2);
    expect(fake.sent).toHaveLength(3);
  });
});
