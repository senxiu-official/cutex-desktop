// One agenda (design §五): 目标, 现状 with its author and date (and the two marks), 笔记 in Markdown, 参考, 最近结果 and
// 委托记录 — returned / accepted / reviewed / activated kept apart, unknown codes raw. The owner edits title, goal,
// status, notes and references here, pauses / closes / reopens and pins it; a pause or close offers 撤销 (no confirm:
// nothing here is irreversible). What the host does not allow is disabled with the reason on hover; one the owner
// closed only offers 重新打开 until then. A shared viewer gets the summary view: title, state and status, nothing else.
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { Button } from "../../components/Button";
import { Markdown } from "../../components/Markdown";
import { useI18n, type MessageKey } from "../../i18n";
import { openMenuFrom, type MenuEntry } from "../../lib/contextMenu";
import { openDelegationDetail } from "../../lib/delegationOpen";
import { showShelfToast } from "../../lib/shelves";
import { offerUndo } from "../../lib/undoToast";
import { withCode } from "../../lib/unknownCode";
import { AGENDA_LIMITS, AGENDA_PIN_OPS_FEATURE, type AgendaDetail, type AgendaState, type AgendaSummary } from "../../../../shared/agendas";
import { notesBytes, oneLine, pinNeighbour, pinOrderMoved, pinOrderWith, timelineRows, readFailed } from "./model";
import { Day, StateTag, StatusMeta, ReadState } from "./parts";
import { useActorName } from "./names";
import { RefList } from "./Refs";
import { useAct } from "./act";
import { loadDetail, loadEvents, newActionId, pinAllowedNow, useAgendaDetail, useAgendaEvents } from "./store";
import { featuresOf, useApp } from "../../store";

const FIELD = "w-full min-w-0 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent";
const LABEL = "w-16 shrink-0 pt-0.5 text-xs text-subtle";
const SOURCE_KEY = { explicit: "agenda.tl.source.explicit", approval: "agenda.tl.source.approval", inherited: "agenda.tl.source.inherited", detached: "agenda.tl.source.detached" } as const satisfies Record<string, MessageKey>;
const MILESTONE_KEY = { returned: "agenda.tl.returned", accepted: "agenda.tl.accepted", reviewed: "agenda.tl.reviewed", activated: "agenda.tl.activated" } as const satisfies Record<string, MessageKey>;

export function AgendaDetailView({ hostId, projectId, agendaId, siblings, shown, pinned, orderRevision, canPin, onBack }: { hostId: string; projectId: string; agendaId: string; siblings: readonly AgendaSummary[]; /** The rows the list shows (a move's anchor; default: siblings). */ shown?: readonly AgendaSummary[]; /** The project's whole pin order (null: not known). */ pinned?: readonly string[] | null; orderRevision: number; canPin: boolean; onBack?: () => void }) {
  const { t } = useI18n();
  const read = useAgendaDetail(hostId, projectId, agendaId);
  const a = read?.value;
  if (!a) {
    return <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm text-subtle" data-agenda-detail="loading">
      {onBack && <BackButton onBack={onBack} />}
      <ReadState read={read} onReload={() => void loadDetail(hostId, projectId, agendaId)} />
    </div>;
  }
  // A refresh that failed with the detail kept: one line with why and 重新加载 above either view (review P1-11 P2-1).
  const refresh = <ReadState read={read} onReload={() => void loadDetail(hostId, projectId, agendaId)} className="mb-2" />;
  if (a.limited) return <Summary a={a} onBack={onBack} refresh={refresh} />;
  return <Loaded hostId={hostId} projectId={projectId} a={a} siblings={siblings} shown={shown ?? siblings} pinned={pinned ?? null} orderRevision={orderRevision} canPin={canPin} onBack={onBack} refresh={refresh} />;
}

/** A shared viewer's summary view (agenda-api v4): the host sends no goal, notes, references, history or counts. */
function Summary({ a, onBack, refresh }: { a: AgendaDetail; onBack?: () => void; refresh: ReactNode }) {
  const { t } = useI18n();
  return (
    <article className={ARTICLE} data-agenda-detail={a.agendaId} data-agenda-limited="">
      <div className={HEAD} data-agenda-detail-head="">
      {onBack && <BackButton onBack={onBack} />}
      {refresh}
      <header className="mb-3 flex min-w-0 items-start gap-2">
        <h2 className="min-w-0 flex-1 text-base font-semibold break-words">{a.title}</h2>
        <StateTag state={a.state} />
      </header>
      </div>
      <div className={SCROLL} data-agenda-detail-body="">
      <dl className="space-y-3 text-sm">
        <Row label={t("agenda.field.status")}><p className={`break-words ${a.statusLine ? "" : "text-subtle"}`} data-agenda-status="">{a.statusLine ?? t("agenda.noStatus")}</p></Row>
      </dl>
      <p className="mt-4 text-caption text-subtle">{t("agenda.limited.hint")}</p>
      </div>
    </article>
  );
}

/** One agenda: its head (返回列表, a refresh failure, title, state, 更新现状, 编辑, 更多) stays; the rest scrolls under it. */
const ARTICLE = "flex min-h-0 min-w-0 flex-1 flex-col";
const HEAD = "shrink-0 px-4 pt-4";
const SCROLL = "min-h-0 flex-1 overflow-y-auto px-4 pb-4";

function BackButton({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  return <button type="button" onClick={onBack} className="press mb-2 inline-flex items-center gap-1 text-xs text-subtle hover:text-foreground" data-agenda-back=""><Icon name="back" size="xs" />{t("agenda.back")}</button>;
}

function Loaded({ hostId, projectId, a, siblings, shown, pinned, orderRevision, canPin, onBack, refresh }: { hostId: string; projectId: string; a: AgendaDetail; siblings: readonly AgendaSummary[]; shown: readonly AgendaSummary[]; pinned: readonly string[] | null; orderRevision: number; canPin: boolean; onBack?: () => void; refresh: ReactNode }) {
  const { t } = useI18n();
  const act = useAct(hostId, projectId);
  const name = useActorName();
  // Only what the host lists (an empty list allows nothing).
  const may = (op: string) => a.allowedActions.includes(op);
  const [editing, setEditing] = useState<null | "fields" | "status">(null);
  // One the owner closed: editing waits until the owner reopens it (the host offers only setState).
  const ownerClosed = a.state === "closed" && a.closedBy?.role === "owner";
  const notAllowed = ownerClosed ? t("agenda.ownerClosed") : t("agenda.notAllowed");

  const setState = async (state: AgendaState) => {
    const from = a.state as AgendaState;
    const r = await act({ op: "setState", actionId: newActionId(), agendaId: a.agendaId, expectedRevision: a.revision, state });
    if (!r.ok) return;
    const after = r.value.revision ?? a.revision + 1;
    if (state === "open") { showShelfToast(t("agenda.reopened.toast", { title: a.title })); return; }
    offerUndo(t(state === "paused" ? "agenda.paused.toast" : "agenda.closed.toast", { title: a.title }), () => void act({ op: "setState", actionId: newActionId(), agendaId: a.agendaId, expectedRevision: after, state: from }));
  };
  // A host with project-agenda-pin-ops-v1 changes one agenda against the project's whole order (every state and
  // page): a move goes next to the pinned row shown above / below. An older host takes the whole order of this list.
  const pinOps = useApp((s) => featuresOf(s, hostId).has(AGENDA_PIN_OPS_FEATURE));
  // The grant as of the latest list read, checked again when the entry runs (a menu opened before it was taken away).
  const pinAllowed = () => pinAllowedNow(hostId, projectId) ?? canPin;
  const refused = () => { showShelfToast(t("agenda.actionFailed", { message: t("agenda.notAllowed") })); };
  const pin = (pinned: boolean) => {
    if (!pinAllowed()) return refused();
    if (featuresOf(useApp.getState(), hostId).has(AGENDA_PIN_OPS_FEATURE)) return void act(pinned ? { op: "pin", actionId: newActionId(), agendaId: a.agendaId } : { op: "unpin", actionId: newActionId(), agendaId: a.agendaId });
    void act({ op: "setPinOrder", actionId: newActionId(), agendaIds: pinOrderWith([...siblings.filter((s) => s.agendaId !== a.agendaId), a], a.agendaId, pinned), expectedOrderRevision: orderRevision });
  };
  const move = (by: -1 | 1) => {
    if (!pinAllowed()) return refused();
    if (featuresOf(useApp.getState(), hostId).has(AGENDA_PIN_OPS_FEATURE)) {
      const anchor = pinNeighbour(shown, a.agendaId, by);
      if (anchor) void act(by < 0 ? { op: "movePin", actionId: newActionId(), agendaId: a.agendaId, before: anchor } : { op: "movePin", actionId: newActionId(), agendaId: a.agendaId, after: anchor });
      return;
    }
    const order = pinOrderMoved(siblings, a.agendaId, by);
    if (order) void act({ op: "setPinOrder", actionId: newActionId(), agendaIds: order, expectedOrderRevision: orderRevision });
  };
  // The project already has the most pins (its whole order, every state): say so before a click is refused.
  const pinsFull = pinOps && !!pinned && pinned.length >= AGENDA_LIMITS.pins;
  const canMove = (by: -1 | 1) => canPin && (pinOps ? pinNeighbour(shown, a.agendaId, by) !== null : pinOrderMoved(siblings, a.agendaId, by) !== null);
  const more = (el: HTMLElement) => {
    const entries: MenuEntry[] = [
      a.state !== "paused" && a.state !== "closed" && { label: t("agenda.pause"), onSelect: () => void setState("paused"), disabled: !may("setState"), title: may("setState") ? undefined : notAllowed },
      a.state !== "closed" && { label: t("agenda.close"), onSelect: () => void setState("closed"), disabled: !may("setState"), title: may("setState") ? undefined : notAllowed },
      a.state !== "open" && { label: t("agenda.reopen"), onSelect: () => void setState("open"), disabled: !may("setState"), title: may("setState") ? undefined : notAllowed },
      "separator",
      a.pinOrder === null ? { label: t("agenda.pin"), onSelect: () => void pin(true), disabled: !canPin || pinsFull, title: canPin && pinsFull ? t("agenda.pinLimit.reached", { max: AGENDA_LIMITS.pins }) : undefined } : { label: t("agenda.unpin"), onSelect: () => void pin(false), disabled: !canPin },
      a.pinOrder !== null && { label: t("agenda.moveUp"), onSelect: () => move(-1), disabled: !canMove(-1) },
      a.pinOrder !== null && { label: t("agenda.moveDown"), onSelect: () => move(1), disabled: !canMove(1) },
    ];
    openMenuFrom(el, entries);
  };

  return (
    <article className={ARTICLE} data-agenda-detail={a.agendaId}>
      <div className={HEAD} data-agenda-detail-head="">
      {onBack && <BackButton onBack={onBack} />}
      {refresh}
      {ownerClosed && <p className="mb-2 text-xs text-subtle" data-agenda-owner-closed="">{t("agenda.ownerClosed")}</p>}
      <header className="mb-3 flex min-w-0 items-start gap-2">
        {editing === "fields"
          ? <FieldsEditor a={a} onDone={() => setEditing(null)} act={act} />
          : <>
            <h2 className="min-w-0 flex-1 text-base font-semibold break-words">
              {a.pinOrder !== null && <span className="mr-1.5 inline-flex text-attention"><Icon name="star" size="sm" fill="currentColor" label={t("agenda.pinned")} /></span>}
              {a.title}
            </h2>
            <StateTag state={a.state} />
            <Button size="sm" onClick={() => setEditing("status")} disabled={!may("update")} title={may("update") ? undefined : notAllowed} data-agenda-edit-status="">{t("agenda.status.edit")}</Button>
            <Button size="sm" onClick={() => setEditing("fields")} disabled={!may("update")} title={may("update") ? undefined : notAllowed} data-agenda-edit="">{t("agenda.edit")}</Button>
            <Button size="sm" onClick={(e) => more(e.currentTarget)} aria-label={t("agenda.more.menu")} data-agenda-more=""><Icon name="more" size="sm" /></Button>
          </>}
      </header>
      </div>
      <div className={SCROLL} data-agenda-detail-body="">
      <dl className="space-y-3 text-sm">
        <Row label={t("agenda.field.goal")}><span className="break-words" data-agenda-goal="">{a.goal}</span></Row>
        <Row label={t("agenda.field.status")}>
          {editing === "status"
            ? <StatusEditor a={a} act={act} onDone={() => setEditing(null)} />
            : <div className="min-w-0 space-y-0.5">
              <p className={`break-words ${a.statusLine ? "" : "text-subtle"}`} data-agenda-status="">{a.statusLine ?? t("agenda.noStatus")}</p>
              <StatusMeta a={a} who />
            </div>}
        </Row>
        {a.state === "closed" && a.closedBy && <Row label={t("agenda.field.closed")}><span className="text-xs text-subtle">{t("agenda.closedBy", { who: name(a.closedBy), date: "" })}<Day iso={a.closedAt} /></span></Row>}
        <Row label={t("agenda.field.notes")}><Notes hostId={hostId} projectId={projectId} a={a} canEdit={may("update")} act={act} /></Row>
        <Row label={a.refs.length ? `${t("agenda.field.refs")} (${a.refs.length})` : t("agenda.field.refs")}><RefList key={JSON.stringify([hostId, projectId, a.agendaId])} hostId={hostId} projectId={projectId} agenda={a} canEdit={may("refs")} /></Row>
        {a.latestResult && (
          <Row label={t("agenda.field.latest")}>
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5" data-agenda-latest={a.latestResult.askId}>
              <span className="min-w-0 truncate" title={a.latestResult.preview ?? undefined}>{a.latestResult.title || a.latestResult.askId}</span>
              <Day iso={a.latestResult.at} className="text-xs text-subtle" />
              <button type="button" onClick={() => openDelegationDetail(hostId, a.latestResult!.askId, { title: a.latestResult!.title })} className="press text-xs text-accent hover:underline">{t("agenda.tl.open")}</button>
            </div>
          </Row>
        )}
        <Row label={t("agenda.field.timeline")}><Timeline hostId={hostId} projectId={projectId} agendaId={a.agendaId} /></Row>
      </dl>
      </div>
    </article>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex min-w-0 gap-3"><dt className={LABEL}>{label}</dt><dd className="min-w-0 flex-1">{children}</dd></div>;
}

type Act = ReturnType<typeof useAct>;

function FieldsEditor({ a, act, onDone }: { a: AgendaDetail; act: Act; onDone(): void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(a.title);
  const [goal, setGoal] = useState(a.goal);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const tt = oneLine(title, AGENDA_LIMITS.title), g = oneLine(goal, AGENDA_LIMITS.goal);
    if (!tt || !g) return;
    setBusy(true);
    const r = await act({ op: "update", actionId: newActionId(), agendaId: a.agendaId, expectedRevision: a.revision, ...(tt !== a.title ? { title: tt } : {}), ...(g !== a.goal ? { goal: g } : {}) });
    setBusy(false);
    if (r.ok) onDone();
  };
  return (
    <form className="flex min-w-0 flex-1 flex-col gap-1.5" data-agenda-fields-editor="" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input className={`${FIELD} font-semibold`} value={title} maxLength={AGENDA_LIMITS.title} onChange={(e) => setTitle(e.target.value)} aria-label={t("agenda.field.title")} autoFocus />
      <input className={FIELD} value={goal} maxLength={AGENDA_LIMITS.goal} onChange={(e) => setGoal(e.target.value)} aria-label={t("agenda.field.goal")} placeholder={t("agenda.form.goalPh")} />
      <div className="flex justify-end gap-2"><Button size="sm" onClick={onDone}>{t("agenda.cancel")}</Button><Button size="sm" variant="primary" type="submit" disabled={busy || !title.trim() || !goal.trim()}>{t("agenda.save")}</Button></div>
    </form>
  );
}

function StatusEditor({ a, act, onDone }: { a: AgendaDetail; act: Act; onDone(): void }) {
  const { t } = useI18n();
  const [line, setLine] = useState(a.statusLine ?? "");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const s = oneLine(line, AGENDA_LIMITS.statusLine);
    // Only a different line updates the status (and its date, §二).
    if (s === (a.statusLine ?? "")) { onDone(); return; }
    setBusy(true);
    const r = await act({ op: "update", actionId: newActionId(), agendaId: a.agendaId, expectedRevision: a.revision, statusLine: s });
    setBusy(false);
    if (r.ok) onDone();
  };
  return (
    <form className="space-y-1.5" data-agenda-status-editor="" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input className={FIELD} value={line} maxLength={AGENDA_LIMITS.statusLine} onChange={(e) => setLine(e.target.value)} placeholder={t("agenda.form.statusPh")} aria-label={t("agenda.field.status")} autoFocus />
      <p className="text-caption text-subtle">{t("agenda.status.hint")}</p>
      <div className="flex justify-end gap-2"><Button size="sm" onClick={onDone}>{t("agenda.cancel")}</Button><Button size="sm" variant="primary" type="submit" disabled={busy}>{t("agenda.save")}</Button></div>
    </form>
  );
}

function Notes({ a, canEdit, act }: { hostId: string; projectId: string; a: AgendaDetail; canEdit: boolean; act: Act }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(null); setPreview(false); }, [a.agendaId]);
  const save = async (notes: string | null) => {
    setBusy(true);
    const r = await act({ op: "update", actionId: newActionId(), agendaId: a.agendaId, expectedRevision: a.revision, notes });
    setBusy(false);
    if (r.ok) { setDraft(null); if (notes === null) offerUndo(t("agenda.notes.cleared"), () => void act({ op: "update", actionId: newActionId(), agendaId: a.agendaId, expectedRevision: r.value.revision ?? a.revision + 1, notes: a.notes })); }
  };
  if (draft === null) {
    return (
      <div className="min-w-0" data-agenda-notes="">
        {a.notes ? <div className="message-body text-sm"><Markdown text={a.notes} compact /></div> : <p className="text-subtle">{t("agenda.notes.empty")}</p>}
        {canEdit && <div className="mt-1 flex gap-3">
          <button type="button" onClick={() => setDraft(a.notes)} className="press text-xs text-accent hover:underline" data-agenda-notes-edit="">{t("agenda.notes.write")}</button>
          {a.notes && <button type="button" onClick={() => void save(null)} className="press text-xs text-subtle hover:text-foreground">{t("agenda.notes.clear")}</button>}
        </div>}
      </div>
    );
  }
  const bytes = notesBytes(draft);
  const big = bytes > AGENDA_LIMITS.notesSoftBytes;
  const over = bytes > AGENDA_LIMITS.notesBytes;
  return (
    <div className="min-w-0 space-y-1.5" data-agenda-notes-editor="">
      <div className="flex gap-1 text-xs">
        <button type="button" onClick={() => setPreview(false)} className={`press rounded px-1.5 py-0.5 ${!preview ? "bg-surface-2 text-foreground" : "text-subtle"}`}>{t("agenda.notes.write")}</button>
        <button type="button" onClick={() => setPreview(true)} className={`press rounded px-1.5 py-0.5 ${preview ? "bg-surface-2 text-foreground" : "text-subtle"}`}>{t("agenda.notes.preview")}</button>
      </div>
      {preview
        ? <div className="message-body min-h-[6rem] rounded-md border border-border px-2 py-1 text-sm"><Markdown text={draft || " "} compact /></div>
        : <textarea className={`${FIELD} min-h-[8rem] font-mono text-xs`} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={t("agenda.field.notes")} placeholder={t("agenda.form.notesHint")} autoFocus />}
      {over ? <p className="text-caption text-danger-text" data-agenda-notes-over="">{t("agenda.notes.tooLarge", { kib: Math.ceil(bytes / 1024), max: AGENDA_LIMITS.notesBytes / 1024 })}</p>
        : big && <p className="text-caption text-warn-text" data-agenda-notes-big="">{t("agenda.notes.big")}</p>}
      <div className="flex justify-end gap-2"><Button size="sm" onClick={() => setDraft(null)}>{t("agenda.cancel")}</Button><Button size="sm" variant="primary" disabled={busy || draft === a.notes || over} title={over ? t("agenda.notes.tooLarge", { kib: Math.ceil(bytes / 1024), max: AGENDA_LIMITS.notesBytes / 1024 }) : undefined} onClick={() => void save(draft)}>{t("agenda.save")}</Button></div>
    </div>
  );
}

function Timeline({ hostId, projectId, agendaId }: { hostId: string; projectId: string; agendaId: string }) {
  const { t } = useI18n();
  const read = useAgendaEvents(hostId, projectId, agendaId);
  const events = read?.value?.events;
  const state = <ReadState read={read} what="timeline" onReload={() => void loadEvents(hostId, projectId, agendaId)} className="mb-1" />;
  if (!events) return state;
  const rows = timelineRows(events);
  if (!rows.length) return readFailed(read) ? state : <p className="text-xs text-subtle" data-agenda-timeline="empty">{t("agenda.tl.empty")}</p>;
  return (
    <>
    {state}
    <ol className="space-y-1" data-agenda-timeline="">
      {rows.map((d) => (
        <li key={`${d.hostId}:${d.askId}`} className="flex min-w-0 items-start gap-2" data-agenda-tl={d.askId} data-agenda-tl-source={d.source}>
          <Day iso={d.at} className="w-11 shrink-0 pt-0.5 text-xs text-subtle" />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <button type="button" onClick={() => openDelegationDetail(hostId, d.askId, { title: d.title })} className="press min-w-0 truncate text-left text-sm hover:underline" title={t("agenda.tl.open")}>{d.title || d.askId}</button>
              {d.milestones.map((m) => (
                <span key={m.kind} className="inline-flex items-center gap-1 rounded-chip bg-ok/10 px-1.5 text-caption text-ok-text" data-agenda-milestone={m.kind} title={m.at}>
                  {Object.hasOwn(MILESTONE_KEY, m.kind) ? t(MILESTONE_KEY[m.kind as keyof typeof MILESTONE_KEY]) : withCode(t, t("agenda.tl.milestone.other"), m.kind)}
                  <Day iso={m.at} />
                </span>
              ))}
              {d.unknownKinds.map((k) => <span key={k} className="text-caption text-warn-text" data-agenda-tl-kind={k}>{withCode(t, t("agenda.tl.event.other"), k)}</span>)}
            </div>
            <div className={`text-caption ${d.source === "detached" ? "text-warn-text" : "text-subtle"}`}>{t(SOURCE_KEY[d.source])}</div>
          </div>
        </li>
      ))}
    </ol>
    </>
  );
}
