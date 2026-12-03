// @vitest-environment jsdom
// 滚动时保持显示 (owner 2026-11-29 「我还希望 PA 分组有不折叠的选择（右键）也就是说滑动时也不折叠」): a switch in the
// 个人助理 group's menu (prefs `sidebarAssistantsGroup.keepShown`, kept with its name and look). On, the whole group sits
// above the scrolling list — not in it, so nothing it covers — capped at a third of the list area (scrolling inside past
// that), a stacking context of its own; its fold still works; ↑ / ↓ go on from its rows into the list (and bring the
// row into view). Not while searching.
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
import type { MenuAction, MenuEntry } from "../src/renderer/src/lib/contextMenu";
import { getUiPrefs, setAssistantsGroup, setUiPref } from "../src/renderer/src/lib/prefs";
import { readAssistantsGroupPrefs } from "../src/renderer/src/lib/sidebarAssistants";
import { assistantsGroupMenu } from "../src/renderer/src/lib/sectionMenus";
import { forgetPaAgents, setPaAgents } from "../src/renderer/src/lib/paNames";
import { useApp } from "../src/renderer/src/store";
import { I18nProvider } from "../src/renderer/src/i18n";
import { Sidebar } from "../src/renderer/src/components/Sidebar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

function session(id: string, name: string, project: string): SessionResource {
  const at = new Date(Date.now() - 5 * 60_000).toISOString();
  return { cutexSessionId: id, displayName: name, formalAgentName: name, registrationClass: null, lifecycle: "active", cwd: `/srv/${project}`, note: null, avatar: null, createdAt: null, activity: { lastConversationAt: at }, native: { threadId: `t-${id}`, schema: null }, runtime: { status: "online", activeTurnId: null } } as unknown as SessionResource;
}
const AGENTS: [string, string, string][] = [
  ["p1", "小爱", "pa-1-home"],
  ["p2", "小葵", "pa-2-home"],
  ["a1", "Abel", "work"],
  ["b1", "Bree", "work"],
];
const SIDEBAR = {
  active: AGENTS.map(([id, name, project]) => session(id, name, project)),
  retired: [],
  hostRows: Object.fromEntries(AGENTS.map(([id, name, project]) => [id, { id, name, kind: "Agent", hostId: "local", profile: null, cwd: null, state: "online", generation: 1, nativeId: null, projectId: project, projectName: null }])),
  projects: {
    projects: [
      { project_id: "pa-1-home", director_cutex_session_id: null, presentation: { display_name: "小爱", badge_label: "PA", color: "violet" } },
      { project_id: "pa-2-home", director_cutex_session_id: null, presentation: { display_name: "小葵", badge_label: "PA", color: "violet" } },
      { project_id: "work", director_cutex_session_id: null, presentation: { display_name: "Work", badge_label: "W", color: "cyan" } },
    ],
  },
} as unknown as SidebarSnapshot;

const t = ((k: string) => k) as Parameters<typeof assistantsGroupMenu>[2];
const entry = (list: MenuEntry[], label: string) => list.find((e): e is MenuAction => typeof e === "object" && !!e && (e as MenuAction).label === label);

let root: Root;
let container: HTMLElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  setUiPref("sidebarLayout", "roster");
  setUiPref("foldedProjects", []);
  setAssistantsGroup(null);
  setPaAgents("local", [
    { sessionId: "p1", assistantId: "pa-1", coordinationProjectId: "pa-1-home", name: "小爱" },
    { sessionId: "p2", assistantId: "pa-2", coordinationProjectId: "pa-2-home", name: "小葵" },
  ]);
  useApp.setState({
    hosts: { active: "local", scope: { kind: "host", id: "local" }, hosts: [{ id: "local", kind: "local", label: "This PC", conn: { epoch: 1, daemon: { kind: "connected" } } }] } as never,
    daemon: { kind: "connected" } as never,
    selectedId: null,
    sidebar: SIDEBAR,
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setAssistantsGroup(null);
  setUiPref("foldedProjects", []);
  forgetPaAgents();
  vi.restoreAllMocks();
});

async function render() {
  await act(async () => root.render(h(I18nProvider, null, h(Sidebar))));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}
const group = () => container.querySelector<HTMLElement>("section[data-sidebar-assistants]");
const kept = () => container.querySelector<HTMLElement>("[data-pa-group-kept]");
const nav = () => container.querySelector<HTMLElement>('nav[data-sidebar-roster="roster"]');
const rowNames = (el: Element | null) => [...(el?.querySelectorAll<HTMLElement>("[data-row-selectable]") ?? [])].map((r) => r.textContent ?? "");

describe("滚动时保持显示: the pref", () => {
  it("reads only a true switch, kept beside the name and look", () => {
    expect(readAssistantsGroupPrefs({ keepShown: true, name: "女仆" })).toEqual({ name: "女仆", keepShown: true });
    expect(readAssistantsGroupPrefs({ keepShown: false })).toEqual({});
    expect(readAssistantsGroupPrefs({ keepShown: "yes" })).toEqual({});
  });

  it("the group menu's switch turns it on and off (✓ when on); 恢复默认 restores the name and look but keeps it", () => {
    const off = entry(assistantsGroupMenu({}, "个人助理", t), "menu.assistantsGroupKeep")!;
    expect(off.icon).toBeUndefined();
    setAssistantsGroup({ name: "女仆", look: { color: "#112233" } });
    off.onSelect();
    expect(getUiPrefs().sidebarAssistantsGroup).toEqual({ name: "女仆", look: { color: "#112233" }, keepShown: true });
    const menu = assistantsGroupMenu(getUiPrefs().sidebarAssistantsGroup, "女仆", t);
    expect(entry(menu, "menu.assistantsGroupKeep")!.icon).toBeTruthy();
    entry(menu, "menu.assistantsGroupReset")!.onSelect();
    expect(getUiPrefs().sidebarAssistantsGroup).toEqual({ keepShown: true });
    entry(assistantsGroupMenu(getUiPrefs().sidebarAssistantsGroup, "个人助理", t), "menu.assistantsGroupKeep")!.onSelect();
    expect(getUiPrefs().sidebarAssistantsGroup).toEqual({});
  });
});

describe("滚动时保持显示: the sidebar", () => {
  it("off (the default): the group is the list's first group and scrolls with it", async () => {
    await render();
    expect(kept()).toBeNull();
    expect(group()?.parentElement).toBe(nav());
    expect(rowNames(group())).toEqual([expect.stringContaining("小爱"), expect.stringContaining("小葵")]);
  });

  it("on: the whole group above the scroller, not in it; capped at a third and scrolling inside; its own stacking context", async () => {
    setAssistantsGroup({ keepShown: true });
    await render();
    const box = kept()!;
    expect(box).not.toBeNull();
    expect(group()?.parentElement).toBe(box);
    expect(nav()!.contains(group())).toBe(false);
    expect(nav()!.querySelector("section[data-sidebar-assistants]")).toBeNull();
    // Header and rows, both assistants: not folded, not shrunk to a header.
    expect(group()!.querySelector('[data-stick="edge"] button[aria-expanded="true"]')).not.toBeNull();
    expect(rowNames(box)).toHaveLength(2);
    // Above the list, in the same keyboard list; the cap and inner scroll.
    // Between them only the decorative hairline (owner 2026-12-02: shown once the list scrolls under the group).
    const divider = box.nextElementSibling as HTMLElement;
    expect(divider.hasAttribute("data-kept-divider")).toBe(true);
    expect(divider.getAttribute("aria-hidden")).toBe("true");
    expect(divider.childElementCount).toBe(0);
    expect(divider.nextElementSibling).toBe(nav());
    expect(box.parentElement?.hasAttribute("data-roster-lists")).toBe(true);
    expect(box.className).toContain("max-h-[33%]");
    expect(box.className).toContain("overflow-y-auto");
    expect(box.className).toContain("shrink-0");
    expect(box.className).toContain("isolate");
    // The rest of the list stays in the scroller.
    expect(rowNames(nav())).toEqual(expect.arrayContaining([expect.stringContaining("Abel"), expect.stringContaining("Bree")]));
  });

  it("the toggle swaps in place: off → on → off moves the same group without remounting the list", async () => {
    await render();
    const list = nav();
    await act(async () => setAssistantsGroup({ keepShown: true }));
    expect(kept()).not.toBeNull();
    expect(nav()).toBe(list);
    await act(async () => setAssistantsGroup(null));
    expect(kept()).toBeNull();
    expect(nav()).toBe(list);
    expect(group()?.parentElement).toBe(list);
  });

  it("its header still folds it (kept above the list, folded)", async () => {
    setAssistantsGroup({ keepShown: true });
    await render();
    const toggle = group()!.querySelector<HTMLButtonElement>('[data-stick="edge"] button[aria-expanded]')!;
    await act(async () => toggle.click());
    expect(group()!.querySelector('[data-stick="edge"] button[aria-expanded]')?.getAttribute("aria-expanded")).toBe("false");
    expect(group()?.parentElement).toBe(kept());
    expect(group()!.querySelector("[data-roster-body]")).toBeNull();
  });

  it("↑ / ↓ go from its rows into the list and back, bringing the row into view (never behind the group)", async () => {
    setAssistantsGroup({ keepShown: true });
    // jsdom lays nothing out: every stop counts as shown.
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
    const into = vi.fn();
    (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = into;
    await render();
    const keptStops = [...kept()!.querySelectorAll<HTMLElement>("[data-row-selectable], button[aria-expanded]")];
    const last = keptStops[keptStops.length - 1]!;
    const first = nav()!.querySelector<HTMLElement>("[data-row-selectable], button[aria-expanded]")!;
    last.focus();
    await act(async () => last.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    expect(document.activeElement).toBe(first);
    expect(nav()!.contains(document.activeElement)).toBe(true);
    expect(into.mock.instances.at(-1)).toBe(first);
    await act(async () => first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
    expect(document.activeElement).toBe(last);
  });

  it("not while searching: the matches read as one list", async () => {
    setAssistantsGroup({ keepShown: true });
    await render();
    const input = container.querySelector<HTMLInputElement>("input")!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      set.call(input, "小");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(kept()).toBeNull();
    expect(container.querySelector("nav section[data-sidebar-assistants]")).not.toBeNull();
  });
});
