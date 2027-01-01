import { toolResult, withCode } from "@cutex-desktop/cutex-client/toolRows";
import type { MessageKey } from "../i18n";
import type { TaskRowOutcome } from "./taskRows";
import type { RawItem } from "./timeline";

type FailureKind = "refused" | "failed" | "uncertain";
type FailureReason = { reason: MessageKey | null; unknownCode: string | null };
type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

const reasons = {
  approval_denied: ["refused", "actionFailure.ownerDenied"],
  permission_denied: ["refused", "actionFailure.permission"],
  permission_required: ["refused", "actionFailure.permission"],
  invalid_arguments: ["refused", "actionFailure.invalidRequest"],
  invalid_request: ["refused", "actionFailure.invalidRequest"],
  not_authorized_director: ["refused", "actionFailure.director"],
  director_project_ambiguous: ["refused", "actionFailure.directorProject"],
  recipient_outside_project: ["refused", "actionFailure.outsideProject"],
  recipient_outside_boundary: ["refused", "actionFailure.permission"],
  quota_guard_self: ["refused", "actionFailure.ownQuotaGuard"],
  quota_guard_owner_set: ["refused", "actionFailure.ownerQuotaGuard"],
  quota_guard_not_paused: ["refused", "actionFailure.guardNotPaused"],
  quota_guard_unsupported: ["refused", "quotaGuard.unsupportedGeneric"],
  quota_guard_unavailable: ["failed", "actionFailure.guardUnavailable"],
  maintenance_in_progress: ["refused", "host-maintenance.error.maintenance_in_progress"],
  maintenance_revision_conflict: ["refused", "host-maintenance.error.maintenance_revision_conflict"],
  maintenance_request_conflict: ["refused", "host-maintenance.error.maintenance_request_conflict"],
  maintenance_target_changed: ["refused", "host-maintenance.error.maintenance_target_changed"],
  maintenance_plan_unavailable: ["refused", "host-maintenance.error.maintenance_plan_unavailable"],
  maintenance_operation_unknown: ["refused", "actionFailure.maintenanceUnknown"],
  maintenance_supervisor_unavailable: ["failed", "host-maintenance.error.maintenance_supervisor_unavailable"],
  not_granted: ["refused", "actionFailure.externalGrant"],
  not_visible: ["refused", "actionFailure.externalVisibility"],
  account_unavailable: ["refused", "actionFailure.externalAccount"],
  approval_expired: ["refused", "actionFailure.externalReviewExpired"],
  question_closed: ["refused", "actionFailure.externalQuestionClosed"],
  job_request_refused: ["refused", "actionFailure.jobRefused"],
  action_worker_capacity: ["refused", "actionFailure.hostActionLimit"],
  action_caller_capacity: ["refused", "actionFailure.sessionActionLimit"],
  action_receipt_capacity: ["refused", "actionFailure.actionReceiptStoreFull"],
  action_worker_unavailable: ["refused", "actionFailure.actionWorkerUnavailable"],
  member_or_project_paused: ["refused", "actionFailure.memberOrProjectPaused"],
  director_or_project_paused: ["refused", "actionFailure.directorOrProjectPaused"],
  member_owner_stopped: ["refused", "actionFailure.targetStoppedByOwner"],
  director_owner_stopped: ["refused", "actionFailure.targetStoppedByOwner"],
  unauthorized: ["refused", "actionFailure.permission"],
  outcome_unknown: ["uncertain", "actionFailure.uncertain"],
  response_uncertain: ["uncertain", "actionFailure.uncertain"],
} as const satisfies Record<string, readonly [FailureKind, MessageKey]>;

/** Accept only a short identifier for display. Error messages and details are never codes. */
export function safeActionCode(code: unknown): string | null {
  return typeof code === "string" && /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/.test(code) ? code : null;
}

export function actionFailure(code: unknown, fallback: FailureKind = "failed") {
  const publicCode = safeActionCode(code);
  const known = publicCode && Object.hasOwn(reasons, publicCode) ? reasons[publicCode as keyof typeof reasons] : null;
  const unknownCode = known ? null : publicCode;
  return {
    kind: known?.[0] ?? fallback,
    reason: known?.[1] ?? (fallback === "uncertain" ? "actionFailure.uncertain"
      : unknownCode ? "actionFailure.reasonUnknown" : "actionFailure.reasonUnavailable"),
    publicCode,
    unknownCode,
  } as const;
}

export function actionFailureText(t: Translate, { reason, unknownCode }: FailureReason): string {
  if (!reason) return "";
  const words = t(reason);
  return unknownCode ? withCode(t, "unknownCode.with", words, unknownCode) : words;
}

/** Keep owner approval markers and give ordinary refusals their own terminal status. */
export function historyActionFailure(item: RawItem, outcome: TaskRowOutcome | null): FailureReason & { status: unknown; outcome: TaskRowOutcome | null } {
  if (!outcome || outcome.kind === "approval") {
    return { reason: null, unknownCode: null, status: outcome ? "completed" : item.status, outcome: outcome ? { kind: outcome.kind, code: null, detail: null } : null };
  }
  const refused = outcome.kind === "declined" || item.status === "declined" || toolResult(item)?.status === "no_write";
  const failure = actionFailure(outcome.code, outcome.kind === "uncertain" ? "uncertain" : refused ? "refused" : "failed");
  const kind = outcome.kind === "declined" ? "declined" : outcome.kind === "uncertain" || failure.kind === "uncertain" ? "uncertain" : "failed";
  const status = kind !== "failed" ? "completed" : failure.kind === "refused" ? "declined" : "failed";
  return { reason: failure.reason, unknownCode: failure.unknownCode, status, outcome: { kind, code: null, detail: null } };
}
