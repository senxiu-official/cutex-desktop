import { featuresOf, useApp } from "../../store";
import { DebugErrorDetails } from "../../components/DebugErrorDetails";
import { isImeComposing } from "../../lib/ime";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Markdown } from "../../components/Markdown";
import { AgentMarkdownScope } from "../../components/AgentMarkdownScope";
import { InteractionDock } from "../../components/InteractionDock";
import { useApprovalReach } from "../../lib/useApprovalReach";
import { ModelName } from "../../components/ModelName";
import { useI18n } from "../../i18n";
import type { TimelineEntry } from "../../lib/timeline";
import { toolDetail, toolOutput } from "../../lib/workGroups";
import { services } from "../app";
import { useModulePref, useModuleStatuses } from "../react";
import { SIDE_MESSAGE_LIMIT } from "../../../../shared/sideChat";
import { sideErrorText } from "./errors";
import { quoteLines, sideEntries, sideError, sideStopKind, splitQuoted, SUMMARY_PROMPT } from "./model";
import { closeSideChat, interruptSide, loadSide, respondSide, sendSide, setSideDraft, setSideQuote, sideKey, summarizeSide, useSides } from "./state";
import { useSourceTurn, useTurnLabel } from "./hooks";
import { reasoningText } from "../../lib/reasoning";
import { shortTime, turnRef } from "../../lib/refs";
import { btn } from "../../components/Button";
import { SelectionActions } from "../../components/SelectionActions";
import { Icon } from "@cutex-desktop/ui-icons";
import { carryBlock, sideAgentKey, useSideArchive } from "./archive";
import { SideCarryChip, SidePreviousChat } from "./SideArchiveView";
import { SideEntry } from "./SideEntry";

export { SideEntry } from "./SideEntry";

/** Self-contained Body: no selectedId, no container chrome, transient drafts live in module store. */
export function SideChatBody({ hostId: host, sessionId, chatId, revealed, visible, headerExtra }: { hostId: string; sessionId: string; chatId: string; revealed: number; visible: boolean;
  /** In the top line before the model: the card's 「之前的 (N)」 (SideArchiveView). */
  headerExtra?: ReactNode }) {
  const { t } = useI18n();
  const optionsV1 = useApp(s => featuresOf(s, host).has("user-input-options-v1"));
  // cutex answers a side chat's cards for full devices only: on a chat device they say so.
  const approvalReach = useApprovalReach(host, true);
  const view = useSides(s => s.views[sideKey(host, chatId)]);
  const [prompt] = useModulePref("side-chat", "summaryPrompt", SUMMARY_PROMPT);
  const [anchorMode] = useModulePref("side-chat", "summaryAnchor", "start");
  const notesActive = useModuleStatuses().get("notes")?.state.kind === "active";
  const entries = useMemo(() => view ? sideEntries(view.chat) : [], [view?.chat]);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (visible && revealed) input.current?.focus(); }, [visible, revealed, !!view]);
  const following = useRef(true);
  useEffect(() => { if (following.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }, [view?.chat.revision]);
  // A stop that answered but left the side chat running: the control turns into 结束 (the host had nothing to stop).
  const [stopTried, setStopTried] = useState<string | null>(null);
  const status = view?.chat.status, activeTurnId = view?.chat.activeTurnId ?? null;
  useEffect(() => { if (status !== "running") setStopTried(null); }, [status]);
  // The carried side chat as the archive has it now (it may drop it meanwhile, review 1d81cf45b P2-3).
  const carryChat = useSideArchive(s => view?.carry ? s.byAgent[sideAgentKey(host, sessionId)]?.find(a => a.chat.id === view.carry!.chatId)?.chat : undefined);
  const carryLength = useMemo(() => carryChat ? carryBlock(carryChat).length + 2 : 0, [carryChat]);
  if (!view) return <p className="p-4 text-sm text-muted">{t("side-chat.loading")}</p>;
  const { chat, summary } = view;
  const busy = chat.status === "running";
  const stopKind = sideStopKind(chat, stopTried !== null && stopTried === (activeTurnId ?? ""));
  const stop = async () => {
    if (stopKind === "end") { await closeSideChat(host, sessionId, chatId); return; }
    const turn = chat.activeTurnId ?? "";
    await interruptSide(host, chatId);
    const after = useSides.getState().views[sideKey(host, chatId)]?.chat;
    if (after?.status === "running" && (after.activeTurnId ?? "") === turn) setStopTried(turn);
  };
  const generating = !!summary && ["requesting", "generating", "saving"].includes(summary.status);
  const ready = (chat.status === "ready" || (!!view.pendingMessage && chat.status === "running")) && !view.sending && !generating;
  const canSummarize = ready || (chat.status === "running" && summary?.status === "failed" && !summary.turnId && !view.sending);
  const error = view.error ?? sideError(chat);
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col" onKeyDown={e => {
    if (e.key === "Escape" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && !isImeComposing(e) && !e.defaultPrevented && !e.repeat && busy && chat.pendingRequests.length === 0) {
      e.preventDefault();
      void stop();
    }
  }}>
    <div className="mx-auto flex w-full max-w-3xl min-w-0 items-center gap-2 px-4 py-2 text-xs text-subtle">
      <span className="min-w-0 truncate" data-tip={t("side-chat.temporaryHint")}>{t("side-chat.temporaryNote")}</span><span className="ml-auto" />{headerExtra}<ModelName id={chat.model} className="min-w-0 truncate" />
    </div>
    <div ref={scroller} onScroll={e => { const el = e.currentTarget; following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5">
        {view.previous && <SidePreviousChat hostId={host} sessionId={sessionId} chatId={chatId} previousId={view.previous} />}
        {chat.anchorTurnId && <SourceTurn hostId={host} sessionId={sessionId} turnId={chat.anchorTurnId} openedAt={chat.createdAt} />}
        {chat.truncated && <p className="text-xs text-muted">{t("side-chat.truncated")}</p>}
        {entries.length === 0 && <p className="py-8 text-center text-sm text-subtle">{t("side-chat.empty")}</p>}
        <AgentMarkdownScope paneId={`side-chat:${chatId}`} hostId={host} sessionId={sessionId} visible={visible}>{entries.map(entry => <SideEntry key={entry.id} entry={entry} />)}</AgentMarkdownScope>
        {(busy || chat.status === "opening") && <div className="flex items-center gap-2 text-xs text-subtle"><Icon name="loading" className="animate-spin" />{t(busy ? "side-chat.running" : "side-chat.loading")}</div>}
        {error && <div role="alert" data-error-source={view.error ? "request" : "runtime"} className="rounded-lg border border-danger/30 p-3 text-xs text-danger">{view.error ? sideErrorText(error, t) : t("side-chat.runtimeError", { message: sideErrorText(error, t) ?? error })}<button className="ml-3 underline" onClick={() => void loadSide(host, sessionId, chatId).catch(() => {})}>{t("side-chat.retry")}</button><DebugErrorDetails error={error} source={view.error ? "side-chat.request" : "side-chat.runtime"} /></div>}
        {chat.status === "stale" && <p className="text-sm text-muted">{t("side-chat.lost")}</p>}
        {chat.status === "closed" && <p className="text-sm text-muted">{t("side-chat.closed")}</p>}
        {summary?.status === "saved" && summary.noteId && <button className="self-start rounded-lg bg-accent/10 px-3 py-2 text-xs text-accent" onClick={() => void services.refs.open({ hostId: host, kind: "notes.note", key: summary.noteId!, title: summary.input?.title ?? t("side-chat.saved"), params: { noteId: summary.noteId! } })}>{t("side-chat.saved")}<Icon name="go" size="xs" inline className="ml-1" /></button>}
        {summary?.error && <p role="alert" className="text-xs text-danger">{summary.error === "no-summary" ? t("side-chat.noSummary") : summary.error === "note-too-long" ? t("side-chat.noteTooLong") : sideErrorText(summary.error, t)}</p>}
      </div>
    </div>
    <InteractionDock reach={approvalReach} optionsV1={optionsV1} draftScope={{ hostId: host, sessionId: JSON.stringify([sessionId, "side-chat", chat.id]), runtimeGeneration: chat.runtimeGeneration }} pending={chat.pendingRequests.map(r => ({ ...r, params: r.params ?? {} }))} onReply={(request, reply) => void respondSide(host, chatId, request.id, reply)} />
    <div className="mx-auto w-full max-w-3xl shrink-0 space-y-2 px-4 pb-4">
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={!notesActive || !canSummarize || !!view.pendingMessage || entries.length === 0} title={!notesActive ? t("side-chat.notesOff") : undefined} className={btn({ size: "sm" })} onClick={() => void summarizeSide(host, chatId, String(prompt), String(anchorMode))}>
          <Icon name="note" />{summary?.status === "saving" ? t("side-chat.saving") : generating ? t("side-chat.summarizing") : summary?.status === "failed" && summary.input ? t("side-chat.retrySave") : t("side-chat.summary")}
        </button>
        {stopKind && <button data-side-stop={stopKind} title={stopKind === "end" ? t("side-chat.endHint") : undefined} className="ml-auto flex items-center gap-1 rounded-md px-2 py-1 text-xs text-danger hover:bg-danger/10" onClick={() => void stop()}>{stopKind === "end" ? <Icon name="close" size="xs" /> : <Icon name="stop" size="xs" />}{t(stopKind === "end" ? "side-chat.end" : "side-chat.stop")}</button>}
      </div>
      <form className="rounded-2xl border border-border bg-surface px-3 py-2" onSubmit={e => { e.preventDefault(); if (!isImeComposing(e) && ready) void sendSide(host, chatId); }}>
        {view.carry && <SideCarryChip hostId={host} sessionId={sessionId} chatId={chatId} locked={!!view.pendingMessage} />}
        {view.quote && <QuoteChip hostId={host} sessionId={sessionId} chatId={chatId} locked={!!view.pendingMessage} />}
        <div className="flex items-end gap-2">
        <textarea ref={input} aria-label={t(view.quote ? "side-chat.annotatePlaceholder" : "side-chat.placeholder")} placeholder={t(view.quote ? "side-chat.annotatePlaceholder" : "side-chat.placeholder")} value={view.draft}
          maxLength={Math.max(0, SIDE_MESSAGE_LIMIT - (view.quote ? quoteLines(view.quote.text).length + 2 : 0) - carryLength)} rows={2} disabled={chat.status === "stale" || chat.status === "closed" || !!view.pendingMessage} className="max-h-44 min-h-12 min-w-0 flex-1 resize-none bg-transparent py-1 text-sm outline-none" onChange={e => setSideDraft(host, chatId, e.target.value)} onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !isImeComposing(e)) { e.preventDefault(); if (ready) void sendSide(host, chatId); }
        }} />
        <button type="submit" disabled={!ready || !(view.draft.trim() || view.quote)} aria-label={t(view.pendingMessage ? "side-chat.retrySend" : "side-chat.send")} title={t(view.pendingMessage ? "side-chat.retrySend" : "side-chat.send")} className="mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent disabled:opacity-40"><Icon name="send" size="md" /></button>
        </div>
      </form>
    </div>
  </div>;
}

/** Back to the turn a passage / the side chat came from: the main timeline scrolls to it (services.refs jump). */
function useJumpToTurn(hostId: string, sessionId: string) {
  const { t } = useI18n();
  return async (turnId: string) => {
    const result = await services.refs.open(turnRef({ hostId, sessionId, turnId }), { how: "jump" });
    if (result.status !== "opened") services.ui.notice(t("side-chat.jumpFailed"), "error");
  };
}

/** "14:20" today, else "11-27 14:20" (local time) of a unix time in seconds. */
function whenText(seconds: number): string {
  const at = new Date(seconds * 1000), now = new Date();
  return at.toDateString() === now.toDateString() ? shortTime(seconds).slice(6) : shortTime(seconds);
}

/**
 * The side chat's start turn (from the host: chat.anchorTurnId) as the owner knows it (owner 2026-11-28): its ordinal
 * and time, their message and the start of its last reply, with a link back. The turn id only in the tooltip; while
 * that turn isn't in the loaded main timeline, just 「来源回合 · 侧边对话开于 <time>」.
 */
function SourceTurn({ hostId, sessionId, turnId, openedAt }: { hostId: string; sessionId: string; turnId: string; openedAt: string }) {
  const { t } = useI18n();
  const turn = useSourceTurn(hostId, sessionId, turnId);
  const jump = useJumpToTurn(hostId, sessionId);
  const opened = Date.parse(openedAt);
  const meta = turn
    ? [turn.ordinal ? `#${turn.ordinal}` : null, turn.startedAt ? whenText(turn.startedAt) : null]
    : [Number.isFinite(opened) ? t("side-chat.sourceOpened", { time: whenText(opened / 1000) }) : null];
  return <div className="min-w-0 rounded-lg border-l-2 border-border bg-surface-2/60 px-3 py-2 text-xs" data-side-source="">
    <div className="flex min-w-0 items-center gap-2 text-subtle">
      <span className="truncate" title={t("side-chat.turnId", { id: turnId })} data-side-source-meta="">{[t("side-chat.sourceTitle"), ...meta].filter(Boolean).join(" · ")}</span>
      <button type="button" className="ml-auto inline-flex shrink-0 items-center gap-1 text-accent hover:underline" onClick={() => void jump(turnId)}><Icon name="jump" size="xs" />{t("side-chat.quoteJump")}</button>
    </div>
    {turn?.ask && <p className="mt-1 truncate text-foreground" data-side-source-ask="">{t("side-chat.sourceAsk", { text: turn.ask })}</p>}
    {turn?.reply && <p className="mt-0.5 line-clamp-2 break-words text-muted" data-side-source-reply="">{turn.reply}</p>}
  </div>;
}

/** 批注追问: the quoted passage above the composer, its source link, and remove. */
function QuoteChip({ hostId, sessionId, chatId, locked }: { hostId: string; sessionId: string; chatId: string; locked: boolean }) {
  const { t } = useI18n();
  const quote = useSides(s => s.views[sideKey(hostId, chatId)]?.quote);
  const label = useTurnLabel(hostId, sessionId, quote?.turnId);
  const jump = useJumpToTurn(hostId, sessionId);
  if (!quote) return null;
  return <div data-side-quote="" className="mb-2 rounded-lg border-l-2 border-accent bg-surface-2 px-2.5 py-1.5 text-xs">
    <div className="flex min-w-0 items-center gap-2 text-subtle">
      <Icon name="quote" size="xs" className="shrink-0" />
      <span className="truncate" title={quote.turnId ? t("side-chat.turnId", { id: quote.turnId }) : undefined}>{label ? t("side-chat.quoteFrom", { turn: label }) : t("side-chat.quoteLabel")}</span>
      {quote.turnId && <button type="button" data-side-quote-jump="" className="inline-flex shrink-0 items-center gap-1 text-accent hover:underline" onClick={() => void jump(quote.turnId!)}><Icon name="jump" size="xs" />{t("side-chat.quoteJump")}</button>}
      <button type="button" disabled={locked} aria-label={t("side-chat.quoteRemove")} title={t("side-chat.quoteRemove")} className="ml-auto shrink-0 rounded p-0.5 hover:bg-hover disabled:opacity-40" onClick={() => setSideQuote(hostId, chatId, null)}><Icon name="close" size="xs" /></button>
    </div>
    <p className="selectable mt-1 line-clamp-3 whitespace-pre-wrap break-words text-muted">{quote.text}</p>
  </div>;
}
