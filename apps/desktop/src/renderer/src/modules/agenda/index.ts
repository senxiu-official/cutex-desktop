// 项目议程 (owner-approved 2026-12-11; design docs/design/agenda-module.md; host capability `project-agendas-v1`). A
// project's directions — goal, a dated one-line status, Markdown notes, references, and the delegations filed under
// each — kept on the project's host. Turned on per project on that host (shared/moduleMetadata hostSwitch, contract
// §34): no device switch; every surface asks the host whether this project has it on.
// - 概览's 议程 card (`project.overviewCard`, hidden while the project has it off: useShown);
// - 项目 › 议程 (`project.tab`, only while the project has it on): the list and one agenda (status, notes, references,
//   delegation timeline);
// - 项目 › 设置 › 项目议程 (`project.tab` agenda-settings, a part of 设置) and Settings › 项目议程 (`settings.page`,
//   under 模块): the switches, only for hosts with the capability;
// Off (the trial default) or a host without the capability: none of it shows, except the switch where it can be turned on.
// - a delegation's 「所属议程 · 现状 · 截至」 (`delegation.context`) and a routing approval's 归入议程
//   (`approval.routingField`), contract 1.37.
import { ICONS } from "@cutex-desktop/ui-icons";
import { isAgendaTool } from "../../lib/agendaToolHistory";
import { lazyPage } from "../../lib/lazyPage";
import { setProjectTabVisibility } from "../../lib/projectTabsView";
import { setOverviewCardLead } from "../../lib/projectAddonsView";
import { setProjectTabBefore } from "../../lib/projectPages";
import { defineModule } from "../slots";
import { PROJECT_AGENDAS_FEATURE } from "../../../../shared/agendas";
import { AGENDA_MODULE, AGENDA_SETTINGS_PAGE, AGENDA_SETTINGS_TAB, AGENDA_TAB } from "./ids";
import { AgendaCard, useAgendaCardShown } from "./Card";
import { AgendaLine } from "./Line";
import { AgendaRouteField } from "./RouteField";
import { agendaOnNow, useAgendaStore } from "./store";
import { AgendaToolRow } from "./ToolRow";

const AgendaPage = lazyPage(() => import("./Page").then((m) => m.AgendaPage));
const AgendaSwitch = lazyPage(() => import("./Switch").then((m) => m.AgendaSwitch));
const AgendaSwitchesPage = lazyPage(() => import("./Switch").then((m) => m.AgendaSwitchesPage));
const AgendaProjectsSubPage = lazyPage(() => import("./Switch").then((m) => m.AgendaProjectsSubPage));

const needs = { capabilities: [PROJECT_AGENDAS_FEATURE] } as const;

// 项目 › 议程 exists only while the project has it on (off, unknown or a host without the capability: no tab at all).
setProjectTabVisibility(AGENDA_TAB, { shown: agendaOnNow, subscribe: (l) => useAgendaStore.subscribe((s, prev) => { if (s.settings !== prev.settings) l(); }) });

// 概览's 议程 card leads the page (above 进行中) while the project has agendas on (owner 2026-12-11).
setOverviewCardLead("agenda.card");
// 项目 › 议程 sits before 委托 (owner 2026-12-12: 概览 · 成员 · 议程 · 委托 · 成果 · 服务 · 记忆 · 设置).
setProjectTabBefore(AGENDA_TAB, "delegations");

export default defineModule({
  id: AGENDA_MODULE,
  titleKey: "agenda.title",
  descriptionKey: "agenda.description",
  // Loaded wherever it may be used; whether a project has it is the host's switch (off by default in the trial).
  defaultEnabled: true,
  contributes: {
    "project.overviewCard": [{ id: "agenda.card", order: 10, titleKey: "agenda.card", link: { page: AGENDA_TAB, titleKey: "agenda.all" }, requires: needs, useShown: useAgendaCardShown, Body: AgendaCard }],
    "project.tab": [
      { id: "agenda.tab", tab: AGENDA_TAB, order: 15, titleKey: "agenda.tab", icon: ICONS.agenda, requires: needs, Body: AgendaPage },
      // The switch (设置 › 项目议程): only on a host that has the capability; off is the trial default.
      { id: "agenda.settings", tab: AGENDA_SETTINGS_TAB, order: 90, titleKey: "agenda.switch.title", requires: needs, Body: AgendaSwitch },
    ],
    "settings.page": [{ id: "agenda.switches", page: AGENDA_SETTINGS_PAGE as never, group: "app", order: 905, navParent: "modules", icon: ICONS.agenda, titleKey: "agenda.title", source: null, hintKey: "agenda.page.hint", Page: AgendaSwitchesPage,
      subPages: { projects: { titleKey: "agenda.page.allTitle", hintKey: "agenda.page.allHint", Page: AgendaProjectsSubPage, anchors: ["agenda-projects-all"] } },
      // The full list is found by its own name (review e86a1cf04 P2-5).
      sections: [{ anchor: "agenda-projects-all", titleKey: "agenda.page.allTitle", keywords: ["agenda.page.allHint"] }] }],
    "delegation.context": [{ id: "agenda.line", order: 10, requires: needs, Body: AgendaLine }],
    "timeline.tool": [{ id: "agenda.tool", order: 410, match: isAgendaTool, Row: AgendaToolRow }],
    // Only where the decision can carry an agenda (project-agendas-v1) and the project has it on (the field checks).
    "approval.routingField": [{ id: "agenda.route", order: 10, requires: needs, Body: AgendaRouteField }],
  },
});
