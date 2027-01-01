// r290 P14 yielded wait (continuationWait): what follows the status word. Pure, so tests and the views agree.
import type { ContinuationWait } from "../../../shared/ipc";
import { formatAt } from "./time";
import { continuationFacts } from "../../../shared/continuationFacts";
import { CONDITION_WAIT_KEY, conditionWait } from "./continuationStory";

export type ContinuationTrailing =
  | { key: "delegation.cont.inMinutes" | "delegation.cont.inHours"; n: number }
  | { key: "delegation.cont.at" | "delegation.cont.quotaAt"; time: string }
  | { key: "delegation.cont.quotaUnknown" | "delegation.cont.overdue" | "delegation.cont.children" | "delegation.cont.jobs" }
  // r357 condition waits (a command, a process, a file, a local service); the deadline follows in the views.
  | { key: "delegation.cont.wait.command" | "delegation.cont.wait.processExit" | "delegation.cont.wait.file" | "delegation.cont.wait.http"
      | "delegation.cont.wait.interrupted" | "delegation.cont.wait.interruptedSoon" | "delegation.cont.wait.other" }
  // r357 A r3: the condition was lost; it wakes once, interrupted, at {time}.
  | { key: "delegation.cont.wait.interruptedAt"; time: string };

/** The light row's own kinds (r290 P14 and the condition waits); any other kind is shown neutrally. */
const ROW_KINDS = new Set(["after", "children", "jobs", "command", "processExit", "file", "http", "interrupted"]);

/** Wakes in a row without new progress that pause a delegation (owner 2026-11-28; cutex STALL_WAKES). Ask rows do not
 *  carry it; the tree's `stallThreshold` wins where it is read. */
export const STALL_WAKES = 8;

/** Why a paused wait paused (delegation-continuation-stall-v1): `stall` / `quota`, else null (an unknown or missing reason). */
export function pauseReasonOf(cont: Pick<ContinuationWait, "state" | "pauseReason"> | null | undefined): "stall" | "quota" | null {
  if (cont?.state !== "paused") return null;
  return cont.pauseReason === "stall" || cont.pauseReason === "quota" ? cont.pauseReason : null;
}

/** Older hosts also used "quota" for a precautionary pause. Only a provider error has the retry field. */
export function providerLimitWait(cont: ContinuationWait | null | undefined): boolean {
  return pauseReasonOf(cont) === "quota" && typeof cont?.canResume === "boolean";
}

/** Reasons a host may give for a wait that has not continued (continuationWait.blockedReason); others show none. */
export const CONTINUATION_BLOCKED_REASONS = [
  "quota", "login", "runtimeDown", "budget", "runtimeOffline", "reconnecting", "paused", "planMode", "profileSwitchPending",
  "targetBusy", "admission", "routing", "runtimeUnsupported", "reconciling",
] as const;
export type ContinuationBlockedReason = (typeof CONTINUATION_BLOCKED_REASONS)[number];

/** The message key of a known blocked reason (admission and routing share one: both wait for permission to start). */
export function blockedReasonKey(reason: string | null | undefined): `delegation.cont.blocked.${Exclude<ContinuationBlockedReason, "routing">}` | null {
  if (!reason || !(CONTINUATION_BLOCKED_REASONS as readonly string[]).includes(reason)) return null;
  return `delegation.cont.blocked.${reason === "routing" ? "admission" : (reason as Exclude<ContinuationBlockedReason, "routing">)}`;
}

/** A timed wait whose time has passed while it still waits: no turn has started (owner 2026-11-25: never 「即将」 then). */
export function continuationOverdue(cont: ContinuationWait, now: number): boolean {
  if (cont.state !== "waiting" || cont.kind === "children" || cont.kind === "jobs") return false;
  const at = cont.nextWakeAt ? Date.parse(cont.nextWakeAt) : NaN;
  return Number.isFinite(at) && at <= now;
}

/**
 * A timed wait (owner 2026-11-25): within the hour 「约 N 分钟后继续」, within 24 h 「约 N 小时后继续」, later
 * 「预计 {time} 继续」 (the exact time is on hover); once the time has passed and nothing started
 * 「已到时间，还未继续」. Event waits say what they wait for (「等待子委托完成」). Nothing for ready / limited (the word
 * says it) or a timed wait without a time.
 */
export function continuationTrailing(cont: ContinuationWait, now: number): ContinuationTrailing | null {
  if (providerLimitWait(cont)) {
    const reset = cont.nextWakeAt ? Date.parse(cont.nextWakeAt) : NaN;
    return Number.isFinite(reset) ? { key: "delegation.cont.quotaAt", time: formatAt(reset / 1000, now) } : { key: "delegation.cont.quotaUnknown" };
  }
  if (cont.state !== "waiting") return null;
  const condition = conditionWait(continuationFacts(cont), now);
  if (condition) return condition.time !== undefined ? { key: "delegation.cont.wait.interruptedAt", time: condition.time } : { key: condition.key as "delegation.cont.wait.command" };
  if (cont.kind === "children") return { key: "delegation.cont.children" };
  if (cont.kind === "jobs") return { key: "delegation.cont.jobs" };
  // A light row without the tree's facts: its own kind (the time of a lost condition is on the tree node).
  const own = CONDITION_WAIT_KEY[cont.kind as keyof typeof CONDITION_WAIT_KEY];
  if (own) return { key: own };
  const at = cont.nextWakeAt ? Date.parse(cont.nextWakeAt) : NaN;
  if (!Number.isFinite(at)) return ROW_KINDS.has(cont.kind) ? null : { key: "delegation.cont.wait.other" };
  if (at <= now) return { key: "delegation.cont.overdue" };
  const min = Math.ceil((at - now) / 60_000);
  if (min < 60) return { key: "delegation.cont.inMinutes", n: min };
  if (min < 24 * 60) return { key: "delegation.cont.inHours", n: Math.round(min / 60) };
  return { key: "delegation.cont.at", time: formatAt(at / 1000, now) };
}
