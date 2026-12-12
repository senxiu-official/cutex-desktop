// Switching back to a recently viewed conversation shows its cached timeline at once (owner 2026-12-05 「切会话的时候
// 经常 5 分钟之内的会话都要正在加载」, delegation 936e02). Runs the real store against a per-host fake bridge (the
// multiHostStore harness): a switch back during the first read reuses that read; a host's connection replaced keeps the
// cached views stale (重新同步, cards read-only) until the fresh read lands; a host removed or now another identity
// loses its own; a loaded view without a thread id is reused; every switch that cannot reuse logs why.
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
  store = (await import("../src/renderer/src/store")).useApp;
});
afterEach(() => {
  expect(mock.calls.filter((c) => c.method.startsWith("refused:")).map((c) => `${c.host} ${c.method}`)).toEqual([]);
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("switching back during the first read", () => {
  it("reuses the same view and the same read: no empty view, no second bootstrap", async () => {
    let finish!: () => void;
    mock.responses.set("local:bootstrap", (id: unknown) => (id === "a1" ? new Promise((r) => (finish = () => r(boot("a1", "reply of a1")))) : boot(String(id), `reply of ${String(id)}`)));
    await start();
    void store.getState().select("a1", "local");
    await settle();
    const first = view("local", "a1");
    expect(first?.loading).toBe(true);
    await store.getState().select("b2", "local");
    await settle();
    void store.getState().select("a1", "local");
    await settle();
    // The same view object, still on its first read; one bootstrap of a1 only.
    expect(view("local", "a1")).toBe(first);
    expect(boots("local", "a1")).toBe(1);
    finish();
    await settle();
    expect(view("local", "a1")?.loading).toBe(false);
    expect(replyText("local", "a1")).toBe("reply of a1");
    expect(boots("local", "a1")).toBe(1);
    // Reusing the in-flight read is not a miss.
    expect(misses().filter((m) => m.session === sessionTag("a1")).map((m) => m.reason)).toEqual(["no-entry"]);
  });
});

describe("switching back after the host's connection was replaced (reconnectHost: a new epoch)", () => {
  it("shows the cached timeline at once, stale (重新同步) until the fresh read replaces it", async () => {
    await start();
    await store.getState().select("a1", "local");
    await settle();
    await store.getState().select("b2", "local");
    await settle();
    expect(replyText("local", "a1")).toBe("reply of a1");
    // The local host reconnects: a new routing epoch, the focus host's views were emptied before.
    epochs.local = 2;
    mock.responses.set("local:bootstrap", (id: unknown) => new Promise((r) => setTimeout(() => r(boot(String(id), `fresh reply of ${String(id)}`)), 5000)));
    fire("hostsState", hostsState("local"));
    await settle();
    const kept = view("local", "a1");
    expect(kept?.loading).toBe(false);
    expect(kept?.resyncing).toBe(true);
    void store.getState().select("a1", "local");
    await Promise.resolve();
    // At once: the old content, not 正在加载.
    expect(view("local", "a1")?.loading).toBe(false);
    expect(replyText("local", "a1")).toBe("reply of a1");
    expect(view("local", "a1")?.resyncing).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    await settle();
    expect(replyText("local", "a1")).toBe("fresh reply of a1");
    expect(view("local", "a1")?.resyncing).toBe(false);
    expect(misses().filter((m) => m.session === sessionTag("a1")).map((m) => m.reason)).toEqual(["no-entry"]);
  });

  it("a stale view never answers an approval before its refresh lands", async () => {
    await start();
    await store.getState().select("a1", "local");
    await settle();
    fire("sessionEvent", { hostId: "local", epoch: "local-1", sessionId: "a1", envelope: request("a1", 7) });
    fire("hostEvent", { hostId: "local", epoch: "local-1", envelope: request("a1", 7) });
    await settle();
    // Whatever way the request arrived, put one in the timeline to be sure.
    const timeline = view("local", "a1")!.timeline;
    if (!timeline.pending.size) timeline.pending.set("7", { id: 7, method: "item/commandExecution/requestApproval", params: { threadId: "thread-a1", turnId: "turn-a1", itemId: "c1", command: "rm -rf build" } } as never);
    epochs.local = 2;
    mock.responses.set("local:bootstrap", () => new Promise(() => {})); // the refresh never lands in this test
    fire("hostsState", hostsState("local"));
    await settle();
    void store.getState().select("a1", "local");
    await settle();
    expect(view("local", "a1")?.resyncing).toBe(true);
    mock.calls.length = 0;
    await store.getState().respond(7, { result: { decision: "accept" } }, "a1", "local");
    await settle();
    expect(mock.calls.filter((c) => c.method === "respond")).toEqual([]);
    // The card is still there (read-only), not consumed.
    expect(view("local", "a1")?.timeline.pending.has("7")).toBe(true);
  });
});

describe("a loaded view without a thread id (offline, no stored history)", () => {
  it("is reused when switching back, and refreshed in the background", async () => {
    mock.responses.set("local:bootstrap", (id: unknown) => boot(String(id), "", { native: false }));
    await start();
    await store.getState().select("a1", "local");
    await settle();
    const first = view("local", "a1");
    expect(first?.timeline.threadId).toBeNull();
    await store.getState().select("b2", "local");
    await settle();
    void store.getState().select("a1", "local");
    await Promise.resolve();
    expect(view("local", "a1")).toBe(first);
    expect(view("local", "a1")?.loading).toBe(false);
    await settle();
    expect(boots("local", "a1")).toBe(2);
  });
});

describe("host isolation", () => {
  it("the same id on two hosts keeps two caches; another host's reset never touches or relabels them", async () => {
    await start("all");
    await store.getState().select("a1", "local");
    await settle();
    await store.getState().select("a1", WORKSTATION);
    await settle();
    await store.getState().select("b2", "local");
    await settle();
    expect(replyText("local", "a1")).toBe("reply of a1");
    expect(replyText(WORKSTATION, "a1")).toBe("workstation reply of a1");
    const local = view("local", "a1");
    // Workstation reconnects (new epoch, same identity): its view stays, stale, under its own key; local untouched.
    epochs[WORKSTATION] = 2;
    fire("hostsState", hostsState("local", { scope: "all" }));
    await settle();
    expect(view("local", "a1")).toBe(local);
    expect(view(WORKSTATION, "a1")?.resyncing).toBe(true);
    expect(replyText(WORKSTATION, "a1")).toBe("workstation reply of a1");
    // Re-paired with another token (another identity possibly): its cache goes; local still untouched.
    epochs[WORKSTATION] = 3;
    tokens[WORKSTATION] = "tok-2";
    fire("hostsState", hostsState("local", { scope: "all" }));
    await settle();
    expect(view(WORKSTATION, "a1")).toBeUndefined();
    expect(view("local", "a1")).toBe(local);
    await store.getState().select("a1", WORKSTATION);
    await settle();
    expect(misses().filter((m) => m.session === sessionTag("a1")).map((m) => m.reason)).toEqual(["no-entry", "no-entry", "host-reset"]);
    expect(replyText(WORKSTATION, "a1")).toBe("workstation reply of a1");
  });

  it("a host removed loses its cache", async () => {
    await start("all");
    await store.getState().select("w1", WORKSTATION);
    await settle();
    await store.getState().select("a1", "local");
    await settle();
    expect(view(WORKSTATION, "w1")).toBeDefined();
    fire("hostsState", hostsState("local", { scope: "all", listed: ["local"] }));
    await settle();
    expect(view(WORKSTATION, "w1")).toBeUndefined();
    expect(view("local", "a1")).toBeDefined();
  });

  it("the focus moving to another host keeps the old host's views stale under their own key", async () => {
    await start();
    await store.getState().select("a1", "local");
    await settle();
    await store.getState().select("b2", "local");
    await settle();
    fire("hostsState", hostsState(WORKSTATION));
    await settle();
    expect(view("local", "a1")?.resyncing).toBe(true);
    expect(view(WORKSTATION, "a1")).toBeUndefined();
  });
});

describe("the miss log", () => {
  it("records the reason and a session tag only (no names, no text)", async () => {
    await start();
    await store.getState().select("a1", "local");
    await settle();
    const records = mock.logged.map((m) => JSON.parse(m));
    const miss = records.find((r) => r.source === "view-cache-miss");
    expect(Object.keys(miss).sort()).toEqual(["at", "reason", "session", "source"]);
    expect(miss.reason).toBe("no-entry");
    expect(miss.session).toBe(sessionTag("a1"));
    expect(JSON.stringify(records)).not.toContain("Alpha");
  });
});
