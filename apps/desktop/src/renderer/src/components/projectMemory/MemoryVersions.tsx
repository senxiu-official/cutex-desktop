// 项目 › 记忆 › 版本记录 / 改动记录 (cutex memory-revert-v1; owner 2026-12-16): the versions cutex recorded of one memory
// (or of the whole project, deleted memories included), newest first. Each row says what happened, who did it and how
// sure cutex is; 查看改动 compares before and after; 撤销这次改动 (a memory's latest change only) acts at once and offers
// 撤销 in the toast; 永久忘记 is irreversible, so it asks first, in place (owner 2026-12-16: one memory is not worth a
// centre dialog): the button turns into 确认忘记 beside 取消, and a short line under the row says what it removes and
// what it can't. Owner only.
//
// What happened is what cutex's receipt says (it answers 200 for every receipt): a success toast only for a change
// that was written; a pending, unknown or unanswered one waits on the page's 结果未确认的操作 with 重试, which sends the
// same actionId (cutex replays it, never runs it twice) and outlives this list; a failure or refusal keeps its reason
// above the list, apart from read errors, after the list is reread. The toast's 撤销 is bound to the exact version the undo made (lib/memoryRevertModel bindUndo): a later change by
// anyone is never undone in its place. A forget clears every comparison of that memory on the page (announceForgotten).
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { MemoryVersion, MemoryVersionPage } from "../../../../shared/memoryRevert";
import { Button, btn } from "../../components/Button";
import { MemoryCompare } from "../../components/MemoryCompare";
import { ReasonButton } from "../../components/ReasonButton";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n";
import {
  joinSentences, memoryErrorText, memoryItemReason, memoryVersionOperation, memoryVersionSource, undoBlockedReason,
} from "../../lib/memoryRevertText";
import { formatAt } from "../../lib/time";
import { errorCode } from "../../lib/transientError";
import { offerUndo } from "../../lib/undoToast";
import { showShelfToast } from "../../lib/shelves";
import { hostApi } from "../../store";
import { bindUndo, hasUnsettledAction, isUnsettledAction, performMemoryAction, undoBound, useForgotten, useMemoryActions, useNameOf } from "../../lib/memoryRevertModel";
import { Loading } from "../../components/settings/Form";

const PAGE = 50;

function VersionRow({ hostId, projectId, v, showFile, busy, act }: {
  hostId: string; projectId: string; v: MemoryVersion; showFile: boolean;
  /** Why 撤销 / 永久忘记 wait: the list is acting, or this memory has an action not settled yet. */
  busy: string | null;
  act(v: MemoryVersion, action: "undo" | "forget"): void;
}) {
  const { t } = useI18n();
  const nameOf = useNameOf(hostId);
  const [open, setOpen] = useState(false);
  // 永久忘记 asked (确认忘记 / 取消 in its place): 取消 has the focus, so Enter alone never forgets; Esc backs out.
  const [forgetting, setForgetting] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  const noteId = useId();
  useEffect(() => {
    if (forgetting) keep.current?.focus();
  }, [forgetting]);
  // Forgotten elsewhere on the page: its text goes at once (MemoryCompare drops it too).
  useForgotten(hostId, projectId, (file, change) => { if (file === v.file && (change === "forgotten" || change === "hidden")) { setOpen(false); setForgetting(false); } });
  const at = Date.parse(v.createdAt);
  return <li className="border-b border-border/60 py-1.5 last:border-b-0" data-memory-version={v.versionId} data-memory-version-op={v.operation}
    onKeyDown={forgetting ? (e) => { if (e.key === "Escape") { e.stopPropagation(); setForgetting(false); } } : undefined}>
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className="shrink-0 text-subtle tabular-nums">{Number.isFinite(at) ? formatAt(at / 1000, Date.now()) : v.createdAt}</span>
      {showFile && <span className="min-w-0 truncate font-mono" title={v.file}>{v.file}</span>}
      <Tag tone={v.operation === "delete" || v.operation === "forget" ? "attention" : undefined}>{memoryVersionOperation(t, v)}</Tag>
      {v.current && <Tag tone="accent" data-memory-version-current="">{t("memoryRevert.current")}</Tag>}
      <span className={`min-w-0 ${v.source === "candidate" || v.source === "external" ? "text-warn-text" : "text-muted"}`} data-memory-version-source={v.source}>
        {memoryVersionSource(t, v, nameOf)}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {v.redacted ? <span className="text-subtle">{t("memoryRevert.redacted")}</span>
          : <Button size="sm" variant="ghost" aria-expanded={open} data-memory-version-view="" onClick={() => setOpen((o) => !o)}>{t(open ? "memoryRevert.hideCompare" : "memoryRevert.showChange")}</Button>}
        {v.current && <ReasonButton reason={busy ?? undoBlockedReason(t, v)} title={t("memoryRevert.undoHint")}
          className={btn({ size: "sm" })} data-memory-version-undo="" onClick={() => act(v, "undo")}>{t("memoryRevert.undo")}</ReasonButton>}
        {v.canForget && !forgetting && <ReasonButton reason={busy} className={btn({ size: "sm", variant: "ghost", danger: true })} data-memory-version-forget=""
          onClick={() => setForgetting(true)}>{t("memoryRevert.forget")}</ReasonButton>}
        {v.canForget && forgetting && <>
          <button ref={keep} type="button" className={btn({ size: "sm", variant: "ghost" })} data-memory-version-forget-keep="" onClick={() => setForgetting(false)}>{t("memoryRevert.cancel")}</button>
          <ReasonButton reason={busy} className={btn({ size: "sm", variant: "primary", danger: true })} aria-describedby={noteId} data-memory-version-forget-confirm=""
            onClick={() => { setForgetting(false); act(v, "forget"); }}>{t("memoryRevert.forgetOk")}</ReasonButton>
        </>}
      </span>
    </div>
    {forgetting && <p id={noteId} className="mt-1 text-xs text-danger-text" data-memory-version-forget-note="">{t("memoryRevert.forgetConfirm")}</p>}
    {/* A removed version already says 内容已清除; its memory_redacted code adds nothing. */}
    {v.reason && !(v.redacted && v.reason === "memory_redacted") && <p className="text-xs text-subtle" data-memory-version-reason={v.reason}>{memoryItemReason(t, { reason: v.reason, laterAuthor: null }, nameOf)}</p>}
    {open && !v.redacted && <div className="mt-1">
      <MemoryCompare hostId={hostId} projectId={projectId} file={v.file} from={{ versionId: v.versionId, side: "before" }} to={{ versionId: v.versionId, side: "after" }} />
    </div>}
  </li>;
}

/** An undo / forget whose outcome the owner should see here: why it failed, that the index wasn't updated, or where the
 *  unsettled one waits (the page's 结果未确认的操作). */
interface ActionNote { text: string; tone: "warn" | "error"; /** An unsettled one: shown while it is kept so. */ actionId?: string }

/** The version list: one memory's (`file`) or the project's. `onChanged`: after an undo / forget (the page rereads). */
export function MemoryVersions({ hostId, projectId, file, createdVersions = false, onChanged }: {
  hostId: string; projectId: string; file?: string;
  /** memory-created-version-v1: 撤销 binds cutex's createdVersionId only (none reported: no 撤销). */
  createdVersions?: boolean;
  onChanged?(): void;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState<MemoryVersionPage | null>(null);
  // Reading the list and acting on a version fail apart: a reread never clears what an action said.
  const [readError, setReadError] = useState<string | null>(null);
  const [note, setNote] = useState<ActionNote | null>(null);
  const [busy, setBusy] = useState(false);
  // Actions of the page not settled yet (memory revert review 94267e596): a memory with one waits for its 重试 (both
  // this list and the project's), and this list's 结果尚未确认 note goes once its request settled anywhere.
  const kept = useMemoryActions(hostId, projectId);
  const unsettledFiles = new Set(kept.filter((e) => e.state === "unsettled").map((e) => e.file));
  const say = (e: unknown) => memoryErrorText(t, errorCode(e) ?? (e instanceof Error ? e.message : null)) ?? (e instanceof Error ? e.message : String(e));
  const load = useCallback(async (cursor?: string) => {
    try {
      const next = await hostApi(hostId).projectMemoryVersions(projectId, { ...(file ? { file } : {}), ...(cursor ? { cursor } : {}), limit: PAGE });
      setPage((old) => (cursor && old ? { items: [...old.items, ...next.items], nextCursor: next.nextCursor } : next));
      setReadError(null);
    } catch (e) {
      setReadError(say(e));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `say` only words errors
  }, [hostId, projectId, file]);
  useEffect(() => { void load(); }, [load]);
  // A memory forgotten elsewhere on the page: reread, so its versions show their text removed.
  useForgotten(hostId, projectId, (f) => { if (!file || f === file) void load(); });
  const act = async (v: MemoryVersion, action: "undo" | "forget") => {
    if (busy || hasUnsettledAction({ hostId, projectId, file: v.file })) return;
    setBusy(true);
    setNote(null);
    const api = hostApi(hostId);
    try {
      // Pending, unknown or unanswered: kept on the page's 结果未确认的操作 with 重试 (same actionId), which outlives this
      // list; a forget's text stays hidden meanwhile.
      const actionId = crypto.randomUUID();
      const r = await performMemoryAction(api, { hostId, projectId, file: v.file, versionId: v.versionId, action, actionId }, t, say);
      if (r.kind === "failed") return setNote({ text: r.text, tone: "error" });
      if (r.kind === "unsettled") {
        setNote({ text: t("memoryRevert.unsettled.listToast"), tone: "warn", actionId });
        return showShelfToast(t("memoryRevert.unsettled.listToast"));
      }
      if (r.tone === "warn") setNote({ text: r.text, tone: "warn" });
      if (action === "forget") return showShelfToast(r.text);
      // 撤销 undoes exactly the restore this undo made (cutex's createdVersionId, else the version recorded right after
      // v by the owner's restore), or is not offered.
      const mine = await bindUndo(api, projectId, v.file, v.versionId, "restore", r.outcome.createdVersionId, createdVersions);
      if (!mine) return showShelfToast(joinSentences([r.text, t("memoryRevert.undoUnbound")]));
      offerUndo(r.text, async () => {
        showShelfToast(await undoBound(hostApi(hostId), { hostId, projectId, file: v.file, versionId: mine }, t, say));
        onChanged?.();
        await load();
      });
    } finally {
      setBusy(false);
      onChanged?.();
      await load();
    }
  };
  const busyReason = busy ? t("memoryRevert.busy") : null;
  const shownNote = note && (!note.actionId || isUnsettledAction(note.actionId)) ? note : null;
  return <div className="space-y-1" data-memory-versions={file ?? "project"}>
    {shownNote && <div role="alert" className={`flex flex-wrap items-start gap-2 text-xs ${shownNote.tone === "error" ? "text-danger" : "text-warn-text"}`} data-memory-action-note={shownNote.tone}>
      <p className="min-w-0 flex-1 break-words">{shownNote.text}</p>
    </div>}
    {readError && <p role="alert" className="text-xs text-danger break-words" data-memory-versions-error="">{readError}</p>}
    {!page && !readError && <Loading rows={2} />}
    {page && !page.items.length && <p className="text-xs text-subtle">{t("memoryRevert.noVersions")}</p>}
    {page && !!page.items.length && <ul>
      {page.items.map((v) => <VersionRow key={v.versionId} hostId={hostId} projectId={projectId} v={v} showFile={!file} busy={busyReason ?? (unsettledFiles.has(v.file) ? t("memoryRevert.pendingSameMemory") : null)} act={(x, a) => void act(x, a)} />)}
    </ul>}
    {page?.nextCursor && <Button size="sm" variant="ghost" onClick={() => void load(page.nextCursor!)}>{t("memoryRevert.more")}</Button>}
  </div>;
}
