// 概览's 议程 card (project.overviewCard; design §五), at the top of 概览 (lib/projectAddonsView setOverviewCardLead). The
// open agendas, pinned first, each row shaped as 概览's delegation rows (owner 2026-12-11): an icon (warn: the status is
// stale; accent: work under way) and the title (a dot: results after the status; a star: pinned); under it the one-line
// status with 处理中 / 待验收 and the references; at the right when the status was written. A row opens the agenda;
// 新建议程 opens the editor. Only when the project has 项目议程 on (useShown: the host says so; nothing while unknown).
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { formatAbsolute, useWhen } from "../../lib/time";
import { AGENDA_STALE_DAYS, type AgendaSummary } from "../../../../shared/agendas";
import type { ProjectSlotProps } from "../slots";
import { loadList, requestIntent, useAgendaList, useAgendaOn } from "./store";
import { agendaRowTone, sortAgendas, readFailed } from "./model";
import { StatusMeta, ReadState } from "./parts";
import { AGENDA_TAB } from "./ids";

/** Rows the card lists before 「还有 N 条」. */
export const CARD_ROWS = 5;

export function useAgendaCardShown(props: ProjectSlotProps): boolean {
  return useAgendaOn(props.hostId, props.projectId);
}

export function AgendaCard({ hostId, projectId, openPage }: ProjectSlotProps) {
  const { t } = useI18n();
  const read = useAgendaList(hostId, projectId, "open");
  const list = read?.value;
  const open = (agendaId: string | null) => {
    requestIntent(hostId, projectId, agendaId ? { kind: "open", agendaId } : { kind: "new" });
    openPage(AGENDA_TAB);
  };
  const reload = () => void loadList(hostId, projectId, "open");
  if (!list) return <div data-agenda-card="loading"><ReadState read={read} onReload={reload} className="py-1" /></div>;
  const rows = sortAgendas(list.items);
  const canCreate = list.allowedActions.includes("create");
  return (
    <div data-agenda-card="" className="-mx-2 -my-1.5">
      <ReadState read={read} onReload={reload} className="px-2 py-1" />
      {rows.length === 0 && !readFailed(read) && <p className="px-2 py-1.5 text-sm text-subtle" data-agenda-card-empty="">{t("agenda.empty")}</p>}
      {rows.slice(0, CARD_ROWS).map((a) => <Row key={a.agendaId} a={a} onOpen={() => open(a.agendaId)} />)}
      {(rows.length > CARD_ROWS || canCreate) && <div className={`flex items-center gap-2 px-2 pt-1.5 pb-1 text-xs ${rows.length > 0 ? "mt-1 border-t border-border" : ""}`} data-agenda-card-foot="">
        {rows.length > CARD_ROWS && <button type="button" onClick={() => openPage(AGENDA_TAB)} className="press text-subtle hover:text-foreground">{t("agenda.more", { n: rows.length - CARD_ROWS })}</button>}
        {canCreate && <button type="button" onClick={() => open(null)} data-agenda-new="" className="press ml-auto inline-flex items-center gap-1 text-accent hover:underline"><Icon name="add" size="xs" />{t("agenda.new")}</button>}
      </div>}
    </div>
  );
}

const TONE = { warn: "text-warn-text", active: "text-accent", quiet: "text-subtle" } as const;

function Row({ a, onOpen }: { a: AgendaSummary; onOpen(): void }) {
  const { t } = useI18n();
  const tone = agendaRowTone(a);
  return (
    <button type="button" onClick={onOpen} data-agenda-row={a.agendaId} data-agenda-tone={tone}
      className="press flex w-full min-w-0 items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-surface-2/60">
      <Icon name="agenda" size="sm" className={`mt-0.5 shrink-0 ${TONE[tone]}`} label={tone === "warn" ? t("agenda.stale", { n: AGENDA_STALE_DAYS }) : undefined} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate text-sm" title={a.title}>{a.title}</span>
          {a.newerActivity && <span className="size-1.5 shrink-0 rounded-full bg-accent" title={t("agenda.newer")} aria-label={t("agenda.newer")} role="img" data-agenda-newer="" />}
          {a.pinOrder !== null && <Icon name="star" size="xs" fill="currentColor" className="shrink-0 text-attention" label={t("agenda.pinned")} data-agenda-pinned="" />}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs">
          <span className={`min-w-0 truncate ${a.statusLine ? "text-muted" : "text-subtle"}`} title={a.statusLine ?? undefined} data-agenda-status="">{a.statusLine ?? t("agenda.noStatus")}</span>
          <StatusMeta a={a} compact />
        </span>
      </span>
      {a.statusLine && a.statusAsOf && <AsOf iso={a.statusAsOf} />}
    </button>
  );
}

/** When the status was written, as 概览's rows show times; the full time and 现状写于 on hover. */
function AsOf({ iso }: { iso: string }) {
  const { t, locale } = useI18n();
  const ms = Date.parse(iso);
  const text = useWhen(Number.isNaN(ms) ? 0 : ms / 1000, locale);
  if (Number.isNaN(ms)) return null;
  return <span className="shrink-0 pt-0.5 text-xs text-subtle tabular-nums" title={t("agenda.statusAsOf", { date: formatAbsolute(ms / 1000) })} data-agenda-asof="">{text}</span>;
}
