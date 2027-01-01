// Core fallback for all external messages, including unknown or unavailable module schemas.
import type { AgentRuntime } from "../lib/agentFeatures";
import { MessageSettlementControl } from "./MessageSettlementControl";
import { useAgentMessage } from "../lib/agentMessageStore";
import { useApp } from "../store";
import { directPeerHost, directSenderSession } from "../lib/directSender";
import { useConvHost } from "../lib/conversationScope";
import { lazy, Suspense, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { EVENT_ICONS } from "../lib/eventIcons";
import { useI18n, type MessageKey } from "../i18n";
import { convFeaturesOf, useConvScope } from "../lib/conversationScope";
import { useUiPrefs } from "../lib/prefs";
import { AGENT_MESSAGES_V2, deliveryKindOf, stripLegacyPrefix, type AgentEnvelope, type DeliveryKind } from "../lib/legacyDelivery/agentMessages";
import { senderLabel, systemSender } from "../lib/systemSenders";
import { realNameTip } from "../lib/agentAlias";
import type { SessionRow } from "../lib/viewHost";
import { effectiveAvatar } from "../lib/sessionAvatarShape";
import { Avatar } from "./Avatar";
import { PeerAvatar } from "./PeerAvatar";
import { SenderAvatar, SystemAvatar } from "./SystemAvatar";
import { inboundKind, passiveNotice, type PassiveNotice } from "../lib/inboundRows";
import { useWakeHint } from "../lib/wakeBusyWaitView";
import { EnvelopeBadges, KindTag, SentStatus } from "./AgentMessageParts";
import { ScriptText } from "./ScriptText";
import { AgentText } from "./AgentLink";
import { Tag } from "./Tag";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { MESSAGE_BUBBLE_WIDTH } from "../lib/bubbleStyle";
import { routingApprovalAlarm, routingApprovalFromFields } from "../lib/alarmText";
import { IMAGE_UNAVAILABLE_LINE, maintenanceDelay, operationNotice, quotaNotice, safetyGrant, serviceChange, systemEventTip, systemJson } from "@cutex-desktop/cutex-client/systemEvents";
import { ApprovalDecisionRow, MemberRequestInboxRow, MemberRequestReplyRow, OperationNoticeRow, PaBriefRow, RuntimeGateRow, OwnerVariableNoticeRow, SafetyGrantRow, ServiceChangeRow, TypedSystemRow } from "./SystemNoticeRows";
import { APPROVAL_MESSAGE_PREFIX, approvalDecision, approvalDecisionFromFields } from "../lib/systemInputLine";
import { isMemberRequestInbox, memberRequestReply, readMemberRequestInbox } from "@cutex-desktop/cutex-client/memberRequests";
import { MemberRequestInboxLines } from "./MemberRequestInboxRows";
import { ownerVariableNoticeKey } from "@cutex-desktop/cutex-client/ownerVariables";
import { SystemEventRow } from "./SystemEventRow";
import { QuotaNoticeRow } from "./QuotaNoticeRow";
// Loaded with the first routing alarm: it reads approvals through lib/routingReviews.
const RoutingApprovalAlarm = lazy(() => import("./RoutingApprovalAlarm").then((m) => ({ default: m.RoutingApprovalAlarm })));

function ConnectedSenderFace({ hostId, session, name }: { hostId: string; session: SessionRow; name: string }) {
  // The caller has verified the instance and visible session. The host-scoped avatar
  // resolves its own picture, profile and per-session model from that same session.
  return <Avatar name={name} hostId={hostId} seed={session.cutexSessionId} avatar={effectiveAvatar(session)} avatarMode={session.avatarMode} size={16} />;
}

/**
 * Agent-bus message. Compact (default): one line — the kind icon (消息 / 留言 / 系统通知 / 闹钟 / 委托系统 / 作业,
 * lib/inboundRows), the sender's avatar and name (a sent one: 发给 + the addressee), the delivery tag and a one-line
 * preview — expanding to the full bubble. Full mode always shows the bubble. A received row has no 「来自」: the avatar
 * and name say it (its label carries it for screen readers). A passive cutex notice is one grey line (PassiveNoticeRow).
 * With agent-messages-v2 the tag is 留言 / 唤醒 (`kind`, else mapped from the wire mode), a sent
 * row gets its live status (`messageId`) and a received one its envelope facts. The 唤醒 tooltip says
 * what a wake does to a busy recipient on this host (cutex wake-busy-wait), by `recipientRuntime`
 * (the viewed agent for a received row, the addressee for a sent one).
 */
export function BusMessage(props: Parameters<typeof BusMessageRow>[0] & {
  /** The event's type (body `type` / `eventType`). */ eventType?: string | null;
  /** Its structured view (externalInputView schema / data), when cutex attached one. */ schema?: string | null; data?: Readonly<Record<string, unknown>> | null;
  /** The text as the agent received it, when `text` is something else (lib/timeline ExternalMessage.raw). */ raw?: string | null;
  /** Received: the Agent Bus message id (cutex keeps the approvals prefix for its approvals service). */ busId?: string | null;
}) {
  const { eventType = null, schema = null, data = null, raw = null, busId = null, ...row } = props;
  if (row.direction === "in" && row.sourceKind === "peer") return <BusMessageRow {...row} />;
  const view = schema ? { schema, data } : null;
  const delivered = raw ?? props.text;
  // What cutex said, without its maintenance-delay first line (lib/timeline shows that as its own line).
  const spoken = maintenanceDelay(delivered)?.rest ?? delivered;
  // A profile quota notice (cutex's quota service; agent-language contract 2026-12-14): in the owner's language, from
  // its fields or the old Chinese text. An agent's message is never read this way.
  const quota = props.direction === "in" ? quotaNotice({ text: spoken, view, eventType, sourceId: props.senderId ?? null, sourceKind: props.sourceKind ?? null }) : null;
  if (quota) return <QuotaNoticeRow notice={quota} raw={delivered} onContextMenu={props.onContextMenu} />;
  // A member operation notice from its fields (cutex.operation.changed.v1); the older Chinese ones stay a notice tip.
  const operation = props.direction === "in" ? operationNotice(view, props.sourceKind ?? null) : null;
  if (operation) return <OperationNoticeRow notice={operation} raw={delivered} onContextMenu={props.onContextMenu} />;
  // A service-management notice (cutex-services SERVICE_CHANGED; owner 2026-12-28: it read as raw JSON).
  const service = props.direction === "in" ? serviceChange({ text: spoken, sourceId: props.senderId ?? null, eventType }) : null;
  if (service) return <ServiceChangeRow notice={service} raw={delivered} onContextMenu={props.onContextMenu} />;
  // A passive notice (nothing to act on): one grey line, by source id + event type.
  const notice = props.direction === "in" ? passiveNotice({ senderId: props.senderId ?? null, eventType, text: props.text }) : null;
  if (notice) return <PassiveNoticeRow notice={notice} text={props.text} onContextMenu={props.onContextMenu} />;
  // cutex's own events (a schedule run, an alarm, an operation notice, a job end) read as a short tip with the time in
  // local time, the text on demand (owner 2026-12-09). Only from cutex itself: an agent's message is never read this way.
  const system = props.direction === "in" ? systemSender(props.senderId, props.sourceKind) : null;
  // cutex's approvals notices (a routing review, an owner decision, a one-time grant) read from their cutex.alarm.v1 fields,
  // or, without them, from the text only of a Cutex Alarm message whose id carries the approvals prefix (cutex refuses it on
  // any other alarm). An alarm an agent set, or an agent quoting one, stays its message (review of d6d8de96, P1). The text
  // as delivered stays behind 显示原文.
  const alarmKind = system === "alarm" && view?.schema === "cutex.alarm.v1" ? view.data?.kind ?? null : null;
  const approvals = system === "alarm" && !alarmKind && !!busId?.startsWith(APPROVAL_MESSAGE_PREFIX);
  const alarm = alarmKind === "routingApprovalRequest" ? routingApprovalFromFields(view!.data) : approvals ? routingApprovalAlarm(props.text) : null;
  if (alarm) return <Suspense fallback={<BusMessageRow {...row} />}><RoutingApprovalAlarm alarm={alarm} raw={delivered} onContextMenu={row.onContextMenu} /></Suspense>;
  const decision = alarmKind === "approvalDecision" ? approvalDecisionFromFields(view!.data) : approvals ? approvalDecision(spoken) : null;
  if (decision) return <ApprovalDecisionRow decision={decision} raw={delivered} onContextMenu={row.onContextMenu} />;
  const grant = alarmKind === "safetyGrant" ? safetyGrant(spoken, view) : approvals ? safetyGrant(spoken) : null;
  if (grant) return <SafetyGrantRow grant={grant} raw={delivered} onContextMenu={row.onContextMenu} />;
  // A Director's reply to a member's request (cutex project-member-requests): only from cutex's alarm, never an agent's text.
  const reply = system === "alarm" ? memberRequestReply(view, { sourceKind: props.sourceKind, sourceId: props.senderId, eventType }) : null;
  if (reply) return <MemberRequestReplyRow reply={reply} raw={delivered} onContextMenu={row.onContextMenu} />;
  // The Director's 「new member requests」 notice: by its message id, which cutex keeps for it (never by its English text).
  if (system === "alarm" && isMemberRequestInbox(busId, { sourceKind: props.sourceKind, sourceId: props.senderId, eventType })) {
    // The requests it lists, drawn like a delegation's result (owner 12-31); a wording this version cannot read stays the summary.
    const inbox = readMemberRequestInbox(props.text);
    return inbox ? <MemberRequestInboxLines inbox={inbox} raw={delivered} onContextMenu={row.onContextMenu} /> : <MemberRequestInboxRow raw={delivered} onContextMenu={row.onContextMenu} />;
  }
  // Held for a paused recipient / a personal assistant's brief: cutex's alarm view only (its sourceName is cutex's).
  const alarmFields = alarmKind && view!.data?.sourceName === "Cutex Alarm" ? view!.data : null;
  if (alarmFields && alarmKind === "runtimeGate" && alarmFields.code === "runtime_gate") return <RuntimeGateRow data={alarmFields} raw={delivered} onContextMenu={row.onContextMenu} />;
  if (alarmFields && alarmKind === "paBrief" && alarmFields.code === "pa_brief") return <PaBriefRow data={alarmFields} raw={delivered} onContextMenu={row.onContextMenu} />;
  // The owner set a variable and chose to tell the agents in its scope (cutex ownerVariables): only cutex's own service.
  const variableKey = system ? ownerVariableNoticeKey(spoken, { sourceKind: props.sourceKind, sourceId: props.senderId, eventType }) : null;
  if (variableKey) return <OwnerVariableNoticeRow variableKey={variableKey} raw={delivered} onContextMenu={row.onContextMenu} />;
  const tip = system && system !== "delegation" ? systemEventTip(props.text, system, view) : null;
  if (tip) return <SystemEventRow tip={tip} raw={delivered} onContextMenu={row.onContextMenu} />;
  // Any other cutex body that is JSON with a `type`: its type name, the JSON on opening (owner 2026-12-28).
  const typed = system && system !== "delegation" ? systemJson(spoken) : null;
  return typed ? <TypedSystemRow type={typed.type} payload={typed.payload} raw={delivered} onContextMenu={row.onContextMenu} /> : <BusMessageRow {...row} />;
}

function BusMessageRow({ direction, name: rawName, mode, text: raw, preview = null, onContextMenu, kind = null, downgraded = false, messageId = null, envelope = null, senderId = null, sourceKind = null, peerInstanceId = null, receivingHost = null, recipientId = null, recipientRuntime = "codex", recipientFeatures = null }: { direction: "in" | "out"; name: string; mode: string | null; text: string; /** Sent only: the one-line text when it differs from the body (the agent's own words, lib/sentToolPairs); opened, the row shows the whole body. */ preview?: string | null; onContextMenu: React.MouseEventHandler; kind?: DeliveryKind | null; downgraded?: boolean; messageId?: string | null; envelope?: AgentEnvelope | null; /** Received only: the sender id / source kind, so cutex services show as 委托系统 / Cutex 系统 (lib/systemSenders). */ senderId?: string | null; sourceKind?: string | null; peerInstanceId?: string | null; receivingHost?: string | null; /** Sent only: the addressee's id, so 发给 shows its avatar (owner 2026-11-01: it drew a round letter on a fill). */ recipientId?: string | null; /** The runtime of the agent the message went to and its adapter feature map (lib/wakeCountdown readsEarly). */ recipientRuntime?: AgentRuntime; recipientFeatures?: Readonly<Record<string, unknown>> | null }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const conv = useConvScope();
  const v2 = useApp((s) => convFeaturesOf(conv, s).has(AGENT_MESSAGES_V2));
  // History from before v2: drop the exact default `[message from X] ` prefix (contract §6.6). cutex's line for an image the
  // receiving host could not take reads in the owner's language (contract batch 2).
  const text = (v2 && direction === "in" && !envelope ? stripLegacyPrefix(raw, rawName) : raw).replace(IMAGE_UNAVAILABLE_LINE, () => t("systemTip.imageUnavailable"));
  const { agentMessages } = useUiPrefs();
  const [open, setOpen] = useState(agentMessages === "full");
  const incoming = direction === "in";
  const id = incoming ? senderId : recipientId;
  const peer = incoming && sourceKind === "peer";
  // A peer's name opens only a verified direct session in the current device scope.
  const convHost = useConvHost();
  const host = receivingHost ?? convHost;
  const linkHostOf = (s: ReturnType<typeof useApp.getState>) => {
    if (!id) return null;
    if (peer) return directPeerHost(s, peerInstanceId, id);
    return !systemSender(id, incoming ? sourceKind : null) && directSenderSession(s, host, id) ? host : null;
  };
  const linkHost = useApp(linkHostOf);
  // History keeps its recorded name if this host no longer lists the sender. A same-id
  // session on the focus host cannot identify it or make the name navigable.
  const directSender = useApp(s => linkHost && id ? directSenderSession(s, linkHost, id) : null);
  const sender = incoming && !peer ? directSender : null;
  const name = incoming && !peer ? senderLabel(t, id, sourceKind, sender?.displayName || rawName) : rawName;
  const real = sender ? realNameTip(sender) : null;
  const openOther = () => {
    const state = useApp.getState();
    const current = linkHostOf(state);
    if (id && current && current === linkHost) void state.openAgent(id, current);
  };
  const peerFace = linkHost && directSender ? <ConnectedSenderFace hostId={linkHost} session={directSender} name={name} />
    : <PeerAvatar hostId={host} peerId={peerInstanceId} sessionId={id} name={name} />;
  // One layout for every sender (lib/inboundRows): the kind icon, then the sender's avatar (cutex itself: the app logo)
  // and name, then the text. The kind is the event's own field (note / wake; a system sender's kind), never its text.
  const system = incoming && !peer ? systemSender(id, sourceKind) : null;
  const shownKind = kind ?? deliveryKindOf(null, mode);
  const wakeHint = useWakeHint(v2 && shownKind === "wake", recipientRuntime, recipientFeatures);
  const rowKind = inboundKind(system, shownKind);
  const KindGlyph = EVENT_ICONS[rowKind.icon];
  // An agent's message reads as a verb phrase like the delegation result row (owner 2026-12-09: 「收到 peer-relay 的留言」);
  // cutex's own notices keep the bare sender.
  const [verbBefore, verbAfter] = incoming && !system ? splitWho(t(shownKind === "note" ? "inbound.noteFrom" : "inbound.messageFrom")) : ["", ""];
  const kindTip = [t(rowKind.label), !system && shownKind === "note" ? t("agentMsg.kind.noteHint") : !system && shownKind === "wake" ? wakeHint ?? t("agentMsg.kind.wakeHint") : null].filter(Boolean).join("\n");
  return (
    <div className="group/msg my-0.5 min-w-0 max-w-full" onContextMenu={onContextMenu} data-bus-row="" data-inbound-kind={rowKind.icon}>
      {/* One line per message, the same rhythm as the tool rows under it (WorkGroup / TaskRows: my-0.5, text-xs, 16px
          avatar; owner 2026-12-03 「为啥这些间距都不一样」). */}
      <button onClick={() => userToggle(() => setOpen(!open))} aria-label={incoming ? t("inbound.from", { name }) : undefined} className="flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md text-left text-xs text-muted hover:text-foreground">
        <span role="img" aria-label={t(rowKind.label)} title={kindTip} className="flex w-3.5 shrink-0 justify-center"><KindGlyph size={14} className="text-subtle" aria-hidden data-event-icon={rowKind.icon} /></span>
        {!incoming && <span className="shrink-0">{t("conversation.to")}</span>}
        {verbBefore && <span data-inbound-verb="" className="shrink-0">{verbBefore}</span>}
        {peer ? peerFace
          : system ? <SystemAvatar kind="cutex" size={16} /> : <SenderAvatar hostId={host} id={linkHost ? id : null} sourceKind={incoming ? sourceKind : null} name={name} size={16} agent />}
        <span data-testid="bus-message-name" className={`min-w-0 max-w-[16em] shrink-0 truncate whitespace-nowrap ${rowKind.quiet ? "font-medium text-muted" : "font-semibold text-foreground"}${linkHost ? " cursor-pointer hover:underline" : ""}`} title={[real ?? name, linkHost ? id : null].filter(Boolean).join("\n")}
          {...(linkHost ? { role: "link", tabIndex: 0, onClick: (e: React.MouseEvent) => (e.stopPropagation(), openOther()), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); openOther(); } } } : {})}>{name}</span>
        {verbAfter && <span data-inbound-verb="" className="shrink-0">{verbAfter}</span>}
        {v2 ? <KindTag kind={shownKind} downgraded={downgraded || !!envelope?.downgraded} wakeHint={wakeHint} /> : <DeliveryTag mode={mode} />}
        {v2 && envelope && <EnvelopeBadges envelope={envelope} reveal={open ? "" : "hidden group-hover/msg:inline group-focus-within/msg:inline"} />}
        {v2 && !incoming && messageId && <SentStatus messageId={messageId} hostId={convHost} />}
        {!open && <span data-testid="bus-message-preview" className="min-w-0 flex-1 truncate text-subtle"><ScriptText text={(preview ?? text).replace(/\s+/g, " ")} /></span>}
        {open ? <Icon name="expand" className="ml-auto shrink-0" /> : <Icon name="collapsed" className="ml-auto shrink-0" />}
      </button>
      {messageId && <CardSettlement messageId={messageId} />}
      {open && (
        <div className={`selectable message-body font-chat-context mt-1 ml-6 ${MESSAGE_BUBBLE_WIDTH} rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap ${incoming ? "bg-peer" : "border border-dashed border-border text-muted"}`}><AgentBody text={text} /></div>
      )}
    </div>
  );
}

function CardSettlement({ messageId }: { messageId: string }) {
  const hostId = useConvHost();
  const record = useAgentMessage(messageId, hostId);
  return <MessageSettlementControl hostId={hostId} messageId={messageId} settlement={record?.settlement} sessionId={record?.to ?? record?.from ?? undefined} />;
}

function DeliveryTag({ mode }: { mode: string | null }) {
  const { t } = useI18n();
  if (!mode) return null;
  const key = `delivery.${mode}` as MessageKey;
  return <Tag>{t(key) === key ? mode : t(key)}</Tag>;
}

/**
 * A cutex notice nothing needs to act on (lib/inboundRows passiveNotice): one grey line in plain words —
 * 「项目记忆索引已更新（3 条变化）」 — and the original text only when opened.
 */
function PassiveNoticeRow({ notice, text, onContextMenu }: { notice: PassiveNotice; text: string; onContextMenu: React.MouseEventHandler }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const [open, setOpen] = useState(false);
  const NoticeGlyph = EVENT_ICONS.systemNotice;
  const summary = notice.changes > 0 ? t("inbound.memoryIndexChanges", { n: notice.changes }) : t("inbound.memoryIndex");
  return (
    <div className="my-0.5 min-w-0 max-w-full" onContextMenu={onContextMenu} data-passive-notice={notice.kind}>
      <button type="button" onClick={() => userToggle(() => setOpen(!open))} title={t("inbound.showOriginal")} aria-expanded={open} className="flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md text-left text-xs text-subtle hover:text-muted">
        <span role="img" aria-label={t("inbound.kind.systemNotice")} className="flex w-3.5 shrink-0 justify-center"><NoticeGlyph size={14} aria-hidden data-event-icon="systemNotice" /></span>
        <span className="min-w-0 flex-1 truncate" data-testid="passive-notice-summary">{summary}</span>
        <Icon name={open ? "expand" : "collapsed"} size="xs" className="ml-auto" />
      </button>
      {open && <div className={`selectable mt-1 ml-6 ${MESSAGE_BUBBLE_WIDTH} rounded-2xl border border-dashed border-border px-4 py-2 text-xs whitespace-pre-wrap text-muted`} data-testid="passive-notice-original"><AgentBody text={text} /></div>}
    </div>
  );
}

/** A note's open text: agents it names (「主人启动了成员 X（cutex.…）」, `@name`) open them (components/AgentLink). */
function AgentBody({ text }: { text: string }) {
  const hostId = useConvHost();
  return <AgentText text={text} hostId={hostId} renderText={(s) => <ScriptText text={s} />} />;
}

/** The words around {who} in a "message from" phrase (trimmed; either side may be empty). */
export function splitWho(text: string): [string, string] {
  const at = text.indexOf("{who}");
  if (at < 0) return [text.trim(), ""];
  return [text.slice(0, at).trim(), text.slice(at + 5).trim()];
}
