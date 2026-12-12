// 花费 (src/spend.ts): a project's and an agent's 7 days from the usage ledger; shared by the phone and the desktop.
import { describe, expect, it } from "vitest";
import { addOriginal, agentSpend, rateText, readOriginal, rowCost, localDay, moneyText, projectSpend, spendDaySeries, resolveSpendMember, spendMemberLabel, spendWindow, type SpendMemberLookup, tokensText, type SpendReport } from "../src/spend";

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

describe("missing prices and how usage is paid (owner 2026-12-11)", () => {
  const day = "2026-12-11";
  it("a row without any price is unpriced: cost absent or null (cutex r331), or 0 beside unpriced tokens (older hosts)", () => {
    expect(rowCost({ estimatedCost: 0.5 })).toBe(0.5);
    expect(rowCost({})).toBeNull();
    expect(rowCost({ estimatedCost: null })).toBeNull();
    expect(rowCost({ estimatedCost: 0, unpricedTokens: 40 })).toBeNull();
    expect(rowCost({ estimatedCost: 0 })).toBe(0);
    for (const row of [{ total: 1200, estimatedCost: 0, unpricedTokens: 1200 }, { total: 1200, unpricedTokens: 1200 }, { total: 1200, estimatedCost: null, unpricedTokens: 1200 }]) {
      const s = agentSpend(report([{ key: { agent: "k", day }, ...row }], "USD"), "k", day)!;
      // Not "$0.00*": the tokens, marked unpriced.
      expect(s).toMatchObject({ today: { cost: null, tokens: 1200 }, week: { cost: null, tokens: 1200 }, unpriced: true });
    }
  });

  it("partly priced: the priced amount, marked unpriced", () => {
    const s = agentSpend(report([
      { key: { agent: "k", day }, total: 1000, estimatedCost: 0.8, unpricedTokens: 400 },
      { key: { agent: "k", day: "2026-12-10" }, total: 500, unpricedTokens: 500 },
    ], "USD"), "k", day)!;
    expect(s).toMatchObject({ today: { cost: 0.8, tokens: 1000 }, unpriced: true });
    expect(s.week).toMatchObject({ cost: 0.8, tokens: 1500 });
    // Tokens without a cost and no unpricedTokens (a host that says neither) are unpriced too.
    expect(agentSpend(report([{ key: { agent: "k", day }, total: 10 }]), "k", day)!.unpriced).toBe(true);
  });

  it("billing: one way for every row of the window, else null (mixed, or not said)", () => {
    const rows = (...modes: (string | undefined)[]) => report(modes.map((m, i) => ({ key: { agent: "k", day: `2026-12-0${i + 1}` }, total: 1, estimatedCost: 1, ...(m ? { billingMode: m as "api" } : {}) })), "USD");
    expect(agentSpend(rows("subscription", "subscription"), "k", day)!.billing).toBe("subscription");
    expect(agentSpend(rows("api"), "k", day)!.billing).toBe("api");
    expect(agentSpend(rows("api", "subscription"), "k", day)!.billing).toBeNull();
    expect(agentSpend(rows("mixed"), "k", day)!.billing).toBeNull();
    expect(agentSpend(rows("api", undefined), "k", day)!.billing).toBeNull();
    expect(agentSpend(rows(undefined), "k", day)!.billing).toBeNull();
    expect(projectSpend(report([{ key: { project: "p", day }, total: 1, billingMode: "api" }]), null, "p", "", day)!.billing).toBe("api");
  });
});

describe("the original currency (owner 2026-12-11, cutex originalCost)", () => {
  const day = "2026-12-11";
  const cny = (amount: number, rate = 7.2, rateDate = day) => ({ currency: "CNY", amount, rate, rateDate, rateSource: "auto" });
  it("reads a valid originalCost only: never USD, never a bad rate", () => {
    expect(readOriginal(cny(2.88))).toEqual(cny(2.88));
    expect(readOriginal({ currency: "USD", amount: 1, rate: 1 })).toBeNull();
    expect(readOriginal({ currency: "CNY", amount: 1, rate: 0 })).toBeNull();
    expect(readOriginal({ currency: "CNY", amount: "1", rate: 7 })).toBeNull();
    expect(readOriginal(null)).toBeNull();
    // config rates have no date
    expect(readOriginal({ currency: "AUD", amount: 1.5, rate: 1.52, rateSource: "config" })).toEqual({ currency: "AUD", amount: 1.5, rate: 1.52, rateSource: "config" });
  });

  it("sums one currency; a priced row without it, or another currency, makes it not one currency; unpriced rows do not count", () => {
    let acc = addOriginal(undefined, { estimatedCost: 0.4, originalCost: cny(2.88) });
    acc = addOriginal(acc, { estimatedCost: 0.1, originalCost: cny(0.72) });
    expect(acc).toMatchObject({ currency: "CNY", rate: 7.2, rateDate: day });
    expect(acc!.amount).toBeCloseTo(3.6);
    expect(addOriginal(acc, { unpricedTokens: 900 })).toBe(acc);
    expect(addOriginal(acc, { estimatedCost: 0, unpricedTokens: 900 })).toBe(acc);
    expect(addOriginal(acc, { estimatedCost: 0.2 })).toBeNull();
    expect(addOriginal(acc, { estimatedCost: 0.2, originalCost: { currency: "AUD", amount: 0.3, rate: 1.52 } })).toBeNull();
    expect(addOriginal(null, { estimatedCost: 0.2, originalCost: cny(1) })).toBeNull();
    // A different rate (another day): the sum stays, the single rate goes.
    const two = addOriginal(acc, { estimatedCost: 0.1, originalCost: cny(0.71, 7.1, "2026-12-10") })!;
    expect(two.amount).toBeCloseTo(4.31);
    expect(Number.isFinite(two.rate)).toBe(false);
  });

  it("an agent line carries it only when every priced row is in that currency; partly unpriced keeps it and the *", () => {
    const s = agentSpend(report([
      { key: { agent: "d", day }, total: 1000, estimatedCost: 0.4, unpricedTokens: 200, originalCost: cny(2.88) },
      { key: { agent: "d", day: "2026-12-10" }, total: 500, estimatedCost: 0.1, originalCost: cny(0.72) },
    ], "USD"), "d", day)!;
    expect(s.today.original).toMatchObject({ currency: "CNY", amount: 2.88 });
    expect(s.week.original!.amount).toBeCloseTo(3.6);
    expect(s.unpriced).toBe(true);
    const mixed = report([{ key: { agent: "m", day }, total: 10, estimatedCost: 0.5, originalCost: cny(3.6) }, { key: { agent: "m", day }, total: 10, estimatedCost: 0.5 }], "USD");
    expect(agentSpend(mixed, "m", day)!.today.original).toBeUndefined();
    // Without the field: as before.
    expect(agentSpend(report([{ key: { agent: "u", day }, total: 10, estimatedCost: 0.5 }], "USD"), "u", day)!.today).toEqual({ key: "today", cost: 0.5, tokens: 10 });
  });

  it("rates read with 2 to 4 decimals", () => {
    expect(rateText(7.2)).toBe("7.20");
    expect(rateText(1.52)).toBe("1.52");
    expect(rateText(0.6581)).toBe("0.6581");
    expect(rateText(152.3)).toBe("152.30");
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

describe("spendDaySeries / resolveSpendMember", () => {
  it("fills the 7 days oldest first with zero lines", () => {
    const s = spendDaySeries([{ key: "2026-12-07", cost: 2, tokens: 10 }, { key: "2026-12-03", cost: 1, tokens: 5 }], "2026-12-07");
    expect(s.map((d) => d.key)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]);
    expect(s.map((d) => d.tokens)).toEqual([0, 0, 5, 0, 0, 0, 10]);
    expect(spendDaySeries([], "2026-03-01", 3).map((d) => d.key)).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
    expect(spendDaySeries([], "bad")).toEqual([]);
  });

  it("members: by session ID, then the ledger name, then a name-keyed key; unknown IDs have no name", () => {
    const agents = { "cutex.ag-helper": { name: "Helper" }, raw: { name: "raw" } };
    const members = [{ id: "cutex.ag-review", name: "release review" }, { id: "cutex.ag-helper", name: "other" }];
    const lookup: SpendMemberLookup<{ id: string; name: string }> = {
      byId: (id) => [...Object.entries(agents).map(([id2, a]) => ({ id: id2, name: a.name })), ...members].find((m) => m.id === id) ?? null,
      byName: (name) => [...Object.entries(agents).map(([id2, a]) => ({ id: id2, name: a.name })), ...members].find((m) => m.name === name) ?? null,
      names: (e) => [e.name],
    };
    expect(resolveSpendMember(lookup, "cutex.ag-helper").name).toBe("Helper");
    expect(resolveSpendMember(lookup, "cutex.ag-review", "ledger").name).toBe("release review");
    // a session ID no list knows: the ledger's own name when it has one, else no name (未知成员)
    expect(resolveSpendMember(lookup, "cutex.ag-gone", "gone bot")).toEqual({ key: "cutex.ag-gone", entry: null, name: "gone bot" });
    expect(resolveSpendMember(lookup, "cutex.ag-gone", "cutex.ag-gone").name).toBeNull();
    expect(spendMemberLabel(resolveSpendMember(lookup, "cutex.ag-gone"), "未知成员")).toBe("未知成员");
    // an older, name-keyed ledger: the key is the name (looked up by name, never by id)
    expect(resolveSpendMember(lookup, "Helper").entry?.id).toBe("cutex.ag-helper");
    expect(resolveSpendMember(lookup, "raw").name).toBe("raw");
    expect(resolveSpendMember(lookup, "  ").name).toBeNull();
  });
});
