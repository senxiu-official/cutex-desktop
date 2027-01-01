// @vitest-environment jsdom
// 智能体视图 (owner 2026-12-03, modules/conversation/AgentView): the agent's status panels as overview sections — title
// and count outside the card; the panels with nothing share one quiet line. One launcher tile under 工具 instead of the
// 状态 tiles. Owner 2026-12-21 (方向 A): no section scrolls inside; 「全部 ›」 opens the section as 进展's sub-page.
// Owner 2026-12-22 (方案 1): 进展 is an overview — a long list shows three rows, one line each (`compact`); 要处理 and 委托
// are tabs of their own (their 「全部 ›」 goes there); the ordinary layout's tabs are 进展 · 要处理 · 委托 · 规则 · 用量 ·
// 信息 · 管理, each with its icon and, for 要处理 / 委托, its count.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ layouts: [] as { item: unknown; moduleId?: string }[], reported: [] as [string, string][], items: [] as { item: unknown; moduleId?: string }[], opened: [] as unknown[], has: new Set<string>(), gutter: [] as { item: unknown }[], popover: [] as unknown[], blocked: new Set<string>() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/statusItemsView", () => ({ useStatusItems: () => state.items }));
vi.mock("../src/renderer/src/lib/sideComponents", () => ({ sideRegistry: () => ({ has: (k: string) => state.has.has(k) }) }));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openSide: (...a: unknown[]) => void state.opened.push(a) }));
vi.mock("../src/renderer/src/lib/gutterItems", () => ({ useGutterItems: () => ({ left: state.gutter, right: [] }) }));
vi.mock("../src/renderer/src/lib/hostGatingView", () => ({ useHostEntryGate: () => (e: { moduleId: string }) => !state.blocked.has(e.moduleId) }));
vi.mock("../src/renderer/src/modules/react", () => ({ useSlot: () => state.layouts }));
vi.mock("../src/renderer/src/modules/app", () => ({ appModules: () => ({ modules: [], reportError: (id: string, e: Error) => void state.reported.push([id, e.message]) }), services: {} }));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: {}, api: {}, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/lib/gutterStore", () => ({ setGutterPopover: (id: string) => void state.popover.push(id) }));
vi.mock("../src/renderer/src/modules/conversation/AgentUsageTab", () => ({ AgentUsageTab: ({ sessionId }: { sessionId: string }) => <div data-tab-stub="usage">{sessionId}</div> }));
vi.mock("../src/renderer/src/modules/conversation/AgentPageTabs", async () => {
  const { useState } = await import("react");
  return {
    AgentManageTab: ({ sessionId }: { sessionId: string }) => <div data-tab-stub="manage">{sessionId}</div>,
    AgentRulesTab: ({ sessionId }: { sessionId: string }) => <div data-tab-stub="rules">{sessionId}</div>,
    // A form with an unsaved edit (its own state).
    AgentInfoTab: ({ sessionId }: { sessionId: string }) => {
      const [draft, setDraft] = useState("");
      return <div data-tab-stub="info" data-draft={draft} onClick={() => setDraft("edited")}>{sessionId}</div>;
    },
  };
});
import { limitRows, MoreRows, useStatusListLimit } from "../src/renderer/src/lib/statusListLimit";
import { agentPageKey, agentPageTabOf, setAgentPageTab, useAgentPageState } from "../src/renderer/src/lib/agentPageState";
import { AgentViewBody, namedTabs, statusCount, TAB_ICONS } from "../src/renderer/src/modules/conversation/AgentView";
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
  state.gutter = [];
  state.popover = [];
  state.blocked = new Set();
  state.layouts = [];
  state.reported = [];
  useAgentPageState.setState({ tab: {}, sub: {} });
});

const render = () => act(() => root.render(<AgentViewBody {...({ sessionId: "eva", hostId: "local" } as unknown as Parameters<typeof AgentViewBody>[0])} />));

it("gives Revert only its direct entry even with an oversized summary", () => {
  state.items = [item("conversation.incomingStatus", "long ".repeat(400))];
  render();
  const section = host.querySelector("[data-agent-view-section='conversation.incomingStatus']")!;
  expect(section.querySelector("[data-body]")).not.toBeNull();
  expect(section.querySelector("[data-overview-link], [data-agent-view-clip], [data-agent-view-clip-more]")).toBeNull();
});

it("draws a section per panel with something, title and count outside the card; no card scrolls inside", () => {
  state.items = [item("delegations.status", 2), item("goal.status", null), item("subagents.status", 3), item("alarms.status", null)];
  state.has = new Set(["status:delegations.status", "status:subagents.status"]);
  render();
  const sections = [...host.querySelectorAll("[data-agent-view-section]")];
  expect(sections.map((s) => s.getAttribute("data-agent-view-section"))).toEqual(["delegations.status", "subagents.status"]);
  expect(sections[0]!.querySelector("h3")!.textContent).toContain("delegations.status.title2");
  expect(sections[0]!.querySelector("[data-overview-card] [data-body]")).not.toBeNull();
  // Owner 2026-12-21 「要处理经常容易太小」: no capped card with its own scroll bar any more.
  for (const s of sections) {
    const card = s.querySelector("[data-overview-card]") as HTMLElement;
    expect(card.style.maxHeight).toBe("");
    expect(card.className).not.toContain("overflow-y-auto");
  }
  // A list cut by rows (委托) is never cut by height; another section shows its start, about three lines (方案 1).
  expect(sections[0]!.querySelector("[data-agent-view-clip]")).toBeNull();
  expect((sections[1]!.querySelector("[data-agent-view-clip] > div") as HTMLElement).style.maxHeight).toBe("112px");
  // 少边框 (owner 2026-12-22): no card around a section.
  expect(sections.every((s) => s.querySelector("[data-overview-card]")!.getAttribute("data-overview-card") === "flat")).toBe(true);
});

it("全部 › opens the section as 进展's sub-page (‹ 进展 back; 单独打开 puts its panel in the Shelf)", () => {
  state.items = [item("delegations.status", 2), item("subagents.status", 3)];
  state.has = new Set(["status:subagents.status"]);
  render();
  act(() => (host.querySelector("[data-agent-view-section='subagents.status'] [data-overview-link]") as HTMLButtonElement).click());
  expect(state.opened).toEqual([]);
  const sub = host.querySelector("[data-agent-view-sub]")!;
  expect(sub.getAttribute("data-agent-view-sub")).toBe("subagents.status");
  expect(sub.querySelector("[data-body='subagents.status']")).not.toBeNull();
  expect(host.querySelector("[data-agent-view-section]")).toBeNull();
  // Still on 进展, the tab bar unchanged.
  expect(host.querySelector("[data-agent-page-tab-button='progress']")!.getAttribute("aria-selected")).toBe("true");
  act(() => (sub.querySelector("[data-agent-view-open-alone]") as HTMLButtonElement).click());
  expect(state.opened).toEqual([["status:subagents.status", {}, { focus: true, reveal: true }]]);
  act(() => (host.querySelector("[data-agent-view-back]") as HTMLButtonElement).click());
  expect(host.querySelector("[data-agent-view-sub]")).toBeNull();
  expect(host.querySelectorAll("[data-agent-view-section]")).toHaveLength(2);
  // 委托 is a tab of its own: its 「全部 ›」 goes there (the whole list), not to a sub-page; no Shelf panel, no 单独打开.
  act(() => (host.querySelector("[data-agent-view-section='delegations.status'] [data-overview-link]") as HTMLButtonElement).click());
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe("delegations");
  expect(host.querySelector("[data-agent-view-sub]")).toBeNull();
  expect(host.querySelector("[data-agent-page-tab-body='delegations'] [data-body='delegations.status']")).not.toBeNull();
  expect(host.querySelector("[data-agent-view-open-alone]")).toBeNull();
});

it("要处理 and 委托 are tabs only where their category is offered; their counts sit on the tab; their 「全部 ›」 goes to the tab", () => {
  const Full = () => { const limit = useStatusListLimit(); return <div data-full={limit ? "limited" : "all"} />; };
  state.items = [{ item: { ...item("bookmarks.pinsStatus", { total: 4 }).item, Body: Full } }, item("delegations.status", { mine: [1], toMe: [2, 3] }), item("jobs.status", 1)];
  state.has = new Set(["status:bookmarks.pinsStatus"]);
  render();
  const tabs = () => [...host.querySelectorAll("[data-agent-page-tabs] [role=tab]")].map((b) => b.getAttribute("data-agent-page-tab-button"));
  expect(tabs()).toEqual(["progress", "pins", "delegations", "rules", "usage", "info", "manage"]);
  expect([...host.querySelectorAll("[data-agent-page-tab-count]")].map((b) => b.getAttribute("data-agent-page-tab-count"))).toEqual(["4", "3"]);
  expect(host.querySelector("[data-agent-view-section='bookmarks.pinsStatus'] [data-full]")!.getAttribute("data-full")).toBe("limited");
  act(() => (host.querySelector("[data-agent-view-section='bookmarks.pinsStatus'] [data-overview-link]") as HTMLButtonElement).click());
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe("pins");
  // The tab: the whole section, no limit; 单独打开 where it has a Shelf panel.
  expect(host.querySelector("[data-agent-page-tab-body='pins'] [data-full]")!.getAttribute("data-full")).toBe("all");
  act(() => (host.querySelector("[data-agent-page-tab-body='pins'] [data-agent-view-open-alone]") as HTMLButtonElement).click());
  expect(state.opened).toEqual([["status:bookmarks.pinsStatus", {}, { focus: true, reveal: true }]]);
  // Another section still opens as 进展's sub-page.
  act(() => (host.querySelector("[data-agent-page-tab-button='progress']") as HTMLButtonElement).click());
  act(() => (host.querySelector("[data-agent-view-section='jobs.status'] [data-overview-link]") as HTMLButtonElement).click());
  expect(host.querySelector("[data-agent-view-sub='jobs.status']")).not.toBeNull();
  // A host without 要处理: no tab, and a page left on it shows 进展.
  act(() => (host.querySelector("[data-agent-page-tab-button='pins']") as HTMLButtonElement).click());
  state.items = [item("delegations.status", { mine: [], toMe: [1] })];
  render();
  expect(tabs()).toEqual(["progress", "delegations", "rules", "usage", "info", "manage"]);
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe("progress");
});

it("an old caller's 权限 lands on 规则, which holds it now", () => {
  state.items = [];
  setAgentPageTab(agentPageKey("local", "eva"), "permissions");
  render();
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe("rules");
  expect(agentPageTabOf("permissions")).toBe("rules");
  expect(agentPageTabOf("manage")).toBe("manage");
  expect(agentPageTabOf("nonsense")).toBe("progress");
});

it("a tab's count is what its section counts: open 备忘, delegations both ways; nothing else", () => {
  expect(statusCount({ total: 5, byKind: [] })).toBe(5);
  expect(statusCount({ mine: [1, 2], toMe: [3], done: [4] })).toBe(3);
  expect(statusCount(2)).toBeNull();
  expect(statusCount(null)).toBeNull();
});

it("names the tabs while they fit; else 进展 · 要处理 · 委托 and the shown tab; else the shown tab only", () => {
  const tabs = ["progress", "pins", "delegations", "rules", "usage", "info", "manage"] as const;
  const full = [60, 70, 60, 55, 55, 55, 55];
  // 410 + 6 gaps (24) + 2 counts (48) = 482.
  expect([...namedTabs(tabs, "progress", full, 2, 482)]).toEqual([...tabs]);
  expect([...namedTabs(tabs, "manage", full, 2, 470)]).toEqual(["progress", "pins", "delegations", "manage"]);
  expect([...namedTabs(tabs, "manage", full, 2, 300)]).toEqual(["manage"]);
  expect([...namedTabs(tabs, "delegations", full, 2, 206)]).toEqual([]);
  // Not measured yet (no width): every name.
  expect([...namedTabs(tabs, "progress", [], 0, 0)]).toEqual([...tabs]);
});

it("a long list shows three one-line rows and 「还有 N 条 · 全部 ›」 on 进展; its sub-page shows them all", () => {
  const Rows = () => {
    const limit = useStatusListLimit();
    const { shown, hidden } = limitRows(Array.from({ length: 8 }, (_, i) => i), limit);
    return <div data-compact={limit?.compact ? "" : undefined}><ul>{shown.map((i) => <li key={i} data-row={i} />)}</ul><MoreRows n={hidden} /></div>;
  };
  state.items = [{ item: { ...item("alarms.status", 8).item, Body: Rows } }];
  render();
  expect(host.querySelectorAll("[data-agent-view-section] [data-row]")).toHaveLength(3);
  expect(host.querySelector("[data-agent-view-section] [data-compact]")).not.toBeNull();
  const more = host.querySelector("[data-status-more]") as HTMLButtonElement;
  expect(more.getAttribute("data-status-more")).toBe("5");
  expect(more.textContent).toBe("conversation.agentView.more");
  act(() => more.click());
  expect(host.querySelectorAll("[data-agent-view-sub='alarms.status'] [data-row]")).toHaveLength(8);
  expect(host.querySelector("[data-agent-view-sub] [data-compact]")).toBeNull();
  expect(host.querySelector("[data-status-more]")).toBeNull();
});

it("the ordinary layout's tabs 进展 · 委托 · 规则 · 用量 · 信息 · 管理 switch the body, kept per agent; each has its icon", () => {
  state.items = [item("delegations.status", 2)];
  render();
  const tabs = [...host.querySelectorAll("[data-agent-page-tabs] [role=tab]")];
  expect(tabs.map((b) => b.getAttribute("data-agent-page-tab-button"))).toEqual(["progress", "delegations", "rules", "usage", "info", "manage"]);
  expect(tabs.map((b) => b.textContent)).toEqual(["conversation.agentPage.progress", "conversation.agentPage.delegations", "conversation.agentPage.rules", "conversation.agentPage.usage", "conversation.agentPage.info", "conversation.agentPage.manage"]);
  expect(tabs.every((b) => b.querySelector("svg"))).toBe(true);
  // One glyph per tab, none shared.
  expect(new Set(Object.values(TAB_ICONS)).size).toBe(Object.keys(TAB_ICONS).length);
  for (const id of ["rules", "usage", "info", "manage"]) {
    act(() => (host.querySelector(`[data-agent-page-tab-button='${id}']`) as HTMLButtonElement).click());
    expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe(id);
    expect(host.querySelector(`[data-tab-stub='${id}']`)!.textContent).toBe("eva");
    expect(host.querySelector("[data-agent-view-section]")).toBeNull();
  }
  // Another agent starts on 进展; back to the first, its tab is still 管理.
  act(() => root.render(<AgentViewBody {...({ sessionId: "other", hostId: "local" } as unknown as Parameters<typeof AgentViewBody>[0])} />));
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe("progress");
  render();
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe("manage");
  // Arrow keys move along the bar (round from the last).
  act(() => host.querySelector("[data-agent-page-tabs]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe("progress");
  act(() => host.querySelector("[data-agent-page-tabs]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })));
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page-tab")).toBe("manage");
});

it("an unsaved edit on 信息 survives a look at another tab (kept mounted, no prompt)", () => {
  state.items = [item("delegations.status", 2)];
  render();
  const go = (id: string) => act(() => (host.querySelector(`[data-agent-page-tab-button='${id}']`) as HTMLButtonElement).click());
  go("info");
  act(() => (host.querySelector("[data-tab-stub='info']") as HTMLElement).click());
  go("progress");
  expect(host.querySelector("[data-agent-view-section]")).not.toBeNull();
  expect((host.querySelector("[data-agent-page-info-keep]") as HTMLElement).hidden).toBe(true);
  go("info");
  expect(host.querySelector("[data-tab-stub='info']")!.getAttribute("data-draft")).toBe("edited");
  expect((host.querySelector("[data-agent-page-info-keep]") as HTMLElement).hidden).toBe(false);
});

it("folds the panels with nothing into one line", () => {
  state.items = [item("jobs.status", 1), item("goal.status", null), item("alarms.status", null)];
  render();
  expect(host.querySelector("[data-agent-view-empty]")!.getAttribute("data-agent-view-empty")).toBe("goal.status alarms.status");
  expect(host.querySelector("[data-agent-view-empty]")!.textContent).toBe("conversation.agentView.nonegoal.status.title·alarms.status.title");
});

it("is one follow-the-agent Shelf card with a 工具 launcher", () => {
  expect(agentViewComponent).toMatchObject({ id: "conversation.agentView", instances: "singleton", defaultBinding: "follow", launcher: { category: "tool" } });
});

// Owner 2026-12-14: 要处理 / 待审来信 are status categories here; a category the agent's host lacks is not offered at all.
it("leaves out a category its host does not support, even from 暂无", () => {
  state.items = [{ ...item("conversation.incomingStatus", null), moduleId: "conversation" }, { ...item("bookmarks.pinsStatus", 2), moduleId: "bookmarks" }, { ...item("alarms.status", null), moduleId: "alarms" }];
  state.blocked = new Set(["conversation"]);
  render();
  expect([...host.querySelectorAll("[data-agent-view-section]")].map((s) => s.getAttribute("data-agent-view-section"))).toEqual(["bookmarks.pinsStatus"]);
  expect(host.querySelector("[data-agent-view-empty]")!.getAttribute("data-agent-view-empty")).toBe("alarms.status");
});

it("shows the tool strip's counted lists as one line 「书签 3 · 批注 2」 that opens their popover; 0 joins 暂无", () => {
  const counted = (id: string, n: number | null) => ({ item: { id, titleKey: `${id}.title`, icon: () => null, useCount: () => n } });
  state.items = [];
  state.gutter = [counted("bookmarks.gutter", 3), counted("notes.gutter", 0), counted("other.gutter", 2), { item: { id: "search.gutter", titleKey: "s", icon: () => null } }];
  render();
  const entries = [...host.querySelectorAll("[data-agent-view-count]")];
  expect(entries.map((e) => e.getAttribute("data-agent-view-count"))).toEqual(["bookmarks.gutter", "other.gutter"]);
  expect(entries[0]!.textContent).toBe("bookmarks.gutter.title3");
  expect(host.querySelector("[data-agent-view-empty]")!.getAttribute("data-agent-view-empty")).toBe("notes.gutter");
  act(() => (entries[0] as HTMLButtonElement).click());
  expect(state.popover).toEqual(["bookmarks.gutter"]);
});

// The 「{{agent}}」 page (owner 2026-12-17): two layouts told apart at a glance — a module's for the agents it owns (a
// personal assistant: its surface, 进展 given as a tab), else the ordinary header + 进展.
it("draws the ordinary layout (header, then 进展) when no module layout matches", () => {
  state.items = [item("delegations.status", 2)];
  state.layouts = [{ moduleId: "pa", item: { id: "pa.layout", titleKey: "pa.nav", useMatch: () => false, Body: () => <div data-pa-body="" /> } }];
  render();
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page")).toBe("ordinary");
  expect(host.querySelector("[data-agent-page-header]")).not.toBeNull();
  expect(host.querySelector("[data-pa-body]")).toBeNull();
  expect(host.querySelector("[data-agent-view-section='delegations.status']")).not.toBeNull();
});

it("gives the page to the first matching module layout, with 进展 as its content to place", () => {
  state.items = [item("delegations.status", 2)];
  const seen: unknown[] = [];
  const Body = ({ hostId, sessionId, progress }: { hostId: string; sessionId: string; progress: React.ReactNode }) => (seen.push([hostId, sessionId]), <div data-pa-body="">{progress}</div>);
  state.layouts = [
    { moduleId: "other", item: { id: "other.layout", titleKey: "other", useMatch: () => false, Body: () => <div data-other="" /> } },
    { moduleId: "pa", item: { id: "pa.layout", titleKey: "pa.nav", useMatch: (h: string, s: string) => h === "local" && s === "eva", Body } },
  ];
  render();
  expect(host.querySelector("[data-agent-page]")!.getAttribute("data-agent-page")).toBe("pa.layout");
  expect(host.querySelector("[data-agent-page-header]")).toBeNull();
  expect(host.querySelector("[data-other]")).toBeNull();
  // 进展 is inside the layout, not beside it.
  expect(host.querySelector("[data-pa-body] [data-agent-view-section='delegations.status']")).not.toBeNull();
  expect(seen.at(-1)).toEqual(["local", "eva"]);
});

// Astra review of 1c05ebf31 §3: only layouts whose module suits the agent's host take part, and each item's match and
// body are isolated (an error is that module's, recorded; the page stays).
const layout = (moduleId: string, id: string, match: () => boolean, body: () => React.ReactNode = () => <div data-layout-body={id} />) => ({ moduleId, item: { id, titleKey: id, useMatch: match, Body: body } });
const shown = () => host.querySelector("[data-agent-page]")?.getAttribute("data-agent-page");

it("a layout whose module the agent's host lacks is skipped; none left: the ordinary layout", () => {
  state.layouts = [layout("first", "first.layout", () => true), layout("second", "second.layout", () => true)];
  state.blocked = new Set(["first"]);
  render();
  expect(shown()).toBe("second.layout");
  state.blocked = new Set(["first", "second"]);
  render();
  expect(shown()).toBe("ordinary");
  // The host gains the capability: the first takes the page again.
  state.blocked = new Set();
  render();
  expect(shown()).toBe("first.layout");
});

it("a match that throws is no match (recorded for its module); the page still picks the next", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.layouts = [layout("bad", "bad.layout", () => { throw new Error("match boom"); }), layout("good", "good.layout", () => true)];
  render();
  expect(shown()).toBe("good.layout");
  expect(state.reported).toEqual([["bad", "match boom"]]);
  // A losing one that throws does not take the winner down either.
  state.reported = [];
  state.layouts = [layout("good", "good.layout", () => true), layout("bad", "bad.layout", () => { throw new Error("late boom"); })];
  render();
  expect(shown()).toBe("good.layout");
  expect(host.querySelector("[data-layout-body='good.layout']")).not.toBeNull();
});

it("the winning body that throws shows its module's error line in place; another agent draws again", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.layouts = [layout("pa", "pa.layout", () => true, () => { throw new Error("body boom"); })];
  render();
  expect(shown()).toBe("pa.layout");
  expect(host.querySelector("[role=alert]")).not.toBeNull();
  expect(state.reported).toEqual([["pa", "body boom"]]);
  // Another agent (not matched): the ordinary layout, nothing left of the error.
  state.layouts = [layout("pa", "pa.layout", () => false, () => { throw new Error("body boom"); })];
  act(() => root.render(<AgentViewBody {...({ sessionId: "other", hostId: "local" } as unknown as Parameters<typeof AgentViewBody>[0])} />));
  expect(shown()).toBe("ordinary");
  expect(host.querySelector("[role=alert]")).toBeNull();
});
