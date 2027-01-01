// r357 conditional wakes and stall notices (D:/at/r357-wake/r357-desktop-contract.md v1): the continuation's public facts —
// what it waits for (waitKind) and until when (deadlineAt), when it last made progress (lastProgressAt), when it paused
// (pausedAt) and why (pauseReason), who was told (notification) and whether this view may continue it (canResume /
// resumeBlockedReason). Read tolerantly from a tree node's `continuation` or an ask row's `continuationWait`: a field
// that is missing or malformed is unknown (null), and a continuation with none of the r357 fields is an older host's
// (null: the views keep their current words). Pure; shared by main (the tree read) and the renderer (ask rows).

/** `interrupted` (r357 A r3, read only — never declared by a handler, never offered here): the wait lost its condition
 *  (an older host's rewrite on rollback, or an externalWake this host does not recognise) and wakes once, interrupted,
 *  at its deadline. */
export const WAIT_KINDS = ["after", "children", "command", "processExit", "file", "http", "interrupted"] as const;
/** `other`: a kind this app does not know (a newer host's), shown neutrally. */
export type WaitKind = (typeof WAIT_KINDS)[number] | "other";
export const NOTIFY_STATES = ["pending", "peerAccepted", "queued", "delivered", "blocked", "failed"] as const;
export type NotifyState = (typeof NOTIFY_STATES)[number];

export interface ContinuationNotification {
  /** The authorised display name of who was told; null when hidden (never filled in from elsewhere). */
  recipientLabel: string | null;
  /** null: a state this app does not know (shown as nothing, never as 已通知). */
  state: NotifyState | null;
  at: string | null;
}

export interface ContinuationFacts {
  waitKind: WaitKind | null;
  deadlineAt: string | null;
  lastProgressAt: string | null;
  pausedAt: string | null;
  pauseReason: string | null;
  notification: ContinuationNotification | null;
  canResume: boolean | null;
  resumeBlockedReason: string | null;
  emptyWakes: number | null;
  stallThreshold: number | null;
}

/** The keys only an r357 host sends (canResume alone is older: provider-limit retries). */
const R357_KEYS = ["waitKind", "deadlineAt", "lastProgressAt", "pausedAt", "notification", "resumeBlockedReason"] as const;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const time = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);
const code = (v: unknown): string | null => (typeof v === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v) ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const label = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null);

/** The r357 facts of a continuation, or null for an older host's (none of the r357 fields present). */
export function continuationFacts(raw: unknown): ContinuationFacts | null {
  if (!isObject(raw) || !R357_KEYS.some((k) => k in raw)) return null;
  const n = raw.notification;
  const state = isObject(n) && (NOTIFY_STATES as readonly unknown[]).includes(n.state) ? (n.state as NotifyState) : null;
  return {
    waitKind: (WAIT_KINDS as readonly unknown[]).includes(raw.waitKind) ? (raw.waitKind as WaitKind) : code(raw.waitKind) ? "other" : null,
    deadlineAt: time(raw.deadlineAt),
    lastProgressAt: time(raw.lastProgressAt),
    pausedAt: time(raw.pausedAt),
    pauseReason: code(raw.pauseReason),
    notification: isObject(n) ? { recipientLabel: label(n.recipientLabel), state, at: time(n.at) } : null,
    canResume: typeof raw.canResume === "boolean" ? raw.canResume : null,
    resumeBlockedReason: code(raw.resumeBlockedReason),
    emptyWakes: count(raw.emptyWakes),
    stallThreshold: count(raw.stallThreshold),
  };
}

/** Whole minutes from `iso` to `now`, never below zero; null without a time. */
export function minutesSince(iso: string | null, now: number): number | null {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 60_000)) : null;
}
