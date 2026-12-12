import { beforeEach, describe, expect, it, vi } from "vitest";

const api = { acpRuntime: vi.fn(), repinAcpRuntime: vi.fn() };
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: () => api }));
const { previewAcpRepin, runAcpRepin, useAcpRepinStore, acpRepinRunning } = await import("../src/renderer/src/lib/acpRepinStore");

const view = (id: string, o: Record<string, unknown> = {}) => ({
  cutexSessionId: id, flavor: "kimi", current: { release: "kimi-r2", missing: false },
  selected: { release: "kimi-r3", approvalChanges: ["kimi_full_access_requests_approval"] }, previous: null,
  selectedError: null, upgradeAvailable: true, pending: null, ...o,
});

beforeEach(() => { api.acpRuntime.mockReset(); api.repinAcpRuntime.mockReset(); });

describe("ACP runtime batch upgrade (r329 acp-runtime-repin)", () => {
  it("offers only agents cutex can upgrade now and collects their approval changes", async () => {
    api.acpRuntime.mockImplementation(async (id: string) => {
      if (id === "c") throw new Error("409 acp_repin_refused: archived");
      return id === "b" ? view(id, { upgradeAvailable: false }) : id === "d" ? view(id, { pending: { requestId: "x", release: "kimi-r3", requestedAt: "", state: "waitingForIdle", reason: null } }) : view(id);
    });
    const p = await previewAcpRepin("h", ["a", "b", "c", "d"]);
    expect(p.targets).toEqual([{ sessionId: "a", release: "kimi-r3" }]);
    expect(p.approvalChanges).toEqual(["kimi_full_access_requests_approval"]);
    expect(p.unreadable).toEqual([{ sessionId: "c", code: "acp_repin_refused" }]);
  });

  it("moves each agent with its own request id, keeps raw refusal codes, and is idle afterwards", async () => {
    api.repinAcpRuntime.mockImplementation(async (id: string, target: string, requestId: string) => {
      expect(requestId).toBeTruthy();
      if (id === "b") return { ok: false, error: { code: "acp_repin_failed_rolled_back", message: "" } };
      return { ok: true, done: { result: { outcome: id === "a" ? "applied" : "deferred", previous: "kimi-r2", target }, runtime: view(id) } };
    });
    const r = await runAcpRepin("h", "kimi", [{ sessionId: "a", release: "kimi-r3" }, { sessionId: "b", release: "kimi-r3" }, { sessionId: "c", release: "kimi-r3" }]);
    expect(r.moved).toEqual([{ sessionId: "a", from: "kimi-r2", to: "kimi-r3", outcome: "applied" }, { sessionId: "c", from: "kimi-r2", to: "kimi-r3", outcome: "deferred" }]);
    expect(r.failed).toEqual([{ sessionId: "b", code: "acp_repin_failed_rolled_back" }]);
    expect(acpRepinRunning(useAcpRepinStore.getState(), "h", "kimi")).toBe(false);
  });
});

describe("following deferred moves", () => {
  it("polls while a page is open until each settles, then reports once with cutex's codes", async () => {
    vi.useFakeTimers();
    const { trackAcpRepin, acpRepinPageOpen, ACP_REPIN_POLL_MS } = await import("../src/renderer/src/lib/acpRepinStore");
    const close = acpRepinPageOpen();
    let round = 0;
    api.acpRuntime.mockImplementation(async (id: string) => round < 2
      ? view(id, { pending: { requestId: "r", release: "kimi-r3", requestedAt: "", state: "waitingForIdle", reason: null } })
      : id === "a" ? view(id, { current: { release: "kimi-r3", missing: false } })
      : view(id, { pending: { requestId: "r", release: "kimi-r3", requestedAt: "", state: "failed", reason: null, error: { code: "acp_repin_failed_rolled_back", rollbackCode: null, causeCode: "adapter_start_failed" } } }));
    const settled = vi.fn();
    trackAcpRepin("h", [
      { sessionId: "a", from: "kimi-r2", to: "kimi-r3", outcome: "deferred" },
      { sessionId: "b", from: "kimi-r2", to: "kimi-r3", outcome: "deferred" },
      { sessionId: "c", from: "kimi-r2", to: "kimi-r3", outcome: "applied" },
    ], settled, 0);
    for (round = 0; round < 3; round++) await vi.advanceTimersByTimeAsync(ACP_REPIN_POLL_MS);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled.mock.calls[0]![0]).toEqual({ done: ["a"], failed: [{ sessionId: "b", code: "acp_repin_failed_rolled_back", rollbackCode: null, causeCode: "adapter_start_failed" }] });
    expect(api.acpRuntime).not.toHaveBeenCalledWith("c");
    const calls = api.acpRuntime.mock.calls.length;
    await vi.advanceTimersByTimeAsync(ACP_REPIN_POLL_MS * 3);
    expect(api.acpRuntime.mock.calls.length).toBe(calls);
    close();
    vi.useRealTimers();
  });

  it("does not poll while no page is open and the toast has gone", async () => {
    vi.useFakeTimers();
    const { trackAcpRepin, ACP_REPIN_POLL_MS } = await import("../src/renderer/src/lib/acpRepinStore");
    const stop = trackAcpRepin("h", [{ sessionId: "a", from: "kimi-r2", to: "kimi-r3", outcome: "deferred" }], vi.fn(), 0);
    await vi.advanceTimersByTimeAsync(ACP_REPIN_POLL_MS * 3);
    expect(api.acpRuntime).not.toHaveBeenCalled();
    stop();
    vi.useRealTimers();
  });
});
