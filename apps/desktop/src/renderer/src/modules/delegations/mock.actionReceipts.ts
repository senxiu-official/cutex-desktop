import { RECEIPT_JOB_APPROVAL_ID } from "../../dev/mockTypes";

export const RECEIPT_SCENE = typeof location !== "undefined" && new URLSearchParams(location.search).has("actionReceipts");
export const SYNTHETIC_DELEGATION = "delegation-1200ee";
export const SYNTHETIC_APPROVAL = "apr-123abcde";
export const PRIVATE_RECEIPT_TEXT = "private-receipt-marker /mock/runtime/state.json";
type ActionTool = "agent_delegate" | "agent_create";

export function actionReceipt(tool: ActionTool, action_id: string, status: string, result?: object) {
  return { schema: "cutex.tool-action-receipt.v1", ok: true, tool, action_id, status,
    outcomeUnknown: status === "unknown" || status === "notFound", ...(result ? { result } : {}) };
}

export function managementToolItem(id: string, tool: string, args: object | string, result: unknown, options: {
  failed?: boolean; structured?: boolean; renamed?: boolean;
} = {}) {
  const { failed = false, structured = false, renamed = false } = options;
  const text = typeof result === "string" ? result : JSON.stringify(result);
  return {
    type: "mcpToolCall", server: "cutex", id, tool, arguments: args, status: failed ? "failed" : "completed", durationMs: 1400,
    error: failed ? { message: PRIVATE_RECEIPT_TEXT } : null,
    result: { isError: failed, structuredContent: structured ? result : null, content: [
      { type: "text", text }, ...(renamed ? [{ type: "text", text: `Resolved a former name. ${PRIVATE_RECEIPT_TEXT}` }] : []),
    ] },
  };
}

export function creationResult(action_id: string, delegation: object) {
  return { schema: "cutex/agent-management/v1", action_id, outcome: { status: "complete", receipt: {
    schema: "cutex/agent-management-receipt/v1", action_id, operation: "create", project_id: "demo",
    result: { kind: "created", agent: {
      cutex_session_id: "cutex.00000000-0000-4000-8000-000000000031",
      spec: { name: "Quokka", cwd: PRIVATE_RECEIPT_TEXT, profile: PRIVATE_RECEIPT_TEXT },
    }, task_mode: "delegation", delegation },
  } } };
}

export function actionReceiptItems() {
  const completed = { ok: true, created: true, delegation: SYNTHETIC_DELEGATION, title: "检查报告", target: "Helper", state: "queued" };
  const delegated = { target: "Helper", title: completed.title, text: "请核对报告里的样本数。" };
  const create = { name: "Quokka", action_id: "action-create", task: "整理本周的会议纪要。", cwd: PRIVATE_RECEIPT_TEXT };
  const refusal = { ok: false, status: "no_write", code: "delegation_policy_v2", detail: PRIVATE_RECEIPT_TEXT };
  const pending = { ok: true, state: "pendingReview", delegation: "delegation-32ab9d", approval_id: SYNTHETIC_APPROVAL, target: "Alden" };
  return [
    managementToolItem("ar-sent", "agent_delegate", JSON.stringify(delegated),
      actionReceipt("agent_delegate", "auto-delegate-fixture", "completed", completed), { renamed: true }),
    managementToolItem("ar-wait", "agent_delegate", { target: "Alden", title: "复核数据" },
      actionReceipt("agent_delegate", "action-wait", "awaitingApproval", pending)),
    managementToolItem("ar-asynchronous", "agent_create", { name: "Mika", action_id: "action-running" },
      actionReceipt("agent_create", "action-running", "running")),
    managementToolItem("ar-refused", "agent_delegate", { target: "Helper", title: "检查输出", text: "请核对输出里的汇总数字。" },
      actionReceipt("agent_delegate", "action-refused", "failed", refusal), { failed: true }),
    managementToolItem("ar-partial", "agent_create", create, actionReceipt("agent_create", "action-create", "failed",
      creationResult("action-create", { ...refusal, code: "recipient_outside_project" })), { failed: true }),
    managementToolItem("ar-owner", "agent_create", { name: "Wombat" }, actionReceipt("agent_create", "action-owner", "unknown", {
      outcome: { status: "owner_action_required", failure: { code: "future_owner_zz", detail: PRIVATE_RECEIPT_TEXT } },
    }), { failed: true }),
    managementToolItem("ar-flat-owner", "agent_create", { action_id: "action-flat-owner", name: "Bilby" }, {
      schema: "cutex/agent-management/v1", action_id: "action-flat-owner",
      outcome: { status: "owner_action_required", failure: { code: "future_legacy_owner", detail: PRIVATE_RECEIPT_TEXT } },
    }, { failed: true }),
    { ...managementToolItem("ar-job-review", "submit", {}, { ok: false, status: "approval_required", approval_id: RECEIPT_JOB_APPROVAL_ID }), server: "cutex_job" },
    managementToolItem("ar-retry", "agent_create", { action_id: "action-retry", name: "Echidna" }, {
      ...actionReceipt("agent_create", "action-retry", "unknown"),
      retryAdmission: { status: "no_write", code: "action_worker_capacity", retryable: true, detail: PRIVATE_RECEIPT_TEXT },
    }, { failed: true }),
    managementToolItem("ar-unknown", "action_status", { tool: "agent_create", action_id: "action-lost" },
      actionReceipt("agent_create", "action-lost", "unknown"), { failed: true }),
    managementToolItem("ar-missing", "action_status", { tool: "agent_delegate", action_id: "action-missing" },
      actionReceipt("agent_delegate", "action-missing", "notFound"), { failed: true }),
  ];
}

export function actionReceiptThread(sessionId: string) {
  if (!RECEIPT_SCENE || (sessionId !== "lead" && sessionId !== "kai")) return null;
  const now = Math.floor(Date.now() / 1000);
  const items = actionReceiptItems();
  return { thread: { id: `thread-${sessionId}`, turns: [{
    id: "ar-turn", status: "completed", startedAt: now - 100, completedAt: now - 30,
    items: [
      { type: "userMessage", id: "ar-user", content: [{ type: "text", text: "核对这批委托和创建请求。" }] },
      ...items.slice(0, 3),
      { type: "agentMessage", id: "ar-processing", text: "还有一项正在处理。" },
      ...items.slice(3),
      { type: "agentMessage", id: "ar-finished", text: "回执核对完毕。" },
    ],
  }] } };
}
