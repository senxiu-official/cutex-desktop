// 花费 (src/spend.ts): a project's and an agent's 7 days from the usage ledger; shared by the phone and the desktop.
import { describe, expect, it } from "vitest";
import { agentSpend, localDay, moneyText, projectSpend, spendWindow, tokensText, type SpendReport } from "../src/spend";

const report = (rows: SpendReport["rows"], currency = "CNY"): SpendReport => ({ currency, rows });

describe("projectSpend", () => {
  it("today / 7 days / by member / by day for this project only (by id or name)", () => {
    const byDay = report([
      { key: { project: "p1", day: "2026-11-05" }, total: 1000, estimatedCost: 1.5 },
      { key: { project: "Waveline", day: "2026-11-03" }, total: 500, estimatedCost: 0.5 },
      { key: { project: "p2", day: "2026-11-05" }, total: 9999, estimatedCost: 9 },
    ]);
    const byAgent = report([
      { key: { project: "p1", agent: "w1", agentName: "Wave" }, total: 1200, estimatedCost: 1.6 },
      { key: { project: "p1", agent: "dir" }, total: 300, estimatedCost: 0.4 },
      { key: { project: "p2", agent: "x" }, total: 5, estimatedCost: 9 },
    ]);
    const s = projectSpend(byDay, byAgent, "p1", "Waveline", "2026-11-05")!;
    expect(s.currency).toBe("CNY");
    expect(s.today).toMatchObject({ cost: 1.5, tokens: 1000 });
    expect(s.week).toMatchObject({ cost: 2, tokens: 1500 });
    expect(s.members.map((m) => [m.key, m.name])).toEqual([["w1", "Wave"], ["dir", undefined]]);
    expect(s.days.map((d) => d.key)).toEqual(["2026-11-05", "2026-11-03"]);
    expect(projectSpend(byDay, null, "p9", "Nope", "2026-11-05")).toBeNull();
  });

  it("keeps tokens without a price and says part of it is unpriced", () => {
    const s = projectSpend(report([{ key: { project: "p1", day: "2026-11-05" }, total: 10, unpricedTokens: 10 }]), null, "p1", "", "2026-11-05");
    expect(s).toMatchObject({ today: { cost: null, tokens: 10 }, unpriced: true });
    const partly = projectSpend(report([{ key: { project: "p1", day: "2026-11-05" }, total: 30, estimatedCost: 0.2 }]), report([{ key: { project: "p1", agent: "a" }, total: 30, estimatedCost: 0.2, unpricedTokens: 5 }]), "p1", "", "2026-11-05");
    expect(partly).toMatchObject({ today: { cost: 0.2 }, unpriced: true });
  });
});

describe("agentSpend", () => {
  it("reads one agent from a report of every agent by day", () => {
    const byDay = report([
      { key: { agent: "a", day: "2026-11-05" }, total: 100, estimatedCost: 0.3 },
      { key: { agent: "a", day: "2026-11-01" }, total: 50, estimatedCost: 0.1 },
      { key: { agent: "b", day: "2026-11-05" }, total: 900, estimatedCost: 4 },
    ], "USD");
    expect(agentSpend(byDay, "a", "2026-11-05")).toMatchObject({ currency: "USD", today: { cost: 0.3, tokens: 100 }, week: { tokens: 150 }, unpriced: false });
    expect(agentSpend(byDay, "a", "2026-11-05")!.week.cost).toBeCloseTo(0.4);
    expect(agentSpend(byDay, "c", "2026-11-05")).toBeNull();
    expect(agentSpend(null, "a", "2026-11-05")).toBeNull();
  });
});

describe("text and window", () => {
  it("formats money by currency and tokens by size", () => {
    expect(moneyText(1.239, "CNY")).toBe("¥1.24");
    expect(moneyText(0.8, "USD")).toBe("$0.80");
    expect(moneyText(1.5, "AUD")).toBe("1.50 AUD");
    expect(moneyText(0.001, "USD")).toBe("<$0.01");
    expect(moneyText(0, "USD")).toBe("$0.00");
    expect(tokensText(950)).toBe("950");
    expect(tokensText(12_340)).toBe("12.3k");
    expect(tokensText(2_500_000)).toBe("2.5M");
  });
  it("covers 7 local days ending today", () => {
    const now = new Date(2026, 10, 5, 9, 30);
    expect(spendWindow(now)).toEqual({ from: "2026-10-30", to: "2026-11-05" });
    expect(localDay(now)).toBe("2026-11-05");
  });
});
