import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventEnvelope, SessionResource } from "@cutex-desktop/protocol";
import type { DaemonState, HostsState, SidebarSnapshot } from "../src/shared/ipc";

const mock = vi.hoisted(() => ({
  listeners: new Map<string, Set<(payload: unknown) => void>>(),
  hosts: vi.fn<() => Promise<HostsState>>(),
  daemonState: vi.fn<() => Promise<DaemonState>>(),
  sidebar: vi.fn<() => Promise<SidebarSnapshot>>(),
  revertHistory: vi.fn(async () => ({})),
}));

vi.mock("../src/renderer/src/bridge", () => {
  const responses = {
    hosts: mock.hosts, daemonState: mock.daemonState, sidebar: mock.sidebar, revertHistory: mock.revertHistory,
    capabilities: async () => ({ featureList: [] }), services: async () => ({ services: [] }),
    approvals: async () => [], ownerNotifications: async () => [],
  };
  const api = new Proxy(responses, {
    get(target, key) {
      return key === "then" ? undefined : Reflect.get(target, key) ?? (async () => null);
    },
  });
  const apiFor = () => api;
  return { api, apiFor, bridge: { api, apiFor, on(event: string, handle: (payload: unknown) => void) {
    const listeners = mock.listeners.get(event) ?? new Set();
    listeners.add(handle);
    mock.listeners.set(event, listeners);
    return () => listeners.delete(handle);
  } } };
});

const hostId = "local", epoch = "local-1";
const alpha = "alpha", beta = "beta";
const stamp = (at: number) => new Date(at).toISOString();
const daemon: DaemonState = { kind: "connected", hostId: "mock-host", baseUrl: "http://127.0.0.1:26111" };
const hosts: HostsState = {
  active: hostId, scope: { kind: "host", id: hostId }, startOn: "last", tunnel: null, groups: [], weakSecretStorage: false,
  hosts: [{
    id: hostId, kind: "local", label: "Mock", target: null, remotePort: null, cutexPath: null,
    paired: true, lastConnectedAt: null, autoConnect: true, conn: { epoch, daemon, tunnel: null, cutexBuild: null },
  }],
};

function snapshot(text: string, at: number): SidebarSnapshot {
  const session = (cutexSessionId: string, activity: SessionResource["activity"]) => ({
    cutexSessionId, displayName: cutexSessionId, lifecycle: "active", revision: 1, activity,
    native: { threadId: cutexSessionId }, runtime: { status: "online", runtimeGeneration: 1, activeTurnId: null },
  }) as SessionResource;
  return {
    active: [session(alpha, { lastOutput: { displayText: text, updatedAt: stamp(at) } }), session(beta, null)],
    retired: [], projects: null, hostRows: {},
  };
}

function emit(event: string, payload: unknown) {
  for (const handle of mock.listeners.get(event) ?? []) handle(payload);
}

function native(sessionId: string, at: number, method: string, params: unknown) {
  const envelope = {
    cutexSessionId: sessionId, receivedAt: stamp(at), source: "app_server", correlation: {},
    native: { kind: "notification", message: { method, params } },
  } as EventEnvelope;
  emit("hostEvent", { hostId, epoch, envelope });
}

function reply(at: number, text: string, sessionId = alpha) {
  native(sessionId, at, "item/completed", { item: { type: "agentMessage", id: "reply", text } });
}

const frames: FrameRequestCallback[] = [];
function drawFrame() {
  for (const draw of frames.splice(0)) draw(0);
}

let useApp: typeof import("../src/renderer/src/store")["useApp"];
let beginResume: typeof import("../src/renderer/src/lib/resumeGate")["beginResumeForTest"];
const preview = (id = alpha) => useApp.getState().activity[id];

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  frames.length = 0;
  mock.listeners.clear();
  mock.hosts.mockResolvedValue(hosts);
  mock.daemonState.mockResolvedValue(daemon);
  mock.sidebar.mockReset().mockResolvedValue(snapshot("first snapshot", 5));
  mock.revertHistory.mockClear();
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("document", { hasFocus: () => false });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  ({ useApp } = await import("../src/renderer/src/store"));
  ({ beginResumeForTest: beginResume } = await import("../src/renderer/src/lib/resumeGate"));
  useApp.getState().init();
  await vi.waitFor(() => expect(preview()?.text).toBe("first snapshot"));
}, 60_000);

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function resync(text: string, at: number) {
  mock.sidebar.mockResolvedValue(snapshot(text, at));
  emit("hostResync", { hostId, epoch, reason: "cursor_expired" });
  await vi.waitFor(() => expect(preview()).toMatchObject({ text, at }));
}

describe("sidebar activity after a suspended animation frame", () => {
  it("keeps the recovery snapshot when the older reply batch drains after the first frame", async () => {
    reply(10, "queued earlier reply");
    expect(preview()?.text).toBe("first snapshot");
    await resync("new recovery snapshot", 20);

    beginResume();
    drawFrame();
    expect(preview()).toMatchObject({ text: "new recovery snapshot", at: 20 });
    drawFrame();
    expect(preview()).toMatchObject({ text: "new recovery snapshot", at: 20 });
  });

  it("starts a newer tool preview from the recovered message while the previous batch is still queued", async () => {
    reply(10, "old message");
    await resync("recovered message", 20);
    native(alpha, 30, "item/started", { item: { type: "commandExecution", id: "command", command: "verify" } });
    drawFrame();
    expect(preview()).toMatchObject({
      kind: "tool", text: "$ verify", at: 30,
      message: { kind: "output", text: "recovered message", at: 20 },
    });
  });

  it("merges consecutive deltas when the recovery snapshot predates the pending stream", async () => {
    native(alpha, 30, "item/agentMessage/delta", { itemId: "stream", delta: "current " });
    await resync("older recovery snapshot", 20);
    native(alpha, 31, "item/agentMessage/delta", { itemId: "stream", delta: "reply" });
    expect(preview()?.text).toBe("older recovery snapshot");
    drawFrame();
    expect(preview()).toMatchObject({ text: "current reply", at: 31, itemId: "stream" });
  });

  it("drops the reverted reply from the queue and covers its timestamp in a later snapshot", async () => {
    reply(10, "reply that was reverted");
    reply(11, "unrelated pending reply", beta);
    mock.sidebar.mockResolvedValue(snapshot("reply that was reverted", 10));
    await useApp.getState().revertTo(alpha, "removed-turn");
    expect(mock.revertHistory).toHaveBeenCalledOnce();
    expect(preview()).toMatchObject({ kind: "output", text: "", at: 10 });

    drawFrame();
    expect(preview()).toMatchObject({ kind: "output", text: "", at: 10 });
    expect(preview(beta)).toMatchObject({ text: "unrelated pending reply", at: 11 });
    await resync("reply after the revert", 30);
  });
});
