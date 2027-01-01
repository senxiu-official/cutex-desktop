// delegation.context (contract 1.37, §34; design §六): 「所属议程 · 现状 · 截至」 beside a delegation's result, with a
// jump to the agenda, and 改挂 / 不归入 with 撤销 (no confirm: the owner can always move it back). One batched lookup per
// project feeds every card (store lookupFiling). Nothing when the project has 项目议程 off.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { openMenuFrom, type MenuEntry } from "../../lib/contextMenu";
import { offerUndo } from "../../lib/undoToast";
import { showShelfToast } from "../../lib/shelves";
import { withCode } from "../../lib/unknownCode";
import { refusalKey } from "../../lib/agendaCodes";
import type { DelegationContextProps } from "../slots";
import { AGENDA_STALE_DAYS } from "../../../../shared/agendas";
import { sortAgendas, statusMarks } from "./model";
import { Day } from "./parts";
import { openAgendaPage } from "./open";
import { fileAsk, loadList, undoFiling, useAgendaOn, useAgendaStore, useFiling } from "./store";

export function AgendaLine({ hostId, askId, projectId, place }: DelegationContextProps) {
  const on = useAgendaOn(hostId, projectId ?? "", !!projectId);
  if (!projectId || !on) return null;
  if (place === "row") return <RowChip hostId={hostId} projectId={projectId} askId={askId} />;
  return <Filing hostId={hostId} projectId={projectId} askId={askId} />;
}

/**
 * A list row's mark (owner 2026-12-11): the agenda a delegation is filed under, small, in the row's second line; a click
 * opens the agenda (not the row). Unfiled, still loading or not readable: nothing (no 「无议程」).
 */
function RowChip({ hostId, projectId, askId }: { hostId: string; projectId: string; askId: string }) {
  const { t } = useI18n();
  const read = useFiling(hostId, projectId, askId, true);
  const a = read?.value?.agenda ?? null;
  if (!a) return null;
  const go = (e: { stopPropagation(): void; preventDefault(): void }) => {
    e.stopPropagation();
    e.preventDefault();
    openAgendaPage(hostId, projectId, { kind: "open", agendaId: a.agendaId });
  };
  // A span, not a button: the rows are buttons themselves (as AgentLink in them).
  return (
    <span role="link" tabIndex={0} onClick={go} onKeyDown={(e) => { if (e.key === "Enter") go(e); }}
      title={`${t("agenda.line.label")} · ${a.title}${a.statusLine ? `\n${a.statusLine}` : ""}`}
      className="inline-flex min-w-0 max-w-[14rem] shrink items-center gap-1 rounded-full border border-border px-1.5 text-caption leading-4 text-muted hover:border-accent/50 hover:text-foreground"
      data-agenda-chip={a.agendaId}>
      <Icon name="agenda" size="xs" className="shrink-0" />
      <span className="min-w-0 truncate">{a.title}</span>
    </span>
  );
}

function Filing({ hostId, projectId, askId }: { hostId: string; projectId: string; askId: string }) {
  const { t } = useI18n();
  const read = useFiling(hostId, projectId, askId, true);
  // The project's list says what this caller may do; none at all (a shared viewer) leaves the line read-only.
  const readOnly = useAgendaStore((s) => s.lists[`${hostId}\n${projectId}\nopen`]?.value?.allowedActions.length === 0);
  if (!read || read.status === "loading") return null;
  if (read.status === "error" && read.value === undefined) {
    return <p className="mt-1 text-caption text-subtle" data-agenda-line="error">{t("agenda.line.unavailable", { message: withCode(t, read.message, read.code) })}</p>;
  }
  const f = read.value ?? null;
  const a = f?.agenda ?? null;
  // A lookup row has the status and its date (stale is read from it), not the newer-activity mark.
  const marks = a ? statusMarks({ ...a, newerActivity: false }) : null;
  const move = async (to: { agendaId: string; title: string } | null) => {
    const r = await fileAsk(hostId, projectId, askId, to?.agendaId ?? null);
    if (!r.ok) { const key = refusalKey(r.code); showShelfToast(t(r.code === "revision_conflict" ? "agenda.line.conflict" : "agenda.actionFailed", { message: withCode(t, key && r.code !== "revision_conflict" ? t(key) : r.message, r.code) })); return; }
    const receipt = r.value;
    offerUndo(to ? t("agenda.line.moved", { title: to.title }) : t("agenda.line.detached"), () => void undoFiling(hostId, projectId, receipt).then((u) => { if (!u.ok) { const key = refusalKey(u.code); showShelfToast(t("agenda.actionFailed", { message: withCode(t, key ? t(key) : u.message, u.code) })); } }));
  };
  const cachedAgendas = () => useAgendaStore.getState().lists[`${hostId}\n${projectId}\nopen`]?.value?.items;
  // One the host does not let this caller file under (closed by the owner, no rights) is shown disabled with why.
  const agendaRows = (items: NonNullable<ReturnType<typeof cachedAgendas>>): MenuEntry[] =>
    sortAgendas(items).map((x) => {
      const can = x.allowedActions.includes("attach");
      return { label: x.title, checked: x.agendaId === a?.agendaId, disabled: x.agendaId === a?.agendaId || !can, title: can ? undefined : t("agenda.notAllowed"), onSelect: () => void move({ agendaId: x.agendaId, title: x.title }) };
    });
  const menu = (el: HTMLElement) => {
    const cached = cachedAgendas();
    if (cached) void loadList(hostId, projectId, "open");
    const entries: MenuEntry[] = [
      {
        label: a ? t("agenda.line.move") : t("agenda.line.attach"),
        onSelect: () => undefined,
        // A menu never waits on a load (owner 2026-12-16): the project's last list shows at once and is read again
        // behind it; never read yet, only this submenu shows 加载中….
        submenu: cached ? agendaRows(cached) : async () => (await loadList(hostId, projectId, "open"), agendaRows(cachedAgendas() ?? [])),
      },
      a && { label: t("agenda.line.detach"), onSelect: () => void move(null) },
      a && "separator",
      a && { label: t("agenda.line.open"), onSelect: () => openAgendaPage(hostId, projectId, { kind: "open", agendaId: a.agendaId }) },
    ];
    openMenuFrom(el, entries);
  };
  // A caller the host gives no actions (a shared viewer): the line only reads.
  const menuButton = readOnly ? null : <button type="button" onClick={(e) => menu(e.currentTarget)} aria-label={a ? t("agenda.line.move") : t("agenda.line.attach")} title={a ? t("agenda.line.move") : t("agenda.line.attach")} className="press ml-auto shrink-0 rounded p-0.5 hover:bg-surface-2 hover:text-foreground" data-agenda-line-menu=""><Icon name="more" size="xs" /></button>;
  // Two rows so a narrow detail panel keeps the status readable: 所属议程 · title (marks) ⋯, then status · 截至.
  return (
    <div className="mt-1.5 min-w-0 text-caption text-subtle" data-agenda-line={a ? a.agendaId : "none"} data-agenda-line-source={f?.source ?? "none"}>
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0">{t("agenda.line.label")}</span>
        <span aria-hidden>·</span>
        {a ? (
          <>
            <button type="button" onClick={() => openAgendaPage(hostId, projectId, { kind: "open", agendaId: a.agendaId })} title={t("agenda.line.open")} className="press min-w-0 truncate font-medium text-foreground hover:underline" data-agenda-line-jump="">{a.title}</button>
            {marks?.stale && <span className="shrink-0 text-warn-text" data-agenda-stale="">{t("agenda.stale", { n: AGENDA_STALE_DAYS })}</span>}
            {marks?.newer && <span className="shrink-0 text-accent" data-agenda-newer="">{t("agenda.newer")}</span>}
            {f?.source === "inherited" && <span className="shrink-0">({t("agenda.line.follows")})</span>}
          </>
        ) : <span className="min-w-0 truncate">{t("agenda.line.none")}</span>}
        {menuButton}
      </div>
      {a && (
        <div className="mt-0.5 flex min-w-0 items-baseline gap-1.5 pl-0" data-agenda-line-status="">
          <span className={`min-w-0 line-clamp-2 break-words ${a.statusLine ? "text-muted" : ""}`} title={a.statusLine ?? undefined}>{a.statusLine ?? t("agenda.noStatus")}</span>
          {a.statusAsOf && <><span aria-hidden>·</span><span className="shrink-0">{t("agenda.line.asOf", { date: "" })}<Day iso={a.statusAsOf} /></span></>}
        </div>
      )}
    </div>
  );
}
