// Usage-limit reset credits (额度重置券, cutex `profile-reset-credits`, docs/design/012-reset-credits.md):
// wire shapes of `GET /v2/profiles/{p}/reset-credits[?refresh=true]` and
// `POST /v2/profiles/{p}/reset-credits/consume {idempotencyKey, creditId?}`, plus the pure helpers the
// main process and renderer share.

export const RESET_CREDITS_FEATURE = "profile-reset-credits";

export type ResetCreditsProvider = "codex" | "claude" | "glm";
/** apiKey: API-key login / Claude API account; zcodeOnly: GLM / Z.ai (ZCode login needed); provider: none known. */
export type ResetCreditsUnsupported = "apiKey" | "zcodeOnly" | "provider";

export interface ResetCredit {
  id: string;
  title: string | null;
  description: string | null;
  /** available | paused (Claude) | redeeming … */
  status: string;
  /** Unix seconds. */
  grantedAt: number | null;
  expiresAt: number | null;
  /** Uses left on this credit (Codex: 1; a Claude grant can hold several). */
  resetsLeft: number;
  resetsTotal?: number | null;
  usableNow?: boolean;
}

export interface ResetCreditsView {
  profile: { id: string; name: string };
  provider: ResetCreditsProvider | null;
  supported: boolean;
  unsupportedReason: ResetCreditsUnsupported | null;
  /** null = unknown (read failed / not read yet). */
  availableCount: number | null;
  credits: ResetCredit[];
  /** false: rows may be fewer than availableCount (Codex caps the list, or only the count is known). */
  detailsComplete: boolean;
  fetchedAt: number | null;
  error: string | null;
  account?: { id: string };
  /** Claude: the server offers limit resets to this login at all. */
  offered?: boolean;
  eligible?: boolean;
  ineligibleReason?: string | null;
  atLimit?: boolean;
  cooldownUntil?: number | null;
}

export type ResetOutcome = "reset" | "nothingToReset" | "noCredit" | "alreadyRedeemed" | "cooldown" | "ineligible" | "unavailable";

export type ResetFailure =
  | { outcome: "invalidRequest" }
  | { outcome: "unsupported" }
  | { outcome: "inProgress" }
  | { outcome: "unconfirmed"; code: string };

export type ResetConsumeResult = ResetFailure | {
  outcome: ResetOutcome;
  reason?: string | null;
  resetsLeft?: number | null;
};

/** Only cutex's own pre-dispatch refusals are conclusive. Provider errors can quote unrelated HTTP numbers. */
export function consumeErrorOf(status: number, code: string): ResetFailure {
  if (status === 400 && code === "invalid_request") return { outcome: "invalidRequest" };
  if (status === 409 && code === "reset_credits_unsupported") return { outcome: "unsupported" };
  if (status === 409 && code === "reset_credit_consume_in_progress") return { outcome: "inProgress" };
  return { outcome: "unconfirmed", code };
}

const OUTCOMES: readonly ResetOutcome[] = ["reset", "nothingToReset", "noCredit", "alreadyRedeemed", "cooldown", "ineligible", "unavailable"];

/** Coerce cutex's reply (unknown outcome → keep the retry key). */
export function consumeResultOf(raw: unknown): ResetConsumeResult {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (!OUTCOMES.includes(r.outcome as ResetOutcome)) {
    return { outcome: "unconfirmed", code: typeof r.outcome === "string" ? r.outcome : "" };
  }
  return {
    outcome: r.outcome as ResetOutcome,
    reason: typeof r.reason === "string" ? r.reason : null,
    resetsLeft: typeof r.resetsLeft === "number" ? r.resetsLeft : null,
  };
}

/** Normalize a view (old / partial replies stay safe to render). */
export function resetCreditsViewOf(raw: unknown): ResetCreditsView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const profile = r.profile as { id?: unknown; name?: unknown } | undefined;
  if (!profile || typeof profile.name !== "string") return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const credits = Array.isArray(r.credits)
    ? r.credits.flatMap((c): ResetCredit[] => {
        const x = (c ?? {}) as Record<string, unknown>;
        if (typeof x.id !== "string") return [];
        return [{
          id: x.id,
          title: typeof x.title === "string" ? x.title : null,
          description: typeof x.description === "string" ? x.description : null,
          status: typeof x.status === "string" ? x.status : "available",
          grantedAt: num(x.grantedAt),
          expiresAt: num(x.expiresAt),
          resetsLeft: num(x.resetsLeft) ?? 1,
          resetsTotal: num(x.resetsTotal),
          ...(typeof x.usableNow === "boolean" ? { usableNow: x.usableNow } : {}),
        }];
      })
    : [];
  return {
    profile: { id: typeof profile.id === "string" ? profile.id : profile.name, name: profile.name },
    provider: r.provider === "codex" || r.provider === "claude" || r.provider === "glm" ? r.provider : null,
    supported: r.supported === true,
    unsupportedReason: r.unsupportedReason === "apiKey" || r.unsupportedReason === "zcodeOnly" || r.unsupportedReason === "provider" ? r.unsupportedReason : null,
    availableCount: num(r.availableCount),
    credits,
    detailsComplete: r.detailsComplete === true,
    fetchedAt: num(r.fetchedAt),
    error: typeof r.error === "string" ? r.error : null,
    ...(r.account && typeof (r.account as { id?: unknown }).id === "string" ? { account: { id: (r.account as { id: string }).id } } : {}),
    ...(typeof r.offered === "boolean" ? { offered: r.offered } : {}),
    ...(typeof r.eligible === "boolean" ? { eligible: r.eligible } : {}),
    ...(typeof r.ineligibleReason === "string" ? { ineligibleReason: r.ineligibleReason } : {}),
    ...(typeof r.atLimit === "boolean" ? { atLimit: r.atLimit } : {}),
    ...(num(r.cooldownUntil) !== null ? { cooldownUntil: num(r.cooldownUntil) } : {}),
  };
}

/** Credits that can be used now (not paused, not past their expiry), soonest expiry first; undated last. A view read
 *  before a credit expired still lists it until the next read: `now` leaves it out (review 31faeac72). */
export function usableCredits(view: ResetCreditsView, now = Date.now()): ResetCredit[] {
  return view.credits
    .filter((c) => c.status === "available" && c.resetsLeft > 0 && (c.expiresAt === null || c.expiresAt * 1000 > now))
    .sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
}

/** The soonest expiry among usable credits (unix s), null when none is dated. */
export function soonestExpiry(view: ResetCreditsView, now = Date.now()): number | null {
  return usableCredits(view, now).find((c) => c.expiresAt !== null)?.expiresAt ?? null;
}

/** What a view says is left at `now` (review a014f1e87). `availableCount` counts uses (Codex: one per credit; Claude:
 *  the uses left on its unpaused grants, cutex `claude_resets::Status::available_count`), so a listed credit that has
 *  passed its expiry since the read takes its uses off the count; it never turns into an unlisted one. `pending`: the
 *  list is capped and something expired, so the unlisted ones may have expired too and the count waits for a read. */
export interface CreditsAt {
  usable: ResetCredit[];
  count: number | null;
  unlisted: number;
  pending: boolean;
}

export function creditsAt(view: ResetCreditsView, now = Date.now()): CreditsAt {
  const usable = usableCredits(view, now);
  const expired = view.credits
    .filter((c) => c.status === "available" && c.resetsLeft > 0 && c.expiresAt !== null && c.expiresAt * 1000 <= now)
    .reduce((n, c) => n + c.resetsLeft, 0);
  const count = view.availableCount === null ? null : Math.max(0, view.availableCount - expired);
  const listed = usable.reduce((n, c) => n + c.resetsLeft, 0);
  const unlisted = count !== null && !view.detailsComplete ? Math.max(0, count - listed) : 0;
  return { usable, count, unlisted, pending: expired > 0 && unlisted > 0 };
}

/** The latest expiry a listed credit has passed by `now` (unix s), null when none: each new one is worth a read. */
export function lastPassedExpiry(view: ResetCreditsView, now = Date.now()): number | null {
  let last: number | null = null;
  for (const c of view.credits) {
    if (c.status === "available" && c.resetsLeft > 0 && c.expiresAt !== null && c.expiresAt * 1000 <= now && (last === null || c.expiresAt > last)) last = c.expiresAt;
  }
  return last;
}

/** There is something to use at `now`: a known count above 0 once expired listed credits are taken off (rows may be capped). */
export function hasResetCredits(view: ResetCreditsView | null | undefined, now = Date.now()): boolean {
  return !!view && view.supported && (creditsAt(view, now).count ?? 0) > 0;
}

/**
 * What a 「用一张」 click uses, chosen once, before the confirm dialog, which names it (review a014f1e87: the dialog showed
 * A's expiry and the request, chosen again after it, went to B or to the server's pick once A expired meanwhile):
 * the soonest-expiring usable credit; `credit: null` only when the list is capped and none of the listed ones is usable,
 * so only the count is known and the server picks; null when nothing is left to use.
 */
export function creditTarget(view: ResetCreditsView, now = Date.now()): { credit: ResetCredit | null } | null {
  const at = creditsAt(view, now);
  if (at.usable[0]) return { credit: at.usable[0] };
  return !view.detailsComplete && (at.count ?? 0) > 0 ? { credit: null } : null;
}

/** Which credit id a click at `now` would use (null = the server picks, or nothing is left). */
export function creditToUse(view: ResetCreditsView, now = Date.now()): string | null {
  return creditTarget(view, now)?.credit?.id ?? null;
}

/** A read that says for certain nothing can be used: the account no longer supports resets, or it holds none (review
 *  6cd527efa: a count-only reply of 0 was let through). A count left unknown (null: the read failed) rules nothing out. */
export function readRulesOutUse(latest: ResetCreditsView): boolean {
  return !latest.supported || latest.availableCount === 0;
}

/** The chosen credit can still be used at `now`, as `latest` (a newer read, when there is one) lists it. */
export function targetStillUsable(credit: ResetCredit, latest: ResetCreditsView | null | undefined, now = Date.now()): "ok" | "expired" | "gone" {
  if (credit.expiresAt !== null && credit.expiresAt * 1000 <= now) return "expired";
  if (!latest) return "ok";
  if (readRulesOutUse(latest)) return "gone";
  const row = latest.credits.find((c) => c.id === credit.id);
  if (!row) return latest.detailsComplete ? "gone" : "ok";
  if (row.expiresAt !== null && row.expiresAt * 1000 <= now) return "expired";
  return row.status === "available" && row.resetsLeft > 0 ? "ok" : "gone";
}

/** Idempotency key for one click (retries of that click reuse it). */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function validIdempotencyKey(key: string): boolean {
  return /^[A-Za-z0-9_-]{8,64}$/.test(key);
}
