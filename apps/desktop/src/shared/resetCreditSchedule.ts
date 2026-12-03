// Automatic use of usage-limit reset credits before they expire (cutex `profile-reset-credit-schedule`, owner
// 2026-12-01; backend: mention-grant-study). Root-only:
//   GET /v2/profiles/{p}/reset-credits/schedule → { supported, revision, policy, pairedHosts, credits, history }
//   PUT /v2/profiles/{p}/reset-credits/schedule { expectedRevision, policy } → the same view (409: revision conflict,
//       400: invalid policy)
// policy: off · beforeExpiry {minutes} (default 60) · at {creditId, at} (one credit at one moment, once).
// Wire shapes and pure helpers shared by the main process and the renderer.
import type { ResetCredit } from "./resetCredits";
import { resetCreditsViewOf } from "./resetCredits";

export const RESET_CREDIT_SCHEDULE_FEATURE = "profile-reset-credit-schedule";
export const RESET_SCHEDULE_DEFAULT_MINUTES = 60;
/** Minutes before expiry the desktop offers (one minute to one day). */
export const RESET_SCHEDULE_MINUTES: readonly [number, number] = [1, 1440];

export type ResetSchedulePolicy =
  | { mode: "off" }
  | { mode: "beforeExpiry"; minutes: number }
  | { mode: "at"; creditId: string; at: number };

export type ScheduledResetCredit = ResetCredit & { /** When cutex plans to use it (Unix s); null: not planned. */ scheduledAt: number | null };

export const RESET_SCHEDULE_STATES = ["reset", "alreadyRedeemed", "noCredit", "nothingToReset", "expired", "expiredUnknown", "skippedRedeemed", "unknownOutcome", "failed", "accountChanged", "profileUnavailable"] as const;
export type ResetScheduleState = (typeof RESET_SCHEDULE_STATES)[number];

export interface ResetScheduleEntry {
  /** Empty for a configuration event (accountChanged / profileUnavailable: the schedule was turned off). */
  creditId: string;
  /** One of RESET_SCHEDULE_STATES; a newer cutex's state is kept as sent. */
  state: string;
  /** Unix s. */
  at: number;
}

export interface ResetSchedulePairedHost {
  instanceId: string;
  label: string;
  /** enabled: that host also uses this account's credits automatically. unknown: not checked yet (cutex asks in the
   *  background and a later read has the answer) or that host could not answer. */
  status: "enabled" | "disabled" | "unknown";
}

export interface ResetScheduleView {
  supported: boolean;
  revision: number;
  policy: ResetSchedulePolicy;
  pairedHosts: ResetSchedulePairedHost[];
  credits: ScheduledResetCredit[];
  history: ResetScheduleEntry[];
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown, max = 500): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

export function resetSchedulePolicyOf(raw: unknown): ResetSchedulePolicy {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (r.mode === "beforeExpiry") {
    const minutes = num(r.minutes);
    return { mode: "beforeExpiry", minutes: minutes !== null && minutes > 0 ? Math.round(minutes) : RESET_SCHEDULE_DEFAULT_MINUTES };
  }
  if (r.mode === "at") {
    const creditId = str(r.creditId, 200);
    const at = num(r.at);
    if (creditId && at !== null) return { mode: "at", creditId, at };
  }
  return { mode: "off" };
}

/** Normalize cutex's view; null when it is not one (an older cutex answers 404, main maps that to null too). */
export function resetScheduleViewOf(raw: unknown): ResetScheduleView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.supported !== "boolean") return null;
  // The credits share the reset-credits row shape (plus scheduledAt): reuse its reader.
  const base = resetCreditsViewOf({ profile: { id: "-", name: "-" }, credits: Array.isArray(r.credits) ? r.credits : [] });
  const scheduled = new Map(Array.isArray(r.credits) ? r.credits.flatMap((c) => {
    const x = (c ?? {}) as Record<string, unknown>;
    return typeof x.id === "string" ? [[x.id, num(x.scheduledAt)] as const] : [];
  }) : []);
  return {
    supported: r.supported,
    revision: num(r.revision) ?? 0,
    policy: resetSchedulePolicyOf(r.policy),
    pairedHosts: Array.isArray(r.pairedHosts)
      ? r.pairedHosts.flatMap((h): ResetSchedulePairedHost[] => {
          const x = (h ?? {}) as Record<string, unknown>;
          const instanceId = str(x.instanceId, 200);
          if (!instanceId) return [];
          const status = x.status === "enabled" || x.status === "disabled" ? x.status : "unknown";
          return [{ instanceId, label: str(x.label, 200) ?? instanceId, status }];
        })
      : [],
    credits: (base?.credits ?? []).map((c) => ({ ...c, scheduledAt: scheduled.get(c.id) ?? null })),
    history: Array.isArray(r.history)
      ? r.history.flatMap((e): ResetScheduleEntry[] => {
          const x = (e ?? {}) as Record<string, unknown>;
          const creditId = typeof x.creditId === "string" && x.creditId.length <= 200 ? x.creditId : null;
          const state = str(x.state, 64), at = num(x.at);
          return creditId !== null && state && at !== null ? [{ creditId, state, at }] : [];
        })
      : [],
  };
}

/** The PUT body rebuilt from known fields; throws on a policy cutex would refuse anyway. */
export function resetScheduleBody(body: { expectedRevision: number; policy: ResetSchedulePolicy }): { expectedRevision: number; policy: ResetSchedulePolicy } {
  const revision = body?.expectedRevision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) throw new Error("bad expectedRevision");
  const p = body.policy;
  if (p?.mode === "off") return { expectedRevision: revision, policy: { mode: "off" } };
  if (p?.mode === "beforeExpiry") {
    const [lo, hi] = RESET_SCHEDULE_MINUTES;
    if (!Number.isSafeInteger(p.minutes) || p.minutes < lo || p.minutes > hi) throw new Error("bad minutes");
    return { expectedRevision: revision, policy: { mode: "beforeExpiry", minutes: p.minutes } };
  }
  if (p?.mode === "at") {
    if (!str(p.creditId, 200) || !Number.isSafeInteger(p.at) || p.at <= 0) throw new Error("bad at");
    return { expectedRevision: revision, policy: { mode: "at", creditId: p.creditId, at: p.at } };
  }
  throw new Error("bad policy");
}

/** Two policies say the same thing (the editor's 保存 stays off until the draft differs). */
export function samePolicy(a: ResetSchedulePolicy, b: ResetSchedulePolicy): boolean {
  if (a.mode !== b.mode) return false;
  if (a.mode === "beforeExpiry" && b.mode === "beforeExpiry") return a.minutes === b.minutes;
  if (a.mode === "at" && b.mode === "at") return a.creditId === b.creditId && a.at === b.at;
  return true;
}

/** A one-time moment the owner can still pick for a credit: in the future and before it expires. */
export function validAt(at: number, credit: Pick<ResetCredit, "expiresAt"> | undefined, now = Date.now() / 1000): boolean {
  return Number.isFinite(at) && at > now && (!credit?.expiresAt || at < credit.expiresAt);
}

/** Paired hosts that also use this account's credits automatically (the hint only; nothing is blocked). */
export const enabledElsewhere = (view: Pick<ResetScheduleView, "pairedHosts">): ResetSchedulePairedHost[] => view.pairedHosts.filter((h) => h.status === "enabled");
