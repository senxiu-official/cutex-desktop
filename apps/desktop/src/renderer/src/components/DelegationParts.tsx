// Small pieces shared by the delegation card, the received delegation rows, the overview and the
// capsule: the status mark (glyph + word — never colour alone) and the "#N" tag that jumps to a card.
import type { ContinuationWait } from "../../../shared/ipc";
import type { DelegationStatus, DelegationWait, StatusGlyph, StatusTone } from "../lib/delegations";
import { blockedReasonKey, continuationOverdue, continuationTrailing, pauseReasonOf, STALL_WAKES } from "../lib/continuationWait";
import { formatAbsolute, formatAt, useClock } from "../lib/time";
import { useStatusWord } from "../lib/delegationsView";
import { STATUS_TIP_WORD } from "../lib/statusTip";
import { taskTag } from "../lib/tasks";
import { useI18n } from "../i18n";

const TONE: Record<StatusTone, string> = {
  warn: "text-warn",
  muted: "text-muted",
  accent: "text-accent",
  green: "text-ok",
  danger: "text-danger",
  neutral: "text-subtle",
};

export function DelegationGlyph({ glyph, tone, size = 12 }: { glyph: StatusGlyph; tone: StatusTone; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} className={`shrink-0 ${TONE[tone]} ${glyph === "pulse" ? "motion-safe:animate-pulse" : ""}`} aria-hidden>
      {glyph === "hollow" && <circle cx="8" cy="8" r="5" />}
      {glyph === "dot" && <circle cx="8" cy="8" r="5" fill="currentColor" stroke="none" />}
      {glyph === "pulse" && <circle cx="8" cy="8" r="5" fill="currentColor" stroke="none" />}
      {glyph === "check" && <path d="m3.5 8.5 3 3 6-7" />}
      {glyph === "cross" && <path d="m4.5 4.5 7 7m0-7-7 7" />}
      {/* Stopped (owner 2026-10-23: the dashed ring read as a spinner): a circle with a stop square, static. */}
      {glyph === "ring" && (
        <>
          <circle cx="8" cy="8" r="5.5" />
          <rect x="6" y="6" width="4" height="4" rx="0.5" fill="currentColor" stroke="none" />
        </>
      )}
    </svg>
  );
}

/**
 * Glyph + word (+ trailing, e.g. "· 12s"). `error` (the attempt's lastError) underlines the word
 * with dots and shows on hover.
 */
/** What a `waitingForEvent` status waits for: "等 1 个作业 · 最晚 06:11" (null with neither fact). */
export function useWaitText(): (wait: DelegationWait | undefined) => string | null {
  const { t } = useI18n();
  return (wait) => {
    if (!wait) return null;
    const at = wait.timeoutAt ? Date.parse(wait.timeoutAt) : NaN;
    const parts = [
      wait.jobs === null ? null : wait.jobs === 1 ? t("delegation.wait.job") : t("delegation.wait.jobs", { n: wait.jobs }),
      Number.isFinite(at) ? t("delegation.wait.until", { time: formatAt(at / 1000, Date.now()) }) : null,
    ].filter(Boolean);
    return parts.length ? parts.join(" · ") : null;
  };
}

/**
 * A yielded wait (r290 P14) as words: the text after the status word ("约 14:15 继续", "等子委托完成"; null when
 * there is nothing to add) and its hover hint. Re-renders on the shared 30 s clock while it shows a time.
 */
export function useContinuationText(cont: ContinuationWait | undefined, legacy?: DelegationWait): { trailing: string | null; hint: string | undefined; overdue: boolean } {
  const { t } = useI18n();
  const now = useClock(!!cont?.nextWakeAt);
  if (!cont) return { trailing: null, hint: undefined, overdue: false };
  const p = continuationTrailing(cont, now);
  const overdue = continuationOverdue(cont, now);
  const form = p === null ? null : p.key === "delegation.cont.inMinutes" || p.key === "delegation.cont.inHours" ? t(p.key, { n: p.n }) : p.key === "delegation.cont.at" ? t(p.key, { time: p.time }) : t(p.key);
  // The host's reason a wait has not continued (continuationWait.blockedReason, newer hosts only).
  const reasonKey = blockedReasonKey(cont.blockedReason);
  // A job await's own time limit stays beside the form (「等作业完成 · 最晚 06:11」), its note and exact time on hover.
  const limit = legacy?.timeoutAt ? Date.parse(legacy.timeoutAt) : NaN;
  const until = Number.isFinite(limit) ? t("delegation.wait.until", { time: formatAt(limit / 1000, now) }) : null;
  const trailing = [form, until].filter(Boolean).join(" · ") || null;
  const wake = cont.nextWakeAt ? Date.parse(cont.nextWakeAt) : NaN;
  const paused = cont.state === "paused" ? pauseReasonOf(cont) : null;
  const lead = cont.state === "paused" ? "delegation.cont.hintPaused" : cont.state === "limited" ? "delegation.cont.hintLimited" : cont.state === "ready" ? "delegation.cont.hintReady" : overdue ? "delegation.cont.hintOverdue" : cont.kind === "children" ? "delegation.cont.hintChildren" : cont.kind === "jobs" ? "delegation.cont.hintJobs" : "delegation.cont.hintAfter";
  const hint = [
    t(lead),
    paused === "stall" ? t("delegation.cont.pausedStall", { n: STALL_WAKES }) : paused === "quota" ? t("delegation.cont.pausedQuota") : null,
    reasonKey && cont.state !== "limited" && cont.state !== "paused" ? t("delegation.cont.blockedBy", { reason: t(reasonKey) }) : null,
    cont.state === "waiting" && Number.isFinite(wake) ? t("delegation.cont.wakeAt", { time: formatAbsolute(wake / 1000) }) : null,
    legacy?.note ?? null,
    Number.isFinite(limit) ? t("delegation.wait.until", { time: formatAbsolute(limit / 1000) }) : null,
  ].filter(Boolean).join("\n");
  return { trailing, hint, overdue };
}

/** The hover text of a delegation's status word: the continuation, wait or status hint (undefined: none). */
export function useDelegationStatusHint(status: DelegationStatus): string | undefined {
  const { t } = useI18n();
  const cont = useContinuationText(status.cont, status.wait);
  if (status.cont) return cont.hint;
  const deadline = status.wait?.timeoutAt ? Date.parse(status.wait.timeoutAt) : NaN;
  if (status.wait) return [t("delegation.wait.hint"), status.wait.note, Number.isFinite(deadline) ? formatAbsolute(deadline / 1000) : null].filter(Boolean).join("\n");
  return hintText(status, t);
}

interface StatusMarkProps {
  status: DelegationStatus;
  name: string;
  trailing?: string | null;
  error?: string | null;
  className?: string;
  /** More hover lines after the status's own (components/DelegationStatusMarkFor: the children a wait is bound to). */
  extraHint?: string | null;
}

export function DelegationStatusMark({ status, name, trailing, error, className = "", extraHint }: StatusMarkProps) {
  const word = useStatusWord()(status, name);
  // A delegation_await: what it waits for in place of any time (its attempt's run time is the finished turn's).
  const waitText = useWaitText()(status.wait);
  if (status.wait) trailing = waitText;
  const own = useDelegationStatusHint(status);
  const hint = [own, extraHint].filter(Boolean).join("\n") || undefined;
  // A yielded wait (r290 P14): when it continues in place of the ended attempt's run time.
  const cont = useContinuationText(status.cont, status.wait);
  if (status.cont) trailing = cont.trailing;
  const tip = [hint, error].filter(Boolean).join("\n") || undefined;
  // The word stays whole only beside a wait text (a bare 自动继续已到期 truncates like any word).
  // A code this app does not know stays whole too (owner 2026-12-06): the title gives way, not 「状态无法识别（telep…」.
  const long = (!!status.wait && !status.cont) || (!!status.cont && !!trailing) || !!status.code;
  const wordTone = status.dangerText ? "text-danger" : status.tone === "danger" ? "text-danger" : status.tone === "warn" ? "text-warn" : "text-muted";
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 ${className}`}>
      <DelegationGlyph glyph={status.glyph} tone={status.tone} />
      {/* A wait's text is longer than a time: it gives way first, the status word stays whole. */}
      <span className={`${long ? "shrink-0" : "truncate"} ${wordTone} ${tip ? STATUS_TIP_WORD : ""}`} data-tip={tip} data-delegation-status-word="">
        {word}
      </span>
      {/* Past its time and still waiting: a muted warning (owner 2026-11-25), never 「即将」. */}
      {trailing && <span className={`${long ? "min-w-0 truncate" : "shrink-0"} ${status.cont && cont.overdue ? "text-warn-text/80" : "text-subtle"} tabular-nums`} data-cont-overdue={status.cont && cont.overdue ? "" : undefined} data-tip={long ? hint : undefined}>· {trailing}</span>}
    </span>
  );
}

/** The short tag of a delegation (lib/tasks taskTag); with `onJump` a link (to the card). Design 040 §2: accent text, not a chip. */
export function DelegationTag({ askId, onJump }: { askId: string; onJump?: () => void }) {
  const tag = taskTag(askId);
  const className = "shrink-0 font-medium text-accent tabular-nums";
  if (!onJump)
    return (
      <span className={className} title={tag.label} data-delegation-tag="">
        {tag.label}
      </span>
    );
  return (
    <span
      role="link"
      tabIndex={0}
      onClick={(e) => (e.stopPropagation(), onJump())}
      onKeyDown={(e) => e.key === "Enter" && (e.stopPropagation(), onJump())}
      className={`${className} cursor-pointer hover:underline`}
      data-delegation-tag=""
      title={tag.label}
    >
      {tag.label}
    </span>
  );
}

/** One hop is every peer ask (the globe already says so); only show multi-hop routes. */
export function DelegationHops({ hops }: { hops: number | null | undefined }) {
  const { t } = useI18n();
  if (!hops || hops < 2) return null;
  return (
    <span className="shrink-0 text-caption/[inherit] text-subtle tabular-nums" title={t("delegation.peer.hopsTitle", { n: hops })} data-testid="delegation-hops">
      {t("delegation.peer.hops", { n: hops })}
    </span>
  );
}

/** The hover explanation of a status (lib/delegations `StatusHint`): its `at` values as local date-times. */
function hintText(status: DelegationStatus, t: ReturnType<typeof useI18n>["t"]): string | undefined {
  const hint = status.hint;
  if (!hint) return undefined;
  const at = Object.fromEntries(Object.entries(hint.at ?? {}).map(([k, iso]) => {
    const ms = Date.parse(iso);
    return [k, Number.isFinite(ms) ? formatAbsolute(ms / 1000) : iso];
  }));
  return t(hint.key as Parameters<typeof t>[0], { ...hint.vars, ...at });
}
