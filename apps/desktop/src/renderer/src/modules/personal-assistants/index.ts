// 个人助理 (Personal Assistants; cutex r295 `personal-assistants-local-v1`, plan .claude/reports/cute-agent-plan-20261125.md):
// owner-configured assistants that arrange work in chosen projects and hand requests to each project's Director only
// after the owner confirms. The nav entry is the front desk (high in the list, a badge for what waits for the owner);
// the page creates and configures assistants (name, Profile, project set, authority), shows today's agenda, the
// requests with their confirmation card and the history; a project's 助理请求 tab lists the requests for it.
// Everything is gated on the capability; the entry is hidden on hosts without it.
// 「今日」 (owner 2026-11-27): the assistant-only right view of an assistant's conversation (pane kind below; a
// context-following project view shows it for an assistant), a band over the conversation in portrait / narrow windows,
// and the title-bar button: click = the default assistant's conversation, right-click = a popover of what waits.
import { requestToolMatches, requestToolStandalone } from "./requestTool";
import { ICONS } from "@cutex-desktop/ui-icons";
import { projectActionOfTool, projectActionStandalone } from "./projectActionTool";
import { directorRespondMatches } from "./directorRequestTool";
import { DirectorRespondRow } from "./DirectorRespondRow";
import { PERSONAL_ASSISTANTS_FEATURE } from "../../../../shared/personalAssistants";
import { pageTitle } from "../react";
import { defineModule } from "../slots";
import { lazyPage } from "../../lib/lazyPage";
import { registerPageHead } from "../../lib/pageHeads";

// The page's title-bar head: 「个人助理 › 岸宝 ⌄」 and the tabs (project page v2 stage 4, owner 2026-12-03).
registerPageHead("personal-assistants.page", lazyPage(() => import("./PaHead").then((m) => m.PaHead)));
import { useAssistantsBadge } from "./useAssistantsBadge";
import { TodayBand } from "./TodayBand";
import { allAssistants, parseTodayParams, TODAY_KIND, todayState, useIsAssistantAgent, useTodayTitle } from "./todayModel";
import { setPaDefaultAccess } from "../../lib/paDefaultAccess";
import { usePa } from "../../lib/personalAssistantStore";
import { defaultRow, getDefaultAssistant, setDefaultAssistant } from "./defaultAssistant";
import { setPaOpeners } from "../../lib/paOpen";
import { PA_REQUEST_UPDATE_VIEW, PA_REQUEST_VIEW } from "../../lib/paRequestNotice";

// The shell's opens of the 个人助理 surface (lib/paOpen): on the right or in the main area, on what a link asks for.
setPaOpeners({
  shelf: (params) => void import("./alauneScope").then((m) => m.openAlaUneShelf(params)),
  main: (params) => void import("./alauneScope").then((m) => m.openAlaUneMain(params)),
});

// A 个人助理 row's 设为默认助理 (lib/menus): the same default as the title-bar button.
setPaDefaultAccess({
  isDefault: (hostId, assistantId) => {
    const d = defaultRow(allAssistants(usePa.getState().byHost), getDefaultAssistant());
    return !!d && d.hostId === hostId && d.assistant.id === assistantId;
  },
  setDefault: (hostId, assistantId) => setDefaultAssistant({ hostId, assistantId }),
});
import { AssistantNavIcon } from "./AssistantNavIcon";

// The title-bar button's click and right-click load what they open on first use.
const openDefaultAssistant = () => import("./todayOpen").then((m) => m.openDefaultAssistant());
const openTodayMenu = (anchor: HTMLElement) => void import("./todayMenu").then((m) => m.openTodayMenu(anchor));

// Loaded on first open (lib/lazyPage).
const AssistantsPage = lazyPage(() => import("./AssistantsPage").then((m) => m.AssistantsPage));
const ProjectRequestsTab = lazyPage(() => import("./ProjectRequestsTab").then((m) => m.ProjectRequestsTab));
const TodayPaneBody = lazyPage(() => import("./TodayPane").then((m) => m.TodayPaneBody));
const PaAgentLayout = lazyPage(() => import("./TodayPane").then((m) => m.PaAgentLayout));
const RequestToolRow = lazyPage(() => import("./RequestToolRow").then((m) => m.RequestToolRow));
const ProjectActionRow = lazyPage(() => import("./ProjectActionRow").then((m) => m.ProjectActionRow));
const RequestNoticeRow = lazyPage(() => import("./RequestNoticeRow").then((m) => m.RequestNoticeRow));
const RequestUpdateRow = lazyPage(() => import("./RequestUpdateRow").then((m) => m.RequestUpdateRow));

export default defineModule({
  id: "personal-assistants",
  titleKey: "personal-assistants.title",
  descriptionKey: "personal-assistants.description",
  requires: { capabilities: [PERSONAL_ASSISTANTS_FEATURE] },
  contributes: {
    "nav.primary": [{ id: "personal-assistants.nav", order: 20, icon: AssistantNavIcon, titleKey: "personal-assistants.nav", unavailable: "hide", target: { run: openDefaultAssistant }, activePages: ["personal-assistants.page"], menu: { open: openTodayMenu, hintKey: "personal-assistants.menu.hint" }, useBadge: useAssistantsBadge }],
    "main.page": [{ id: "personal-assistants.page", Page: AssistantsPage, shelf: { titleKey: "personal-assistants.managePage", icon: AssistantNavIcon, order: 20 }, useTitle: pageTitle("personal-assistants.nav") }],
    // A request the assistant drafted is its card in the assistant's conversation (./RequestToolRow, owner 2026-11-29):
    // confirmed there; it stands outside folded tool groups. A running or refused call keeps the ordinary tool row.
    "timeline.tool": [
      { id: "personal-assistants.requestTool", order: 90, match: requestToolMatches, Row: RequestToolRow, standalone: requestToolStandalone },
      // r307: the assistant's project creation, one status line (other pa_project_manage results keep the ordinary row).
      // A createProject call is the request the assistant sent (owner 2026-12-05): it stands outside folded tool groups.
      { id: "personal-assistants.projectAction", order: 91, match: (item) => projectActionOfTool(item) !== null, Row: ProjectActionRow, standalone: projectActionStandalone },
      // The Director's answer to a request, in its own conversation: the same status line the assistant receives.
      { id: "personal-assistants.directorRespond", order: 92, match: directorRespondMatches, Row: DirectorRespondRow, standalone: directorRespondMatches },
    ],
    // A request as its Director receives it (cutex r303+ request view; owner 2026-11-30): the assistant's bubble.
    "timeline.received": [
      { id: "personal-assistants.requestNotice", order: 150, schemas: [PA_REQUEST_VIEW], Row: RequestNoticeRow },
      { id: "personal-assistants.requestUpdate", order: 150, schemas: [PA_REQUEST_UPDATE_VIEW], Row: RequestUpdateRow },
    ],
    "pane.kind": [
      {
        id: TODAY_KIND,
        titleKey: "personal-assistants.nav",
        icon: ICONS.today,
        instances: "single",
        binding: "follow",
        parseParams: parseTodayParams,
        init: todayState,
        restore: () => todayState(),
        useTitle: useTodayTitle,
        Body: TodayPaneBody,
        minSize: { w: 300, h: 320 },
        // No launcher (owner 2026-12-17): the 「{{agent}}」 page is this surface beside an assistant's conversation
        // (`agent.layout` below). The kind stays for its entries and saved layouts.
      },
    ],
    // The 「{{agent}}」 page's layout for an assistant's own conversation: this surface with the page's 进展 tab.
    "agent.layout": [{ id: "personal-assistants.agentLayout", order: 10, useMatch: useIsAssistantAgent, titleKey: "personal-assistants.nav", Body: PaAgentLayout }],
    "conversation.overlay": [{ id: "personal-assistants.todayBand", order: 40, Overlay: TodayBand }],
    "project.tab": [{ id: "personal-assistants.projectTab", tab: "assistant-requests", order: 320, titleKey: "personal-assistants.projectTab", Body: ProjectRequestsTab }],
  },
});
