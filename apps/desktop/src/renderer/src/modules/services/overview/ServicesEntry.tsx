// The 服务 entry (owner 2026-12-06, SPLIT): what the owner opens services from — the pinned cards, 本项目 (the selected
// conversation's project, owner 2026-12-07), 最近用过 (by last visit), search results while searching, and one quiet
// line 「需要处理 N 个 · 管理 →」. Open / wake only: no stop policy, no batch, no number strip (those are on the management
// view, ServiceOverview). Rows and cards take the management page's menu (right-click or ⋯). Few boxes: rows are plain.
import { Icon } from "@cutex-desktop/ui-icons";
import { contextMenu, openMenuFrom } from "../../../lib/contextMenu";
import { InfoTip } from "../../../components/settings/Form";
import { useI18n } from "../../../i18n";
import { ProjectBadge } from "../../../components/ProjectBadge";
import { projectIcon } from "../../../lib/projectIcons";
import { useProjectIcons } from "../../../lib/projectIconSync";
import { isWorker } from "../../../lib/serviceWorker";
import { bucketOf } from "../overview";
import type { OverviewApi, Row } from "./api";
import { PinnedStrip } from "./PinnedStrip";
import { HostChip, KindTag, LastVisit, StateWord, StatusMark } from "./parts";
import { ReasonButton } from "../../../components/ReasonButton";
import { btn } from "../../../components/Button";
import { serviceBlock } from "./reasons";

/** `inProject`: under 本项目, where the heading already names the project. */
function EntryRow({ row, ov, inProject = false }: { row: Row; ov: OverviewApi; inProject?: boolean }) {
  const { t } = useI18n();
  const s = row.item;
  const project = inProject ? null : ov.projectOf(row);
  // The project's own icon where the owner chose one (docs/ui/identity.md: the same look as the sidebar and 详情).
  const icons = useProjectIcons();
  const host = ov.marks ? ov.hostLook(row.hostId) : undefined;
  const asleep = bucketOf(s) === "idle";
  const openBlock = serviceBlock(t, ov.stale(row), s.archived);
  const logs = ov.logs(row);
  return (
    <li data-service-entry-row={row.key} onContextMenu={(e) => { if (!ov.stale(row)) contextMenu(() => ov.menu(row))(e); }} className="group rounded-md px-2 py-1 hover:bg-surface-2/60">
      <span className="flex min-w-0 items-center gap-2">
        <StatusMark s={s} dim={asleep} />
        <ReasonButton data-service-name="" reason={openBlock} onClick={() => ov.open(row)} title={isWorker(s) ? t("services.worker.nameHint") : (s.url ?? undefined)}
          className={`min-w-0 truncate rounded-sm text-left text-sm hover:underline aria-disabled:cursor-default aria-disabled:no-underline ${asleep ? "text-muted" : ""}`}>{s.displayName || s.slug}</ReasonButton>
        {host && <HostChip host={host} />}
        <KindTag s={s} />{ov.pinned.has(row.key) && <span className="inline-flex shrink-0 text-subtle" title={t("services.ov.pinned")}><Icon name="pin" size="xs" /></span>}
        <span className="ml-auto" />
        {!ov.narrow && project && <span className="inline-flex min-w-0 max-w-40 items-center gap-1 text-caption text-subtle"><span className="inline-flex shrink-0"><ProjectBadge icon={projectIcon(icons, project.hostId, project.id)} badge={project.badge || project.name.slice(0, 1)} color={project.color} size="sm" fit /></span><span className="truncate">{project.name}</span></span>}
        <StateWord s={s} className="text-caption" />
        {!ov.narrow && <LastVisit s={s} now={ov.now} bare />}
        <ReasonButton data-service-entry-open="" reason={openBlock} onClick={() => (isWorker(s) ? ov.toggleLogs(row) : ov.open(row))}
          className={`${btn({ variant: "ghost", size: "sm" })} opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}>{t(isWorker(s) ? "services.logs" : "services.open")}</ReasonButton>
        <ReasonButton data-service-entry-more="" reason={serviceBlock(t, ov.stale(row))} aria-label={t("services.more")} onClick={(e) => openMenuFrom(e.currentTarget, ov.menu(row))}
          className={`${btn({ variant: "ghost", size: "sm", icon: true })} opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}><Icon name="more" size="xs" /></ReasonButton>
      </span>
      {logs && <div className="mt-1.5 mb-1 pl-4">{logs}</div>}
    </li>
  );
}

/** 本项目 rows shown before 「全部 N 个 →」. */
const PROJECT_MAX = 5;

export function ServicesEntry({ ov, all, rows, here = null, searching, triage, manage }: {
  ov: OverviewApi;
  all: ReadonlyMap<string, Row>;
  /** 最近用过 (without 本项目's), or the search results while searching. */
  rows: readonly Row[];
  /** 本项目: the selected conversation's project and its services (not pinned ones); null: no project / searching. */
  here?: { hostId: string; id: string; name: string; badge?: string; color: string; rows: readonly Row[]; /** All of its services, pinned ones included (what 管理 lists). */ total?: number } | null;
  searching: boolean;
  /** 待处理 count (of every active service, not the search). */
  triage: number;
  /** Opens the management view (into 待处理 with `triage`, filtered to `projectId`). */
  manage(triage: boolean, projectId?: string): void;
}) {
  const { t } = useI18n();
  const icons = useProjectIcons();
  return (
    <div data-services-entry="" className="space-y-4">
      {!searching && <PinnedStrip rows={all} ov={ov} dragging={null} />}
      {here && (
        <section data-services-entry-list="project" data-services-entry-project={here.id}>
          <h2 className="mb-1 flex items-center gap-1.5 px-2 text-xs font-medium text-muted">
            {t("services.entry.project")}<span className="inline-flex shrink-0"><ProjectBadge icon={projectIcon(icons, here.hostId, here.id)} badge={here.badge || here.name.slice(0, 1)} color={here.color} size="sm" fit /></span><span className="min-w-0 truncate text-subtle">{here.name}</span>
            <InfoTip>{t("services.entry.project.hint")}</InfoTip>
            {here.rows.length > PROJECT_MAX && <button type="button" data-services-entry-project-all={here.total ?? here.rows.length} onClick={() => manage(false, here.id)} className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-sm font-normal hover:text-foreground hover:underline">{t("services.entry.projectAll", { n: here.total ?? here.rows.length })}<Icon name="forward" size="xs" /></button>}
          </h2>
          <ul className="space-y-px">{here.rows.slice(0, PROJECT_MAX).map((row) => <EntryRow key={row.key} row={row} ov={ov} inProject />)}</ul>
        </section>
      )}
      <section data-services-entry-list={searching ? "search" : "recent"}>
        <h2 className="mb-1 px-2 text-xs font-medium text-muted">{searching ? t("services.entry.results", { n: rows.length }) : t("services.entry.recent")}</h2>
        {rows.length
          ? <ul className="space-y-px">{rows.map((row) => <EntryRow key={row.key} row={row} ov={ov} />)}</ul>
          : <p className="px-2 text-sm text-subtle">{searching ? t("services.noMatch") : t("services.entry.recent.none")}</p>}
      </section>
      <p data-services-entry-footer="" className="flex items-center gap-1.5 px-2 text-xs text-muted">
        {triage > 0 && <><button type="button" data-services-entry-triage={triage} onClick={() => manage(true)} className="rounded-sm text-warn-text hover:underline">{t("services.entry.triage", { n: triage })}</button><span aria-hidden>·</span></>}
        <button type="button" data-services-entry-manage="" onClick={() => manage(false)} className="inline-flex items-center gap-0.5 rounded-sm hover:text-foreground hover:underline">{t("services.entry.manage")}<Icon name="forward" size="xs" /></button>
      </p>
    </div>
  );
}
