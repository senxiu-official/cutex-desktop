// queue-steer refusals (cutex `cutex/userInput/queue/steer`): error codes do not survive the IPC hop,
// so main turns cutex's refusal into a message with a fixed prefix and the renderer maps it to a
// readable notice. Every kind but `outcomeUnknown` means the item is still queued, unchanged.

export const QUEUE_STEER_ERROR_PREFIX = "queue_steer_refused";

export type QueueSteerErrorKind =
  // steer_unavailable `details.reason`
  | "ownerRequired"
  | "joinChanged"
  | "agentPaused"
  | "delegationTurn"
  | "runtimeNoSteer"
  | "runtimeNotReady"
  | "runtimeRefused"
  | "hostBusy"
  | "unrecognized"
  | "passingNotAllowed" | "internalError" | "archiveBlocksInput" | "persistenceUnavailable"
  | "idempotencyConflict" | "interruptTimeout" | "inputInProgress" | "invalidInput"
  | "nativeRequestFailed" | "invalidRequest" | "sessionNotFound" | "requestInProgress"
  | "noActiveTurn"
  | "turnFinishing"
  // image-input-steering (r264): a Claude image without a file path on the target host (URL / data
  // image), or its file there is missing / unreadable.
  | "imagePathRequired"
  | "imageUnavailable"
  // other codes
  | "turnConflict"
  | "sessionOffline"
  | "outcomeUnknown"
  /** revision_conflict: edited meanwhile. */
  | "changed"
  /** queue_item_not_found / queue_input_already_submitted: already sent, or no longer queued. */
  | "gone"
  /** attachment_message_conflict: the message's image record no longer matches it (a merged insert behind an image). */
  | "attachmentConflict"
  /** A refusal whose words would say 「稍后重试」 but the host marked it not retryable (detail: its code). */
  | "notRetryable";

const REASONS = new Set<QueueSteerErrorKind>(["joinChanged", "agentPaused", "delegationTurn", "runtimeNoSteer", "runtimeNotReady", "runtimeRefused", "noActiveTurn", "turnFinishing", "imagePathRequired", "imageUnavailable", "hostBusy", "unrecognized"]);
const CODES: Record<string, QueueSteerErrorKind> = {
  admission_deferred: "hostBusy",
  passing_not_allowed: "passingNotAllowed",
  admission_item_not_found: "changed",
  internal_error: "internalError",
  archive_blocks_input: "archiveBlocksInput",
  event_persistence_unavailable: "persistenceUnavailable",
  app_server_unavailable: "runtimeNotReady",
  idempotency_conflict: "idempotencyConflict",
  interrupt_timeout: "interruptTimeout",
  user_input_in_progress: "inputInProgress",
  invalid_input: "invalidInput",
  native_request_failed: "nativeRequestFailed",
  invalid_request: "invalidRequest",
  session_not_found: "sessionNotFound",
  request_in_progress: "requestInProgress",
  idempotency_capacity_exceeded: "hostBusy",
  agent_paused: "agentPaused",
  owner_required: "ownerRequired",
  turn_conflict: "turnConflict",
  session_offline: "sessionOffline",
  // cutex's queue/steer says `outcome_unknown`, but the v2 server re-labels every generic unknown
  // outcome `request_outcome_unknown` (details: resyncRequired, originalCode, originalDetails).
  outcome_unknown: "outcomeUnknown",
  request_outcome_unknown: "outcomeUnknown",
  revision_conflict: "changed",
  queue_item_not_found: "gone",
  queue_input_already_submitted: "gone",
  attachment_message_conflict: "attachmentConflict",
};

/** Kinds whose words suggest trying again later: a host answer marked `retryable: false` says otherwise. */
const RETRY_LATER = new Set<QueueSteerErrorKind>(["persistenceUnavailable", "internalError", "nativeRequestFailed"]);

/**
 * The kind to show for a refusal: `notRetryable` when the host marked it `retryable: false` and the usual words
 * would say to retry later (owner 2026-12-10: a merged message behind an image was refused the same way on every resend).
 */
export function queueSteerShownKind<K extends QueueSteerErrorKind | null>(kind: K, retryable: boolean | undefined): K | "notRetryable" {
  return retryable === false && kind !== null && RETRY_LATER.has(kind) ? "notRetryable" : kind;
}

/** The kind of a queue/steer error (CutexApiError code + details); null for anything else. */
export function queueSteerErrorKind(code: string, details: unknown): QueueSteerErrorKind | null {
  if (code === "steer_unavailable") {
    // An explicit resync requirement wins over a nominal pre-send refusal.
    if ((details as { resyncRequired?: unknown } | null | undefined)?.resyncRequired === true) return "outcomeUnknown";
    const reason = (details as { reason?: unknown } | null | undefined)?.reason;
    if (reason === "admissionBusy") return "hostBusy";
    return typeof reason === "string" && REASONS.has(reason as QueueSteerErrorKind) ? (reason as QueueSteerErrorKind) : "unrecognized";
  }
  if (code === "admission_busy" && (details as { reason?: unknown } | null | undefined)?.reason === "hostBusy"
    && (details as { resyncRequired?: unknown } | null | undefined)?.resyncRequired !== true) return "hostBusy";
  // Any other answer that asks for a resync: whether it landed is not known here either.
  return (details as { resyncRequired?: unknown } | null | undefined)?.resyncRequired === true ? "outcomeUnknown" : Object.hasOwn(CODES, code) ? CODES[code]! : "unrecognized";
}

/**
 * The backend's own words for an outcome-unknown answer (`message` = CutexApiError's "code: message"),
 * one line with the original code: for the row's 详情 only, never its text.
 */
export function queueSteerRawDetail(message: string, details: unknown): string {
  const original = (details as { originalCode?: unknown } | null | undefined)?.originalCode;
  const words = typeof original === "string" && !message.startsWith(`${original}:`) ? `${message} (originalCode: ${original})` : message;
  return words.replace(/\s+/g, " ").trim().slice(0, 300);
}

/**
 * The host's code in an unrecognized answer's detail (queueSteerRawDetail of a CutexApiError "code: message"),
 * with the steer_unavailable reason main appends: `steer_unavailable:newReason`; null when the detail names none.
 */
export function queueSteerUnrecognizedCode(detail: string): string | null {
  const code = /^([A-Za-z][\w.-]{0,63}):/.exec(detail)?.[1];
  if (!code) return null;
  const reason = / \(reason: ([A-Za-z][\w.-]{0,63})\)/.exec(detail)?.[1];
  return reason ? `${code}:${reason}` : code;
}

/** `runtimeRefused`: the native refusal's message (e.g. "cannot steer a review turn"), short. */
export function queueSteerErrorDetail(details: unknown): string {
  const message = (details as { nativeError?: { message?: unknown } } | null | undefined)?.nativeError?.message;
  return typeof message === "string" ? message.replace(/\s+/g, " ").trim().slice(0, 120) : "";
}

export function queueSteerErrorMessage(kind: QueueSteerErrorKind, detail = ""): string {
  return `${QUEUE_STEER_ERROR_PREFIX}:${kind}${detail ? ` ${detail}` : ""}`;
}

/** The kind (+ detail) named by a queue-steer error message (after the IPC hop it is wrapped by Electron). */
export function parseQueueSteerError(message: string): { kind: QueueSteerErrorKind; detail: string } | null {
  const m = new RegExp(`${QUEUE_STEER_ERROR_PREFIX}:(\\w+)(?: (.*))?`).exec(message);
  const kind = m?.[1] as QueueSteerErrorKind | undefined;
  return kind && (REASONS.has(kind) || Object.values(CODES).includes(kind) || kind === "notRetryable") ? { kind, detail: m![2] ?? "" } : null;
}

/** Main's busy refusal names the host's wait (`hostBusy retryAfterMs=1000`) only when asking again is safe. */
export const STEER_BUSY_DETAIL = "retryAfterMs=";
export function queueSteerBusyDetail(waitMs: number): string {
  return `${STEER_BUSY_DETAIL}${Math.max(0, Math.round(waitMs))}`;
}

/** The wait a retryable busy refusal names (main's `queueSteerBusyDetail`), else null. */
export function queueSteerBusyWait(message: string): number | null {
  const parsed = parseQueueSteerError(message);
  if (parsed?.kind !== "hostBusy" || !parsed.detail.startsWith(STEER_BUSY_DETAIL)) return null;
  const n = Number(parsed.detail.slice(STEER_BUSY_DETAIL.length));
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
