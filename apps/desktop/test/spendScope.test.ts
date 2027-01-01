// @vitest-environment jsdom
// 花费 on the desktop (owner 2026-12-03): the 用量 ledger narrowed to one project / agent (modules/usage/scope.ts), the
// amount shown (lib/spend), and the 花费 entry points (project page 概览, conversation header).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { UsageReport } from "../src/shared/ipc";
import { scopeQuery, scopeReport } from "../src/renderer/src/modules/usage/scope";
import { spendAmount } from "../src/renderer/src/lib/spend";

const amounts = (total: number, cost?: number) => ({ turns: 1, requests: 2, input: total * 0.8, cachedInput: total * 0.5, cacheWriteInput: 0, output: total * 0.2, reasoningOutput: 0, total, ...(cost !== undefined ? { estimatedCost: cost } : {}) });
const report = (rows: UsageReport["rows"]): UsageReport => ({ from: "2026-11-27", to: "2026-12-03", groupBy: ["day", "project"], totals: amounts(99_999, 99), rows, currency: "USD", recordingSince: null, warnings: [] });

describe("the ledger narrowed to one project or agent", () => {
  it("adds the scope's dimension to the query once", () => {
    expect(scopeQuery({ groupBy: ["day" as const] }, { kind: "project" }).groupBy).toEqual(["day", "project"]);
    expect(scopeQuery({ groupBy: ["day" as const, "agent" as const] }, { kind: "agent" }).groupBy).toEqual(["day", "agent"]);
    const q = { groupBy: ["day" as const] };
    expect(scopeQuery(q, null)).toBe(q);
  });

  it("keeps the project's rows (by id or name) and sums the totals again", () => {
    const r = report([
      { key: { day: "2026-12-03", project: "p1" }, ...amounts(1000, 1.5) },
      { key: { day: "2026-12-02", project: "Desk" }, ...amounts(500, 0.5), maxRequestInput: 90 },
      { key: { day: "2026-12-03", project: "p2" }, ...amounts(7000, 7) },
    ]);
    const s = scopeReport(r, { kind: "project", id: "p1", name: "Desk" });
    expect(s.rows).toHaveLength(2);
    expect(s.totals).toMatchObject({ total: 1500, estimatedCost: 2, turns: 2, requests: 4, maxRequestInput: 90 });
    expect(scopeReport(r, null)).toBe(r);
  });

  it("keeps one agent's rows; nothing matching leaves empty totals", () => {
    const r = report([{ key: { day: "2026-12-03", agent: "eva" }, ...amounts(300, 0.3) }, { key: { day: "2026-12-03", agent: "mika" }, ...amounts(10, 0.1), unpricedTokens: 10 }]);
    expect(scopeReport(r, { kind: "agent", id: "eva", name: "Eva" }).totals).toMatchObject({ total: 300, estimatedCost: 0.3 });
    expect(scopeReport(r, { kind: "agent", id: "mika", name: "Mika" }).totals.unpricedTokens).toBe(10);
    // A ledger with prices keeps a 0 API value for an empty scope (the summary still shows the column).
    expect(scopeReport(r, { kind: "agent", id: "none", name: "" }).totals).toMatchObject({ total: 0, estimatedCost: 0 });
  });
});

describe("the amount shown", () => {
  it("is the cost, else the tokens when nothing is priced", () => {
    const tokens = (n: string) => `${n} tokens`;
    expect(spendAmount({ key: "today", cost: 1.239, tokens: 10 }, "USD", tokens)).toBe("$1.24");
    expect(spendAmount({ key: "today", cost: null, tokens: 12_340 }, "USD", tokens)).toBe("12.3k tokens");
    expect(spendAmount({ key: "week", cost: 3, tokens: 1 }, "AUD", tokens)).toBe("3.00 AUD");
  });
});

describe("where 花费 shows", () => {
  const src = (p: string) => readFileSync(join(__dirname, "../src/renderer/src", p), "utf8");
  it("the project overview has a 统计 block (was 花费, owner 2026-12-07) beside 成员 that opens 用量 for the project", () => {
    const o = src("modules/projects/pages/Overview.tsx");
    expect(o).toContain("{members}{spend}{servicesMemory}");
    expect(o).toContain("<StatsSection hostId={hostId} projectId={projectId} projectName={name} />");
    expect(src("modules/projects/pages/OverviewStats.tsx")).toMatch(/openUsageFor\(\{ kind: "project", hostId, id: projectId/);
  });
  it("the conversation header's second line has the agent's chip, opening 用量 for the agent", () => {
    expect(src("components/ConversationHeader.tsx")).toContain("<AgentSpendChip hostId={hostId} sessionId={sessionId} name={name} />");
    expect(src("components/AgentSpendChip.tsx")).toMatch(/openUsageFor\(\{ kind: "agent", hostId, id: sessionId/);
  });
  it("the 用量 page shows one host's ledger with a removable chip while narrowed", () => {
    const u = src("modules/usage/UsagePage.tsx");
    expect(u).toContain("if (scope) return <TargetHostContext.Provider value={scope.hostId}><OneHostUsage /></TargetHostContext.Provider>;");
    expect(u).toContain("{scope && <ScopeChip scope={scope} />}");
  });
});
