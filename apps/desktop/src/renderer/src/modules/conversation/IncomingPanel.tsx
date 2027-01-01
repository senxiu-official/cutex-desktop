import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { senderKey, type IncomingItem, type IncomingPage, type IncomingReviewApi, type IncomingSender, type RevertReview, type SetIncomingHold } from "../../../../shared/incomingReview";
import { btn, Button } from "../../components/Button";
import { InfoMark } from "../../components/InfoMark";
import { ReasonButton } from "../../components/ReasonButton";
import { Select, Toggle } from "../../components/settings/Form";
import { Tag } from "../../components/Tag";
import { historyKey, useActionLabel, useTimedLabel } from "../../lib/actionProgress";
import { uiFailureCode } from "../../lib/uiFailure";
import { errorDetail } from "../../lib/codeAndMessage";
import { useI18n } from "../../i18n";
import { featuresOf, useApp, sidebarOf, viewOf } from "../../store";
import { MEMORY_REVERT_FEATURE } from "../../../../shared/memoryRevert";
import { changeIncoming, moreIncoming, showHandledIncoming, useIncoming } from "../../lib/incomingReview";
import { noteAgentPause } from "../../lib/agentPause";
import { refreshDelegation } from "../../lib/delegationStore";
import { captureHostAction } from "../../lib/hostSwitch";
import { formatAt } from "../../lib/time";
import { errorCode } from "../../lib/transientError";
import { historySwitchKey } from "../../lib/sameServiceRefusal";
import { viewKey } from "../../lib/viewKey";
import { RevertDraft } from "./RevertDraft";
import { IncomingBubble } from "./IncomingBubble";
import { MemoryReceiptNote, RevertMemory } from "./RevertMemory";
import { memoryErrorText } from "../../lib/memoryRevertText";
import { memoryConfirmFields, pickedMemoryIds, toggleMemoryPick, type MemoryPick } from "../../lib/memoryRevertModel";
import { actionBlock, kindText, originText, otherStatusText, ownerDrafts, senderOptions } from "../../lib/incomingModel";
import type { SideBodyProps } from "../slots";

// Layout follows docs/ui/item-with-actions.md (rules 1–10; §6 is this panel's change list).
type Target = { host: string; session: string };
type Action = (api: IncomingReviewApi) => Promise<void>;
type Controls = Target & { blocked: string; run: (action: Action) => void };
const section = "space-y-2 border-b border-border/70 px-3 py-3 last:border-b-0";
/** A letter: no rule between letters, the gap separates them (rule 1). */
const letterRow = "space-y-2 px-3 py-3";

/** A group heading with its count (rule 8: the count beside the title, not in the text). */
function GroupTitle({ title, n }: { title: string; n: number }) {
  return <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted">{title}<span className="font-normal text-subtle tabular-nums">{n}</span></h3>;
}

/** A checkbox right beside the bubble it picks (rule 1); `end` for the owner's own messages, drawn on the right. */
function Check({ checked, onChange, disabled, children, end = false }: {
  checked: boolean; onChange: () => void; disabled: string; children: ReactNode; end?: boolean;
}) {
  return <label data-tip={disabled || undefined} className={`flex items-start gap-2 rounded-md px-1 py-1 ${end ? "justify-end" : ""} ${disabled ? "text-subtle" : "cursor-pointer hover:bg-hover"}`}>
    <input type="checkbox" className="mt-2.5 shrink-0 accent-accent" disabled={!!disabled} checked={checked} onChange={onChange} aria-description={disabled || undefined} />
    <span className="min-w-0">{children}</span>
  </label>;
}

function Letter({ item, host, session, blocked, run }: Controls & { item: IncomingItem }) {
  const { t, locale } = useI18n();
  const [editing, edit] = useState<"release" | "abandon" | null>(null);
  const [note, setNote] = useState("");
  const entered = item.readEvidence === "enteredContext";
  const release = blocked || actionBlock(item, "release");
  const abandon = blocked || actionBlock(item, "abandon");
  const timestamp = Date.parse(item.receivedAt);
  const decide = (decision: "release" | "abandon") => run(async api => {
    await api.reviewIncoming(session, {
      inputId: item.inputId, expectedRevision: item.revision, actionId: crypto.randomUUID(), decision,
      ...(decision === "release" && note.trim() ? { ownerNote: note.trim() } : {}),
    });
    if (decision === "abandon" && item.source?.delegationId) void refreshDelegation(host, item.source.delegationId).catch(() => {});
  });
  const finalBlock = editing === "release" ? release : abandon;
  // Item-with-actions「原因码对照」: a handled or already-read letter has no action left, so a result Tag stands in for
  // the buttons; a pending one keeps both, each blocked one saying why (ReasonButton: hover and keyboard focus).
  const result = item.status === "released" || item.status === "abandoned"
    ? <Tag data-incoming-result={item.status}>{t(item.status === "released" ? "conversation.incoming.released" : "conversation.incoming.abandoned")}</Tag>
    : item.status === "possiblyRead"
      ? <span className="inline-flex items-center gap-1" data-incoming-result="possiblyRead"><Tag>{t(entered ? "conversation.incoming.read" : "conversation.incoming.uncertain")}</Tag><InfoMark text={t("conversation.incoming.blocked")} /></span>
      : item.status !== "pending" ? <Tag data-incoming-result="other">{otherStatusText(item.status)}</Tag> : null;
  const actions = result ?? (editing ? null : <>
    <ReasonButton reason={abandon} className={btn({ size: "sm", variant: "ghost", danger: true })} data-incoming-drop="" onClick={() => edit("abandon")}>{t("conversation.incoming.abandon")}</ReasonButton>
    <ReasonButton reason={release} title={t("conversation.incoming.releaseHint")} className={btn({ size: "sm" })} data-incoming-release="" onClick={() => edit("release")}>{t("conversation.incoming.releaseOpen")}</ReasonButton>
  </>);
  return <div className={letterRow} data-incoming-item={item.inputId}>
    <IncomingBubble compact host={host} senderId={item.sender?.subjectId} name={item.sender?.displayName ?? t("conversation.incoming.noSender")}
      time={Number.isFinite(timestamp) ? new Date(timestamp).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : item.receivedAt}
      title={item.source?.title} askId={item.source?.delegationId} content={item.summary} origin={originText(item.origin)}
      tag={<Tag>{kindText(item.kind)}</Tag>} actions={actions} />
    {!item.contentAvailable && <p className="text-xs text-warn-text">{t("conversation.incoming.unavailable")}</p>}
    {editing && !result && <div className="space-y-1.5" data-incoming-editing={editing}>
      {editing === "release" ? <label className="block text-xs text-muted">
        {t("conversation.incoming.optional")}
        <textarea autoFocus className="mt-1 block w-full resize-y rounded-lg border border-border bg-background px-2 py-1.5 text-ui text-foreground" rows={2}
          value={note} onChange={e => setNote(e.target.value)} placeholder={t("conversation.incoming.attach")} />
        <span>{t("conversation.incoming.releaseHint")}</span>
      </label> : <p className="text-xs text-danger-text">{t("conversation.incoming.dropWarn")}</p>}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => edit(null)}>{t("conversation.incoming.cancel")}</Button>
        <ReasonButton reason={finalBlock} className={btn({ size: "sm", variant: "primary", danger: editing === "abandon" })}
          data-incoming-confirm={editing} onClick={() => decide(editing)}>{t(editing === "release" ? "conversation.incoming.release" : "conversation.incoming.confirmDrop")}</ReasonButton>
      </div>
    </div>}
  </div>;
}

function Hold({ page, host, session, run, blocked, senders }: Controls & { page: IncomingPage; senders?: IncomingSender[] }) {
  const { t } = useI18n();
  const people = useApp(s => sidebarOf(s, host)?.active);
  const choices = useMemo(() => senderOptions(page, people ?? [], senders), [page, people, senders]);
  const { hold } = page;
  const current = hold.mode === "sender" && hold.sender ? senderKey(hold.sender) : hold.mode;
  const update = (value: string) => {
    const common = { expectedRevision: hold.revision, actionId: crypto.randomUUID() };
    const sender = choices.get(value);
    let req: SetIncomingHold;
    if (sender) req = { ...common, mode: "sender", sender: { hostId: sender.hostId, subjectId: sender.subjectId } };
    else if (value === "off" || value === "all") req = { ...common, mode: value };
    else return;
    run(async api => { await api.setIncomingHold(session, req); });
  };
  const title = t("conversation.incoming.hold");
  const [expanded, setExpanded] = useState(false);
  // A hold this list cannot show (a sender not offered, a mode this build does not know) stays selected, named.
  const unknown = current !== "off" && current !== "all" && !choices.has(current)
    ? [{ value: current, label: hold.mode === "sender" ? hold.sender?.subjectId ?? current : otherStatusText(hold.mode) }] : [];
  const options = [
    { value: "off", label: t("conversation.incoming.off") },
    { value: "all", label: t("conversation.incoming.all") },
    ...unknown,
    ...Array.from(choices, ([id, sender]) => ({ value: id, label: sender.displayName + (sender.hostId === page.localSenderHostId ? "" : " · " + sender.hostId), group: t("conversation.incoming.sender") })),
  ];
  const scope = options.find(option => option.value === current)?.label;
  return <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-incoming-hold="">
    <button type="button" className="press flex min-w-0 items-center gap-1 rounded-md px-1 py-1 text-left text-xs hover:bg-hover"
      aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Icon name="collapsed" size="xs" className={expanded ? "shrink-0 rotate-90" : "shrink-0"} />
      <span className="shrink-0 text-muted">{title}</span>
      {hold.mode !== "off" && <span className="min-w-0 break-words font-medium" data-hold-scope="">{scope}</span>}
    </button>
    {expanded && <div className="flex min-w-0 items-center gap-1.5" data-tip={blocked || undefined}>
      <Select value={current} options={options} onChange={update} disabled={!!blocked} label={title} width="w-36 min-w-0" />
      <InfoMark text={t(hold.mode === "off" ? "conversation.incoming.offHint" : "conversation.incoming.until")} />
    </div>}
  </div>;
}

function flipSet(previous: Set<string>, value: string) {
  const next = new Set(previous);
  if (next.has(value)) next.delete(value); else next.add(value);
  return next;
}

function ReviewWait({ phase }: { phase: "pausing" | "committing" }) {
  const { t } = useI18n();
  // The protocol supplies the phase but no start timestamp. Time this visible wait only.
  const [since] = useState(Date.now);
  const label = t(phase === "pausing" ? "conversation.incoming.pausing" : "conversation.incoming.committing");
  return <p role="status">{useTimedLabel(since, label, t)}</p>;
}

function Preview({ review, host, session, blocked, run, edit, files, cancel, page, senders, replayBlocked }: Controls & {
  page: IncomingPage; senders?: IncomingSender[];
  replayBlocked: boolean;
  review: RevertReview; edit: boolean; files: boolean; cancel: ReactNode;
}) {
  const { t } = useI18n();
  const progress = useActionLabel(historyKey(host, session), t);
  const preview = review.preview!;
  const timeline = useApp(s => viewOf(s, host, session)?.timeline);
  // A turn in the owner's words (rule 10): when it started, as the conversation shows times; never its id.
  const turnTime = (id: string) => {
    const at = timeline?.turns.find(turn => turn.id === id)?.startedAt;
    return at ? formatAt(at, Date.now()) : null;
  };
  const boundary = turnTime(review.beforeTurnId);
  const drafts = useMemo(() => ownerDrafts(timeline, preview.removedTurnIds, host, session), [timeline, preview.removedTurnIds, host, session]);
  const [retained, retain] = useState(new Set<string>());
  const [selected, choose] = useState(() => new Set(edit ? drafts.filter(d => d.turnId === review.beforeTurnId).slice(0, 1).map(d => d.id) : []));
  // Only a host with memory-revert-v1 sends this block; an older one's stray field is ignored.
  const memoryOn = useApp(s => featuresOf(s, host).has(MEMORY_REVERT_FEATURE));
  const memory = memoryOn ? preview.memory ?? null : null;
  // Ticked memories belong to one plan: a new digest (cutex re-planned) starts unticked again (owner: default unticked).
  const [picked, pick] = useState<MemoryPick>({ digest: null, ids: new Set() });
  const memoryIds = pickedMemoryIds(picked, memory);
  const toggleMemory = (id: string) => pick(old => toggleMemoryPick(old, memory, id));
  // cutex: a non-null reason turns off rewinding files for this revert, even with no memory ticked.
  const filesBlocked = files && memory?.rewindFilesBlockedReason ? memory.rewindFilesBlockedReason : null;
  const rewindFiles = files && !filesBlocked;
  const more = !!(preview.nextHistoricalCursor || preview.nextOutboundCursor || memory?.nextCursor);
  const count = preview.removedTurnIds.length;
  const confirmBlocked = progress || blocked || (replayBlocked ? t("sameService.historyBlocked") : !count ? t("conversation.incoming.selectAgain") : "");
  function confirm() {
    run(async () => {
      await useApp.getState().confirmHistoryReview(session, host, review.beforeTurnId, {
        revertReviewId: review.revertReviewId, actionId: crypto.randomUUID(), expectedRevision: review.revision,
        retainInputIds: preview.historicalInputs.filter(item => item.actions.retain.allowed && retained.has(item.inputId)).map(item => item.inputId),
        ...(rewindFiles ? { rewindFiles: true } : {}),
        ...memoryConfirmFields(memory, memoryIds),
      }, drafts.filter(d => selected.has(d.id)));
    });
  }
  return <>
    <div className="min-h-0 flex-1 overflow-y-auto" data-revert-preview="">
      <div className={section}>
        <div className="font-medium">{t("conversation.incoming.ready", { n: count })}</div>
        <p className="text-xs text-muted" data-revert-boundary="">{boundary ? t("conversation.incoming.boundaryAt", { time: boundary }) : t("conversation.incoming.boundaryPicked")}</p>
        <p role="note" className="flex items-start gap-1.5 rounded-md bg-attention-soft px-2 py-1.5 text-xs text-warn-text" data-revert-irreversible="">
          <Icon name="warning" size="xs" className="mt-px shrink-0" aria-hidden />
          <span className="min-w-0">{t(rewindFiles ? "conversation.incoming.files" : "conversation.incoming.irreversible")}</span>
        </p>
        {filesBlocked && <p role="note" className="text-xs text-warn-text" data-revert-files-blocked="">{t("memoryRevert.filesBlocked", { reason: memoryErrorText(t, filesBlocked) ?? filesBlocked })}</p>}
      </div>
      {!!drafts.length && <div className={section}>
        <GroupTitle title={t("conversation.incoming.owner")} n={drafts.length} />
        <p className="text-xs text-subtle">{t("conversation.incoming.draft")}</p>
        {drafts.map(d => <Check key={d.id} end disabled={blocked} checked={selected.has(d.id)} onChange={() => choose(old => flipSet(old, d.id))}>
          <span className="block w-fit max-w-full rounded-2xl bg-bubble px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{d.text}{!!d.extra.length && <Tag>{t("conversation.incoming.media")}</Tag>}</span>
        </Check>)}
      </div>}
      {memory && <RevertMemory host={host} memory={memory} selected={memoryIds} onToggle={toggleMemory} blocked={blocked} Check={Check} />}
      {!!preview.outboundHistory.length && <details className={section}>
        <summary className="cursor-pointer text-xs font-medium text-muted">{t("conversation.incoming.outbound")} · {preview.outboundHistory.length}</summary>
        {preview.outboundHistory.map((row, i) => <div key={i} className="selectable break-words">
          <div className="text-xs text-subtle">{[turnTime(row.turnId), kindText(row.kind) + (row.targetLabel ? " → " + row.targetLabel : "")].filter(Boolean).join(" · ")}</div>
          {row.summary}
        </div>)}
      </details>}
      <div className={section}>
        <GroupTitle title={t("conversation.incoming.retained")} n={preview.historicalInputs.length} />
        {!preview.historicalInputs.length && <p className="text-xs text-subtle">{t("conversation.incoming.noHistory")}</p>}
        {preview.historicalInputs.map(item => <Check key={item.inputId} disabled={blocked || actionBlock(item, "retain")} checked={retained.has(item.inputId)} onChange={() => retain(old => flipSet(old, item.inputId))}>
          <IncomingBubble compact host={host} name={item.sender?.displayName ?? t("conversation.incoming.noSender")} senderId={item.sender?.subjectId}
            content={item.summary} origin={item.readEvidence === "enteredContext" ? t("conversation.incoming.read") : item.readEvidence === "uncertain" ? t("conversation.incoming.unverified") : item.readEvidence === "unclaimed" ? t("conversation.incoming.unclaimed") : item.readEvidence} />
          {!item.contentAvailable && <span className="text-xs text-warn-text">{t("conversation.incoming.unavailable")}</span>}
        </Check>)}
      </div>
      {more && <Button size="sm" className="m-2" onClick={() => void moreIncoming(host, session)}>{t("conversation.incoming.more")}</Button>}
      <div className={section}>
        <GroupTitle title={t("conversation.incoming.inbox")} n={page.pendingCount} />
        <p className="text-xs text-muted">{t("conversation.incoming.afterConfirm")}</p>
        <Hold {...{ host, session, blocked, run, page, senders }} />
      </div>
    </div>
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border p-3">
      {cancel}
      <ReasonButton reason={confirmBlocked} className={btn({ size: "sm", variant: "primary", danger: true })} data-confirm-revert="" onClick={confirm}>
        {progress ?? (filesBlocked ? t("memoryRevert.confirmNoFiles") : t(rewindFiles ? "conversation.incoming.fileConfirm" : "conversation.incoming.confirm"))}
      </ReasonButton>
    </div>
  </>;
}

function Panel({ host, session, visible }: Target & { visible: boolean }) {
  const { t } = useI18n();
  const { enabled, page, busy, error, intent, senders, showHandled, boundary } = useIncoming(host, session, visible);
  const name = useApp(s => sidebarOf(s, host)?.active.find(a => a.cutexSessionId === session)?.displayName) || session;
  const [failure, setFailure] = useState("");
  const [blockedReview, setBlockedReview] = useState<string>();
  const review = page?.review;
  const previewKey = historySwitchKey(review?.previewError?.code);
  const run = (action: Action) => {
    setFailure("");
    void changeIncoming(host, session, action).catch(e => {
      const message = errorDetail(e);
      if (uiFailureCode(e) === "incoming_review_revision_conflict") return setFailure(t("reply.reviewChanged"));
      const code = errorCode(e) ?? message;
      const historyKey = historySwitchKey(code);
      if (historyKey === "sameService.historyBlocked") setBlockedReview(review?.revertReviewId);
      setFailure(historyKey ? t(historyKey) : code === "history_revert_refused" ? t("conversation.incoming.revertRefused") : memoryErrorText(t, code) ?? message);
    });
  };
  const blocked = busy ? t("conversation.incoming.busy") : error ? t("conversation.incoming.stale") : !page?.permissions.manage ? t("conversation.incoming.noPermission") : "";
  const controls = { host, session, blocked, run };
  const committed = review?.phase === "committed";
  const uncertain = review?.phase === "committing";
  const warning = uncertain ? t(review.ownsPause ? "conversation.incoming.closeWarning" : "conversation.incoming.closeBorrowed") : "";
  // Closing while the outcome is unknown is asked in place (owner 2026-12-16: centre dialogs only for whole-project /
  // whole-host loss, publish / send / pay, credentials and permissions): 关闭审核 turns into 确认关闭 beside 继续等待
  // (it has the focus; Esc backs out) with a line on what closing can't do. Armed for this review revision only.
  const reviewKey = review ? `${review.revertReviewId}:${review.revision}:${review.phase}` : null;
  const [closingFor, setClosingFor] = useState<string | null>(null);
  const closing = uncertain && closingFor === reviewKey;
  const keep = useRef<HTMLButtonElement>(null);
  const noteId = useId();
  useEffect(() => {
    if (closing) keep.current?.focus();
  }, [closing]);
  const close = () => review && run(async api => {
      const valid = captureHostAction(host);
      setClosingFor(null);
      const result = await api.closeRevertReview(session, {
        revertReviewId: review.revertReviewId, expectedRevision: review.revision, actionId: crypto.randomUUID(),
      });
      if (!valid()) return;
      noteAgentPause(host, session, result.agentPause);
      if (result.outcomeUnknown) useApp.getState().notify(t("conversation.incoming.closedUnknown"), "info", { hostId: host, sessionId: session });
      void useApp.getState().refreshHostSidebar(host);
    });
  const finishButton = review && <ReasonButton reason={blocked} className={btn({ size: "sm", variant: committed || closing ? "primary" : "secondary", danger: uncertain })}
    title={closing ? undefined : warning || (review.ownsPause ? t("conversation.incoming.pauseHint") : t("conversation.incoming.otherPause"))}
    aria-describedby={closing ? noteId : undefined}
    data-review-close="" data-review-close-armed={closing ? "" : undefined} onClick={() => (uncertain && !closing ? setClosingFor(reviewKey) : close())}>
    {closing ? t("conversation.incoming.closeConfirmOk") : uncertain ? t("conversation.incoming.closeReview") : committed ? review.ownsPause ? t("conversation.incoming.resume", { name }) : t("conversation.incoming.finish") : t("conversation.incoming.cancelRevert")}
  </ReasonButton>;
  const finish = closing ? <div className="space-y-1.5" data-review-close-confirm=""
    onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setClosingFor(null); } }}>
    <p id={noteId} className="text-xs text-danger-text">{t("conversation.incoming.closeConfirm")}</p>
    <div className="flex flex-wrap items-center gap-2">
      <button ref={keep} type="button" className={btn({ size: "sm", variant: "ghost" })} data-review-close-keep="" onClick={() => setClosingFor(null)}>{t("conversation.incoming.wait")}</button>
      {finishButton}
    </div>
  </div> : finishButton;
  if (!visible) return null;
  if (!enabled) return <p className="p-3 text-xs text-muted">{t("conversation.incoming.archived")}</p>;
  // Keep the confirmed boundary only for the matching review. Older sessions may have no local preview.
  return <div className="flex h-full min-h-0 min-w-0 flex-col text-ui" data-incoming-panel={review?.phase ?? "inbox"}>
    {(error || failure || review?.previewError) && <p role="alert" className="max-h-28 shrink-0 overflow-auto px-3 py-2 text-xs break-words text-danger">
      {[...new Set([failure, error, previewKey ? t(previewKey) : review?.previewError?.code].filter(Boolean))].join(" · ")}
    </p>}
    {!page && !error && <p className="p-3 text-xs text-muted">{t("conversation.incoming.loading")}</p>}
    {page && review && !committed && (review.phase === "ready" && review.preview
      ? <Preview key={review.revertReviewId + ":" + review.revision} {...controls} review={review} page={page} senders={senders} files={!!intent?.rewindFiles} edit={!!intent?.edit} cancel={finish}
          replayBlocked={previewKey === "sameService.historyBlocked" || blockedReview === review.revertReviewId} />
      : <div className="min-h-0 space-y-3 overflow-y-auto p-3">
          {review.phase === "pausing" || review.phase === "committing"
            ? <ReviewWait key={review.revertReviewId + ":" + review.phase} phase={review.phase} />
            : <p>{review.phase === "ready" ? t("conversation.incoming.noPreview") : otherStatusText(review.phase)}</p>}
          {warning && <p className="text-xs text-warn-text">{warning}</p>}
          {finish}
        </div>)}
    {page && (!review || committed) && <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {committed && <p className="px-3 pt-3 font-medium" data-revert-boundary="">
          {boundary?.time ? t("conversation.incoming.removedAt", { time: formatAt(boundary.time, Date.now()), n: boundary.count })
            : boundary ? t("conversation.incoming.removed", { n: boundary.count }) : t("conversation.incoming.committed")}
        </p>}
        {committed && review.receipt?.memory && <MemoryReceiptNote receipt={review.receipt.memory} />}
        <RevertDraft host={host} session={session} name={name} blocked={blocked || (committed ? t(review.ownsPause ? "conversation.incoming.afterResume" : "conversation.incoming.otherPause") : "")} />
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 pt-3">
          <GroupTitle title={t("conversation.incoming.inbox")} n={page.pendingCount} />
          <Hold {...controls} page={page} senders={senders} />
        </div>
        {page.items.length === 0 && <p className="p-3 text-xs text-subtle">{t("conversation.incoming.empty")}</p>}
        {page.items.map(item => <Letter key={item.inputId + ":" + item.revision} item={item} {...controls} />)}
        {page.nextCursor && <Button size="sm" className="m-2" onClick={() => void moreIncoming(host, session)}>{t("conversation.incoming.more")}</Button>}
        {/* At the end of the list: what it changes is the list (the header keeps one short row). */}
        <label className="mx-3 my-2 flex w-fit cursor-pointer items-center gap-1.5 text-xs text-muted">
          <Toggle size="sm" checked={!!showHandled} data-show-handled="" label={t("conversation.incoming.showHandled")}
            onChange={(on) => void showHandledIncoming(host, session, on)} />
          {t("conversation.incoming.showHandled")}
        </label>
      </div>
      {committed && <div className="flex max-h-[55%] shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-t border-border bg-surface px-3 py-2">
        {!review.ownsPause ? <p className="text-xs text-warn-text">{t("conversation.incoming.otherPause")}</p>
          : page.pendingCount > 0 && <p className="text-xs text-muted">{t("conversation.incoming.remaining", { n: page.pendingCount })}</p>}
        <div className="ml-auto">{finish}</div>
      </div>}
    </>}
  </div>;
}

export function IncomingPanel({ hostId, sessionId, visible }: Pick<SideBodyProps<null>, "hostId" | "sessionId" | "visible">) {
  return hostId && sessionId ? <Panel key={viewKey(hostId, sessionId)} host={hostId} session={sessionId} visible={visible} /> : null;
}
