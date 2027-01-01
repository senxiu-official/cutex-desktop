// The open agent's notices that wait for the owner, at the start of the status row above the composer
// (owner report 2026-10-18: the sidebar said 「等Master回复」 but the card sat many turns up and the
// 需要你 strip leaves the open agent out, so there was nothing to answer). One line: a dot, 等你回复 /
// 需要你, the first line of the notice and its age.
// Click (owner 2026-12-08: jumping to an old notice paged history in for a long time) = the notice opens in a panel
// over the timeline, without moving it: its label, age, full text and what can be done here — the reply box
// (components/OwnerReplyBox) for a notice that takes a reply, 批准一次 / 不批准 for a stopped command, 知道了 for a
// message (the card's own actions, components/ownerNoteActs). 「+N」 lists the others and opens the chosen one in
// the same panel; 回复 opens it too. A notice that takes a reply also offers 知道了 (unread) and 不回复 beside the reply
// box's controls, as its card does. A second click on the same notice or Esc closes it; it goes by itself once the
// notice is answered or decided elsewhere. 「跳到这条消息」 inside the panel is the only way to the card in the
// timeline (pages older history in when needed, lib/ownerNotifyStore focusOwnerNote). Which notices count is the
// sidebar's rule (lib/ownerNotify openAgentPendingNotes = isPending); an ordinary message to the agent does not
// answer them (cutex semantics unchanged).
import { useEffect, useMemo, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import type { OwnerNotification } from "@cutex-desktop/protocol";
import { useI18n } from "../i18n";
import { openMenuAbove, type MenuEntry } from "../lib/contextMenu";
import { canReply, noteFirstLine, openAgentPendingNotes, ownerNeedReason, pendingNoteLabel } from "../lib/ownerNotify";
import { focusOwnerNote, useHostOwnerNotes } from "../lib/ownerNotifyStore";
import { useTrackOverlay } from "../lib/openOverlays";
import { chipTone } from "../lib/statusChips";
import { formatAbsolute, formatWhen, useClock } from "../lib/time";
import { ClampBox } from "./ClampBox";
import { Markdown } from "./Markdown";
import { AgentMarkdownScope } from "./AgentMarkdownScope";
import { OwnerReplyBox } from "./OwnerReplyBox";
import { useOwnerNoteAct, useSafetyDecision } from "./ownerNoteActs";
import { useUserLayoutToggle } from "../lib/userLayoutToggle";
import { isImeComposing } from "../lib/ime";
import { useOwnerWindow } from "../lib/ownerContext";

const createdOf = (n: OwnerNotification) => Date.parse(n.createdAt) / 1000;
/** The card's muted secondary action (OwnerNotifyCard 不回复). */
const QUIET_BUTTON = "press flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-50";
const BUTTON = "press flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs hover:bg-surface-2 disabled:opacity-50";

export function PendingOwnerNotes({ sessionId, hostId }: { sessionId: string; hostId: string }) {
  const { t, locale } = useI18n();
  const userToggle = useUserLayoutToggle();
  const now = useClock();
  const win = useOwnerWindow();
  const byId = useHostOwnerNotes(hostId);
  const notes = useMemo(() => openAgentPendingNotes(byId, sessionId), [byId, sessionId]);
  const [openId, setOpenId] = useState<string | null>(null);
  const shown = openId ? (notes.find((n) => n.notificationId === openId) ?? null) : null;
  // Answered / dismissed / decided elsewhere meanwhile (the card, the phone): the panel goes.
  useEffect(() => {
    if (openId && !shown) setOpenId(null);
  }, [openId, shown]);
  useTrackOverlay(!!shown);
  // Esc closes the panel (composer Esc does not interrupt the turn while it is open: useTrackOverlay).
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isImeComposing(e)) userToggle(() => setOpenId(null));
    };
    win.document.addEventListener("keydown", onKey);
    return () => win.document.removeEventListener("keydown", onKey);
  }, [shown, userToggle, win]);
  if (notes.length === 0) return null;

  const first = notes[0]!;
  const labelOf = (n: OwnerNotification) => t(pendingNoteLabel(n) === "awaitsReply" ? "ownerNotify.pending.awaitsReply" : "ownerNotify.pending.needsYou");
  const ageOf = (n: OwnerNotification) => (Number.isFinite(createdOf(n)) ? formatWhen(createdOf(n), now, locale) : "");
  const whenOf = (n: OwnerNotification) => (Number.isFinite(createdOf(n)) ? formatAbsolute(createdOf(n)) : "");
  /** Opens `n` in the panel, or closes the panel when it already shows `n`. */
  const toggle = (n: OwnerNotification) => userToggle(() => setOpenId(shown?.notificationId === n.notificationId ? null : n.notificationId));
  // lib/statusChips colour budget: a stopped command is tinted, a message / reply is a quiet dot + text.
  const tone = chipTone("needsYou", { count: 1, reasons: [ownerNeedReason(first)], askIds: [] });
  const others: MenuEntry[] = notes.map((n) => ({
    label: `${labelOf(n)} · ${noteFirstLine(n.text, 60)}`,
    hint: ageOf(n),
    title: t("ownerNotify.pending.expand"),
    onSelect: () => toggle(n),
  }));

  return (
    <div data-pending-owner-notes="" data-chip-tone={tone} className="flex max-w-full grow items-center gap-1.5 text-xs">
      <button
        data-pending-line=""
        onClick={() => toggle(first)}
        aria-expanded={shown?.notificationId === first.notificationId}
        title={`${t("ownerNotify.pending.expand")}\n${whenOf(first)}`}
        className="flex grow items-center gap-1.5 py-1 text-muted hover:text-foreground"
      >
        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${tone === "urgent" ? "bg-danger" : "bg-warn"}`} />
        <span className={`shrink-0 whitespace-nowrap font-medium ${tone === "urgent" ? "text-warn-text" : "text-foreground"}`}>{labelOf(first)}</span>
        <span className="w-0 min-w-[3em] grow truncate text-start">{noteFirstLine(first.text)}</span>
        <span className="shrink-0 whitespace-nowrap text-subtle tabular-nums">· {ageOf(first)}</span>
      </button>
      {notes.length > 1 && (
        <button
          data-pending-more=""
          aria-haspopup="menu"
          aria-label={t("ownerNotify.pending.more", { n: notes.length - 1 })}
          data-tip={t("ownerNotify.pending.more", { n: notes.length - 1 })}
          onClick={(e) => openMenuAbove(e.currentTarget, others, { minWidth: 280 })}
          className="shrink-0 rounded-full border border-border px-1.5 text-caption/[inherit] text-muted tabular-nums hover:bg-hover hover:text-foreground"
        >
          +{notes.length - 1}
        </button>
      )}
      {canReply(first) && (
        <button
          data-pending-reply=""
          onClick={() => toggle(first)}
          aria-expanded={shown?.notificationId === first.notificationId}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-accent hover:bg-hover"
        >
          {shown?.notificationId === first.notificationId ? <Icon name="expand" /> : <Icon name="collapsed" />}
          {t("ownerNotify.reply")}
        </button>
      )}
      {shown && (
        <div data-pending-reply-panel="" data-pending-note={shown.notificationId} data-popover="" className="float absolute bottom-full left-6 z-[160] mb-1 w-[34rem] max-w-[calc(100%-3rem)] p-2.5 text-sm">
          <div className="mb-1 flex items-center gap-1.5 text-xs">
            <span className="font-medium text-foreground">{labelOf(shown)}</span>
            <span className="text-subtle" title={whenOf(shown) || undefined}>· {ageOf(shown)}</span>
            <button
              data-pending-jump=""
              onClick={() => focusOwnerNote(sessionId, shown.notificationId, hostId)}
              title={t("ownerNotify.pending.jumpHint")}
              className="ml-auto text-accent hover:underline"
            >
              {t("ownerNotify.pending.jump")}
            </button>
            <button
              data-pending-close=""
              onClick={() => userToggle(() => setOpenId(null))}
              aria-label={t("common.close")}
              title={t("common.close")}
              className="rounded p-0.5 text-subtle hover:bg-hover hover:text-foreground"
            >
              <Icon name="close" size="xs" />
            </button>
          </div>
          <PanelBody key={shown.notificationId} record={shown} hostId={hostId} onClosed={(sent) => (sent ? setOpenId(null) : userToggle(() => setOpenId(null)))} />
        </div>
      )}
    </div>
  );
}

/** The notice's full text and what the owner can do with it here (the same actions as its card). */
function PanelBody({ record: r, hostId, onClosed }: { record: OwnerNotification; hostId: string; onClosed(sent: boolean): void }) {
  if (r.safetyBlock) return <SafetyBody record={r} hostId={hostId} />;
  return (
    <>
      <ClampBox lines={5} resetKey={r.notificationId} className="mb-2 text-ui/[inherit] text-muted">
        <AgentMarkdownScope paneId={`notice:${hostId}:${r.notificationId}`} hostId={hostId} sessionId={r.agentId}><Markdown text={r.text} /></AgentMarkdownScope>
      </ClampBox>
      {canReply(r) ? <ReplyActions record={r} hostId={hostId} onClosed={onClosed} /> : <MessageActions record={r} hostId={hostId} />}
    </>
  );
}

/**
 * A notice that takes a reply: the reply box, with the card's other actions beside its controls (owner 2026-12-09:
 * 不回复 needed a jump to the card) — 知道了 while still unread, 不回复 while open; both wait while a reply is sending
 * and 发送 waits for them. 不回复 done = the notice is closed: the panel goes, as after a reply.
 */
function ReplyActions({ record: r, hostId, onClosed }: { record: OwnerNotification; hostId: string; onClosed(sent: boolean): void }) {
  const { t } = useI18n();
  const { busy, act } = useOwnerNoteAct(r, hostId);
  const [sending, setSending] = useState(false);
  const locked = !!busy || sending;
  const actions = (
    <div data-pending-actions="" className="flex items-center gap-1">
      {r.state === "open" && (
        <button data-pending-ack="" onClick={() => void act("ack")} disabled={locked} className={QUIET_BUTTON}>
          <Icon name="checked" size="xs" />
          {t("ownerNotify.ack")}
        </button>
      )}
      <button
        data-pending-dismiss=""
        onClick={() => void act("dismiss").then((ok) => ok && onClosed(true))}
        disabled={locked}
        title={t("ownerNotify.dismissHint")}
        className={QUIET_BUTTON}
      >
        <Icon name="close" size="xs" />
        {t("ownerNotify.dismiss")}
      </button>
    </div>
  );
  return <OwnerReplyBox record={r} hostId={hostId} onClose={onClosed} onBusy={setSending} actions={actions} locked={!!busy} />;
}

function MessageActions({ record, hostId }: { record: OwnerNotification; hostId: string }) {
  const { t } = useI18n();
  const { busy, act } = useOwnerNoteAct(record, hostId);
  return (
    <div data-pending-actions="" className="flex flex-wrap items-center gap-1.5">
      {record.state === "open" && (
        <button data-pending-ack="" onClick={() => void act("ack")} disabled={!!busy} className={BUTTON}>
          <Icon name="checked" size="xs" />
          {t("ownerNotify.ack")}
        </button>
      )}
    </div>
  );
}

function SafetyBody({ record: r, hostId }: { record: OwnerNotification; hostId: string }) {
  const { t } = useI18n();
  const { busy, decide, noticeWarning } = useSafetyDecision(r, hostId);
  const block = r.safetyBlock!;
  return (
    <>
      <div className="text-ui/[inherit]">{t("safetyBlock.lead", { tool: block.toolName })}</div>
      <ClampBox lines={5} resetKey={block.blockId} className="mt-1.5">
        <pre data-safety-command="" className="font-mono whitespace-pre-wrap break-all rounded-lg bg-surface-2/70 px-2.5 py-1.5 text-ui/[inherit] text-foreground">
          {block.command}
        </pre>
      </ClampBox>
      {block.reason && (
        <div className="mt-1.5 text-ui/[inherit] text-muted">
          <span className="text-subtle">{t("safetyBlock.reason")}</span> <span className="break-words">{block.reason}</span>
        </div>
      )}
      {noticeWarning && (
        <div role="alert" data-safety-warning="" className="mt-1 text-meta/[inherit] text-warn">
          {noticeWarning}
        </div>
      )}
      <div data-pending-actions="" className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          data-pending-grant=""
          onClick={() => void decide("grant")}
          disabled={!!busy}
          className="flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-xs text-on-accent hover:bg-accent/90 disabled:opacity-50"
        >
          <Icon name="checked" size="xs" />
          {busy === "grant" ? t("safetyBlock.granting") : t("safetyBlock.grant")}
        </button>
        <button onClick={() => void decide("dismiss")} disabled={!!busy} className={BUTTON}>
          <Icon name="close" size="xs" />
          {t("safetyBlock.dismiss")}
        </button>
      </div>
    </>
  );
}
