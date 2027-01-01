// @vitest-environment jsdom
// The agent page's 用量 (owner 2026-12-21): this agent's rows of its host's ledger over 30 days — today / 7 / 30 days, by day,
// by model — summed as cutex priced them (lib/agentUsage), worded as the header's 花费 (subscription / per-token / not
// said, one original currency, unpriced *); a host without a ledger says so; 「在用量页打开」 narrows 用量 to the agent.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentUsage, agentUsageWindow, dayShares, type AgentUsageRow } from "../src/renderer/src/lib/agentUsage";

const mocks = vi.hoisted(() => ({ ledger: true, usage: undefined as unknown, failed: false, retry: vi.fn(), open: vi.fn(), usagePage: true, bar: { active: [{ cutexSessionId: "eva", displayName: "Eva" }], retired: [] } as Record<string, unknown[]> }));
vi.mock("../src/renderer/src/lib/spend", () => ({
  useUsageLedger: () => mocks.ledger,
  useAgentUsage: () => ({ usage: mocks.usage, failed: mocks.failed, retry: mocks.retry }),
  spendAmount: (line: { cost: number | null; tokens: number }, currency: string, tokens: (n: string) => string) => (line.cost !== null ? `${currency === "USD" ? "$" : ""}${line.cost.toFixed(2)}` : tokens(String(line.tokens))),
}));
vi.mock("../src/renderer/src/lib/usageScope", () => ({ openUsageFor: mocks.open }));
vi.mock("../src/renderer/src/modules/react", () => ({ useModuleEnabled: () => mocks.usagePage }));
vi.mock("../src/renderer/src/lib/pricePeriod", () => ({ usePricePeriod: () => null, periodNote: () => null }));
vi.mock("../src/renderer/src/lib/modelDisplay", () => ({ useModelName: () => (id: string) => (id === "gpt-5.5" ? "GPT 5.5" : id) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (s: unknown) => unknown) => select({}), sidebarOf: () => mocks.bar }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}(${Object.values(vars).join("|")})` : key) }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { AgentUsageTab } = await import("../src/renderer/src/modules/conversation/AgentUsageTab");

const TODAY = "2026-12-21";
const row = (day: string, model: string, total: number, cost: number | null, extra: Partial<AgentUsageRow> = {}, agent = "eva"): AgentUsageRow =>
  ({ key: { agent, model, day }, total, ...(cost === null ? { unpricedTokens: total } : { estimatedCost: cost }), ...extra });

describe("agentUsage", () => {
  it("only this agent, today / 7 / 30 days, 30 bars oldest first, models by cost", () => {
    const u = agentUsage({ currency: "USD", rows: [
      row(TODAY, "gpt-5.5", 1000, 1), row("2026-12-16", "gpt-5.5", 2000, 2), row("2026-11-22", "deepseek", 4000, 0.5),
      row("2026-11-21", "gpt-5.5", 9000, 9), // 31 days ago: out
      row(TODAY, "gpt-5.5", 7000, 7, {}, "mika"), // another agent: out
    ] }, "eva", TODAY)!;
    expect([u.today.cost, u.week.cost, u.month.cost]).toEqual([1, 3, 3.5]);
    expect([u.today.tokens, u.week.tokens, u.month.tokens]).toEqual([1000, 3000, 7000]);
    expect(u.days).toHaveLength(30);
    expect([u.days[0]!.key, u.days[29]!.key]).toEqual(["2026-11-22", TODAY]);
    expect(u.models.map((m) => [m.key, m.cost])).toEqual([["gpt-5.5", 3], ["deepseek", 0.5]]);
    expect(dayShares(u)[29]).toBe(0.5);
    expect(agentUsage({ rows: [row(TODAY, "x", 1, 1, {}, "mika")] }, "eva", TODAY)).toBeNull();
  });

  it("how it is paid, unpriced parts and one original currency follow cutex-client's rules", () => {
    const cny = { currency: "CNY", amount: 7.2, rate: 7.2 };
    const u = agentUsage({ rows: [row(TODAY, "deepseek", 10, 1, { billingMode: "api", originalCost: cny }), row(TODAY, "kimi", 5, null, { billingMode: "api" })] }, "eva", TODAY)!;
    expect(u.billing).toBe("api");
    expect(u.unpriced).toBe(true);
    expect(u.today.original).toMatchObject({ currency: "CNY", amount: 7.2 });
    expect(u.models.find((m) => m.key === "kimi")).toMatchObject({ cost: null, unpriced: true });
    expect(agentUsage({ rows: [row(TODAY, "a", 1, 1, { billingMode: "subscription" }), row(TODAY, "b", 1, 1, { billingMode: "api" })] }, "eva", TODAY)!.billing).toBeNull();
  });

  it("each window marks its own unpriced usage; how it is paid is read over the 7 days, as the header's 花费", () => {
    const u = agentUsage({ rows: [
      row(TODAY, "gpt-5.5", 10, 1, { billingMode: "subscription" }),
      row("2026-12-01", "kimi", 5, null, { billingMode: "api" }),
    ] }, "eva", TODAY)!;
    expect([u.today.unpriced, u.week.unpriced, u.month.unpriced]).toEqual([false, false, true]);
    expect(u.billing).toBe("subscription");
    // Nothing in the 7 days: the 30 days say it.
    expect(agentUsage({ rows: [row("2026-12-01", "kimi", 5, 1, { billingMode: "api" })] }, "eva", TODAY)!.billing).toBe("api");
  });

  it("the window is the 30 days ending the desktop's today", () => {
    expect(agentUsageWindow(new Date(2026, 11, 21, 9))).toEqual({ from: "2026-11-22", to: TODAY });
  });
});

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  mocks.ledger = true; mocks.usagePage = true; mocks.failed = false; mocks.open.mockReset(); mocks.retry.mockReset();
  mocks.bar = { active: [{ cutexSessionId: "eva", displayName: "Eva" }], retired: [] };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const draw = () => act(() => root.render(h(AgentUsageTab, { hostId: "h", sessionId: "eva" })));

describe("AgentUsageTab", () => {
  it("a subscription: API 等价, the three windows, 30 bars, models named, and 在用量页打开 narrows 用量 to the agent", () => {
    mocks.usage = agentUsage({ currency: "USD", rows: [row(TODAY, "gpt-5.5", 1000, 1.5, { billingMode: "subscription" })] }, "eva", TODAY);
    draw();
    expect(host.querySelector("[data-agent-usage]")!.getAttribute("data-agent-usage")).toBe("data");
    expect(host.querySelector("[data-agent-usage-billing]")!.textContent).toBe("conversation.agentUsage.billingSubscription");
    expect([...host.querySelectorAll("[data-agent-usage-stat] [data-agent-usage-amount]")].map((e) => e.textContent)).toEqual(["$1.50", "$1.50", "$1.50"]);
    expect(host.querySelectorAll("[data-agent-usage-day]")).toHaveLength(30);
    expect(host.querySelector("[data-agent-usage-model='gpt-5.5']")!.textContent).toContain("GPT 5.5");
    act(() => host.querySelector<HTMLButtonElement>("[data-agent-usage-open]")!.click());
    expect(mocks.open).toHaveBeenCalledWith({ kind: "agent", hostId: "h", id: "eva", name: "Eva" });
  });

  it("one non-USD currency reads in it, the USD value on hover; unpriced usage is marked", () => {
    mocks.usage = agentUsage({ currency: "USD", rows: [row(TODAY, "deepseek", 10, 1, { billingMode: "api", originalCost: { currency: "CNY", amount: 7.2, rate: 7.2 } }), row(TODAY, "kimi", 5, null, { billingMode: "api" })] }, "eva", TODAY);
    draw();
    const today = host.querySelector("[data-agent-usage-stat='today'] [data-agent-usage-amount]")!;
    expect(today.textContent).toBe("¥7.20*");
    expect(today.getAttribute("data-tip")).toContain("$1.00");
    expect(host.querySelector("[data-agent-usage-unpriced]")!.textContent).toBe("pane.spend.unpriced");
  });

  it("a wide page: the windows in three columns; a narrow one: one line each", () => {
    mocks.usage = agentUsage({ currency: "USD", rows: [row(TODAY, "gpt-5.5", 1000, 1.5)] }, "eva", TODAY);
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 420 } as DOMRect);
    draw();
    expect(host.querySelector("[data-agent-usage-stats]")!.getAttribute("data-agent-usage-stats")).toBe("columns");
    rect.mockReturnValue({ width: 220 } as DOMRect);
    act(() => root.unmount()); root = createRoot(host);
    draw();
    expect(host.querySelector("[data-agent-usage-stats]")!.getAttribute("data-agent-usage-stats")).toBe("lines");
    rect.mockRestore();
  });

  it("only the window with unpriced usage is marked *", () => {
    mocks.usage = agentUsage({ currency: "USD", rows: [row(TODAY, "gpt-5.5", 10, 1), row("2026-12-01", "kimi", 5, null)] }, "eva", TODAY);
    draw();
    expect([...host.querySelectorAll("[data-agent-usage-stat] [data-agent-usage-amount]")].map((e) => e.textContent)).toEqual(["$1.00", "$1.00", "$1.00*"]);
  });

  it("a failed read is not 「没有用量」: it says so, and 重试 reads again", () => {
    mocks.usage = null; mocks.failed = true;
    draw();
    expect(host.querySelector("[data-agent-usage]")!.getAttribute("data-agent-usage")).toBe("failed");
    expect(host.querySelector("[data-agent-usage-note]")!.textContent).toContain("conversation.agentUsage.failed");
    act(() => host.querySelector<HTMLButtonElement>("[data-agent-usage-retry]")!.click());
    expect(mocks.retry).toHaveBeenCalledTimes(1);
  });

  it("an archived agent's 在用量页打开 carries its name, not its session ID", () => {
    mocks.bar = { active: [], retired: [{ cutexSessionId: "eva", displayName: "Eva (archived)" }] };
    mocks.usage = agentUsage({ currency: "USD", rows: [row(TODAY, "gpt-5.5", 1000, 1.5)] }, "eva", TODAY);
    draw();
    act(() => host.querySelector<HTMLButtonElement>("[data-agent-usage-open]")!.click());
    expect(mocks.open).toHaveBeenCalledWith({ kind: "agent", hostId: "h", id: "eva", name: "Eva (archived)" });
  });

  it("no ledger on the host: the note, no link; no usage: its note; the usage module off: no link", () => {
    mocks.ledger = false; mocks.usage = null;
    draw();
    expect(host.querySelector("[data-agent-usage]")!.getAttribute("data-agent-usage")).toBe("no-ledger");
    expect(host.textContent).toBe("conversation.agentUsage.noLedger");
    mocks.ledger = true;
    draw();
    expect(host.querySelector("[data-agent-usage-note]")!.textContent).toBe("conversation.agentUsage.empty");
    expect(host.querySelector("[data-agent-usage-open]")).not.toBeNull();
    mocks.usagePage = false;
    draw();
    expect(host.querySelector("[data-agent-usage-open]")).toBeNull();
  });
});
