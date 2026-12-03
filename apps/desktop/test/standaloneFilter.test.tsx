// @vitest-environment jsdom
// The 独立智能体 filter (owner 2026-11-30; lib/standaloneFilter): 全部 · 我创建的 · each 个人助理 that created agents there,
// from cutex `createdBy` and the hosts' PA lists; only while a PA created one; the choice kept per group; the 离线 +N fold
// counts what the filter keeps; a row a PA made carries its face (「由小爱创建」). And the Shelf's 它创建的独立智能体.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/modules/react", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useOpenPage: () => null,
  usePageOf: () => null,
  useSlot: () => [],
}));

import type { SessionResource } from "@cutex-desktop/protocol";
import type { SidebarSnapshot } from "../src/shared/ipc";
import type { PaAssistant } from "../src/shared/personalAssistants";
import { getUiPrefs, setUiPref } from "../src/renderer/src/lib/prefs";
import { forgetPaAgents, setPaAgents } from "../src/renderer/src/lib/paNames";
import { buildSidebar } from "../src/renderer/src/lib/sidebar";
import { effectiveStandaloneFilter, matchesStandaloneFilter, migrateStandaloneFilters, readStandaloneFilter, standaloneFilterOptions } from "../src/renderer/src/lib/standaloneFilter";
import { createdStandalone, searchCreated } from "../src/renderer/src/modules/personal-assistants/createdAgents";
import { ShelfCreatedAgents } from "../src/renderer/src/modules/personal-assistants/ShelfCreatedAgents";
import { useApp } from "../src/renderer/src/store";
import { I18nProvider, loadLocale, requestLocale } from "../src/renderer/src/i18n";
import { Sidebar } from "../src/renderer/src/components/Sidebar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const MIN = 60_000;
function session(id: string, name: string, opts: { createdBy?: SessionResource["createdBy"]; offline?: boolean; ago?: number } = {}): SessionResource {
  const at = new Date(Date.now() - (opts.ago ?? 5) * MIN).toISOString();
  return { cutexSessionId: id, displayName: name, formalAgentName: name, registrationClass: null, lifecycle: "active", cwd: "/srv", note: null, avatar: null, createdAt: null,
    activity: { lastConversationAt: at }, native: { threadId: `t-${id}`, schema: null }, runtime: { status: opts.offline ? "offline" : "online", activeTurnId: null },
    ...(opts.createdBy !== undefined ? { createdBy: opts.createdBy } : {}) } as unknown as SessionResource;
}
const XIAOAI = { kind: "agent" as const, cutexSessionId: "p1" };
const DAY = 24 * 60;
// [id, name, project, options]
const AGENTS: [string, string, string | null, Parameters<typeof session>[2]][] = [
  ["p1", "小爱", "pa-1-home", {}],
  ["s1", "Scout", null, { createdBy: XIAOAI }],
  ["s2", "Mine", null, { createdBy: { kind: "owner" } }],
  ["s3", "Sleeper", null, { createdBy: XIAOAI, offline: true, ago: 9 * DAY }],
  ["s4", "Directed", null, { createdBy: { kind: "agent", cutexSessionId: "lead", role: "director" }, offline: true, ago: 9 * DAY }],
  ["s5", "Unknown", null, { offline: true, ago: 9 * DAY }],
];
function snapshot(agents = AGENTS): SidebarSnapshot {
  return {
    active: agents.map(([id, name, , o]) => session(id, name, o)),
    retired: [],
    hostRows: Object.fromEntries(agents.map(([id, name, project]) => [id, { id, name, kind: "Agent", hostId: "local", profile: null, cwd: null, state: "online", generation: 1, nativeId: null, projectId: project, projectName: null }])),
    projects: { projects: [{ project_id: "pa-1-home", director_cutex_session_id: null, presentation: { display_name: "小爱", badge_label: "PA", color: "violet" } }] },
  } as unknown as SidebarSnapshot;
}

let root: Root;
let container: HTMLElement;
beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  setUiPref("sidebarLayout", "roster");
  setUiPref("foldedProjects", []);
  setUiPref("offlineFoldOpen", []);
  setUiPref("standaloneFilters", {});
  setPaAgents("local", [{ sessionId: "p1", assistantId: "pa-1", coordinationProjectId: "pa-1-home", name: "小爱" }]);
  useApp.setState({
    hosts: { active: "local", scope: { kind: "host", id: "local" }, hosts: [{ id: "local", kind: "local", label: "This PC", conn: { epoch: 1, daemon: { kind: "connected" } } }] } as never,
    daemon: { kind: "connected" } as never,
    selectedId: null,
    sidebar: snapshot(),
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setUiPref("standaloneFilters", {});
  forgetPaAgents();
  vi.restoreAllMocks();
});

async function render(node: React.ReactNode = h(Sidebar)) {
  await act(async () => root.render(h(I18nProvider, null, node)));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}
const standalone = () => container.querySelector<HTMLElement>('section[data-group-key*="__independent__"]');
const names = () => [...(standalone()?.querySelectorAll<HTMLElement>("[data-row-selectable]") ?? [])].map((r) => r.textContent ?? "");
const chips = () => [...(standalone()?.querySelectorAll<HTMLElement>("[data-standalone-filter]") ?? [])];
const offlineFold = () => standalone()?.querySelector('[data-agent-fold="offline"] button')?.textContent ?? null;
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());

describe("the filter's choices (pure)", () => {
  it("come from createdBy and the PA list, only while a PA created one", () => {
    const group = buildSidebar(snapshot(), { hostId: "local" }).groups.find((g) => g.kind === "independent")!;
    const rows = [...group.online, ...group.offline];
    const options = standaloneFilterOptions(rows, "local")!;
    expect(options.all).toBe(5);
    expect(options.owner).toBe(1);
    expect(options.assistants.map((a) => [a.entry.name, a.count])).toEqual([["小爱", 2]]);
    expect(rows.filter((r) => matchesStandaloneFilter(r, "local", "pa:pa-1")).map((r) => r.id).sort()).toEqual(["s1", "s3"]);
    expect(rows.filter((r) => matchesStandaloneFilter(r, "local", "owner")).map((r) => r.id)).toEqual(["s2"]);
    // A PA unknown to the host's list (another host's, not read yet): nothing to offer.
    forgetPaAgents();
    expect(standaloneFilterOptions(rows, "local")).toBeNull();
    expect(effectiveStandaloneFilter("pa:pa-1", null)).toBe("all");
    expect(effectiveStandaloneFilter("pa:gone", options)).toBe("all");
    expect(effectiveStandaloneFilter("owner", options)).toBe("owner");
  });
  it("store only valid, non-default choices", () => {
    expect(readStandaloneFilter("pa:pa-1")).toBe("pa:pa-1");
    expect(readStandaloneFilter("pa:")).toBe("all");
    expect(readStandaloneFilter(3)).toBe("all");
    expect(migrateStandaloneFilters({ a: "owner", b: "all", c: "bogus", d: "pa:x" })).toEqual({ a: "owner", d: "pa:x" });
    expect(migrateStandaloneFilters([])).toEqual({});
  });
});

describe("the sidebar's 独立智能体 group", () => {
  it("shows 全部 · 我创建的 · 小爱; a choice filters the rows and the 离线 fold, kept per group", async () => {
    await render();
    expect(chips().map((c) => c.lastElementChild?.textContent)).toEqual(["全部", "我创建的", "小爱"]);
    expect(chips()[0]!.getAttribute("aria-checked")).toBe("true");
    expect(offlineFold()).toContain("离线 +3");
    await click(chips()[2]);
    expect(names().join("|")).toContain("Scout");
    expect(names().join("|")).not.toContain("Mine");
    expect(offlineFold()).toContain("离线 +1");
    expect(Object.values(getUiPrefs().standaloneFilters)).toEqual(["pa:pa-1"]);
    await click(chips()[1]);
    expect(names()).toEqual([expect.stringContaining("Mine")]);
    expect(offlineFold()).toBeNull();
    await click(chips()[0]);
    expect(getUiPrefs().standaloneFilters).toEqual({});
    expect(offlineFold()).toContain("离线 +3");
  });

  it("marks a row a PA created with its face and 「由小爱创建」", async () => {
    await render();
    const marks = [...container.querySelectorAll<HTMLElement>("[data-created-by-assistant]")];
    expect(marks.length).toBe(1);
    expect(marks[0]!.closest("[data-row-selectable]")?.textContent).toContain("Scout");
    expect(marks[0]!.getAttribute("data-tip")).toBe("由小爱创建");
  });

  it("has no row while no agent of the group was made by a PA", async () => {
    useApp.setState({ sidebar: snapshot(AGENTS.filter(([id]) => id !== "s1" && id !== "s3")) });
    await render();
    expect(standalone()).not.toBeNull();
    expect(container.querySelector("[data-standalone-filters]")).toBeNull();
  });

  it("keeps the open agent when the filter would hide it", async () => {
    await render();
    await click(chips()[2]);
    expect(names().join("|")).not.toContain("Mine");
    await act(async () => useApp.setState({ selectedId: "s2", selectedHost: "local", view: { kind: "conversation" } } as never));
    expect(names().join("|")).toContain("Mine");
    expect(names().join("|")).toContain("Scout");
  });
});

describe("the Shelf's 它创建的独立智能体", () => {
  const assistant = { id: "pa-1", sessionId: "p1", config: { name: "小爱" } } as unknown as PaAssistant;
  const many: typeof AGENTS = [["p1", "小爱", "pa-1-home", {}], ...Array.from({ length: 25 }, (_, i): (typeof AGENTS)[number] => [`c${i}`, `Crawler-${String(i).padStart(2, "0")}`, null, { createdBy: XIAOAI, ago: 10 + i }]), ["x", "Other", null, { createdBy: { kind: "owner" } }]];

  it("lists its standalone agents, newest first, and searches names", () => {
    const rows = createdStandalone(snapshot(many), "local", "p1");
    expect(rows.length).toBe(25);
    expect(rows[0]!.name).toBe("Crawler-00");
    expect(searchCreated(rows, "crawler-2").map((r) => r.name)).toEqual(["Crawler-20", "Crawler-21", "Crawler-22", "Crawler-23", "Crawler-24"]);
    expect(createdStandalone(snapshot(many), "local", null)).toEqual([]);
  });

  it("pages by 20 with 再显示, a search once past a page; a row opens its conversation", async () => {
    useApp.setState({ sidebar: snapshot(many) });
    await render(h(ShelfCreatedAgents, { hostId: "local", assistant }));
    expect(container.querySelector("[data-pa-created]")?.textContent).toContain("它创建的独立智能体 · 25");
    expect(container.querySelectorAll("[data-pa-created-row]").length).toBe(20);
    const more = container.querySelector<HTMLButtonElement>("[data-pa-created-more]")!;
    expect(more.textContent).toBe("再显示 5 个（还有 5 个）");
    await click(more);
    expect(container.querySelectorAll("[data-pa-created-row]").length).toBe(25);
    expect(container.querySelector("[data-pa-created-search]")).not.toBeNull();
  });

  it("says when it created none", async () => {
    await render(h(ShelfCreatedAgents, { hostId: "local", assistant: { ...assistant, sessionId: "nobody" } as PaAssistant }));
    expect(container.querySelector("[data-pa-created-none]")?.textContent).toContain("它还没有创建独立智能体");
  });

  it("English", async () => {
    await render(null);
    await act(async () => { requestLocale("en"); await loadLocale("en"); });
    try {
      await render();
      expect(chips().map((c) => c.lastElementChild?.textContent)).toEqual(["All", "Mine", "小爱"]);
      expect(container.querySelector("[data-created-by-assistant]")?.getAttribute("data-tip")).toBe("Created by 小爱");
      useApp.setState({ sidebar: snapshot(many) });
      await render(h(ShelfCreatedAgents, { hostId: "local", assistant }));
      expect(container.querySelector("[data-pa-created]")?.textContent).toContain("Standalone agents it created · 25");
    } finally {
      await act(async () => requestLocale("zh-CN"));
    }
  });
});
