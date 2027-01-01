import { withCode } from "@cutex-desktop/cutex-client/toolRows";
import type { MessageKey } from "../i18n";
import { actionFailure, safeActionCode } from "./actionFailure";

export type UiTranslate = (key: MessageKey, vars?: Record<string, string | number>) => string;
const aliases: Record<string, MessageKey> = {
  revision_conflict: "toolError.revision_conflict",
  project_revision_conflict: "toolError.revision_conflict",
  project_presentation_revision_conflict: "toolError.revision_conflict",
  incoming_review_revision_conflict: "reply.reviewChanged",
  stale_project_authority: "toolError.revision_conflict",
  not_found: "toolError.not_found",
  forbidden: "actionFailure.permission",
  unreachable: "hostAction.unreachable",
  host_unavailable: "hostAction.unreachable",
  request_outcome_unknown: "actionFailure.uncertain",
};

/** IPC may wrap a code twice. Do not search the free-form message or expose bare arbitrary text. */
export function uiFailureCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) return safeActionCode(error.code);
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  let text = raw.replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, "");
  if (/^(?:cutex management API unreachable at |not connected to a cutex daemon$)/.test(text)) return "unreachable";
  let outer: string | null = null;
  for (let depth = 0; depth < 3; depth++) {
    const prefix = /^([a-z][a-z0-9]*(?:_[a-z0-9]+)*)(?::(?:\s|$)|$)/.exec(text);
    const code = safeActionCode(prefix?.[1]);
    if (!prefix || !code) break;
    const known = Object.hasOwn(aliases, code) || !actionFailure(code).unknownCode || code === "conflict";
    // CutexApiError serializes these single-word server categories as "code: message".
    const serverCategory = (code === "internal" || code === "unavailable") && text.startsWith(code + ": ");
    if (!known && !serverCategory && (!code.includes("_") || (!text.includes(":") && !outer && code !== "browser_identity_unavailable"))) break;
    outer = code;
    if (!["conflict", "not_found", "invalid_request"].includes(code)) break;
    text = text.slice(prefix[0].length);
  }
  return outer;
}

// IPC preserves the code but not the HTTP status. These 5xx from cutex management/v2,
// workflows/engine and services (store, supervisor, proxy) can follow a partial write.
// Keep exact codes: project_scope_unavailable is a 409, and service_changed and
// service_stopped are 409s on management writes even though the proxy also uses them.
const unconfirmedServerErrors = new Set([
  "internal", "unavailable", "persistence_unavailable", "reservation_evidence_unavailable", "external_failure", "bad_gateway",
  "services_store_unavailable", "services_supervisor_unavailable", "service_start_timeout", "service_wake_failed",
  "proxy_busy", "upstream_unreachable", "view_ticket_limit",
  "workflows_unavailable", "approvals_unavailable", "account_plan_write_failed", "job_service_unavailable",
  "notes_unavailable", "project_workspace_root_unavailable", "browser_identity_store_unavailable",
  // NCI and mailbox settings can fail during cleanup or the status read after saving.
  "qstat_storage_unavailable", "qstat_storage_permissions", "qstat_storage_limit",
  "private_storage_unavailable", "private_storage_permissions", "private_storage_limit", "invalid_mail_state",
]);

/** A transport error or server failure cannot tell the owner whether a write took effect. */
export function unconfirmedWrite(code: string | null): boolean {
  return !code || code === "outcome_unknown" || code === "response_uncertain" || code === "request_outcome_unknown"
    || unconfirmedServerErrors.has(code) || /^http_5\d\d$/.test(code);
}

export function uiFailure(t: UiTranslate, error: unknown, fallback: MessageKey = "actionFailure.reasonUnavailable"): string {
  const code = uiFailureCode(error);
  if (!code) return t(fallback);
  const write = fallback === "actionFailure.uncertain";
  const refusal = (reason: string) => t("actionFailure.refusalNotice", { reason });
  if (Object.hasOwn(aliases, code)) {
    const key = aliases[code]!;
    return write && key !== "hostAction.unreachable" && key !== "actionFailure.uncertain" ? refusal(t(key)) : t(key);
  }
  const failure = actionFailure(code);
  if (!failure.unknownCode) {
    const reason = t(failure.reason);
    return write && failure.kind === "refused" && code !== "job_request_refused" && code !== "approval_denied"
      ? refusal(reason) : reason;
  }
  const declined = write && !unconfirmedWrite(code);
  const unknown = fallback === "actionFailure.reasonUnavailable" || declined;
  const reason = withCode(t, "unknownCode.with", t(unknown ? "actionFailure.reasonUnknown" : fallback), code);
  return declined ? refusal(reason) : reason;
}
