// @vitest-environment jsdom
// 统计 block (owner 2026-12-07, modules/projects/pages/OverviewStats): 今天 / 7 天 / 30 天 / 全部 (owner 2026-12-14), tokens and spend in big numbers
// (tokens first when part of the window is unpriced, the amount then reads ≥), in (cached) · out · turns, the top 3
// members by tokens, clicks open 用量 for the project / member. English.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectStats, StatsLine } from "../src/renderer/src/lib/projectStats";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const fx = vi.hoisted(() => ({ stats: null as ProjectStats | null, opened: [] as unknown[], past: [] as boolean[] }));
vi.mock("../src/renderer/src/lib/spend", () => ({ useProjectStats: (_h: string, _p: string, _n: string, past: boolean) => (fx.past.push(past), fx.stats) }));
vi.mock("../src/renderer/src/lib/usageScope", () => ({ openUsageFor: (s: unknown) => fx.opened.push(s) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const line = (p: Partial<StatsLine>): StatsLine => ({ tokens: 0, input: 0, cached: 0, output: 0, reasoning: 0, turns: 0, requests: 0, cost: null, unpricedTokens: 0, ...p });
const stats = (lines: ProjectStats["lines"], m: ProjectStats["members"], since: string | null = null): ProjectStats => ({ currency: "USD", day: "2026-12-14", lines, members: m, since });
const members = [{ key: "eva", name: "Eva", tokens: 900_000, cost: 2 }, { key: "alden", name: "Alden", tokens: 300_000, cost: null }, { key: "mika", tokens: 2_000, cost: 0.1 }, { key: "zoe", tokens: 10, cost: 0 }];

describe("统计", () => {
  let StatsSection!: typeof import("../src/renderer/src/modules/projects/pages/OverviewStats")["StatsSection"];
  let I18nProvider!: typeof import("../src/renderer/src/i18n")["I18nProvider"];
  let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
  beforeAll(async () => {
    ({ StatsSection } = await import("../src/renderer/src/modules/projects/pages/OverviewStats"));
    const i18n = await import("../src/renderer/src/i18n");
    I18nProvider = i18n.I18nProvider;
    await i18n.startLocaleReady;
  }, 30_000);
  beforeEach(() => { fx.opened = []; fx.past = []; host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const render = () => act(async () => root.render(h(I18nProvider, null, h(StatsSection, { hostId: "host-a", projectId: "p1", projectName: "Desk" }))));
  const text = (sel: string) => host.querySelector(sel)?.textContent ?? null;

  it("today, all priced: spend first, then tokens; the split line; the top 3 by tokens with bars", async () => {
    fx.stats = stats({ today: line({ tokens: 1_234_000, input: 1_150_000, cached: 980_000, output: 84_000, reasoning: 12_000, turns: 48, requests: 130, cost: 3.4 }), week: line({ tokens: 9_000_000, cost: 20 }) }, { today: members, week: members });
    await render();
    expect(host.querySelector("[data-stats-window]")?.getAttribute("data-stats-window")).toBe("today");
    expect([...host.querySelectorAll("[data-stats-big]")].map((e) => e.getAttribute("data-stats-big"))).toEqual(["spend", "tokens"]);
    expect(text("[data-stats=spend]")).toBe("$3.40");
    expect(text("[data-stats=tokens]")).toBe("1.2M");
    expect(text("[data-stats-split]")).toBe("In 1.1M (cached 980.0k) · Out 84.0k · 48 turns");
    expect(host.querySelector("[data-stats-split]")?.getAttribute("title")).toBe("Reasoning output 12.0k, 130 model requests");
    expect([...host.querySelectorAll("[data-spend-member]")].map((e) => e.getAttribute("data-spend-member"))).toEqual(["eva", "alden", "mika"]);
    expect(host.querySelector("[data-spend-unpriced]")).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>("[data-stats-totals]")!.click());
    await act(async () => host.querySelector<HTMLButtonElement>("[data-spend-member=alden]")!.click());
    expect(fx.opened).toEqual([{ kind: "project", hostId: "host-a", id: "p1", name: "Desk" }, { kind: "agent", hostId: "host-a", id: "alden", name: "Alden" }]);
  });

  it("partly unpriced: tokens lead, the amount reads ≥ with 部分未定价; 7 天 switches", async () => {
    fx.stats = stats({ today: line({ tokens: 500, cost: 0.2, unpricedTokens: 100 }), week: line({ tokens: 2_000_000, input: 1_900_000, output: 100_000, turns: 1, cost: null, unpricedTokens: 2_000_000 }) }, { today: [], week: members.slice(0, 1) });
    await render();
    expect([...host.querySelectorAll("[data-stats-big]")].map((e) => e.getAttribute("data-stats-big"))).toEqual(["tokens", "spend"]);
    expect(text("[data-stats=spend]")).toBe("≥ $0.20");
    expect(text("[data-spend-unpriced]")).toBe("Partly unpriced");
    expect(host.querySelector("[data-stats-members]")).toBeNull();
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === "7 days")!.click());
    expect(text("[data-stats=tokens]")).toBe("2.0M");
    expect(text("[data-stats=spend]")).toBe("—");
    expect(text("[data-spend-unpriced]")).toBe("Unpriced");
    expect(text("[data-stats-split]")).toBe("In 1.9M · Out 100.0k · 1 turn");
  });

  it("nothing today: opens on 7 天; picking 今天 says there is none yet; nothing at all: no block", async () => {
    fx.stats = stats({ today: line({}), week: line({ tokens: 10, cost: 0.01 }) }, { today: [], week: [] });
    await render();
    expect(host.querySelector("[data-stats-window]")?.getAttribute("data-stats-window")).toBe("week");
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === "Today")!.click());
    expect(text("[data-stats-empty]")).toBe("No usage today yet");
    fx.stats = null;
    await render();
    expect(host.querySelector("[data-overview-block=stats]")).toBeNull();
  });
  it("30 天 / 全部 ask for the past, wait for it, then show their own totals and members; the tip names the first day", async () => {
    const week = line({ tokens: 2_000, cost: 1 });
    fx.stats = stats({ today: week, week }, { today: members, week: members }, "2026-09-02");
    await render();
    expect(fx.past.every((p) => p === false)).toBe(true);
    expect([...host.querySelectorAll("[role=radio]")].map((b) => b.textContent)).toEqual(["Today", "7 days", "30 days", "All"]);
    expect(host.querySelector("[data-info-mark]")?.getAttribute("data-tip")).toContain("All starts on 2026-09-02");
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === "30 days")!.click());
    expect(fx.past.at(-1)).toBe(true);
    expect(text("[data-stats-loading]")).toBe("Reading earlier usage…");
    fx.stats = stats({ today: week, week, month: line({ tokens: 30_000, cost: 5 }), all: line({ tokens: 4_000_000, cost: 80 }) }, { today: members, week: members, month: members.slice(1, 2), all: members.slice(2, 3) }, "2026-09-02");
    await render();
    expect(text("[data-stats=tokens]")).toBe("30.0k");
    expect([...host.querySelectorAll("[data-spend-member]")].map((e) => e.getAttribute("data-spend-member"))).toEqual(["alden"]);
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === "All")!.click());
    expect(host.querySelector("[data-stats-window]")?.getAttribute("data-stats-window")).toBe("all");
    expect(text("[data-stats=spend]")).toBe("$80.00");
    expect([...host.querySelectorAll("[data-spend-member]")].map((e) => e.getAttribute("data-spend-member"))).toEqual(["mika"]);
  });

  it("quiet for 7 days but used before: opens on 全部; an empty window says so", async () => {
    fx.stats = stats({ today: line({}), week: line({}), month: line({}), all: line({ tokens: 10, cost: 0.01 }) }, { today: [], week: [], month: [], all: [] });
    await render();
    expect(host.querySelector("[data-stats-window]")?.getAttribute("data-stats-window")).toBe("all");
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === "30 days")!.click());
    expect(text("[data-stats-empty]")).toBe("No usage in this period");
  });
});
