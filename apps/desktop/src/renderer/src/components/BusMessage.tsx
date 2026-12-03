// Core fallback for all external messages, including unknown or unavailable module schemas.
import type { AgentRuntime } from "../lib/agentFeatures";
import { MessageSettlementControl } from "./MessageSettlementControl";
import { useAgentMessage } from "../lib/agentMessageStore";
import { useConvHost } from "../lib/conversationScope";
import { lazy, Suspense, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { EVENT_ICONS } from "../lib/eventIcons";
import { useI18n, type MessageKey } from "../i18n";
import { useApp } from "../store";
import { convFeaturesOf, useConvScope } from "../lib/conversationScope";
import { useUiPrefs } from "../lib/prefs";
import { AGENT_MESSAGES_V2, deliveryKindOf, stripLegacyPrefix, type AgentEnvelope, type DeliveryKind } from "../lib/legacyDelivery/agentMessages";
import { senderLabel, systemSender } from "../lib/systemSenders";
import { useSenderName, viewRow } from "../lib/viewHost";
import { SenderAvatar } from "./SystemAvatar";
import { useWakeHint } from "../lib/wakeBusyWaitView";
import { EnvelopeBadges, KindTag, SentStatus } from "./AgentMessageParts";
import { ScriptText } from "./ScriptText";
import { Tag } from "./Tag";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { MESSAGE_BUBBLE_WIDTH } from "../lib/bubbleStyle";
import { routingApprovalAlarm } from "../lib/alarmText";
// Loaded with the first routing alarm: it reads approvals through lib/routingReviews.
const RoutingApprovalAlarm = lazy(() => import("./RoutingApprovalAlarm").then((m) => ({ default: m.RoutingApprovalAlarm })));

/**
 * Agent-bus message. Compact (default): one line — the peer's avatar, ↙ 来自 / ↗ 发给 + name, delivery
 * tag and a one-line preview — expanding to the full bubble. Full mode always shows the bubble.
 * With agent-messages-v2 the tag is 留言 / 唤醒 (`kind`, else mapped from the wire mode), a sent
 * row gets its live status (`messageId`) and a received one its envelope facts. The 唤醒 tooltip says
 * what a wake does to a busy recipient on this host (cutex wake-busy-wait), by `recipientRuntime`
 * (the viewed agent for a received row, the addressee for a sent one).
 */
export function BusMessage(props: Parameters<typeof BusMessageRow>[0]) {
  // A routing-approval alarm reads as its own compact row; parse failures stay the ordinary message.
  const alarm = props.direction === "in" ? routingApprovalAlarm(props.text) : null;
  return alarm ? <Suspense fallback={<BusMessageRow {...props} />}><RoutingApprovalAlarm alarm={alarm} onContextMenu={props.onContextMenu} /></Suspense> : <BusMessageRow {...props} />;
}

function BusMessageRow({ direction, name: rawName, mode, text: raw, preview = null, onContextMenu, kind = null, downgraded = false, messageId = null, envelope = null, senderId = null, sourceKind = null, recipientId = null, recipientRuntime = "codex", recipientFeatures = null }: { direction: "in" | "out"; name: string; mode: string | null; text: string; /** Sent only: the one-line text when it differs from the body (the agent's own words, lib/sentToolPairs); opened, the row shows the whole body. */ preview?: string | null; onContextMenu: React.MouseEventHandler; kind?: DeliveryKind | null; downgraded?: boolean; messageId?: string | null; envelope?: AgentEnvelope | null; /** Received only: the sender id / source kind, so cutex services show as 委托系统 / Cutex 系统 (lib/systemSenders). */ senderId?: string | null; sourceKind?: string | null; /** Sent only: the addressee's id, so 发给 shows its avatar (owner 2026-11-01: it drew a round letter on a fill). */ recipientId?: string | null; /** The runtime of the agent the message went to and its adapter feature map (lib/wakeCountdown readsEarly). */ recipientRuntime?: AgentRuntime; recipientFeatures?: Readonly<Record<string, unknown>> | null }) {
  const { t } = useI18n();
  const userToggle = useUserLayoutToggle();
  const conv = useConvScope();
  const v2 = useApp((s) => convFeaturesOf(conv, s).has(AGENT_MESSAGES_V2));
  // History from before v2: drop the exact default `[message from X] ` prefix (contract §6.6).
  const text = v2 && direction === "in" && !envelope ? stripLegacyPrefix(raw, rawName) : raw;
  const { agentMessages } = useUiPrefs();
  const [open, setOpen] = useState(agentMessages === "full");
  const incoming = direction === "in";
  const id = incoming ? senderId : recipientId;
  const sender = useSenderName(incoming ? id : null, rawName);
  const name = incoming ? senderLabel(t, id, sourceKind, sender.name) : rawName;
  // The other agent opens from its name (an agent reference, components/Parties): only one this host's sidebar holds.
  const convHost = useConvHost();
  const linkHost = useApp((s) => (id && !systemSender(id, incoming ? sourceKind : null) && viewRow(s, convHost, id) ? convHost : null));
  const openAgent = useApp((s) => s.openAgent);
  const openOther = () => void (id && linkHost && openAgent(id, linkHost));
  // The kind is the icon (留言, a remote agent's message); 来自 / 发给 says the direction (lib/eventIcons).
  const Icon = EVENT_ICONS.message;
  const shownKind = kind ?? deliveryKindOf(null, mode);
  const wakeHint = useWakeHint(v2 && shownKind === "wake", recipientRuntime, recipientFeatures);
  return (
    <div className="group/msg my-0.5 min-w-0 max-w-full" onContextMenu={onContextMenu} data-bus-row="">
      {/* One line per message, the same rhythm as the tool rows under it (WorkGroup / TaskRows: my-0.5, text-xs, 16px
          avatar; owner 2026-12-03 「为啥这些间距都不一样」). */}
      <button onClick={() => userToggle(() => setOpen(!open))} className="flex w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md text-left text-xs text-muted hover:text-foreground">
        <span role="img" aria-label={t("agentMsg.kind.note")} title={t("agentMsg.kind.noteHint")} className="flex shrink-0"><Icon size={13} className="text-subtle" aria-hidden data-event-icon="message" /></span>
        <span className="shrink-0">{t(incoming ? "conversation.from" : "conversation.to")}</span>
        <SenderAvatar id={id} sourceKind={incoming ? sourceKind : null} name={name} size={16} agent />
        <span data-testid="bus-message-name" className={`min-w-0 max-w-[16em] shrink-0 truncate whitespace-nowrap font-semibold text-foreground${linkHost ? " cursor-pointer hover:underline" : ""}`} title={[sender.real ?? name, linkHost ? id : null].filter(Boolean).join("\n")}
          {...(linkHost ? { role: "link", tabIndex: 0, onClick: (e: React.MouseEvent) => (e.stopPropagation(), openOther()), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); openOther(); } } } : {})}>{name}</span>
        {v2 ? <KindTag kind={shownKind} downgraded={downgraded || !!envelope?.downgraded} wakeHint={wakeHint} /> : <DeliveryTag mode={mode} />}
        {v2 && envelope && <EnvelopeBadges envelope={envelope} reveal={open ? "" : "hidden group-hover/msg:inline group-focus-within/msg:inline"} />}
        {v2 && !incoming && messageId && <SentStatus messageId={messageId} />}
        {!open && <span data-testid="bus-message-preview" className="min-w-0 flex-1 truncate text-subtle"><ScriptText text={(preview ?? text).replace(/\s+/g, " ")} /></span>}
        {open ? <ChevronDown size={13} className="ml-auto shrink-0" /> : <ChevronRight size={13} className="ml-auto shrink-0" />}
      </button>
      {messageId && <CardSettlement messageId={messageId} />}
      {open && (
        <div className={`selectable message-body font-chat-context mt-1 ml-6 ${MESSAGE_BUBBLE_WIDTH} rounded-2xl px-4 py-2 text-sm whitespace-pre-wrap ${incoming ? "bg-peer" : "border border-dashed border-border text-muted"}`}><ScriptText text={text} /></div>
      )}
    </div>
  );
}

function CardSettlement({ messageId }: { messageId: string }) {
  const hostId = useConvHost();
  const record = useAgentMessage(messageId);
  return <MessageSettlementControl hostId={hostId} messageId={messageId} settlement={record?.settlement} sessionId={record?.to ?? record?.from ?? undefined} />;
}

function DeliveryTag({ mode }: { mode: string | null }) {
  const { t } = useI18n();
  if (!mode) return null;
  const key = `delivery.${mode}` as MessageKey;
  return <Tag>{t(key) === key ? mode : t(key)}</Tag>;
}
