// 待读留言 (agent-messages-v2): the queue tray section of messages other agents sent to this agent
// that it has not read in yet (lib/agentMessages pendingMessagesFor). A note is read at the agent's
// next step / next turn; a wake to a busy agent waits for the turn to end (cutex wake-busy-wait: a
// Codex agent waits at most agentBus.wakeBusyWaitSecs, then reads it at its next step; the row says
// which; a wake cutex already fixed to after the turn (system alarms) or to the next step says
// that instead, lib/agentMessages `timing`). A row leaves when it is read in (messageDelivered, or its external_event item shows up in
// the timeline). Failures seen live stay, marked 失败, until dismissed. 唤醒 (owner): start a turn on
// the idle agent so it reads its pending notes in. A note from an agent on another host (peers
// cross-host tell, `remote`) shows its `name@host` sender with a small 另一台主机 tag; on cutex older than
// 0.1.5 (no `remote`) the `ptell-` row's sender label gives both (lib/agentMessages peerSenderOf).
import { useCrossHost, usePeerHost } from "../lib/useCrossHost";
import type { AgentRuntime } from "../lib/agentFeatures";
import type { InputRecord } from "@cutex-desktop/protocol";
import { LedgerAdmissionRow } from "./AdmissionRows";
import { deliveryBusy } from "../lib/inputLedger/nextUp";
import { usesInputLedger } from "../lib/deliveryMode";
import { agentState, featuresOf } from "../store";
import { queueKeys } from "../lib/runtimeConnection";
import { useRuntimeProblem } from "../lib/runtimeConnectionContext";
import { pendingNoteRecords } from "../lib/inputLedger/selectors";
import { MessageSettlementControl } from "./MessageSettlementControl";
import { useState } from "react";
import { CancelSendButton } from "./CancelSendButton";
import { HiddenUndo } from "./HiddenUndo";
import { matchCancelable, useCancelableSends, type CancelSend } from "../lib/cancelSend";
import { hiddenKey, useHiddenRows, visibleRows } from "../lib/legacyDelivery/hiddenRows";
import { EVENT_ICONS } from "../lib/eventIcons";
import { useI18n } from "../i18n";
import { peerSenderOf, wakeableNotes, type AgentMessageRecord } from "../lib/legacyDelivery/agentMessages";
import { agentMessagesOn, useAgentMessagesOn } from "../lib/agentMessageStore";
import { useApp } from "../store";
import { convNotify, convSidebarOf, useConvScope, useConvViewHost } from "../lib/conversationScope";
import { rowsOf } from "../lib/viewHost";
import { MESSAGES_WAKE_METHOD } from "../../../shared/ipc";
import { senderLabel, systemSender } from "../lib/systemSenders";
import { SERVICE_CHANGE_SOURCE } from "@cutex-desktop/cutex-client/systemEvents";
import { useSystemInputDetails, useSystemInputLine } from "../lib/useSystemInputLine";
import { useKnownSelfAlarm } from "../lib/alarmCache";
import type { SystemInputTrust } from "../lib/systemInputLine";
import { SenderAvatar, SystemAvatar } from "./SystemAvatar";
import { PeerAvatar } from "./PeerAvatar";
import { inboundKind } from "../lib/inboundRows";
import { KindTag } from "./AgentMessageParts";
import { pendingWakeLabel, wakeHintOf, type PendingWakeLabel } from "../lib/wakeBusyWait";
import { useWakeBusyWait } from "../lib/wakeBusyWaitView";
import { Tag } from "./Tag";
import { useRowTime } from "../lib/queueRowTime";
import { hasNoteDiagnostics } from "../lib/inputLedger/noteDelivery";
import { diagnosticLines } from "../lib/inputLedger/noteDeliveryView";
import { RowAge, RowFullText } from "./RowFullText";
import { Icon } from "@cutex-desktop/ui-icons";

function wakeTexts(t: ReturnType<typeof useI18n>["t"], label: PendingWakeLabel): { text: string; hint?: string } {
  const hint = wakeHintOf(label);
  const hintText = hint.n === undefined ? t(hint.key) : t(hint.key, { n: hint.n });
  if (label.key === "busyWait") return { text: t("agentMsg.pending.busyWait", { n: label.secs }), hint: hintText };
  if (label.key === "nextStep") return { text: t("agentMsg.pending.nextStep"), hint: hintText };
  return { text: t("agentMsg.pending.afterTurn") };
}

/** The row's label: cutex's own timing when it decided already (alarms: after the turn), else the section's. */
function rowLabel(message: AgentMessageRecord, section: PendingWakeLabel): PendingWakeLabel {
  if (message.timing === "afterTurn") return { key: "afterTurn" };
  if (message.timing === "nextStep") return { key: "nextStep" };
  return section;
}

function MessageRow({ message, busy, label, cancel, ranSince, hostId }: { message: AgentMessageRecord; busy: boolean; label: PendingWakeLabel; cancel: CancelSend; ranSince: boolean; hostId: string }) {
  const { t } = useI18n();
  const problem = useRuntimeProblem();
  const wake = wakeTexts(t, rowLabel(message, label));
  const queueNote = problem && !message.settlement && message.state !== "failed" ? t(queueKeys[problem]) : null;
  const conv = useConvScope();
  const agentName = useApp((s) => rowsOf(s.sidebar, convSidebarOf(conv, s)).find((r) => r.cutexSessionId === message.from)?.displayName ?? message.senderName ?? message.from ?? "?");
  const peer = peerSenderOf(message);
  // peer-delivery-receipts-v1: the sending host by instance id (its current name here; the id when two share a name).
  const ch = useCrossHost(message, hostId);
  const peerHost = usePeerHost(ch?.peer.instanceId, ch?.peer.label ?? peer?.host ?? "");
  const name = peer ? peer.label : senderLabel(t, message.from, message.sourceKind, agentName);
  // The same layout as 历史 (lib/inboundRows): kind icon (留言 / 消息 / a system kind), avatar (cutex: the app logo), name.
  const system = peer ? null : systemSender(message.from, message.sourceKind);
  const rowKind = inboundKind(system, message.kind);
  // A cutex service notice (SERVICE_CHANGED) or another cutex body that is JSON with a `type`: one line in the owner's
  // language, its details in the full-text view, never the JSON (owner 2026-12-28).
  const alarm = system === "alarm" && message.sourceKind !== "agent";
  const selfAlarm = useKnownSelfAlarm(hostId, alarm ? message.to : null, message.messageId);
  const trust: SystemInputTrust = alarm && !selfAlarm ? "alarm"
    : system !== "cutex" ? null : message.from === SERVICE_CHANGE_SOURCE ? "service" : "system";
  const systemLine = useSystemInputLine(hostId);
  const systemDetails = useSystemInputDetails(hostId);
  const input = trust ? { text: message.body, complete: true, notice: null, trust } : null;
  const read = input ? systemLine(input) : null;
  const readFull = input && read !== null ? systemDetails(input) : null;
  const KindGlyph = EVENT_ICONS[rowKind.icon];
  const failed = message.state === "failed";
  // 取消发送: cutex still holds it (pending / stale_held); one already in the inbox has no button (cutex refuses it).
  const target = !failed ? matchCancelable(cancel.list, { fromId: message.from, from: message.senderName, text: message.body }) : null;
  // 清除: it lingers although the agent ran a turn since it was sent — hide it on this desktop only.
  const lingering = !message.settlement && !failed && !target && ranSince;
  // sentAt is in seconds (Agent Bus queuedAt / sentAt).
  const time = useRowTime(message.sentAt !== null ? message.sentAt * 1000 : null);
  // passive-note-diagnostics-v1: where the note is and what it waits for, under its time (hover and full-text view).
  const diagnosticsOn = useApp((s) => hasNoteDiagnostics(featuresOf(s, hostId)));
  const delivery = diagnosticsOn && message.delivery && !failed ? diagnosticLines(t, message.delivery) : [];
  const exact = [time.exact, ...delivery].filter(Boolean).join("\n") || null;
  return (
    <div className="min-w-0">
      <div className={`flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-lg px-2 text-xs ${failed ? "bg-danger/5" : ""}`} data-testid="pending-message" data-state={message.state}>
        <span role="img" aria-label={t(rowKind.label)} title={t(rowKind.label)} className="flex w-3.5 shrink-0 justify-center text-accent"><KindGlyph size={14} aria-hidden data-event-icon={rowKind.icon} /></span>
        {system ? <SystemAvatar kind="cutex" size={16} /> : peer
          ? <PeerAvatar hostId={hostId} peerId={message.remote?.peerId} sessionId={message.remote?.senderId} name={name} />
          : <SenderAvatar id={message.from} sourceKind={message.sourceKind} name={name} size={16} />}
        <span className={`min-w-0 max-w-[16em] shrink-0 truncate whitespace-nowrap ${rowKind.quiet ? "font-medium text-muted" : "font-semibold"}`} data-tip={name} data-tip-overflow="" aria-label={t("inbound.from", { name })}>{name}</span>
        {peer && (
          <Tag title={peerHost?.ambiguous ? `${t("agentMsg.remoteHint", { host: peerHost.name })}\n${t("crossHost.instance", { id: peerHost.instanceId })}` : t("agentMsg.remoteHint", { host: peerHost?.name ?? peer.host })} data-testid="pending-message-remote" data-cross-host-peer={peerHost?.instanceId}>
            {t("agentMsg.remote")}
          </Tag>
        )}
        <KindTag kind={message.kind} wakeHint={queueNote ?? wake.hint} />
        <RowFullText full={readFull ?? message.body} exact={exact} className="flex-1 truncate text-subtle">{(read ?? message.body).replace(/\s+/g, " ")}</RowFullText>
        <RowAge age={time.age} exact={time.exact} />
        {message.settlement?.state === "outcome_unknown" ? <span className="text-warn-text">{t("agent-bus.settlement.unknown")}</span> : failed ? (
          <>
            <span className="flex shrink-0 items-center gap-1 text-caption/[inherit] text-danger" title={message.error ?? undefined}>
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-danger" />
              {t("agentMsg.state.failed")}
            </span>
            <button onClick={() => agentMessagesOn(hostId).getState().dismiss(message.messageId)} title={t("agentMsg.pending.dismiss")} className="shrink-0 rounded-md px-1.5 py-0.5 text-muted hover:text-danger">
              <Icon name="close" size="xs" />
            </button>
          </>
        ) : (
          queueNote ? <span className="min-w-0 truncate text-caption/[inherit] text-subtle" data-tip={queueNote}>{queueNote}</span>
            : message.kind === "wake" && busy && <span className="shrink-0 text-caption/[inherit] text-subtle">{wake.text}</span>
        )}
        {!message.settlement && target && <CancelSendButton onCancel={() => cancel.cancel(target)} />}
        {lingering && (
          <button onClick={() => useHiddenRows.getState().hide([hiddenKey("note", hostId, message.messageId)], `notes:${hostId}`)} title={t("hide.noteHint")} className="shrink-0 rounded-md px-1.5 py-0.5 text-caption/[inherit] text-muted hover:text-foreground" data-testid="clear-note">
            {t("hide.note")}
          </button>
        )}
      </div>
      <MessageSettlementControl hostId={hostId} messageId={message.messageId} settlement={message.settlement} sessionId={message.to ?? undefined} />
    </div>
  );
}

/** `runtime` / `features`: the agent's runtime and adapter feature map (lib/agentFeatures; lib/wakeCountdown readsEarly). */
function LegacyPendingMessagesSection({ sessionId, messages: all, busy, runtime = "codex", features = null, readSince = null }: { sessionId: string; messages: AgentMessageRecord[]; busy: boolean; runtime?: AgentRuntime; features?: Readonly<Record<string, unknown>> | null; readSince?: number | null }) {
  const { t } = useI18n();
  const [waking, setWaking] = useState(false);
  const conv = useConvScope();
  const hostId = useConvViewHost(sessionId);
  const hidden = useHiddenRows((s) => s.keys);
  const last = useHiddenRows((s) => s.last);
  const messages = visibleRows(all, (m) => hiddenKey("note", hostId, m.messageId), hidden);
  const cancel = useCancelableSends(hostId, sessionId, all.length > 0);
  const busyWait = useWakeBusyWait(messages.some((m) => m.kind === "wake"));
  const label = pendingWakeLabel(busyWait.supported, runtime, busyWait.wait, features);
  const notes = wakeableNotes(messages);
  const wake = async () => {
    setWaking(true);
    try {
      await useApp.getState().sessionAction(sessionId, MESSAGES_WAKE_METHOD, {}, hostId);
    } catch (e) {
      convNotify(conv, t("agentMsg.wakeFailed", { error: e instanceof Error ? e.message : String(e) }), "error");
    } finally {
      setWaking(false);
    }
  };
  return (
    <div data-testid="pending-messages">
      <div className="flex h-6 items-center gap-2 px-2 text-caption/[inherit] text-subtle">
        <span className="flex-1" title={t("agentMsg.pending.titleHint")}>
          {t("agentMsg.pending.title", { n: messages.length })}
        </span>
        {!busy && notes > 0 && (
          <button onClick={() => void wake()} disabled={waking} title={t("agentMsg.wakeHint")} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-foreground hover:text-accent disabled:opacity-50" data-testid="wake-notes">
            {t("agentMsg.wake")}
          </button>
        )}
      </div>
      {messages.map((m) => (
        <MessageRow key={m.messageId} message={m} busy={busy} label={label} cancel={cancel} hostId={hostId} ranSince={readSince !== null && m.sentAt !== null && m.state === "pending" && readSince > m.sentAt} />
      ))}
      {last?.scope === `notes:${hostId}` && <HiddenUndo scope={last.scope} n={last.keys.length} />}
    </div>
  );
}

export function PendingMessagesSection(props: React.ComponentProps<typeof LegacyPendingMessagesSection>) {
  const hostId = useConvViewHost(props.sessionId);
  const enabled = useApp(s => usesInputLedger([...featuresOf(s, hostId)]));
  return enabled ? <LedgerPendingFromStore sessionId={props.sessionId} hostId={hostId} /> : <LegacyPendingMessagesSection {...props} />;
}

function LedgerPendingFromStore({ sessionId, hostId }: { sessionId: string; hostId: string }) {
  const ledger = useApp(s => agentState(s.inputs, hostId, sessionId));
  return <LedgerPendingMessagesSection sessionId={sessionId} hostId={hostId} records={ledger ? pendingNoteRecords(ledger) : []} />;
}

/** Bus records supply only the body; their old state/visibility/receipt fields are never read. */
export function LedgerPendingMessagesSection({ records, sessionId, hostId }: { records: readonly InputRecord[]; sessionId: string; hostId: string }) {
  const { t } = useI18n();
  const byId = useAgentMessagesOn(hostId, s => s.byId);
  const delivery = useApp(s => agentState(s.inputs, hostId, sessionId)?.delivery);
  // 「现在读取」 is each note's registry button (state passiveNote), not a section control.
  void delivery;
  if (!records.length) return null;
  return <div data-testid="pending-messages" data-queue-section="">
    <div className="flex h-6 items-center gap-2 px-2 text-caption text-subtle">
      <span className="flex-1">{t("agentMsg.pending.title", { n: records.length })}</span>
    </div>
    {records.map(record => <LedgerAdmissionRow key={record.inputId} record={record} sessionId={sessionId} hostId={hostId} body={byId[record.inputId]?.body} />)}
  </div>;
}
