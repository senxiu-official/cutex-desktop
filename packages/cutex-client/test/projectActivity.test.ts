// 统计 · activity (src/projectActivity.ts): 回合 / 委托 / 作业 / 活跃成员 over loaded project log rows; shared by the phone
// and the desktop.
import { describe, expect, it } from "vitest";
import { activityWindowStart, delegationSignals, isDelegationAnomaly, jobEnd, jobFailed, projectActivityCounts, type ActivityEvent } from "../src/projectActivity";

const NOW = new Date(2026, 11, 7, 15, 0, 0).getTime();
const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const row = (kind: string, h: number, extra: Partial<ActivityEvent> = {}): ActivityEvent => ({ kind, status: null, at: hoursAgo(h), cutexSessionId: "s1", agentName: null, ...extra });

describe("projectActivityCounts", () => {
  it("turns: ended turns only; failed = turn.failed; interrupted apart", () => {
    const c = projectActivityCounts([row("turn.completed", 1), row("turn.failed", 2), row("turn.interrupted", 3), row("turn.started", 4)], { now: NOW });
    expect(c.turns).toEqual({ total: 3, failed: 1, interrupted: 1 });
    expect(c.events).toBe(4);
  });

  it("delegations (desktop closedKind): failed = execution failed; done = closed completed / accepted and not failed", () => {
    const ask = (kind: string, h: number, askId: string | null, status: string | null = null) => row(kind, h, { status, refs: { askId } });
    const c = projectActivityCounts([
      ask("ask.closed", 1, "a1", "completed"), ask("ask.answered", 2, "a1"), ask("ask.created", 5, "a1"),
      ask("ask.closed", 3, "a2", "accepted"),
      // interrupted is not a failure, and its later close as cancelled is not done
      ask("ask.closed", 1, "a3", "cancelled"), ask("ask.failed", 2, "a3", "interrupted"),
      // execution failed: failed even when it was closed afterwards (closedKind checks execution first)
      ask("ask.closed", 1, "a4", "completed"), ask("ask.failed", 2, "a4", "failed"),
      ask("ask.failed", 2, "a5", "failed"),
      // answered but never closed: not done yet; a failed row without a status proves nothing
      ask("ask.answered", 1, "a6"),
      ask("ask.failed", 1, "a7", null),
      ask("ask.created", 4, null), ask("ask.created", 4, null),
    ], { now: NOW });
    expect(c.delegations).toEqual({ total: 9, done: 2, failed: 2 });
  });

  it("jobs (desktop JOB_STATES / jobStatus): failed = failed or exited non-zero; cancelled / interrupted / unconfirmed apart", () => {
    const job = (status: string | null, detail: string | null, jobId: string | null = null) => row("job.finished", 1, { status, detail, refs: { jobId } });
    const c = projectActivityCounts([
      job("exited", "exit 0"), job("exited", "exit 1"), job("failed", null), job("cancelled", null), job("interrupted", null),
      job("unconfirmed", null), job("launch_unknown", null), job("someday_state", null, "j1"), job("someday_state", null, "j1"),
    ], { now: NOW });
    expect(c.jobs).toEqual({ total: 8, failed: 2, cancelled: 1, interrupted: 1, unconfirmed: 3 });
    // not Job Service states: no failure invented from them
    for (const status of ["error", "killed", "timeout", "timed_out"]) expect(jobFailed({ status, detail: null })).toBe(false);
    expect(jobEnd({ status: "error", detail: null })).toBe("unconfirmed");
    expect(jobEnd({ status: "exited", detail: null })).toBe("succeeded");
    expect(jobFailed({ status: "exited", detail: "exit 137" })).toBe(true);
    expect(jobFailed({ status: "cancelled", detail: "exit 1" })).toBe(false);
  });

  it("delegation signals (desktop delegationsPageModel): quiet 15+ min while running, restart recovery, routing pending / stale, continuation limited", () => {
    const base = { closed: null, execution: "running", lastActivityAt: hoursAgo(0.1), resumeEvidence: { kind: "none" }, routingApproval: null, continuation: null };
    expect(isDelegationAnomaly(delegationSignals(base, NOW))).toBe(false);
    expect(delegationSignals({ ...base, lastActivityAt: hoursAgo(1) }, NOW).quietMinutes).toBe(60);
    expect(isDelegationAnomaly(delegationSignals({ ...base, closed: "completed", lastActivityAt: hoursAgo(1) }, NOW))).toBe(false);
    expect(isDelegationAnomaly(delegationSignals({ ...base, resumeEvidence: { kind: "restartRecovery" } }, NOW))).toBe(true);
    expect(isDelegationAnomaly(delegationSignals({ ...base, routingApproval: { state: "stale" } }, NOW))).toBe(true);
    expect(isDelegationAnomaly(delegationSignals({ ...base, continuation: { state: "limited" } }, NOW))).toBe(true);
    expect(isDelegationAnomaly(undefined)).toBe(false);
  });

  it("window: local days (today + 6 before); older rows only move oldestAt; coversWindow", () => {
    const start = activityWindowStart(NOW);
    expect(new Date(start)).toEqual(new Date(2026, 11, 1, 0, 0, 0));
    const old = { kind: "turn.failed", status: null, at: new Date(start - 1000).toISOString(), cutexSessionId: "old", agentName: null };
    const c = projectActivityCounts([row("turn.completed", 1), old], { now: NOW });
    expect(c.turns.total).toBe(1);
    expect(c.events).toBe(1);
    expect(c.activeMembers).toEqual(["s1"]);
    expect(c.oldestAt).toBe(old.at);
    expect(c.coversWindow).toBe(true);
    const partial = projectActivityCounts([row("turn.completed", 1)], { now: NOW });
    expect(partial.coversWindow).toBe(false);
    expect(projectActivityCounts([row("turn.completed", 1)], { now: NOW, complete: true }).coversWindow).toBe(true);
    expect(projectActivityCounts([row("turn.completed", 30)], { now: NOW, days: 1 }).turns.total).toBe(0);
  });

  it("active members: distinct ids (names without one), newest first; not runtime / member / unknown rows", () => {
    const c = projectActivityCounts([
      row("turn.completed", 5, { cutexSessionId: "a" }),
      row("ask.created", 1, { cutexSessionId: "b" }),
      row("turn.completed", 2, { cutexSessionId: "a" }),
      row("job.finished", 3, { cutexSessionId: null, agentName: "jobs-bot" }),
      row("runtime.online", 0, { cutexSessionId: "c" }),
      row("member.joined", 0, { cutexSessionId: "d" }),
      row("future.kind", 0, { cutexSessionId: "e" }),
      row("workflow.run", 0, { cutexSessionId: null, agentName: null }),
    ], { now: NOW });
    expect(c.activeMembers).toEqual(["b", "a", "jobs-bot"]);
  });

  it("tolerates unknown kinds, bad timestamps and missing refs", () => {
    const c = projectActivityCounts([row("x.y", 1), { ...row("turn.failed", 1), at: "nope" }, row("ask.answered", 1, { refs: null })], { now: NOW });
    expect(c.turns.total).toBe(0);
    expect(c.delegations).toEqual({ total: 1, done: 0, failed: 0 });
    expect(c.events).toBe(2);
    expect(projectActivityCounts([], { now: NOW })).toMatchObject({ events: 0, oldestAt: null, coversWindow: false, activeMembers: [] });
  });
});
