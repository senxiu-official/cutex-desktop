// @vitest-environment jsdom
// Members named by the usage ledger (owner 2026-12-07): 统计 / 用量 / 谁在用 show the agent's name from the agent lists
// (session ID first, archived agents too), then the ledger's own name, then a name-keyed ledger's key; a session ID no
// list knows reads 未知成员 with the raw ID kept in the tooltip — never the raw key (e.g. `cutex.ag-review`) as a name.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsageReport } from "../src/shared/ipc";

const REVIEW = "cutex.ag-review";
const OLD = "cutex.aaaaaaaa-0000-4000-8000-0000000a1d00";
const GONE = "cutex.cccccccc-0000-4000-8000-00000000dead";
const fx = vi.hoisted(() => ({ openAgent: vi.fn(), ensureArchived: vi.fn(async () => {}), index: new Map<string, unknown>(), pending: false, stats: null as unknown, opened: [] as unknown[] }));
vi.mock("../src/renderer/src/store", () => {
  const state = { openAgent: fx.openAgent, ensureArchived: fx.ensureArchived, get sidebar() { return { archivedPending: fx.pending }; }, byHost: {}, hosts: null };
  const useApp = Object.assign((pick: (s: typeof state) => unknown) => pick(state), { getState: () => state });
  return { useApp };
});
vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));
vi.mock("../src/renderer/src/lib/agentLook", () => ({ agentIndex: () => fx.index }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "local", useConvSession: () => null }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, p?: Record<string, unknown>) => (p ? `${key}${JSON.stringify(p)}` : key) }) }));
vi.mock("../src/renderer/src/lib/spend", () => ({ useProjectStats: () => fx.stats }));
vi.mock("../src/renderer/src/lib/usageScope", () => ({ openUsageFor: (s: unknown) => fx.opened.push(s) }));

const { resolveSpendMember } = await import("../src/renderer/src/lib/spendMember");
const { withAgentNames } = await import("../src/renderer/src/modules/usage/agentNames");
const { SpendMemberName } = await import("../src/renderer/src/components/SpendMemberName");
const { WhoUses } = await import("../src/renderer/src/components/QuotaInsight");
const { StatsSection } = await import("../src/renderer/src/modules/projects/pages/OverviewStats");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const entry = (id: string, displayName: string, hostId = "host-a", lifecycle = "active") => [id, { hostId, session: { cutexSessionId: id, displayName, formalAgentName: null, lifecycle }, row: { projectId: "p1" } }] as const;
let div: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fx.index = new Map<string, unknown>([entry(REVIEW, "release review"), entry(OLD, "Old Kai", "host-a", "retired"), entry("cutex.eva", "Eva")]);
  fx.pending = false; fx.ensureArchived.mockClear(); fx.opened = [];
  div = document.createElement("div"); document.body.append(div); root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); });
const draw = (node: ReturnType<typeof h>) => act(async () => root.render(node));

describe("resolveSpendMember", () => {
  it("a session ID: the lists' name (archived too), even when the ledger's name is the key itself", () => {
    expect(resolveSpendMember(fx.index as never, REVIEW, REVIEW).name).toBe("release review");
    expect(resolveSpendMember(fx.index as never, REVIEW, null).name).toBe("release review");
    expect(resolveSpendMember(fx.index as never, OLD, null).name).toBe("Old Kai");
  });
  it("an ID no list knows: the ledger's own name, else none (未知成员) — never the raw key", () => {
    expect(resolveSpendMember(fx.index as never, GONE, "Ghost").name).toBe("Ghost");
    expect(resolveSpendMember(fx.index as never, GONE, GONE).name).toBeNull();
    expect(resolveSpendMember(fx.index as never, GONE, null).name).toBeNull();
  });
  it("a name-keyed ledger: the agent by that name on the host, else the name itself", () => {
    expect(resolveSpendMember(fx.index as never, "Eva", null, "host-a").entry?.session.cutexSessionId).toBe("cutex.eva");
    expect(resolveSpendMember(fx.index as never, "Mika", null, "host-a")).toMatchObject({ entry: null, name: "Mika" });
  });
});

describe("用量 by 成员", () => {
  it("rows carry the lists' names; unknown IDs stay one series each, marked unknown", () => {
    const row = (agent: string | null, agentName: string | null) => ({ key: { day: "2026-12-07", agent, agentName }, total: 1 });
    const report = { rows: [row(REVIEW, REVIEW), row(GONE, null), row("cutex.ffffffff-0000-4000-8000-000000000001", null), row(null, null)], totals: {} } as unknown as UsageReport;
    const named = withAgentNames(report, (k, n, host) => resolveSpendMember(fx.index as never, k, n, host));
    expect(named.report.rows.map((r) => r.key.agentName)).toEqual(["release review", GONE, "cutex.ffffffff-0000-4000-8000-000000000001", null]);
    expect([...named.unknown]).toEqual([GONE, "cutex.ffffffff-0000-4000-8000-000000000001"]);
  });
});

describe("SpendMemberName", () => {
  it("known: links the agent by its current name; unknown: 未知成员, the raw ID in the tooltip", async () => {
    await draw(h(SpendMemberName, { member: resolveSpendMember(fx.index as never, REVIEW, REVIEW), hostId: "host-a" }));
    expect(div.textContent).toBe("release review");
    expect(div.querySelector("[data-agent-link]")?.getAttribute("data-agent-link")).toBe(REVIEW);
    // A resolved member carries its avatar (docs/ui/identity.md C4); 未知成员 has none.
    expect(div.querySelector("[data-entity-icon=agent]")?.getAttribute("data-entity-id")).toBe(REVIEW);
    await draw(h(SpendMemberName, { member: resolveSpendMember(fx.index as never, GONE, GONE), hostId: "host-a" }));
    expect(div.textContent).toBe("mention.agentUnknownMember");
    expect(div.querySelector("[data-agent-link]")?.getAttribute("data-agent-link")).toBe("unknown");
    expect(div.querySelector("[data-agent-link]")?.getAttribute("data-tip")).toContain(`mention.agentIdLine{"id":"${GONE}"}`);
    expect(div.querySelector("[data-entity-icon]")).toBeNull();
  });
});

describe("统计 members", () => {
  it("names from the lists; an unknown ID reads 未知成员 and opens 用量 under that label; archived agents are read for it", async () => {
    fx.pending = true;
    const line = { tokens: 10, input: 5, cached: 0, output: 5, reasoning: 0, turns: 1, requests: 1, cost: 1, unpricedTokens: 0 };
    const members = [{ key: REVIEW, name: REVIEW, tokens: 9, cost: 1 }, { key: GONE, tokens: 1, cost: 0 }];
    fx.stats = { currency: "USD", day: "2026-12-14", lines: { today: line, week: line }, members: { today: members, week: members }, since: null };
    await draw(h(StatsSection, { hostId: "host-a", projectId: "p1", projectName: "Desk" }));
    const rows = [...div.querySelectorAll("[data-spend-member]")];
    expect(rows.map((r) => r.querySelector("[data-agent-link]")?.textContent)).toEqual(["release review", "mention.agentUnknownMember"]);
    expect(fx.ensureArchived).toHaveBeenCalledWith("host-a");
    await act(async () => (rows[1] as HTMLButtonElement).click());
    expect(fx.opened).toEqual([{ kind: "agent", hostId: "host-a", id: GONE, name: "mention.agentUnknownMember" }]);
  });
});

describe("谁在用", () => {
  it("names from the lists; an unknown ID reads 未知成员 with its ID in the tooltip", async () => {
    const row = (id: string, agentName: string | null, units: number) => ({ cutexSessionId: id, agentName, units, share: units, sessionDeleted: false, running: false });
    const attribution = { rows: [row(REVIEW, null, 60), row(GONE, null, 40)], unitsPerPercent: null, coverage: null } as never;
    await draw(h(WhoUses, { attribution, onOpenAgent: () => {}, hostId: "host-a" }));
    const rows = [...div.querySelectorAll("[data-quota-who-row]")];
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("release review"), expect.stringContaining("mention.agentUnknownMember")]);
    expect(rows[1]!.getAttribute("data-tip")).toContain(`mention.agentIdLine{"id":"${GONE}"}`);
    expect(div.textContent).not.toContain(GONE);
  });
});

describe("版本清单 names (AgentNameRun)", () => {
  it("a resolved agent carries its avatar before its link; a name no list knows stays words; every name stays", async () => {
    const { AgentNameRun } = await import("../src/renderer/src/components/AgentNameRun");
    await draw(h(AgentNameRun, { agents: [{ id: REVIEW, name: "release review" }, { id: GONE, name: "Ghost" }, { id: OLD, name: "Old Kai" }], hostId: "host-a", separator: "、" }));
    expect(div.textContent).toBe("release review、Ghost、Old Kai");
    expect([...div.querySelectorAll("[data-entity-icon=agent]")].map((e) => e.getAttribute("data-entity-id"))).toEqual([REVIEW, OLD]);
    expect([...div.querySelectorAll("[data-agent-link]")].map((e) => e.getAttribute("data-agent-link"))).toEqual([REVIEW, OLD]);
  });
});
