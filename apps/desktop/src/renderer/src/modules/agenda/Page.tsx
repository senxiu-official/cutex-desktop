// 项目 › 议程 (project.tab; design §五): the project's agendas — 进行中 by default, 已暂停 / 已关闭 / 全部 on demand —
// pinned first. Wide: the list beside the selected agenda; narrow: one column, the detail with 返回列表 (the list keeps
// its scroll). 新建议程 works in an empty project and whoever else is online (the owner's own action).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { resizeObserverFor } from "../../lib/ownerWindow";
import { Button } from "../../components/Button";
import { useI18n } from "../../i18n";
import type { ProjectTabProps } from "../slots";
import { AGENDA_LIMITS, type AgendaSummary } from "../../../../shared/agendas";
import { useAct } from "./act";
import { AgendaDetailView } from "./Detail";
import { oneLine, sortAgendas, readFailed } from "./model";
import { agendaStateWord, StateTag, StatusMeta, ReadState } from "./parts";
import { useLongList } from "../../lib/longList";
import { FilterNone, LongListBar } from "../../components/LongListBar";
import { matchesFilter } from "../../lib/listFilter";
import { loadList, newActionId, takeIntent, useAgendaList, useAgendaOn, useAgendaSettings, type ListFilter } from "./store";
import { AgendaSwitch } from "./Switch";

const FILTERS: readonly ListFilter[] = ["open", "paused", "closed", "all"];
const FILTER_KEY = { open: "agenda.filter.open", paused: "agenda.filter.paused", closed: "agenda.filter.closed", all: "agenda.filter.all" } as const;
const EMPTY_KEY = { open: "agenda.empty", paused: "agenda.empty.paused", closed: "agenda.empty.closed", all: "agenda.empty.all" } as const;
/** Below this width the page is one column (the Shelf's project view, a portrait screen). */
const WIDE_PX = 720;

export function AgendaPage({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const on = useAgendaOn(hostId, projectId);
  const settings = useAgendaSettings(hostId, projectId);
  // Off (or not known yet): the switch, so the tab is never a blank page.
  if (!on) return <div className="mx-auto min-h-0 w-full max-w-2xl overflow-y-auto p-4" data-agenda-page="off">{settings?.status === "loading" ? <p className="text-sm text-subtle">{t("agenda.loading")}</p> : <AgendaSwitch hostId={hostId} projectId={projectId} />}</div>;
  return <Agendas hostId={hostId} projectId={projectId} />;
}

function Agendas({ hostId, projectId }: ProjectTabProps) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<ListFilter>("open");
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // null until measured: a narrow page must not start on an agenda chosen as if it were wide.
  const [measured, setWide] = useState<boolean | null>(null);
  const wide = measured !== false;
  const box = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const listEl = useRef<HTMLDivElement>(null);
  const read = useAgendaList(hostId, projectId, filter);
  const list = read?.value;
  const all = list ? sortAgendas(list.items) : [];
  // 长列表 C (docs/ui/long-list.md): a filter on the title, status line and state word once long; the host lists at most
  // 100, so with more it filters what is loaded and says so.
  const search = useLongList(all, { page: Infinity, text: (a) => [a.title, a.statusLine, agendaStateWord(t, a.state)] });
  const rows = search.matched;
  // An older host's whole-order pin writes use the whole list read, not what the text filter shows (review baad8760d
  // P1); a move on a host with project-agenda-pin-ops-v1 goes next to the pinned row shown (`rows`).
  const loadedOnly = !!list?.nextCursor;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWide(el.getBoundingClientRect().width >= WIDE_PX);
    // From the page's own window (a desk window checks its observers there).
    const ro = resizeObserverFor(el, ([e]) => setWide((e?.contentRect.width ?? WIDE_PX) >= WIDE_PX));
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  // A card / a delegation line opened this page on one agenda or on 新建.
  useEffect(() => {
    const intent = takeIntent(hostId, projectId);
    if (intent?.kind === "new") setCreating(true);
    else if (intent?.kind === "open") { setSelected(intent.agendaId); setFilter("all"); }
  }, [hostId, projectId]);
  // Wide: something is always selected when there is a row.
  useEffect(() => {
    if (measured === true && !selected && !creating && rows[0]) setSelected(rows[0].agendaId);
  }, [measured, selected, creating, rows]);
  // Narrow: back to the list keeps where it was.
  useLayoutEffect(() => { if (!selected && listEl.current) listEl.current.scrollTop = listScroll.current; }, [selected]);

  const pick = (id: string) => { listScroll.current = listEl.current?.scrollTop ?? 0; setCreating(false); setSelected(id); };
  const canCreate = list ? list.allowedActions.includes("create") : false;
  const showList = wide || (!selected && !creating);
  const showDetail = wide || !!selected || creating;

  return (
    // The project page gives it the height left (PageFill): the states and 新建 stay above both columns, each column
    // scrolls by itself under its own head (owner 12-31 scroll audit). No minimum height: a short window keeps it inside.
    <div ref={box} className="flex min-h-0 min-w-0 flex-1 flex-col" data-agenda-page={wide ? "wide" : "narrow"}>
      {/* The project page's toolbar row: its gutters come from the page (docs/ui/page-layout.md). */}
      <div className="mb-4 flex min-h-7 shrink-0 flex-wrap items-center gap-2">
        <div className="flex gap-1" role="tablist" aria-label={t("agenda.tab")}>
          {FILTERS.map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => { setFilter(f); setSelected(null); }} data-agenda-filter={f}
              className={`press rounded-md px-2 py-0.5 text-xs ${filter === f ? "bg-surface-2 font-medium text-foreground" : "text-subtle hover:text-foreground"}`}>{t(FILTER_KEY[f])}</button>
          ))}
        </div>
        <Button size="sm" variant="primary" className="ml-auto" disabled={!canCreate} title={canCreate ? undefined : t("agenda.notAllowed")} onClick={() => { setSelected(null); setCreating(true); }} data-agenda-create=""><Icon name="add" size="xs" />{t("agenda.new")}</Button>
      </div>
      <div className={`flex min-h-0 flex-1 ${wide ? "divide-x divide-border" : ""}`}>
        {showList && (
          <div className={`${wide ? "w-80 shrink-0 pr-2" : "flex-1"} flex min-h-0 min-w-0 flex-col`} data-agenda-list="">
            {/* The filter stays above the rows; the rows scroll (the list keeps its place, narrow 返回列表 included). */}
            <div className="shrink-0">
              <ReadState read={read} onReload={() => void loadList(hostId, projectId, filter)} className="px-2 py-2" />
              <div className="px-2 empty:hidden"><LongListBar list={search} loadedOnly={loadedOnly} /></div>
            </div>
            <div ref={listEl} className="min-h-0 flex-1 overflow-y-auto pb-3" data-agenda-list-scroll="">
              {search.query && search.total > 0 && !rows.length && <div className="px-2"><FilterNone loadedOnly={loadedOnly} /></div>}
              {list && all.length === 0 && !readFailed(read) && <p className="px-2 py-2 text-sm text-subtle" data-agenda-list-empty="">{t(EMPTY_KEY[filter])}</p>}
              {rows.map((a) => <ListRow key={a.agendaId} a={a} active={a.agendaId === selected && !creating} onPick={() => pick(a.agendaId)} />)}
            </div>
          </div>
        )}
        {showDetail && (
          // The detail scrolls under its own head (title, 更新现状, 编辑, 更多, 返回列表: modules/agenda/Detail).
          <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-agenda-pane="">
            {creating
              ? <NewAgenda hostId={hostId} projectId={projectId} onCancel={() => setCreating(false)} onCreated={(id, words) => { setCreating(false); setFilter("open"); setSelected(id); if (!matchesFilter(search.query, ...words, agendaStateWord(t, "open"))) search.setQuery(""); }} back={!wide} />
              : selected
                ? <AgendaDetailView hostId={hostId} projectId={projectId} agendaId={selected} siblings={all} shown={rows} pinned={list?.pinned ?? null} orderRevision={list?.orderRevision ?? 0} canPin={!!list?.allowedActions.includes("setPinOrder")} onBack={wide ? undefined : () => setSelected(null)} />
                : null}
          </div>
        )}
      </div>
    </div>
  );
}

function ListRow({ a, active, onPick }: { a: AgendaSummary; active: boolean; onPick(): void }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onPick} aria-current={active || undefined} data-agenda-list-row={a.agendaId}
      className={`press mb-0.5 flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-1.5 text-left ${active ? "bg-accent/10" : "hover:bg-surface-2/60"}`}>
      <span className="mt-1 inline-flex w-3.5 shrink-0 justify-center text-attention">{a.pinOrder !== null && <Icon name="star" size="xs" fill="currentColor" label={t("agenda.pinned")} />}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5"><span className="min-w-0 truncate text-sm font-medium">{a.title}</span><StateTag state={a.state} /></span>
        <span className={`truncate text-xs ${a.statusLine ? "text-muted" : "text-subtle"}`}>{a.statusLine ?? t("agenda.noStatus")}</span>
        <StatusMeta a={a} />
      </span>
    </button>
  );
}

const FIELD = "w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent";

/** `onCreated`: the new agenda's id and the words its row will show (a filter that would hide it is cleared). */
function NewAgenda({ hostId, projectId, onCancel, onCreated, back }: { hostId: string; projectId: string; onCancel(): void; onCreated(id: string, words: string[]): void; back: boolean }) {
  const { t } = useI18n();
  const act = useAct(hostId, projectId);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [status, setStatus] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  // One action ID for this form: a retry after a lost reply returns the agenda already made.
  const actionId = useRef(newActionId());
  const ok = !!oneLine(title, AGENDA_LIMITS.title) && !!oneLine(goal, AGENDA_LIMITS.goal);
  const submit = async () => {
    setTried(true);
    if (!ok) return;
    setBusy(true);
    const s = oneLine(status, AGENDA_LIMITS.statusLine);
    const r = await act({ op: "create", actionId: actionId.current, title: oneLine(title, AGENDA_LIMITS.title), goal: oneLine(goal, AGENDA_LIMITS.goal), ...(s ? { statusLine: s } : {}), ...(notes.trim() ? { notes } : {}) });
    setBusy(false);
    if (r.ok && r.value.agendaId) onCreated(r.value.agendaId, [oneLine(title, AGENDA_LIMITS.title), s ?? ""]);
  };
  return (
    <form className="min-h-0 max-w-xl flex-1 space-y-2 overflow-y-auto p-4" data-agenda-new-form="" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {back && <button type="button" onClick={onCancel} className="press mb-1 inline-flex items-center gap-1 text-xs text-subtle hover:text-foreground"><Icon name="back" size="xs" />{t("agenda.back")}</button>}
      <h2 className="text-base font-semibold">{t("agenda.new")}</h2>
      <label className="block text-xs text-subtle">{t("agenda.field.title")}<input className={FIELD} value={title} maxLength={AGENDA_LIMITS.title} placeholder={t("agenda.form.titlePh")} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
      <label className="block text-xs text-subtle">{t("agenda.field.goal")}<input className={FIELD} value={goal} maxLength={AGENDA_LIMITS.goal} placeholder={t("agenda.form.goalPh")} onChange={(e) => setGoal(e.target.value)} /></label>
      <label className="block text-xs text-subtle">{t("agenda.field.status")}<input className={FIELD} value={status} maxLength={AGENDA_LIMITS.statusLine} placeholder={t("agenda.form.statusPh")} onChange={(e) => setStatus(e.target.value)} /></label>
      <label className="block text-xs text-subtle">{t("agenda.field.notes")}<textarea className={`${FIELD} min-h-[6rem] font-mono text-xs`} value={notes} placeholder={t("agenda.form.notesHint")} onChange={(e) => setNotes(e.target.value)} /></label>
      {tried && !ok && <p className="text-caption text-danger" role="alert">{t("agenda.form.required")}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <Button size="sm" onClick={onCancel}>{t("agenda.cancel")}</Button>
        <Button size="sm" variant="primary" type="submit" disabled={busy}>{t("agenda.new")}</Button>
      </div>
    </form>
  );
}
