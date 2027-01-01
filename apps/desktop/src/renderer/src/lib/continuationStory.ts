// r357 (owner 2026-12-28: 「界面说人话」): a continuation's state in plain words from its public facts
// (shared/continuationFacts). A stalled delegation reads 「75 分钟没有进展，已暂停 · 已通知 Alice 决定」 instead of
// 「连续 8 次没有新进展，已暂停」; a wait says what it waits for and until when (「等待命令结束 · 最长到 14:30」).
// Only a delivered notice reads 已通知 (contract: not 已读, and a hidden recipient is never named); without a progress
// time the line counts wakes instead. Pure (test/continuationStory.test.ts); older hosts (no facts) keep the old words.
import type { ContinuationFacts, NotifyState, WaitKind } from "../../../shared/continuationFacts";
import { minutesSince } from "../../../shared/continuationFacts";
import { formatAbsolute, formatAt } from "./time";

type T = (key: string, vars?: Record<string, string | number>) => string;

/** A span in words: 「75 分钟」 under two hours, else whole hours, else whole days. */
export function spanWords(t: T, minutes: number): string {
  if (minutes < 120) return t("delegation.cont.span.minutes", { n: minutes });
  if (minutes < 48 * 60) return t("delegation.cont.span.hours", { n: Math.floor(minutes / 60) });
  return t("delegation.cont.span.days", { n: Math.floor(minutes / 1440) });
}

const NOTIFY_KEY: Record<Exclude<NotifyState, "delivered">, string> = {
  pending: "delegation.cont.notify.pending",
  peerAccepted: "delegation.cont.notify.peerAccepted",
  queued: "delegation.cont.notify.queued",
  blocked: "delegation.cont.notify.blocked",
  failed: "delegation.cont.notify.failed",
};

/** Who was told, as far as the host says: 「已通知 Alice 决定」 only once delivered; otherwise the stage it reached. */
export function noticeWords(t: T, facts: ContinuationFacts): string | null {
  const n = facts.notification;
  if (!n?.state) return null;
  if (n.state === "delivered") return n.recipientLabel ? t("delegation.cont.notify.delivered", { name: n.recipientLabel }) : t("delegation.cont.notify.deliveredHidden");
  return t(NOTIFY_KEY[n.state]);
}

export interface PausedStory {
  /** For a row (the delegation is named beside it): 「75 分钟没有进展，已暂停」. */
  short: string;
  /** Standing alone: 「这条委托 75 分钟没有进展，已暂停」. */
  full: string;
  /** 「已通知 Alice 决定」 / the notice's stage; null when the host says nothing about one. */
  notice: string | null;
  /** Hover: how long it has been paused, the notice's time. */
  tip: string[];
}

/** A paused continuation in words (stall: no progress for a time, or N wakes without progress; another reason: the
 *  generic 自动继续已暂停). `fallbackWakes`: the count to name when the host gives neither a time nor a count. */
export function pausedStory(t: T, facts: ContinuationFacts, now: number, fallbackWakes: number): PausedStory {
  const idle = minutesSince(facts.lastProgressAt, now);
  const stall = facts.pauseReason === "stall";
  const [short, full] = !stall ? [t("delegation.status.continuationPaused"), t("delegation.status.continuationPaused")]
    : idle !== null ? [t("delegation.cont.stallForShort", { time: spanWords(t, idle) }), t("delegation.cont.stallFor", { time: spanWords(t, idle) })]
    : [t("delegation.cont.stallWakesShort", { n: facts.emptyWakes ?? facts.stallThreshold ?? fallbackWakes }), t("delegation.cont.stallWakes", { n: facts.emptyWakes ?? facts.stallThreshold ?? fallbackWakes })];
  const paused = minutesSince(facts.pausedAt, now);
  const noticeAt = facts.notification?.at ? Date.parse(facts.notification.at) : NaN;
  const tip = [
    paused !== null ? t("delegation.cont.pausedFor", { time: spanWords(t, paused) }) : null,
    Number.isFinite(noticeAt) ? t("delegation.cont.notify.at", { time: formatAbsolute(noticeAt / 1000) }) : null,
  ].filter((s): s is string => !!s);
  return { short, full, notice: noticeWords(t, facts), tip };
}

export type ConditionWaitKey = "delegation.cont.wait.command" | "delegation.cont.wait.processExit" | "delegation.cont.wait.file" | "delegation.cont.wait.http"
  | "delegation.cont.wait.interrupted" | "delegation.cont.wait.interruptedSoon" | "delegation.cont.wait.other";
export const CONDITION_WAIT_KEY: Partial<Record<WaitKind, ConditionWaitKey>> = {
  command: "delegation.cont.wait.command",
  processExit: "delegation.cont.wait.processExit",
  file: "delegation.cont.wait.file",
  http: "delegation.cont.wait.http",
  // r357 A r3: the condition was lost; it wakes once, interrupted, at its deadline (neutral words; never offered).
  interrupted: "delegation.cont.wait.interrupted",
  other: "delegation.cont.wait.other",
};

/** A condition wait's words: what it waits for (command / process / file / local service), a lost condition with the
 *  time it will be interrupted (「等待条件已丢失，将在 14:30 中断并唤醒」), or a kind this app does not know. Null for
 *  after / children (they keep theirs) and older hosts. */
export function conditionWait(facts: ContinuationFacts | null, now: number): { key: ConditionWaitKey | "delegation.cont.wait.interruptedAt"; time?: string } | null {
  const key = facts?.waitKind ? CONDITION_WAIT_KEY[facts.waitKind] : undefined;
  if (!key) return null;
  if (key === "delegation.cont.wait.interrupted") {
    const at = facts?.deadlineAt ? Date.parse(facts.deadlineAt) : NaN;
    // The host wakes it at max(now, deadline): a deadline already passed reads 「即将中断并唤醒」, never a past time.
    if (Number.isFinite(at) && at > now) return { key: "delegation.cont.wait.interruptedAt", time: formatAt(at / 1000, now) };
    if (Number.isFinite(at)) return { key: "delegation.cont.wait.interruptedSoon" };
  }
  return { key };
}

/** 「最长到 14:30」 for a wait with an outer deadline (the exact time on hover), else null. A lost condition names its
 *  time in its own words (conditionWait): no 最长到 then (text ""), the exact time still on hover. */
export function deadlineWords(t: T, facts: ContinuationFacts | null, now: number): { text: string; exact: string } | null {
  const at = facts?.deadlineAt ? Date.parse(facts.deadlineAt) : NaN;
  if (!Number.isFinite(at)) return null;
  const exact = t("delegation.cont.deadline", { time: formatAbsolute(at / 1000) });
  return { text: facts?.waitKind === "interrupted" ? "" : t("delegation.cont.deadline", { time: formatAt(at / 1000, now) }), exact };
}
