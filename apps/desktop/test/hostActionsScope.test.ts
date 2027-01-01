/// <reference path="../src/main/env.d.ts" />
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pathToFileURL } from "node:url";
import type { DaemonService } from "../src/main/daemon";
import type { PreloadBridge } from "../src/shared/ipc";
import type { HostsState } from "../src/shared/hosts";
import { viewKey } from "../src/renderer/src/lib/viewKey";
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
const fake = vi.hoisted(() => ({
  userData: "",
  contents: null as null | { id: number; mainFrame: { url: string } },
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  event: null as null | ((event: unknown, name: string, payload: unknown) => void),
  daemon: null as DaemonService | null,
  create: null as null | ((hostId: string, epoch: string) => DaemonService),
  conn: null as TestConn | null,
  bridge: null as PreloadBridge | null,
  current: null as unknown as HostsState,
  calls: [] as {
    endpoint: string;
    session: string;
    method: string;
    params: unknown;
  }[],
  requests: [] as { method: string; path: string; body: unknown }[],
  afterReply: null as null | ((method: unknown) => void),
  reply: null as null | Promise<unknown>,
  handshake: null as null | Promise<HostsState>
}));
vi.mock("electron", () => ({
  app: {
    requestSingleInstanceLock: () => true,
    commandLine: { appendSwitch() {} },
    on() {},
    whenReady: () => Promise.resolve(),
    setPath() {},
    getPath: () => fake.userData
  },
  ipcMain: {
    on() {},
    handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => fake.handlers.set(channel, fn)
  },
  ipcRenderer: {
    sendSync: () => false,
    on: (_channel: string, callback: typeof fake.event) => {
      fake.event = callback;
    },
    invoke: async (channel: string, ...args: unknown[]) => {
      const result = await fake.handlers.get(channel)!({
        sender: fake.contents,
        senderFrame: fake.contents!.mainFrame
      }, ...args);
      fake.afterReply?.(args[0]);
      return result;
    }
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
      setWindowOpenHandler() {},
      on() {},
      send() {}
    };
    constructor() { fake.contents = this.webContents; }
    setAutoHideMenuBar() {}
    setMenuBarVisibility() {}
    once() {}
    on() {}
    loadFile(path: string) { this.webContents.mainFrame.url = pathToFileURL(path).href; }
  },
  nativeTheme: {},
  powerMonitor: { on: () => undefined },
  screen: { on() {} },
  protocol: { registerSchemesAsPrivileged() {}, handle() {} },
  session: {
    defaultSession: {
      setPermissionRequestHandler() {},
      webRequest: { onBeforeRequest() {} }
    }
  },
  Menu: {},
  dialog: {},
  shell: {}
}));
vi.mock("@cutex-desktop/cutex-client", () => ({
  CutexClient: class {
    constructor(public endpoint: {
      baseUrl: string;
    }) {}
    host() {
      return new Promise(() => {});
    }
    capabilities() { return Promise.resolve(null); }
    sessions() {
      return Promise.resolve({
        sessions: []
      });
    }
    projects() {
      return Promise.resolve({
        projects: []
      });
    }
    hostSessions() {
      return Promise.resolve({
        data: []
      });
    }
    cutex(session: string, method: string, params: unknown) {
      fake.calls.push({
        endpoint: this.endpoint.baseUrl,
        session,
        method,
        params
      });
      return fake.reply ?? Promise.resolve({});
    }
    request(method: string, path: string, options?: { body?: unknown }) {
      fake.requests.push({ method, path, body: options?.body });
      return Promise.resolve({ cutexSessionId: "same-session", ownerApproved: true, revision: 8, creatorPathSnapshot: { cwd: "D:/w", writable_roots: [], owner_approved: true } });
    }
  },
  CutexApiError: class extends Error {},
  userAccessOf: () => ({ isOwner: true }),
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
    constructor(_emit: unknown, create: (hostId: string, epoch: string) => DaemonService) {
      fake.create = create;
    }
    start() {}
    onDaemonState() {}
    connection(hostId: string | null | undefined) {
      return fake.conn && fake.conn.hostId === hostId ? fake.conn : undefined;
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
  migrateLoginItem: vi.fn(),
}));
vi.mock("../src/main/updater", () => ({
  realExecPath: () => process.execPath,
  Updater: class {
    recoverLaunch() { return true; }
    schedule() {}
    watchLaunch() {}
  }
}));
vi.mock("../src/main/errorLog", () => ({
  // appendErrorSync: main/mainExitDiagnostics (quit phases), installed by main/index.
  appendErrorSync() {},
  errorFields: () => ({}),
  logDir: () => "",
  logError() {}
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
  }
}));
vi.mock("react", async original => {
  const actual = await original<typeof import("react")>();
  // Inspect actual overlay state without mounting a browser. No dialog implementation is mocked.
  return {
    ...actual,
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot()
  };
});
vi.mock("../src/renderer/src/lib/delegationStore", () => ({
  startDelegationSync: () => {},
  useDelegations: {
    getState: () => ({
      reset() {}
    })
  }
}));
vi.mock("../src/renderer/src/lib/jobStore", () => ({
  startJobSync: () => {},
  useJobs: {
    getState: () => ({
      reset() {}
    })
  }
}));
vi.mock("../src/renderer/src/lib/runtimePackageStore", () => ({
  startRuntimePackageSync: () => {}
}));
vi.mock("../src/renderer/src/lib/ownerNotifyStore", () => ({
  startOwnerNotifySync: () => {},
  seedOwnerNotes() {},
  useOwnerNotify: {
    getState: () => ({
      reset() {}
    })
  }
}));
let store: (typeof import("../src/renderer/src/store"))["useApp"];
let originalRefresh!: () => Promise<void>;
let menus: typeof import("../src/renderer/src/lib/menus");
let overlays: typeof import("../src/renderer/src/lib/contextMenu");
const resource = (name: string, revision: number) => ({
  cutexSessionId: "same-session",
  displayName: name,
  revision,
  runtime: {
    activeTurnId: null,
    runtimeGeneration: 1
  }
}) as import("@cutex-desktop/protocol").SessionResource;
function seed(name: string, revision: number) {
  store.setState({
    sidebar: {
      active: [resource(name, revision)],
      retired: [],
      projects: [],
      hostRows: {}
    } as unknown as import("../src/shared/ipc").SidebarSnapshot,
    selectedId: "same-session"
  });
}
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
/** Fresh main + preload + store + menus over the fake daemon (every test starts from new module instances). */
async function boot() {
  fake.daemon?.stop();
  vi.resetModules();
  fake.handlers.clear();
  fake.calls.length = 0;
  fake.requests.length = 0;
  fake.reply = null;
  fake.handshake = null;
  fake.afterReply = null;
  fake.create = null;
  fake.conn = null;
  fake.current = shownHost("local", "epoch-a");
  await import("../src/main/index");
  await import("../src/preload/index");
  // HostManager is created once the app is ready (main/index.ts whenReady).
  for (let i = 0; i < 20 && !fake.create; i++) await Promise.resolve();
  endpoint("local", "epoch-a");
  vi.stubGlobal("window", {
    cutex: fake.bridge,
    alert() {}
  });
  store = (await import("../src/renderer/src/store")).useApp;
  store.getState().init();
  await fake.bridge!.api.hosts();
  menus = await import("../src/renderer/src/lib/menus");
  overlays = await import("../src/renderer/src/lib/contextMenu");
  originalRefresh = store.getState().refreshSidebar;
  store.setState({
    refreshSidebar: async () => {}
  });
  seed("LOCAL OLD AGENT", 7);
}
// The first boot transforms main, preload, the store and the menus: 7.8 s alone, so under the full suite's load the
// first test's beforeEach ran into the 10 s hook timeout. One boot before all fills the transform cache (its own
// explicit time); each test's boot then only re-evaluates the fresh modules (~40 ms), as before.
beforeAll(async () => {
  fake.userData = mkdtempSync(join(tmpdir(), "cutex-host-actions-"));
  await boot();
}, 60_000);
afterAll(() => {
  if (fake.userData) rmSync(fake.userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
beforeEach(boot);
/** A working agent: archive keeps its dialog (an idle one with no services arms in place, lib/menus archiveAgent). */
function busyResource(name: string, revision: number) {
  const r = resource(name, revision);
  r.runtime.activeTurnId = "turn-1";
  store.setState({ sidebar: { ...store.getState().sidebar!, active: [r] } as never });
  return r;
}
function changeRoute(host = "remote", epoch = "epoch-b") {
  endpoint(host, epoch);
  fake.event!({}, "hostsState", fake.current);
  seed("CURRENT DIFFERENT AGENT", 99);
}
function confirm(ok = true) {
  const dialog = overlays.useOverlayState().dialog;
  if (dialog?.kind !== "confirm") throw Error("missing actual confirmation");
  dialog.resolve(ok);
}
describe("route-scoped actual menu/store/preload/main actions", () => {
  it.each(["remote", "aba", "same-host"])("cancels old permanent-delete dialog on %s route change", async kind => {
    const pending = menus.deleteAgent(resource("LOCAL OLD AGENT", 7), key => key);
    const dialog = overlays.useOverlayState().dialog;
    expect(dialog?.kind).toBe("confirm");
    if (kind === "same-host") changeRoute("local", "epoch-c");else {
      changeRoute();
      if (kind === "aba") changeRoute("local", "epoch-c");
    }
    expect(overlays.useOverlayState().dialog).toBeNull();
    if (dialog?.kind !== "confirm") throw Error("missing original confirmation");
    dialog.resolve(true);
    expect(await pending).toBe(false);
    expect(fake.calls).toEqual([]);
    expect(store.getState().selectedId).toBe("same-session");
  });
  it("fences confirmed dialog before its await continuation runs", async () => {
    const pending = menus.deleteAgent(resource("LOCAL OLD AGENT", 7), key => key);
    confirm();
    changeRoute();
    expect(await pending).toBe(false);
    expect(fake.calls).toEqual([]);
    expect(store.getState().selectedId).toBe("same-session");
  });
  it("same binding metadata keeps dialog and normal delete uses captured intended revision", async () => {
    const pending = menus.deleteAgent(resource("LOCAL OLD AGENT", 7), key => key);
    const dialog = overlays.useOverlayState().dialog;
    fake.event!({}, "hostsState", {
      ...fake.current,
      weakSecretStorage: true
    });
    expect(overlays.useOverlayState().dialog).toBe(dialog);
    seed("UPDATED SAME HOST RESOURCE", 99);
    confirm();
    expect(await pending).toBe(true);
    expect(fake.calls).toEqual([{
      endpoint: "fake://local",
      session: "same-session",
      method: "cutex/session/delete",
      params: {
        expectedRevision: 7
      }
    }]);
  });
  it("cancel leaves normal delete untouched", async () => {
    const pending = menus.deleteAgent(resource("LOCAL OLD AGENT", 7), key => key);
    confirm(false);
    expect(await pending).toBe(false);
    expect(fake.calls).toEqual([]);
  });
  it.each([false, true])("rename does not apply old prompt after route switch (already confirmed=%s)", async confirmed => {
    const pending = menus.renameAgent(resource("LOCAL OLD AGENT", 7), key => key);
    const dialog = overlays.useOverlayState().dialog;
    if (dialog?.kind !== "prompt") throw Error("missing actual prompt");
    if (confirmed) dialog.resolve("intended for local");
    changeRoute();
    dialog.resolve("intended for local");
    await pending;
    expect(fake.calls).toEqual([]);
  });
  it("normal rename preserves original revision", async () => {
    const pending = menus.renameAgent(resource("LOCAL OLD AGENT", 7), key => key);
    const dialog = overlays.useOverlayState().dialog;
    if (dialog?.kind !== "prompt") throw Error("missing actual prompt");
    seed("UPDATED SAME HOST RESOURCE", 99);
    dialog.resolve("renamed");
    await pending;
    expect(fake.calls[0]).toEqual({
      endpoint: "fake://local",
      session: "same-session",
      method: "cutex/session/metadata/update",
      params: {
        expectedRevision: 7,
        displayName: "renamed"
      }
    });
  });
  it("generic menu confirm gates pre-bound destructive action after confirmation microtask", async () => {
    const action = vi.fn(async () => {});
    const pending = overlays.runAction({
      label: "archive",
      danger: true,
      confirm: "archive old agent",
      onSelect: action
    });
    confirm();
    changeRoute();
    await pending;
    expect(action).not.toHaveBeenCalled();
  });
  it("archive helper gates confirmed continuation", async () => {
    const pending = menus.archiveAgent(busyResource("LOCAL OLD AGENT", 7), key => key);
    confirm();
    changeRoute();
    expect(await pending).toBe(false);
    expect(fake.calls).toEqual([]);
  });
  it("late successful delete reply cannot clear current-host selection or announce old success", async () => {
    const pending = menus.deleteAgent(resource("LOCAL OLD AGENT", 7), key => key);
    fake.afterReply = method => {
      if (method === "deleteSession") {
        fake.afterReply = null;
        changeRoute();
      }
    };
    confirm();
    expect(await pending).toBe(false);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.endpoint).toBe("fake://local");
    expect(store.getState().selectedId).toBe("same-session");
    expect(store.getState().notice).toBeNull();
  });
  it("agent info confirmed before route change cannot write metadata", async () => {
    const entry = menus.agentMenu(resource("LOCAL OLD AGENT", 7), key => key).find(item => item && typeof item === "object" && item.label === "menu.editInfo");
    if (!entry || typeof entry !== "object") throw Error("missing info action");
    entry.onSelect();
    const dialog = overlays.useOverlayState().dialog;
    if (dialog?.kind !== "agentInfo") throw Error("missing agent info dialog");
    dialog.resolve({
      avatar: null,
      note: "old local note"
    });
    changeRoute();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(fake.calls).toEqual([]);
  });
  it.each(["confirmation", "offline-result"])("Claude restart chain stops at %s route change", async boundary => {
    const agent = resource("LOCAL OLD AGENT", 7);
    agent.runtime.status = "online";
    agent.runtimeDefaults = {
      claudeAllowWrite: false,
      claudeAllowExec: true
    };
    const action = menus.agentSettingsParts(agent, key => key, "local").claude.find(item => item.label === "menu.claudeWrite");
    if (!action || typeof action !== "object") throw Error("missing write action");
    action.onSelect();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(overlays.useOverlayState().dialog?.kind).toBe("confirm");
    if (boundary === "confirmation") {
      confirm();
      changeRoute();
    } else {
      fake.afterReply = method => {
        if (method === "sessionAction" && fake.calls.at(-1)?.method === "cutex/runtime/offline") {
          fake.afterReply = null;
          changeRoute();
        }
      };
      confirm();
    }
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(fake.calls.map(call => call.method)).toEqual(boundary === "confirmation" ? ["cutex/session/defaults/update"] : ["cutex/session/defaults/update", "cutex/runtime/offline"]);
    expect(fake.calls.every(call => call.endpoint === "fake://local")).toBe(true);
    expect(store.getState().selectedId).toBe("same-session");
  });
  it("mutation sidebar refresh cannot overwrite a new host snapshot after a late accepted reply", async () => {
    store.setState({
      refreshSidebar: originalRefresh
    });
    const pending = menus.deleteAgent(resource("LOCAL OLD AGENT", 7), key => key);
    fake.afterReply = method => {
      if (method === "sidebar") {
        fake.afterReply = null;
        changeRoute();
      }
    };
    confirm();
    expect(await pending).toBe(false);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.endpoint).toBe("fake://local");
    expect(store.getState().sidebar?.active[0]?.displayName).toBe("CURRENT DIFFERENT AGENT");
    expect(store.getState().selectedId).toBe("same-session");
  });
  it("late retire result does not clear a different same-host selection", async () => {
    fake.reply = Promise.resolve({
      deleted: true
    });
    const pending = menus.archiveAgent(busyResource("LOCAL OLD AGENT", 7), key => key);
    fake.afterReply = method => {
      if (method === "sessionAction") {
        fake.afterReply = null;
        store.setState({
          selectedId: "another-session"
        });
      }
    };
    confirm();
    expect(await pending).toBe(true);
    expect(store.getState().selectedId).toBe("another-session");
  });
  it("runtime start is shown while cutex works and a failure stays visible on the agent", async () => {
    const agent = resource("LOCAL OLD AGENT", 7);
    agent.runtime.status = "offline";
    store.setState({ sessions: { [viewKey("local", "same-session")]: { startError: null, queue: [], version: 0 } as never } });
    const alert = vi.fn();
    vi.stubGlobal("window", { cutex: fake.bridge, alert });
    let fail!: (error: Error) => void;
    fake.reply = new Promise((_resolve, reject) => {
      fail = reject;
    });
    const start = menus.runtimeItem(agent, key => key);
    expect(start?.label).toBe("menu.start");
    const run = overlays.runAction(start!);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    // Waiting for cutex: offered as 正在启动…, not as a second start.
    const pending = menus.runtimeItem(agent, key => key);
    expect(pending?.label).toBe("menu.starting");
    expect(pending?.disabled).toBe(true);
    fail(new Error("runtime_start_failed: object DACL is not service-private"));
    await run;
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(store.getState().sessions[viewKey("local", "same-session")]?.startError).toContain("object DACL is not service-private");
    expect(alert).toHaveBeenCalledWith(expect.stringContaining("object DACL is not service-private"));
    expect(menus.runtimeItem(agent, key => key)?.label).toBe("menu.start");
  });
  it("creator_paths_changed: main passes a fixed wire, the menu notices instead of alerting, 重新批准文件夹 posts reapprove-paths then starts", async () => {
    const agent = resource("LOCAL OLD AGENT", 7);
    agent.runtime.status = "offline";
    store.setState({ sessions: { [viewKey("local", "same-session")]: { startError: null, queue: [], version: 0 } as never } });
    const alert = vi.fn();
    vi.stubGlobal("window", { cutex: fake.bridge, alert });
    let fail!: (error: Error) => void;
    fake.reply = new Promise((_resolve, reject) => { fail = reject; });
    const run = overlays.runAction(menus.runtimeItem(agent, key => key)!);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    fail(Object.assign(new Error("creator_paths_changed: D:/secret/moved is not the created folder"), { code: "creator_paths_changed", details: { cutexSessionId: "same-session", moved: "D:/secret/moved" } }));
    await run;
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const { creatorPathsBlock } = await import("../src/shared/creatorPaths");
    const saved = store.getState().sessions[viewKey("local", "same-session")]?.startError;
    expect(creatorPathsBlock(saved)).toEqual({ cutexSessionId: "same-session" });
    expect(saved).not.toContain("secret"); // no daemon text crosses IPC
    expect(alert).not.toHaveBeenCalled();
    expect(store.getState().notice?.tone).toBe("error");
    fake.reply = Promise.resolve({ runtimeGeneration: 2, status: "online" });
    await store.getState().reapprovePathsAndStart("same-session", "local");
    expect(fake.requests).toEqual([{ method: "POST", path: "/v2/sessions/same-session/reapprove-paths", body: {} }]);
    expect(fake.calls.at(-1)).toMatchObject({ session: "same-session", method: "cutex/runtime/online", params: { openVisibleTerminal: false, expectedRuntimeGeneration: 1 } });
    expect(store.getState().sessions[viewKey("local", "same-session")]?.startError).toBeNull();
  });
  it("pinned_model_selection_unavailable: the start keeps the typed refusal, the menu notices, and a new choice is only saved (revision-fenced), never started", async () => {
    const agent = resource("LOCAL OLD AGENT", 7);
    agent.runtime.status = "offline";
    store.setState({ sessions: { [viewKey("local", "same-session")]: { startError: null, queue: [{ queueId: "q1" }], version: 0 } as never } });
    const alert = vi.fn();
    vi.stubGlobal("window", { cutex: fake.bridge, alert });
    let fail!: (error: Error) => void;
    fake.reply = new Promise((_resolve, reject) => { fail = reject; });
    const run = overlays.runAction(menus.runtimeItem(agent, key => key)!);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    fail(Object.assign(new Error("pinned_model_selection_unavailable: Model gpt-5.1 at D:/secret is unavailable"), { code: "pinned_model_selection_unavailable", details: { model: "gpt-5.1", reasoningEffort: "high", reason: "modelUnavailable", offeredReasoningEfforts: [] } }));
    await run;
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const { pinnedModelBlock } = await import("../src/shared/pinnedModel");
    const view = store.getState().sessions[viewKey("local", "same-session")];
    expect(pinnedModelBlock(view?.startError)).toEqual({ kind: "unavailable", model: "gpt-5.1", effort: "high", reason: "modelUnavailable", offeredEfforts: [] });
    expect(view?.startError).not.toContain("secret");
    expect(view?.queue).toEqual([{ queueId: "q1" }]); // queued input untouched
    expect(alert).not.toHaveBeenCalled();
    expect(store.getState().notice?.tone).toBe("error");
    // 保存: defaults/update with the session revision; no start, no send.
    fake.calls.length = 0;
    fake.reply = Promise.resolve({});
    await store.getState().sessionAction("same-session", "cutex/session/defaults/update", { patch: { model: "gpt-6.2", reasoningEffort: null } }, "local");
    expect(fake.calls).toEqual([expect.objectContaining({ session: "same-session", method: "cutex/session/defaults/update", params: { expectedRevision: 7, patch: { model: "gpt-6.2", reasoningEffort: null } } })]);
    expect(pinnedModelBlock(store.getState().sessions[viewKey("local", "same-session")]?.startError)).not.toBeNull();
  });
  it("Gemini acpApproval/update reaches the daemon with only its own keys (no revision fence) and its result lands in the store", async () => {
    // Regression: the store used to add expectedRevision here and main's key check refused the call before cutex saw it.
    const { saveGeminiAuthority } = await import("../src/renderer/src/lib/geminiAuthoritySave");
    const { GEMINI_AUTHORITY_METHOD } = await import("../src/shared/geminiAuthority");
    seed("GEMINI AGENT", 7);
    const acpApproval = { authority: "native", authorityChosen: true, nativeSupported: true, nativeModes: ["default", "plan"], nativeModeNames: {}, nativeMode: "plan", effectiveAuthority: "cutex", effectiveNativeMode: null, pending: false, skipPermissions: false, skipPermissionsPending: null };
    fake.calls.length = 0;
    fake.reply = Promise.resolve({ acpApproval });
    await saveGeminiAuthority("local", "same-session", { authority: "native", nativeMode: "plan" });
    expect(fake.calls).toEqual([expect.objectContaining({ session: "same-session", method: GEMINI_AUTHORITY_METHOD, params: { authority: "native", nativeMode: "plan", authorityChosen: true } })]);
    expect((store.getState().sidebar?.active[0] as { acpApproval?: unknown }).acpApproval).toEqual(acpApproval);
  });
  it("a runtime start answered with a non-online status counts as failed", async () => {
    const agent = resource("LOCAL OLD AGENT", 7);
    agent.runtime.status = "offline";
    store.setState({ sessions: { [viewKey("local", "same-session")]: { startError: null, queue: [], version: 0 } as never } });
    fake.reply = Promise.resolve({ runtimeGeneration: 2, status: "error" });
    await expect(store.getState().sessionAction("same-session", "cutex/runtime/online", { openVisibleTerminal: false })).rejects.toThrow(/error/);
    expect(store.getState().sessions[viewKey("local", "same-session")]?.startError).toMatch(/error/);
  });
  it("runtime stop (idle: at once, owner 2026-12-05) preserves the originally displayed runtime generation", async () => {
    const agent = resource("LOCAL OLD AGENT", 7);
    agent.runtime.status = "online";
    agent.runtime.runtimeGeneration = 11;
    const action = menus.runtimeItem(agent, key => key);
    if (!action) throw Error("missing stop action");
    expect(action.armed).toBeUndefined();
    expect(action.confirm).toBeUndefined();
    const replacement = resource("NEWER SAME HOST RUNTIME", 99);
    replacement.runtime.runtimeGeneration = 22;
    store.setState({
      sidebar: {
        ...store.getState().sidebar!,
        active: [replacement]
      }
    });
    // The click lands after the sidebar moved on.
    await overlays.runAction(action);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(fake.calls[0]).toEqual({
      endpoint: "fake://local",
      session: "same-session",
      method: "cutex/runtime/offline",
      params: {
        expectedRuntimeGeneration: 11
      }
    });
  });
});
