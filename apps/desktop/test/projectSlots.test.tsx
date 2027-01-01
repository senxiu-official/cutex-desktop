// @vitest-environment jsdom
// Contract 1.35 (docs/desktop-modules.md §32, owner 2026-12-03): `project.page` is a tab after the core pages (and the
// `project.tab` tabs) and opens its Body; `project.overviewCard` is a section of 概览 with the title over the card and
// the Body in its own error boundary; both components get only the public summary + narrow + openPage. The built-in
// example (modules/project-addon-example) uses both, through a real module host.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";

const fx = vi.hoisted(() => ({ online: [] as unknown[], offline: [] as unknown[] }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/lib/sidebarView", async (orig) => ({
  ...(await orig<typeof import("../src/renderer/src/lib/sidebarView")>()),
  useSidebarModel: () => ({ groups: [{ kind: "project", id: "desk", online: fx.online, offline: fx.offline }] }),
}));

const { startAppModules, appModules } = await import("../src/renderer/src/modules/app");
const { defineModule } = await import("../src/renderer/src/modules/slots");
const { I18nProvider, registerModuleMessages } = await import("../src/renderer/src/i18n");
const { mergeProjectTabs } = await import("../src/renderer/src/lib/projectTabs");
const { projectPageTabs, tabId } = await import("../src/renderer/src/lib/projectPages");
const { useProjectAddonPages, setOverviewCardLead } = await import("../src/renderer/src/lib/projectAddonsView");
const { useProjectSlotProps, projectSummaryView } = await import("../src/renderer/src/modules/projects/pages/addonSummary");
const { AddonOverviewCards, AddonPageBody } = await import("../src/renderer/src/modules/projects/pages/ProjectAddons");
const exampleModule = await import("../src/renderer/src/modules/project-addon-example");
const example = exampleModule.default;
// Dev-only: its strings are not in the app catalogs; main.tsx registers them when the preview loads it.
registerModuleMessages("project-addon-example", exampleModule.EXAMPLE_MESSAGES);
import type { ProjectSummary } from "@cutex-desktop/protocol";
import type { ProjectPageEntry } from "../src/renderer/src/lib/projectPages";
import type { ProjectSlotProps } from "../src/renderer/src/modules/slots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PROJECT = { project_id: "desk", director_cutex_session_id: "dir", presentation: { display_name: "Desktop", badge_label: "D", color: "#3366ff" } } as unknown as ProjectSummary;
const agent = (id: string, name: string, status: AgentRow["status"]) => ({ id, name, status }) as AgentRow;

const seen: ProjectSlotProps[] = [];
const Spy = (p: ProjectSlotProps) => (seen.push(p), h("span", { "data-spy": "" }, p.name));
const Boom = (): ReactNode => {
  throw new Error("card broke");
};
const probe = defineModule({
  id: "slot-probe",
  titleKey: "projects.nav",
  contributes: {
    "project.overviewCard": [
      { id: "slot-probe.boom", order: 50, titleKey: "projects.team", Body: Boom },
      { id: "slot-probe.spy", order: 200, titleKey: "projects.overview.stats", Body: Spy },
      // A leading card (app-internal: built-ins only, as 议程): above the app's sections, not among the others.
      { id: "slot-probe.lead", order: 900, titleKey: "projects.overview.stats", Body: Spy },
    ],
    "project.page": [
      { id: "slot-probe.page", page: "probe", order: 300, titleKey: "projects.nav", Body: Spy },
      // Clashes: a core page, an old-link name, a page taken by an earlier item.
      { id: "slot-probe.core", page: "members", order: 1, titleKey: "projects.nav", Body: Spy },
      { id: "slot-probe.old", page: "agents", order: 1, titleKey: "projects.nav", Body: Spy },
      { id: "slot-probe.dup", page: "probe", order: 900, titleKey: "projects.nav", Body: Spy },
    ],
  },
});

setOverviewCardLead("slot-probe.lead");
startAppModules([example, probe]);
await appModules().idle();

let root: Root | null = null;
let el: HTMLElement;
const draw = async (node: ReactNode) => {
  if (!root) {
    el = document.body.appendChild(document.createElement("div"));
    root = createRoot(el);
  }
  await act(async () => root!.render(h(I18nProvider, null, node)));
};
beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  fx.online = [agent("dir", "主管甲", "running"), agent("a", "乙", "idle"), agent("u", "丙", "unknown")];
  fx.offline = [agent("b", "丁", "offline")];
  seen.length = 0;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  el?.remove();
});

/** The project page's wiring in small: the tab list, the current page, the 概览 cards. */
function Harness({ page, narrow = false, open = () => {}, lead = false }: { page: string | null; narrow?: boolean; open?: (page: string) => void; lead?: boolean }) {
  const pages = useProjectAddonPages("local");
  const props = useProjectSlotProps("local", PROJECT, narrow, open);
  const tabs = projectPageTabs(mergeProjectTabs([]), pages);
  const current = tabs.find((x) => tabId(x) === page);
  return h("div", { "data-tabs": tabs.map(tabId).join(" ") },
    page === null && h(AddonOverviewCards, { props, place: lead ? "lead" : "rest" }),
    current?.kind === "addon" && h(AddonPageBody, { entry: current.entry, props }));
}

describe("project.page", () => {
  it("comes after the core pages and the module tabs, by order; clashing names are dropped", async () => {
    await draw(h(Harness, { page: null }));
    expect(el.firstElementChild!.getAttribute("data-tabs")).toBe("overview members delegations memory settings project-addon-example probe");
    // With a module tab offered (成果 here), the pages still come after it.
    const fake = (page: string, order: number) => ({ moduleId: "m", mode: "show", item: { id: `m.${page}`, page, order } }) as unknown as ProjectPageEntry;
    const withTab = projectPageTabs([...mergeProjectTabs([]), { tab: "extra", titleKey: "projects.nav", entry: { moduleId: "t", item: { id: "t.extra" } } as never }], [fake("z", 1), fake("extra", 0)]);
    expect(withTab.map(tabId).slice(-2)).toEqual(["extra", "z"]);
  });

  it("opens its Body with the summary, narrow and openPage — nothing else", async () => {
    const open = vi.fn();
    await draw(h(Harness, { page: "probe", narrow: true, open }));
    expect(el.querySelector('[data-project-addon-page="probe"] [data-spy]')?.textContent).toBe("Desktop");
    const props = seen.at(-1)!;
    expect(Object.keys(props).sort()).toEqual(["badge", "color", "directorName", "hostId", "memberCount", "name", "narrow", "online", "openPage", "projectId"]);
    expect({ ...props, openPage: null }).toEqual({ hostId: "local", projectId: "desk", name: "Desktop", badge: "D", color: "#3366ff", memberCount: 4, online: 2, directorName: "主管甲", narrow: true, openPage: null });
    expect(Object.isFrozen(props)).toBe(true);
    props.openPage("overview");
    expect(open).toHaveBeenCalledWith("overview");
  });

  it("the example page shows the summary fields", async () => {
    await draw(h(Harness, { page: "project-addon-example" }));
    const page = el.querySelector('[data-project-addon-example="page"]')!;
    expect(page.textContent).toContain("Desktop");
    expect(page.textContent).toContain("4 位成员，2 位在线");
    expect(page.textContent).toContain("主管甲");
  });
});

describe("project.overviewCard", () => {
  it("draws each card as a 概览 section: the title over the card, the Body inside; a crashing card leaves the others", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const open = vi.fn();
    await draw(h(Harness, { page: null, open }));
    const blocks = [...el.querySelectorAll<HTMLElement>("[data-overview-addon]")];
    expect(blocks.map((b) => b.dataset.overviewAddon)).toEqual(["slot-probe.boom", "project-addon-example.card", "slot-probe.spy"]);
    for (const b of blocks) {
      const title = b.querySelector("h3")!;
      const card = b.querySelector("[data-overview-card]")!;
      expect(card.contains(title)).toBe(false);
      expect(title.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // The broken one shows its error line inside its card; the title stays, and the next cards render.
    expect(blocks[0]!.querySelector("h3")!.textContent).toBe("成员");
    expect(blocks[0]!.querySelector("[data-overview-card] [role=alert]")?.textContent).toContain("card broke");
    expect(blocks[2]!.querySelector("[data-spy]")?.textContent).toBe("Desktop");
    // The example: its title, the member line, and the link (heading + button) to its page.
    const ex = blocks[1]!;
    expect(ex.querySelector("h3")!.textContent).toContain("示例扩展");
    expect(ex.querySelector('[data-project-addon-example="card"]')!.textContent).toContain("4 位成员，2 位在线");
    act(() => ex.querySelector<HTMLButtonElement>("[data-project-addon-example-open]")!.click());
    act(() => ex.querySelector<HTMLButtonElement>("[data-overview-link]")!.click());
    expect(open.mock.calls).toEqual([["project-addon-example"], ["project-addon-example"]]);
  });

  it("a leading card (setOverviewCardLead) goes only where the page puts lead cards, not after its own sections", async () => {
    await draw(h(Harness, { page: null, lead: true }));
    expect([...el.querySelectorAll<HTMLElement>("[data-overview-addon]")].map((b) => b.dataset.overviewAddon)).toEqual(["slot-probe.lead"]);
    await draw(h(Harness, { page: null }));
    expect(el.querySelector('[data-overview-addon="slot-probe.lead"]')).toBeNull();
  });

  it("nothing for a module that is off", async () => {
    await act(async () => { await appModules().setEnabled("project-addon-example", false); });
    try {
      await draw(h(Harness, { page: null }));
      expect(el.querySelector('[data-overview-addon="project-addon-example.card"]')).toBeNull();
      expect(el.firstElementChild!.getAttribute("data-tabs")).not.toContain("project-addon-example");
    } finally {
      await act(async () => { await appModules().setEnabled("project-addon-example", true); });
    }
  });
});

describe("the summary", () => {
  it("is plain frozen data: no Director → null; members = online + offline rows", () => {
    const s = projectSummaryView("h1", { ...PROJECT, director_cutex_session_id: null } as unknown as ProjectSummary, { online: [agent("a", "A", "running")], offline: [] });
    expect(s).toEqual({ hostId: "h1", projectId: "desk", name: "Desktop", badge: "D", color: "#3366ff", memberCount: 1, online: 1, directorName: null });
    expect(Object.isFrozen(s)).toBe(true);
  });
});
