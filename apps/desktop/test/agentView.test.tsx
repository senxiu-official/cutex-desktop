// @vitest-environment jsdom
// 智能体视图 (owner 2026-12-03, modules/conversation/AgentView): the agent's status panels as overview sections — title
// and count outside the card, 「全部 →」 opens that panel alone, a capped height (子智能体 a summary); the panels with
// nothing share one quiet line. One launcher tile under 工具 instead of the 状态 tiles.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ items: [] as { item: unknown }[], opened: [] as unknown[], has: new Set<string>() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/statusItemsView", () => ({ useStatusItems: () => state.items }));
vi.mock("../src/renderer/src/lib/sideComponents", () => ({ sideRegistry: () => ({ has: (k: string) => state.has.has(k) }) }));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openSide: (...a: unknown[]) => void state.opened.push(a) }));
import { AgentViewBody } from "../src/renderer/src/modules/conversation/AgentView";
import { agentViewComponent } from "../src/renderer/src/modules/conversation/agentViewItem";

const item = (id: string, data: unknown) => ({
  item: {
    id,
    titleKey: `${id}.title`,
    useStatus: () => (data === null ? null : { data, line: { icon: null, text: "", title: "" } }),
    Meta: ({ data: d }: { data: unknown }) => <span>{String(d)}</span>,
    Body: ({ data: d }: { data: unknown }) => <div data-body={id}>{String(d)}</div>,
  },
});

const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => {
  act(() => root.render(null));
  state.opened = [];
  state.has = new Set();
});

const render = () => act(() => root.render(<AgentViewBody {...({ sessionId: "eva", hostId: "local" } as unknown as Parameters<typeof AgentViewBody>[0])} />));

it("draws a section per panel with something, title and count outside the card, 全部 → opening that panel", () => {
  state.items = [item("delegations.status", 2), item("goal.status", null), item("subagents.status", 3), item("alarms.status", null)];
  state.has = new Set(["status:delegations.status", "status:subagents.status"]);
  render();
  const sections = [...host.querySelectorAll("[data-agent-view-section]")];
  expect(sections.map((s) => s.getAttribute("data-agent-view-section"))).toEqual(["delegations.status", "subagents.status"]);
  expect(sections[0]!.querySelector("h3")!.textContent).toContain("delegations.status.title2");
  expect(sections[0]!.querySelector("[data-overview-card] [data-body]")).not.toBeNull();
  // Capped: 子智能体 a summary, the others a little taller.
  const cap = (s: Element) => (s.querySelector("[data-overview-card]") as HTMLElement).style.maxHeight;
  expect(cap(sections[0]!)).toBe("232px");
  expect(cap(sections[1]!)).toBe("168px");
  act(() => (sections[1]!.querySelector("[data-overview-link]") as HTMLButtonElement).click());
  expect(state.opened).toEqual([["status:subagents.status", {}, { focus: true, reveal: true }]]);
});

it("folds the panels with nothing into one line, and offers no 全部 where the panel has no Shelf view", () => {
  state.items = [item("jobs.status", 1), item("goal.status", null), item("alarms.status", null)];
  render();
  expect(host.querySelector("[data-agent-view-empty]")!.getAttribute("data-agent-view-empty")).toBe("goal.status alarms.status");
  expect(host.querySelector("[data-agent-view-empty]")!.textContent).toBe("conversation.agentView.nonegoal.status.title·alarms.status.title");
  expect(host.querySelector("[data-overview-link]")).toBeNull();
});

it("is one follow-the-agent Shelf card with a 工具 launcher", () => {
  expect(agentViewComponent).toMatchObject({ id: "conversation.agentView", instances: "singleton", defaultBinding: "follow", launcher: { category: "tool" } });
});
