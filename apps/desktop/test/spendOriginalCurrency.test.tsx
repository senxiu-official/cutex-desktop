// @vitest-environment jsdom
// 美元 + 原币 (owner 2026-12-11): an amount priced in one other currency (cutex `originalCost`) leads in that currency on
// the header chip (USD and the rate in its tip) and on the 用量 rows of one agent / model / account (USD grey under it;
// option B leads with USD); project / host sums and totals stay USD; a balance shows its own currency, then ≈ USD.
// 峰谷 (cutex usage-price-periods): a moon on the chip in an off-peak period, the period's end / the next start in the
// tip. Without the fields everything reads as before (lib/originalCost, lib/pricePeriod, modules/usage/MoneyCells,
// components/AgentSpendChip).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuotaGauge } from "../src/shared/ipc";

const fx = vi.hoisted(() => ({
  rows: [] as unknown[],
  periods: null as unknown,
  periodQueries: [] as unknown[],
  features: new Set(["usage-ledger"]),
  state: { hosts: null, openSettings: () => {} } as Record<string, unknown>,
}));

vi.mock("../src/renderer/src/bridge", () => {
  const usage = () => Promise.resolve({ currency: "USD", rows: fx.rows });
  const usagePricePeriods = (q: unknown) => (fx.periodQueries.push(q), Promise.resolve(fx.periods));
  return { api: { usage, usagePricePeriods }, apiFor: () => ({ usage, usagePricePeriods }), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join(",")})` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useApp: Object.assign((select: (s: unknown) => unknown) => select(fx.state), { getState: () => fx.state, setState: () => {}, subscribe: () => () => {} }),
  featuresOf: () => fx.features,
  sidebarOf: () => ({ active: [{ cutexSessionId: "cutex.ag-dsk", launchedProfile: "omega", runtime: { threadSettings: { model: "deepseek-v4-flash" } } }], retired: [] }),
}));

const { rateNote, balanceUsdOf } = await import("../src/renderer/src/lib/originalCost");
const { CostCell, BalanceText } = await import("../src/renderer/src/modules/usage/MoneyCells");
const { AgentSpendChip } = await import("../src/renderer/src/components/AgentSpendChip");
const { resetSpendForTests } = await import("../src/renderer/src/lib/spend");
const { localDay } = await import("@cutex-desktop/cutex-client/spend");
const { periodNote, periodTime, resetPricePeriodsForTests } = await import("../src/renderer/src/lib/pricePeriod");

const t = (key: string, p?: Record<string, string>) => (p ? `${key}(${Object.entries(p).map(([k, v]) => `${k}=${v}`).join(",")})` : key);
const cny = { currency: "CNY", amount: 2.88, rate: 7.2, rateDate: "2026-12-11", rateSource: "auto" };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  resetSpendForTests();
  resetPricePeriodsForTests();
  fx.periods = null;
  fx.periodQueries = [];
  fx.features = new Set(["usage-ledger"]);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  resetSpendForTests();
});
const render = async (el: ReturnType<typeof h>) => {
  await act(async () => root.render(el));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
};

describe("the rate note", () => {
  it("names the rate and its day, a set rate, or several rates", () => {
    expect(rateNote(cny, t)).toBe("usage.original.rate(rate=7.20,currency=CNY,date=12-11)");
    expect(rateNote({ ...cny, rateSource: "config", rateDate: null }, t)).toBe("usage.original.rateConfig(rate=7.20,currency=CNY)");
    expect(rateNote({ ...cny, rateDate: null }, t)).toBe("usage.original.rateUndated(rate=7.20,currency=CNY)");
    expect(rateNote({ ...cny, rate: Number.NaN }, t)).toBe("usage.original.rateMixed");
  });
});

// Owner 2026-12-12: layout B — USD leads, the original under it.
describe("用量 rows: USD leads, the original under it", () => {
  it("$ on top, ¥ grey under it with the rate on hover", async () => {
    await render(h(CostCell, { cost: 0.4, currency: "USD", original: cny, unpriced: false }));
    const cell = host.querySelector<HTMLElement>("[data-usage-cost]")!;
    expect(cell.dataset.usageLead).toBe("USD");
    expect(cell.firstElementChild?.textContent).toBe("$0.40");
    const second = host.querySelector<HTMLElement>("[data-usage-original=CNY]")!;
    expect(second.textContent).toBe("¥2.88");
    expect(second.dataset.tip).toBe("usage.original.rate(7.20,CNY,12-11)");
    expect(host.querySelector("[data-usage-unpriced]")).toBeNull();
  });

  it("a partly unpriced CNY row adds *; a USD row and no field read as before; no cost: —", async () => {
    await render(h(CostCell, { cost: 0.4, currency: "USD", original: cny, unpriced: true }));
    expect(host.querySelector("[data-usage-unpriced]")?.textContent).toBe("*");
    await render(h(CostCell, { cost: 0.79, currency: "USD", original: undefined, unpriced: false }));
    expect(host.textContent).toBe("$0.79");
    // The original in the report's own currency is not repeated.
    await render(h(CostCell, { cost: 2.88, currency: "CNY", original: cny, unpriced: false }));
    expect(host.querySelector("[data-usage-original]")).toBeNull();
    await render(h(CostCell, { cost: undefined, currency: "USD", original: null, unpriced: true }));
    expect(host.textContent).toBe("—");
  });

  it("project and host sums stay USD: only agent / model / account rows add the original", () => {
    const page = readFileSync(join(__dirname, "../src/renderer/src/modules/usage/UsagePage.tsx"), "utf8");
    expect(page).toContain(`const ORIGINAL_SPLITS: ReadonlySet<Split> = new Set<Split>(["agent", "model", "profile"]);`);
    expect(page).toContain("if (ORIGINAL_SPLITS.has(split)) cur.original = addOriginal(cur.original, row);");
    // The totals (Summary) and merged hosts read estimatedCost only.
    expect(page).not.toMatch(/totals\.originalCost/);
  });
});

describe("a balance: its own currency, then ≈ USD", () => {
  const g = (over: Partial<QuotaGauge>): QuotaGauge => ({ id: "primary", label: "DS", kind: "balance", remainingPercent: null, balance: "¥45.20", resetAt: null, windowLabel: null, observedAt: null, stale: false, ...over });
  it("keeps cutex's text, adds ≈ $ with the rate on hover", async () => {
    const gauge = g({ balanceCurrency: "CNY", balanceUsd: { amount: 6.28, rate: 7.2, rateDate: "2026-12-11", rateSource: "auto" } });
    expect(balanceUsdOf(gauge)).toMatchObject({ currency: "CNY", amount: 6.28 });
    await render(h(BalanceText, { g: gauge }));
    expect(host.querySelector("[data-usage-balance]")?.firstElementChild?.textContent).toBe("¥45.20");
    const usd = host.querySelector<HTMLElement>("[data-usage-balance-usd]")!;
    expect(usd.textContent).toBe("usage.original.approx($6.28)");
    expect(usd.dataset.tip).toBe("usage.original.rate(7.20,CNY,12-11)");
  });
  it("a bare number gets the currency's symbol; older hosts and USD balances read as before", async () => {
    await render(h(BalanceText, { g: g({ balance: "45.2", balanceCurrency: "CNY", balanceUsd: { amount: 6.28, rate: 7.2 } }) }));
    expect(host.querySelector("[data-usage-balance]")?.firstElementChild?.textContent).toBe("¥45.20");
    await render(h(BalanceText, { g: g({}) }));
    expect(host.textContent).toBe("¥45.20");
    expect(balanceUsdOf(g({ balance: "12", balanceCurrency: "USD", balanceUsd: null }))).toBeNull();
  });
});

describe("the header chip leads with the account's currency; its tip has USD and the rate", () => {
  const row = (extra: Record<string, unknown>) => ({ key: { agent: "cutex.ag-dsk", day: localDay(new Date()) }, total: 4000, billingMode: "api", ...extra });
  const chip = async (rows: unknown[]) => {
    fx.rows = rows;
    await render(h(AgentSpendChip, { hostId: "local", sessionId: "cutex.ag-dsk", name: "DSK" }));
    const el = host.querySelector<HTMLElement>("[data-conv-item=spend]")!;
    return { text: el.textContent, tip: el.dataset.tip!.split("\n") };
  };
  it("CNY: 「估算花费 · 今天 ¥2.88」, tip 「≈ $0.40 · 按 1 USD = 7.20 CNY 换算（MM-DD 汇率）」", async () => {
    const s = await chip([row({ estimatedCost: 0.4, originalCost: { ...cny, rateDate: localDay(new Date()) } })]);
    expect(s.text).toBe("pane.spend.labelApi(pane.spend.today(¥2.88))");
    expect(s.tip[0]).toBe("pane.spend.tipApi(¥2.88,¥2.88)");
    expect(s.tip[1]).toMatch(/^pane\.spend\.original\(usage\.original\.approx\(\$0\.40\),usage\.original\.rate\(7\.20,CNY,\d\d-\d\d\)\)$/);
  });
  it("a priced USD row in the window: USD as before", async () => {
    const s = await chip([row({ estimatedCost: 0.4, originalCost: cny }), row({ estimatedCost: 0.1 })]);
    expect(s.text).toBe("pane.spend.labelApi(pane.spend.today($0.50))");
    expect(s.tip.some((l) => l.startsWith("pane.spend.original"))).toBe(false);
  });
  it("without the field the chip and tip are as before", async () => {
    const s = await chip([row({ estimatedCost: 0.4 })]);
    expect(s.text).toBe("pane.spend.labelApi(pane.spend.today($0.40))");
    expect(s.tip.some((l) => l.startsWith("pane.spend.original"))).toBe(false);
  });
});

describe("峰谷: the off-peak mark", () => {
  const row = { key: { agent: "cutex.ag-dsk", day: localDay(new Date()) }, total: 4000, estimatedCost: 0.4, billingMode: "api" };
  const at = (h: number, m: number) => { const d = new Date(); d.setHours(h, m, 0, 0); return d; };
  const chip = async () => {
    fx.rows = [row];
    await render(h(AgentSpendChip, { hostId: "local", sessionId: "cutex.ag-dsk", name: "DSK" }));
    const el = host.querySelector<HTMLElement>("[data-conv-item=spend]")!;
    return { el, tip: el.dataset.tip!.split("\n") };
  };

  it("words the period: 5 折 / 50% off until HH:MM, or when the next one starts; local time, a date when not today", () => {
    const now = at(10, 0);
    const until = at(16, 30).toISOString();
    expect(periodNote({ provider: "deepseek", period: "offpeak", discount: 0.5, until }, t, true, now)).toBe("pane.spend.offpeak(discount=pane.spend.discount(n=5),time=16:30)");
    expect(periodNote({ provider: "deepseek", period: "offpeak", discount: 0.75, until }, t, false, now)).toBe("pane.spend.offpeak(discount=pane.spend.discount(n=25),time=16:30)");
    expect(periodNote({ provider: "deepseek", period: "offpeak", until }, t, true, now)).toBe("pane.spend.offpeakNoDiscount(time=16:30)");
    expect(periodNote({ provider: "deepseek", period: "standard", discount: 1, until, nextOffpeakAt: at(18, 0).toISOString() }, t, true, now)).toBe("pane.spend.nextOffpeak(time=18:00)");
    const tomorrow = new Date(now.getTime() + 86_400_000);
    tomorrow.setHours(9, 0, 0, 0);
    expect(periodTime(tomorrow.toISOString(), now)).toMatch(/^\d\d-\d\d 09:00$/);
    expect(periodNote({ provider: "deepseek", period: "offpeak", discount: 0.5 }, t, true, now)).toBeNull();
  });

  it("an off-peak period: a moon beside the wallet, the period in the tip; asked with the agent's profile and model", async () => {
    fx.features = new Set(["usage-ledger", "usage-price-periods"]);
    fx.periods = { providers: [{ provider: "deepseek", period: "offpeak", discount: 0.5, until: new Date(Date.now() + 2 * 3_600_000).toISOString() }] };
    const { el, tip } = await chip();
    expect(fx.periodQueries).toEqual([{ profile: "omega", model: "deepseek-v4-flash" }]);
    expect(el.dataset.spendPeriod).toBe("offpeak");
    expect(el.querySelector("[data-spend-offpeak]")?.getAttribute("aria-label")).toBe("pane.spend.offpeakMark");
    expect(tip.some((l) => l.startsWith("pane.spend.offpeak(pane.spend.discount(5),"))).toBe(false); // en: % off
    expect(tip.some((l) => l.startsWith("pane.spend.offpeak(pane.spend.discount(50),"))).toBe(true);
  });

  it("a standard period: no mark, the next start in the tip; an ended period is not shown", async () => {
    fx.features = new Set(["usage-ledger", "usage-price-periods"]);
    const next = new Date(Date.now() + 3_600_000).toISOString();
    fx.periods = { providers: [{ provider: "deepseek", period: "standard", discount: 1, until: next, nextOffpeakAt: next }] };
    let s = await chip();
    expect(s.el.querySelector("[data-spend-offpeak]")).toBeNull();
    expect(s.tip.some((l) => l.startsWith("pane.spend.nextOffpeak("))).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(host);
    resetPricePeriodsForTests();
    fx.periods = { providers: [{ provider: "deepseek", period: "offpeak", discount: 0.5, until: new Date(Date.now() - 1000).toISOString() }] };
    s = await chip();
    expect(s.el.querySelector("[data-spend-offpeak]")).toBeNull();
  });

  it("without the capability: not asked, nothing shown", async () => {
    fx.periods = { providers: [{ provider: "deepseek", period: "offpeak", discount: 0.5, until: new Date(Date.now() + 3_600_000).toISOString() }] };
    const { el, tip } = await chip();
    expect(fx.periodQueries).toEqual([]);
    expect(el.querySelector("[data-spend-offpeak]")).toBeNull();
    expect(tip.some((l) => l.includes("offpeak") || l.includes("nextOffpeak"))).toBe(false);
  });
});
