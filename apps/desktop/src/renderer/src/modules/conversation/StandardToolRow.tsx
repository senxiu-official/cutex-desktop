// Dedicated summaries share the core row's status, failure, context menu and layout toggles.
import { ScanLine } from "lucide-react";
import { ICONS, TOOL_ICONS } from "@cutex-desktop/ui-icons";
import { withCode } from "../../lib/unknownCode";
import type { RawItem } from "../../lib/timeline";
import { standardToolRow, type PendingNoticeKind, type PendingNotices, type StandardToolModel } from "../../lib/standardToolRows";
import { toolOutput } from "../../lib/workGroups";
import { toolResult } from "../../lib/taskRows";
import { PlainToolRow } from "../../components/PlainToolRow";
import { PaMemberRuntimeToolRow } from "../../components/PaMemberRuntimeToolRow";
import { AgentActionHistoryRow } from "../../components/AgentActionHistoryRow";
import { agentActionHistory } from "../../lib/agentActionHistory";
import { paMemberRuntimeHistory } from "../../lib/paMemberRuntimeHistory";
import { ItemMedia } from "../../components/ItemMedia";
import { useConvHost } from "../../lib/conversationScope";
import { useI18n } from "../../i18n";
import { approvalSubject, useLiveApproval } from "../../lib/liveApproval";
import { TimelineRowFallback } from "../TimelineRowFallback";
import { openDelegationDetail } from "../../lib/delegationOpen";
import { useResolvedAskId, useResolvedSessionId } from "../../lib/delegationsView";
import { sidebarOf, useApp } from "../../store";
import { SelectionActions } from "../../components/SelectionActions";
import { DelegationRowRef } from "../../components/DelegationRowRef";
import { EntityMention } from "../../components/EntityIcon";
import type { MessageKey } from "../../i18n";
import { ToolPhrase } from "../../components/ToolPhrase";
import { Who } from "../../components/Parties";
import { PeerParty } from "../../components/PeerParty";
import { PeerDirectoryAvatar, useVisiblePeerAgent } from "../../components/PeerAvatar";
import { ManagementHistoryRow } from "../../components/ManagementHistoryRow";
import { managementHistory } from "../../lib/managementHistory";
import type { AgentHint } from "../../lib/agentHint";

type ListedAgent = StandardToolModel["agents"][number];
/**
 * The agent an agent_list `name` query found (owner 2026-12-11): the one it returned, else the one whose id or name is the
 * query (`name@host` compares by its name). The query is what the agent typed (an old name, a short id), not who it is.
 */
function queriedAgent(agents: readonly ListedAgent[], query: string): ListedAgent | null {
  if (agents.length === 1) return agents[0]!;
  const bare = query.replace(/@[^@]*$/, "");
  const hits = agents.filter(a => a.id === query || a.name === query || a.name === bare);
  return hits.length === 1 ? hits[0]! : null;
}
/** Who for a listed agent: its id resolves to the agent's current name, avatar and runtime; the name and hint (project,
 *  Profile, model) are the letter tile for one this app does not hold (another project's, another host's). */
function agentTarget(agent: ListedAgent): { id: string; name: string; hint: AgentHint } {
  return { id: agent.id, name: agent.name, hint: { projectId: agent.project ?? null, profile: agent.profile ?? null, model: agent.model ?? null, cliKind: agent.runtime ?? null } };
}

function ListedPeerAgent({ hostId, peer, name, sessionId }: { hostId: string; peer: NonNullable<ListedAgent["peer"]>; name: string; sessionId?: string }) {
  const visible = useVisiblePeerAgent(hostId, peer.id, sessionId);
  const suffix = `@${peer.label}`;
  const shown = name.endsWith(suffix) ? name.slice(0, -suffix.length).trimEnd() : name;
  const face = visible ? <PeerDirectoryAvatar hostId={hostId} peerId={peer.id} agent={visible} name={shown} /> : null;
  return <PeerParty text={`${shown} @ ${peer.label}`} label={peer.label} size={16} quiet face={face} />;
}

const statusKeys = { busy: "status.running", idle: "status.idle", offline: "status.offline", error: "status.error" } as const;
const icons = { read: TOOL_ICONS.read, search: TOOL_ICONS.search, tools: TOOL_ICONS.tools, agents: ICONS.members, memberRuntime: ICONS.runtime, taskStop: TOOL_ICONS.taskStop, artifactRead: ICONS.artifact, actionStatus: ScanLine };
const NOTICE_KINDS: readonly PendingNoticeKind[] = ["answer", "question", "state"];
/** Agent tool text carries the short delegation id; the store's full id opens the detail. */
function PendingNoticeRow({ notice }: { notice: PendingNotices["entries"][number] }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const askId = useResolvedAskId(notice.delegation, hostId);
  return <li className="flex min-w-0 gap-2">
    {notice.kind && <span className="shrink-0 text-subtle">{t(`conversation.tools.pendingNotices.${notice.kind}`)}</span>}
    <button type="button" className="min-w-0 truncate text-left hover:text-foreground hover:underline" title={notice.title} onClick={() => openDelegationDetail(hostId, askId, { title: notice.title })}>{notice.title}</button>
  </li>;
}
function Details({ item, model, hostId }: { item: RawItem; model: StandardToolModel; hostId: string }) {
  const { t } = useI18n();
  const output = toolOutput(item) ?? JSON.stringify(toolResult(item) ?? item.result ?? item, null, 2);
  // action_status: the sentence and the delegation link say what the call was; its action id stays in the raw receipt below.
  const fields = model.kind === "actionStatus" ? model.fields.filter(f => f.name !== "action_id" && !(model.action && f.name === "tool")) : model.fields;
  return <div className="max-h-72 overflow-auto rounded-md bg-surface p-2 text-caption/[inherit] text-muted">
    {model.kind === "actionStatus" && model.action?.delegationId && <p className="mb-2 flex min-w-0 items-center gap-1.5 font-sans"><span className="shrink-0 text-subtle">{t("conversation.tools.actionStatus.openDelegation")}</span><DelegationRowRef delegation={{ id: model.action.delegationId, title: model.action.title, target: model.action.target, label: true }} /></p>}
    {fields.length > 0 && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono">
      {fields.map(f => <div key={f.name} className="contents"><dt className="text-subtle">{f.name}</dt><dd className="whitespace-pre-wrap break-all">{f.value}</dd></div>)}
    </dl>}
    {model.resultFields && <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono">
      {model.resultFields.map(f => <div key={f.name} className="contents"><dt className="text-subtle">{f.name}</dt><dd className="whitespace-pre-wrap break-all">{f.value}</dd></div>)}
    </dl>}
    {model.kind === "actionStatus" && <p className="mt-2">{t("conversation.tools.actionStatus.hint")}</p>}
    {model.body !== undefined && model.body !== null && <SelectionActions as="pre" className="selectable mt-2 font-mono whitespace-pre-wrap break-words">{model.body}</SelectionActions>}
    {model.agents.length > 0 && <ul className="my-2 space-y-1" aria-label={t("conversation.tools.agents")}>
      {model.agents.map((agent, i) => <li key={`${agent.peer?.id ?? ""}:${agent.id}:${i}`} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="inline-flex min-w-0 flex-[1_1_12rem] font-sans text-foreground">{agent.peer ? <ListedPeerAgent hostId={hostId} peer={agent.peer} name={agent.name} sessionId={agent.id} /> : <Who {...agentTarget(agent)} hostId={hostId} quiet />}</span>
        <code className="min-w-0 max-w-full shrink-0 break-all text-subtle">{agent.id}</code>
        {agent.status && <span className="ml-auto shrink-0 text-subtle">{agent.status in statusKeys ? t(statusKeys[agent.status as keyof typeof statusKeys]) : agent.status}</span>}
      </li>)}
    </ul>}
    {model.pendingNotices && model.pendingNotices.entries.length > 0 && <ul className="my-2 space-y-1" aria-label={t("conversation.tools.pendingNotices", { n: model.pendingNotices.total })}>
      {model.pendingNotices.entries.map(notice => <PendingNoticeRow key={notice.id} notice={notice} />)}
      {model.pendingNotices.more && <li className="text-subtle">{t("conversation.tools.pendingNotices.more", { n: model.pendingNotices.entries.length })}</li>}
    </ul>}
    {(model.kind === "agents" && (model.agentCount !== null || model.pendingNotices) || model.kind === "artifactRead") ? <details className="mt-2">
      <summary className="cursor-pointer text-subtle">{t("conversation.tools.rawResult")}</summary>
      <SelectionActions as="pre" className="selectable mt-1 font-mono whitespace-pre-wrap break-words">{output}</SelectionActions>
    </details> : <SelectionActions as="pre" className="selectable mt-2 font-mono whitespace-pre-wrap break-words">{output}</SelectionActions>}
  </div>;
}
export function StandardToolRow({ item }: { item: RawItem; sessionId: string }) {
  const history = agentActionHistory(item);
  if (history) return <AgentActionHistoryRow item={item} history={history} />;
  const paRuntime = paMemberRuntimeHistory(item);
  return paRuntime ? <PaMemberRuntimeToolRow item={item} history={paRuntime} /> : <StandardToolDetailsRow item={item} />;
}

function StandardToolDetailsRow({ item }: { item: RawItem }) {
  const management = managementHistory(item);
  if (management?.kind === "memberRuntime") return <ManagementHistoryRow item={item} history={management} />;
  return <StandardResultRow item={item} />;
}

function StandardResultRow({ item }: { item: RawItem }) {
  const hostId = useConvHost();
  const { t } = useI18n();
  const model = standardToolRow(item);
  // An action_status answer "awaiting approval" says what the owner decided since (lib/liveApproval), so repeated
  // checks don't stack rows that still read 调用等待审批 after the approval.
  const waiting = model?.kind === "actionStatus" && model.state === "awaitingApproval";
  const live = useLiveApproval(hostId, waiting ? approvalSubject(item) : null);
  // member_runtime names the agent by session id: show its name (the id stays in the details).
  const memberId = useResolvedSessionId(model?.kind === "memberRuntime" ? model.summary : null);
  const memberName = useApp((s) => {
    if (!memberId) return null;
    const sb = sidebarOf(s, hostId);
    return [...(sb?.active ?? []), ...(sb?.retired ?? [])].find((x) => x.cutexSessionId === memberId)?.displayName ?? null;
  });
  if (!model) return <TimelineRowFallback />;
  const decided = waiting && live !== null && live !== "pending";
  // Only waiting notices are a conclusion worth a word; total 0 (checked, none) adds nothing, a missing field says nothing.
  const notices = model.pendingNotices && model.pendingNotices.total > 0 ? model.pendingNotices : null;
  const noticeText = notices ? [t("conversation.tools.pendingNotices", { n: notices.total }), ...NOTICE_KINDS.filter(k => notices.counts[k] > 0).map(k => `${t(`conversation.tools.pendingNotices.${k}`)} ${notices.counts[k]}`)].join(" · ") : null;
  // agent_list (owner 2026-12-09): 「查看了{{agent}}列表 · 26 个在线、31 个离线」; narrowed: 「查看了 peer-relay」 /
  // 「查看了 cutex-E 的{{agent}}列表」. ToolSearch: 「载入工具 agent_resume」 / 「搜索工具 “maps route”」.
  const query = model.kind === "agents" ? model.agentQuery : undefined;
  const found = query?.name ? queriedAgent(model.agents, query.name) : null;
  const peer = found?.peer ?? (query?.host ? { id: null, label: query.host } : null);
  const presence = model.presence ? t("conversation.tools.agentPresence", { online: model.presence.online, offline: model.presence.offline }) : model.agentCount !== null ? t("conversation.tools.agentCount", { n: model.agentCount }) : null;
  const detail = model.kind === "agents" ? [query?.name ? null : presence, query?.name && peer ? null : model.summary, noticeText].filter(Boolean).join(" · ")
    : model.kind === "tools" ? (model.loaded ? model.loaded.join(", ") : model.summary ? `“${model.summary}”` : "")
    : model.kind === "memberRuntime" && memberName ? memberName : model.summary;
  const labelNode = query?.name ? <ToolPhrase template={t("conversation.tools.agentsNamed")} targets={{}}
    who={peer ? <ListedPeerAgent hostId={hostId} peer={peer} name={found?.name ?? query.name} sessionId={found?.id} />
      : <Who {...(found ? agentTarget(found) : { id: null, name: query.name })} hostId={hostId} strong />} fit />
    : query?.project ? <ToolPhrase template={t("conversation.tools.agentsProject")} targets={{ project: query.project }} fit /> : undefined;
  // action_status names the call it checks (「确认委托是否已发出 · 标题 → Mika · 已发出」), never its action id (owner 2026-12-05).
  const act = model.kind === "actionStatus" ? model.action ?? null : null;
  const actTool = act?.tool === "agent_delegate" ? "delegate" : act?.tool === "agent_create" ? "create" : null;
  const key: MessageKey = actTool ? `conversation.tools.actionStatus.${actTool}` : model.kind === "memberRuntime" && model.operation ? `conversation.tools.memberRuntime.${model.operation}` : model.kind === "tools" && model.loaded ? "conversation.tools.toolsLoaded" : query && !query.directory ? "conversation.tools.agentsNotices" : `conversation.tools.${model.kind}`;
  const stateKey = !model.state ? null : act?.createdDelegationFailed && model.state === "failed" ? "conversation.tools.actionStatus.create.delegationFailed" as const : actTool && (model.state === "completed" || model.state === "failed") ? `conversation.tools.actionStatus.${actTool}.${model.state}` as const : `conversation.tools.actionStatus.${model.state}` as const;
  const state = decided ? t(`conversation.tools.actionStatus.approval.${live}`) : stateKey ? t(stateKey) : model.stateCode !== undefined ? withCode(t, t("conversation.tools.actionStatus.other"), model.stateCode) : null;
  const what = act ? (actTool === "create" ? act.name : [act.title, act.target && `→ ${act.target}`].filter(Boolean).join(" ")) || null : null;
  const summary = [act ? what : detail, state].filter(Boolean).join(" · ");
  // member_runtime: the member's name opens it (owner 2026-12-07; the row itself still expands).
  const detailNode = model.kind === "memberRuntime" && memberId && memberName ? <><EntityMention plain entity={{ kind: "agent", id: memberId, name: memberName }} hostId={hostId}>{memberName}</EntityMention>{state ? ` · ${state}` : ""}</> : undefined;
  return <><PlainToolRow item={item} presentation={{ kind: model.kind, key, labelNode, detail: summary, detailNode, outcome: decided ? null : model.outcome, icon: icons[model.kind], details: <Details item={item} model={model} hostId={hostId} /> }} /><ItemMedia item={item} hostId={hostId} /></>;
}
