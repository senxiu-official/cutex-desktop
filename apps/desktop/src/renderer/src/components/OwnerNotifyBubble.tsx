// An owner_notify in a personal assistant's chat (owner 2026-12-09, delegation dbaf44 v2): a message from the assistant,
// not the timeline's card. A bubble on its side in its bubble skin (else the plain assistant bubble) with a small tag at
// the top — bell + 「提醒 · 告知」 / 「需要你」 / 「紧急」, 「等你回复」 when it asks for a reply — the text clamped with 展开,
// and under it a tiny grey state (已读 …) and the actions as text buttons: on hover / focus, always while it still waits
// for the owner. The time follows the chat's time rule (on hover with the state; exact time in the tooltip). The same
// actions as the card (components/ownerNoteActs); an agent's timeline keeps the card (components/OwnerNotifyCard).
import { useMemo, useState } from "react";
import type { OwnerNotification } from "@cutex-desktop/protocol";
import { useI18n, type MessageKey } from "../i18n";
import { EVENT_ICONS } from "../lib/eventIcons";
import { ARMED_BUTTON, ARMED_FRAME, useArmed } from "../lib/armedConfirm";
import { canReply, isFinal, OWNER_NOTIFY_DELETE_FEATURE } from "../lib/ownerNotify";
import { ownerNotifyStateWord } from "../lib/ownerNotifyStateLabel";
import { unknownNotifyCodes } from "../../../shared/ownerNotify";
import { withCode } from "../lib/unknownCode";
import { chatExactAt, chatLabelAt, useChatTimeOptions } from "../lib/chatTimes";
import { convFeaturesOf, useConvScope } from "../lib/conversationScope";
import { usePa } from "../lib/personalAssistantStore";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { useApp } from "../store";
import { useOwnerNoteAct } from "./ownerNoteActs";
import { SkinnedBubble } from "./SkinnedBubble";
import { ClampBox } from "./ClampBox";
import { Markdown } from "./Markdown";
import { AgentMarkdownScope } from "./AgentMarkdownScope";
import { OwnerReplyBox } from "./OwnerReplyBox";
import { DelegationTag } from "./DelegationParts";
import { openDelegationDetail } from "../lib/delegationOpen";
import { knownOr } from "../lib/unknownCode";
import { useConvHost } from "../lib/conversationScope";

/** The tag's words and its colour (statusChips budget: only 需要你 and 紧急 get a subtle accent). */
const LEVEL: Record<OwnerNotification["level"], { key: MessageKey; tone: string }> = {
  info: { key: "ownerNotify.chat.level.info", tone: "text-subtle" },
  attention: { key: "ownerNotify.level.attention", tone: "text-warn-text" },
  urgent: { key: "ownerNotify.level.urgent", tone: "text-danger" },
};
const TEXT_BUTTON = "press rounded px-1 py-0.5 text-caption text-subtle hover:bg-surface-2 hover:text-foreground disabled:opacity-50";

export function OwnerNotifyBubble({ record: r, sessionId, hostId }: { record: OwnerNotification; sessionId: string; hostId: string }) {
  const { t } = useI18n();
  const options = useChatTimeOptions();
  const userToggle = useUserLayoutToggle();
  const conv = useConvScope();
  const deletable = useApp((s) => convFeaturesOf(conv, s).has(OWNER_NOTIFY_DELETE_FEATURE));
  const assistantId = usePa((s) => s.byHost[hostId]?.assistants.find((a) => a.sessionId === sessionId)?.id ?? null);
  const target = useMemo(() => (assistantId ? { hostId, sessionId, role: "assistant" as const, userId: null, assistantId } : null), [hostId, sessionId, assistantId]);
  const [replying, setReplying] = useState(false);
  const { busy, setBusy, act } = useOwnerNoteAct(r, hostId);
  const [deleteArmed, setDeleteArmed] = useArmed(r.state);
  const unknown = unknownNotifyCodes(r);
  const level = LEVEL[r.level] ?? { key: "ownerNotify.level.other" as MessageKey, tone: "text-subtle" };
  const levelWords = unknown?.level !== undefined ? withCode(t, t("ownerNotify.level.other"), unknown.level) : t(level.key);
  const open = !isFinal(r.state);
  const waiting = r.state === "open";
  const replyable = canReply(r);
  const created = Date.parse(r.createdAt) / 1000;
  const time = Number.isFinite(created) ? chatLabelAt(created, options) : null;
  const word = ownerNotifyStateWord(r);
  const stateWords = unknown?.state !== undefined ? withCode(t, t("ownerNotify.state.other"), unknown.state)
    : word === "awaitingReply" ? t("ownerNotify.state.awaitingReply") : knownOr(t, "ownerNotify.state", r.state, "ownerNotify.state.other");
  const Bell = EVENT_ICONS[r.level === "urgent" ? "ownerNoticeUrgent" : "ownerNotice"];
  const actions = (open && !replying) || deletable;
  const host = useConvHost();
  // Sent quieter than asked / muted (the card's note; owner only).
  const note = r.muted ? t("ownerNotify.mutedNote")
    : r.downgraded ? t(r.downgraded.reason === "rateLimit" ? "ownerNotify.downgradedRate" : "ownerNotify.downgradedUrgent", { from: knownOr(t, "ownerNotify.level", r.downgraded.from, "ownerNotify.level.other"), to: levelWords }) : null;
  return (
    <div className="group/note my-2 flex flex-col items-start gap-0.5" data-owner-note={r.notificationId} data-owner-note-host={hostId} data-note-look="bubble" data-note-level={r.level} tabIndex={-1}>
      <SkinnedBubble target={target} title={Number.isFinite(created) ? chatExactAt(created, options) : undefined}
        className={`w-fit min-w-0 max-w-[88%] rounded-2xl rounded-tl-md border bg-surface px-3.5 py-2 ${deleteArmed ? ARMED_FRAME : "border-border"}`}
        skinnedClassName="w-fit min-w-0 max-w-[88%]">
        <div className={`mb-1 flex items-center gap-1 text-caption ${level.tone}`} data-note-tag="">
          <Bell size={12} aria-hidden className="shrink-0" />
          <span>{levelWords}</span>
          {r.needsReply && open && <span>· {t("ownerNotify.chat.awaitingReply")}</span>}
        </div>
        <ClampBox lines={12} resetKey={r.notificationId} className="text-[length:var(--chat-font-size,14px)] leading-relaxed">
          <AgentMarkdownScope paneId={`notice:${hostId}:${r.notificationId}`} hostId={hostId} sessionId={sessionId}><Markdown text={r.text} /></AgentMarkdownScope>
        </ClampBox>
        {(r.delegation || r.job) && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-caption text-muted">
            {r.delegation && <span className="flex items-center gap-1">{t("ownerNotify.aboutDelegation")}<DelegationTag askId={r.delegation} onJump={() => openDelegationDetail(host, r.delegation!)} /></span>}
            {r.job && <span className="flex items-center gap-1">{t("ownerNotify.aboutJob")}<span className="font-mono break-all">{r.job}</span></span>}
          </div>
        )}
        {note && <div className="mt-1 text-caption text-subtle">{note}</div>}
        {r.reply && (
          <div className="mt-1.5 border-t border-border pt-1.5 text-sm text-muted">
            <div className="text-caption text-subtle">{t("ownerNotify.yourReply")}</div>
            <ClampBox lines={6} resetKey={r.notificationId} className="selectable whitespace-pre-wrap">{r.reply.text}</ClampBox>
          </div>
        )}
      </SkinnedBubble>
      {replyable && replying && (
        <div className="w-full max-w-[88%]">
          <OwnerReplyBox record={r} hostId={hostId} onClose={(sent) => sent ? setReplying(false) : userToggle(() => setReplying(false))} onBusy={(b) => setBusy(b ? "reply" : null)} />
        </div>
      )}
      <div className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-1.5 pl-1 text-caption text-subtle" data-note-under="">
        {!waiting && <span data-note-state="">{stateWords}</span>}
        {deleteArmed ? (
          <>
            <span className="text-danger">{t("ownerNotify.deleteArmed")}</span>
            <button className={ARMED_BUTTON} disabled={!!busy} onClick={() => { setDeleteArmed(false); void act("delete"); }}>{t("ownerNotify.delete")}</button>
          </>
        ) : actions && (
          <span data-note-actions="" className={`flex items-center gap-0.5 ${waiting ? "" : "opacity-0 transition-opacity group-hover/note:opacity-100 group-focus-within/note:opacity-100"}`}>
            {replyable && !replying && <button data-note-reply="" onClick={() => userToggle(() => setReplying(true))} disabled={!!busy} className={TEXT_BUTTON}>{t("ownerNotify.reply")}</button>}
            {r.needsReply && open && !replying && <button onClick={() => void act("dismiss")} disabled={!!busy} title={t("ownerNotify.dismissHint")} className={TEXT_BUTTON}>{t("ownerNotify.dismiss")}</button>}
            {waiting && !replying && <button onClick={() => void act("ack")} disabled={!!busy} className={TEXT_BUTTON}>{t("ownerNotify.ack")}</button>}
            {deletable && !replying && <button onClick={() => setDeleteArmed(true)} disabled={!!busy} title={t("ownerNotify.deleteHint")} className={`${TEXT_BUTTON} hover:text-danger`}>{t("ownerNotify.delete")}</button>}
          </span>
        )}
        {/* The time last: shown with the actions on hover, so the state and the buttons never move. */}
        {time && <span className="tabular-nums opacity-0 transition-opacity group-hover/note:opacity-100 group-focus-within/note:opacity-100" data-note-time="">{time}</span>}
      </div>
    </div>
  );
}
