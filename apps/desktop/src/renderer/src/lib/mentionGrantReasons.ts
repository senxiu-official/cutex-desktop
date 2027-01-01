// Why an @ share could not be granted, in six reasons the composer says apart (owner 2026-12-03: shares kept falling back
// to a plain reference and no one could see why). A host code, a client-side error text or a check state maps to one
// reason; codes with their own wording (staleRevision, preparationExpired …) and artifact-location wording stay theirs.
//
// The one diagnostic: when the user picks 「仅发送引用」 after a refusal, one record in the desktop log (the existing
// errors.jsonl channel, main adds the client build): stage, code, reason. Never the message text or an artifact's content.
// A plain reference's own receipt lookup (submissionNotFound) is not a downgrade and is never logged here.
import type { MessageKey } from "../i18n";
import type { MentionGrantsState } from "@cutex-desktop/cutex-client/mentions";

export type GrantFallbackReason = "capability" | "unavailable" | "denied" | "offline" | "receiptPending" | "invalidIntent";

export const REASON_KEY: Record<GrantFallbackReason, MessageKey> = {
  capability: "mention-grants.reason.capability",
  unavailable: "mention-grants.reason.unavailable",
  denied: "mention-grants.reason.denied",
  offline: "mention-grants.reason.offline",
  receiptPending: "mention-grants.reason.receiptPending",
  invalidIntent: "mention-grants.reason.invalidIntent",
};

const BY_CODE: Record<string, GrantFallbackReason> = {
  // The other side lacks the capability (an older cutex, no mention grants).
  featureUnsupported: "capability", capability_required: "capability", capabilityRequired: "capability", unsupported: "capability",
  // The thing is not visible to the recipient, or archived / gone.
  resourceNotFound: "unavailable", notFound: "unavailable", not_found: "unavailable", archived: "unavailable",
  resourceArchived: "unavailable", notVisible: "unavailable",
  // Not allowed (the preview said denied, or a policy refused).
  denied: "denied", peerPolicyDenied: "denied", scopeEscalation: "denied", forbidden: "denied", permissionDenied: "denied",
  // The other host offline, unreachable or too slow.
  peerUnavailable: "offline", peer_unreachable: "offline", peerUnreachable: "offline", offline: "offline", timeout: "offline", timedOut: "offline",
  receiptPending: "receiptPending",
  invalidIntent: "invalidIntent", invalid_arguments: "invalidIntent", invalidArguments: "invalidIntent",
};

/** An invalidIntent's details.reasonCode (cutex 2c932914) with its own line; others read as the plain 请求无效. */
export const INVALID_DETAIL_KEY: Record<string, MessageKey> = {
  invalidFields: "mention-grants.reason.invalidIntent.invalidFields",
  targetHostMismatch: "mention-grants.reason.invalidIntent.targetHostMismatch",
  invalidArtifactLocator: "mention-grants.reason.invalidIntent.invalidArtifactLocator",
};

/** A code (or a thrown error's text, as a failed check keeps it) → its reason; null = a code with its own wording. */
export function grantFallbackReason(code: string | null | undefined): GrantFallbackReason | null {
  if (!code) return null;
  const known = BY_CODE[code];
  if (known) return known;
  // A check that threw keeps the error's text as its code: a timeout / network failure is "offline", a request the
  // client refused to build is "invalid".
  if (/time(d)?\s*out|ETIMEDOUT|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENOTFOUND|fetch failed|network|AbortError|aborted/i.test(code)) return "offline";
  if (/^bad mention grant|^bad grant/i.test(code)) return "invalidIntent";
  if (/capability_required/i.test(code)) return "capability";
  return null;
}

/** Records only a code-shaped value; an error text becomes "error" (it may quote a path or a name). */
const safeCode = (code: string): string => (/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(code) ? code : "error");

// Which stage refused a draft's last send: the send itself ("submit", Composer after the daemon refused it); otherwise
// worked out from the chip (a check that did not come back ready = "resolve", a ready chip = its cross-host "prepare").
const submitRefused = new Set<string>();
export const noteSubmitRefusal = (draft: string): void => { submitRefused.add(draft); };
export const clearSubmitRefusal = (draft: string): void => { submitRefused.delete(draft); };

export interface DowngradeRecord {
  event: "mention-grant-downgrade"; stage: "prepare" | "resolve" | "submit"; code: string; reason: GrantFallbackReason | "other";
  /** invalidIntent's details.reasonCode, when the host gave one. */
  reasonCode?: string;
  /** The chip's resolve actionId: the same id the host logged for its check. */
  actionId?: string;
}

/** The record for 「仅发送引用」 on this draft, or null when no refusal is showing (then nothing is a downgrade). */
export function downgradeRecord(state: MentionGrantsState, draft: string): DowngradeRecord | null {
  const sending = state.sending[draft];
  if (sending?.phase !== "failed") return null;
  const chip = sending.key ? state.drafts[draft]?.[sending.key] : undefined;
  const checked = chip?.check.state === "ready" || chip?.check.state === "sufficient";
  const stage = submitRefused.has(draft) ? "submit" : checked ? "prepare" : "resolve";
  const code = sending.error.code;
  const reasonCode = sending.error.reasonCode ?? (chip?.check.state === "failed" ? chip.check.reasonCode : undefined);
  const actionId = chip?.actionId && /^\S{1,128}$/.test(chip.actionId) ? chip.actionId : undefined;
  return {
    event: "mention-grant-downgrade", stage, code: safeCode(code), reason: grantFallbackReason(code) ?? "other",
    ...(reasonCode ? { reasonCode: safeCode(reasonCode) } : {}), ...(actionId ? { actionId } : {}),
  };
}

/** The desktop log (bridge.shell.logError), passed in so this module stays free of the bridge. */
export type DowngradeSink = ((entry: { kind: "reported"; message: string }) => Promise<void> | void) | undefined;

/** Log one downgrade (best effort; the send never waits on it). */
export function logDowngrade(state: MentionGrantsState, draft: string, sink: DowngradeSink): DowngradeRecord | null {
  const record = downgradeRecord(state, draft);
  clearSubmitRefusal(draft);
  if (!record) return null;
  try { void Promise.resolve(sink?.({ kind: "reported", message: JSON.stringify(record) })).catch(() => {}); } catch { /* best effort */ }
  return record;
}
