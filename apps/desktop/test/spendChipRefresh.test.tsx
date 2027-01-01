// @vitest-environment jsdom
// 花费 in the conversation header (owner 2026-12-11): new usage (a finished turn) reads the host's shared report again,
// coalesced; a first empty report no longer keeps the chip hidden; missing prices and how usage is paid
// (components/AgentSpendChip, lib/spend, lib/usageSignal).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({
  rows: [] as unknown[],
  calls: 0,
  state: { hosts: null, openSettings: () => {} } as Record<string, unknown>,
}));

vi.mock("../src/renderer/src/bridge", () => {
  const usage = () => {
    fx.calls += 1;
    return Promise.resolve({ currency: "USD", rows: fx.rows });
  };
  return { api: { usage }, apiFor: () => ({ usage }), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join(",")})` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useApp: Object.assign((select: (s: unknown) => unknown) => select(fx.state), { getState: () => fx.state, setState: () => {}, subscribe: () => () => {} }),
  featuresOf: () => new Set(["usage-ledger"]),
}));

const { AgentSpendChip } = await import("../src/renderer/src/components/AgentSpendChip");
const { resetSpendForTests, REFRESH_DELAY_MS, REFRESH_GAP_MS } = await import("../src/renderer/src/lib/spend");
const { agentUsageChanged } = await import("../src/renderer/src/lib/usageSignal");
const { localDay } = await import("@cutex-desktop/cutex-client/spend");

const HOST = "local";
const AGENT = "cutex.ag-spend";
let host: HTMLDivElement;
let root: Root;

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const chip = () => host.querySelector<HTMLButtonElement>("[data-conv-item=spend]");
const row = (extra: Record<string, unknown>) => ({ key: { agent: AGENT, day: localDay(new Date()) }, total: 12_340, ...extra });

async function mount(): Promise<void> {
  await act(async () => root.render(h(AgentSpendChip, { hostId: HOST, sessionId: AGENT, name: "Spend" })));
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  resetSpendForTests();
  fx.rows = [];
  fx.calls = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  resetSpendForTests();
  vi.useRealTimers();
});

describe("new usage after an empty report", () => {
  it("shows once a turn ends: the report is read again a few seconds later", async () => {
    await mount();
    expect(fx.calls).toBe(1);
    expect(chip()).toBeNull();

    fx.rows = [row({ estimatedCost: 1.239, billingMode: "api" })];
    agentUsageChanged(HOST);
    await act(async () => { vi.advanceTimersByTime(REFRESH_DELAY_MS); });
    await flush();
    expect(fx.calls).toBe(2);
    expect(chip()?.textContent).toBe("pane.spend.labelApi(pane.spend.today($1.24))");
  });

  it("many turns ending together make one read; the next comes no sooner than the gap", async () => {
    await mount();
    for (let i = 0; i < 6; i++) agentUsageChanged(HOST);
    await act(async () => { vi.advanceTimersByTime(REFRESH_DELAY_MS); });
    await flush();
    expect(fx.calls).toBe(2);

    agentUsageChanged(HOST);
    agentUsageChanged(HOST);
    await act(async () => { vi.advanceTimersByTime(REFRESH_DELAY_MS); });
    await flush();
    expect(fx.calls).toBe(2);
    await act(async () => { vi.advanceTimersByTime(REFRESH_GAP_MS); });
    await flush();
    expect(fx.calls).toBe(3);
  });

  it("another host's turns leave this report alone", async () => {
    await mount();
    agentUsageChanged("workstation");
    await act(async () => { vi.advanceTimersByTime(REFRESH_GAP_MS); });
    await flush();
    expect(fx.calls).toBe(1);
  });

  it("an expired empty report is read again when the window comes back", async () => {
    await mount();
    fx.rows = [row({ estimatedCost: 0.5 })];
    window.dispatchEvent(new Event("focus"));
    await flush();
    expect(fx.calls).toBe(1); // still fresh
    await act(async () => { vi.advanceTimersByTime(3 * 60_000 + 1); });
    window.dispatchEvent(new Event("focus"));
    // The refresh on coming back runs after the window's first frame (lib/resumeGate; at most 250 ms).
    await act(async () => { vi.advanceTimersByTime(300); });
    await flush();
    expect(fx.calls).toBe(2);
    expect(chip()?.textContent).toBe("pane.spend.today($0.50)");
  });
});

describe("missing prices and how usage is paid", () => {
  const shown = async (rows: unknown[]) => {
    fx.rows = rows;
    await mount();
    return { text: chip()?.textContent, tip: chip()?.getAttribute("data-tip") ?? "", billing: chip()?.dataset.spendBilling };
  };

  it("a subscription shows 「API 等价」", async () => {
    expect(await shown([row({ estimatedCost: 2, billingMode: "subscription" })])).toMatchObject({ text: "pane.spend.labelSubscription(pane.spend.today($2.00))", billing: "subscription" });
  });

  it("nothing priced: the tokens with *, never $0.00 — r331 (omitted) and older hosts (0 beside unpricedTokens) alike", async () => {
    for (const r of [row({ unpricedTokens: 12_340, billingMode: "api" }), row({ estimatedCost: 0, unpricedTokens: 12_340 })]) {
      await act(async () => root.unmount());
      resetSpendForTests();
      root = createRoot(host);
      const s = await shown([r]);
      expect(s.text).toMatch(/pane\.spend\.today\(pane\.spend\.tokens\(12\.3k\)\)\)?\*$/);
      expect(s.text).not.toContain("$0.00");
      expect(s.tip).toContain("pane.spend.unpricedAll");
    }
  });

  it("partly priced: the priced amount with *; a host that does not say keeps 「按 API 价格估算」", async () => {
    const s = await shown([row({ estimatedCost: 0.8, unpricedTokens: 400 })]);
    expect(s).toMatchObject({ text: "pane.spend.today($0.80)*", billing: "unknown" });
    expect(s.tip.split("\n")).toEqual(["pane.spend.tip($0.80,$0.80)", "pane.spend.unpriced"]);
  });
});

describe("wiring", () => {
  it("the store says a finished turn is new usage", () => {
    const store = readFileSync(join(__dirname, "../src/renderer/src/store.ts"), "utf8");
    expect(store).toContain(`if (nm === "turn/completed") agentUsageChanged(hostId);`);
  });
});
