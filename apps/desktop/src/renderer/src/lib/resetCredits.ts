// 额度重置券 (cutex `profile-reset-credits`, docs/design/012-reset-credits.md): one shared view per host +
// profile, read on demand (a popover / settings row / exhausted strip mounting), never polled: cutex caches
// 60 s per account. Using one = the owner's click → app confirm dialog naming the account → consume with a
// fresh idempotency key → outcome toast → re-read the credits and the quota.
import { create } from "zustand";
import type { MessageKey } from "../i18n";
import { confirmDialog } from "./contextMenu";
import { hostApi } from "./hostLists";
import { showShelfToast } from "./shelves";
import { withCode } from "./unknownCode";
import { creditTarget, creditsAt, hasResetCredits as hasCredits, newIdempotencyKey, readRulesOutUse, soonestExpiry, targetStillUsable, type ResetCredit, type ResetCreditsView, type ResetOutcome } from "../../../shared/resetCredits";
import { useEffect } from "react";

export { RESET_CREDITS_FEATURE, hasResetCredits } from "../../../shared/resetCredits";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** How long a view is reused before a mount reads again (cutex caches 60 s itself). */
const FRESH_MS = 60_000;

const keyOf = (hostId: string, profile: string) => `${hostId}\u0000${profile}`;
const without = <V,>(record: Record<string, V>, key: string): Record<string, V> => {
  if (!(key in record)) return record;
  const { [key]: _gone, ...rest } = record;
  return rest;
};

interface ResetState {
  views: Record<string, ResetCreditsView | null>;
  /** A read that failed before any view was known (with a view, the error is shown on it). */
  errors: Record<string, string>;
  loading: Record<string, boolean>;
  using: Record<string, boolean>;
}

export const useResetCredits = create<ResetState>(() => ({ views: {}, errors: {}, loading: {}, using: {} }));
const loadedAt = new Map<string, number>();
const inflight = new Map<string, Promise<void>>();

export function loadResetCredits(hostId: string, profile: string, refresh = false): Promise<void> {
  const key = keyOf(hostId, profile);
  const running = inflight.get(key);
  if (running && !refresh) return running;
  const at = loadedAt.get(key);
  if (!refresh && at !== undefined && Date.now() - at < FRESH_MS) return Promise.resolve();
  useResetCredits.setState((s) => ({ loading: { ...s.loading, [key]: true } }));
  const p = hostApi(hostId)
    .profileResetCredits(profile, refresh)
    .then(
      (view) => {
        loadedAt.set(key, Date.now());
        useResetCredits.setState((s) => ({ views: { ...s.views, [key]: view }, errors: without(s.errors, key) }));
      },
      (e: unknown) => {
        loadedAt.set(key, Date.now());
        const prev = useResetCredits.getState().views[key];
        const error = e instanceof Error ? e.message : String(e);
        // Keep what we knew; show the failure on it. Nothing known yet: the row says it could not read them.
        if (prev) useResetCredits.setState((s) => ({ views: { ...s.views, [key]: { ...prev, error } } }));
        else useResetCredits.setState((s) => ({ errors: { ...s.errors, [key]: error } }));
      },
    )
    .finally(() => {
      inflight.delete(key);
      useResetCredits.setState((s) => ({ loading: { ...s.loading, [key]: false } }));
    });
  inflight.set(key, p);
  return p;
}

/** The view for `profile` on `hostId`, read when `enabled` and not fresh. undefined = not read yet (`error`: the read failed). */
export function useProfileResetCredits(hostId: string, profile: string | null, enabled: boolean): { view: ResetCreditsView | null | undefined; error: string | null; loading: boolean; using: boolean } {
  const key = profile ? keyOf(hostId, profile) : "";
  const view = useResetCredits((s) => (key ? s.views[key] : undefined));
  const error = useResetCredits((s) => (key ? s.errors[key] ?? null : null));
  const loading = useResetCredits((s) => !!(key && s.loading[key]));
  const using = useResetCredits((s) => !!(key && s.using[key]));
  useEffect(() => {
    if (enabled && profile) void loadResetCredits(hostId, profile);
  }, [enabled, hostId, profile]);
  return { view: enabled ? view : undefined, error: enabled && view === undefined ? error : null, loading, using };
}

/** "5月 3日" / "May 3" (+ time when within two days). */
export function expiryText(expiresAt: number, locale: string, now = Date.now()): string {
  const d = new Date(expiresAt * 1000);
  const soon = expiresAt * 1000 - now < 2 * 86_400_000;
  return soon ? d.toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString(locale, { month: "short", day: "numeric" });
}

/** Within two days of its expiry: the popover's detail and line make it stand out (same bound as expiryText). */
export function expiresSoon(expiresAt: number, now = Date.now()): boolean {
  return expiresAt * 1000 - now < 2 * 86_400_000;
}

/** Local date and time, always both: 「12月27日 14:00」 (the popover's credit detail). */
export function expiryFull(at: number, locale: string): string {
  return new Date(at * 1000).toLocaleString(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** One line at `now`: 「重置券 2 张 · 最早 5月 3日 到期」 / 「没有重置券」 / why it is not supported. Credits past their
 *  expiry since the read are off the count; when unlisted ones may have expired too: 「重置券最多 N 张 · 待刷新」. */
export function summaryText(view: ResetCreditsView, t: T, locale: string, now = Date.now()): string {
  if (!view.supported) return t(`resets.unsupported.${view.unsupportedReason ?? "provider"}` as MessageKey);
  const at = creditsAt(view, now);
  if (at.count === null) return view.error ? t("resets.unknown") : t("resets.loading");
  if (at.count <= 0) return t("resets.none");
  if (at.pending) return t("resets.countPending", { n: at.count });
  const soonest = soonestExpiry(view, now);
  return soonest !== null ? t("resets.countExpiring", { n: at.count, at: expiryText(soonest, locale, now) }) : t("resets.count", { n: at.count });
}

/** Whose limits a use resets: Codex = this profile's ChatGPT login; Claude = the Claude account (shared by its profiles). */
export function accountText(view: ResetCreditsView, t: T): string {
  if (view.provider === "claude") {
    const id = view.account?.id ?? "default";
    return id === "default" ? t("resets.account.claudeDefault") : t("resets.account.claude", { id });
  }
  return t("resets.account.codex", { profile: view.profile.name });
}

/** The confirm dialog's text (cannot be undone; which account; what is left at `now`; when the credit it uses expires). */
export function confirmText(view: ResetCreditsView, credit: ResetCredit | null, t: T, locale: string, now = Date.now()): string {
  const at = creditsAt(view, now);
  const n = at.count ?? 0;
  const expires = credit?.expiresAt ? expiryText(credit.expiresAt, locale, now) : null;
  const left = at.pending
    ? expires ? t("resets.confirm.leftPendingExpiring", { n, at: expires }) : t("resets.confirm.leftPending", { n })
    : expires ? t("resets.confirm.leftExpiring", { n, at: expires }) : t("resets.confirm.left", { n });
  const lines = [
    t("resets.confirm.title"),
    t("resets.confirm.account", { account: accountText(view, t) }),
    t(view.provider === "claude" ? "resets.confirm.effectClaude" : "resets.confirm.effectCodex"),
    left,
    t("resets.confirm.final"),
  ];
  return [lines[0], lines.slice(1).join("\n")].join("\n\n");
}

export function outcomeText(outcome: ResetOutcome, t: T, left: number | null): string {
  if (outcome === "reset" || outcome === "alreadyRedeemed") return left !== null ? t("resets.outcome.resetLeft", { n: left }) : t("resets.outcome.reset");
  return t(`resets.outcome.${outcome}` as MessageKey);
}

// A click whose reply never came may still have used a credit: its retry reuses the key, so cutex /
// the provider answer alreadyRedeemed instead of using a second one.
const uncertainKeys = new Map<string, { key: string; at: number }>();
const RETRY_KEY_MS = 15 * 60_000;

/** Not used: say why and read the credits again, so the owner decides on the latest list. */
function stopUse(hostId: string, profile: string, text: string): void {
  showShelfToast(text);
  void loadResetCredits(hostId, profile, true);
}

/**
 * The owner clicked 「用一张」: confirm, use, toast, re-read. Never called without a click. The credit is chosen once, before
 * the dialog that names its expiry, and that one is what the request asks for (review a014f1e87). Past its expiry or no
 * longer listed by the time the owner confirms: nothing is used, the owner is told and the credits are read again;
 * never another credit, and never the server's pick unless only the count was known when the dialog opened.
 */
export async function spendResetCredit(o: { hostId: string; profile: string; view: ResetCreditsView; t: T; locale: string; afterReset?: () => void }): Promise<void> {
  const { hostId, profile, view, t, locale } = o;
  const key = keyOf(hostId, profile);
  if (useResetCredits.getState().using[key]) return;
  const shownAt = Date.now();
  const target = creditTarget(view, shownAt);
  // Every listed credit has passed its expiry (the line had not caught up yet): nothing to confirm.
  if (!target) return stopUse(hostId, profile, t("resets.stopped.gone"));
  const ok = await confirmDialog(confirmText(view, target.credit, t, locale, shownAt), true, { ok: t("resets.confirm.ok"), cancel: t("dialog.cancel") });
  if (!ok) return;
  if (useResetCredits.getState().using[key]) return;
  const latest = useResetCredits.getState().views[key];
  if (target.credit) {
    const still = targetStillUsable(target.credit, latest, Date.now());
    const expiresAt = target.credit.expiresAt;
    if (still === "expired" && expiresAt !== null) return stopUse(hostId, profile, t("resets.stopped.expired", { at: expiryFull(expiresAt, locale) }));
    if (still !== "ok") return stopUse(hostId, profile, t("resets.stopped.gone"));
  } else if (latest && latest !== view && (readRulesOutUse(latest) || creditsAt(latest, Date.now()).count === 0)) {
    return stopUse(hostId, profile, t("resets.stopped.gone"));
  }
  const pending = uncertainKeys.get(key);
  const idempotencyKey = pending && Date.now() - pending.at < RETRY_KEY_MS ? pending.key : newIdempotencyKey();
  uncertainKeys.set(key, { key: idempotencyKey, at: pending?.key === idempotencyKey ? pending.at : Date.now() });
  useResetCredits.setState((s) => ({ using: { ...s.using, [key]: true } }));
  try {
    const result = await hostApi(hostId).consumeResetCredit(profile, { idempotencyKey, creditId: target.credit?.id ?? null });
    if (result.outcome === "unconfirmed" || result.outcome === "inProgress") {
      showShelfToast(result.outcome === "inProgress"
        ? t("resets.outcome.inProgress")
        : withCode(t, t("resets.outcome.unconfirmed"), result.code));
      return;
    }
    uncertainKeys.delete(key);
    if (result.outcome === "invalidRequest" || result.outcome === "unsupported") {
      const error = t(result.outcome === "unsupported" ? "resets.outcome.unsupported" : "resets.outcome.invalidRequest");
      showShelfToast(t("resets.outcome.failed", { error }));
      return;
    }
    // Only cutex's own figure, or a count that was certain: an upper bound awaiting a read (「最多 N 张」) says no
    // number after the use (review 6cd527efa: 「最多 3 张」 became 「还剩 2 张」).
    const counted = creditsAt(view, shownAt);
    const left = result.resetsLeft ?? (counted.count !== null && !counted.pending ? Math.max(0, counted.count - 1) : null);
    showShelfToast(outcomeText(result.outcome, t, result.outcome === "reset" || result.outcome === "alreadyRedeemed" ? left : null));
    if (result.outcome === "reset" || result.outcome === "alreadyRedeemed") o.afterReset?.();
  } catch {
    showShelfToast(t("resets.outcome.unconfirmed"));
  } finally {
    useResetCredits.setState((s) => ({ using: { ...s.using, [key]: false } }));
    void loadResetCredits(hostId, profile, true);
  }
}

/** The exhausted strip shows: the feature is on, a window is used up, and the account holds credits. */
export function useResetOffer(hostId: string, profile: string | null, enabled: boolean): boolean {
  const { view } = useProfileResetCredits(hostId, profile, enabled);
  return enabled && hasCredits(view);
}
