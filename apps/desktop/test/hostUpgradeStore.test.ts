// @vitest-environment jsdom
// 升级主机 store (modules/backend-upgrade/hostUpgradeStore): what a start's answer does to the watched record (review
// P1-1: only a definite 4xx refusal clears it; 5xx, gateway errors and request_id_conflict are looked up by the same
// request id, never sent again), the request-id lookup that needs two authoritative 404s (P2-5), an operation id the
// host lost (P2-3), and the revision fence that a reconnect or a new host process resets (P1-2).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HostUpgradeView } from "../src/shared/hostUpgrade";
import { readHostUpgrade } from "../src/shared/hostUpgrade";

const daemon = {
  hostUpgrade: vi.fn(),
  hostUpgradeStart: vi.fn(),
  hostUpgradeOperation: vi.fn(),
  hostUpgradeCheck: vi.fn(),
  hostUpgradeCancel: vi.fn(),
};

vi.mock("../src/renderer/src/modules/app", () => ({ services: { daemonFor: () => daemon } }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { on: () => () => {} }, api: {} }));
vi.mock("../src/renderer/src/lib/hostSwitch", () => ({ onHostReset: () => () => {} }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostData: () => null }));

const store = await import("../src/renderer/src/modules/backend-upgrade/hostUpgradeStore");
const model = await import("../src/renderer/src/modules/backend-upgrade/hostUpgradeModel");

const HOST = "h1";
const START = { requestId: "desk-upg-req-0001", planId: "plan-1", expectedRelease: "r241" };
const view = (over: Record<string, unknown> = {}): HostUpgradeView =>
  readHostUpgrade({ contract: "host-upgrade/1", instanceId: "i-1", revision: 10, installed: { release: "r240" }, check: { state: "idle", at: "2026-12-28T10:00:00Z" }, target: { release: "r241" }, prepare: { state: "ready" }, signature: { state: "verified" }, space: { state: "ok" }, planId: "plan-1", ...over });

async function settle(ms = 200): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  store.resetHostUpgradeState(HOST);
  for (const f of Object.values(daemon)) f.mockReset();
  daemon.hostUpgrade.mockResolvedValue(view());
  daemon.hostUpgradeOperation.mockResolvedValue({ ok: false, error: { status: 404, code: "operation_not_found", message: "none" } });
});

afterEach(() => {
  store.resetHostUpgradeState(HOST);
  vi.useRealTimers();
});

describe("start outcomes", () => {
  it("a 500 after the host may have accepted: looked up by the same request id, the record kept", async () => {
    daemon.hostUpgradeStart.mockResolvedValue({ ok: false, error: { status: 500, code: "internal", message: "boom" } });
    const out = await store.startHostUpgrade(HOST, START);
    expect(out).toMatchObject({ ok: false, uncertain: true });
    expect(model.readWatched(HOST)).toMatchObject({ requestId: START.requestId, operationId: null });
    expect(store.hostUpgradeState(HOST).lookup).toBe("looking");
    await settle();
    expect(daemon.hostUpgradeOperation).toHaveBeenCalledWith({ requestId: START.requestId });
    // Never sent again.
    expect(daemon.hostUpgradeStart).toHaveBeenCalledTimes(1);
  });

  it("request_id_conflict and a gateway error are not refusals either", async () => {
    for (const error of [{ status: 409, code: "request_id_conflict", message: "" }, { status: 503, code: "http_503", message: "" }]) {
      localStorage.clear();
      store.resetHostUpgradeState(HOST);
      daemon.hostUpgradeStart.mockResolvedValueOnce({ ok: false, error });
      expect(await store.startHostUpgrade(HOST, START)).toMatchObject({ uncertain: true });
      expect(model.readWatched(HOST)?.requestId).toBe(START.requestId);
    }
  });

  it("a definite 4xx refusal clears the record (nothing started)", async () => {
    daemon.hostUpgradeStart.mockResolvedValue({ ok: false, error: { status: 409, code: "plan_changed", message: "" } });
    expect(await store.startHostUpgrade(HOST, START)).toMatchObject({ ok: false, uncertain: false });
    expect(model.readWatched(HOST)).toBeNull();
  });

  it("operation_active naming the running operation: follows that one", async () => {
    daemon.hostUpgradeStart.mockResolvedValue({ ok: false, error: { status: 409, code: "operation_active", message: "", operationId: "op-running" } });
    await store.startHostUpgrade(HOST, START);
    expect(model.readWatched(HOST)?.operationId).toBe("op-running");
  });

  it("a transport error is looked up too", async () => {
    daemon.hostUpgradeStart.mockRejectedValue(new Error("socket hang up"));
    expect(await store.startHostUpgrade(HOST, START)).toMatchObject({ uncertain: true });
    expect(model.readWatched(HOST)?.requestId).toBe(START.requestId);
  });
});

describe("lookups", () => {
  it("not received only after a second authoritative 404 some seconds later", async () => {
    daemon.hostUpgradeStart.mockRejectedValue(new Error("socket hang up"));
    await store.startHostUpgrade(HOST, START);
    await settle();
    expect(store.hostUpgradeState(HOST).lookup).toBe("looking");
    await settle(store.HOST_UPGRADE_POLL_MS + 200);
    expect(daemon.hostUpgradeOperation.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(store.hostUpgradeState(HOST).lookup).toBe("notFound");
  });

  it("202 operation_pending: still looking (no error, backoff), then the operation", async () => {
    daemon.hostUpgradeOperation.mockResolvedValue({ ok: false, error: { status: 202, code: "operation_pending", message: "pending" } });
    daemon.hostUpgradeStart.mockRejectedValue(new Error("socket hang up"));
    await store.startHostUpgrade(HOST, START);
    await settle();
    expect(store.hostUpgradeState(HOST)).toMatchObject({ lookup: "pending", lookupError: null, failures: 1 });
    await settle(store.HOST_UPGRADE_POLL_MS * 4);
    expect(store.hostUpgradeState(HOST).lookup).toBe("pending");
    expect(store.hostUpgradeState(HOST).failures).toBeGreaterThan(1);
    daemon.hostUpgradeOperation.mockResolvedValue({ ok: true, value: { operationId: "op-p", requestId: START.requestId, phase: "waitingIdle", revision: 1, blockers: [], cancellable: true, result: null, error: null, failedStep: null, nextStep: null, fromRelease: "r240", toRelease: "r241", startedAt: null, finishedAt: null } });
    await settle(store.HOST_UPGRADE_BACKOFF_MAX_MS + 500);
    expect(store.hostUpgradeState(HOST)).toMatchObject({ lookup: "idle", failures: 0 });
    expect(model.readWatched(HOST)?.operationId).toBe("op-p");
    expect(daemon.hostUpgradeStart).toHaveBeenCalledTimes(1);
  });

  it("a plain 404 stays unknown", async () => {
    daemon.hostUpgradeOperation.mockResolvedValue({ ok: false, error: { status: 404, code: "http_404", message: "" } });
    daemon.hostUpgradeStart.mockRejectedValue(new Error("socket hang up"));
    await store.startHostUpgrade(HOST, START);
    await settle(store.HOST_UPGRADE_POLL_MS * 3);
    expect(store.hostUpgradeState(HOST).lookup).toBe("failed");
  });

  it("an operation id the host no longer has: gone (no polling), never notFound", async () => {
    model.writeWatched(HOST, { requestId: START.requestId, operationId: "op-lost", planId: "plan-1", toRelease: "r241", at: 1 });
    store.resetHostUpgradeState(HOST);
    await store.loadHostUpgrade(HOST);
    expect(store.hostUpgradeState(HOST).lookup).toBe("gone");
    const calls = daemon.hostUpgradeOperation.mock.calls.length;
    await settle(store.HOST_UPGRADE_POLL_MS * 3);
    expect(daemon.hostUpgradeOperation.mock.calls.length).toBe(calls);
  });
});

describe("folding an unknown outcome", () => {
  it("keeps the record and goes on looking up with backoff; no new start until a result", async () => {
    daemon.hostUpgradeOperation.mockRejectedValue(new Error("ETIMEDOUT"));
    model.writeWatched(HOST, { requestId: START.requestId, operationId: "op-far", planId: "plan-1", toRelease: "r241", at: 1 });
    store.resetHostUpgradeState(HOST);
    await store.loadHostUpgrade(HOST);
    expect(store.hostUpgradeState(HOST).lookup).toBe("failed");
    store.parkWatched(HOST);
    expect(model.readWatched(HOST)).toMatchObject({ operationId: "op-far", parked: true });
    const v = store.hostUpgradeState(HOST).view!;
    expect(model.cardState(v, null, store.hostUpgradeState(HOST).watched, store.hostUpgradeState(HOST).lookup)).toBe("parked");
    // Backoff: 4 s, 8 s, 16 s, … up to a minute.
    expect(store.pollDelay({ failures: 0 })).toBe(4_000);
    expect(store.pollDelay({ failures: 1 })).toBe(8_000);
    expect(store.pollDelay({ failures: 9 })).toBe(store.HOST_UPGRADE_BACKOFF_MAX_MS);
    const before = daemon.hostUpgradeOperation.mock.calls.length;
    await settle(store.HOST_UPGRADE_BACKOFF_MAX_MS * 2);
    expect(daemon.hostUpgradeOperation.mock.calls.length).toBeGreaterThan(before);
    expect(daemon.hostUpgradeStart).not.toHaveBeenCalled();
    // The host answers: the operation shows and the fold ends.
    daemon.hostUpgradeOperation.mockResolvedValue({ ok: true, value: { operationId: "op-far", requestId: START.requestId, phase: "completed", revision: 3, blockers: [], cancellable: false, result: null, error: null, failedStep: null, nextStep: null, fromRelease: "r240", toRelease: "r241", startedAt: null, finishedAt: null } });
    store.lookUpAgain(HOST);
    await settle(300);
    const s = store.hostUpgradeState(HOST);
    expect(s.failures).toBe(0);
    expect(model.cardState(s.view!, model.shownOperation(s.view, s.watched, s.fetched), s.watched, s.lookup)).toBe("finished");
  });
});

describe("410 operation_expired and stale copies", () => {
  const expired = { ok: false, error: { status: 410, code: "operation_expired", message: "past retention" } };

  it("a folded start whose record expired: gone, no more lookups, 收起 clears it and the offer is back", async () => {
    daemon.hostUpgradeOperation.mockRejectedValue(new Error("ETIMEDOUT"));
    model.writeWatched(HOST, { requestId: START.requestId, operationId: "op-old", planId: "plan-1", toRelease: "r241", at: 1 });
    store.resetHostUpgradeState(HOST);
    await store.loadHostUpgrade(HOST);
    store.parkWatched(HOST);
    daemon.hostUpgradeOperation.mockResolvedValue(expired);
    store.lookUpAgain(HOST);
    await settle(300);
    let s = store.hostUpgradeState(HOST);
    expect(s.lookup).toBe("gone");
    expect(model.cardState(s.view!, null, s.watched, s.lookup)).toBe("gone");
    const calls = daemon.hostUpgradeOperation.mock.calls.length;
    await settle(store.HOST_UPGRADE_BACKOFF_MAX_MS * 2);
    expect(daemon.hostUpgradeOperation.mock.calls.length).toBe(calls);
    store.forgetWatched(HOST);
    s = store.hostUpgradeState(HOST);
    expect(model.readWatched(HOST)).toBeNull();
    expect(model.cardState(s.view!, model.shownOperation(s.view, s.watched, s.fetched), s.watched, s.lookup)).toBe("ready");
    expect(daemon.hostUpgradeStart).not.toHaveBeenCalled();
  });

  it("by request id too (never read as not received), and polling stops", async () => {
    daemon.hostUpgradeOperation.mockResolvedValue(expired);
    daemon.hostUpgradeStart.mockRejectedValue(new Error("socket hang up"));
    await store.startHostUpgrade(HOST, START);
    await settle();
    expect(store.hostUpgradeState(HOST).lookup).toBe("gone");
    const calls = daemon.hostUpgradeOperation.mock.calls.length;
    await settle(store.HOST_UPGRADE_BACKOFF_MAX_MS * 2);
    expect(daemon.hostUpgradeOperation.mock.calls.length).toBe(calls);
  });

  it("drops a separately read copy once the view lists the operation", async () => {
    model.writeWatched(HOST, { requestId: START.requestId, operationId: "op-1", planId: "plan-1", toRelease: "r241", at: 1 });
    store.resetHostUpgradeState(HOST);
    daemon.hostUpgradeOperation.mockResolvedValue({ ok: true, value: { operationId: "op-1", requestId: START.requestId, phase: "switching", revision: 99, blockers: [], cancellable: false, result: null, error: null, failedStep: null, nextStep: null, fromRelease: "r240", toRelease: "r241", startedAt: null, finishedAt: null } });
    await store.loadHostUpgrade(HOST);
    expect(store.hostUpgradeState(HOST).fetched?.revision).toBe(99);
    // A restarted host lists it with a lower revision: the view's copy wins.
    daemon.hostUpgrade.mockResolvedValueOnce(view({ instanceId: "i-2", revision: 1, operation: { operationId: "op-1", phase: "verifying", revision: 2 } }));
    await store.loadHostUpgrade(HOST);
    const s = store.hostUpgradeState(HOST);
    expect(s.fetched).toBeNull();
    expect(model.shownOperation(s.view, s.watched, s.fetched)?.phase).toBe("verifying");
  });

  it("a failure between two 404s starts the confirmation again", async () => {
    daemon.hostUpgradeStart.mockRejectedValue(new Error("socket hang up"));
    await store.startHostUpgrade(HOST, START);
    await settle();
    expect(store.hostUpgradeState(HOST).notFoundAt).not.toBeNull();
    daemon.hostUpgradeOperation.mockRejectedValueOnce(new Error("ETIMEDOUT"));
    store.lookUpAgain(HOST);
    await settle(300);
    expect(store.hostUpgradeState(HOST)).toMatchObject({ lookup: "failed", notFoundAt: null });
    // The next 404, even seconds later, is a first one again.
    await vi.advanceTimersByTimeAsync(store.NOT_FOUND_CONFIRM_MS + 100);
    store.lookUpAgain(HOST);
    await settle(300);
    expect(store.hostUpgradeState(HOST).lookup).toBe("looking");
  });
});

describe("revision fence", () => {
  it("drops an older view of the same process, takes it after a failed read or from a new instance", async () => {
    await store.loadHostUpgrade(HOST);
    expect(store.hostUpgradeState(HOST).view?.revision).toBe(10);
    daemon.hostUpgrade.mockResolvedValueOnce(view({ revision: 4 }));
    await store.loadHostUpgrade(HOST);
    expect(store.hostUpgradeState(HOST).view?.revision).toBe(10);
    // A restarted host (new instanceId) counts again.
    daemon.hostUpgrade.mockResolvedValueOnce(view({ revision: 2, instanceId: "i-2" }));
    await store.loadHostUpgrade(HOST);
    expect(store.hostUpgradeState(HOST).view?.revision).toBe(2);
    // The services restart: a failed read, then the old process's revision is not compared.
    daemon.hostUpgrade.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    await store.loadHostUpgrade(HOST);
    daemon.hostUpgrade.mockResolvedValueOnce(view({ revision: 1, instanceId: "i-2" }));
    await store.loadHostUpgrade(HOST);
    expect(store.hostUpgradeState(HOST).view?.revision).toBe(1);
  });
});
