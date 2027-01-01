// Fork provenance and the fork reminder of a session (cutex r338 `session-fork-reminder`, contract
// .claude/reports/fork-reminder-contract-20261217.md): `GET|PUT /v2/sessions/{id}/fork-reminder`, owner only. A fork
// that is used as an agent of its own can stop receiving the "you are a fork of …" reminder; the source record stays.
export const SESSION_FORK_REMINDER_FEATURE = "session-fork-reminder";

export interface ForkReminderView {
  /** The daemon accounts for accepted identity notices. Absent before session-fork-options. */
  remainingCount?: number | null;
  limitedReminderSupported?: boolean;
  isFork: boolean;
  /** The source session (kept even when the source is no longer readable). */
  sourceSessionId: string | null;
  sourceName: string | null;
  reminderDismissed: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export type ForkReminderPut = {
  /** Client-made, unique per session (same id + same value replays the first receipt). */
  actionId: string;
} & ({ reminderDismissed: boolean; reminderPolicy?: never }
  | { reminderPolicy: { mode: "firstN"; limit: number }; reminderDismissed?: never });

export interface ForkReminderReceipt {
  reminderDismissed: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** A GET reply as the view (null: not a reply of this shape). */
export function asForkReminderView(value: unknown): ForkReminderView | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.isFork !== "boolean") return null;
  if (v.isFork && typeof v.reminderDismissed !== "boolean") return null;
  if (v.remainingCount != null && (typeof v.remainingCount !== "number" || !Number.isInteger(v.remainingCount)
    || v.remainingCount < 0 || v.remainingCount > 0xffffffff)) return null;
  return {
    isFork: v.isFork,
    ...(typeof v.limitedReminderSupported === "boolean" ? { limitedReminderSupported: v.limitedReminderSupported } : {}),
    ...(typeof v.remainingCount === "number" ? { remainingCount: v.remainingCount } : {}),
    sourceSessionId: str(v.sourceSessionId),
    sourceName: str(v.sourceName),
    reminderDismissed: v.reminderDismissed === true,
    updatedAt: str(v.updatedAt),
    updatedBy: str(v.updatedBy),
  };
}
