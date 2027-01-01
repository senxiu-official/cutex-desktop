// An agent → owner message (owner-notify) in its sender's timeline: level, text, delegation / job
// references, the downgrade / mute note (owner only — the agent never learns how it was delivered),
// state, and for records still open 知道了 / 回复 (only when the agent asked for a reply; those also
// 不回复). Notices cutex wrote itself (origin system: delivery failures, reminders) are labelled as
// cutex notices about the agent and never offer 回复. 删除 (owner-notify-delete, click twice) removes
// the record everywhere. The record comes from lib/ownerNotifyStore by id, so a state change
// re-renders only this card.
// Quiet pass (owner 2026-10-14, lib/ownerNotify notePresentation): only a note that asks for a
// decision (unread 紧急, or waiting for a reply) is a tinted card; the rest is one row with a left
// rule, muted text and its actions shown on hover / keyboard focus.
// A 定期任务 that needs re-confirming (cutex r296 `systemKind: assistantTemplateNeedsReview` with `templateReview`)
// offers 打开定期任务: the assistant's 定期任务 tab on that task with 重新确认 ready. Older notices / hosts: text only.
// A 定期任务 run that could not be submitted (`assistantRecurringFailed` with `recurringHealth`) reads in the current
// language (components/RecurringFailedNotice). A cutex notice's older `中文 / English` text shows the current language's half.
// Long text (owner 2026-10-15): wraps everywhere (code blocks and paths too, never a sideways
// scrollbar) and is cut at a few lines with 「展开」 (components/ClampBox).
import { memo, useState } from "react";
import { ICONS } from "@cutex-desktop/ui-icons";
import { openPaSurface } from "../lib/paOpen";
import { EVENT_ICONS } from "../lib/eventIcons";
import { CalendarClock, Check, MessageSquareReply, Trash2, X } from "lucide-react";
import type { OwnerNotification } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../i18n";
import { contextMenu } from "../lib/contextMenu";
import { openDelegationDetail } from "../lib/delegationOpen";
import { focusDelegation } from "../lib/focusRequest";
import { ARMED_FRAME } from "../lib/armedConfirm";
import { ArmedButton } from "./ArmedButton";
import { btn, btnFace, btnShape } from "./Button";
import { canReply, isFinal, isSystemNotice, notePresentation, OWNER_NOTIFY_DELETE_FEATURE } from "../lib/ownerNotify";
import { useHostOwnerNotes } from "../lib/ownerNotifyStore";
import { useOwnerNoteAct } from "./ownerNoteActs";
import { ownerNotifyStateWord } from "../lib/ownerNotifyStateLabel";
import { openJobOutput } from "../lib/jobStore";
import { JOB_SERVICE_FEATURE } from "../lib/jobs";
import { formatAbsolute, formatWhen, useClock } from "../lib/time";
import { useApp } from "../store";
import { convFeaturesOf, convSidebarOf, useConvHost, useConvScope } from "../lib/conversationScope";
import { rowsOf } from "../lib/viewHost";
import { DelegationTag } from "./DelegationParts";
import { ClampBox } from "./ClampBox";
import { SafetyBlockCard } from "./SafetyBlockCard";
import { Markdown } from "./Markdown";
import { AgentMarkdownScope } from "./AgentMarkdownScope";
import { OwnerReplyBox } from "./OwnerReplyBox";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { SystemAvatar } from "./SystemAvatar";
import { Tag, type TagTone } from "./Tag";
import { EntityMention } from "./EntityIcon";
import { tNodes } from "../lib/textNodes";
import { services } from "../modules/app";
import { noticeTextFor, PA_RECURRING_FEATURE } from "../../../shared/personalAssistants";
import { RecurringFailedBody, recurringFailureOf } from "./RecurringFailedNotice";
import { TEMPLATE_REVIEW_KIND, unknownNotifyCodes } from "../../../shared/ownerNotify";
import { knownOr, withCode } from "../lib/unknownCode";
import { usePaChat } from "../lib/paChatContext";
import { OwnerNotifyBubble } from "./OwnerNotifyBubble";
import { artifactsQuotaNoticeText, isArtifactsQuotaNotice } from "../lib/artifactsQuotaNotice";
import { openStorageAt, STORAGE_ANCHOR } from "../lib/storageLinks";

const TONE: Record<OwnerNotification["level"], { frame: string; icon: string; tag: TagTone; dot: string }> = {
  info: { frame: "border-accent/30 bg-accent/5", icon: "text-accent", tag: "accent" as TagTone, dot: "bg-accent" },
  attention: { frame: "border-warn/40 bg-warn/5", icon: "text-warn", tag: "attention" as TagTone, dot: "bg-warn" },
  urgent: { frame: "border-danger/45 bg-danger/5", icon: "text-danger", tag: "danger" as TagTone, dot: "bg-danger" },
};
/** Card buttons (bordered) vs. the quiet row's (borderless, hover-revealed). */
/** The shared buttons (docs/ui/button.md, audit P1-12): small secondary on the card, small ghost on the quiet row. */
const CARD_BUTTON = btn({ size: "sm" });
const ROW_BUTTON = btn({ variant: "ghost", size: "sm" });

/**
 * `hostId`: the agent's host. Its notices are read from that host (the focus host's `byId`, another
 * connected host's `others` entry) and every action goes to it: an agent on another host than the focus
 * one (e.g. host-a's desktop showing a secondary agent) otherwise drew no card and its buttons asked the
 * focus host.
 */
// memo (perf §9): the timeline body re-renders on every streamed delta; the card only follows its record.
export const OwnerNotifyCard = memo(function OwnerNotifyCard({ notificationId, sessionId, hostId }: { notificationId: string; sessionId: string; hostId: string }) {
  const record = useHostOwnerNotes(hostId)[notificationId];
  const chat = usePaChat();
  if (!record) return null;
  // claude-safety-grants: a stopped command with 批准一次 / 不批准 instead of a message.
  if (record.safetyBlock) return <SafetyBlockCard record={record} block={record.safetyBlock} hostId={hostId} />;
  // A personal assistant's chat (owner 2026-12-09): its own message to the owner is a bubble on its side. cutex's notices
  // about it and a failed 定期任务 run keep the card.
  if (chat && !isSystemNotice(record) && !recurringFailureOf(record)) return <OwnerNotifyBubble record={record} sessionId={sessionId} hostId={hostId} />;
  return <Card record={record} sessionId={sessionId} hostId={hostId} />;
});

function Card({ record: r, sessionId, hostId }: { record: OwnerNotification; sessionId: string; hostId: string }) {
  const { t, locale } = useI18n();
  const userToggle = useUserLayoutToggle();
  const now = useClock();
  // The card is in the open agent's timeline: the delegation it names is on that agent's host.
  const host = useConvHost();
  const conv = useConvScope();
  const jobs = useApp((s) => convFeaturesOf(conv, s).has(JOB_SERVICE_FEATURE));
  const deletable = useApp((s) => convFeaturesOf(conv, s).has(OWNER_NOTIFY_DELETE_FEATURE));
  const review = r.systemKind === TEMPLATE_REVIEW_KIND ? r.templateReview : undefined;
  const recurring = useApp((s) => convFeaturesOf(conv, s).has(PA_RECURRING_FEATURE));
  const features = useApp((s) => convFeaturesOf(conv, s));
  const failure = recurringFailureOf(r);
  const openTemplate = review && recurring
    ? () => openPaSurface("main", { host: hostId, id: review.assistantId, tab: "templates", template: review.scheduleId, review: review.reason, reviewRevision: String(review.templateRevision) })
    : null;
  const system = isSystemNotice(r);
  const quotaFull = system && isArtifactsQuotaNotice(r);
  const agentName = useApp((s) =>
    system ? (rowsOf(s.sidebar, convSidebarOf(conv, s)).find((x) => x.cutexSessionId === r.agentId)?.displayName ?? r.agentName ?? r.agentId) : null,
  );
  const [replying, setReplying] = useState(false);
  const { busy, setBusy, act } = useOwnerNoteAct(r, hostId);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const tone = TONE[r.level];
  // A level / state a newer cutex sent that this app does not know: neutral look, the code on the card (shared/ownerNotify).
  const unknown = unknownNotifyCodes(r);
  const levelWords = unknown?.level !== undefined ? withCode(t, t("ownerNotify.level.other"), unknown.level) : t(`ownerNotify.level.${r.level}` as MessageKey);
  const stateWords = unknown?.state !== undefined ? withCode(t, t("ownerNotify.state.other"), unknown.state) : t(`ownerNotify.state.${r.state}` as MessageKey);
  const created = Date.parse(r.createdAt) / 1000;
  const open = !isFinal(r.state);
  const replyable = canReply(r);
  const Icon = EVENT_ICONS[r.level === "urgent" ? "ownerNoticeUrgent" : "ownerNotice"];
  const card = notePresentation(r) === "card";
  const button = card ? CARD_BUTTON : ROW_BUTTON;
  const quiet = ROW_BUTTON;

  const note = r.muted
    ? t("ownerNotify.mutedNote")
    : r.downgraded
      ? t(r.downgraded.reason === "rateLimit" ? "ownerNotify.downgradedRate" : "ownerNotify.downgradedUrgent", { from: knownOr(t, "ownerNotify.level", r.downgraded.from, "ownerNotify.level.other"), to: levelWords })
      : null;

  return (
    <div
      data-owner-note={r.notificationId}
      data-owner-note-host={hostId}
      data-origin={system ? "system" : "agent"}
      data-note-look={card ? "card" : "row"}
      tabIndex={-1}
      className={
        card
          ? `my-3 rounded-xl border outline-none px-3.5 py-2.5 transition-colors ${deleteArmed ? ARMED_FRAME : tone.frame}`
          : `group/note relative my-2 outline-none border-l-2 py-0.5 pl-3 transition-colors ${deleteArmed ? `rounded-r-lg pr-2 ${ARMED_FRAME}` : "border-border"}`
      }
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
        {system ? <SystemAvatar kind="cutex" size={card ? 16 : 14} /> : <Icon size={card ? 14 : 13} className={`shrink-0 ${card ? tone.icon : "text-subtle"}`} />}
        <span className={card ? "font-medium text-foreground" : "text-muted"}>{t(system ? "system.cutex" : "ownerNotify.toYou")}</span>
        {system && <span className="min-w-0 truncate text-muted">{tNodes(t, "ownerNotify.aboutAgent", { name: <EntityMention entity={{ kind: "agent", id: r.agentId, name: agentName ?? r.agentId }}>{agentName ?? r.agentId}</EntityMention> })}</span>}
        {card ? (
          <Tag tone={tone.tag}>{levelWords}</Tag>
        ) : (
          <span className="text-subtle">· {levelWords}</span>
        )}
        {r.needsReply && open && <Tag tone="attention">{t("ownerNotify.needsReply")}</Tag>}
        <span className="text-subtle" title={Number.isFinite(created) ? formatAbsolute(created) : undefined}>
          · {Number.isFinite(created) ? formatWhen(created, now, locale) : ""}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1 text-subtle">
          {/* A quiet row still says it is unread: a small dot in the level's colour. */}
          {!card && r.state === "open" && <span aria-hidden className={`size-1.5 rounded-full ${tone.dot}`} />}
          {ownerNotifyStateWord(r) === "awaitingReply" ? <span data-tip={t("ownerNotify.state.awaitingReplyHint")}>{t("ownerNotify.state.awaitingReply")}</span> : stateWords}
        </span>
      </div>
      {failure ? (
        <RecurringFailedBody record={r} health={failure} hostId={hostId} assistantName={agentName ?? r.agentName ?? r.agentId} features={features} card={card} />
      ) : (
        <ClampBox lines={card ? 12 : 4} resetKey={r.notificationId} className={card ? "mt-1.5 text-title/[inherit]" : "mt-0.5 text-ui/[inherit] text-muted"}>
          <AgentMarkdownScope paneId={`notice:${hostId}:${r.notificationId}`} hostId={hostId} sessionId={sessionId}><Markdown text={quotaFull ? artifactsQuotaNoticeText(r.text, t) : system ? noticeTextFor(r.text, locale) : r.text} /></AgentMarkdownScope>
        </ClampBox>
      )}
      {(r.delegation || r.job) && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          {r.delegation && (
            // #tag: the delegation's detail on the right side; 跳到委托卡片 on right click.
            <span className="flex items-center gap-1" onContextMenu={contextMenu(() => [{ label: t("delegation.jumpCard"), onSelect: () => focusDelegation(sessionId, r.delegation!, host) }])}>
              {t("ownerNotify.aboutDelegation")}
              <DelegationTag askId={r.delegation} onJump={() => openDelegationDetail(host, r.delegation!)} />
            </span>
          )}
          {r.job && (
            <span className="flex items-center gap-1">
              {t("ownerNotify.aboutJob")}
              {jobs ? (
                <button onClick={() => openJobOutput(r.job!)} className="press rounded font-mono text-caption/[inherit] break-all text-accent hover:underline">
                  {r.job}
                </button>
              ) : (
                <span className="font-mono text-caption/[inherit] break-all">{r.job}</span>
              )}
            </span>
          )}
        </div>
      )}
      {quotaFull && (
        <div className="mt-1.5">
          <button type="button" onClick={() => openStorageAt(STORAGE_ANCHOR.artifacts, hostId)} className={CARD_BUTTON} data-note-artifact-quota="">
            <ICONS.storage size={14} />
            {t("artifactsQuota.adjust")}
          </button>
        </div>
      )}
      {openTemplate && (
        <div className="mt-1.5">
          <button type="button" onClick={openTemplate} className={CARD_BUTTON} data-note-open-template={review!.scheduleId}>
            <CalendarClock size={14} />
            {t("personal-assistants.notice.openTemplate")}
          </button>
        </div>
      )}
      {note && <div className="mt-1.5 text-meta/[inherit] text-subtle">{note}</div>}
      {r.reply && (
        <div className="mt-2 flex gap-1.5 rounded-lg bg-surface-2/70 px-2.5 py-1.5 text-sm">
          <ICONS.answer size={14} className="mt-0.5 shrink-0 text-subtle" />
          <div className="min-w-0 flex-1">
            <div className="text-caption/[inherit] text-subtle">{t("ownerNotify.yourReply")}</div>
            <ClampBox lines={6} resetKey={r.notificationId} className="selectable whitespace-pre-wrap">
              {r.reply.text}
            </ClampBox>
          </div>
        </div>
      )}
      {replyable && replying && (
        <div className="mt-2">
          <OwnerReplyBox record={r} hostId={hostId} onClose={(sent) => sent ? setReplying(false) : userToggle(() => setReplying(false))} onBusy={(b) => setBusy(b ? "reply" : null)} />
        </div>
      )}
      {((open && !replying) || deletable) && (
        <div
          data-note-actions=""
          className={
            card
              ? // docs/ui/item-with-actions.md rule 1 (audit P1-12): the actions sit under the body at its right edge.
                "mt-2 flex flex-wrap items-center justify-end gap-1.5"
              : // Over the state word at the header's right end; shown on hover and on keyboard focus.
                "absolute top-0 right-0 flex items-center gap-0.5 rounded-md bg-background pl-1 opacity-0 transition-opacity group-hover/note:opacity-100 focus-within:opacity-100"
          }
        >
          {/* The shared click-twice button (components/ArmedButton): the card's frame follows its armed state. */}
          {deletable && !replying && (
            <ArmedButton shape={btnShape({ size: "sm" })} idle={btnFace({ variant: "ghost", danger: "hover" })} hint={t("ownerNotify.deleteArmed")} resetKey={r.state} disabled={!!busy}
              title={t("ownerNotify.deleteHint")} onArmedChange={setDeleteArmed} onConfirm={() => void act("delete")} testId="owner-note-delete">
              <Trash2 size={14} />
              {t("ownerNotify.delete")}
            </ArmedButton>
          )}
          {r.needsReply && open && !replying && (
            <button onClick={() => void act("dismiss")} disabled={!!busy} data-tip={t("ownerNotify.dismissHint")} className={quiet}>
              <X size={14} />
              {t("ownerNotify.dismiss")}
            </button>
          )}
          {open && !replying && r.state === "open" && (
            <button onClick={() => void act("ack")} disabled={!!busy} className={button}>
              <Check size={14} />
              {t("ownerNotify.ack")}
            </button>
          )}
          {replyable && !replying && (
            <button data-note-reply="" onClick={() => userToggle(() => setReplying(true))} disabled={!!busy} className={button}>
              <MessageSquareReply size={14} />
              {t("ownerNotify.reply")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
