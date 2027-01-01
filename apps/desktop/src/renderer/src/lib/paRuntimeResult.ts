import { record, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import type { MessageKey } from "../i18n";
import { safeActionCode } from "./actionFailure";
import type { TaskRowOutcome } from "./taskRows";

export type RuntimeItem = { type: string; [key: string]: unknown };
type Obj = Record<string, unknown>;
export interface PaRuntimeResult {
  status: "running" | "completed" | "unknown" | "refused" | "approvalRequired" | "approvalDenied";
  resultKey?: MessageKey;
  code?: string | null;
  approvalId?: string | null;
}

export function runtimeComplete(change: unknown): PaRuntimeResult {
  switch (change) {
    case "online": return { status: "completed", resultKey: "taskrow.paRuntime.online" };
    case "offline": return { status: "completed", resultKey: "taskrow.paRuntime.offline" };
    case "restart": return { status: "completed", resultKey: "taskrow.paRuntime.restarted" };
    default: return { status: "unknown" };
  }
}

// Older Bus replies can omit no_write. Only admission errors known to stop
// dispatch are sufficient by themselves. Other failures can occur after a write.
const admissionCodes = new Set([
  "assistant_route_denied", "current_agent_required", "assistant_capability_disabled", "assistant_disabled",
  "assistant_runtime_migration_pending", "maintenance_in_progress", "tool_removed", "tool_unavailable",
  "bus_unavailable", "invalid_model", "id_resolution_unavailable",
  "invalid_arguments", "invalid_request", "invalid_action_id", "unauthorized", "permission_denied",
  "not_authorized_director", "assistant_required", "destination_scope_required", "project_outside_scope",
  "director_changed", "director_not_assigned", "director_or_project_paused", "director_owner_stopped",
  "director_runtime_confirmation_required", "member_or_project_paused", "member_owner_stopped",
]);

export function runtimeFailure(reply: Obj, outer = false): PaRuntimeResult {
  const error = record(reply.error);
  const code = safeActionCode(record(reply.failure)?.code ?? reply.code ?? error?.code ?? record(error?.error)?.code);
  const status = reply.status;
  const http = reply.http_status;
  if (status === "owner_action_required" || (status == null && code === "owner_action_required")) {
    return { status: "unknown", resultKey: "taskrow.paRuntime.owner", code: code === "owner_action_required" ? null : code };
  }
  const rejectedHttp = typeof http === "number" && Number.isInteger(http) && http >= 400 && http < 500 && http !== 408;
  // Match normalize_bus_rejection. In particular a timeout is not a refusal.
  if (reply.outcomeUnknown === true || code === "outcome_unknown" || code === "response_uncertain"
    || status === "response_uncertain" || (http != null && !rejectedHttp)) return { status: "unknown", code };
  if (reply.receipt != null || code === "owner_action_required") return { status: "unknown", code };
  const approvalId = typeof reply.approval_id === "string" && /^apr-[0-9a-f]{8,64}$/.test(reply.approval_id) ? reply.approval_id : null;
  if (status === "approval_required" || code === "approval_required") return { status: "approvalRequired", approvalId };
  if (status === "approval_denied" || code === "approval_denied") return { status: "approvalDenied", approvalId };
  const refused = status === "no_write" || (outer && status == null && (rejectedHttp || (code && admissionCodes.has(code))));
  return { status: refused ? "refused" : "unknown", code };
}

/** The PA route wraps even a gate refusal or management no_write in {ok:true,result}. */
export function runtimeResult(item: RuntimeItem, read: (inner: Obj) => PaRuntimeResult): PaRuntimeResult {
  if (item.status === "inProgress" || item.status === "running") return { status: "running" };
  if (item.truncated === true) return { status: "unknown" };
  const envelope: Obj | null = item.type === "dynamicToolCall" ? { content: item.contentItems } : record(item.result);
  const first = Array.isArray(envelope?.content) ? record(envelope.content[0]) : null;
  const outer = record(envelope?.structuredContent)
    ?? (typeof first?.text === "string" && first.text.length <= 65536 ? toolResult({ result: envelope }) : null);
  if (outer && (outer.ok === false || (outer.ok == null && outer.http_status != null))
    && outer.result == null && outer.outcome == null) return runtimeFailure(outer, true);
  const inner = record(outer?.result);
  if (outer?.ok !== true || !inner || outer.status != null || outer.http_status != null || outer.error != null
    || outer.code != null || outer.outcomeUnknown === true || outer.outcome != null || item.error != null
    || item.success === false || envelope?.isError === true || item.status !== "completed") return { status: "unknown" };
  return read(inner);
}

export function runtimeOutcome({ status, code }: PaRuntimeResult): TaskRowOutcome | null {
  if (status === "running" || status === "completed") return null;
  const kind = status === "approvalRequired" ? "approval" : status === "approvalDenied" ? "declined"
    : status === "refused" ? "failed" : "uncertain";
  return { kind, code: code ?? null, detail: null };
}
