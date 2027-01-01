// Core conversation module. Step 1 (settings pilot): its settings page. Step 4: the core cutex
// agent-tool line and the delegation ASK / results rows, ungated like the baseline (the 委托 card
// itself stays in modules/delegations behind agent-asks). Contract 1.4 (§19): the core reference
// component (one turn as a reference card / right-side card; the RFC's `turn.peek`).
import { projectInto } from "../../lib/workspaces";
import { StandardToolRow } from "./StandardToolRow";
import { matchesStandardTool } from "../../lib/standardToolRows";
import { webToolRow } from "../../lib/webToolRows";
import { toolOutput } from "../../lib/workGroups";
import { WebToolRow } from "./WebToolRow";
import { ClaudeToolRow } from "./ClaudeToolRow";
import { claudeToolRow } from "../../lib/claudeToolRows";
import { FileChangeRow } from "./FileChangeRow";
import { isAgentTaskTool } from "../../lib/taskRows";
import { defineModule } from "../slots";
import { AgentToolRow, AskReceivedRow, ResultsReceivedRow } from "./TimelineRows";
import { isQuotaGuardTool } from "../../lib/toolHistoryTitle";
import { isPaMemberRuntimeTool } from "../../lib/paMemberRuntimeHistory";
import { QuotaGuardToolRow } from "./QuotaGuardToolRow";
import { isExternalSubagentTool } from "../../lib/externalSubagentTool";
import { ExternalSubagentToolRow } from "./ExternalSubagentToolRow";
import { incomingComponent } from "./incomingItem";
import { IncomingReplayRow } from "./IncomingBubble";
import { REPLAY_SCHEMA } from "../../lib/incomingReplay";
import { turnPeekComponent } from "./turnPeekItem";
import { projectionComponent } from "./projectionItem";
import { agentViewComponent, openAgentSettings } from "./agentViewItem";
import { registerAgentSettings } from "../../lib/agentPageOpen";
import { AgentPageTrigger } from "./AgentPageTrigger";
import { useIncomingAgentStatus } from "./incomingStatus";
import { IncomingAgentBody, IncomingAgentMeta } from "./IncomingAgentPanel";
import { INCOMING_REVIEW } from "../../../../shared/incomingReview";
import { ICONS } from "@cutex-desktop/ui-icons";
import { lazyPage } from "../../lib/lazyPage";

// Loaded on first open (lib/lazyPage).
const ConversationPage = lazyPage(() => import("../../components/settings/AppSettings").then((m) => m.ConversationPage));

export default defineModule({
  id: "conversation",
  titleKey: "conversation.title",
  descriptionKey: "conversation.description",
  required: true,
  activate: ({ signal }) => registerAgentSettings(openAgentSettings, signal),
  contributes: {
    "settings.page": [{ id: "conversation.settings", page: "conversation", group: "app", order: 300, icon: ICONS.message, titleKey: "settings.panel.conversation", source: "local", hintKey: "settings.pageHint.conversation", Page: ConversationPage, sections: [{ anchor: "titleBar", titleKey: "shell.sidebar.titleBar", keywords: ["appearance.titleTwoLines", "appearance.runtimeButton"] }, { anchor: "display", titleKey: "conversation.display", keywords: ["conversation.reasoningView", "conversation.interactions", "conversation.agentMessages", "conversation.timelineIntro", "conversation.showMyAvatar", "conversation.turnSummary", "appearance.messageImages", "notes.showTimeline", "notes.showTimelineHint"] }, { anchor: "fold", titleKey: "conversation.longSection", keywords: ["conversation.timelineTurns", "appearance.fold", "appearance.foldLong", "appearance.foldLines", "appearance.foldLong.mine", "appearance.foldLong.all"] }] }],
    // Delegation ASK / results are rendered by schema whatever the host supports (baseline, O6).
    "timeline.received": [
      { id: "conversation.incomingReplay", order: 190, schemas: [REPLAY_SCHEMA], Row: IncomingReplayRow },
      { id: "conversation.delegationAsk", order: 200, schemas: ["cutex.delegation-ask.v1"], Row: AskReceivedRow },
      { id: "conversation.delegationResults", order: 300, schemas: ["cutex.delegation-results.v1"], Row: ResultsReceivedRow },
    ],
    // After delegations.tool (100): a finished delegate call is the 委托 card when that module is on.
    "timeline.tool": [{ id: "conversation.agentTools", order: 250, match: isAgentTaskTool, Row: AgentToolRow },
      // After approval/safety rows: their decisions stay visible through the ordinary fallback.
      { id: "conversation.quotaGuard", order: 440, match: isQuotaGuardTool, Row: QuotaGuardToolRow },
      { id: "conversation.externalSubagent", order: 442, match: isExternalSubagentTool, Row: ExternalSubagentToolRow },
      { id: "conversation.standardTools", order: 450, match: item => isPaMemberRuntimeTool(item) || matchesStandardTool(item), Row: StandardToolRow },
      // TODO 工具行专用视图 (2026-11-12): web lookups by what they looked up; a file change's diff in the diff viewer.
      { id: "conversation.webTools", order: 455, match: item => webToolRow(item) !== null, Row: WebToolRow },
      // Claude Code's other built-in tools (Skill, PowerShell, TaskOutput …): what they did, not 「调用工具 claude.X」.
      { id: "conversation.claudeTools", order: 457, match: item => claudeToolRow(item) !== null, Row: ClaudeToolRow },
      { id: "conversation.fileChange", order: 460, match: item => item.type === "fileChange" && !!toolOutput(item), Row: FileChangeRow }],
    // The turn reference (§19.4): ungated, like the timeline it reads. v1.17 (§24.4): another agent's
    // live conversation (`conversation.agent`, v1.16) is a conversation pane now — no side component.
    // §24.13 (owner 2026-10-21): a projection — another agent's live conversation in the focused conversation's Shelf.
    // 智能体视图 (owner 2026-12-03): the agent's status panels in one Shelf card, beside 项目视图.
    "side.component": [turnPeekComponent, projectionComponent, agentViewComponent, incomingComponent],
    // 「{{agent}}页」 in the quick bar (owner 2026-12-21): after 搜索 / 备忘 / 变量 / 书签 / 批注 (90–110); a click opens the page.
    "conversation.gutter": [{ id: "conversation.agentPageQuick", side: "left", anchor: "top", order: 120, titleKey: "conversation.agentPage.quickBar", icon: ICONS.agentView, Trigger: AgentPageTrigger }],
    // Progress (owner 2026-12-21): one Revert entry including held messages; off the status row and the capsule by default.
    "conversation.status": [{ id: "conversation.incomingStatus", order: 120, titleKey: "conversation.incoming.title", defaultPlace: "off", supportedSurfaces: ["capsule"], requires: { capabilities: [INCOMING_REVIEW] }, side: false, icon: ICONS.incomingReview, useStatus: useIncomingAgentStatus, Meta: IncomingAgentMeta, Body: IncomingAgentBody }],
    // 并排打开 in every agent menu (sidebar row, title bar, 全部 agent dialog, agent links): a second workspace beside,
    // the same plan as Ctrl/⌘ + click on a sidebar row (lib/workspaceEffects; the shell's own 在旁边打开 row folded into this, 2026-11-05).
    "ref.action": [{ id: "conversation.openAgentSide", titleKey: "conversation.agent.openSide", infoKey: "conversation.agent.openSideInfo", icon: ICONS.openSide, kinds: ["agent"], run: async (ref) => {
      const sessionId = ref.params.sessionId ?? ref.key;
      if (!sessionId) return;
      const { agentEffect } = await import("../../lib/workspaceEffects");
      agentEffect({ hostId: ref.hostId, key: sessionId, title: ref.title || undefined }, "beside").run();
    } },
    // §24.13: 投影 — the agent as a live conversation pane in the focused conversation's Shelf.
    { id: "conversation.projectAgent", titleKey: "conversation.projection.menu", icon: ICONS.projection, kinds: ["agent"], run: (ref) => {
      const sessionId = ref.params.sessionId ?? ref.key;
      if (sessionId) projectInto(ref.hostId, sessionId);
    } }],
  },
});
