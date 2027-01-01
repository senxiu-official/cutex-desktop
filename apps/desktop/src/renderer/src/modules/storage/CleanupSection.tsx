import { useMemo, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { StorageCleanupAction, StorageCleanupPreview, StorageCleanupRun } from "../../../../shared/storageCleanup";
import { Button, EmptyState, ErrorNote, Section, Select, SettingRow, SettingsGroup, SubPageRow } from "../../components/settings/Form";
import { FIELD_W } from "../../lib/fieldWidths";
import { useI18n, type MessageKey } from "../../i18n";
import { ARMED_FORM_BUTTON, useArmed } from "../../lib/armedConfirm";
import { useTrackOverlay } from "../../lib/openOverlays";
import { useNow } from "../../lib/time";
import { useApp } from "../../store";
import { CATEGORIES, highRisk, isCategory, selectedBytes, type CleanupController } from "./cleanupController";
import { cleanupReason, stockTempOwner } from "./cleanupReason";
import { sidebarOf } from "../../store";
import { useCleanup } from "./cleanupHooks";
import { formatBytes } from "./model";
import { isHTMLElement } from "../../lib/ownerWindow";
import { useOwnerDocument } from "../../lib/ownerContext";
import { EntityMention } from "../../components/EntityIcon";
import { tNodes } from "../../lib/textNodes";
import { settingsAnchorId } from "../../lib/settingsNav";
import { useOnSettingsReveal } from "../../lib/settingsSearchView";
import { STORAGE_ANCHOR } from "../../lib/storageLinks";
import { dialogNative } from "../../lib/dialogShell";
import { byName, byNewest } from "../../lib/longList";
import { usePagedList, type PagedList } from "../../lib/listPages";
import { FilterNone } from "../../components/LongListBar";
import { ListCard } from "../../components/ListCard";
import { failedAway, useUnreadLines } from "../../lib/failedAway";
import { ListPager } from "../../components/ListPager";
import { ListSubPage } from "../../components/ListSubPage";
import { useScrollToSettingsAnchor } from "../../lib/settingsFocus";
const ACTIONS: readonly StorageCleanupAction[] = ["orphan-homes", "retired-homes", "old-backups", "old-logs", "vacuum"];
/** stock-tmp only on a host whose inventory lists the stock-tmp store (cutex storage/stock-tmp-reclaim; no own capability). */
const actionsFor = (stockTmp: boolean): readonly StorageCleanupAction[] => (stockTmp ? [...ACTIONS, "stock-tmp"] : ACTIONS);
const HINTS: Partial<Record<StorageCleanupAction, string>> = { "orphan-homes": "orphanHint", "retired-homes": "retiredHint", vacuum: "vacuumHint", "old-logs": "logsHint", "stock-tmp": "stockTmpHint" };

/** A stock-tmp candidate's launch: the agent's name (its id when this host does not list it) and the launch generation. */
function StockTempOwner({ item, hostId }: { item: PreviewItem; hostId: string }) {
  const { t } = useI18n();
  const owner = item.sessionId && item.generation !== undefined ? { sessionId: item.sessionId, generation: item.generation } : stockTempOwner(item.reason);
  const name = useApp((s) => {
    if (!owner) return null;
    const sidebar = sidebarOf(s, hostId);
    return [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((r) => r.cutexSessionId === owner.sessionId)?.displayName ?? owner.sessionId;
  });
  if (!owner || !name) return <span className="block text-ui">{item.sessionId ?? t("storage.cleanup.unknownOwner")}</span>;
  return <span className="mt-1 block text-ui" data-stock-tmp-owner={owner.sessionId}>{tNodes(t, "storage.cleanup.stockTmpOwner", { name: <EntityMention entity={{ kind: "agent", id: owner.sessionId, name }}>{name}</EntityMention>, generation: owner.generation })}</span>;
}

const categoryHints = { "native-cache": "storage.cleanup.nativeHint", "history-reverts": "storage.cleanup.revertHint", "stock-tmp": "storage.cleanup.shellHint" } as const;

function RecoveryInfo({ item }: { item: PreviewItem }) {
  const { t, locale } = useI18n();
  if (!item.revertId || !item.beforeTurnId || !item.revertedAt) return null;
  return <span className="mt-1 block break-all text-meta" data-revert-id={item.revertId}>
    {t("storage.cleanup.revertBoundary", { time: new Date(item.revertedAt).toLocaleString(locale), turn: item.beforeTurnId, n: item.removedTurns ?? 0 })}
    <span className="block font-mono text-subtle">{item.revertId}</span>
  </span>;
}

function DeleteConfirmation({ preview, selected, count, bytes, host, busy, expired, close, submit }: { preview: StorageCleanupPreview; selected: readonly string[]; count: number; bytes: string; host: string; busy: boolean; expired: boolean; close(): void; submit(text: string): void }) {
  const doc = useOwnerDocument();
  const { t } = useI18n(); const [text, setText] = useState(""); const dialog = useRef<HTMLDialogElement>(null); const input = useRef<HTMLInputElement>(null); const title = useId();
  useTrackOverlay(true);
  useEffect(() => { const previous = doc.activeElement; const node = dialog.current!; node.showModal(); input.current?.focus(); return () => { node.close(); if (isHTMLElement(previous) && previous.isConnected) previous.focus(); }; }, []);
  return createPortal(<dialog ref={dialog} aria-labelledby={title} data-cleanup-confirm="" onCancel={(event) => { event.preventDefault(); if (!busy) close(); }} className={dialogNative({ width: "md", className: "p-5" })}>
    <h2 id={title} className="text-title">{t("storage.cleanup.delete", { n: count, bytes })}</h2>
    <p className="mt-2 text-meta text-muted">{t("storage.cleanup.target", { host })}</p>
    <p className="mt-2 text-ui text-muted">{t(`storage.cleanup.${preview.action}` as MessageKey)}</p>
    {preview.action === "retired-homes" && <p className="mt-3 text-ui">{t("storage.cleanup.retiredHint")}</p>}
    {preview.action === "orphan-homes" && <p className="mt-3 text-ui font-medium text-warn-text">{t("storage.cleanup.orphanHint")}</p>}
    {(preview.action === "orphan-homes" || preview.action === "native-cache") &&
      <ul className="mt-2 max-h-40 overflow-y-auto text-meta">
        {preview.items.filter((item) => item.eligible && selected.includes(item.id)).map((item) =>
          <li key={item.id} className="break-all border-t border-border py-1">
            {item.agentName && <span className="block font-medium">{item.agentName}</span>}
            <span className="font-mono">{item.path}</span>
          </li>)}
      </ul>}
    {isCategory(preview.action) && <p className="mt-3 text-ui">{t(preview.action === "stock-tmp" ? "storage.cleanup.stockTmpHint" : categoryHints[preview.action])}</p>}
    {preview.action === "history-reverts" && <div className="mt-3 max-h-48 overflow-y-auto text-ui">
      <p className="font-medium">{t("storage.cleanup.reviewReverts")}</p>
      {preview.items.filter((item) => selected.includes(item.id)).map((item) => <div key={item.id} className="mt-1 border-t border-border py-1">
        <span className="break-all">{item.agentName ?? item.sessionId} · {item.path.split("/").at(-1)}</span><RecoveryInfo item={item} />
      </div>)}
    </div>}
    <label className="mt-4 block text-ui">{t("storage.cleanup.type", { text: "删除" })}<input ref={input} value={text} onChange={(event) => setText(event.target.value)} disabled={busy} autoComplete="off" className="mt-2 block w-full rounded-ctl border border-border bg-background px-3 py-2 outline-none focus:border-accent" /></label>
    {expired && <p role="status" className="mt-2 text-meta text-warn-text">{t("storage.cleanup.expired")}</p>}
    <div className="mt-4 flex justify-end gap-2"><Button disabled={busy} onClick={close}>{t("storage.cleanup.cancel")}</Button><button type="button" disabled={text !== "删除" || !count || busy || expired} onClick={() => submit(text)} className="rounded-ctl bg-danger-solid px-3 py-1.5 text-ui text-white disabled:opacity-40">{t(busy ? "storage.cleanup.busy" : "storage.cleanup.delete", { n: count, bytes })}</button></div>
  </dialog>, doc.body);
}
function RunResult({ run }: { run: StorageCleanupRun }) {
  const { t, locale } = useI18n();
  const label = (key: string) => t(`storage.cleanup.${key}` as MessageKey);
  return <div data-cleanup-result={run.runId} className="space-y-2">
    <p className="text-ui font-medium">{label(run.state)} · {t("storage.cleanup.freed", { bytes: formatBytes(run.freedBytes, locale) })}</p>
    {run.error && <ErrorNote>{run.error}</ErrorNote>}
    <ul>{run.items.map((item) => { const changed = item.code === "changed"; const outcome = changed ? "skipped" : item.outcome ?? item.state; return <li key={item.id} data-cleanup-outcome={outcome} className="border-t border-border py-2 text-meta"><div className="flex flex-wrap justify-between gap-2"><span className="min-w-0 break-all font-mono">{item.path}</span><span>{label(outcome)}</span></div><p className="mt-1 text-muted" title={item.reason ?? undefined}>{cleanupReason(item.code, item.reason, t)}</p>{item.freedBytes > 0 && <p className="mt-1 text-muted">{t("storage.cleanup.freed", { bytes: formatBytes(item.freedBytes, locale) })}</p>}{item.retainedPath && <p className="mt-1 break-all text-warn-text">{t("storage.cleanup.retained", { path: item.retainedPath })}</p>}</li>; })}</ul>
  </div>;
}
/**
 * What a partial preview covers and what can be done next — never a step the page does not offer (owner 2026-12-24:
 * 「请缩小清理范围」 with no way to narrow it). A newer host pages a long stock-tmp listing (cleanable items first):
 * each batch is a preview of its own, deleted on its own; 继续检查 asks for the next one. An older host, or another
 * action that stopped at a budget, only says that the counts cover what was inspected.
 */
// `focus`: this batch came from 继续检查 — the button was replaced while it loaded, so the keyboard lands on the new
// batch's own notice instead of the page body (review b87b8d8fb P3-3).
function PartialNote({ preview, page, busy, focus, onContinue, onRestart, onFocused }: { preview: StorageCleanupPreview; page: number; busy: boolean; focus: boolean; onContinue(): void; onRestart(): void; onFocused(): void }) {
  const { t } = useI18n();
  const note = useRef<HTMLElement | null>(null);
  useEffect(() => { if (!focus || !note.current) return; note.current.focus({ preventScroll: false }); onFocused(); }, [focus, preview.previewId]); // eslint-disable-line react-hooks/exhaustive-deps -- once per batch
  const own = { ref: (el: HTMLElement | null) => { note.current = el; }, tabIndex: -1, "data-cleanup-page": page };
  if (preview.action === "native-cache" && (preview.nextCursor || page > 1)) {
    return <div role="status" className="mt-2 flex flex-wrap items-center gap-2 text-meta text-muted outline-none" data-cleanup-partial="" {...own}>
      <p>{preview.nextCursor ? t("storage.cleanup.nativeMore") : t("storage.cleanup.nativeLast", { n: preview.items.length })}</p>
      <Button reason={busy ? t("storage.cleanup.categoryWait") : null} onClick={preview.nextCursor ? onContinue : onRestart} data-cleanup-continue="">
        {t(preview.nextCursor ? "storage.cleanup.nativeContinue" : "storage.cleanup.nativeRestart")}
      </Button>
    </div>;
  }
  if (preview.nextCursor) {
    const onlyListed = preview.moreEligible === false;
    return <div role="status" className="mt-2 space-y-2 text-meta text-muted outline-none" data-cleanup-partial="" {...own}>
      <p>{t("storage.cleanup.pageNotice", { n: page })}</p>
      <p>{t(onlyListed ? "storage.cleanup.pageRestListed" : "storage.cleanup.pageRestEligible")}</p>
      <Button disabled={busy} onClick={onContinue} data-cleanup-continue="">{t(onlyListed ? "storage.cleanup.pageViewRest" : "storage.cleanup.pageContinue")}</Button>
    </div>;
  }
  if (page > 1) return <p role="status" className="mt-2 text-meta text-muted outline-none" data-cleanup-partial="" {...own}>{t("storage.cleanup.pageLast", { n: page })}</p>;
  if (preview.complete === false) return <p role="status" className="mt-2 text-meta text-muted" data-cleanup-partial="">{t("storage.cleanup.partialNotice")}</p>;
  return null;
}

type PreviewItem = StorageCleanupPreview["items"][number];
const NO_ITEMS: readonly PreviewItem[] = [];

const nativeReasons = new Map<string, MessageKey>([
  ["runtime_claim", "storage.cleanup.nativeBusy"],
  ["session_reference", "storage.cleanup.nativeUsed"],
  ["owner_unknown", "storage.cleanup.nativeOwner"],
  ["native_owner_missing", "storage.cleanup.nativeMissing"],
  ["native_config_unverified", "storage.cleanup.nativeConfig"],
  ["protected_content", "storage.cleanup.nativeProtected"],
]);

function nativeRetentionAdvice(kept: readonly PreviewItem[], label: (key: string) => string, locale: string, more: boolean): string {
  const codes = new Set(kept.map((item) => item.code));
  const unverified = ["owner_unknown", "native_owner_missing", "native_config_unverified"];
  const guidance = [];
  if (unverified.some((code) => codes.has(code))) {
    const all = kept.every((item) => unverified.includes(item.code ?? ""));
    guidance.push(label(all ? "nativeCannotVerify" : "nativeKeepUnverified"));
  }
  if (codes.has("runtime_claim")) guidance.push(label("nativeOnlyBusy"));
  if (codes.has("session_reference")) guidance.push(label("nativeReferenced"));
  if (more) guidance.push(label("nativeNoneMore"));
  return guidance.join(locale.startsWith("zh") ? "" : " ") || label("nativeNone");
}

function NativeSummary({ preview, kept }: { preview: StorageCleanupPreview; kept: readonly PreviewItem[] }) {
  const { t, locale } = useI18n();
  const free = formatBytes(preview.freeableBytes, locale);
  const measured = kept.filter((item) => item.mtime != null);
  const missing = kept.length - measured.length;
  const size = formatBytes(measured.reduce((sum, item) => sum + item.bytes, 0), locale);
  const retained = measured.length ? size : t("storage.cleanup.nativeKeptCount", { n: kept.length });
  const reasons = new Set(kept.map((item) => nativeReasons.get(item.code ?? "") ?? "storage.cleanup.nativeOther"));
  const why = new Intl.ListFormat(locale, { type: "disjunction" }).format([...reasons].map((key) => t(key)));
  return <>
    <p className="mt-2 text-ui font-medium" data-native-summary="">{kept.length
      ? t(missing && measured.length ? "storage.cleanup.nativeAtLeast" : "storage.cleanup.nativeSummary", { free, kept: retained, why })
      : t("storage.cleanup.nativeAll", { free })}</p>
    {missing > 0 && <p className="mt-1 text-meta text-muted">{t("storage.cleanup.nativeUnmeasured", { n: missing })}</p>}
  </>;
}

/**
 * The candidates as a long list (长列表 B, docs/ui/long-list.md): the ones that can be picked first, both parts by path (the
 * daemon's order was its own); the filter on what a row says, the owning agent by the name its row shows.
 */
const SORTS = ["sortSize", "sortOwner", "sortTime"] as const;
type Sort = (typeof SORTS)[number];
const sortLabels: Record<Sort, MessageKey> = {
  sortSize: "storage.cleanup.sortSize",
  sortOwner: "storage.cleanup.sortOwner",
  sortTime: "storage.cleanup.sortTime",
};
function usePreviewList(preview: StorageCleanupPreview | null, hostId: string, sort: Sort | null, items: readonly PreviewItem[], kept = false) {
  const { t, locale } = useI18n();
  const sidebar = useApp((s) => (preview?.action === "stock-tmp" ? sidebarOf(s, hostId) : null));
  const names = useMemo(() => new Map([...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].map((r) => [r.cutexSessionId, r.displayName])), [sidebar]);
  const agentName = (item: PreviewItem) => {
    const id = item.sessionId ?? stockTempOwner(item.reason)?.sessionId;
    return item.agentName ?? (id && (names.get(id) ?? id));
  };
  const byOwner = byName((item: PreviewItem) => agentName(item) ?? "\uffff", locale);
  const modified = (item: PreviewItem) => item.mtime ? Date.parse(item.mtime) : Number.MAX_SAFE_INTEGER;
  const byPath = byName((item: PreviewItem) => item.path, locale);
  const list = usePagedList(items, {
    id: kept ? "storage.cleanup.kept" : "storage.cleanup.items",
    order: sort ?? "",
    compare: (a, b) => (sort === "sortSize" ? b.bytes - a.bytes : sort === "sortOwner" ? byOwner(a, b) : sort === "sortTime" ? modified(a) - modified(b) : Number(b.eligible) - Number(a.eligible)) || byPath(a, b),
    text: (item) => [item.path, cleanupReason(item.code, item.reason, t), item.reason, t(item.eligible ? "storage.cleanup.eligible" : "storage.cleanup.blocked"), item.sessionId, agentName(item), item.revertId, item.beforeTurnId],
  });
  // A new preview starts with no filter and its first page.
  const { setQuery } = list;
  const previewId = preview?.previewId;
  useEffect(() => { setQuery(""); }, [previewId]); // eslint-disable-line react-hooks/exhaustive-deps -- once per preview
  return list;
}

/** The candidates' own sub-page (长列表 batch 1): the filter, the ticks and the pager; the card says only how many. */
function PreviewItems({ preview, list, selected, locked, controller, hostId, sort }: { preview: StorageCleanupPreview; list: PagedList<PreviewItem>; selected: readonly string[]; locked: boolean; controller: CleanupController; hostId: string; sort: Sort | null }) {
  const { t, locale } = useI18n();
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const label = (key: string) => t(`storage.cleanup.${key}` as MessageKey);
  if (!list.total) return null;
  return <div data-cleanup-items=""><SettingsGroup agents="none" source="host"><ListSubPage id={settingsAnchorId("storage-cleanup-items")} query={list.query} onQuery={list.setQuery} order={!sort ? t("list.order.eligibleFirst") : preview.action === "native-cache" ? label(sort) : t("storage.cleanup.sortBatch", { order: label(sort) })} view={list.view}
    empty={list.matched.length ? undefined : <FilterNone />} pager={<ListPager list={list} />}>
    {list.rows.map((item) => <div key={item.id} className="-mx-4 border-b border-border px-4 py-2 text-meta last:border-b-0"><label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={selectedSet.has(item.id)} disabled={!item.eligible || locked} onChange={(event) => controller.select(item.id, event.target.checked)} /><span className="min-w-0 flex-1" data-cleanup-item={item.code ?? ""}>{preview.action === "stock-tmp" ? <StockTempOwner item={item} hostId={hostId} /> : sort && <span className="block break-all text-ui font-medium">{item.agentName ?? item.sessionId ?? label("unknownOwner")}</span>}{preview.action === "history-reverts" && <RecoveryInfo item={item} />}<span className="block break-all font-mono">{item.path}</span><span className="mt-1 flex flex-wrap gap-x-3 text-muted"><span>{formatBytes(item.bytes, locale)}</span><span>{t("storage.cleanup.files", { n: item.files })}</span><span>{label(item.eligible ? "eligible" : "blocked")}</span></span>{preview.action !== "native-cache" && <span className="mt-1 block text-muted" title={item.reason ?? undefined}>{cleanupReason(item.code, item.reason, t)}</span>}{item.mtime && <span className="mt-1 block text-subtle">{t("storage.cleanup.mtime", { time: new Date(item.mtime).toLocaleString(locale) })}</span>}</span></label></div>)}
  </ListSubPage></SettingsGroup></div>;
}

function KeptNativeItems({ items, preview, sort, hostId }: { items: readonly PreviewItem[]; preview: StorageCleanupPreview; sort: Sort | null; hostId: string }) {
  const { t, locale } = useI18n();
  const list = usePreviewList(preview, hostId, sort, items, true);
  if (!items.length) return null;
  return <details className="mt-3 min-w-0" data-native-kept="">
    <summary className="cursor-pointer py-2 text-ui font-medium">{t("storage.cleanup.nativeKept", { n: items.length })}</summary>
    <SettingsGroup agents="none" source="host">
      <ListSubPage id={settingsAnchorId("storage-native-kept")} query={list.query} onQuery={list.setQuery}
        order={sort ? t(sortLabels[sort]) : t("storage.cleanup.native-cache")} view={list.view}
        empty={list.matched.length ? undefined : <FilterNone />} pager={<ListPager list={list} />}>
        {list.rows.map((item) => <div key={item.id} data-cleanup-item={item.code ?? ""} className="border-b border-border py-3 text-meta last:border-b-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="break-all text-ui font-medium">{item.agentName ?? item.sessionId ?? t("storage.cleanup.unknownOwner")}</span>
            <span>{item.mtime == null ? t("storage.cleanup.nativeUnknownSize") : formatBytes(item.bytes, locale)}</span>
          </div>
          <p className="mt-1 text-muted">{item.code === "owner_unknown" ? t("storage.cleanup.nativeUnverified") : cleanupReason(item.code, item.reason, t)}</p>
          <p className="mt-1 break-all font-mono text-subtle">{item.path}</p>
          {item.mtime && <p className="mt-1 text-subtle">{t("storage.cleanup.files", { n: item.files })} · {t("storage.cleanup.mtime", { time: new Date(item.mtime).toLocaleString(locale) })}</p>}
        </div>)}
      </ListSubPage>
    </SettingsGroup>
  </details>;
}

/** 清理记录: newest first (the host's order was its own), a filter on the action, state and time a row shows. */
// A record whose 详情 could not be read (review f9c359c46 P2-4): said under its row while it is readable there, in the
// list's bar with the record's name otherwise (lib/failedAway; the controller keeps the one failure).
function CleanupHistory({ all, history, connected, controller, label, runError }: { all: boolean; history: readonly StorageCleanupRun[]; connected: boolean; controller: CleanupController; label(key: string): string; runError: { runId: string; text: string } | null }) {
  const { t, locale } = useI18n();
  const when = (run: StorageCleanupRun) => run.createdAt ?? run.startedAt ?? null;
  const LINE = "data-cleanup-run-failed";
  const unread = useUnreadLines(runError ? [runError.runId] : [], LINE);
  const failText = runError && t("storage.cleanup.runFailed", { error: runError.text });
  const failed = runError && history.find((run) => run.runId === runError.runId);
  const runName = (run: StorageCleanupRun | undefined) => run ? `${run.action ? label(run.action) : label("unknownAction")} · ${when(run) ? new Date(when(run)!).toLocaleString(locale) : run.runId}` : runError?.runId ?? "";
  const notes = (rows: readonly StorageCleanupRun[]) => !runError || !failText ? [] : failedAway([[runError.runId, failText]], new Set(rows.map((run) => run.runId)), unread)
    .map(([id, text]) => ({ id, name: t("list.failedNamed", { name: runName(failed ?? undefined) }), text, dismiss: t("list.dismiss"), onDismiss: () => controller.clearRunError() }));
  return <div data-cleanup-history="">
    <ListCard all={all} items={history} id="storage.cleanup.runs" anchor={settingsAnchorId("storage-cleanup-runs-all")} compare={byNewest(when)}
      text={(run) => [run.action ? label(run.action) : label("unknownAction"), label(run.state), when(run) ? new Date(when(run)!).toLocaleString(locale) : null, run.error, run.runId]}
      basis={t("list.order.newest")} order={t("list.order.newest")} empty={label("noHistory")}
      onAll={() => useApp.getState().openSettings("storage", { sub: "runs" })} away={{ attr: "data-cleanup-run-failed-away", notes }}
      row={(run) => <div key={run.runId} className="-mx-4 flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-meta last:border-b-0" data-cleanup-run={run.runId}><span className="min-w-0 flex-1">{run.action ? label(run.action) : label("unknownAction")} · {label(run.state)}<span className="block text-subtle">{run.createdAt || run.startedAt ? new Date(run.createdAt ?? run.startedAt!).toLocaleString(locale) : run.runId}</span>{run.error && <span className="mt-1 block break-words text-warn-text">{run.error}</span>}</span><span>{formatBytes(run.freedBytes, locale)}</span><Button disabled={!connected} onClick={() => { void controller.loadRun(run.runId); }}>{label("details")}</Button>{runError?.runId === run.runId && failText && <p role="alert" className="w-full text-meta text-danger-text" data-cleanup-run-failed={run.runId}>{failText}</p>}</div>} />
  </div>;
}

/**
 * `view`: the card (the form, the preview's summary and 「全部（M）›」, the newest records), or one of its sub-pages —
 * `items` the candidates to tick and delete, `runs` every record (长列表 batch 1, docs/ui/long-list.md).
 */
export function CleanupSection({ stockTmp = false, view = "card" }: { stockTmp?: boolean; view?: "card" | "items" | "runs" }) {
  const cleanup = useCleanup(); const { t, locale } = useI18n();
  // The form shows what the kept preview was asked with (it outlives this card, review 4157ce3b3 P2-1).
  const asked = cleanup.preview ? cleanup.previewRequest ?? null : null;
  const [action, setAction] = useState<StorageCleanupAction>(() => asked && (!isCategory(asked.action) || (!cleanup.categories && asked.action === "stock-tmp")) ? asked.action : "orphan-homes");
  const [days, setDays] = useState(() => asked?.action === "old-logs" ? asked.olderThanDays ?? 30 : 30);
  const [age, setAge] = useState(() => asked?.action === "history-reverts" ? asked.olderThanDays ?? 30 : 30);
  const [sort, setSort] = useState<Sort>("sortSize");
  const [confirming, setConfirming] = useState(false);
  // 继续检查 was pressed here: the next batch's notice takes the focus.
  const [continued, setContinued] = useState(false);
  const { controller } = cleanup;
  // Only old copies enter the list. The category measurement still includes
  // the retained portion; the summary counts only this filtered batch.
  const preview = useMemo(() => {
    const result = cleanup.preview;
    return result?.action === "history-reverts"
      ? { ...result, items: result.items.filter((item) => item.code !== "recent") }
      : result;
  }, [cleanup.preview]);
  const categorySort = cleanup.categories && preview && isCategory(preview.action) ? sort : null;
  // Split before sorting and pagination. A retained row never takes a selectable slot or enters consent.
  const native = preview?.action === "native-cache";
  const { choices, kept } = useMemo(() => {
    if (!native || !preview) return { choices: preview?.items ?? NO_ITEMS, kept: NO_ITEMS };
    return { choices: preview.items.filter((item) => item.eligible), kept: preview.items.filter((item) => !item.eligible) };
  }, [native, preview]);
  const list = usePreviewList(preview, cleanup.hostId, categorySort, choices);
  // What a cleanup sends (review d1124d583 P1): only what is ticked and on screen — the candidates' sub-page, its page.
  // Another page and rows the filter hides are out of it; the count, size, buttons and the confirmation all say this
  // same set. The card shows no rows and sends nothing; it says how many are ticked in all.
  const shownIds = view === "items" ? list.rows.map((item) => item.id) : [];
  const shownSet = new Set(shownIds);
  const selected = view === "items" ? cleanup.selected.filter((id) => shownSet.has(id)) : cleanup.selected;
  const now = useNow(!!preview);
  // Another host, filter, page or page size drops an armed confirmation even when the ticked rows stay the same (§4).
  const signature = `${cleanup.hostId}:${preview?.previewId ?? ""}:${JSON.stringify(selected)}:${cleanup.allowed}:${view === "items" ? `${list.view}:${list.page}` : ""}`;
  const [armed, setArmed] = useArmed(signature);
  const host = useApp((s) => s.hosts?.hosts.find((h) => h.id === cleanup.hostId)?.label ?? cleanup.hostId);
  useEffect(() => { setConfirming(false); setArmed(false); }, [signature, setArmed]);
  // 归档 → 存储 (lib/storageLinks): the card comes up with 已归档副本的可再生文件 picked, nothing previewed yet.
  useOnSettingsReveal(STORAGE_ANCHOR.cleanup, () => { if (locked) return; setAction("retired-homes"); controller.clearPreview(); });
  const running = cleanup.run?.state === "running" || cleanup.history.some((run) => run.state === "running");
  const locked = cleanup.executing || !!cleanup.pending || running || !!cleanup.measuring;
  const expired = !!preview && Date.parse(preview.expiresAt) <= now;
  const bytes = preview ? formatBytes(selectedBytes(preview, selected), locale) : "—";
  const label = (key: string) => t(`storage.cleanup.${key}` as MessageKey);
  const error = (value: string) => value.startsWith("storage.cleanup.") ? t(value as MessageKey) : value;
  if (!cleanup.supported) return null;
  const medium = () => { if (!cleanup.allowed || expired) return; if (!armed) setArmed(true); else { setArmed(false); void controller.execute(undefined, shownIds); } };
  // The form is ordinary rows (清理内容 / 日志保留天数, each a select) with 预览清理 at the end of the last one.
  const retentionAdvice = native && !choices.length && (kept.length || preview.nextCursor)
    ? nativeRetentionAdvice(kept, label, locale, !!preview.nextCursor) : null;
  const blockedReason = expired ? label("expired") : locked ? label("categoryWait") : selected.length ? null
    : retentionAdvice ? retentionAdvice
    : native && !choices.length ? label("nativeNoneEmpty")
    : native && !list.matched.length ? label("nativeNoMatch") : label("chooseFirst");
  const summary = preview && <>
    <h3 className="text-title" data-cleanup-preview-of={native ? preview.action : undefined}>{label(native ? "native-cache" : "previewTitle")}</h3>
    {native && <NativeSummary preview={preview} kept={kept} />}
    {retentionAdvice && <p className="mt-2 text-ui" data-native-retention-advice="">{retentionAdvice}</p>}
    {preview.action === "orphan-homes" && <p className="mt-2 text-ui text-warn-text">{t("storage.cleanup.orphanHint")}</p>}
    {categorySort && isCategory(preview.action) && <>
      <p className="mt-1 text-meta">{t(categoryHints[preview.action])}</p>
      {preview.action === "history-reverts" && <p className="mt-1 text-meta">{t("storage.cleanup.categoryAge", { n: cleanup.previewRequest?.olderThanDays ?? 30 })}</p>}
      {!native && <p className="mt-2 text-ui">{t(preview.items.some((item) => item.mtime === null) ? "storage.cleanup.categoryPartial" : "storage.cleanup.categoryBytes", { size: formatBytes(preview.items.reduce((sum, item) => sum + item.bytes, 0), locale), free: formatBytes(preview.freeableBytes, locale) })}</p>}
      {view === "items" && (!native || choices.length > 1) && <SettingRow agents="none" source="host" label={label("sort")}>
        <Select<Sort> label={label("sort")} value={sort} options={SORTS.map((value) => ({ value, label: t(sortLabels[value]) }))} onChange={setSort} />
      </SettingRow>}
    </>}
    {/* What this preview is of: the action, and for old logs the days it was asked with. */}
    {!native && <p className="mt-1 text-meta text-muted" data-cleanup-preview-of={preview.action}>{preview.action === "old-logs" && cleanup.previewRequest?.olderThanDays ? t("storage.cleanup.previewOfDays", { action: label(preview.action), days: t("storage.cleanup.dayOption", { n: cleanup.previewRequest.olderThanDays }) }) : t("storage.cleanup.previewOf", { action: label(preview.action) })}</p>}
    <PartialNote preview={preview} page={cleanup.previewPage ?? 1} busy={locked || cleanup.loading} focus={continued && (cleanup.previewPage ?? 1) > 1} onRestart={() => { setContinued(false); void controller.preview({ action: preview.action }); }} onFocused={() => setContinued(false)} onContinue={() => { setContinued(true); void controller.continuePreview(); }} />
    {view === "items" && categorySort && choices.length > 0 && <p className="mt-2 text-meta text-muted">{label(native ? "nativeScope" : "scopeNote")}</p>}
    {(!native || choices.length > 0) && <p className="mt-2 text-ui font-medium">{t(preview.action === "vacuum" ? "storage.cleanup.vacuumTotal" : "storage.cleanup.total", { n: selected.length, bytes })}</p>}
    {preview.action === "vacuum" && <p className="mt-1 text-meta text-muted">{t(preview.complete === false ? "storage.cleanup.partialVacuumEstimate" : "storage.cleanup.vacuumEstimate", { bytes: formatBytes(preview.freeableBytes, locale) })}</p>}
    <p className="mt-1 text-meta text-subtle">{t("storage.cleanup.expires", { time: new Date(preview.expiresAt).toLocaleTimeString(locale) })}</p>
    {!preview.items.length && <p className="mt-3 text-ui text-muted">{label(preview.complete === false ? "partialEmpty" : "empty")}</p>}
  </>;
  const notes = <>
    {cleanup.executing && <p role="status" className="mt-3 text-ui text-muted">{label("busy")}</p>}
    {cleanup.error && <div className="mt-3"><ErrorNote>{error(cleanup.error)}</ErrorNote></div>}
    {cleanup.pending && !cleanup.executing && <div className="mt-3 space-y-2"><p className="text-ui text-warn-text">{label("uncertain")}</p><Button disabled={!cleanup.allowed || cleanup.executing} onClick={() => { void controller.retry(); }}>{label(cleanup.executing ? "busy" : "retry")}</Button></div>}
  </>;
  const confirmation = confirming && preview && cleanup.allowed && <SettingsGroup agents="none" source="host"><DeleteConfirmation key={signature} preview={preview} selected={selected} count={selected.length} bytes={bytes} host={host} busy={cleanup.executing} expired={expired} close={() => setConfirming(false)} submit={(text) => { setConfirming(false); void controller.execute(text, shownIds); }} /></SettingsGroup>;
  if (view === "runs") return <div data-storage-cleanup="">
    {cleanup.run && <Section title={label("result")}><RunResult run={cleanup.run} /></Section>}
    {cleanup.historyError && <ErrorNote>{cleanup.historyError}</ErrorNote>}
    <CleanupHistory all history={cleanup.history} connected={cleanup.connected} controller={controller} label={label} runError={cleanup.runError ?? null} />
  </div>;
  if (view === "items") return <div data-storage-cleanup="" data-cleanup-subpage="">
    <Section title={label("title")} hint={t("storage.cleanup.target", { host })}><SettingsGroup agents="none" source="host">
      {notes}
      {!preview || !cleanup.allowed ? (cleanup.run ? <RunResult run={cleanup.run} /> : <EmptyState>{label("noPreview")}</EmptyState>) : <div className="py-3" data-cleanup-preview={preview.previewId}>
        {summary}
        {expired && <p role="status" className="mt-2 text-ui text-warn-text">{label("expired")}</p>}
        <div className="mt-3">{highRisk(preview) ? <Button reason={blockedReason} onClick={() => setConfirming(true)}>{label("confirm")}</Button> : <button type="button" disabled={!selected.length || locked || expired} onClick={medium} className={armed ? ARMED_FORM_BUTTON : "rounded-ctl border border-border bg-surface-2 px-3 py-1.5 text-ui disabled:opacity-40"}>{t(preview.action === "vacuum" ? armed ? "storage.cleanup.confirmVacuum" : "storage.cleanup.startVacuum" : armed ? "storage.cleanup.confirmMedium" : "storage.cleanup.delete", { n: selected.length, bytes })}</button>}</div>
      </div>}
    </SettingsGroup></Section>
    {preview && cleanup.allowed && <PreviewItems preview={preview} sort={categorySort} list={list} selected={cleanup.selected} locked={locked} controller={controller} hostId={cleanup.hostId} />}
    {native && preview && cleanup.allowed && <KeptNativeItems key={preview.previewId} items={kept} preview={preview} sort={categorySort} hostId={cleanup.hostId} />}
    {confirmation}
  </div>;
  const previewCard = preview && cleanup.allowed && <div className="mt-4 border-t border-border pt-3" data-cleanup-preview={preview.previewId}>
        {summary}
        {expired && <p role="status" className="mt-2 text-ui text-warn-text">{label("expired")}</p>}
        {/* The rows, the ticks and 删除 are on the sub-page: what is sent is what was on screen there. */}
        {!!preview.items.length && <div className="mt-2"><SubPageRow title={t("list.all", { n: preview.items.length })} summary={native && !choices.length ? t("storage.cleanup.nativeKept", { n: kept.length }) : label("pickThere")} onOpen={() => useApp.getState().openSettings("storage", { sub: "cleanup" })} /></div>}
      </div>;
  const previewButton = <Button disabled={locked || cleanup.loading} onClick={() => { void controller.preview({ action, ...(action === "old-logs" ? { olderThanDays: days } : {}) }); }}>{label(cleanup.loading ? "previewing" : "preview")}</Button>;
  return <div data-storage-cleanup="">
    {cleanup.categories && cleanup.allowed && !cleanup.pending && <Section id={settingsAnchorId("storage-categories")} title={label("categoryTitle")} hint={label("categoryHelp")}
      actions={<Button disabled={locked || cleanup.loading} title={locked || cleanup.loading ? label("categoryWait") : undefined} onClick={() => void controller.measure(age)}>{label(cleanup.measuring ? "categoryScanning" : "categoryScan")}</Button>}>
      {CATEGORIES.map((key) => {
        const total = cleanup.totals?.[key];
        const recovery = key === "history-reverts";
        return <SettingRow key={key} agents="none" source="host" label={label(key)} hint={<>
          <span className="block">{t(categoryHints[key])}</span>
          {total && (!recovery || total.days === age) && <span className="mt-1 block font-medium text-foreground" data-category-bytes={key}>
            {t(total.partial ? "storage.cleanup.categoryPartial" : "storage.cleanup.categoryBytes", { size: formatBytes(total.bytes, locale), free: formatBytes(total.free, locale) })}
          </span>}
        </>}>
          {recovery && <Select label={label("categoryDays")} width="w-24" disabled={locked || cleanup.loading} value={String(age)} options={[14, 30, 90].map((n) => ({ value: String(n), label: t("storage.cleanup.dayOption", { n }) }))} onChange={(next) => { setAge(Number(next)); if (preview?.action === key) controller.clearPreview(); }} />}
          <Button data-category-preview={key} disabled={locked || cleanup.loading} title={locked || cleanup.loading ? label("categoryWait") : label("categoryPick")} onClick={() => void controller.preview({ action: key, ...(recovery ? { olderThanDays: age } : {}) })}>{label(cleanup.loading ? "previewing" : "preview")}</Button>
        </SettingRow>;
      })}
      {categorySort && previewCard}
    </Section>}
    <Section id={settingsAnchorId(STORAGE_ANCHOR.cleanup)} title={label("title")} hint={<><span className="block">{label("hint")}</span><span className="block">{t("storage.cleanup.target", { host })}</span></>}>
      <SettingsGroup agents="none" source="host">
      {!cleanup.allowed ? <EmptyState>{label("desktopOnly")}</EmptyState> : cleanup.pending ? null : <>
        <SettingRow agents="none" source="host" label={label("action")} hint={HINTS[action] ? label(HINTS[action]) : undefined}>
          <Select<StorageCleanupAction> label={label("action")} width={FIELD_W.model} value={action} disabled={locked || cleanup.loading} options={actionsFor(stockTmp && !cleanup.categories).map((id) => ({ value: id, label: label(id) }))} onChange={(next) => { setAction(next); controller.clearPreview(); }} />
          {action !== "old-logs" && previewButton}
        </SettingRow>
        {action === "old-logs" && <SettingRow agents="none" source="host" label={label("days")}>
          <Select label={label("days")} value={String(days)} disabled={locked || cleanup.loading} options={[7, 30, 90].map((n) => ({ value: String(n), label: t("storage.cleanup.dayOption", { n }) }))} onChange={(next) => { setDays(Number(next)); controller.clearPreview(); }} />
          {previewButton}
        </SettingRow>}
      </>}
      {notes}
      {!categorySort && previewCard}
      </SettingsGroup>
    </Section>
    {cleanup.run && <Section title={label("result")}><RunResult run={cleanup.run} /></Section>}
    <Section title={label("history")} actions={<Button disabled={!cleanup.connected || cleanup.historyLoading} onClick={() => { void controller.loadHistory(); }}>{label("refreshHistory")}</Button>}>
      {cleanup.historyError && <ErrorNote>{cleanup.historyError}</ErrorNote>}
      {cleanup.historyLoaded && !cleanup.historyLoading && !cleanup.historyError && !cleanup.history.length && <EmptyState>{label("noHistory")}</EmptyState>}
      <CleanupHistory all={false} history={cleanup.history} connected={cleanup.connected} controller={controller} label={label} runError={cleanup.runError ?? null} />
    </Section>
  </div>;
}

export function CleanupItemsSubPage() {
  useScrollToSettingsAnchor();
  return <CleanupSection view="items" />;
}
export function CleanupRunsSubPage() {
  useScrollToSettingsAnchor();
  return <CleanupSection view="runs" />;
}
