// 统计 on the project overview (owner 2026-12-07, lib/projectStats): 今天 / 7 天 / 30 天 / 全部 (owner 2026-12-14) of a
// project from its host's usage ledger by [project, agent, day] — tokens split into input (cached) / output
// (reasoning), turns, requests, the priced part of the spend, the unpriced tokens, and the members by tokens per
// window. The recent report is the 7 days ending the host's today; the settled past before it is read in ranges cutex
// accepts (366 days at most), back to the host's first recorded day.
import { describe, expect, it } from "vitest";
import { addDays, partlyUnpriced, pastRanges, projectStats, statsUsed, windowStart, type StatsRow } from "../src/renderer/src/lib/projectStats";

const TODAY = "2026-12-07";
const row = (day: string, a: Partial<StatsRow> & { agent?: string; agentName?: string; project?: string } = {}): StatsRow => ({
  key: { day, project: a.project ?? "p1", ...(a.agent ? { agent: a.agent } : {}), ...(a.agentName ? { agentName: a.agentName } : {}) },
  turns: a.turns ?? 1, requests: a.requests ?? 2, input: a.input ?? 1000, cachedInput: a.cachedInput ?? 800, output: a.output ?? 100,
  reasoningOutput: a.reasoningOutput ?? 20, total: a.total ?? 1100, ...(a.estimatedCost !== undefined ? { estimatedCost: a.estimatedCost } : {}), ...(a.unpricedTokens !== undefined ? { unpricedTokens: a.unpricedTokens } : {}),
});

describe("projectStats", () => {
  const recent = { currency: "USD", rows: [
    row(TODAY, { agent: "eva", agentName: "Eva", total: 700, estimatedCost: 1 }), row(TODAY, { agent: "alden", total: 400, estimatedCost: 0.5 }),
    row("2026-12-05", { agent: "alden", total: 1100, estimatedCost: 0.5, unpricedTokens: 300 }), row("2026-12-05", { agent: "mika", total: 50 }),
    row(TODAY, { project: "other", agent: "zoe", total: 9e6 }),
  ] };
  const past = [{ currency: "USD", rows: [
    row("2026-11-20", { agent: "mika", total: 5000, estimatedCost: 2 }), // in 30 天
    row("2026-10-01", { agent: "kai", total: 90_000, estimatedCost: 9 }), // 全部 only
    row("2026-12-05", { agent: "ghost", total: 1e6 }), // inside the recent 7 days: the recent report counts it
    row("2026-11-20", { project: "other", agent: "zoe", total: 1e9 }),
  ] }];

  it("today and the week from the recent report, this project only, every amount", () => {
    const s = projectStats(recent, undefined, "p1", "Project", TODAY)!;
    expect(s.day).toBe(TODAY);
    expect(s.lines.today).toEqual({ tokens: 1100, input: 2000, cached: 1600, output: 200, reasoning: 40, turns: 2, requests: 4, cost: 1.5, unpricedTokens: 0 });
    expect(s.lines.week).toMatchObject({ tokens: 2250, turns: 4, requests: 8, cost: 2, unpricedTokens: 300 });
    expect(partlyUnpriced(s.lines.today)).toBe(false);
    expect(partlyUnpriced(s.lines.week)).toBe(true);
    // Not read yet: no 30 天 / 全部.
    expect(s.lines.month).toBeUndefined();
    expect(s.members.all).toBeUndefined();
  });

  it("30 天 and 全部 add the settled past, never a day twice; members follow the window", () => {
    const s = projectStats(recent, past, "p1", "Project", TODAY, "2026-09-02")!;
    expect(s.lines.month!.tokens).toBe(2250 + 5000);
    expect(s.lines.all!.tokens).toBe(2250 + 5000 + 90_000);
    expect(s.lines.all!.cost).toBe(2 + 2 + 9);
    expect(s.members.today.map((m) => [m.key, m.tokens])).toEqual([["eva", 700], ["alden", 400]]);
    expect(s.members.today[0]!.name).toBe("Eva");
    expect(s.members.week.map((m) => m.key)).toEqual(["alden", "eva", "mika"]);
    expect(s.members.month!.map((m) => m.key)).toEqual(["mika", "alden", "eva"]);
    expect(s.members.all!.map((m) => m.key)).toEqual(["kai", "mika", "alden", "eva"]);
    expect(s.since).toBe("2026-09-02");
  });

  it("nothing priced: cost null; nothing recorded: null; quiet for 7 days but used before: shown with 全部", () => {
    const s = projectStats({ rows: [row(TODAY, { agent: "eva", unpricedTokens: 1100 })] }, undefined, "p1", "Project", TODAY)!;
    expect(s.lines.today.cost).toBeNull();
    expect(projectStats({ rows: [] }, undefined, "p1", "Project", TODAY)).toBeNull();
    expect(projectStats(recent, undefined, "p9", "", TODAY)).toBeNull();
    expect(projectStats({ rows: [] }, [], "p1", "Project", TODAY)).toBeNull();
    const quiet = projectStats({ rows: [] }, past, "p1", "Project", TODAY)!;
    expect(statsUsed(quiet.lines.week)).toBe(false);
    expect(quiet.lines.all!.tokens).toBe(95_000);
  });

  it("an older ledger keyed by project name still matches; a quiet today is not used", () => {
    const s = projectStats({ rows: [row("2026-12-04", { project: "Project" })] }, undefined, "p1", "Project", TODAY)!;
    expect(statsUsed(s.lines.today)).toBe(false);
    expect(statsUsed(s.lines.week)).toBe(true);
  });
});

describe("host days and the past reads", () => {
  it("windows end the host's today and include it", () => {
    expect(addDays("2026-12-01", -1)).toBe("2026-11-30");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(windowStart("today", TODAY)).toBe(TODAY);
    expect(windowStart("week", TODAY)).toBe("2026-12-01");
    expect(windowStart("month", TODAY)).toBe("2026-11-08");
    expect(windowStart("all", TODAY)).toBeNull();
  });

  it("from the first recorded day to the day before the recent 7, at most 366 days a read, newest first", () => {
    expect(pastRanges(TODAY, "2026-09-02")).toEqual([{ from: "2026-09-02", to: "2026-11-30" }]);
    // Recording began inside the recent 7 days: nothing before them.
    expect(pastRanges(TODAY, "2026-12-03")).toEqual([]);
    expect(pastRanges(TODAY, "2026-11-30")).toEqual([{ from: "2026-11-30", to: "2026-11-30" }]);
    // Unknown start: one full read.
    expect(pastRanges(TODAY, null)).toEqual([{ from: "2025-11-30", to: "2026-11-30" }]);
    const long = pastRanges(TODAY, "2024-01-01");
    expect(long).toEqual([{ from: "2025-11-30", to: "2026-11-30" }, { from: "2024-11-29", to: "2025-11-29" }, { from: "2024-01-01", to: "2024-11-28" }]);
  });
});
