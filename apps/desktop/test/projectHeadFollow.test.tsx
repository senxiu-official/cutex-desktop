// @vitest-environment jsdom
// The project page's title bar (owner 2026-12-03): a Shelf page following the current conversation (「cutex-E（自动）」,
// the picker's first row 跟随当前对话, tabs keep following, a picked project fixes it), the TEMP head looks A / B, and a
// saved 项目视图 pane / its openers landing on the project page.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const fx = vi.hoisted(() => ({
  state: {} as Record<string, any>,
  sidebar: null as any,
  nav: { openProject: vi.fn(), openProjectFollow: vi.fn() },
  side: { open: vi.fn() },
  ui: { openPage: vi.fn(), notice: vi.fn() },
  menu: vi.fn(() => []),
}));
vi.mock("../src/renderer/src/lib/projectMenus", () => ({ projectPageMenu: fx.menu }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }), translate: (key: string) => key }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: (s: any) => unknown) => select(fx.state), { getState: () => fx.state, subscribe: () => () => {} }), sidebarOf: () => fx.sidebar, featuresOf: () => fx.state.features }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: fx.side, ui: fx.ui } }));
vi.mock("../src/renderer/src/modules/projects/projectNav", () => fx.nav);
vi.mock("../src/renderer/src/modules/projects/recentProjects", () => ({ useRecentProjects: () => [] }));
vi.mock("../src/renderer/src/modules/react", () => ({ useSlot: () => [] }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => ({ focus: "local", hostsInScope: [{ id: "local" }], multi: false, host: () => null }) }));
vi.mock("../src/renderer/src/lib/projectIconSync", () => ({ useProjectIcons: () => ({}) }));
vi.mock("../src/renderer/src/lib/projectTabsView", () => ({ useProjectTabs: () => [] }));
vi.mock("../src/renderer/src/lib/projectAddonsView", () => ({ useProjectAddonPages: () => [] }));
vi.mock("../src/renderer/src/lib/pageShelfWidth", () => ({ widenForPage: vi.fn() }));
vi.mock("../src/renderer/src/components/ProjectBadge", () => ({ ProjectBadge: () => h("i", { "data-badge": "" }) }));
// The picker's rows as buttons (the real menu is a portal with keys and focus).
vi.mock("../src/renderer/src/components/PickerMenu", () => ({
  PickerMenu: ({ face, sections, attrs }: { face: ReactNode; sections: { rows: { key: string; label: ReactNode; selected?: boolean; onPick(): void }[] }[]; attrs: Record<string, string> }) =>
    h("div", attrs, h("span", { "data-face": "" }, face), ...sections.flatMap((s) => s.rows.map((r) => h("button", { key: r.key, "data-row": r.key, "data-selected": r.selected ? "1" : "0", onClick: r.onPick }, r.label)))),
}));
import { ProjectHead } from "../src/renderer/src/modules/projects/ProjectHead";
import { PageHeadRow, headRowMode } from "../src/renderer/src/components/PageHeadRow";
import { setUiPref } from "../src/renderer/src/lib/prefs";
import { ProjectViewBody } from "../src/renderer/src/modules/project-view/ProjectView";
import { openProjectView } from "../src/renderer/src/modules/project-view/open";
import { emptyState } from "../src/renderer/src/modules/project-view/model";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const project = (id: string, name: string) => ({ project_id: id, presentation: { display_name: name, badge_label: name[0], color: "cyan" } });
beforeEach(() => {
  fx.sidebar = { hostRows: { a: { projectId: "e" }, b: { projectId: "f" } }, projects: { projects: [project("e", "cutex-E"), project("f", "cutex-F")] } };
  fx.state = { hosts: { active: "local" }, selectedHost: "local", selectedId: "a", sidebar: fx.sidebar, byHost: {}, features: new Set() };
  for (const f of [fx.nav.openProject, fx.nav.openProjectFollow, fx.side.open, fx.ui.openPage]) f.mockReset();
  fx.side.open.mockReturnValue({ status: "opened", instanceId: "i", where: "card", pageId: null, reused: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  // Room for the tab row (jsdom has no layout; PageHeadRow folds when it does not fit).
  const wide = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(2000);
  onTestFinished(() => wide.mockRestore());
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
});
const $ = (sel: string) => host.querySelector<HTMLElement>(sel);
const render = (node: ReactNode) => act(() => root.render(node));

describe("following in a Shelf", () => {
  it("shows communications in the local owner head and hides it on a restricted connection", () => {
    render(h(ProjectHead, { params: { project: "e", tab: "communications" }, where: "shelf" }));
    expect($("[data-head-tab=communications]")?.getAttribute("aria-current")).toBe("page");
    fx.state.features = new Set(["desktop:restricted"]);
    render(h(ProjectHead, { params: { project: "e", tab: "communications" }, where: "shelf" }));
    expect($("[data-head-tab=communications]")).toBeNull();
  });

  it("a narrow head marks following with the 跟随 icon, so the name keeps the room (2026-12-05)", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(240);
    render(h(ProjectHead, { params: { follow: "1" }, where: "shelf" }));
    expect($("[data-face]")?.textContent).toBe("cutex-E");
    expect($("[data-project-follow-auto]")?.getAttribute("data-project-follow-auto")).toBe("icon");
    expect($("[data-project-follow-auto]")?.getAttribute("aria-label")).toBe("projects.head.auto");
  });

  it("shows the selected conversation's project with （自动）; 跟随当前对话 is the first, chosen row", () => {
    render(h(ProjectHead, { params: { follow: "1", tab: "members" }, where: "shelf" }));
    expect($("[data-face]")?.textContent).toBe("cutex-Eprojects.head.auto");
    expect($("[data-project-follow-auto]")).not.toBeNull();
    const rows = [...host.querySelectorAll("[data-row]")];
    expect(rows[0]?.getAttribute("data-row")).toBe("follow");
    expect(rows[0]?.getAttribute("data-selected")).toBe("1");
    expect(rows.filter((r) => r.getAttribute("data-selected") === "1")).toHaveLength(1);
    expect($("[data-head-tab=members]")?.getAttribute("aria-current")).toBe("page");
    fx.state = { ...fx.state, selectedId: "b" };
    render(h(ProjectHead, { params: { follow: "1", tab: "members" }, where: "shelf" }));
    expect($("[data-face]")?.textContent).toBe("cutex-Fprojects.head.auto");
    act(() => $("[data-project-title-menu=f]")!.click());
    expect(fx.menu).toHaveBeenCalledWith("local", "f", expect.any(Function));
  });
  it("a tab keeps following; picking a project fixes the page", () => {
    render(h(ProjectHead, { params: { follow: "1", tab: "members" }, where: "shelf" }));
    act(() => $("[data-head-tab=delegations]")!.click());
    expect(fx.nav.openProjectFollow).toHaveBeenCalledWith("delegations");
    expect(fx.nav.openProject).not.toHaveBeenCalled();
    act(() => [...host.querySelectorAll<HTMLElement>("[data-row^='host:']")].find((b) => b.textContent === "cutex-F")!.click());
    expect(fx.nav.openProject).toHaveBeenCalledWith("f", undefined, "local");
  });
  it("a fixed Shelf page offers 跟随当前对话 (unchecked), which follows again on the same tab", () => {
    render(h(ProjectHead, { params: { project: "f", tab: "memory" }, where: "shelf" }));
    expect($("[data-face]")?.textContent).toBe("cutex-F");
    expect($("[data-row=follow]")?.getAttribute("data-selected")).toBe("0");
    act(() => $("[data-head-tab=members]")!.click());
    expect(fx.nav.openProject).toHaveBeenCalledWith("f", "members", "local");
    act(() => $("[data-row=follow]")!.click());
    expect(fx.nav.openProjectFollow).toHaveBeenCalledWith("memory");
  });
  it("the main window and a column never offer following", () => {
    for (const where of ["window", "column"] as const) {
      render(h(ProjectHead, { params: { project: "f" }, where }));
      expect($("[data-row=follow]")).toBeNull();
      expect($("[data-project-follow-auto]")).toBeNull();
    }
  });
});

describe("the head's look (look C, owner 2026-12-09)", () => {
  const tabs = [{ id: "overview", label: "概览" }, { id: "members", label: "成员" }];
  it("the tabs sit in a segmented track; the current page is the raised segment, the others muted", () => {
    render(h(PageHeadRow, { crumbs: null, tabs, current: "members", onOpen: () => {}, navLabel: "pages" }));
    expect($("[data-head-tabs]")?.className).toContain("bg-surface-2");
    expect($("[data-head-tab=members]")?.className).toContain("bg-surface ");
    expect($("[data-head-tab=members]")?.className).toContain("shadow-sm");
    expect($("[data-head-tab=overview]")?.className).toContain("text-muted");
  });
  it("only a head registered with the band gets it", async () => {
    const { registerPageHead, pageHeadBand } = await import("../src/renderer/src/lib/pageHeads");
    const Head = () => null;
    const off = [registerPageHead("test.banded", Head, { band: true }), registerPageHead("test.plain", Head)];
    expect(pageHeadBand("test.banded")).toBe(true);
    expect(pageHeadBand("test.plain")).toBe(false);
    expect(pageHeadBand("test.none")).toBe(false);
    off.forEach((f) => f());
    expect(pageHeadBand("test.banded")).toBe(false);
  });
});

describe("short of room: icon tabs before folding (owner 2026-12-09)", () => {
  const Ico = (() => h("svg")) as never;
  const tabs = [
    { id: "overview", label: "概览", icon: Ico },
    { id: "members", label: "成员", icon: Ico },
    { id: "settings", label: "设置", icon: Ico, attention: "no folder" },
  ];
  /** jsdom has no layout: the head's room and the two hidden rows' natural widths. */
  const widths = (room: number, named: number, icons: number) => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(room);
    const sw = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      const m = this.getAttribute("data-head-measure");
      return m === "named" ? named : m === "icons" ? icons : 0;
    });
    onTestFinished(() => sw.mockRestore());
  };
  it("headRowMode: named tabs (the crumbs keep up to 240 px), then icons (up to 112 px), then folded", () => {
    expect(headRowMode(500, 120, 300, 200)).toBe("tabs");
    expect(headRowMode(500, 400, 300, 200)).toBe("icons"); // a long name: named tabs would leave it under 240
    expect(headRowMode(600, 400, 300, 200)).toBe("tabs");
    expect(headRowMode(330, 120, 300, 200)).toBe("icons");
    expect(headRowMode(330, 400, 300, 200)).toBe("icons"); // the name gives up room down to 120
    expect(headRowMode(320, 400, 300, 200)).toBe("folded");
  });
  it("headRowMode with a fixed look (Settings › 外观 › 页面标签): its row while it fits, then folded", () => {
    expect(headRowMode(800, 120, 300, 200, "icons")).toBe("icons");
    expect(headRowMode(320, 400, 300, 200, "icons")).toBe("folded");
    for (const look of ["text", "both"] as const) {
      expect(headRowMode(800, 120, 300, 200, look)).toBe("tabs");
      expect(headRowMode(330, 120, 300, 200, look)).toBe("folded"); // no icon row in between
    }
  });
  it("文字: the tabs are names without icons; folded, the crumb too", () => {
    setUiPref("pageHeadTabs", "text");
    onTestFinished(() => setUiPref("pageHeadTabs", "auto"));
    widths(800, 300, 120);
    render(h(PageHeadRow, { crumbs: null, tabs, current: "overview", onOpen: () => {}, navLabel: "pages" }));
    expect($("[data-head-row]")?.getAttribute("data-head-look")).toBe("text");
    expect($("[data-head-tab=members]")?.textContent).toBe("成员");
    expect($("[data-head-tabs] svg")).toBeNull();
  });
  it("named row fits: names, 设置 with a dot and its reason in the tooltip", () => {
    widths(800, 300, 120);
    render(h(PageHeadRow, { crumbs: null, tabs, current: "overview", onOpen: () => {}, navLabel: "pages" }));
    expect($("[data-head-row]")?.getAttribute("data-head-row")).toBe("tabs");
    expect($("[data-head-tab=members]")?.textContent).toBe("成员");
    expect($("[data-head-tab=settings]")?.hasAttribute("data-head-tab-attention")).toBe(true);
    expect($("[data-head-tab=settings]")?.getAttribute("data-tip")).toBe("设置 · no folder");
  });
  it("only icons fit: every tab an icon with a tooltip and an accessible name, the current one keeps its name", () => {
    widths(200, 300, 120);
    const onOpen = vi.fn();
    render(h(PageHeadRow, { crumbs: null, tabs, current: "members", onOpen, navLabel: "pages" }));
    expect($("[data-head-row]")?.getAttribute("data-head-row")).toBe("icons");
    expect($("[data-head-tab=members]")?.textContent).toBe("成员");
    expect($("[data-head-tab=members]")?.hasAttribute("data-head-tab-icon")).toBe(false);
    const overview = $("[data-head-tab=overview]")!;
    expect(overview.hasAttribute("data-head-tab-icon")).toBe(true);
    expect(overview.textContent).toBe("");
    expect(overview.getAttribute("aria-label")).toBe("概览");
    expect(overview.getAttribute("data-tip")).toBe("概览");
    expect($("[data-head-tab=settings]")?.getAttribute("aria-label")).toBe("设置 · no folder");
    act(() => $("[data-head-tab=settings]")!.click());
    expect(onOpen).toHaveBeenCalledWith("settings");
    expect($("[data-head-page-menu]")).toBeNull();
  });
  it("not even icons fit: one folded crumb with the page's icon, name and ⌄; a dot while another page waits", () => {
    widths(100, 300, 120);
    render(h(PageHeadRow, { crumbs: null, tabs, current: "overview", onOpen: () => {}, navLabel: "pages" }));
    expect($("[data-head-row]")?.getAttribute("data-head-row")).toBe("folded");
    expect($("[data-head-tabs]")).toBeNull();
    const menu = $("[data-head-page-menu]")!;
    expect(menu.getAttribute("aria-label")).toBe("pages: 概览");
    expect(menu.getAttribute("data-tip")).toBe("概览 · 成员 · 设置");
    expect(menu.querySelector("[data-head-page-menu-attention]")).not.toBeNull();
  });
  it("the project head: 设置 carries the dot only while the host reports no folder", () => {
    const withRoot = (root: string | null | undefined) => {
      fx.sidebar.projects.projects[0] = { ...project("e", "cutex-E"), ...(root === undefined ? {} : { workspace_root: root }) };
      render(h(ProjectHead, { params: { project: "e" }, where: "window" }));
      return $("[data-head-tab=settings]")?.hasAttribute("data-head-tab-attention");
    };
    expect(withRoot(null)).toBe(true);
    expect($("[data-head-tab=settings]")?.getAttribute("data-tip")).toBe("projects.page.settings · projects.head.noFolder");
    expect(withRoot("D:\\work\\e")).toBe(false);
    expect(withRoot(undefined)).toBe(false);
  });
});

describe("项目视图 opens the project page", () => {
  it("openProjectView: the page kind in the Shelf, following without a project", () => {
    openProjectView();
    expect(fx.side.open).toHaveBeenLastCalledWith("page:projects.page", { follow: "1" }, { focus: true, reveal: true });
    openProjectView({ hostId: "h", projectId: "p" });
    expect(fx.side.open).toHaveBeenLastCalledWith("page:projects.page", { project: "p", host: "h" }, { focus: true, reveal: true });
  });
  it("a saved pane opens the project page in its place (its page), then closes", () => {
    const run = (state: ReturnType<typeof emptyState>) => {
      const open = vi.fn().mockReturnValue({ status: "opened", instanceId: "n", where: "card", pageId: "pg", reused: false });
      const close = vi.fn();
      render(h(ProjectViewBody, { instance: { id: "old", state }, open, close } as never));
      render(null);
      return { open, close };
    };
    const follow = run(emptyState());
    expect(follow.open).toHaveBeenCalledWith("page:projects.page", { follow: "1" }, { focus: true, reveal: true });
    expect(follow.close).toHaveBeenCalledTimes(1);
    const fixed = run({ ...emptyState(), hostId: "h", projectId: "p" });
    expect(fixed.open).toHaveBeenCalledWith("page:projects.page", { project: "p", host: "h" }, { focus: true, reveal: true });
    expect(fixed.close).toHaveBeenCalledTimes(1);
    expect(fx.side.open).not.toHaveBeenCalled();
  });
});
