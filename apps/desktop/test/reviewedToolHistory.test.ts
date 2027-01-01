import { describe, expect, it } from "vitest";
import { approvalOfTool } from "../src/renderer/src/lib/approvals";
import { reviewedToolHistory } from "../src/renderer/src/lib/reviewedToolHistory";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { isFailed, workGroupOutcome, workToolStatus } from "../src/renderer/src/lib/workGroups";

function call(tool: string, args: unknown, receipt: unknown, over: Partial<RawItem> = {}): RawItem {
  return { id: "fixture", type: "mcpToolCall", server: "cutex", tool, status: "completed", arguments: JSON.stringify(args),
    result: { content: [{ type: "text", text: JSON.stringify(receipt) }], structuredContent: null, isError: false }, ...over };
}

describe("PA file write check history", () => {
  const tool = "pa_file_write_check";
  const blocked = (reason: string) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });

  it("recognizes the unwrapped check, denial and exact historical owner decision", () => {
    const plain = call(tool, { cwd: "/PRIVATE" }, {});
    expect(reviewedToolHistory(plain)).toMatchObject({ status: "completed", resultKey: "r4tool.write.clear" });
    const denied = call(tool, {}, blocked("The owner denied this cross-project file write (apr-22223333). Follow the existing approval flow before requesting it again."));
    const pending = call(tool, {}, blocked("This explicit file write targets another project's workspace. Owner approval is pending (apr-12345678) in cutex. After approval, retry the identical edit."));
    expect(workToolStatus(denied)).toBe("approvalDenied");
    expect(workToolStatus(pending)).toBe("approvalRequired");
    expect(approvalOfTool(pending)).toEqual({ approvalId: "apr-12345678", code: "approval_required", summary: null });
    expect(approvalOfTool(denied)).toEqual({ approvalId: "apr-22223333", code: "approval_denied", summary: null });
  });

  it("keeps undifferentiated blocks factual and hides diagnostic text", () => {
    const item = call(tool, {}, blocked("PRIVATE approval_required apr-12345678"));
    expect(reviewedToolHistory(item)).toMatchObject({ resultKey: "r4tool.write.blocked" });
    expect(approvalOfTool(item)).toBeNull();
    expect(workGroupOutcome([{ kind: "tool", turnId: "fixture", id: item.id, item }]).runtimeLabel).toBe("r4tool.write.blocked");
    expect(isFailed(item)).toBe(false);
    expect(JSON.stringify(reviewedToolHistory(item))).not.toContain("PRIVATE");
  });

  it("rejects third-party names and cannot confirm a missing or contradictory reply", () => {
    expect(reviewedToolHistory(call(tool, {}, {}, { server: "other" }))).toBeNull();
    for (const item of [call(tool, {}, null), call(tool, {}, {}, { truncated: true }), call(tool, {}, {}, { status: "failed" })]) {
      expect(reviewedToolHistory(item)?.status).toBe("unknown");
    }
  });
});

describe("member replacement history", () => {
  const aid = "replace-action";
  const predecessor = "cutex.11111111-1111-4111-8111-111111111111";
  const successor = "cutex.22222222-2222-4222-8222-222222222222";
  const args = { predecessor_cutex_session_id: predecessor, action_id: aid, task: "PRIVATE_TASK" };
  function management(result: object) {
    return { schema: "cutex/agent-management/v1", action_id: aid, outcome: { status: "complete", receipt: {
      schema: "cutex/agent-management-receipt/v1", action_id: aid, operation: "replace",
      result: { kind: "replaced", predecessor_cutex_session_id: predecessor, successor: { cutex_session_id: successor },
        observation: { cutex_session_id: successor, cwd: "PRIVATE_CWD" }, ...result },
    } } };
  }
  const query = (result: object, status = "completed", over = {}) => call("action_status", { tool: "member_replace", action_id: aid },
    { schema: "cutex.tool-action-receipt.v1", tool: "member_replace", action_id: aid, ok: true, status, result, ...over });

  it("confirms replacement separately from the child decision in a call or a matching query", () => {
    const reply = management({ delegation: { ok: false, code: "dispatch_refused", detail: "PRIVATE_DETAIL" } });
    for (const item of [call("member_replace", args, reply), query(reply)]) {
      expect(reviewedToolHistory(item)).toMatchObject({ target: predecessor, successor, status: "completed", resultKey: "r4tool.replace.taskRefused" });
      expect(workToolStatus(item)).toBe("completed");
      expect(JSON.stringify(reviewedToolHistory(item))).not.toContain("PRIVATE");
    }
    expect(reviewedToolHistory(query({ ...management({}), taskReceiptAvailable: false, completionScope: "replacementOnly" }))?.resultKey).toBe("r4tool.replace.only");
    expect(reviewedToolHistory(call("member_replace", args, management({ delegation: { ok: false, outcomeUnknown: true } })))?.resultKey).toBe("r4tool.replace.taskUnknown");
    expect(reviewedToolHistory(call("member_replace", args, management({ delegation: { ok: true, delegation: "delegation-987654" } })))?.resultKey).toBe("r4tool.replace.taskQueued");
  });

  it("uses matching first-message evidence as a separate attached task result", () => {
    const value = management({ message_id: "fixture-message",
      first_message: { state: "queued", message_id: "fixture-message", note: "PRIVATE_NOTE" } });
    const item = call("member_replace", { ...args, task_mode: "message" }, value);
    expect(reviewedToolHistory(item)).toMatchObject({ status: "completed", resultKey: "r4tool.replace.taskQueued",
      notes: [{ key: "r4tool.review.queued" }] });
    expect(JSON.stringify(reviewedToolHistory(item))).not.toContain("PRIVATE_NOTE");
    const mismatch = management({ message_id: "fixture-message", first_message: { state: "queued", message_id: "other" } });
    expect(reviewedToolHistory(call("member_replace", args, mismatch))?.resultKey).toBe("r4tool.replace.only");
  });

  it("requires matching identities and maintains the standard member runtime query", () => {
    const reply = management({});
    for (const item of [
      query(reply, "completed", { action_id: "other" }), query(reply, "unknown"), query(reply, "notFound"),
      call("member_replace", { ...args, predecessor_cutex_session_id: successor }, reply),
      call("member_replace", args, reply, { truncated: true }),
    ]) expect(reviewedToolHistory(item)?.status).toBe("unknown");
    expect(reviewedToolHistory(query(reply, "notFound"))?.resultKey).toBe("r4tool.replace.notFound");
    expect(reviewedToolHistory(query({}, "running"))?.resultKey).toBe("r4tool.replace.processing");
    expect(reviewedToolHistory(query({ outcome: { status: "approval_required" }, approval_id: "apr-12345678" }, "awaitingApproval")))
      .toMatchObject({ status: "approvalRequired", approvalId: "apr-12345678" });
    expect(reviewedToolHistory(call("action_status", { tool: "member_runtime", action_id: aid }, {}))).toBeNull();
    const refused = call("member_replace", args, { schema: "cutex/agent-management/v1", action_id: aid,
      outcome: { status: "no_write", code: "x_refused", detail: "PRIVATE_DETAIL" } });
    expect(reviewedToolHistory(refused)).toMatchObject({ status: "refused", code: "x_refused" });
    const ownerAction = call("member_replace", args, { schema: "cutex/agent-management/v1", action_id: aid,
      outcome: { status: "owner_action_required", failure: { code: "runtime_owner_stopped" } } });
    expect(workToolStatus(ownerAction)).toBe("ownerActionRequired");
  });
});

describe("service restart history", () => {
  const tool = "service_restart";
  const args = { slug: "fixture-service", reason: "PRIVATE_REASON" };
  const reply = { ok: true, slug: args.slug, restartRequested: true,
    service: { slug: args.slug, health: "stopped", command: "PRIVATE_COMMAND" } };

  it("reports a matching request receipt without claiming the service restarted", () => {
    const history = reviewedToolHistory(call(tool, args, reply));
    expect(history).toMatchObject({ title: "r4tool.restart.title", status: "completed", resultKey: "r4tool.restart.accepted", name: args.slug });
    expect(JSON.stringify(history)).not.toMatch(/PRIVATE|stopped/);
  });

  it("keeps older, contradictory and unconfirmed replies separate from refusals", () => {
    for (const value of [{ ok: true }, { ...reply, restartRequested: false }, { ...reply, service: { slug: "other" } },
      { ok: false, code: "usage_write_failed", detail: "PRIVATE_DETAIL" }]) {
      expect(reviewedToolHistory(call(tool, args, value))?.status).toBe("unknown");
    }
    expect(reviewedToolHistory(call(tool, args, { ok: false, code: "service_stopped", detail: "PRIVATE_DETAIL" }))?.status).toBe("refused");
  });
});

describe("agent restore history", () => {
  const tool = "agent_restore";
  const target = "cutex.a1111111-1111-4111-8111-111111111111";
  const args = { cutex_session_id: target, action_id: "restore-fixture" };
  function restore(result: object = {}) {
    return { ok: true, action_id: args.action_id, status: "completed", outcomeUnknown: false, receipt: {
      stage: "committed", archiveKind: "active", request: { action_id: args.action_id, review: {
        operation: "restore", cutex_session_id: target, formal_name: "fixture-member",
      } }, result: { cutex_session_id: target, lifecycle: "active", retiredAt: null, runtime_pid: null,
        app_server_runtime: null, cwd: "PRIVATE_CWD", ...result },
    } };
  }

  it("reports offline restoration from a matching committed receipt", () => {
    for (const cutex_session_id of [target, "cutex.…111111", "fixture-member"]) {
      const value = reviewedToolHistory(call(tool, { ...args, cutex_session_id }, restore()));
      expect(value).toMatchObject({ status: "completed", target, resultKey: "r4tool.restore.offline" });
      expect(JSON.stringify(value)).not.toContain("PRIVATE_CWD");
    }
  });

  it("requires the receipt to prove the same active session is offline", () => {
    for (const value of [restore({ cutex_session_id: "cutex.abcdef" }), restore({ runtime_pid: 42 }),
      restore({ retiredAt: "fixture" }), { ...restore(), action_id: "other" }, { ...restore(), outcomeUnknown: true }]) {
      expect(reviewedToolHistory(call(tool, args, value))?.status).toBe("unknown");
    }
    const refused = { ok: false, action_id: args.action_id, status: "no_write", code: "archive_rejected", detail: "PRIVATE_DETAIL" };
    expect(reviewedToolHistory(call(tool, args, refused))).toMatchObject({ status: "refused", code: "archive_rejected" });
    expect(reviewedToolHistory(call("agent_archive", args, restore()))).toBeNull();
  });
});

describe("registered MCP history", () => {
  const targetSessionId = "cutex.31234567-1234-4234-8234-123456789abc";
  const otherTarget = "cutex.41234567-1234-4234-8234-123456789abc";
  const tool = "registered_mcp";
  const args = { operation: "set", targetSessionId, serviceId: "fixture_mcp", enabled: true, expectedRevision: 8,
    action_id: "toggle-fixture", definitionSha256: "PRIVATE_DIGEST" };
  const configuration = { configSource: "registered", effectiveLayer: "agent", effective: "pendingLaunch", checkout: "PRIVATE_CONFIG",
    targetSessionId, serviceId: args.serviceId, enabled: true, revision: 9, changed: true, replayed: false,
    appliesOn: "nextLaunch", restartRequired: true, definitionSha256: args.definitionSha256 };

  it("counts distinct granted targets and the available state changes", () => {
    const items = [
      { targetSessionId, service: { id: "first", name: "PRIVATE_SERVICE" }, enable: true, disable: true, enabled: false },
      { targetSessionId, service: { id: "second" }, enable: true, disable: false, enabled: true },
      { targetSessionId: otherTarget, service: { id: "first" }, enable: true, disable: true, enabled: true },
    ];
    const listed = reviewedToolHistory(call(tool, { operation: "list" }, { ok: true, items }));
    expect(listed).toMatchObject({ status: "completed", notes: [{ key: "r4tool.mcp.list", values: { n: 2, enable: 1, disable: 1 } }] });
    expect(JSON.stringify(listed)).not.toContain("PRIVATE_SERVICE");
    expect(reviewedToolHistory(call(tool, { operation: "list" }, { ok: true, items: [{ targetSessionId }] }))?.status).toBe("unknown");
  });

  it("requires a matching pending-launch configuration and preserves a typed revision refusal", () => {
    const result = { ok: true, action_id: args.action_id, configuration };
    const saved = reviewedToolHistory(call(tool, args, result));
    expect(saved).toMatchObject({ status: "completed", target: targetSessionId, name: args.serviceId, resultKey: "batchModel.done.nextStart" });
    expect(JSON.stringify(saved)).not.toContain("PRIVATE_");
    for (const change of [{ targetSessionId: otherTarget }, { enabled: false }, { effective: "live" }, { revision: 11 }]) {
      expect(reviewedToolHistory(call(tool, args, { ...result, configuration: { ...configuration, ...change } }))?.status).toBe("unknown");
    }
    const conflict = { ok: false, action_id: args.action_id, status: "no_write", code: "revision_conflict", currentRevision: 9 };
    expect(reviewedToolHistory(call(tool, args, conflict))).toMatchObject({ status: "refused", code: "revision_conflict" });
    expect(reviewedToolHistory(call(tool, args, { ...conflict, outcomeUnknown: true }))?.status).toBe("unknown");
  });
});

describe("Director handover and start message review history", () => {
  const review_id = "fixture-review";
  const action_id = "fixture-decision";
  const args = { review_id, expected_revision: 4, expected_epoch: 7, decision: "accept" };
  const approved = { ok: true, action_id, receipt: {
    reviewId: review_id, approveActionId: action_id, approvedEpoch: 7, state: "approved", contentSha256: "PRIVATE_DIGEST",
  } };

  it("connects the recorded decision to the same review and launch authority", () => {
    const handover = call("director_handover_review", args, { ok: true, action_id, item: { id: review_id, state: "accepted", revision: 5 } });
    expect(reviewedToolHistory(handover)).toMatchObject({ status: "completed", resultKey: "taskrow.cutex.handoverAccept" });
    for (const [state, resultKey] of [["approved", "r4tool.review.waiting"], ["submitted", "r4tool.review.queued"], ["delivered", "r4tool.review.delivered"],
      ["submissionUnknown", "r4tool.review.acceptedUnknown"], ["stale", "r4tool.review.stale"]] as const) {
      const reply = { ...approved, receipt: { ...approved.receipt, state } };
      const history = reviewedToolHistory(call("director_start_review", args, reply));
      expect(history?.resultKey).toBe(resultKey);
      expect(JSON.stringify(history)).not.toContain("PRIVATE_DIGEST");
    }
    const discarded = { ok: true, action_id, item: { reviewId: review_id, state: "discarded", revision: 5 } };
    expect(reviewedToolHistory(call("director_start_review", { ...args, decision: "discard" }, discarded))?.resultKey).toBe("taskrow.cutex.startDiscard");
    for (const patch of [{ reviewId: "other" }, { approveActionId: "other" }, { approvedEpoch: 8 }]) {
      expect(reviewedToolHistory(call("director_start_review", args, { ...approved, receipt: { ...approved.receipt, ...patch } }))?.status).toBe("unknown");
    }
  });

  it("keeps stale-revision refusal, delivery uncertainty and a post-commit error distinct", () => {
    const refused = { ok: false, action_id, status: "no_write", code: "start_review_revision_conflict", detail: "PRIVATE_REFUSAL" };
    expect(reviewedToolHistory(call("director_start_review", args, refused))).toMatchObject({ status: "refused", code: refused.code });
    expect(reviewedToolHistory(call("director_start_review", args, { ...refused, code: "source_delivery_unknown" }))?.resultKey).toBe("r4tool.review.deliveryUnknown");
    for (const code of ["director_state_unavailable", "ask_not_found", "handover_not_recorded"]) {
      expect(reviewedToolHistory(call("director_handover_review", args, { ...refused, code }))?.status).toBe("unknown");
    }
    expect(reviewedToolHistory(call("director_handover_review", { ...args, decision: "discard" }, { ...refused, code: "ask_not_found" }))?.status).toBe("refused");
  });

  it("counts UTF-8 bytes of the page and reads explicit delivery without disclosing content", () => {
    const read = { reviewId: review_id, action_id, content: "隐私", offset: 6, nextCursor: 12, totalBytes: 20, authorityEpoch: 7,
      delivery: { message_id: "fixture-message", state: "quarantined", outcome: "unknown", error: { message: "PRIVATE_ERROR" } } };
    const input = { review_id, offset: 6 };
    const result = reviewedToolHistory(call("director_start_read", input, read));
    expect(result).toMatchObject({ status: "completed", resultKey: "r4tool.review.deliveryUnknown",
      notes: [{ key: "r4tool.review.page", values: { start: 6, end: 12, total: 20 } }] });
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE|隐私/);
    expect(reviewedToolHistory(call("director_start_read", input, { ...read, nextCursor: 13 }))?.status).toBe("unknown");
    expect(reviewedToolHistory(call("director_start_read", { ...input, offset: 7 }, read))?.status).toBe("unknown");
  });
});
