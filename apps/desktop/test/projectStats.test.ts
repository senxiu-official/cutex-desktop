// 统计 on the project overview (owner 2026-12-07, lib/projectStats): today and 7 days of a project from its host's usage
// ledger — tokens split into input (cached) / output (reasoning), turns, requests, the priced part of the spend, the
// unpriced tokens, and the members by tokens per window.
import { describe, expect, it } from "vitest";
import { partlyUnpriced, projectStats, statsUsed, type StatsRow } from "../src/renderer/src/lib/projectStats";

const TODAY = "2026-12-07";
const row = (day: string, a: Partial<StatsRow> & { agent?: string; agentName?: string; project?: string } = {}): StatsRow => ({
  key: { day, project: a.project ?? "p1", ...(a.agent ? { agent: a.agent } : {}), ...(a.agentName ? { agentName: a.agentName } : {}) },
  turns: a.turns ?? 1, requests: a.requests ?? 2, input: a.input ?? 1000, cachedInput: a.cachedInput ?? 800, output: a.output ?? 100,
  reasoningOutput: a.reasoningOutput ?? 20, total: a.total ?? 1100, ...(a.estimatedCost !== undefined ? { estimatedCost: a.estimatedCost } : {}), ...(a.unpricedTokens !== undefined ? { unpricedTokens: a.unpricedTokens } : {}),
});

describe("projectStats", () => {
  const byDay = { currency: "USD", rows: [row(TODAY, { estimatedCost: 1.5 }), row("2026-12-05", { estimatedCost: 0.5, unpricedTokens: 300 }), row(TODAY, { project: "other", total: 9e6 })] };
  const byMember = { rows: [
    row(TODAY, { agent: "eva", agentName: "Eva", total: 700 }), row(TODAY, { agent: "alden", total: 400 }),
    row("2026-12-05", { agent: "alden", total: 1100 }), row("2026-12-05", { agent: "mika", total: 50 }),
  ] };

  it("sums today and the week for this project only, every amount", () => {
    const s = projectStats(byDay, byMember, "p1", "Project", TODAY)!;
    expect(s.today).toEqual({ tokens: 1100, input: 1000, cached: 800, output: 100, reasoning: 20, turns: 1, requests: 2, cost: 1.5, unpricedTokens: 0 });
    expect(s.week).toMatchObject({ tokens: 2200, input: 2000, cached: 1600, turns: 2, requests: 4, cost: 2, unpricedTokens: 300 });
    expect(partlyUnpriced(s.today)).toBe(false);
    expect(partlyUnpriced(s.week)).toBe(true);
  });

  it("members by tokens per window, the ledger's name kept", () => {
    const s = projectStats(byDay, byMember, "p1", "Project", TODAY)!;
    expect(s.members.today.map((m) => [m.key, m.tokens])).toEqual([["eva", 700], ["alden", 400]]);
    expect(s.members.today[0]!.name).toBe("Eva");
    expect(s.members.week.map((m) => m.key)).toEqual(["alden", "eva", "mika"]);
  });

  it("nothing priced: cost null; nothing recorded: null; no member report: no members", () => {
    const s = projectStats({ rows: [row(TODAY, { unpricedTokens: 1100 })] }, null, "p1", "Project", TODAY)!;
    expect(s.today.cost).toBeNull();
    expect(s.members.today).toEqual([]);
    expect(projectStats({ rows: [] }, null, "p1", "Project", TODAY)).toBeNull();
    expect(projectStats(byDay, null, "p9", "", TODAY)).toBeNull();
  });

  it("an older ledger keyed by project name still matches; a quiet today is not used", () => {
    const s = projectStats({ rows: [row("2026-12-04", { project: "Project" })] }, null, "p1", "Project", TODAY)!;
    expect(statsUsed(s.today)).toBe(false);
    expect(statsUsed(s.week)).toBe(true);
  });
});
