import { afterEach, describe, expect, it, vi } from "vitest";
import type { CutexClient } from "@cutex-desktop/cutex-client";
import { accountCleanup } from "../src/main/accountCleanup";
import { ACCOUNT_CLEANUP_FEATURE, type CleanupPreview, type CleanupReply, type CleanupRequest } from "../src/shared/accountCleanup";
import { accountCleanupFlow, supportsAccountCleanup, type CleanupView } from "../src/renderer/src/lib/accountCleanup";
import { fireHostReset } from "../src/renderer/src/lib/hostSwitch";
import { RESTRICTED_FEATURE } from "../src/shared/users";

const profileId = "account-id";
const requestId = "reviewed-request";
const confirmation = "DELETE ACCOUNT";
const planToken = "a".repeat(64);
const member = { sessionId: "a", name: "Ada", actions: ["interruptTurn", "takeOffline"], activeSideChats: [], blocker: null, state: "running", visible: true };
const preview: CleanupPreview = { kind: "preview", ready: true, planToken, confirmation,
  plan: { profileId, profileName: "Alpha", members: [member], delegations: [], projectGrants: [], assistantGrants: [], resetCreditSchedule: null,
    settings: { clearDefaultProfile: true, clearQuickChatDefault: false, clearLastQuickRunProfile: false, removeNewSessionDefaults: false,
      clearQuickRunDirectories: [], clearsActiveAccount: true, activeAccountFallbackId: "other" } } };
const execute = { action: "execute", profileId, requestId, planToken, confirmation } as const;
function client(body: object, status = 200) {
  return { fetchRaw: vi.fn(async () => Response.json(body, { status })), url: vi.fn(() => "http://mock-only"), headers: vi.fn(() => ({})) } as unknown as CutexClient;
}
describe("account cleanup bridge", () => {
  it("keeps the old route if unsupported and recognizes both feature forms", () => {
    expect(supportsAccountCleanup(new Set(["profile-delete"]))).toBe(false);
    for (const f of [ACCOUNT_CLEANUP_FEATURE, "profileAccountCleanup"]) {
      expect(supportsAccountCleanup(new Set([f]))).toBe(true);
      expect(supportsAccountCleanup(new Set([f, RESTRICTED_FEATURE]))).toBe(false);
    }
  });
  it("previews only the stable profile ID and forwards only fields from the reviewed command", async () => {
    const c = client({ ...preview, contractVersion: 1 });
    expect(await accountCleanup(c, { action: "preview", profileId })).toMatchObject(preview);
    expect(c.url).toHaveBeenCalledWith("/v2/sessions/archive-batch/account-cleanup", { profileId });
    const run = client({ requestId, profileId, status: "completed", steps: [{ action: "deleteAccount" }] });
    await accountCleanup(run, { ...execute, extra: "ignored" } as CleanupRequest);
    expect(run.fetchRaw).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ method: "POST", body: JSON.stringify(execute) }), { retryable: false });
    const cancel = client({ requestId, status: "cancellationRequested" }, 202);
    expect(await accountCleanup(cancel, { action: "cancel", requestId })).toEqual({ kind: "cancelledRequest" });
    expect(cancel.fetchRaw).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: JSON.stringify({ action: "cancel", requestId }) }), { retryable: false });
  });
  it("never sends malformed input or accepts a different account's plan", async () => {
    const c = client({ ...preview, contractVersion: 1 });
    for (const change of [{ action: "unknown" }, { profileId: "a&requestId=x" }, { requestId: "" }, { confirmation: "yes" }, { planToken: "missing" }]) {
      expect(await accountCleanup(c, { ...execute, ...change } as CleanupRequest)).toMatchObject({ kind: "error" });
    }
    expect(c.fetchRaw).not.toHaveBeenCalled();
    expect(await accountCleanup(c, { action: "preview", profileId: "other" })).toMatchObject({ kind: "error" });
  });
  it("retains a readable plan when review persistence fails or members block it", async () => {
    for (const fields of [{ planToken: null, previewError: { code: "account_cleanup_review_unavailable" } },
      { plan: { ...preview.plan, members: [{ ...member, blocker: "unknown_block" }] } }]) {
      const reply = await accountCleanup(client({ ...preview, contractVersion: 1, ...fields }), { action: "preview", profileId });
      expect(reply).toMatchObject({ kind: "preview", ready: false, ...fields });
    }
  });
  it("accepts admission without steps and a later interrupted receipt with pause-release details", async () => {
    const lookup = { action: "receipt", requestId } as const;
    expect(await accountCleanup(client({ requestId, status: "running" }, 202), lookup)).toMatchObject({ kind: "receipt", steps: [] });
    const row = { requestId, profileId, status: "interrupted", steps: [{ sessionId: "a", action: "releaseTemporaryPauses", inputQueueResumed: true }] };
    expect(await accountCleanup(client(row, 409), lookup)).toMatchObject({ kind: "receipt", ...row });
  });
  it("allows a fresh review on explicit capacity rejection and keeps ambiguous outcomes tied to the original ID", async () => {
    for (const [status, code, outcomeUnknown] of [[503, "idempotency_capacity_exceeded", false], [409, "request_outcome_unknown", true],
      [503, "event_persistence_unavailable", true]] as const) {
      expect(await accountCleanup(client({ error: { code } }, status), execute)).toMatchObject({ kind: "error", error: { code, outcomeUnknown } });
    }
  });
  it("requires an explicit HTTP 404 to confirm that the host has no receipt", async () => {
    for (const status of [404, 503]) {
      const c = client({ error: { code: "request_not_found" } }, status);
      expect(await accountCleanup(c, { action: "receipt", requestId })).toMatchObject({
        kind: "error", error: { code: "request_not_found", outcomeUnknown: status !== 404 },
      });
    }
  });
  it.each([404, 409, 503])("keeps all partial steps on HTTP %s", async (http) => {
    const row = { requestId, profileId, status: "failed", error: { code: "future_code", message: "original" },
      currentStep: { kind: "projectAccess", projectId: "abc" }, steps: [{ action: "interruptTurn", outcome: "alreadyFinished" }, { action: "takeOffline" }] };
    const c = client(row, http);
    expect(await accountCleanup(c, { action: "receipt", requestId })).toMatchObject({ kind: "receipt", ...row });
    expect(c.url).toHaveBeenCalledWith("/v2/sessions/archive-batch/account-cleanup", { requestId });
    expect(await accountCleanup(client(row, http), { action: "receipt", requestId: "different" })).toMatchObject({ kind: "error" });
  });
});

const flows: ReturnType<typeof accountCleanupFlow>[] = [];
function fixture(impl: (request: CleanupRequest) => Promise<CleanupReply>) {
  vi.useFakeTimers();
  const call = vi.fn(impl);
  let view: CleanupView = { phase: "loading" };
  const flow = accountCleanupFlow("host", String(flows.length) + profileId, async (request) => {
    const r = await call(request);
    return r.kind === "preview" && request.action === "preview" ? { ...r, plan: { ...r.plan, profileId: request.profileId } } : r;
  }, (s) => { view = s; });
  flows.push(flow);
  flow.read();
  return { flow, call, state: () => view };
}
afterEach(() => { for (const f of flows) f.dispose(); vi.useRealTimers(); });
describe("reviewed deletion lifecycle", () => {
  it("never executes a blocked plan", async () => {
    const { flow, call } = fixture(async () => ({ ...preview, ready: false }));
    await vi.advanceTimersByTimeAsync(0);
    flow.execute();
    expect(call).toHaveBeenCalledTimes(1);
  });
  it("polls before the POST ends, cancels by the same ID and ignores late completion", async () => {
    let resolve!: (r: CleanupReply) => void;
    let cancelled = false;
    const { flow, state, call } = fixture(async (r) => {
      if (r.action === "preview") return preview;
      if (r.action === "execute") return new Promise((done) => { resolve = done; });
      if (r.action === "cancel") { cancelled = true; return { kind: "cancelledRequest" }; }
      return { kind: "receipt", requestId: r.requestId, status: cancelled ? "cancelled" : "running", steps: [{ action: "interruptTurn" }] };
    });
    await vi.advanceTimersByTimeAsync(0);
    flow.execute(); flow.execute();
    await vi.advanceTimersByTimeAsync(360);
    expect(state().receipt?.steps).toHaveLength(1);
    const id = state().requestId!;
    await flow.cancel();
    expect(state().phase).toBe("running");
    await vi.advanceTimersByTimeAsync(800);
    expect(state().phase).toBe("cancelled");
    resolve({ kind: "receipt", requestId: id, status: "completed", steps: [] });
    await vi.advanceTimersByTimeAsync(2500);
    expect(state().phase).toBe("cancelled");
    expect(call.mock.calls.map(([r]) => r.action)).toEqual(["preview", "execute", "receipt", "cancel", "receipt"]);
    expect(call.mock.calls.slice(1).every(([r]) => "requestId" in r && r.requestId === id)).toBe(true);
  });
  it("requires a new preview, confirmation and ID after failure", async () => {
    const { flow, call, state } = fixture(async (r) => r.action === "preview" ? preview :
      { kind: "receipt", requestId: r.requestId, status: "failed", error: { code: "account_cleanup_plan_changed" }, steps: [{ action: "archive" }] });
    await vi.advanceTimersByTimeAsync(0);
    flow.execute();
    await vi.advanceTimersByTimeAsync(0);
    expect(state()).toMatchObject({ phase: "failed", receipt: { steps: [{ action: "archive" }] } });
    const first = state().requestId;
    flow.read();
    await vi.advanceTimersByTimeAsync(0);
    expect(call.mock.calls.map(([r]) => r.action)).toEqual(["preview", "execute", "preview"]);
    flow.execute();
    expect(state().requestId).not.toBe(first);
  });
  it("requires a fresh missing receipt after 120 seconds, then a new preview and confirmation", async () => {
    const { flow, state, call } = fixture(async (r) => {
      if (r.action === "preview") return preview;
      if (r.action === "execute") throw Error("offline");
      return { kind: "error", error: { code: "request_not_found" } };
    });
    await vi.advanceTimersByTimeAsync(0);
    flow.execute();
    const id = state().requestId;
    await vi.advanceTimersByTimeAsync(119999);
    expect(state().phase).toBe("unknown");
    expect(state().canRepreview).toBeFalsy();
    flow.repreview();
    expect(call.mock.calls.filter(([r]) => r.action === "preview")).toHaveLength(1);
    const before = call.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);
    expect(call.mock.calls).toHaveLength(before + 1);
    expect(call).toHaveBeenLastCalledWith({ action: "receipt", requestId: id });
    expect(state().canRepreview).toBe(true);
    flow.repreview();
    await vi.advanceTimersByTimeAsync(0);
    expect(state().phase).toBe("preview");
    expect(call.mock.calls.filter(([r]) => r.action === "execute")).toHaveLength(1);
    flow.execute();
    expect(state().requestId).not.toBe(id);
  });
  it("keeps the original deadline across reopening and denies re-preview on a transport error or a later receipt", async () => {
    let online = false;
    const { flow, state, call } = fixture(async (r) => {
      if (r.action === "preview") return preview;
      if (r.action === "execute") throw Error("offline");
      if (online) return { kind: "receipt", requestId: r.requestId, status: "completed", steps: [] };
      return { kind: "error", error: { code: "request_not_found", outcomeUnknown: Date.now() >= deadline } };
    });
    const deadline = Date.now() + 120000;
    await vi.advanceTimersByTimeAsync(0);
    flow.execute();
    const id = state().requestId;
    await vi.advanceTimersByTimeAsync(90000);
    flow.dispose();
    let reopened: CleanupView = { phase: "loading" };
    const again = accountCleanupFlow("host", String(flows.length - 1) + profileId, call, (v) => { reopened = v; });
    flows.push(again);
    again.read();
    await vi.advanceTimersByTimeAsync(32000);
    expect(call).toHaveBeenLastCalledWith({ action: "receipt", requestId: id });
    expect(reopened.phase).toBe("unknown");
    expect(reopened.canRepreview).toBeFalsy();
    again.repreview();
    online = true;
    again.read();
    await vi.advanceTimersByTimeAsync(0);
    expect(reopened.phase).toBe("completed");
    expect(call.mock.calls.filter(([r]) => r.action === "preview")).toHaveLength(1);
  });
  it("only reads the existing receipt after an uncertain transport failure and host reconnect", async () => {
    const { flow, call, state } = fixture(async (r) => {
      if (r.action === "preview") return preview;
      if (r.action === "execute") throw Error("offline");
      return { kind: "receipt", requestId: r.requestId, status: "completed", steps: [{ action: "deleteAccount" }] };
    });
    await vi.advanceTimersByTimeAsync(0);
    flow.execute();
    const id = state().requestId;
    fireHostReset("host");
    expect(state().phase).toBe("unknown");
    flow.read();
    await vi.advanceTimersByTimeAsync(1000);
    expect(call).toHaveBeenLastCalledWith({ action: "receipt", requestId: id });
    expect(state().phase).toBe("completed");
  });
});
