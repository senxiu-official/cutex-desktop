import type { RawItem } from "./timeline";

/** The command wrapper and the legacy names identify the same browser operations. */
const BROWSER_COMMAND_TOOL = "browser";
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function browserHistoryToolName(item: RawItem): string | null {
  const cutex = item.type === "mcpToolCall" && item.server === "cutex"
    // The API runtime emits dynamic tools with namespace=claude; subscription emits MCP.
    || item.type === "dynamicToolCall" && (item.namespace === "claude" || item.namespace === "cutex");
  if (!cutex) return null;
  if (item.tool === BROWSER_COMMAND_TOOL) {
    const command = rawArguments(item).command;
    return typeof command === "string" ? `browser_${command}` : null;
  }
  return typeof item.tool === "string" ? item.tool : null;
}

/** The call's own arguments; for `browser`, its command's args. */
export function browserHistoryArgs(item: RawItem): Record<string, unknown> {
  const raw = rawArguments(item);
  if (item.tool !== BROWSER_COMMAND_TOOL) return raw;
  return object(raw.args) ? raw.args : {};
}
function rawArguments(item: RawItem): Record<string, unknown> {
  if (object(item.arguments)) return item.arguments;
  if (typeof item.arguments === "string" && item.arguments.length <= 256 * 1024) {
    try { const parsed: unknown = JSON.parse(item.arguments); if (object(parsed)) return parsed; } catch { /* no raw fallback */ }
  }
  return {};
}

const ERRORS = new Set(["invalid_request", "unsupported_operation", "permission_denied", "browser_disabled", "browser_unavailable",
  "target_closed", "target_hidden", "owner_paused", "lease_revoked", "lease_ended_desktop_restarted", "lease_ended_turn_end", "stale_connection", "stale_request", "stale_ref", "deadline_exceeded",
  "cancelled", "outcome_unknown", "request_conflict", "request_result_not_retained", "approval_required", "approval_denied", "lease_limit",
  "lease_conflict", "busy", "idempotency_capacity_exceeded", "scope_unsupported", "scope_invalid", "external_pages_unavailable", "service_proxy_required", "message_too_large", "invalid_result",
  "unsupported_provider", "navigation_failed", "service_unavailable", "service_auth_failed", "browser_identity_unavailable",
  "identity_not_allowed", "identity_unknown", "identity_ambiguous", "no_matching_tab", "browser_action_batch_unavailable",
  "script_runtime_unavailable", "script_running", "script_timeout", "kernel_lost", "agent_paused", "turn_ended", "step_limit"]);

export function browserHistoryErrorCode(value: unknown): string | null {
  return typeof value === "string" && ERRORS.has(value) ? value : null;
}

const ACTIONS = new Set(["click", "fill", "press", "scroll", "scrollIntoView", "select", "check", "uncheck", "hover", "wait", "back", "forward", "reload", "dialog"]);

export function isBrowserHistoryAction(value: unknown): value is string {
  return typeof value === "string" && ACTIONS.has(value);
}

/** Project the same validated batch steps for the tool row and its work group. */
export function browserBatchHistory(requested: unknown, value: unknown) {
  if (!Array.isArray(requested) || !object(value) || value.kind !== "tab.actBatch" || !Array.isArray(value.steps)) return null;
  const actions = requested.slice(0, 20);
  if (value.steps.length !== actions.length) return null;
  const steps: { action: string; status: "done" | "failed" | "not_run"; code: string | null }[] = [];
  let errorCode: string | null = null;
  for (const [index, outcome] of value.steps.entries()) {
    const step = actions[index];
    if (!object(step) || !isBrowserHistoryAction(step.kind) || !object(outcome)) continue;
    if (outcome.status !== "done" && outcome.status !== "failed" && outcome.status !== "not_run") continue;
    const code = browserHistoryErrorCode(outcome.code);
    steps.push({ action: step.kind, status: outcome.status, code });
    // An unconfirmed step cannot hide an explicit failure elsewhere in the batch.
    if (outcome.status === "failed" && (!errorCode || errorCode === "outcome_unknown")) errorCode = code ?? "invalid_result";
  }
  return { steps, errorCode, navigationStopped: value.stopReason === "navigation_started" };
}

/** This relay rejection has no owner decision to wait for. */
export function browserDialogRefusal(tool: string | null, error: unknown) {
  if ((tool !== "browser_act" && tool !== "browser_script") || !object(error)
    || (error.code !== "permission_denied" && error.code !== "approval_required") || !object(error.details)) return null;
  if (error.details.reason === "dialog_accept_needs_bound_click") {
    return error.details.rule === "click_with_dialog" ? "browser.timeline.refused.bindDialog" : "browser.timeline.refused.dialogPreset";
  }
  if (error.code === "permission_denied" && error.details.reason === "dialog_prompt_needs_explicit_text") return "browser.timeline.refused.promptText";
  return null;
}
