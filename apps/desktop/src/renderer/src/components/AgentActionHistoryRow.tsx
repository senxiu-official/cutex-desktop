import { ICONS } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { actionFailure, actionFailureText } from "../lib/actionFailure";
import { agentActionOutcome, type AgentActionHistory } from "../lib/agentActionHistory";
import type { AgentHint } from "../lib/agentHint";
import { useConvHost, useConvSession } from "../lib/conversationScope";
import { EVENT_ICONS } from "../lib/eventIcons";
import { useLiveApproval } from "../lib/liveApproval";
import { useModuleSwitch } from "../lib/moduleSwitch";
import { ATTACHMENT_FORWARD_DENIED, forwardedRefsOf } from "../lib/taskRows";
import type { RawItem } from "../lib/timeline";
import { actionNounKey, toolErrorWords } from "../lib/toolErrorWords";
import { withCode } from "../lib/unknownCode";
import { Avatar } from "./Avatar";
import { CreateAbandonButton } from "./CreateAbandonButton";
import { DelegationRowRef } from "./DelegationRowRef";
import { ForwardedCount, ForwardedRefs } from "./ForwardedImages";
import { PlainToolRow, type ToolSafetyBlock } from "./PlainToolRow";
import { Who } from "./Parties";
import { SelectionActions } from "./SelectionActions";
import { ToolErrorText } from "./ToolErrorText";

const FIRST = {
  live: null,
  running: "conversation.tools.actionStatus.running",
  completed: null,
  failed: "taskrow.outcome.failed",
  refused: "tool.declined",
  unknown: "taskrow.outcome.uncertain",
  notFound: "conversation.tools.actionStatus.notFound",
  awaitingApproval: "taskrow.outcome.approval",
  approved: "taskrow.outcome.approved",
  denied: "taskrow.outcome.declined",
  expired: "taskrow.outcome.expired",
  decided: "taskrow.outcome.decided",
  ownerActionRequired: "taskrow.paRuntime.owner",
} as const;

const QUERY_APPROVAL = {
  awaitingApproval: "conversation.tools.actionStatus.awaitingApproval",
  approved: "conversation.tools.actionStatus.approval.approved",
  denied: "conversation.tools.actionStatus.approval.denied",
  expired: "conversation.tools.actionStatus.approval.expired",
  decided: "conversation.tools.actionStatus.approval.decided",
} as const;

export function AgentActionHistoryRow({ item, history, hint, safetyBlock }: { item: RawItem; history: AgentActionHistory; hint?: AgentHint | null; safetyBlock?: ToolSafetyBlock }) {
  const { t } = useI18n();
  const hostId = useConvHost();
  const sessionId = useConvSession();
  const { query, state, tool, task } = history;
  const review = state === "awaitingApproval" || task === "approval" ? { delegationId: history.delegationId, approvalId: history.approvalId } : null;
  const live = useLiveApproval(hostId, review);
  const showing = state === "awaitingApproval" && live && live !== "pending" ? live : state;
  const childReview = task === "approval" && live && live !== "pending" ? live : null;
  const outcome = agentActionOutcome(showing, childReview ? childReview === "denied" ? "denied" : null : task);
  const create = tool === "agent_create";
  const title = query ? create ? "conversation.tools.actionStatus.create" : tool ? "conversation.tools.actionStatus.delegate" : "conversation.tools.actionStatus"
    : create ? "delegations.action.create" : "delegations.action.delegate";
  const completed = create ? "conversation.tools.actionStatus.create.completed" : "conversation.tools.actionStatus.delegate.completed";
  const failed = create ? "conversation.tools.actionStatus.create.failed" : "conversation.tools.actionStatus.delegate.failed";
  const statusKey = task === "failed" ? "conversation.tools.actionStatus.create.delegationFailed"
    : task === "unknown" ? "delegations.action.creationTaskUnknown"
    : showing === "completed" ? completed
    : showing === "failed" && query ? failed
    : showing === "unknown" && query ? "conversation.tools.actionStatus.unknown"
    : query && Object.hasOwn(QUERY_APPROVAL, showing) ? QUERY_APPROVAL[showing as keyof typeof QUERY_APPROVAL]
    : FIRST[showing];
  const childState = task === "approval" ? FIRST[childReview ?? "awaitingApproval"] : task === "denied" ? FIRST.denied : null;
  const outcomeLabel = outcome ? childState ?? statusKey : null;
  const problem = outcome?.kind === "failed" || outcome?.kind === "uncertain";
  const needsOwner = showing === "ownerActionRequired";
  const ownerLabel = needsOwner && history.code ? withCode(t, t("taskrow.paRuntime.owner"), history.code) : null;
  const replyCode = needsOwner || history.code === history.retryAdmissionCode ? null : history.code;
  const words = problem ? toolErrorWords(replyCode, null) : null;
  const reason = !problem || !replyCode || history.legacyOwnerAction ? null : replyCode === ATTACHMENT_FORWARD_DENIED ? t("forwarded.denied")
    : words ? t(words.key, { ...words.vars, action: t(actionNounKey(create ? "agentCreate" : "delegate", history.crossHost)) })
    : actionFailureText(t, actionFailure(replyCode, showing === "unknown" ? "uncertain" : showing === "refused" ? "refused" : "failed"));
  const target = history.director ? t("taskrow.projectDirector") : history.target ?? history.targetId;
  const name = create ? history.name : target;
  const id = create ? history.agentId : history.targetId;
  // A requested name or peer identifier alone does not prove a new member or a local recipient.
  const linkHere = create ? !!id : !history.director && !history.crossHost;
  const agent = linkHere && (id || name) ? <Who id={id} name={name} hint={hint} hostId={hostId} strong />
    : name && history.director ? <span className="truncate font-semibold">{name}</span>
    : name ? <span className="inline-flex min-w-0 items-center gap-1"><Avatar name={name} size={16} agent={{ ...hint, hostId }} /><span className="truncate font-semibold">{name}</span></span>
    : null;
  const status = [ownerLabel ?? (statusKey && t(statusKey)), childState && t(childState)].filter(Boolean).join(" · ");
  const retry = history.retryAdmissionCode ? [
    t("delegations.action.retryRefused"), actionFailureText(t, actionFailure(history.retryAdmissionCode, "refused")),
  ].join(" · ") : null;
  const secondaryStatus = outcome ? (childState && statusKey ? t(statusKey) : null) : status;
  const description = [secondaryStatus, history.title, history.brief?.split(/\r?\n/, 1)[0], retry, reason].filter(Boolean).join(" · ");
  const detail = [name ?? id, description].filter(Boolean).join(" · ");
  const hints = query ? t("conversation.tools.actionStatus.hint") : null;
  const summary = [t(title), [name ?? id, status, retry, reason].filter(Boolean).join(" · "), history.title, history.brief, hints].filter(Boolean).join("\n");
  const canOpen = useModuleSwitch("delegations", false);
  const refs = query ? [] : forwardedRefsOf(item);
  const safeItem: RawItem = { type: item.type, id: item.id, status: state === "live" ? item.status : state === "refused" ? "declined" : "completed", durationMs: item.durationMs };
  return <PlainToolRow item={safeItem} safetyBlock={safetyBlock} presentation={{
    kind: "agentActionHistory",
    key: title,
    detail,
    detailStyle: "prose",
    detailNode: agent || refs.length > 0 ? <span className="inline-flex max-w-full min-w-0 items-center gap-1">
      {agent && <span data-agent-action-name="" className="inline-flex max-w-full shrink-0">{agent}</span>}
      {description && <span className="min-w-0 truncate">{agent ? " · " : ""}{description}</span>}
      {refs.length > 0 && <ForwardedCount item={item} />}
    </span> : undefined,
    outcome,
    outcomeLabel: outcomeLabel ?? undefined,
    outcomeText: ownerLabel ?? undefined,
    icon: query ? ICONS.search : create ? EVENT_ICONS.agentCreate : EVENT_ICONS.delegation,
    details: <>
      {history.delegationId && canOpen && <DelegationRowRef delegation={{ id: history.delegationId, title: history.title, target: null, label: true }} />}
      {problem ? <ToolErrorText text={summary} /> : <SelectionActions className="selectable whitespace-pre-wrap text-subtle">{summary}</SelectionActions>}
      {refs.length > 0 && sessionId && <ForwardedRefs refs={refs} hostId={hostId} sessionId={sessionId} />}
      {history.abandonId && <CreateAbandonButton actionId={history.abandonId} />}
    </>,
  }} />;
}
