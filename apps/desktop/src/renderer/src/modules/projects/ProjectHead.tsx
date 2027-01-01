// The 项目 page's title bar (project page v2 B1, owner 2026-12-03): no second sidebar and no extra row — the pane's own
// bar (lib/pageHeads) carries 「项目 › [badge] cutex-E ⌄」 and the page tabs 概览 · 成员 · 委托 · 成果 · 服务 · 记忆 · 设置
// (then other modules' `project.tab` / `project.page` tabs).
// The project name is the picker (最近 / the projects of each host / 个人助理, then 全部项目 and 新建项目). When the tabs
// do not fit they turn into icons (the current one keeps its name; owner 2026-12-09), and only when even those do not
// fit (a narrow Shelf) fold into a third crumb 「› 概览 ⌄」 with the pages in its menu (components/PageHeadRow). 设置
// carries a dot while the project has no folder. 项目 opens 全部项目.
// In a Shelf the picker's first row is 跟随当前对话 (lib/projectFollow): the face then says 「cutex-E（自动）」 and the
// tabs keep following; picking a project fixes the page on it. A narrow head (under 20rem) shows the 跟随 icon instead of
// 「（自动）」 so the name keeps its room (2026-12-05: the text ran under the folded 「› 概览 ⌄」 crumb).
import { useMemo, type ReactNode } from "react";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { featuresOf, sidebarOf, useApp } from "../../store";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { ProjectBadge } from "../../components/ProjectBadge";
import { Avatar } from "../../components/Avatar";
import { PickerMenu, type PickerRow, type PickerSection } from "../../components/PickerMenu";
import { HEAD_CRUMB, HEAD_LEAD_CRUMB, HEAD_NAME, HeadSep, PageHeadRow, type HeadTab } from "../../components/PageHeadRow";
import { hostKey } from "../../lib/hostKeys";
import { useHostScope } from "../../lib/useHostScope";
import { projectIcon } from "../../lib/projectIcons";
import { useProjectIcons } from "../../lib/projectIconSync";
import { paHostKeys, usePaAgentsVersion } from "../../lib/paNames";
import { openPaSurface } from "../../lib/paOpen";
import { useProjectTabs } from "../../lib/projectTabsView";
import { useProjectAddonPages } from "../../lib/projectAddonsView";
import { hasProjectComms, landing, projectNeedsFolder, projectPageTabs, tabIcon, tabId, tabTitleKey } from "../../lib/projectPages";
import type { LucideIcon } from "lucide-react";
import type { PageHeadProps } from "../../lib/pageHeads";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import { openProject, openProjectFollow } from "./projectNav";
import { isFollowing, useFollowedParams } from "../../lib/projectFollow";
import { useRecentProjects } from "./recentProjects";
import { useSlot } from "../react";
import { useSizeFlags, widthBelow } from "../../lib/sizeFlags";
import { projectHeadExtras } from "../../lib/projectHeadExtras";
import { openMenuFrom } from "../../lib/contextMenu";
import { projectPageMenu } from "../../lib/projectMenus";
import { btn } from "../../components/Button";

/** The 个人助理 page (its module may be off: looked up by id, no import of that module). */
const PA_PAGE = "personal-assistants.page";

const NEW = "__new__";
const RECENT_SHOWN = 4;
/** A head narrower than this (a narrow Shelf: the tabs fold) marks following with the 跟随 icon, not 「（自动）」, so the
 *  project name keeps the room. */
const HEAD_SIZES = { narrow: widthBelow(20) };

/** The project the page shows for these params (the same choice as ProjectsPage). */
function useShownProject(given: PageHeadProps["params"]): { hostId: string; project: ProjectSummary | null; creating: boolean } {
  const params = useFollowedParams(given);
  const focus = useApp((s) => s.hosts?.active ?? LOCAL_HOST_ID);
  const hostId = params.host ?? focus;
  const projects = useApp((s) => sidebarOf(s, hostId)?.projects?.projects);
  const creating = params.project === NEW;
  const project = creating ? null : params.project ? (projects?.find((p) => p.project_id === params.project) ?? null) : params.tab ? (projects?.[0] ?? null) : null;
  return { hostId, project, creating };
}

/** The picker's 跟随当前对话 row: in a Shelf, or wherever a page already follows. */
interface FollowChoice {
  on: boolean;
  onFollow(): void;
  /** The face marks following with an icon (a narrow head). */
  compact?: boolean;
}

export function ProjectHead({ params, where }: PageHeadProps) {
  const { t } = useI18n();
  const { hostId, project, creating } = useShownProject(params);
  const following = isFollowing(params);
  const tab = params.tab ?? null;
  const [sizeRef, size] = useSizeFlags(HEAD_SIZES);
  const follow: FollowChoice | undefined = following || where === "shelf" ? { on: following, onFollow: () => openProjectFollow(tab ?? undefined), compact: size.narrow } : undefined;
  const root = (
    <button onClick={() => openProject(null)} className={project ? HEAD_LEAD_CRUMB : HEAD_CRUMB} data-tip={t("projects.all.title")} data-project-head-root="">
      <span className="truncate">{t("projects.nav")}</span>
    </button>
  );
  return (
    <div ref={sizeRef} data-project-head="" className="flex min-w-0 flex-1 items-center gap-0.5" data-side-nodrag="">
      {/* With a project the root is one of its crumbs (it steps aside first in a very narrow head: components/PageHeadRow). */}
      {!project && root}
      {creating && (
        <>
          <HeadSep />
          <span className="truncate px-1.5 text-ui font-semibold">{t("projects.new")}</span>
        </>
      )}
      {project && <ProjectCrumbs root={root} hostId={hostId} project={project} tab={tab} focus={params.focus ?? null} follow={follow} />}
      {/* Built-in modules' title-bar controls (lib/projectHeadExtras), left out of a narrow head. */}
      {project && !size.narrow && projectHeadExtras().map(({ id, Component }) => <Component key={id} hostId={hostId} projectId={project.project_id} />)}
      {project && (
        <button type="button" className={`${btn({ variant: "ghost", size: "sm", icon: true })} [app-region:no-drag]`}
          aria-label={t("projects.all.rowMenu", { name: project.presentation.display_name })} data-tip={t("projects.all.rowMenu", { name: project.presentation.display_name })}
          data-project-title-menu={project.project_id} onClick={(event) => openMenuFrom(event.currentTarget, projectPageMenu(hostId, project.project_id, t))}>
          <Icon name="more" />
        </button>
      )}
    </div>
  );
}

function ProjectCrumbs({ root, hostId, project, tab, focus, follow }: { root: ReactNode; hostId: string; project: ProjectSummary; tab: string | null; focus: string | null; follow?: FollowChoice }) {
  const { t } = useI18n();
  const moduleTabs = useProjectTabs(hostId, project.project_id);
  const addonPages = useProjectAddonPages(hostId);
  // 设置 carries a dot while the project needs an action there: no folder (null from the host; an older host that does
  // not send the field is not marked).
  const noFolder = projectNeedsFolder(project);
  const communications = useApp((s) => hasProjectComms(hostId, featuresOf(s, hostId)));
  const tabs = useMemo(
    // A module icon is any lucide-shaped component (`Icon`); the icon tabs and the folded menu draw it like a lucide one.
    () =>
      projectPageTabs(moduleTabs, addonPages, communications).map((x): HeadTab => {
        const id = tabId(x);
        return { id, label: t(tabTitleKey(x)), icon: tabIcon(x) as LucideIcon | undefined, attention: id === "settings" && noFolder ? t("projects.head.noFolder") : undefined };
      }),
    [moduleTabs, addonPages, communications, t, noFolder],
  );
  return (
    <PageHeadRow
      crumbs={<><span className="flex min-w-0 shrink items-center gap-0.5" data-head-optional="">{root}<HeadSep /></span><ProjectPicker hostId={hostId} project={project} follow={follow} /></>}
      tabs={tabs}
      current={landing(tab, focus).page}
      onOpen={(next) => (follow?.on ? openProjectFollow(next) : openProject(project.project_id, next, hostId))}
      navLabel={t("projects.head.pages")}
      rootRoom
    />
  );
}

/**
 * 「[badge] cutex-E ⌄」: 最近, each host's projects, 个人助理, then 全部项目 / 新建项目. Exported for the 个人助理 page's head:
 * `face` replaces the project's badge and name, `selected` marks the shown row (a hostKey, or `pa:` + hostKey of an assistant).
 */
/** `onAssistant`: picking an assistant row (default: that assistant on the right, openPaSurface). `follow`: a first 跟随当前对话 row. */
export function ProjectPicker({ hostId, project, face: faceOverride, selected, onAssistant, follow }: { hostId: string; project?: ProjectSummary | null; face?: ReactNode; selected?: string; onAssistant?(hostId: string, assistantId: string): void; follow?: FollowChoice }) {
  const { t } = useI18n();
  const scope = useHostScope();
  const icons = useProjectIcons();
  const recent = useRecentProjects();
  usePaAgentsVersion((s) => s.version);
  // The snapshot parts sidebarOf reads (not the whole store: the bar re-renders only when these change).
  const hostsState = useApp((s) => s.hosts);
  const sidebar = useApp((s) => s.sidebar);
  const byHost = useApp((s) => s.byHost);
  const features = useApp((s) => s.features);
  const state = { hosts: hostsState, sidebar, byHost, features };
  const pa = paHostKeys();
  const badgeOf = (h: string, p: ProjectSummary) => (
    <ProjectBadge icon={projectIcon(icons, h, p.project_id)} badge={p.presentation.badge_label || p.presentation.display_name.slice(0, 1)} color={p.presentation.color} size="sm" />
  );
  // While following, 跟随当前对话 is the chosen row, not the project it shows.
  const currentKey = follow?.on ? "" : (selected ?? (project ? hostKey(hostId, project.project_id) : ""));
  const hostIds = scope.hostsInScope.map((h) => h.id);
  if (!hostIds.includes(hostId)) hostIds.push(hostId);
  // An archived project an older / mid-archive host still lists (lifecycle archived) is not offered, like the sidebar.
  const projectsOf = (h: string) => (sidebarOf(state, h)?.projects?.projects ?? []).filter((p) => p.lifecycle !== "archived" && !pa.projects.has(hostKey(h, p.project_id)));
  const projectRow = (h: string, p: ProjectSummary, where: string): PickerRow => ({
    key: `${where}:${hostKey(h, p.project_id)}`,
    lead: badgeOf(h, p),
    label: p.presentation.display_name,
    selected: hostKey(h, p.project_id) === currentKey,
    onPick: () => openProject(p.project_id, undefined, h),
    // The ID on hover only (owner 2026-12-06: a renamed project keeps it; agents name the project by it).
    attrs: { "data-project-pick": hostKey(h, p.project_id), "data-tip": t("projects.idLine", { id: p.project_id }) },
  });
  const assistants = [...pa.agents.values()];
  const paPage = useSlot("main.page").some((e) => e.item.id === PA_PAGE && e.mode === "show");
  const assistantRow = (a: (typeof assistants)[number], where: string): PickerRow => ({
    key: `${where}:pa:${hostKey(a.hostId, a.assistantId)}`,
    lead: <Avatar name={a.name} seed={a.sessionId ?? a.assistantId} size={16} />,
    label: a.name,
    sub: where === "recent" ? t("projects.head.assistantTag") : undefined,
    selected: `pa:${hostKey(a.hostId, a.assistantId)}` === currentKey,
    onPick: () => (onAssistant ? onAssistant(a.hostId, a.assistantId) : openPaSurface("shelf", { host: a.hostId, id: a.assistantId })),
    attrs: { "data-project-pick-assistant": hostKey(a.hostId, a.assistantId) },
  });
  const recentRows = recent.flatMap((key): PickerRow[] => {
    const a = assistants.find((x) => hostKey(x.hostId, x.coordinationProjectId) === key);
    if (a) return [assistantRow(a, "recent")];
    for (const h of hostIds) {
      const p = projectsOf(h).find((x) => hostKey(h, x.project_id) === key);
      if (p) return [projectRow(h, p, "recent")];
    }
    return [];
  }).slice(0, RECENT_SHOWN);
  const sections: PickerSection[] = [
    ...(follow ? [{ key: "follow", rows: [{ key: "follow", lead: <Icon name="linked" size="sm" className="text-muted" />, label: t("projects.head.follow"), selected: follow.on, onPick: follow.onFollow, attrs: { "data-project-pick-follow": "" } }] }] : []),
    // 新建项目 at the top, after the fixed row (owner 2026-12-09: at the end it needed scrolling).
    { key: "new", rows: [{ key: "new", lead: <Icon name="add" size="sm" className="text-muted" />, label: t("projects.new"), onPick: () => openProject(NEW), attrs: { "data-project-pick-new": "" } }] },
    ...(recentRows.length ? [{ key: "recent", title: t("projects.head.recent"), rows: recentRows }] : []),
    ...hostIds.flatMap((h): PickerSection[] => {
      const list = projectsOf(h);
      if (!list.length) return [];
      const label = scope.host(h)?.label ?? h;
      return [{ key: `host:${h}`, title: scope.multi ? t("projects.head.hostProjects", { host: label }) : t("projects.nav"), rows: list.map((p) => projectRow(h, p, "host")) }];
    }),
    // 个人助理, then 创建个人助理 (owner 2026-12-03: the former picker on the 个人助理 page had it) while that page is on.
    ...(assistants.length || paPage
      ? [{
          key: "assistants",
          title: t("projects.head.assistants"),
          rows: [
            ...assistants.map((a) => assistantRow(a, "pa")),
            ...(paPage ? [{ key: "pa:new", lead: <Icon name="add" size="sm" className="text-muted" />, label: t("personal-assistants.create"), onPick: () => useApp.getState().openPage(PA_PAGE, { view: "new" }), attrs: { "data-project-pick-new-assistant": "" } }] : []),
          ],
        }]
      : []),
    {
      key: "actions",
      rows: [
        { key: "all", lead: <Icon icon={ICONS.projects} size="sm" className="text-muted" />, label: t("projects.all.title"), onPick: () => openProject(null), attrs: { "data-project-pick-all": "" } },
      ],
    },
  ];
  const face = faceOverride ?? (project ? (
    <>
      {badgeOf(hostId, project)}
      <span className={HEAD_NAME}>{project.presentation.display_name}</span>
      {follow?.on && (follow.compact
        ? <span className="flex shrink-0 text-muted" aria-label={t("projects.head.auto")} data-project-follow-auto="icon"><Icon name="linked" size="xs" /></span>
        : <span className="shrink-0 text-ui text-muted" data-project-follow-auto="">{t("projects.head.auto")}</span>)}
    </>
  ) : null);
  const pickerTip = follow?.on ? `${t("projects.head.picker")} · ${t("projects.head.followHint")}` : t("projects.head.picker");
  const tip = project && !faceOverride ? `${pickerTip}\n${t("projects.idLine", { id: project.project_id })}` : pickerTip;
  return <PickerMenu face={face} label={t("projects.head.picker")} tip={tip} sections={sections} attrs={{ "data-project-picker": currentKey, ...(follow?.on ? { "data-project-following": "" } : {}) }} portal />;
}
