// 统计 · activity (owner 2026-12-07): counts over the project log rows a page has loaded (`GET /v2/projects/{id}/events`,
// projectEvents.ts) — 回合 / 委托 / 作业 and the members that were active in the last N days. Pure; shared by the phone
// (cutex-mobile screens/ProjectStats) and the desktop, so both read the same field names and meanings. Counts cover
// only the rows loaded: `coversWindow` says whether those reach back to the window start.
//
// Kind mapping (cutex-desktop docs/design/022 「kind / status」 table):
// - turns: one row per ended turn — `turn.completed`, `turn.failed`, `turn.interrupted`. failed = `turn.failed`;
//   interrupted = `turn.interrupted` (not a failure).
// - delegations: `ask.created` / `ask.answered` / `ask.failed` / `ask.closed`, one per distinct `refs.askId` (a row
//   without an ask id counts as its own delegation). The desktop's meanings (modules/projects/overviewModel closedKind):
//   failed = its execution is `failed`: an `ask.failed` row (cutex `ask/stateChanged`) whose status, the execution
//            state, is `failed` (`interrupted` is not a failure; a row without a status proves nothing);
//   done   = not failed, and closed `completed` / `accepted` (an `ask.closed` row's status is the close outcome).
//   The log has no stuck / blocked state: the desktop's 异常 comes from the delegation tree's signals
//   (delegationSignals / isDelegationAnomaly below), not from these rows.
// - jobs: `job.finished` (no start rows today), one per distinct `refs.jobId` (a row without one counts alone). The
//   status is the Job Service's terminal state (desktop lib/jobs.ts JOB_STATES / jobStatus):
//   failed = `failed`, or `exited` with a non-zero exit code (the row's detail reads `exit N`);
//   cancelled = `cancelled`; interrupted = `interrupted`; unconfirmed = `unconfirmed` / `launch_unknown` and any state
//   the Job Service table does not know (the desktop reads those 结果未确认). None of these three is a failure.
// - activeMembers: who did something — rows of the turn / ask / subagent / background / job / artifact / approval /
//   ownerNotify / workflow families; not member.*, runtime.* or journal.gap.
// Unknown kinds (and rows with an unreadable `at`) are left out of every count; they never throw.
import type { ProjectEvent } from "./projectEvents";

/** The fields of a project log row the counts read (ProjectEvent fits; refs and detail are optional). */
export type ActivityEvent = Pick<ProjectEvent, "kind" | "status" | "at" | "cutexSessionId" | "agentName"> & {
  detail?: string | null;
  refs?: { askId?: string | null; jobId?: string | null } | null;
};

export interface ProjectActivityCounts {
  /** Ended turns in the window; failed = `turn.failed`, interrupted = `turn.interrupted`. */
  turns: { total: number; failed: number; interrupted: number };
  /** Distinct delegations with a row in the window: failed (execution `failed`) and done (closed completed / accepted). */
  delegations: { total: number; done: number; failed: number };
  /** Finished jobs in the window by Job Service end state: failed (`failed` / non-zero exit), cancelled, interrupted, unconfirmed. */
  jobs: { total: number; failed: number; cancelled: number; interrupted: number; unconfirmed: number };
  /** Distinct members active in the window: session ids (the agent name when a row has no id), newest first. */
  activeMembers: string[];
  /** Rows in the window (every kind, unknown ones included: what 「动态 N 条」 says). */
  events: number;
  /** Start of the window (ISO): local midnight `days - 1` days before `now`, like the spend's 7 days. */
  since: string;
  /** Oldest loaded row (any age), null when none is readable. */
  oldestAt: string | null;
  /** The loaded rows reach back to the window start (or `complete`: there is nothing older to load). */
  coversWindow: boolean;
}

export interface ProjectActivityOptions {
  now: number;
  /** Window length in calendar days, today included; default 7. */
  days?: number;
  /** Every row of the project is loaded (no older page): the counts cover the window whatever the oldest row is. */
  complete?: boolean;
}

const TURN_ENDED = new Set(["turn.completed", "turn.failed", "turn.interrupted"]);
const ASK = new Set(["ask.created", "ask.answered", "ask.failed", "ask.closed"]);
const CLOSED_DONE = new Set(["completed", "accepted"]);
/** Job Service terminal states (desktop lib/jobs.ts JOB_STATES, group "done"). */
const JOB_END: Readonly<Record<string, JobEnd>> = { exited: "succeeded", failed: "failed", cancelled: "cancelled", interrupted: "interrupted", launch_unknown: "unconfirmed", unconfirmed: "unconfirmed" };
const ACTIVE = /^(turn|ask|subagent|background|job|artifact|approval|ownerNotify|workflow)\./;

/** Start of the window: local midnight of the day `days - 1` before `now`. */
export function activityWindowStart(now: number, days = 7): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (Math.max(1, Math.floor(days)) - 1));
  return d.getTime();
}

export type JobEnd = "succeeded" | "failed" | "cancelled" | "interrupted" | "unconfirmed";

/** How a finished job ended (Job Service state + exit code; desktop jobStatus). A state the table does not know is 结果未确认. */
export function jobEnd(e: Pick<ActivityEvent, "status" | "detail">): JobEnd {
  const status = (e.status ?? "").trim();
  const end = Object.prototype.hasOwnProperty.call(JOB_END, status) ? JOB_END[status]! : "unconfirmed";
  if (end !== "succeeded") return end;
  const exit = /^\s*exit\s+(-?\d+)\b/i.exec(e.detail ?? "");
  return exit && Number(exit[1]) !== 0 ? "failed" : "succeeded";
}

/** A job row that failed: Job Service `failed`, or `exited` with a non-zero exit code. */
export function jobFailed(e: Pick<ActivityEvent, "status" | "detail">): boolean {
  return jobEnd(e) === "failed";
}

/**
 * What the delegation tree says is off about one delegation (desktop modules/projects/pages/delegationsPageModel
 * delegationSignals / isAnomaly, its 委托 filter 异常): quiet (running, no activity for 15+ minutes), recovered after a
 * host restart, a routing request still to decide (pending / stale), a continuation that hit its limit.
 */
export interface DelegationSignals { quietMinutes: number | null; recovered: boolean; routing: boolean; limited: boolean }
export const QUIET_MINUTES = 15;
export function delegationSignals(node: {
  closed: string | null; execution: string; lastActivityAt: string | null; resumeEvidence?: { kind: string } | null;
  routingApproval?: { state: string } | null; continuation?: { state: string } | null;
}, nowMs: number): DelegationSignals {
  let quietMinutes: number | null = null;
  if (!node.closed && node.execution === "running" && node.lastActivityAt) {
    const minutes = Math.floor((nowMs - Date.parse(node.lastActivityAt)) / 60000);
    if (Number.isFinite(minutes) && minutes >= QUIET_MINUTES) quietMinutes = minutes;
  }
  const approval = node.routingApproval?.state;
  return { quietMinutes, recovered: node.resumeEvidence?.kind === "restartRecovery", routing: approval === "pending" || approval === "stale", limited: node.continuation?.state === "limited" };
}
export const isDelegationAnomaly = (s: DelegationSignals | undefined): boolean => !!s && (s.quietMinutes !== null || s.recovered || s.routing || s.limited);

/** 回合 / 委托 / 作业 / 活跃成员 over the loaded rows of the last `days` days (rows in any order). */
export function projectActivityCounts(events: readonly ActivityEvent[], opts: ProjectActivityOptions): ProjectActivityCounts {
  const since = activityWindowStart(opts.now, opts.days ?? 7);
  const turns = { total: 0, failed: 0, interrupted: 0 };
  const jobs = new Map<string, { at: number; end: JobEnd }>();
  const asks = new Map<string, { failed: boolean; closedAt: number; closed: string | null }>();
  const members = new Map<string, number>();
  let count = 0;
  let oldest = Infinity;
  let oldestAt: string | null = null;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    const at = Date.parse(e.at);
    if (!Number.isFinite(at)) continue;
    if (at < oldest) {
      oldest = at;
      oldestAt = e.at;
    }
    if (at < since) continue;
    count++;
    const kind = typeof e.kind === "string" ? e.kind : "";
    if (TURN_ENDED.has(kind)) {
      turns.total++;
      if (kind === "turn.failed") turns.failed++;
      if (kind === "turn.interrupted") turns.interrupted++;
    } else if (ASK.has(kind)) {
      const id = e.refs?.askId || `row:${i}`;
      const cur = asks.get(id) ?? asks.set(id, { failed: false, closedAt: -Infinity, closed: null }).get(id)!;
      if (kind === "ask.failed" && e.status === "failed") cur.failed = true;
      if (kind === "ask.closed" && at >= cur.closedAt) {
        cur.closedAt = at;
        cur.closed = e.status;
      }
    } else if (kind === "job.finished") {
      const id = e.refs?.jobId || `row:${i}`;
      const cur = jobs.get(id);
      if (!cur || at >= cur.at) jobs.set(id, { at, end: jobEnd(e) });
    }
    const who = e.cutexSessionId || e.agentName;
    if (who && ACTIVE.test(kind)) members.set(who, Math.max(members.get(who) ?? -Infinity, at));
  }
  const askList = [...asks.values()];
  const ends = [...jobs.values()].map((j) => j.end);
  const ended = (k: JobEnd) => ends.filter((x) => x === k).length;
  return {
    turns,
    delegations: { total: asks.size, done: askList.filter((a) => !a.failed && a.closed !== null && CLOSED_DONE.has(a.closed)).length, failed: askList.filter((a) => a.failed).length },
    jobs: { total: jobs.size, failed: ended("failed"), cancelled: ended("cancelled"), interrupted: ended("interrupted"), unconfirmed: ended("unconfirmed") },
    activeMembers: [...members.entries()].sort((a, b) => b[1] - a[1]).map(([who]) => who),
    events: count,
    since: new Date(since).toISOString(),
    oldestAt,
    coversWindow: !!opts.complete || oldest <= since,
  };
}
