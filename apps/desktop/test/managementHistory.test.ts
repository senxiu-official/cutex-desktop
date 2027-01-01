import { describe, expect, it } from "vitest";
import { approvalOfTool } from "../src/renderer/src/lib/approvals";
import { managementHistory } from "../src/renderer/src/lib/managementHistory";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { isFailed, workToolStatus } from "../src/renderer/src/lib/workGroups";

const id = "cutex.12345678-1234-4234-8234-123456789abc";
const action = "fixture-action";
const receipt = { targetSessionId: id, actionId: action };

const call = (tool: string, args: object, reply: unknown, over: Partial<RawItem> = {}): RawItem => ({
  id: "fixture", type: "mcpToolCall", server: "cutex", tool, arguments: JSON.stringify(args), status: "completed",
  result: { structuredContent: null, isError: false, content: [{ type: "text", text: JSON.stringify(reply) }] },
  ...over,
});

describe("member settings history", () => {
  const args = { target: "Kimi", action_id: action, model: "fixture-model", scope: "PRIVATE_SCOPE" };
  const settings = (reply: unknown, over?: Partial<RawItem>) => call("member_settings", args, reply, over);

  it("keeps a confirmed runtime change when the responsibilities write was refused", () => {
    const item = settings({ ...receipt, ok: true, state: "applied", scopeState: "refused", scopeCode: "future_scope_refusal",
      effectiveWhen: "nextTurn", scopeDetail: "PRIVATE_SCOPE approval_required apr-12345678",
      ultrafastPolicy: { policy: "always", source: "project", applied: true } as const });
    expect(managementHistory(item)).toMatchObject({ target: id, status: "completed", lines: [
      { label: "taskrow.memberChange.runtime", key: "taskrow.memberChange.applied" },
      { key: "composer.settings.nextTurn" },
      { label: "taskrow.memberChange.scope", key: "taskrow.memberChange.refused", code: "future_scope_refusal" },
    ], ultrafast: { applied: true } });
    expect(workToolStatus(item)).toBe("completed");
    expect(isFailed(item)).toBe(false);
    expect(approvalOfTool(item)).toBeNull();
    expect(JSON.stringify(managementHistory(item))).not.toContain("PRIVATE");
  });

  it("keeps pending and unknown unconfirmed across the MCP wrapper and adapted status", () => {
    const pending = settings({ ...receipt, ok: true, state: "pending", code: "member_settings_outcome_pending" });
    const unknown = settings({ ...receipt, ok: false, state: "unknown", code: "member_settings_outcome_unknown" }, { status: "failed" });
    expect(managementHistory(pending)?.lines?.[0]?.key).toBe("taskrow.memberChange.pending");
    for (const item of [pending, unknown, { ...unknown, truncated: true },
      settings({ ok: false, code: "member_settings_outcome_unknown" }), settings({ ...receipt, ok: true, state: "applied" })]) {
      expect(workToolStatus(item)).toBe("unknown");
      expect(isFailed(item)).toBe(false);
    }
  });

  it("handles standalone responsibilities and requires matching, observed results", () => {
    const scope = call("member_settings", { target: "Kimi", scope: null }, { ...receipt, ok: true, state: "unchanged" });
    expect(managementHistory(scope)).toMatchObject({
      status: "completed", title: "taskrow.memberChange.scopeRequest",
      lines: [{ label: "taskrow.memberChange.scope", key: "taskrow.memberChange.unchanged" }],
    });
    const applied = { ...receipt, ok: true, state: "applied", scopeState: "applied" };
    for (const item of [
      settings({ ...applied, actionId: "other" }), settings({ ...applied, targetSessionId: "invalid" }),
      settings(applied, { error: { message: "PRIVATE" } }), settings(applied, { truncated: true }), settings(null),
    ]) expect(managementHistory(item)?.status).toBe("unknown");
    expect(managementHistory(settings({ ok: false, code: "invalid_arguments" }))?.status).toBe("refused");
    const named = call("member_settings", { target: "Kimi (review)", model: "fixture" }, { ...receipt, ok: true, state: "applied" });
    expect(managementHistory(named)).toMatchObject({ target: id, status: "completed" });
  });
});

describe("ordinary member runtime history", () => {
  const args = { cutex_session_id: id, project_id: "fixture", action_id: action, change: "restart" };
  const response = (outcome: unknown) => ({ schema: "cutex/agent-management/v1", action_id: action, outcome });
  const runtime = (outcome: unknown, over?: Partial<RawItem>) => call("member_runtime", args, response(outcome), over);
  const lifecycle = {
    kind: "lifecycle", agent: { cutex_session_id: id, spec: { profile: "PRIVATE_PROFILE" } },
    observation: { cutex_session_id: id, active: true, cwd: "PRIVATE_CWD", account: "PRIVATE_ACCOUNT" },
  };
  const receipt = { schema: "cutex/agent-management-receipt/v1", action_id: action, project_id: "fixture", operation: "restart", result: lifecycle };
  const complete = (over = {}) => ({ status: "complete", receipt: { ...receipt, ...over } });

  it("requires an exact lifecycle receipt and retains only its public operation and target", () => {
    const item = runtime(complete());
    expect(managementHistory(item)).toMatchObject({ kind: "memberRuntime", status: "completed", target: id, lines: [{ key: "taskrow.memberRun.restart" }] });
    expect(workToolStatus(item)).toBe("completed");
    expect(JSON.stringify(managementHistory(item))).not.toContain("PRIVATE");
    for (const invalid of [
      runtime(complete({ action_id: "other" })), runtime(complete({ operation: "offline" })),
      runtime(complete({ project_id: "other" })), runtime(complete({ result: { ...lifecycle, observation: { cutex_session_id: id, active: false } } })),
      runtime(complete(), { truncated: true }), runtime(complete(), { error: { message: "PRIVATE_ERROR" } }),
      runtime(complete(), { server: "other" }), runtime(null),
    ]) expect(managementHistory(invalid)?.status === "completed").toBe(false);
    const dynamic = { ...item, type: "dynamicToolCall", namespace: "claude", tool: "mcp__cutex__member_runtime",
      contentItems: [{ type: "inputText", text: JSON.stringify(response(complete())) }] };
    expect(managementHistory(dynamic)?.status).toBe("completed");
    expect(managementHistory({ ...dynamic, namespace: "other" })).toBeNull();
  });

  it("keeps a refusal, unconfirmed transmission, owner action and approval distinct", () => {
    const refused = runtime({ status: "no_write", code: "future_runtime_refusal", detail: "PRIVATE approval_required apr-12345678" });
    const uncertain = runtime({ status: "response_uncertain", code: "response_uncertain", detail: "PRIVATE" }, { status: "failed" });
    const owner = runtime({ status: "owner_action_required", failure: { code: "runtime.restore_required", detail: "PRIVATE approval_required apr-12345678" } }, { status: "failed" });
    const approval = runtime({ status: "no_write", code: "approval_required", detail: "PRIVATE (approval_id apr-12345678)" });
    expect(managementHistory(refused)).toMatchObject({ status: "refused", code: "future_runtime_refusal" });
    expect(managementHistory(uncertain)?.status).toBe("unknown");
    expect(managementHistory(owner)).toMatchObject({ status: "ownerActionRequired", code: "runtime.restore_required" });
    expect(managementHistory(approval)?.status).toBe("approvalRequired");
    expect(workToolStatus(refused)).toBe("failed");
    expect(workToolStatus(owner)).toBe("ownerActionRequired");
    expect(isFailed(owner)).toBe(false);
    expect(approvalOfTool(owner)).toBeNull();
    expect(approvalOfTool(refused)).toBeNull();
    expect(approvalOfTool(approval)).toEqual({ approvalId: "apr-12345678", code: "approval_required", summary: null });
    expect(JSON.stringify([refused, uncertain, owner, approval].map(managementHistory))).not.toContain("PRIVATE");
    expect(managementHistory(runtime({ status: "no_write", code: "PRIVATE/unsafe" }))?.code).toBeNull();
  });
});

describe("single memo history", () => {
  const pin = { ok: true, pinId: "pin-synthetic", kind: "decide", title: "Plan the next milestone", state: "open", key: "milestone", created: true };
  const memo = (args: object, reply: unknown, over?: Partial<RawItem>) => call("owner_pin", args, reply, over);
  const dropped = { ...pin, state: "dropped", created: false };

  it("retains the kind and exact state from a create and a subsequent withdrawal by key", () => {
    const open = memo({ key: "milestone", title: pin.title, kind: "decide", detail: "PRIVATE_ARGS" }, pin);
    expect(managementHistory(open)?.pin).toMatchObject({ state: "open", kind: "decide", action: "pinned" });
    const resolved = memo({ key: " milestone ", state: "dropped", note: "PRIVATE_NOTE" }, dropped);
    expect(managementHistory(resolved)?.pin).toMatchObject({ pinId: pin.pinId, state: "dropped", kind: "decide", action: "resolved" });
    expect(managementHistory(resolved)?.lines).toEqual([{ key: "bookmarks.memo.state.dropped" }]);
    expect(JSON.stringify(managementHistory(resolved))).not.toContain("PRIVATE");
    expect(managementHistory(memo({ pin_id: pin.pinId, state: "done" }, { ...dropped, state: "done", kind: "note" }))?.pin?.kind).toBe("note");
  });

  it("separates no_write from unknown and rejects missing or contradictory receipt fields", () => {
    const refused = memo({}, { ok: false, status: "no_write", code: "not_allowed", detail: "PRIVATE approval_required apr-12345678" }, { status: "failed" });
    const timeout = memo({}, { ok: false, status: "response_uncertain", code: "outcome_unknown", detail: "PRIVATE" }, { status: "failed" });
    expect(managementHistory(refused)).toMatchObject({ status: "refused", code: "not_allowed" });
    expect(workToolStatus(refused)).toBe("failed");
    expect(approvalOfTool(refused)).toBeNull();
    expect(workToolStatus(timeout)).toBe("unknown");
    expect(isFailed(timeout)).toBe(false);
    for (const item of [
      timeout, memo({}, pin, { truncated: true }), memo({}, { ok: true, pinId: pin.pinId }),
      memo({ pin_id: "pin-other" }, pin), memo({ key: "different", state: "dropped" }, dropped),
      memo({ state: "done" }, dropped), memo({}, { ...dropped, created: true }), memo({}, null, { error: { message: "PRIVATE" } }),
    ]) expect(managementHistory(item)).toMatchObject({ status: "unknown" });
    expect(managementHistory(memo({}, {}, { tool: "owner_pins" }))).toBeNull();
  });
});
