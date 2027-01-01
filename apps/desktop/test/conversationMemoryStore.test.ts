// Conversation memory (owner 2026-12-10 「切回来立即显示」, delegation 87f7a6): a conversation a pane let go stays in
// memory like one the main area left, so showing it again draws it at once; the recent views keep Directors first (the
// current project's before others); a conversation read ahead (warmAgent) opens from memory; every open records where
// it came from. Runs the real store against the warmSwitchStore harness (per-host fake bridge).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventEnvelope } from "@cutex-desktop/protocol";
import type { DaemonState, HostsState } from "../src/shared/ipc";
import { viewKey } from "../src/renderer/src/lib/viewKey";
import { sessionTag } from "../src/renderer/src/lib/warmViews";

const mock = vi.hoisted(() => {
  const listeners = new Map<string, Set<(value: unknown) => void>>();
  const calls: { host: string; method: string; args: unknown[] }[] = [];
  const responses = new Map<string, (...args: unknown[]) => unknown>();
  const logged: string[] = [];
  const state = { focus: "local", delivering: false };
  const HOST_CALLS = new Set(["hosts", "switchHost", "setScope", "reconnectHost", "connectHost", "setHostAutoConnect"]);
  const make = (host: () => string) =>
    new Proxy({} as Record<string, (...args: unknown[]) => Promise<unknown>>, {
      get: (_target, method) => {
        if (typeof method !== "string" || method === "then") return undefined;
        return (...args: unknown[]) => {
          const h = host();
          if (state.delivering && !HOST_CALLS.has(method)) {
            calls.push({ host: h, method: `refused:${method}`, args });
            return Promise.reject(new Error("host binding unavailable or changed"));
          }
          calls.push({ host: h, method, args });
          const respond = responses.get(`${h}:${method}`) ?? responses.get(method);
          if (method === "hosts" && respond)
            return Promise.resolve().then(() => {
              const reply = respond(...args);
              state.delivering = true;
              try {
                for (const listener of [...(listeners.get("hostsState") ?? [])]) listener(reply);
              } finally {
                state.delivering = false;
              }
              return reply;
            });
          return respond ? Promise.resolve().then(() => respond(...args)) : Promise.resolve(null);
        };
      },
    });
  const api = make(() => state.focus);
  const perHost = new Map<string, ReturnType<typeof make>>();
  const apiFor = (hostId: string) => {
    if (!perHost.has(hostId)) perHost.set(hostId, make(() => hostId));
    return perHost.get(hostId)!;
  };
  return { listeners, calls, responses, state, api, apiFor, logged };
});
vi.mock("../src/renderer/src/bridge", () => ({
  api: mock.api,
  apiFor: mock.apiFor,
  bridge: {
    api: mock.api,
    apiFor: mock.apiFor,
    shell: { logError: (entry: { message: string }) => void mock.logged.push(entry.message) },
    on: (name: string, callback: (value: unknown) => void) => {
      const set = mock.listeners.get(name) ?? new Set();
      set.add(callback);
      mock.listeners.set(name, set);
      return () => set.delete(callback);
    },
  },
}));

const WORKSTATION = "ssh-t";
const LABEL: Record<string, string> = { local: "HOST-A", [WORKSTATION]: "workstation" };
const epochs: Record<string, number> = {};
const tokens: Record<string, string> = {};
const connected = (hostId: string): DaemonState => ({ kind: "connected", baseUrl: `fake://${hostId}`, hostId: LABEL[hostId]!.toUpperCase() });
const fire = (name: string, payload: unknown) => {
  const hosts = name === "hostsState";
  if (hosts) mock.state.delivering = true;
  try {
    for (const listener of [...(mock.listeners.get(name) ?? [])]) listener(payload);
  } finally {
    if (hosts) mock.state.delivering = false;
  }
};
function hostsState(focus: string, opts: { listed?: readonly string[]; scope?: "all" } = {}): HostsState {
  mock.state.focus = focus;
  const listed = opts.listed ?? ["local", WORKSTATION];
  const view = (id: string) => ({
    id, kind: id === "local" ? ("local" as const) : ("ssh" as const), label: LABEL[id]!, target: id === "local" ? null : "workstation", remotePort: null, cutexPath: null, paired: true, lastConnectedAt: null, autoConnect: true,
    ...(tokens[id] ? { tokenId: tokens[id] } : {}),
    conn: { epoch: `${id}-${epochs[id]}`, tunnel: null, daemon: connected(id), cutexBuild: null },
  });
  return { scope: opts.scope === "all" ? { kind: "all" } : { kind: "host", id: focus }, active: focus, hosts: listed.map(view), groups: [], startOn: "last", tunnel: null, weakSecretStorage: false };
}

const resource = (id: string, name: string) => ({ cutexSessionId: id, displayName: name, revision: 3, lifecycle: "active", native: { threadId: `thread-${id}` }, runtime: { status: "online", runtimeGeneration: 1, activeTurnId: null, threadSettings: null }, activity: null });
const sidebarOf = (rows: [string, string][]) => () => ({ active: rows.map(([id, name]) => resource(id, name)), retired: [], projects: null, hostRows: Object.fromEntries(rows.map(([id]) => [id, { projectId: null }])) });
/** A bootstrap with a live thread of one finished turn whose reply says `text`. */
const boot = (sessionId: string, text: string, opts: { native?: boolean; pending?: unknown[] } = {}) => ({
  native: opts.native === false ? null : { result: { thread: { id: `thread-${sessionId}`, turns: [{ id: `turn-${sessionId}`, status: "completed", items: [{ type: "agentMessage", id: `m-${sessionId}`, text }] }] } } },
  historyPage: null,
  checkpoint: { streamId: "s", cursor: 0 },
  cutexState: { runtime: { runtimeGeneration: 1 }, userInputQueue: [], pendingServerRequests: opts.pending ?? [], agentBusMessages: [], agentBusSentMessages: [], ownerNotifications: [] },
});
const request = (sessionId: string, id: number) => ({ cutexSessionId: sessionId, source: "app_server", correlation: {}, native: { kind: "serverRequest", message: { id, method: "item/commandExecution/requestApproval", params: { threadId: `thread-${sessionId}`, turnId: `turn-${sessionId}`, itemId: "c1", command: "rm -rf build" } } } }) as unknown as EventEnvelope;

let store: (typeof import("../src/renderer/src/store"))["useApp"];
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await vi.runOnlyPendingTimersAsync();
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
async function start(scope?: "all") {
  mock.responses.set("hosts", () => hostsState("local", { scope }));
  store.getState().init();
  await settle();
  await settle();
}
const view = (host: string, id: string) => store.getState().sessions[viewKey(host, id)];
const replyText = (host: string, id: string) => {
  const v = view(host, id);
  const entry = v?.timeline.entries.get(`m-${id}`);
  return entry?.kind === "agent" ? entry.text : null;
};
const boots = (host: string, id: string) => mock.calls.filter((c) => c.method === "bootstrap" && c.host === host && c.args[0] === id).length;
const misses = () => mock.logged.map((m) => JSON.parse(m) as { source: string; reason: string; session: string }).filter((r) => r.source === "view-cache-miss");

beforeAll(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("document", { hasFocus: () => false });
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => setTimeout(cb, 0));
  await import("../src/renderer/src/store");
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
}, 60_000);
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  epochs.local = 1;
  epochs[WORKSTATION] = 1;
  delete tokens.local;
  tokens[WORKSTATION] = "tok-1";
  mock.state.focus = "local";
  mock.listeners.clear();
  mock.calls.length = 0;
  mock.responses.clear();
  mock.logged.length = 0;
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) });
  vi.stubGlobal("document", { hasFocus: () => false });
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => setTimeout(cb, 0));
  mock.responses.set("local:daemonState", () => connected("local"));
  mock.responses.set(`${WORKSTATION}:daemonState`, () => connected(WORKSTATION));
  mock.responses.set("local:sidebar", sidebarOf([["a1", "Alpha"], ["b2", "Beta"], ["c3", "Gamma"]]));
  mock.responses.set(`${WORKSTATION}:sidebar`, sidebarOf([["a1", "Workstation Alpha"], ["w1", "Wave"]]));
  mock.responses.set("capabilities", () => ({ featureList: [], cutexBuild: null }));
  mock.responses.set("bootstrap", (id: unknown) => boot(String(id), `reply of ${String(id)}`));
  mock.responses.set(`${WORKSTATION}:bootstrap`, (id: unknown) => boot(String(id), `workstation reply of ${String(id)}`));
  const mod = await import("../src/renderer/src/store");
  store = mod.useApp;
  openStats = mod.openStats;
});
afterEach(() => {
  expect(mock.calls.filter((c) => c.method.startsWith("refused:")).map((c) => `${c.host} ${c.method}`)).toEqual([]);
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const unsubs = (host: string, id: string) => mock.calls.filter((c) => c.method === "unsubscribe" && c.host === host && c.args[0] === id).length;
let openStats: { list(): readonly { source: string; session: string }[] };
const stats = () => openStats.list();

describe("a conversation a pane let go", () => {
  it("stays in memory: showing it again draws it at once and refreshes it in the background", async () => {
    await start();
    await store.getState().select("a1", "local");
    await settle();
    const release = store.getState().retainView("local", "b2");
    await settle();
    expect(replyText("local", "b2")).toBe("reply of b2");
    release();
    await settle();
    // Its feed closed, its copy kept.
    expect(unsubs("local", "b2")).toBe(1);
    expect(replyText("local", "b2")).toBe("reply of b2");
    let finish!: () => void;
    mock.responses.set("local:bootstrap", (id: unknown) => new Promise((r) => (finish = () => r(boot(String(id), `fresh reply of ${String(id)}`)))));
    store.getState().retainView("local", "b2");
    await Promise.resolve();
    expect(view("local", "b2")?.loading).toBe(false);
    expect(replyText("local", "b2")).toBe("reply of b2");
    finish();
    await settle();
    expect(replyText("local", "b2")).toBe("fresh reply of b2");
    expect(boots("local", "b2")).toBe(2);
    expect(misses().filter((m) => m.session === sessionTag("b2")).map((m) => m.reason)).toEqual(["no-entry"]);
    expect(stats().filter((s) => s.session === sessionTag("b2")).map((s) => s.source)).toEqual(["fresh", "memory"]);
  });
});

/** A host of `n` agents x0… in project P whose Director is `dir`, and project Q whose Director is `qdir`. */
const projectSidebar = (n: number) => () => {
  const ids = [...Array.from({ length: n }, (_, i) => `x${i}`), "dir", "qdir"];
  return {
    active: ids.map((id) => resource(id, id)),
    retired: [],
    projects: { projects: [{ project_id: "P", director_cutex_session_id: "dir" }, { project_id: "Q", director_cutex_session_id: "qdir" }] },
    hostRows: Object.fromEntries(ids.map((id) => [id, { projectId: id === "qdir" ? "Q" : "P" }])),
  };
};

describe("the recent views keep Directors first", () => {
  it("past the limit the oldest other agent goes, not a Director viewed before it", async () => {
    mock.responses.set("local:sidebar", projectSidebar(14));
    await start();
    await store.getState().select("qdir", "local");
    await settle();
    await store.getState().select("dir", "local");
    await settle();
    for (let i = 0; i < 12; i++) {
      await store.getState().select(`x${i}`, "local");
      await settle();
    }
    // 14 viewed, 12 kept: both Directors stay, the two oldest others go.
    expect(view("local", "dir")).toBeDefined();
    expect(view("local", "qdir")).toBeDefined();
    expect(view("local", "x0")).toBeUndefined();
    expect(view("local", "x1")).toBeUndefined();
    expect(view("local", "x11")).toBeDefined();
  });

  it("the current project's Director outlasts another project's", async () => {
    mock.responses.set("local:sidebar", projectSidebar(14));
    await start();
    await store.getState().select("dir", "local");
    await settle();
    await store.getState().select("qdir", "local");
    await settle();
    // Fill with agents of P (the current project while they are selected) and Directors as ranks 2 / 1.
    for (let i = 0; i < 11; i++) {
      await store.getState().select(`x${i}`, "local");
      await settle();
    }
    // 13 viewed, 12 kept: the oldest of the lowest rank goes first: x0 (rank 0), not a Director.
    expect(view("local", "x0")).toBeUndefined();
    const release = store.getState().retainView("local", "x11");
    await settle();
    release();
    await settle();
    // Over again: x1 goes; both Directors stay.
    expect(view("local", "x1")).toBeUndefined();
    expect(view("local", "dir")).toBeDefined();
    expect(view("local", "qdir")).toBeDefined();
  });
});

describe("a conversation read ahead (warmAgent)", () => {
  it("is read into memory with its feed closed, then opens at once", async () => {
    await start();
    await store.getState().select("a1", "local");
    await settle();
    expect(await store.getState().warmAgent("b2", "local")).toBe(true);
    await settle();
    expect(replyText("local", "b2")).toBe("reply of b2");
    expect(unsubs("local", "b2")).toBe(1);
    // Already in memory: not read again.
    expect(await store.getState().warmAgent("b2", "local")).toBe(false);
    expect(boots("local", "b2")).toBe(1);
    let finish!: () => void;
    mock.responses.set("local:bootstrap", (id: unknown) => new Promise((r) => (finish = () => r(boot(String(id), `fresh reply of ${String(id)}`)))));
    void store.getState().select("b2", "local");
    await Promise.resolve();
    expect(view("local", "b2")?.loading).toBe(false);
    expect(replyText("local", "b2")).toBe("reply of b2");
    finish();
    await settle();
    expect(replyText("local", "b2")).toBe("fresh reply of b2");
    expect(stats().filter((s) => s.session === sessionTag("b2")).map((s) => s.source)).toEqual(["memory"]);
  });

  it("is not kept when the recent views are full of agents it does not outrank (no read at all)", async () => {
    mock.responses.set("local:sidebar", projectSidebar(14));
    await start();
    for (let i = 0; i < 12; i++) {
      await store.getState().select(`x${i}`, "local");
      await settle();
    }
    expect(await store.getState().warmAgent("x13", "local")).toBe(false);
    expect(boots("local", "x13")).toBe(0);
    // A Director outranks them: read, and the oldest other agent goes.
    expect(await store.getState().warmAgent("qdir", "local")).toBe(true);
    await settle();
    expect(view("local", "qdir")).toBeDefined();
    expect(view("local", "x0")).toBeUndefined();
  });

  it("a hover's bootstrap read ahead counts as a prefetch open", async () => {
    await start();
    await store.getState().select("a1", "local");
    await settle();
    void store.getState().prefetchAgent("c3", "local");
    // Microtasks only: settle() runs the pending timers, moving the fake clock past the bootstrap's freshness.
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await store.getState().select("c3", "local");
    await settle();
    expect(boots("local", "c3")).toBe(1);
    expect(stats().filter((s) => s.session === sessionTag("c3")).map((s) => s.source)).toEqual(["prefetch"]);
  });
});
