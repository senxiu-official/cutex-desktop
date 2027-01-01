import { BoundIcon } from "./PackBitmap";
import { groupBinding } from "../lib/iconPacks";
import { sessionCwd } from "../lib/sessionCwd";
import { UserLayoutOfflineItems, UserLayoutStatus } from "./UserLayoutMemory";
import { Tag } from "./Tag";
import { btn } from "./Button";
import { agentIdMatches } from "../lib/idSearch";
import { openPaSurface } from "../lib/paOpen";
import { createContext, memo, type ComponentType, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { BellOff, ChevronRight, CircleCheck, LayoutDashboard, MessageSquare, Power, Star, TriangleAlert, type LucideIcon, type LucideProps } from "lucide-react";
import { SidebarLoadProgress } from "./SidebarLoadProgress";
import { useI18n } from "../i18n";
import { compareRows, groupKey, moveProject, orderGroups, rowKey, shownName, type AgentRow, type SidebarGroup } from "../lib/sidebar";
import { ASSISTANTS_GROUP_ID, assistantsGroupName, assistantsLookChoice, splitAssistantRows } from "../lib/sidebarAssistants";
import { paHostKeys, usePaAgentsVersion } from "../lib/paNames";
import { useStandaloneFilter } from "../lib/useStandaloneFilter";
import { StandaloneFilterRow } from "./StandaloneFilterRow";
import { DROP_TINT, dropTint } from "../lib/dropTint";
import { useSidebarCollapsed, useSidebarEdge } from "../lib/windowSidebar";
import { useWindowKey } from "../lib/windowScope";
import { getUiPrefs, hostListKeys, setHostListKeys, toggleOfflineFoldOpen, toggleSidebarView, toggleRestOpen, toggleProjectFolded, updateSections, useUiPrefs, type RunningAgents as RunningAgentsMode } from "../lib/prefs";
import { groupRemark, searchGroups } from "../lib/projectRemarks";
import { groupIcon } from "../lib/projectIcons";
import { useProjectIcons } from "../lib/projectIconSync";
import { activeView, assistantRowsInView, filterByView } from "../lib/sidebarViews";
import { editSidebarView, publishViewProjects } from "../lib/sidebarViewActions";
import { matchesCommand } from "../lib/keybindings";
import { useOwnerWindow } from "../lib/ownerContext";
import { SidebarViewAdd, SidebarViewBar } from "./SidebarViewBar";
import { assignSection, memberKey, sectionOf, setSectionCollapsed, splitBySection, summarizeSection, visibleInSection, type SidebarSection } from "../lib/sidebarSections";
import { assistantsGroupMenu, sectionMenu } from "../lib/sectionMenus";
import { hostKey } from "../lib/hostKeys";
import { GroupHostMarkContext, SidebarHostsContext, sidebarHostsKey, useScopedAttention, useScopedSidebar, useSidebarHosts, type HostSidebarState, type SidebarHosts } from "../lib/scopedSidebarView";
import { sidebarMark, type HostLook } from "../lib/hostScope";
import { setHostConnected } from "../lib/useHostScope";
import { api } from "../bridge";
import { HostMark } from "./HostMark";
import { compareRecent, lastSeen } from "../lib/offlineAgents";
import { sidebarOf, useApp } from "../store";
import { contextMenu } from "../lib/contextMenu";
import { noteCustomizeOpener } from "../lib/customize";
import { sidebarMenuTail } from "../lib/customizeMenu";
import { hostStopIdleEntries } from "../lib/stopIdle";
import { agentMenu } from "../lib/menus";
import { projectMenu } from "../lib/projectMenus";
import { projectRootFor } from "../lib/workspace";
import { AttentionContext, useAttentionSource } from "../lib/attentionView";
import { idleCandidatesOf, useIdlePrefetch } from "../lib/conversationPrefetch";
import { activityTimesFor, activityTimesOf } from "../lib/sessionsMeta";
import { useNameOrderKey } from "../lib/rosterOrder";
import { foldRows, layoutSidebar, nextRosterChange, pinnedRows, type GroupLayout, type LayoutContext } from "../lib/sidebarLayout";
import { holdLayout, placementOf, useRosterPresence } from "../lib/rosterFreeze";
import { useRovingList } from "../lib/rovingList";
import { openProjectViewPane, useProjectViewAvailable } from "../lib/sidebarProjectView";
import { computeFresh, markAgentOpened, publishFresh, useFreshAgents } from "../lib/freshAgents";
import { NEUTRAL_GROUP, projectBlockLook } from "../lib/projectSeparation";
import { useProjectMuted } from "../lib/notificationLevelsStore";
import { services } from "../modules/app";
import { ItemBoundary } from "../modules/Outlet";
import { LocalBadge } from "../modules/LocalBadge";
import { useSlot } from "../modules/react";
import type { AppSlotEntry, NavArea, NavItem } from "../modules/slots";
import { StatusAvatar } from "./AgentStatus";
import { SidebarPauseTag } from "./SidebarPauseTag";
import { useOwnerRunRing } from "../lib/ownerRunRing";
import { ProjectIcon } from "./ProjectIcon";
import { RestoreBanner } from "./RestoreBanner";
import { AgentRowButton, OfflineRow, PinnedRows } from "./AgentRows";
import { toggleOpenedProject, useOpenedProject } from "../lib/openedProjects";
import { relativeTime } from "../lib/sidebarView";
import { folderLook, folderStyle, OLDER_FOLDER_LOOK, UNGROUPED_FOLDER_LOOK, type FolderLook } from "../lib/folderLook";
import { RosterStick } from "./RosterStick";
import { useOwnerDocument } from "../lib/ownerContext";
import { bottomPlan, compactItemOf, independentTotals, opensOnSelect, type BottomItem } from "../lib/sidebarBottom";
import { rosterHostRows } from "../lib/hostReach";
import { UpdateButton } from "./UpdateButton";
import { TrayNeedsYou } from "./NeedsYou";
import { BackgroundOperations } from "./BackgroundOperations";
import { useShownTrayMode } from "../lib/trayMode";
import { IdentityButton } from "./IdentityMenu";
import { middleOpen } from "./SidebarNav";
import { SidebarPeek } from "./SidebarPeek";
import { NowSection, NowSplitter } from "./SidebarNowAll";
import { AllRowsCompact } from "../lib/allRowsCompact";
import { runNav, useNavActive } from "../lib/navEntries";
import { PaneResizer } from "./PaneResizer";
import { openModifiers } from "../lib/openModifiers";
import { ScriptText } from "./ScriptText";
import { useHostAccess } from "../lib/hostAccess";
import { realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { dataFlags, useSizeFlags, widthBelow } from "../lib/sizeFlags";
import { share } from "../lib/structuralShare";
import { FilterToggle, MessageSearchButton, SearchFilterChips, SearchFilterPanel } from "./SidebarSearchFilters";
import { openMessageSearch, useMessageSearchAvailable } from "../lib/messageSearch";
import { IdLookupResults } from "./SidebarIdLookup";
import { useIdLookup } from "../lib/useIdLookup";
import { refreshDirFilter, setSearchHosts, useSessionSearch } from "../lib/sessionSearchStore";
import { useSessionSearchHosts } from "../lib/useSessionSearchHosts";
import { hostEpoch } from "../../../shared/hosts";
import { StandaloneAgentsIcon } from "./AgentIcons";
import { ProjectPausedMark } from "./ProjectPauseParts";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";

/** Footer narrower than 12rem (content box): the identity button shows only its avatar. */
const FOOTER_SIZES = { tight: widthBelow(12) } as const;

/**
 * Identity (its menu) on the left; the update button and the footer entries (⚙ 设置: one click, also
 * Ctrl+,) as icons. `data-tight` (lib/sizeFlags, `group-data-[tight]/footer:`) instead of a CSS size
 * container: the footer re-renders together with the rest of the sidebar.
 */
function SidebarFooter() {
  const [ref, flags] = useSizeFlags(FOOTER_SIZES);
  return (
    <footer ref={ref} {...dataFlags(flags)} className="group/footer flex items-center gap-1 border-t border-border px-2 py-1.5 text-xs text-muted">
      <IdentityButton />
      <UpdateButton />
      <SidebarFootTray />
      <PrimaryNav area="footer" />
    </footer>
  );
}

/**
 * The tray is not fixed (owner 2026-12-14, 托盘方式 auto / off): 需要你 and 后台操作 sit here, before ⚙ 设置 — one entry
 * each (the fixed tray has them otherwise). The bell is always there (dim at 0); 后台操作 only while something runs or
 * failed.
 */
export function SidebarFootTray() {
  const mode = useShownTrayMode();
  if (mode === "fixed") return null;
  return (
    <span data-sidebar-foot="" className="flex shrink-0 items-center gap-1">
      <BackgroundOperations foot />
      <TrayNeedsYou foot onUsed={noop} />
    </span>
  );
}
const noop = () => {};

/** Offline agents the Projects page lists before 还有 N 个 › (the rest in its 智能体 tab). */
const OFFLINE_LIST = 5;

/**
 * Offline agents on the Projects page: a divider (离线 N ── 全部 ›), the newest OFFLINE_LIST as compact
 * rows (the open agent and pins too), then 还有 N 个 ›. `onAll` opens the full list. The sidebar has
 * no offline section any more (design 060 B: 最近 / 其余 list online and offline agents together).
 */
export function OfflineSection({ rows, searching, onAll }: { rows: AgentRow[]; searching: boolean; onAll?: () => void; hostId?: string }) {
  const { t } = useI18n();
  // Last-activity times to the minute (lib/sessionsMeta), of these rows only: not re-sorted on every streamed token,
  // nor re-rendered when an online agent's activity changes.
  const ids = useMemo(() => rows.map((r) => r.id), [rows]);
  const activity = useApp(useCallback((s: ReturnType<typeof useApp.getState>) => activityTimesFor(activityTimesOf(s.activity), ids), [ids]));
  const selectedId = useApp((s) => (s.view.kind === "conversation" ? s.selectedId : null));
  const { shown, hidden } = useMemo(() => {
    const sorted = [...rows].sort(compareRecent((r) => lastSeen(r, activity[r.id])));
    if (searching) return { shown: sorted, hidden: 0 };
    const shown = sorted.filter((r, i) => i < OFFLINE_LIST || r.pinned || r.id === selectedId);
    return { shown, hidden: sorted.length - shown.length };
  }, [rows, activity, searching, selectedId]);
  if (rows.length === 0) return null;
  return (
    <div className="mt-0.5">
      <div className="flex items-center gap-2 px-1.5 pt-1 pb-0.5 text-caption/[inherit] text-subtle">
        <span className="shrink-0">{t("sidebar.offlineCount", { count: rows.length })}</span>
        <span className="h-px min-w-2 flex-1 bg-border" />
        {onAll && (
          <button onClick={onAll} className="press shrink-0 rounded px-0.5 hover:text-foreground">
            {t("sidebar.allAgents")} ›
          </button>
        )}
      </div>
      {shown.map((row) => (
        <OfflineRow key={rowKey(row)} row={row} />
      ))}
      {hidden > 0 && onAll && (
        // The same 「+N」 fold as 「最近 +N」 / 「其余 +N」 (owner 2026-11-05); it opens the full list.
        <button onClick={onAll} data-offline-fold="" className="press flex w-full min-w-0 items-center gap-1 rounded-md px-1.5 py-[3px] text-left text-meta/[inherit] text-subtle hover:bg-surface-2/60 hover:text-foreground">
          <ChevronRight size={12} className="shrink-0" />
          <span className="shrink-0">{t("sidebar.moreOffline", { count: hidden })}</span>
        </button>
      )}
    </div>
  );
}

/**
 * Running agents that need nothing (Settings → 侧栏 → 运行中智能体): compact rows (★) or the older
 * 运行中 + avatars row (ring; hover = name, click = open). 「完整显示」 lists them as full rows
 * (lib/sidebarLayout), so they never reach here.
 */
function RunningAgents({ rows, mode }: { rows: AgentRow[]; mode: RunningAgentsMode }) {
  const { t } = useI18n();
  const select = useApp((s) => s.select);
  const selectedId = useApp((s) => s.selectedId);
  const hosts = useSidebarHosts();
  if (rows.length === 0) return null;
  if (mode !== "avatars") return <>{rows.map((row) => <AgentRowButton key={rowKey(row)} row={row} compact />)}</>;
  return (
    <div className="flex items-center gap-2 px-1.5 py-1">
      <span className="shrink-0 text-caption/[inherit] text-subtle">{t("sidebar.runningRow")}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-2 py-0.5">
        {rows.map((row) => (
          <button
            key={rowKey(row)}
            data-tip={row.name}
            aria-label={row.name}
            disabled={hosts?.stateOf(row.hostId) === "offline"}
            onClick={() => void select(row.id, row.hostId)}
            onContextMenu={contextMenu(() => agentMenu(row.session, t, row.hostId))}
            // The open agent stays here (opening never moves a row): ringed.
            className={`press-avatar rounded-full ${row.id === selectedId ? "ring-2 ring-accent ring-offset-1 ring-offset-surface" : ""}`}
            aria-current={row.id === selectedId ? "true" : undefined}
          >
            <StripAvatar row={row} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** A 运行中 strip avatar: every one here is running, so the ring marks only the owner's own turns (方案一, same as the rows). */
function StripAvatar({ row }: { row: AgentRow }) {
  const focus = useApp((s) => s.hosts?.active ?? "local");
  const ring = useOwnerRunRing(row.hostId ?? focus, row.session.cutexSessionId);
  return <span className="relative flex"><StatusAvatar hostId={row.hostId ?? focus} name={row.name} initial={row.initial} color={row.color} avatar={row.session.avatar} seed={row.session.cutexSessionId} size={20} signal="running" running={ring} /><SidebarPauseTag hostId={row.hostId ?? focus} session={row.session} corner /></span>;
}

/** A compact roster row: offline agents dimmed (grey avatar), the others the compact agent row. */
function CompactRow({ row }: { row: AgentRow }) {
  return row.status === "offline" ? <OfflineRow row={row} /> : <AgentRowButton row={row} compact />;
}

/** The open agent as a host key (rows of the focus host may carry no host). */
function useSelectedKey(): { focus: string; selected: string | null } {
  const focus = useApp((s) => s.hosts?.active ?? "local");
  const selected = useApp((s) => (s.view.kind === "conversation" && s.selectedId ? hostKey(s.selectedHost ?? focus, s.selectedId) : null));
  return { focus, selected };
}

/** A group's recently worked agents (lib/sidebarLayout `recent`: capped, in the roster order) as compact rows. */
function RecentRows({ rows }: { rows: AgentRow[] }) {
  return (
    <>
      {rows.map((row) => (
        <CompactRow key={rowKey(row)} row={row} />
      ))}
    </>
  );
}

/** A fold lists at least this many rows before it shows its filter field. */
const REST_FILTER_FROM = 8;

/**
 * 「› 在线空闲 +N」 / 「› 离线 +N」 (lib/sidebarLayout `idle` / `offline`: every agent of the group not listed,
 * by name), expanded per group in `restOpen` / `offlineFoldOpen`. Expanded, the agents are listed in place,
 * with a filter field (by name) when there are many. Collapsed, the open agent stays listed under it
 * (opening never hides a row). Nothing when empty.
 */
function AgentFold({ kind, groupId, hostId, rows }: { kind: "idle" | "offline"; groupId: string; hostId?: string; rows: AgentRow[] }) {
  const { t } = useI18n();
  const prefs = useUiPrefs();
  const { focus, selected } = useSelectedKey();
  const list = kind === "idle" ? "restOpen" : "offlineFoldOpen";
  const open = hostId ? hostListKeys(list, [hostId]).includes(hostKey(hostId, groupId)) : prefs[list].includes(groupId);
  const [filter, setFilter] = useState("");
  if (rows.length === 0) return null;
  const isSelected = (r: AgentRow) => hostKey(r.hostId ?? focus, r.id) === selected;
  const shown = foldRows(rows, { open, filter, keep: isSelected, nameOf: shownName });
  const filterLabel = t("sidebar.restFilter", { count: rows.length });
  return (
    <div data-agent-fold={kind}>
      <button
        onClick={() => {
          setFilter("");
          (kind === "idle" ? toggleRestOpen : toggleOfflineFoldOpen)(groupId, hostId);
        }}
        aria-expanded={open}
        className="press flex w-full min-w-0 items-center gap-1 rounded-md px-1.5 py-[3px] text-left text-meta/[inherit] text-subtle hover:bg-surface-2/60 hover:text-foreground"
      >
        <ChevronRight size={12} className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="shrink-0">{t(kind === "idle" ? "sidebar.idleFold" : "sidebar.offlineFold", { count: rows.length })}</span>
      </button>
      {open && rows.length >= REST_FILTER_FROM && (
        <div className="py-0.5 pr-1 pl-5">
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !filter) return;
              e.stopPropagation();
              setFilter("");
            }}
            placeholder={filterLabel}
            aria-label={filterLabel}
            data-rest-filter=""
            className="h-6 w-full rounded-ctl border border-border bg-background px-2 text-meta outline-none placeholder:text-subtle focus:border-accent"
          />
        </div>
      )}
      {shown.map((row) => (
        <CompactRow key={rowKey(row)} row={row} />
      ))}
      {open && filter.trim() !== "" && shown.length === 0 && <p className="py-0.5 pl-5 text-caption/[inherit] text-subtle">{t("sidebar.restNoMatch")}</p>}
    </div>
  );
}

interface DropTarget {
  id: string;
  after: boolean;
}

/**
 * Project drag-to-reorder, stable for the sidebar's life. dragover fires continuously, so the
 * drop target lives outside React state: only the headers whose drop line changes re-render,
 * not the whole sidebar with every agent row.
 */
interface ProjectDrag {
  start(key: string): void;
  over(key: string, after: boolean): void;
  drop(): void;
  end(): void;
  subscribe(listener: () => void): () => void;
  target(): DropTarget | null;
}

const ProjectDragContext = createContext<ProjectDrag | null>(null);
/** 侧栏视图: the group keys shown although they are not in the view (the open agent's project), tagged 「不在此视图」. */
const OutsideViewContext = createContext<ReadonlySet<string>>(new Set());

function createDropStore() {
  let target: DropTarget | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => target,
    set(next: DropTarget | null) {
      if (next === target || (next && target && next.id === target.id && next.after === target.after)) return;
      target = next;
      for (const l of listeners) l();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const noSubscribe = () => () => {};

/** Drop indicator on a project header: line above / below, or none. */
function useDropAt(drag: ProjectDrag | null, key: string | null): "before" | "after" | null {
  return useSyncExternalStore(drag?.subscribe ?? noSubscribe, () => {
    const t = drag?.target();
    return t && key && t.id === key ? (t.after ? "after" : "before") : null;
  });
}

/** A group's drag key: projects only, and not while a search filters the list (the order would be partial). */
function dragKeyOf(g: SidebarGroup, searching: boolean): string | null {
  return g.kind === "project" && !searching ? groupKey(g) : null;
}

/**
 * A sidebar group folded by its header (`foldedProjects`, remembered so it stays folded when the
 * sidebar remounts, e.g. back from 设置); `hostId` undefined = the focus host.
 */
function useGroupOpen(groupId: string, hostId?: string): [boolean, () => void] {
  const prefs = useUiPrefs();
  const folded = hostId ? hostListKeys("foldedProjects", [hostId]).includes(hostKey(hostId, groupId)) : prefs.foldedProjects.includes(groupId);
  return [!folded, () => toggleProjectFolded(groupId, hostId)];
}

/**
 * `dragKey`: null = not draggable; `dragging`: this group is the one being dragged. `collapse`: a one-row
 * project opened in place (OneRowProject): its header click goes back to one row instead of folding.
 */
/**
 * A roster block that shows nothing under its title (folded, no pinned or attention rows under it): the next block's
 * title touches it (styles.css roster spacing; owner 2026-11-19 zero gap between titles). A block with rows under its
 * title keeps the gap after them, folded or not (cross-review: a folded 文件夹 still lists its attention projects).
 */
const endsTitle = (only: boolean) => (only ? "" : undefined);

/** `nested`: a host's 独立智能体 under the merged 独立智能体 row (侧栏底部 合并, owner 2026-12-05): a light host sub-header. */
type GroupProps = { layout: GroupLayout; dragKey: string | null; dragging: boolean; searching: boolean; collapse?: () => void; nested?: boolean };

/** The header's host mark, named once for the group's rows (GroupHostMarkContext). */
function GroupHostMark({ group, children }: { group: GroupLayout["group"]; children: ReactNode }) {
  const hosts = useSidebarHosts();
  const look = groupMark(hosts, group);
  return <GroupHostMarkContext value={look ? look.id : null}>{children}</GroupHostMarkContext>;
}

const Group = memo(function Group(props: GroupProps) {
  return (
    <GroupHostMark group={props.layout.group}>
      <GroupBody {...props} />
    </GroupHostMark>
  );
});

function GroupBody({ layout, dragKey, dragging: dragged, searching, collapse, nested = false }: GroupProps) {
  const { t } = useI18n();
  const { group } = layout;
  const hosts = useSidebarHosts();
  const own = !group.hostId || group.hostId === hosts?.focus;
  const [userOpen, toggleUserOpen] = useGroupOpen(group.id, own ? undefined : group.hostId);
  const open = collapse ? true : userOpen;
  const toggleOpen = collapse ?? toggleUserOpen;
  const title = group.kind === "project" ? group.name : t("sidebar.independent");
  // The project directory only (a string): a header no longer re-renders on every change of its host's rows (audit FS-03).
  const root = useApp((s) => (group.kind === "project" ? projectRootFor(sidebarOf(s, group.hostId), group.id) : null));
  // Project mutes are the focus host's notification levels (other hosts: not shown yet).
  const muted = useProjectMuted(group.id) && own;
  const look = groupMark(hosts, group);
  const state = hosts?.stateOf(group.hostId) ?? "live";
  const prefs = useUiPrefs();
  const projectIcons = useProjectIcons();
  const remark = groupRemark(prefs.projectRemarks, group, hosts?.focus ?? "local");
  const drag = useContext(ProjectDragContext);
  const dropLine = useDropAt(drag, dragKey);
  const dropAt = dragKey && !dragged ? dropLine : null;
  // A host sub-header draws no band or tint (owner 2026-12-05: lighter than a project folder).
  const block = projectBlockLook(nested ? "none" : prefs.projectSeparation, group.kind === "project" ? group.color : NEUTRAL_GROUP);
  const projectView = useProjectViewAvailable();
  const standalone = group.kind === "independent";
  // 独立智能体: the filter by who created them (lib/standaloneFilter); the header's counts stay the whole group's.
  const groupHost = group.hostId ?? hosts?.focus ?? "local";
  const { selected } = useSelectedKey();
  const byCreator = useStandaloneFilter(standalone ? group : null, groupHost, selected);
  const kept = (rows: AgentRow[]) => (byCreator.filter === "all" ? rows : rows.filter(byCreator.keep));
  const keptRows = { big: kept(layout.big), running: kept(layout.running), recent: kept(layout.recent), idle: kept(layout.idle), offline: kept(layout.offline) };
  const nothingKept = byCreator.filter !== "all" && Object.values(keptRows).every((r) => r.length === 0);
  const outsideView = useContext(OutsideViewContext);
  return (
    <section {...(standalone && !nested ? { "data-stick-group": `independent:${groupKey(group)}`, "data-stick-system": "", "data-stick-label": look ? `${title} · ${look.label}` : title } : {})} data-roster-kind={nested ? "host" : standalone ? "system" : "project"} data-independent-host={nested ? groupHost : undefined} className={`relative ${block.className} ${dragged ? "opacity-40" : ""} ${state === "offline" ? "opacity-50" : ""}`} style={block.style} data-project-block={block.style ? prefs.projectSeparation : undefined} data-folded={open ? undefined : ""} data-ends-title={endsTitle(!open && pinnedRows(layout.big).length === 0)} data-group-key={groupKey(group)}>
      {dropAt && <div className={`pointer-events-none absolute right-1 left-1 h-0.5 rounded bg-accent ${dropAt === "before" ? "-top-1" : "-bottom-1"}`} />}
      <div
        // Folded with the open agent inside: highlighted like a collapsed row.
        className={`group/header flex items-center rounded-md ${!open && layout.hasSelected ? "bg-surface-2" : ""} ${block.headerClassName}`}
        data-highlight={!open && layout.hasSelected ? "" : undefined}
        data-stick={nested ? "project" : standalone ? "edge" : "project"}
        draggable={!!dragKey}
        onDragStart={(e) => {
          if (!drag || !dragKey) return;
          e.dataTransfer.effectAllowed = "move";
          drag.start(dragKey);
        }}
        onDragOver={(e) => {
          if (!drag || !dragKey) return;
          e.preventDefault();
          const box = e.currentTarget.getBoundingClientRect();
          drag.over(dragKey, e.clientY > box.top + box.height / 2);
        }}
        onDrop={(e) => {
          e.preventDefault();
          drag?.drop();
        }}
        onDragEnd={() => drag?.end()}
        onContextMenu={contextMenu(() => projectMenu(group, root, !open, toggleOpen, t))}
      >
        {/* A project title's cover while it is stuck (components/RosterStick coverKeys; none where it rests). */}
        {!standalone && <span aria-hidden data-stick-cover="" />}
        <button
          onClick={() => { if (state === "offline") useApp.getState().notify(t("sidebar.hostRowOffline", { host: look?.label ?? group.hostId ?? "" })); toggleOpen(); }}
          aria-expanded={open}
          data-tip={[t(open ? "fold.collapse" : "fold.unfold"), root, group.kind === "project" ? t("projects.idLine", { id: group.id }) : null].filter(Boolean).join("\n")}
          data-standalone-header={standalone ? "" : undefined}
          data-system-row={standalone ? "" : undefined}
          data-highlight={standalone && !open && layout.hasSelected ? "" : undefined}
          className={nested ? HOST_SUBHEADER : standalone ? STANDALONE_HEADER : "press group/fold flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-left"}
        >
          {/* The group icon is its fold toggle (chevron on hover / focus). */}
          {nested ? (
            <>
              <ChevronRight size={12} strokeWidth={2.4} aria-hidden className={`shrink-0 text-subtle transition-transform ${open ? "rotate-90" : ""}`} />
              {look ? <HostMark host={look} className="min-w-6 shrink" /> : <span className="truncate">{group.hostId ?? hosts?.focus}</span>}
            </>
          ) : standalone ? (
            <StandaloneTitle icon={StandaloneAgentsIcon} title={title} open={open} />
          ) : (
            <>
              <ProjectIcon source={group.kind === "project" ? { color: group.color, badge: group.badge || title.slice(0, 1), icon: groupIcon(projectIcons, group, hosts?.focus ?? "local") } : { glyph: StandaloneAgentsIcon }} toggle={open ? "open" : "closed"} />
              <span className="truncate text-xs font-semibold text-muted"><ScriptText text={title} /></span>
            </>
          )}
          {look && !nested && <HostMark host={look} className={standalone ? "min-w-6 shrink" : "shrink-0"} />}
          {layout.starred && <Star size={10} className="shrink-0 fill-warn text-warn" aria-label={t("sidebar.starred")} />}
          {muted && <BellOff size={10} className="shrink-0 text-subtle" />}
          {group.kind === "project" && <ProjectPausedMark hostId={group.hostId ?? hosts?.focus ?? "local"} projectId={group.id} />}
          {group.kind === "project" && group.lifecycleCode && <Tag fit className="max-w-max" data-project-lifecycle={group.lifecycleCode}>{t("sidebar.projectLifecycleOther", { code: group.lifecycleCode })}</Tag>}
          {standalone && !nested && <SystemLine />}
          {state === "live" ? (
            // Always shown (design 060 §10.6: who runs and who is online is what the roster is asked most).
            <GroupCounts running={layout.runningCount} online={layout.onlineCount} needs={layout.needsYouCount} />
          ) : (
            <span className="ml-auto" />
          )}
        </button>
        {state !== "live" && look && <HostStatusAction look={look} state={state} />}
        {group.kind === "project" && projectView && (
          <button
            onClick={() => openProjectViewPane(group.hostId ?? hosts?.focus ?? "local", group.id)}
            data-tip={t("sidebar.openProjectView")}
            aria-label={t("sidebar.openProjectView")}
            data-open-project-view=""
            className="press-icon hidden rounded p-0.5 text-subtle group-focus-within/header:block group-hover/header:block hover:bg-surface-2 hover:text-foreground"
          >
            <LayoutDashboard size={14} />
          </button>
        )}
        {group.kind === "project" && (
          <button onClick={() => services.ui.openPage("projects.page", { project: group.id, tab: "settings", ...(own ? {} : { host: group.hostId! }) })} data-tip={t("nav.projectSettings")} aria-label={t("nav.projectSettings")} className="press-icon mr-1 hidden rounded p-0.5 text-subtle group-focus-within/header:block group-hover/header:block hover:bg-surface-2 hover:text-foreground">
            <ICONS.settings size={14} />
          </button>
        )}
      </div>
      {/* 侧栏视图: the open agent's project, listed although the shown view does not hold it. */}
      {outsideView.has(groupKey(group)) && <div className={`flex items-center gap-1 truncate pr-1.5 pb-0.5 pl-6 text-caption/[inherit] text-subtle ${block.metaClassName}`} data-outside-view=""><Icon name="hide" size="xs" className="shrink-0" aria-hidden />{t("sidebarViews.outside")}</div>}
      {/* Folded by its header: pins stay listed (never folded away). */}
      {!open && <PinnedRows rows={layout.big} className={block.bodyClassName} />}
      {open && remark && (
        // 本机备注 under the header. The project directory is never a sidebar line (owner 2026-10-14: it
        // only shifted the list when a project got selected): it stays in the header / remark tooltips
        // and on the project page.
        <div className={`truncate pr-1.5 pb-0.5 pl-6 text-caption/[inherit] text-subtle ${block.metaClassName}`} data-project-remark="" data-tip={[remark, t("remark.tooltip"), root].filter(Boolean).join("\n")}>
          <ScriptText text={remark} />
        </div>
      )}
      {open && byCreator.options && <StandaloneFilterRow hostId={groupHost} groupId={group.id} options={byCreator.options} filter={byCreator.filter} className={block.metaClassName} />}
      {open && (
        <div className={block.bodyClassName}>
          {/* Listed (big rows: Director, pins, needs-you / error, running; quiet running ones compact; then recently worked, capped), then the two folds. */}
          {keptRows.big.map((row) => (
            <AgentRowButton key={rowKey(row)} row={row} />
          ))}
          <RunningAgents rows={keptRows.running} mode={prefs.runningAgents} />
          <RecentRows rows={keptRows.recent} />
          <AgentFold kind="idle" groupId={group.id} hostId={own ? undefined : group.hostId} rows={keptRows.idle} />
          <AgentFold kind="offline" groupId={group.id} hostId={own ? undefined : group.hostId} rows={keptRows.offline} />
          {nothingKept && <div className="py-0.5 pr-1 pl-6 text-caption/[inherit] text-subtle" data-standalone-filter-empty="">{t("sidebar.standaloneFilter.empty")}</div>}
        </div>
      )}
    </section>
  );
}

/** 星标展开: every unstarred project one row under 其他项目 (running / needs-you totals on the header). */
function OtherProjects({ layouts }: { layouts: GroupLayout[] }) {
  const { t } = useI18n();
  const [open, toggleOpen] = useGroupOpen("__other__");
  if (layouts.length === 0) return null;
  const running = layouts.reduce((n, l) => n + l.runningCount, 0);
  const needs = layouts.reduce((n, l) => n + l.needsYouCount, 0);
  return (
    <section data-roster-kind="system" data-ends-title={endsTitle(!open)}>
      <button onClick={toggleOpen} className="press flex w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-left">
        <Icon name={open ? "expand" : "collapsed"} size="xs" className="text-subtle" />
        <span className="truncate text-xs font-semibold text-muted">{t("sidebar.otherProjects")}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-caption/[inherit]">
          {needs > 0 && <span className="font-semibold text-warn">{t("sidebar.needsYouCount", { count: needs })}</span>}
          {running > 0 && <span className="text-accent">{t("sidebar.runningCount", { count: running })}</span>}
          <span className="text-subtle">{layouts.length}</span>
        </span>
      </button>
      {open && (
        <div className="pl-1" data-roster-body="" style={{ "--band-extra": "4px" } as CSSProperties}>
          {layouts.map((l) => (
            <OneRowProject key={groupKey(l.group)} layout={l} />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * A project header's counts (design 060 B, always shown): 「● 2 运行 · 7 在线 · ⚠ 1」. Running in the
 * accent colour, needs-you in the warning colour (the words in the tooltip).
 */
function GroupCounts({ running, online, needs }: { running: number; online: number; needs: number }) {
  const { t } = useI18n();
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1 text-caption/[inherit] text-subtle tabular-nums" data-group-counts="">
      {running > 0 && (
        <>
          <span className="flex items-center gap-1 text-accent" data-tip={t("sidebar.runningCount", { count: running })}>
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            {t("sidebar.runningShort", { count: running })}
          </span>
          <span aria-hidden>·</span>
        </>
      )}
      <span>{t("sidebar.online", { count: online })}</span>
      {needs > 0 && (
        <span className="ml-0.5 flex items-center gap-0.5 font-semibold text-warn" data-tip={t("sidebar.needsYouCount", { count: needs })} data-group-needs="">
          <TriangleAlert size={10} />
          {needs}
        </span>
      )}
    </span>
  );
}

/** Folded folder totals: compact (icon + number, the words in the tooltip) so the name keeps its room. */
function FolderTotals({ needsYou, updates = 0, running }: { needsYou: number; updates?: number; running: number }) {
  const { t } = useI18n();
  return (
    <>
      {needsYou > 0 && (
        <span className="flex shrink-0 items-center gap-0.5 font-semibold text-warn" data-tip={t("sidebar.needsYouCount", { count: needsYou })}>
          <TriangleAlert size={10} />
          {needsYou}
        </span>
      )}
      {updates > 0 && (
        <span className="flex shrink-0 items-center gap-0.5 text-muted" data-tip={`${t("section.updatesCount", { count: updates })} · ${t("section.updatesHint")}`}>
          <CircleCheck size={10} />
          {updates}
        </span>
      )}
      {running > 0 && (
        <span className="flex shrink-0 items-center gap-1 text-accent" data-tip={t("sidebar.runningCount", { count: running })}>
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          {running}
        </span>
      )}
    </>
  );
}

/**
 * A folder's header row, the parent level of the projects under it (owner 2026-11-05): it starts a little
 * left of a project's icon (outdented, never clipped: the roster keeps its padding), the folder's icon
 * (lib/folderLook; the chevron while pointing at it), the name in the folder's colour as strong as a project
 * name, then — right-aligned — the totals (needs-you, updates, running) and the project count. No thick line (owner
 * 2026-11-18: in place it looks exactly as when stuck at an edge; it is the same element). A 系统行 has a gap there
 * that 系统行样式 can draw as a dashed line. Owner folders, 未分组 and the automatic 「更早的项目」 share it.
 */
function FolderHeader({ privateId, look, name, count, open, onToggle, title, totals, system = false }: { privateId?: string; look: FolderLook; name: string; count: number; open: boolean; onToggle(): void; title: string; totals?: ReactNode; system?: boolean }) {
  return (
    <button
      onClick={onToggle}
      aria-expanded={open}
      data-tip={title}
      data-folder-header=""
      data-system-row={system ? "" : undefined}
      className="press group/fold -ml-1 flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-md py-1 pr-1.5 pl-0.5 text-left text-caption/[inherit] whitespace-nowrap text-subtle hover:bg-surface-2/60"
    >
      <span className="folder-ink relative flex h-5 w-[18px] shrink-0 items-center justify-center">
        {privateId ? <BoundIcon target={groupBinding(privateId)} size={14} className="group-hover/fold:invisible group-focus-visible/fold:invisible">
          <look.icon size={14} strokeWidth={2.2} aria-hidden className="group-hover/fold:invisible group-focus-visible/fold:invisible" />
        </BoundIcon> : <look.icon size={14} strokeWidth={2.2} aria-hidden className="group-hover/fold:invisible group-focus-visible/fold:invisible" />}
        <span aria-hidden className="invisible absolute inset-0 flex items-center justify-center group-hover/fold:visible group-focus-visible/fold:visible">
          <ChevronRight size={14} strokeWidth={2.4} className={`transition-transform ${open ? "rotate-90" : ""}`} />
        </span>
      </span>
      <span className="folder-ink min-w-[2.5em] truncate text-ui/[inherit] font-semibold" data-folder-name="">
        <ScriptText text={name} />
      </span>
      {system ? <SystemLine /> : <span className="min-w-2 flex-1" aria-hidden />}
      {totals}
      <span className="shrink-0 tabular-nums" data-folder-count="">{count}</span>
    </button>
  );
}

/**
 * A standalone row on the folder level that is not a folder (owner 2026-11-06): the independent group (独立
 * 智能体, one per host) and quick chats. Same left edge, icon box and name type as FolderHeader, so it never
 * reads as the child of the folder above it; what only a folder has is left out: its colour, the count beside
 * the name and the thick line. Neutral colours; the meta (host chip, counts, time) stays right-aligned.
 */
/** A host's sub-header under the merged 独立智能体 row: lighter than a project folder, no band (owner 2026-12-05). */
const HOST_SUBHEADER = "press group/fold flex h-6 min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-md pr-1.5 pl-1 text-left text-caption/[inherit] whitespace-nowrap text-subtle hover:bg-surface-2/60";
const STANDALONE_HEADER = "press group/fold -ml-1 flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-md py-1 pr-1.5 pl-0.5 text-left text-caption/[inherit] whitespace-nowrap text-subtle hover:bg-surface-2/60";
/**
 * A system row's trailing line (styles.css `.system-line`): 虚线 draws it thin, grey and dashed where a folder has its thick
 * coloured one; 灰底条 hides it (the row sits on a grey band instead). Either way it keeps the meta right-aligned.
 */
function SystemLine() {
  return <span className="system-line min-w-2 flex-1" aria-hidden />;
}

/**
 * The host chip of a group header: a project's as the host-mark settings say; 独立智能体 groups (one per host) name
 * their host whenever hosts are marked, this computer included (owner 2026-12-02: 「两行『独立 Maid』用同一种写法」 —
 * the local one had no chip beside 「独立 Maid · remote」).
 */
function groupMark(hosts: ReturnType<typeof useSidebarHosts>, group: GroupLayout["group"]) {
  return group.kind === "independent" && hosts?.marks ? hosts.look(group.hostId) : sidebarMark(hosts, group.hostId);
}

function StandaloneTitle({ icon: Icon, title, open }: { icon: ComponentType<LucideProps>; title: string; open: boolean }) {
  return (
    <>
      <span className="relative flex h-5 w-[18px] shrink-0 items-center justify-center text-muted">
        <Icon size={14} strokeWidth={2.2} aria-hidden className="group-hover/fold:invisible group-focus-visible/fold:invisible" />
        <span aria-hidden className="invisible absolute inset-0 flex items-center justify-center group-hover/fold:visible group-focus-visible/fold:visible">
          <ChevronRight size={14} strokeWidth={2.4} className={`transition-transform ${open ? "rotate-90" : ""}`} />
        </span>
      </span>
      <span className="min-w-[2.5em] shrink-[0.2] truncate text-ui/[inherit] font-semibold text-muted" data-standalone-name="">
        <ScriptText text={title} />
      </span>
    </>
  );
}

/**
 * 「更早的项目」 (design 060 §5.4): projects quiet for the 更早的项目 setting, as an automatic folder that
 * looks like the owner's (FolderHeader; lib/folderLook OLDER_FOLDER_LOOK): one row each, folded by default (open per
 * list in `restOpen` under `foldId`). Not renameable or deletable, its members derived; nothing goes into
 * `sidebarSections`, so an owner folder of the same name is a different folder. Starring a project brings it
 * back up. Totals of what runs or wants the owner stay on the header (nothing under it should, by the rule,
 * but a held layout may lag).
 */
function OlderProjects({ layouts, foldId, nested = false, forceOpen = false }: { layouts: GroupLayout[]; foldId: string; nested?: boolean; forceOpen?: boolean }) {
  const { t } = useI18n();
  const prefs = useUiPrefs();
  const open = forceOpen || prefs.restOpen.includes(foldId);
  if (layouts.length === 0) return null;
  const needs = layouts.reduce((n, l) => n + l.needsYouCount, 0);
  const running = layouts.reduce((n, l) => n + l.runningCount, 0);
  const days = prefs.olderProjectsAfter === "off" ? 0 : prefs.olderProjectsAfter;
  const look = OLDER_FOLDER_LOOK;
  return (
    <section {...(nested ? {} : { "data-stick-group": "older", "data-stick-system": "", "data-stick-label": t("sidebar.olderProjects") })} data-roster-kind={nested ? "project" : "system"} data-folded={open ? undefined : ""} data-ends-title={endsTitle(!open)} data-older-projects="" style={folderStyle(look)}>
      <div className="flex items-center rounded-md" data-stick={nested ? "project" : "edge"}>
        <FolderHeader system={!nested} look={look} name={t("sidebar.olderProjects")} count={layouts.length} open={open} onToggle={() => toggleRestOpen(foldId)} title={t("sidebar.olderProjectsHint", { days })} totals={<FolderTotals needsYou={needs} running={running} />} />
      </div>
      {open && (
        <div className="pl-2" data-roster-body="" style={{ "--band-extra": "4px" } as CSSProperties}>
          {layouts.map((l) => (
            <OneRowProject key={groupKey(l.group)} layout={l} />
          ))}
        </div>
      )}
    </section>
  );
}

/** The 「更早的项目」 fold key of the main list, or of a folder (lib/sidebarSections). */
const olderFoldId = (section?: string) => (section ? `__older__:${section}` : "__older__");

/**
 * A project shown as one row (no agent online, 其他项目, 更早的项目): badge, name, needs-you / running counts,
 * last activity. A click opens it in place as the full group with the same three segments as every other
 * project (lib/openedProjects, this run only); its header click folds it back. Nothing opens on hover
 * (owner 2026-11-05: the old flyout is gone). Pins stay listed under the row.
 */
function OneRowProject(props: { layout: GroupLayout; dragKey?: string | null; dragging?: boolean }) {
  return (
    <GroupHostMark group={props.layout.group}>
      <OneRowBody {...props} />
    </GroupHostMark>
  );
}

function OneRowBody({ layout, dragKey = null, dragging = false }: { layout: GroupLayout; dragKey?: string | null; dragging?: boolean }) {
  const { t } = useI18n();
  const { group } = layout;
  const key = groupKey(group);
  const opened = useOpenedProject(key);
  const title = group.kind === "project" ? group.name : t("sidebar.independent");
  // The project directory only (a string): a header no longer re-renders on every change of its host's rows (audit FS-03).
  const root = useApp((s) => (group.kind === "project" ? projectRootFor(sidebarOf(s, group.hostId), group.id) : null));
  const hosts = useSidebarHosts();
  // Project mutes are the focus host's notification levels (other hosts: not shown yet).
  const muted = useProjectMuted(group.id) && (!group.hostId || group.hostId === hosts?.focus);
  const look = groupMark(hosts, group);
  const prefs = useUiPrefs();
  const projectIcons = useProjectIcons();
  const remark = groupRemark(prefs.projectRemarks, group, hosts?.focus ?? "local");
  const block = projectBlockLook(prefs.projectSeparation, group.kind === "project" ? group.color : NEUTRAL_GROUP);
  if (opened) return <Group layout={{ ...layout, mode: "full" }} dragKey={dragKey} dragging={dragging} searching={false} collapse={() => toggleOpenedProject(key)} />;
  const standalone = group.kind === "independent";
  return (
    <div data-roster-kind={standalone ? "system" : "project"} data-folded="" data-ends-title={endsTitle(pinnedRows(layout.big).length === 0)}>
      <div className={block.rowClassName || undefined} style={block.style} data-group-key={key} data-one-row="" onContextMenu={contextMenu(() => projectMenu(group, root, true, null, t))}>
        <button
          onClick={() => toggleOpenedProject(key)}
          data-tip={[remark && t("remark.withText", { text: remark }), root, group.kind === "project" ? t("projects.idLine", { id: group.id }) : null, t("fold.unfold")].filter(Boolean).join("\n")}
          aria-expanded={false}
          data-highlight={layout.hasSelected ? "" : undefined}
          data-standalone-header={standalone ? "" : undefined}
          data-system-row={standalone ? "" : undefined}
          className={standalone ? `${STANDALONE_HEADER} w-full ${layout.hasSelected ? "bg-surface-2" : ""}` : `press group/fold flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left ${layout.hasSelected ? "bg-surface-2" : "hover:bg-surface-2/60"}`}
        >
          {/* The icon stands where the chevron was (chevron while pointing at it), as in an expanded header. */}
          {standalone ? (
            <StandaloneTitle icon={StandaloneAgentsIcon} title={title} open={false} />
          ) : (
            <>
              <ProjectIcon source={group.kind === "project" ? { color: group.color, badge: group.badge || title.slice(0, 1), icon: groupIcon(projectIcons, group, hosts?.focus ?? "local") } : { glyph: StandaloneAgentsIcon }} toggle="closed" />
              <span className="min-w-0 truncate text-xs font-semibold text-muted"><ScriptText text={title} /></span>
            </>
          )}
          {look && <HostMark host={look} className={standalone ? "min-w-6 shrink" : "shrink-0"} />}
          {muted && <BellOff size={10} className="shrink-0 text-subtle" />}
          {group.kind === "project" && <ProjectPausedMark hostId={group.hostId ?? hosts?.focus ?? "local"} projectId={group.id} />}
          {group.kind === "project" && group.lifecycleCode && <Tag fit className="max-w-max" data-project-lifecycle={group.lifecycleCode}>{t("sidebar.projectLifecycleOther", { code: group.lifecycleCode })}</Tag>}
          {standalone && <SystemLine />}
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-caption/[inherit]">
            {layout.needsYouCount > 0 && <span className="font-semibold text-warn">{t("sidebar.needsYouCount", { count: layout.needsYouCount })}</span>}
            {layout.runningCount > 0 && <span className="text-accent">{t("sidebar.runningCount", { count: layout.runningCount })}</span>}
            <span className="text-subtle">{relativeTime(layout.lastActivity)}</span>
          </span>
        </button>
      </div>
      <PinnedRows rows={layout.big} className="pl-1" />
    </div>
  );
}

/** One project of a laid-out list: its one-row form or the full group. */
const LaidOutProject = memo(function LaidOutProject({ layout, dragKey, dragging, searching }: { layout: GroupLayout; dragKey: string | null; dragging: boolean; searching: boolean }) {
  return layout.mode === "collapsed" ? <OneRowProject layout={layout} dragKey={dragKey} dragging={dragging} /> : <Group layout={layout} dragKey={dragKey} dragging={dragging} searching={searching} />;
});

interface SectionDrop {
  /** A project is being dragged (the header takes drops). */
  active: boolean;
  over: boolean;
  onDragOver(): void;
  onDragLeave(): void;
  onDrop(): void;
}

/**
 * An owner folder (lib/sidebarSections) over its projects, read as the parent level (FolderHeader; folded:
 * needs-you / new results / running totals). Open, its projects are nested by indent only (owner 2026-11-05:
 * no rule beside them, the projects draw their own lines). Searching lists every match regardless of the fold.
 */
function ProjectSection({ section, layouts, older, visible, searching, dragged, drop }: { section: SidebarSection; layouts: GroupLayout[]; older: GroupLayout[]; visible: readonly string[]; searching: boolean; dragged: string | null; drop: SectionDrop }) {
  const { t } = useI18n();
  const { sectionCollapsedShows } = useUiPrefs();
  const folded = section.collapsed && !searching;
  const sum = summarizeSection([...layouts, ...older]);
  const shown = visibleInSection(layouts, section.collapsed, searching, sectionCollapsedShows);
  const updates = sum.attention - sum.needsYou;
  const look = folderLook(section.id, section.look);
  return (
    <section data-stick-group={`folder:${section.id}`} data-stick-label={section.name} data-folded={folded ? "" : undefined} data-ends-title={endsTitle(!(shown.length > 0 || (!folded && older.length > 0)))} data-roster-kind="folder" data-sidebar-section={section.id} style={folderStyle(look)}>
      <div
        data-stick="edge"
        data-section-drop-over={drop.over || undefined}
        className={`flex items-center rounded-md ${drop.over ? `ring-1 ring-accent/50 ${DROP_TINT}` : ""}`}
        style={drop.over ? dropTint("var(--accent)", 10) : undefined}
        onContextMenu={contextMenu(() => sectionMenu(section, visible, t))}
        onDragOver={(e) => {
          if (!drop.active) return;
          e.preventDefault();
          drop.onDragOver();
        }}
        onDragLeave={() => drop.onDragLeave()}
        onDrop={(e) => {
          e.preventDefault();
          drop.onDrop();
        }}
      >
        <FolderHeader
          privateId={section.id}
          look={look}
          name={section.name}
          count={sum.projects}
          open={!folded}
          onToggle={() => updateSections((list) => setSectionCollapsed(list, section.id, !section.collapsed))}
          title={t("section.projectsHint", { count: sum.projects })}
          totals={<FolderTotals needsYou={sum.needsYou} updates={updates} running={sum.running} />}
        />
      </div>
      {(shown.length > 0 || (!folded && older.length > 0)) && (
        <div className={folded ? "" : "pl-2"} data-roster-body="">
          {shown.map((l) => (
            <LaidOutProject key={groupKey(l.group)} layout={l} dragKey={folded ? null : dragKeyOf(l.group, searching)} dragging={dragged === groupKey(l.group)} searching={searching} />
          ))}
          {/* Quiet projects of the folder fold inside it (design 060 §4: no folder is special). */}
          {!folded && older.length > 0 && <OlderProjects layouts={older} foldId={olderFoldId(section.id)} nested />}
        </div>
      )}
    </section>
  );
}

/**
 * The 个人助理 group (owner 2026-11-28, lib/sidebarAssistants): every PA agent of the scope, listed directly (no project
 * level) under one folder-style header locked at the very top. Folds like a folder; its menu renames it (empty =
 * follow the 个人助理 term), sets its colour / icon and restores the default. Not draggable, deletable or movable.
 */
function AssistantsGroup({ online, offline, searching, outside = false }: { online: AgentRow[]; offline: AgentRow[]; searching: boolean; outside?: boolean }) {
  const { t } = useI18n();
  const { sidebarAssistantsGroup: own } = useUiPrefs();
  const [open, toggleOpen] = useGroupOpen(ASSISTANTS_GROUP_ID);
  const folded = !open && !searching;
  const name = assistantsGroupName(own, t("sidebar.assistantsGroup"));
  const look = folderLook(ASSISTANTS_GROUP_ID, assistantsLookChoice(own));
  const rows = [...online, ...offline];
  const pinned = folded ? pinnedRows(rows) : [];
  return (
    <section data-stick-group="assistants" data-stick-label={name} data-folded={folded ? "" : undefined} data-ends-title={endsTitle(folded && pinned.length === 0)} data-roster-kind="folder" data-sidebar-assistants="" style={folderStyle(look)}>
      <div data-stick="edge" className="group/pahead flex items-center rounded-md" onContextMenu={contextMenu(() => assistantsGroupMenu(own, name, t))}>
        <FolderHeader privateId={ASSISTANTS_GROUP_ID} look={look} name={name} count={rows.length} open={!folded} onToggle={toggleOpen} title={t("sidebar.assistantsGroupHint", { count: rows.length })} />
        {/* 管理个人助理 on the group (shown on hover / focus): the page with every assistant. */}
        <button type="button" data-pa-group-manage="" aria-label={t("personal-assistants.shelf.groupManage")} data-tip={t("personal-assistants.shelf.groupManage")} onClick={() => openPaSurface("shelf", { scope: "all" })}
          className="press mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-subtle opacity-0 group-hover/pahead:opacity-100 hover:bg-hover hover:text-foreground focus-visible:opacity-100">
          <ICONS.settings size={12} />
        </button>
      </div>
      {/* 侧栏视图 without 个人助理: the group is listed only for the open assistant (as a kept project is). */}
      {outside && <div className="flex items-center gap-1 truncate pr-1.5 pb-0.5 pl-6 text-caption text-subtle" data-outside-view=""><Icon name="hide" size="xs" className="shrink-0" aria-hidden />{t("sidebarViews.outside")}</div>}
      {folded ? (
        <PinnedRows rows={rows} />
      ) : (
        <div className="pl-2" data-roster-body="">
          {/* Director-row size (owner 2026-11-28), offline ones too: a handful of rows the owner talks to most. */}
          {online.map((row) => <AgentRowButton key={rowKey(row)} row={row} lead />)}
          {offline.map((row) => <AgentRowButton key={rowKey(row)} row={row} lead />)}
        </div>
      )}
    </section>
  );
}

/** The kept 个人助理 group's cap (滚动时保持显示): a third of the list area; past it the group scrolls inside. */
const KEPT_GROUP_CAP = "max-h-[33%]";

/** The 「未分组」 fold key (foldedProjects, like the other automatic groups). */
const UNGROUPED_FOLD = "__ungrouped__";

/**
 * 「未分组」 (owner 2026-11-18): the projects in no 文件夹, while there are folders, under a 系统行 (the look of 更早的
 * 项目 / 独立智能体) directly above 独立智能体 — so it sticks at the top while you are in it and waits in the bottom
 * stack otherwise, one click away, instead of the projects scrolling away with nothing to bring them back. Folds like a folder (kept, foldedProjects); dropping a project
 * from a folder on it takes the project out of that folder. Not renameable or deletable; not in 现在·全部.
 */
/**
 * `older` (侧栏底部 合并 / 紧凑一行, owner 2026-12-05): 更早的项目 as the last sub-row inside (its own fold, the same
 * key as the old separate row); the count stays the active projects, what wants the owner includes the older ones.
 * `forceOpen`: drawn open (紧凑一行's panel). `autoOpen`: opens when the selection moves into it.
 */
function UngroupedProjects({ layouts, extra, older = [], searching, drop, forceOpen = false, autoOpen = false, children }: { layouts: GroupLayout[]; extra: GroupLayout[]; older?: GroupLayout[]; searching: boolean; drop: SectionDrop; forceOpen?: boolean; autoOpen?: boolean; children(shown: GroupLayout[]): ReactNode }) {
  const { t } = useI18n();
  const { sectionCollapsedShows } = useUiPrefs();
  const [userOpen, toggleOpen] = useGroupOpen(UNGROUPED_FOLD);
  useOpenOnSelect([...layouts, ...extra].some((l) => l.hasSelected), userOpen, toggleOpen, autoOpen);
  const open = forceOpen || userOpen;
  const folded = !open && !searching;
  const sum = summarizeSection([...layouts, ...extra]);
  const olderNeeds = older.reduce((n, l) => n + l.needsYouCount, 0);
  const olderRunning = older.reduce((n, l) => n + l.runningCount, 0);
  const shown = visibleInSection(layouts, folded, searching, sectionCollapsedShows);
  const look = UNGROUPED_FOLDER_LOOK;
  const name = t("sidebar.ungrouped");
  return (
    <section data-stick-group="ungrouped" data-stick-system="" data-stick-label={name} data-folded={folded ? "" : undefined} data-ends-title={endsTitle(!(shown.length > 0 || (!folded && extra.length + older.length > 0)))} data-roster-kind="system" data-ungrouped="" style={folderStyle(look)}>
      <div
        data-stick="edge"
        data-section-drop-over={drop.over || undefined}
        className={`flex items-center rounded-md ${drop.over ? `ring-1 ring-accent/50 ${DROP_TINT}` : ""}`}
        style={drop.over ? dropTint("var(--accent)", 10) : undefined}
        onDragOver={(e) => {
          if (!drop.active) return;
          e.preventDefault();
          drop.onDragOver();
        }}
        onDragLeave={() => drop.onDragLeave()}
        onDrop={(e) => {
          e.preventDefault();
          drop.onDrop();
        }}
      >
        <FolderHeader system look={look} name={name} count={sum.projects} open={!folded} onToggle={toggleOpen} title={t("sidebar.ungroupedHint", { count: sum.projects })} totals={<FolderTotals needsYou={sum.needsYou + olderNeeds} updates={sum.attention - sum.needsYou} running={sum.running + olderRunning} />} />
      </div>
      {(shown.length > 0 || (!folded && extra.length + older.length > 0)) && (
        <div className={folded ? "" : "pl-2"} data-roster-body="">
          {children(shown)}
          {!folded && <OtherProjects layouts={extra} />}
          {!folded && older.length > 0 && <OlderProjects layouts={older} foldId={olderFoldId()} nested />}
        </div>
      )}
    </section>
  );
}

/** The merged 独立智能体 row's fold key (foldedProjects; open by default). */
const INDEPENDENT_FOLD = "__independent__";

/**
 * A group holding the conversation being viewed opens when the selection moves into it (侧栏底部 合并 / 紧凑一行,
 * owner 2026-12-05); folded again by hand it stays folded until the selection leaves and comes back.
 */
function useOpenOnSelect(has: boolean, open: boolean, toggle: () => void, enabled = true) {
  const was = useRef(false);
  useEffect(() => {
    if (enabled && opensOnSelect(was.current, has, open)) toggle();
    was.current = has;
  }, [has]); // eslint-disable-line react-hooks/exhaustive-deps -- only the selection moving in opens it
}

/**
 * 侧栏底部 合并 (owner 2026-12-05): every host's 独立智能体 under one row 「独立智能体 · N 在线」; open, a light
 * sub-header per host (its colour dot and name, its counts, folded on its own — the host groups' own fold keys, so
 * earlier folds carry over) over that host's agents, with what each host row had: the creator filter, the host menu,
 * 离线 · 重连 / 未连接 · 连接. One host only: no host layer, its group as before.
 */
function IndependentRows({ layouts, searching, forceOpen = false }: { layouts: GroupLayout[]; searching: boolean; forceOpen?: boolean }) {
  const { t } = useI18n();
  const [userOpen, toggle] = useGroupOpen(INDEPENDENT_FOLD);
  const hasSelected = layouts.some((l) => l.hasSelected);
  useOpenOnSelect(hasSelected, userOpen, toggle, layouts.length > 1);
  if (layouts.length === 0) return null;
  if (layouts.length === 1) return <LaidOutProject layout={layouts[0]!} dragKey={null} dragging={false} searching={searching} />;
  const open = forceOpen || searching || userOpen;
  const totals = independentTotals(layouts);
  const title = t("sidebar.independent");
  return (
    <section data-stick-group="independent:all" data-stick-system="" data-stick-label={title} data-roster-kind="system" data-independent-merged="" data-folded={open ? undefined : ""} data-ends-title={endsTitle(!open)}>
      <div className={`flex items-center rounded-md ${!open && hasSelected ? "bg-surface-2" : ""}`} data-stick="edge">
        <button onClick={toggle} aria-expanded={open} data-tip={t(open ? "fold.collapse" : "fold.unfold")} data-standalone-header="" data-system-row="" data-highlight={!open && hasSelected ? "" : undefined} className={`${STANDALONE_HEADER} w-full`}>
          <StandaloneTitle icon={StandaloneAgentsIcon} title={title} open={open} />
          <SystemLine />
          <GroupCounts running={totals.running} online={totals.online} needs={totals.needs} />
        </button>
      </div>
      {open && (
        <div className="pl-1" data-roster-body="">
          {layouts.map((l) => (
            <Group key={groupKey(l.group)} layout={l} dragKey={null} dragging={false} searching={searching} nested />
          ))}
        </div>
      )}
    </section>
  );
}

/** Open panel of 紧凑一行, kept for this run (back from 设置 it is still open). */
let compactOpenNow: BottomItem | null = null;

/**
 * 侧栏底部 紧凑一行 (owner 2026-12-05): 未分组 (with 更早的项目), 独立智能体 and 快速对话 as one row of icon + number at the
 * bottom; a click opens that group right above the row with the merged content, a second click or Esc closes it. What
 * wants the owner shows on the icon as in the rows (⚠ N). The group holding the conversation being viewed opens.
 */
function CompactBottom({ items, ungrouped, older, independents, chats, searching, ungroupedDrop, renderProject }: {
  items: BottomItem[];
  ungrouped: { layouts: GroupLayout[]; extra: GroupLayout[] } | null;
  older: GroupLayout[];
  independents: GroupLayout[];
  chats: AgentRow[];
  searching: boolean;
  ungroupedDrop: SectionDrop;
  renderProject(l: GroupLayout): ReactNode;
}) {
  const { t } = useI18n();
  const [active, setActiveState] = useState<BottomItem | null>(compactOpenNow && items.includes(compactOpenNow) ? compactOpenNow : null);
  const setActive = (next: BottomItem | null) => {
    compactOpenNow = next;
    setActiveState(next);
  };
  const { selected } = useSelectedKey();
  const doc = useOwnerDocument();
  const holder = compactItemOf(
    {
      ungrouped: !!ungrouped && [...ungrouped.layouts, ...ungrouped.extra, ...older].some((l) => l.hasSelected),
      older: older.some((l) => l.hasSelected),
      independent: independents.some((l) => l.hasSelected),
      chats: !!selected && chats.some((r) => rowKey(r) === selected),
    },
    items,
  );
  const was = useRef<BottomItem | null>(null);
  useEffect(() => {
    if (holder && holder !== was.current && active !== holder) setActive(holder);
    was.current = holder;
  }, [holder]); // eslint-disable-line react-hooks/exhaustive-deps -- only the selection moving in opens it
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActive(null);
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [active, doc]);
  if (items.length === 0) return null;
  const sumOf = (ls: GroupLayout[]) => ({ count: ls.length, needs: ls.reduce((n, l) => n + l.needsYouCount, 0) });
  const facts = (item: BottomItem): { icon: ReactNode; label: string; count: number; needs: number } => {
    if (item === "ungrouped") {
      const s = summarizeSection([...(ungrouped?.layouts ?? []), ...(ungrouped?.extra ?? [])]);
      return { icon: <FolderGlyph look={UNGROUPED_FOLDER_LOOK} />, label: t("sidebar.ungrouped"), count: s.projects, needs: s.needsYou + sumOf(older).needs };
    }
    if (item === "older") return { icon: <FolderGlyph look={OLDER_FOLDER_LOOK} />, label: t("sidebar.olderProjects"), ...sumOf(older) };
    if (item === "independent") {
      const x = independentTotals(independents);
      return { icon: <StandaloneAgentsIcon size={14} strokeWidth={2.2} aria-hidden />, label: t("sidebar.independent"), count: x.online, needs: x.needs };
    }
    return { icon: <MessageSquare size={14} strokeWidth={2.2} aria-hidden />, label: t("sidebar.chats"), count: chats.length, needs: 0 };
  };
  return (
    <section data-roster-kind="system" data-sidebar-bottom="compact" data-compact-open={active ?? undefined}>
      {active === "ungrouped" && ungrouped && (
        <UngroupedProjects layouts={ungrouped.layouts} extra={ungrouped.extra} older={older} searching={searching} drop={ungroupedDrop} forceOpen>
          {(shown) => shown.map(renderProject)}
        </UngroupedProjects>
      )}
      {active === "older" && <OlderProjects layouts={older} foldId={olderFoldId()} forceOpen />}
      {active === "independent" && <IndependentRows layouts={independents} searching={searching} forceOpen />}
      {active === "chats" && <ChatsGroup rows={chats} forceOpen />}
      <div className="mt-0.5 flex flex-wrap items-center gap-0.5 px-0.5 py-0.5" role="toolbar" aria-label={t("appearance.sidebarBottom")} data-compact-bar="">
        {items.map((item) => {
          const f = facts(item);
          const on = active === item;
          return (
            <button
              key={item}
              type="button"
              aria-pressed={on}
              aria-label={`${f.label} ${f.count}`}
              data-tip={`${f.label} · ${f.count}`}
              data-compact-item={item}
              onClick={() => setActive(on ? null : item)}
              className={`press flex h-6 items-center gap-1 rounded-md px-1.5 text-caption/[inherit] tabular-nums ${on ? "bg-surface-2 text-foreground" : "text-subtle hover:bg-surface-2/60 hover:text-foreground"}`}
            >
              <span className="flex h-4 w-4 items-center justify-center text-muted">{f.icon}</span>
              <span>{f.count}</span>
              <FolderTotals needsYou={f.needs} running={0} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** A folder look's icon in its colour (紧凑一行's buttons). */
function FolderGlyph({ look }: { look: FolderLook }) {
  return (
    <span className="folder-ink flex" style={folderStyle(look)}>
      <look.icon size={14} strokeWidth={2.2} aria-hidden />
    </span>
  );
}

/** Quick chats (human-create-session): one flat, foldable list, newest first. */
function ChatsGroup({ rows, forceOpen = false }: { rows: AgentRow[]; forceOpen?: boolean }) {
  const { t } = useI18n();
  const [userOpen, toggleOpen] = useGroupOpen("__chats__");
  const open = forceOpen || userOpen;
  const prefs = useUiPrefs();
  // A section header like 独立智能体: the project header treatment in the neutral colour.
  const block = projectBlockLook(prefs.projectSeparation, NEUTRAL_GROUP);
  return (
    <section data-stick-group="chats" data-stick-system="" data-stick-label={t("sidebar.chats")} data-roster-kind="system" className={`relative ${block.className}`} style={block.style} data-project-block={block.style ? prefs.projectSeparation : undefined} data-folded={open ? undefined : ""} data-ends-title={endsTitle(!open && pinnedRows(rows).length === 0)} data-group-key="__chats__">
      <div className={`flex items-center rounded-md ${block.headerClassName}`} data-stick="edge">
        <button
          onClick={toggleOpen}
          aria-expanded={open}
          data-tip={t(open ? "fold.collapse" : "fold.unfold")}
          data-standalone-header=""
          data-system-row=""
          className={`${STANDALONE_HEADER} w-full`}
        >
          <StandaloneTitle icon={MessageSquare} title={t("sidebar.chats")} open={open} />
          <SystemLine />
          {/* Right-aligned like the other rows' meta; only a folder's count sits beside its name. */}
          <span className="ml-auto text-caption/[inherit] text-subtle tabular-nums">{rows.length}</span>
        </button>
      </div>
      {open ? (
        <div className={block.bodyClassName}>
          {rows.map((row) => (
            <AgentRowButton key={rowKey(row)} row={row} />
          ))}
        </div>
      ) : (
        <PinnedRows rows={rows} className={block.bodyClassName} />
      )}
    </section>
  );
}

/** 「离线 · 重连」 / 「未连接 · 连接」 on a header of a host that is not live (RFC §8.5): click = (re)connect that host. */
function HostStatusAction({ look, state }: { look: HostLook; state: HostSidebarState }) {
  const { t } = useI18n();
  const disconnected = !look.connected;
  if (state === "loading") return <span className="mr-1 shrink-0 text-caption/[inherit] text-subtle">{t("sidebar.hostLoading")}</span>;
  return (
    <span className="mr-1 flex shrink-0 items-center gap-1 text-caption/[inherit] text-subtle">
      {t(disconnected ? "sidebar.hostDisconnected" : "sidebar.hostOffline")} ·
      <button
        onClick={() => void (disconnected ? setHostConnected(look.id, true) : api.reconnectHost(look.id).catch(() => {}))}
        className="press rounded px-0.5 text-accent hover:underline"
      >
        {t(disconnected ? "sidebar.hostConnect" : "sidebar.hostReconnect")}
      </button>
    </span>
  );
}

/** A host of the scope without rows (never reached this run): its mark, status and 连接 / 重连 (RFC §8.5). */
function HostOnlyHeader({ look, state }: { look: HostLook; state: HostSidebarState }) {
  const { t } = useI18n();
  return (
    <section data-roster-kind="system" className="opacity-70">
      <div className="flex items-center gap-1.5 px-1.5 py-1">
        <span className="inline-block w-2.5" />
        <HostMark host={look} className="shrink-0" />
        <span className="ml-auto" />
        <HostStatusAction look={look} state={state} />
      </div>
      {state === "live" && <p className="pl-6 text-caption/[inherit] text-subtle">{t("sidebar.hostNoRows")}</p>}
    </section>
  );
}

/** A footer entry (⚙ 设置): compact, red-dot badge. */
function FooterEntry({ entry }: { entry: AppSlotEntry<"nav.primary"> }) {
  const { t } = useI18n();
  const { item } = entry;
  const active = useNavActive(item);
  const badge = item.useBadge?.() ?? null;
  const disabled = entry.mode !== "show";
  const Icon = item.icon;
  // An icon next to the identity button; the name is the tooltip.
  const label = item.title ?? t(item.useTitleKey?.() ?? item.titleKey);
  return (
    <button
      disabled={disabled}
      onClick={(e) => runNav(item, openModifiers(e))}
      {...middleOpen(() => runNav(item, openModifiers({ ctrlKey: false, metaKey: false, shiftKey: false, button: 1 })))}
      data-tip={[label, badge?.title].filter(Boolean).join("\n")}
      aria-label={label}
      className={`press-icon relative flex shrink-0 items-center rounded p-1.5 hover:bg-surface-2 hover:text-foreground disabled:opacity-50 ${active ? "bg-surface-2 text-foreground" : ""}`}
    >
      <Icon size={14} />
      <LocalBadge moduleId={entry.moduleId} />
      {badge?.dot && <span className="absolute top-1 right-0.5 h-1.5 w-1.5 rounded-full bg-danger" />}
    </button>
  );
}

/** The `nav.primary` entries of one area, each in its own error boundary. */
function PrimaryNav({ area }: { area: NavArea }) {
  const entries = useSlot("nav.primary").filter((e) => (e.item.area ?? "top") === area);
  return (
    <>
      {entries.map((e) => (
        <ItemBoundary key={e.item.id} moduleId={e.moduleId}>
          <FooterEntry entry={e} />
        </ItemBoundary>
      ))}
    </>
  );
}

/** `sidebar.banner` blocks (renderer-internal, §28.1: 开始使用's bubble) above the roster, each in its own error boundary. */
function SidebarBanners() {
  const entries = useSlot("sidebar.banner");
  if (!entries.length) return null;
  return (
    <>
      {entries.map(({ item: { id, Banner }, moduleId }) => (
        <ItemBoundary key={id} moduleId={moduleId}>
          <Banner />
        </ItemBoundary>
      ))}
    </>
  );
}

/** What a right-click / press in the sidebar can return the focus to (lib/customize opener). */
const FOCUSABLE = "button, a[href], input, [tabindex]:not([tabindex='-1'])";
const EMPTY_IDS: ReadonlySet<string> = new Set();
const NO_CWDS: string[] = [];

const NO_OUTSIDE: ReadonlySet<string> = new Set();
const NO_SECTIONS: SidebarSection[] = [];

export function Sidebar() {
  const { t } = useI18n();
  // Every host of the view scope, merged (multi-host RFC §8; one host = today's sidebar). Rows and
  // groups carry their host and are matched by host keys (prefs, selection, attention).
  const prefs = useUiPrefs();
  // The 花名册 lists only hosts it can reach (owner 2026-11-17; the others are in the footer switcher); 现在·全部
  // keeps an unreachable host's last rows, greyed.
  const scoped = useScopedSidebar({ reachableOnly: prefs.sidebarLayout !== "now-all" });
  const { model, scope } = scoped;
  const attention = useScopedAttention(model, scope);
  const attentionSource = useAttentionSource(attention);
  // Idle time reads the likely next opens into memory (Directors first, then 需要你 and unread; lib/conversationPrefetch).
  useIdlePrefetch(() => idleCandidatesOf(attention), [attention]);
  const selectedKey = useApp((s) => (s.view.kind === "conversation" && s.selectedId ? hostKey(s.selectedHost ?? s.hosts?.active ?? "local", s.selectedId) : null));
  const [query, setQuery] = useState("");
  const hostIds = scope.ids;
  // Session search (harness C3, components/SidebarSessionSearch): the connected hosts of the scope that can filter by
  // 工作目录 and look up old work. Without one, the search below stays name / preview only.
  const { hosts: searchHosts, epochs: epochsKey } = useSessionSearchHosts(scoped, scope.multi);
  const dir = useSessionSearch((s) => s.dir);
  const dirResult = useSessionSearch((s) => s.dirResult);
  // 筛选 (design A, owner 2026-11-27; components/SidebarSearchFilters): the panel under the field.
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Only these hosts are asked (in scope, online, capable); a queued request for another is dropped before it is sent.
  useEffect(() => setSearchHosts(searchHosts.capable.map((h) => h.id)), [searchHosts]);
  // The filter's connection changed (reconnected, or its host came back into scope): its ids are read again. While its
  // host is out of scope / offline the filter is suspended (not applied, the old-task search ignores it).
  useEffect(() => {
    if (dir) refreshDirFilter(hostEpoch(useApp.getState().hosts, dir.hostId));
  }, [epochsKey, dir]);
  const dirOn = !!dir && searchHosts.capable.some((h) => h.id === dir.hostId);
  // While the first page is read nothing matches yet (the row says 正在筛选…).
  const dirIds = dirOn ? (dirResult?.ids ?? EMPTY_IDS) : null;
  const inDir = (r: AgentRow) => !dirIds || ((r.hostId ?? scope.focus) === dir!.hostId && dirIds.has(r.id));
  // Re-read on every prefs change (useUiPrefs re-renders): host-keyed lists over the scope's hosts.
  const projectOrder = useMemo(() => hostListKeys("projectOrder", hostIds), [prefs, hostIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const starredKeys = useMemo(() => new Set(hostListKeys("starredProjects", hostIds)), [prefs, hostIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dragged, setDragged] = useState<string | null>(null);
  const dropStore = useMemo(createDropStore, []);
  const searching = query.trim() !== "" || dirOn;
  // An id typed into the search (「#47c47e」): looked up on the hosts in view (lib/useIdLookup).
  const idLookup = useIdLookup(query, scoped);
  // Not the whole `activity` (a streamed token refreshes it every frame; perf baseline H1): last-activity
  // times to the minute for the layout (idle fold, offline order), the preview texts only while searching.
  const times = useApp((s) => activityTimesOf(s.activity));
  const activity = useApp((s) => (searching ? s.activity : null));
  // Rebuilt only when what rows show of the hosts changes: every host-list notification (a tunnel retry, a build read)
  // makes a new `scope`, and a new value re-renders every visible row (perf 2026-11-26).
  const hostsKey = sidebarHostsKey(scope);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `hostsKey` stands for what rows read of `scope`
  const hostsCtx = useMemo<SidebarHosts>(() => ({ marks: scope.showHostMarks, localMarks: prefs.hostMarkLocal, focus: scope.focus, look: (id) => scope.host(id ?? scope.focus), stateOf: scoped.stateOf }), [hostsKey, scoped.stateOf, prefs.hostMarkLocal]);
  // Hosts of the scope with nothing to list (not reached yet this run): a header with their status.
  // A host of the scope without rows: loading, or live with nothing to list. One that cannot be reached is not in the
  // 花名册 (owner 2026-11-17): its 连不上 · 重连 is in the footer switcher (IdentityMenu).
  const hostOnly = rosterHostRows(scoped.hosts, scope.multi);
  // Every host of the scope unreachable: the empty 花名册 says where they are.
  const unreachableOnly = scoped.hosts.length > 0 && scoped.hosts.every((x) => x.state === "offline");
  // Activity previews are the focus host's (other hosts' rows search by name).
  const own = (r: AgentRow) => !r.hostId || r.hostId === scope.focus;
  const previewOf = (r: AgentRow) => (own(r) ? activity?.[r.id] : undefined);

  // 个人助理 agents leave their projects (and their PA's own project) for the group at the top (lib/sidebarAssistants).
  const paVersion = usePaAgentsVersion((s) => s.version);
  const paKeys = useMemo(() => paHostKeys(), [paVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const paSplit = useMemo(() => splitAssistantRows(model.groups, paKeys.agents, paKeys.projects, scope.focus, compareRows), [model.groups, paKeys, scope.focus]);
  // 侧栏视图 (lib/sidebarViews): only the view's projects, not while searching (the field searches every project). The open
  // agent's project stays listed (tagged 「不在此视图」), so the conversation in front keeps its row.
  const view = searching ? null : activeView(prefs.sidebarViews, prefs.sidebarView);
  const keepKey = useMemo(() => {
    if (!view || !selectedKey) return null;
    const g = paSplit.groups.find((x) => x.kind === "project" && [...x.online, ...x.offline].some((r) => hostKey(r.hostId ?? scope.focus, r.id) === selectedKey));
    return g ? memberKey(g, scope.focus) : null;
  }, [view, selectedKey, paSplit.groups, scope.focus]);
  const viewed = useMemo(() => {
    if (!view) return { groups: paSplit.groups, outside: NO_OUTSIDE };
    const open = (r: AgentRow) => hostKey(r.hostId ?? scope.focus, r.id) === selectedKey;
    const { groups: kept, outside } = filterByView(paSplit.groups, view, (g) => memberKey(g, scope.focus), keepKey, open);
    if (!outside.size) return { groups: kept, outside: NO_OUTSIDE };
    // The kept project first (as a group key: the header reads it); the view's own projects after it. Every kept group
    // is tagged 「不在此视图」 and moved up with it (`groups` below); an independent group kept for the open agent
    // still ends at the bottom, because the layout draws independent groups last (`trailing`), not because of this order.
    const first = kept.filter((g) => g.kind === "project" && outside.has(memberKey(g, scope.focus)));
    const tagged = kept.filter((g) => outside.has(memberKey(g, scope.focus))).map(groupKey);
    return { groups: [...first, ...kept.filter((g) => !first.includes(g))], outside: new Set(tagged) };
  }, [view, paSplit.groups, scope.focus, keepKey, selectedKey]);
  // What the editor offers: every project of the view scope (PA projects included).
  useEffect(() => publishViewProjects(model.groups.flatMap((g) => g.kind === "project" ? [{ key: memberKey(g, scope.focus), name: g.name, host: scope.multi ? (scope.host(g.hostId ?? scope.focus)?.label ?? g.hostId ?? null) : null }] : [])), [model.groups, scope]);
  const ownerWin = useOwnerWindow();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Without a view the key does nothing here and goes on to whatever else uses it.
      if (!matchesCommand("sidebarViewToggle", e) || getUiPrefs().sidebarViews.length === 0) return;
      e.preventDefault();
      toggleSidebarView();
    };
    ownerWin.addEventListener("keydown", onKey);
    return () => ownerWin.removeEventListener("keydown", onKey);
  }, [ownerWin]);
  const paRows = useMemo(() => {
    // A view without 个人助理 still lists the open assistant (as 快速对话 and projects do).
    if (view && !view.assistants) return assistantRowsInView(paSplit, view, (r: AgentRow) => hostKey(r.hostId ?? scope.focus, r.id) === selectedKey);
    const q = query.trim().toLowerCase();
    const keep = (r: AgentRow) => inDir(r) && (!q || r.name.toLowerCase().includes(q) || realAgentName(r.session).toLowerCase().includes(q) || agentIdMatches(r.session.cutexSessionId, q) || (previewOf(r)?.text.toLowerCase().includes(q) ?? false));
    return { online: paSplit.online.filter(keep), offline: paSplit.offline.filter(keep) };
  }, [paSplit, query, activity, dirIds, dir, view, selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A view without 个人助理 lists the group only for the open assistant: tagged like a kept project.
  const paOutside = !!view && !view.assistants && paRows.online.length + paRows.offline.length > 0;
  const groups = useMemo(() => {
    const ordered0 = orderGroups([...viewed.groups], projectOrder);
    // The kept project (not in the view) stays on top.
    const all = viewed.outside.size ? [...ordered0.filter((g) => viewed.outside.has(groupKey(g))), ...ordered0.filter((g) => !viewed.outside.has(groupKey(g)))] : ordered0;
    // The 工作目录 filter first (that host's agents under the directory), then the text.
    const ordered = dirIds ? all.flatMap((g) => { const online = g.online.filter(inDir), offline = g.offline.filter(inDir); return online.length + offline.length > 0 ? [{ ...g, online, offline }] : []; }) : all;
    const q = query.trim().toLowerCase();
    if (!q) return ordered;
    const match = (r: AgentRow) =>
      r.name.toLowerCase().includes(q) || realAgentName(r.session).toLowerCase().includes(q) || agentIdMatches(r.session.cutexSessionId, q) || (previewOf(r)?.text.toLowerCase().includes(q) ?? false);
    // A project whose 本机备注 matches is listed whole.
    return searchGroups(ordered, q, match, (g) => groupRemark(prefs.projectRemarks, g, scope.focus));
  }, [viewed, projectOrder, query, activity, prefs.projectRemarks, scope.focus, dirIds, dir]); // eslint-disable-line react-hooks/exhaustive-deps

  // Freshly created agents not opened yet (lib/freshAgents): full rows with a 「新」 marker.
  // Opening clears it (the marker goes), but the row keeps its place while it stays open: the list
  // does not reshuffle under the click; it folds once the owner moves on.
  const [openedFresh, setOpenedFresh] = useState<string | null>(null);
  useEffect(() => {
    setOpenedFresh(selectedKey && useFreshAgents.getState().keys.has(selectedKey) ? selectedKey : null);
    markAgentOpened(selectedKey);
  }, [selectedKey]);
  const openedVersion = useFreshAgents((s) => s.openedVersion);
  const [freshTick, setFreshTick] = useState(0);
  const fresh = useMemo(() => {
    const rows = model.groups.flatMap((g) => [...g.online, ...g.offline]).map((r) => ({ key: rowKey(r), hostId: r.hostId, createdAt: r.session.createdAt }));
    return computeFresh(rows);
  }, [model.groups, openedVersion, freshTick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => publishFresh(fresh.keys), [fresh]);
  useEffect(() => {
    if (fresh.nextChange === null) return;
    const timer = setTimeout(() => setFreshTick((n) => n + 1), Math.max(0, fresh.nextChange - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [fresh]);
  // The roster's clock: advanced when a row leaves 最近 or a project turns quiet enough for 「更早的项目」
  // (lib/sidebarLayout nextRosterChange), so they move by themselves. A stale clock (rows changed since)
  // is caught up at once: their crossing is already past.
  const lastOfRow = (r: AgentRow) => lastSeen(r, own(r) ? times[r.id] : undefined);
  const [foldNow, setFoldNow] = useState(() => Date.now());
  const nextFold = useMemo(() => nextRosterChange(model.groups, foldNow, lastOfRow, prefs.olderProjectsAfter), [model.groups, times, foldNow, scope.focus, prefs.olderProjectsAfter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (nextFold === null) return;
    const timer = setTimeout(() => setFoldNow(Date.now()), Math.max(0, nextFold - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [nextFold]);
  // The name order (Settings → Appearance; lib/rosterOrder) is read while laying out: lay out again when it changes.
  const nameKey = useNameOrderKey();
  const layoutCtx = useMemo<LayoutContext>(
    () => ({
      signalOf: (key) => attention.signals.get(key),
      selectedId: selectedKey,
      starred: starredKeys,
      prefs: { grouping: prefs.projectGrouping, noOnline: prefs.noOnlineProjects, running: prefs.runningAgents, olderAfter: prefs.olderProjectsAfter },
      searching,
      lastOf: lastOfRow,
      now: foldNow,
      isFresh: (key) => fresh.keys.has(key) || key === openedFresh,
    }),
    [fresh, openedFresh, attention.signals, selectedKey, starredKeys, prefs.projectGrouping, prefs.noOnlineProjects, prefs.runningAgents, prefs.olderProjectsAfter, searching, times, foldNow, nameKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Sections (pure UI prefs, lib/sidebarSections): their projects leave the main list and render
  // under the section's header, laid out by the same rules.
  const sections = view && !view.sections ? NO_SECTIONS : prefs.sidebarSections;
  const split = useMemo(() => splitBySection(groups, sections, scope.focus), [groups, sections, scope.focus]);
  // The same layout objects while a group's layout reads the same (lib/structuralShare; perf §9): an agent's
  // status change re-renders its own group, not every project of the sidebar.
  const freshLayout = useMemo(() => layoutSidebar(split.rest, layoutCtx), [split, layoutCtx]);
  // Only sections with a member in this scope (searching: with a match) show.
  const freshSections = useMemo(
    () =>
      sections.flatMap((section) => {
        const own = split.bySection.get(section.id);
        return own?.length ? [{ section, layout: layoutSidebar(own, layoutCtx) }] : [];
      }),
    [sections, split, layoutCtx],
  );
  // Held still while the owner is in the list (lib/rosterFreeze, design 060 §4): the places are taken when
  // the pointer / keyboard focus comes in, everything settles when it leaves.
  // What the owner does here (star, drag, a setting, a folder, searching) takes effect at once.
  const presence = useRosterPresence();
  // One Tab stop for the list; ↑ / ↓, ← / → inside it (lib/rovingList, owner 2026-11-10).
  const roving = useRovingList();
  const ownerKey = JSON.stringify([[...starredKeys], projectOrder, sections, prefs.projectGrouping, prefs.noOnlineProjects, prefs.runningAgents, prefs.olderProjectsAfter, nameKey]);
  const holding = presence.inside && !searching;
  const snapshot = () => ({ key: ownerKey, main: placementOf(freshLayout), sections: new Map(freshSections.map((x) => [x.section.id, placementOf(x.layout)])) });
  const [held, setHeld] = useState<ReturnType<typeof snapshot> | null>(null);
  useEffect(() => {
    if (!holding) setHeld(null);
    else if (held?.key !== ownerKey) setHeld(snapshot());
  }, [holding, ownerKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const hold = holding && held?.key === ownerKey ? held : null;
  const shown = useMemo(() => {
    if (!hold) return { main: freshLayout, sections: freshSections };
    const sectionsHeld = freshSections.map((x) => {
      const placed = hold.sections.get(x.section.id);
      return placed ? { section: x.section, layout: holdLayout(placed, x.layout) } : x;
    });
    return { main: holdLayout(hold.main, freshLayout), sections: sectionsHeld };
  }, [hold, freshLayout, freshSections]);
  // The same layout objects while a group's layout reads the same (lib/structuralShare; perf §9): an agent's
  // status change re-renders its own group, not every project of the sidebar.
  const sharedLayout = useRef<unknown>(null);
  const layout = useMemo(() => (sharedLayout.current = share(sharedLayout.current, shown.main)), [shown]);
  const sharedSections = useRef<unknown>(null);
  const sectionLayouts = useMemo(
    () => (sharedSections.current = share(sharedSections.current, shown.sections.map(({ section, layout: l }) => ({ section, layouts: [...l.main, ...l.others], older: l.older })))),
    [shown],
  );
  const visibleSections = useMemo(() => sectionLayouts.map((x) => x.section.id), [sectionLayouts]);
  const trailing = (l: GroupLayout) => l.group.kind === "independent" && !l.starred;
  // 「未分组」: the 花名册's projects in no folder, while there are folders (owner 2026-11-18). null = no such header.
  const ungroupedProjects = layout.main.filter((l) => !trailing(l) && l.group.kind === "project");
  const ungrouped = prefs.sidebarLayout !== "now-all" && sectionLayouts.length > 0 && (ungroupedProjects.length > 0 || layout.others.length > 0) ? ungroupedProjects : null;
  const laidOut = (l: GroupLayout) => <LaidOutProject key={groupKey(l.group)} layout={l} dragKey={dragKeyOf(l.group, searching)} dragging={dragged === groupKey(l.group)} searching={searching} />;
  const [sectionOver, setSectionOver] = useState<string | null>(null);
  /** A shown project's section member key, from its group key (drag state). */
  const memberOf = (key: string): string | null => {
    const g = groups.find((x) => groupKey(x) === key);
    return g && g.kind === "project" ? memberKey(g, scope.focus) : null;
  };

  // Drag order is kept by group key (lib/hostKeys), so projects of several hosts order together.
  const dropProject = () => {
    const target = dropStore.get();
    if (!dragged || !target) return;
    // Dropped beside a project: it joins that project's section (or the main list).
    const from = memberOf(dragged);
    const to = memberOf(target.id);
    if (from && to) {
      const section = sectionOf(sections, to)?.id ?? null;
      if ((sectionOf(sections, from)?.id ?? null) !== section) updateSections((list) => assignSection(list, from, section));
    }
    const shown = groups.filter((x) => x.kind === "project").map(groupKey);
    const next = moveProject(shown, dragged, target.id, target.after);
    // Keep projects that are hidden right now (no agents) where they were in the saved order.
    setHostListKeys("projectOrder", hostIds, [...next, ...projectOrder.filter((id) => !shown.includes(id))]);
  };
  const dropRef = useRef(dropProject);
  useEffect(() => {
    dropRef.current = dropProject;
  });
  const projectDrag = useMemo<ProjectDrag>(() => {
    const end = () => {
      setDragged(null);
      dropStore.set(null);
    };
    return {
      start: (key) => setDragged(key),
      over: (key, after) => dropStore.set({ id: key, after }),
      drop: () => {
        dropRef.current();
        end();
      },
      end,
      subscribe: dropStore.subscribe,
      target: dropStore.get,
    };
  }, [dropStore]);
  const chats = useMemo(() => {
    const q = query.trim().toLowerCase();
    // A view without 快速对话 still lists the open one.
    const inView = view && !view.chats ? model.chats.filter((r) => hostKey(r.hostId ?? scope.focus, r.id) === selectedKey) : model.chats;
    const base = dirIds ? inView.filter(inDir) : inView;
    if (!q) return base;
    return base.filter((r) => r.name.toLowerCase().includes(q) || realAgentName(r.session).toLowerCase().includes(q) || (previewOf(r)?.text.toLowerCase().includes(q) ?? false));
  }, [model.chats, query, activity, dirIds, dir, view, selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // No project flyout pops up (and an open one closes) while a project is dragged.
  // users: a pending device sees nothing on its focus host until the host owner assigns it.
  const focusAccess = useHostAccess(useApp((s) => s.hosts?.active ?? "local"));
  // Collapsed (Ctrl/⌘+B, the logo): fully hidden with the left-edge pop-out (owner 2026-10-28; §24.13 hides it
  // automatically while two workspaces are short of width, §24.16 while a pane is full screen). This window's own
  // collapse (multi-window P3, lib/windowSidebar useSidebarCollapsed; the main window: the prefs).
  const collapsed = useSidebarCollapsed();
  // The width edge is drawn (not while hidden): a column against the sidebar leaves the gap to it (components/side/SideArea).
  const edgeStore = useSidebarEdge.of(useWindowKey());
  useLayoutEffect(() => {
    edgeStore.setState({ shown: !collapsed });
    return () => edgeStore.setState({ shown: false });
  }, [edgeStore, collapsed]);
  const searchRef = useRef<HTMLInputElement>(null);

  // 侧栏布局 (design 040 §4): 花名册, or 现在 / 全部 (components/SidebarNowAll; 「全部」 = this roster in compact rows).
  const nowAll = prefs.sidebarLayout === "now-all";
  // 滚动时保持显示: the 个人助理 group above the list (not while searching).
  const keepAssistants = !!prefs.sidebarAssistantsGroup.keepShown && !searching && paRows.online.length + paRows.offline.length > 0;
  // IM-style rows (消息预览 on): a wider avatar column, shared by every row variant so names line up.
  const listStyle = prefs.rowPreview === "off" && !nowAll ? undefined : ({ "--avatar-col": nowAll ? "20px" : "32px" } as CSSProperties);
  // The 「现在」 height while its divider is dragged (stored on release).
  const [liveNow, setLiveNow] = useState<number | null>(null);
  const nowHeight = liveNow ?? prefs.sidebarNowHeight;
  // 侧栏底部 (owner 2026-12-05): which bottom rows merge (lib/sidebarBottom).
  const independents = layout.main.filter(trailing);
  const bottom = bottomPlan({ mode: prefs.sidebarBottom, ungrouped: !!ungrouped, older: layout.older.length, independentHosts: independents.length, chats: chats.length, searching });
  const ungroupedDrop: SectionDrop = {
    active: dragged !== null && !!sectionOf(sections, memberOf(dragged) ?? ""),
    over: sectionOver === UNGROUPED_FOLD,
    onDragOver: () => setSectionOver(UNGROUPED_FOLD),
    onDragLeave: () => setSectionOver((o) => (o === UNGROUPED_FOLD ? null : o)),
    onDrop: () => {
      const from = dragged ? memberOf(dragged) : null;
      if (from) updateSections((list) => assignSection(list, from, null));
      setSectionOver(null);
      projectDrag.end();
    },
  };
  const searchField = (placeholder: string, className: string) => (
    <input ref={searchRef} data-sidebar-search="" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={className} />
  );
  // 筛选 (session-search-v1 hosts only): the button beside the field; the panel while open, else the set conditions as chips.
  const searchable = searchHosts.capable.length > 0;
  const showDirRow = searchable && filtersOpen;
  // The directories offered in the row (each host's agents'), worked out only while the row shows and the roster changes.
  const cwdsByHost = useMemo(() => {
    const byHost = new Map<string, string[]>();
    if (!showDirRow) return byHost;
    const sets = new Map<string, Set<string>>();
    for (const r of [...model.groups.flatMap((g) => [...g.online, ...g.offline]), ...model.chats]) {
      // The folder the agent works in (cutex search filters on the same one).
      const cwd = sessionCwd(r.session);
      if (!cwd) continue;
      const h = r.hostId ?? scope.focus;
      let set = sets.get(h);
      if (!set) sets.set(h, (set = new Set()));
      set.add(cwd);
    }
    for (const [h, set] of sets) byHost.set(h, [...set].sort());
    return byHost;
  }, [showDirRow, model, scope.focus]);
  const cwdsOf = useCallback((hostId: string) => cwdsByHost.get(hostId) ?? NO_CWDS, [cwdsByHost]);
  // 消息搜索 (owner 2026-12-14, search entries design A): the button beside the field opens the page with or without text;
  // while the field has text one line right under the field offers the same search (above the matches, not at the
  // list's foot: with few or no matches the foot is a window's height away from the text). The text goes along unless it is an id
  // (「#47c47e」, looked up above), and the directory filter's host when one is set.
  const messageSearch = useMessageSearchAvailable() && searchable;
  const messageSearchOpen = () => ({ ...(idLookup?.explicit ? {} : { q: query }), ...(dirOn ? { host: dir!.hostId } : {}) });
  const hasViews = prefs.sidebarViews.length > 0;
  const filterButton = (
    <>
      {searchable && <FilterToggle open={filtersOpen} onToggle={() => setFiltersOpen((v) => !v)} />}
      {searchable && messageSearch && <MessageSearchButton search={messageSearchOpen} />}
      {!hasViews && <SidebarViewAdd />}
    </>
  );
  // 筛选 is a popover over the list (owner 2026-12-14): the field's row is its anchor; the set condition stays as a chip.
  const filterPopover = searchable && filtersOpen ? (
    <SearchFilterPanel hosts={searchHosts} cwdsOf={cwdsOf} focus={scope.focus} onClose={() => setFiltersOpen(false)}
      onMore={(e) => { setFiltersOpen(false); openMessageSearch(messageSearchOpen(), openModifiers(e), e.currentTarget); }} />
  ) : null;
  const filterRow = searchable ? <SearchFilterChips /> : null;
  const findInMessages = messageSearch && query.trim() !== "" && !idLookup?.explicit ? (
    <button type="button" data-sidebar-find-messages="" onClick={(e) => openMessageSearch(messageSearchOpen(), openModifiers(e), e.currentTarget)}
      className="mx-1.5 flex min-w-0 shrink-0 items-center gap-1.5 rounded-ctl px-2 py-1 text-left text-ui text-accent hover:bg-hover">
      <Icon name="messageSearch" size="sm" />
      <span className="min-w-0 flex-1 truncate">{t("searchX.findIn", { q: query.trim() })}</span>
      <Icon name="go" size="sm" />
    </button>
  ) : null;
  // Ctrl / middle click on a row opens it beside: no ⓘ by the field any more (owner 2026-11-27, it read as a search
  // shortcut); the agent menu's 并排打开 carries the ⓘ, and the rows' hover foretell says it.
  // 「上次异常关机…」 (dismissable; the entries are in the window bar, sidebar v5, design 040 §4.1) folds while the search
  // has text (owner 2026-11-27). One place to move when it becomes a notification.
  const restoreNotice = query.trim() ? null : <RestoreBanner compact />;
  // The full sidebar's body: docked when expanded, the popped overlay while hidden (components/SidebarPeek).
  const full = (
    <>
        {nowAll ? (
          <>
            {/* 「现在」 (the abnormal-shutdown notice under its header), the divider, then 「全部」's header with the filter. */}
            <NowSection attention={attention} focus={scope.focus} height={nowHeight} notice={restoreNotice} />
            <NowSplitter height={nowHeight} onLive={setLiveNow} />
            {hasViews && <SidebarViewBar />}
            <div data-sidebar-all="" className="relative flex shrink-0 items-center gap-1.5 px-2.5 pt-1 pb-1">
              <span className="text-meta font-semibold text-muted">{t("sidebar.all")}</span>
              <span className="text-caption text-subtle tabular-nums">{attention.rows.length}</span>
              {searchField(t("sidebar.all.filter"), "ml-1 h-6 min-w-0 flex-1 rounded-ctl border border-border bg-background px-2 text-meta outline-none placeholder:text-subtle focus:border-accent")}
              {filterButton}
              {filterPopover}
            </div>
            {filterRow}
            {findInMessages}
          </>
        ) : (
          <>
            {hasViews && <SidebarViewBar />}
            <div className="relative flex items-center gap-1 p-2">
              {searchField(t("searchX.field"), "min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 py-1 text-ui/[inherit] outline-none placeholder:text-subtle focus:border-accent")}
              {filterButton}
              {filterPopover}
            </div>
            {filterRow}
            {findInMessages}
            {restoreNotice}
          </>
        )}
        {!query.trim() && <SidebarBanners />}
        <AllRowsCompact.Provider value={nowAll}>
        <ProjectDragContext.Provider value={projectDrag}>
        <OutsideViewContext.Provider value={viewed.outside}>
        {/* The list's empty area: a menu with only 调整左侧栏… (rows and headers have their own menus). */}
        {/* IM-style rows (消息预览 on): a wider avatar column, shared by every row variant so names line up. */}
        {/* The list and its sticky headers' bottom edge (components/RosterStick; the top edge is CSS sticky).
            The space above and below the list is the box's, not the scroller's (owner 2026-11-19, titles jumped at the
            very top): a title stacked at the edge sits exactly where it rests at scroll 0, so reaching either end moves
            nothing. Padding inside the scroller put the resting titles 4 px (8 px at the end) off their stuck place. */}
        <div className="relative flex min-h-0 flex-1 flex-col pt-1 pb-2" data-roster-box="">
        {/* The keyboard's list and the roster's hold span the kept 个人助理 group too (lib/rovingList, lib/rosterFreeze). */}
        <div ref={roving} {...presence.bind} className="flex min-h-0 flex-1 flex-col" data-roster-lists="">
        {/* 滚动时保持显示 (owner 2026-11-29): the 个人助理 group above the scroller, not in it — the list scrolls under
            nothing, so a row brought into view (↑ / ↓, a jump) is never behind it, and the kept block is a stacking context
            of its own (`isolate`: its rows paint with its scroll at 100% / 125%, the scroll desync). Capped at a third of the list area, scrolling
            inside past that (KEPT_GROUP_CAP). Not while searching: the matches read top to bottom as one list. */}
        {keepAssistants && (
          <div data-sidebar-roster="kept" data-pa-group-kept="" data-system-rows={prefs.systemRows} data-separation={prefs.projectSeparation} className={`isolate shrink-0 overflow-y-auto overflow-x-hidden px-1.5 pb-1.5 ${KEPT_GROUP_CAP}`} style={listStyle}>
            <AssistantsGroup online={paRows.online} offline={paRows.offline} searching={searching} outside={paOutside} />
          </div>
        )}
        {/* Under the kept group: a hairline only while the list has scrolled under it (owner 2026-12-02: no band or line
            at rest; styles.css data-kept-divider), then the same gap as between two folders. */}
        {keepAssistants && <div aria-hidden data-kept-divider="" className="mx-0.5 mb-1.5 h-px shrink-0" />}
        <nav data-sidebar-roster={nowAll ? "all" : "roster"} data-stick-off={searching ? "" : undefined} data-system-rows={prefs.systemRows} data-separation={prefs.projectSeparation} data-roster-held={hold ? "" : undefined} className="min-h-0 flex-1 overflow-y-auto px-1.5" style={listStyle} onContextMenu={contextMenu(() => [...hostStopIdleEntries(t, <Power size={14} />), ...sidebarMenuTail(t)])}>
          <SidebarLoadProgress />
          {idLookup && <IdLookupResults lookOf={(id) => scope.host(id) ?? undefined} multi={scope.multi} />}
          {view && groups.length === 0 && chats.length === 0 && paRows.online.length + paRows.offline.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-2 py-6 text-center" data-roster-empty="view">
              <p className="text-sm text-subtle">{view.projects.length ? t("sidebarViews.emptyQuiet", { name: view.name }) : t("sidebarViews.empty", { name: view.name })}</p>
              <button type="button" onClick={() => editSidebarView(view)} className={btn({ variant: "secondary", size: "sm" })}>{t("sidebarViews.edit")}</button>
            </div>
          ) : groups.length === 0 && chats.length === 0 && hostOnly.length === 0 && paRows.online.length + paRows.offline.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-subtle" data-roster-empty={unreachableOnly ? "unreachable" : searching ? "noMatch" : ""}>{focusAccess.pending ? t("users.access.pendingEmpty") : unreachableOnly ? t("sidebar.unreachableOnly") : searching ? t("sidebar.noMatch") : t("sidebar.empty")}</p>
          ) : (
            <>
              {paRows.online.length + paRows.offline.length > 0 && !keepAssistants && <AssistantsGroup online={paRows.online} offline={paRows.offline} searching={searching} outside={paOutside} />}
              {ungrouped ? (
                // The projects go under 未分组 (below the folders); a starred 独立智能体 stays at the top as before.
                layout.main.filter((l) => !trailing(l) && l.group.kind !== "project").map(laidOut)
              ) : (
                <>
                  {layout.main.filter((l) => !trailing(l)).map(laidOut)}
                  <OtherProjects layouts={layout.others} />
                </>
              )}
              {sectionLayouts.map(({ section, layouts, older }) => (
                <ProjectSection
                  key={section.id}
                  section={section}
                  layouts={layouts}
                  older={older}
                  visible={visibleSections}
                  searching={searching}
                  dragged={dragged}
                  drop={{
                    active: dragged !== null,
                    over: sectionOver === section.id,
                    onDragOver: () => setSectionOver(section.id),
                    onDragLeave: () => setSectionOver((o) => (o === section.id ? null : o)),
                    onDrop: () => {
                      const from = dragged ? memberOf(dragged) : null;
                      if (from) updateSections((list) => assignSection(list, from, section.id));
                      setSectionOver(null);
                      projectDrag.end();
                    },
                  }}
                />
              ))}
              {/* 侧栏底部 (owner 2026-12-05, lib/sidebarBottom): 未分组, 独立智能体, 更早的项目 and 快速对话 as separate rows, merged,
                  or one compact row. 未分组 sits directly above 独立智能体 (owner 2026-11-18), in the bottom stack. */}
              {bottom.mode !== "compact" && ungrouped && (
                <UngroupedProjects layouts={ungrouped} extra={layout.others} older={bottom.olderInUngrouped ? layout.older : []} searching={searching} drop={ungroupedDrop} autoOpen={bottom.mode === "merged"}>
                  {(shown) => shown.map(laidOut)}
                </UngroupedProjects>
              )}
              {/* 独立智能体 (unless starred) stays below the projects, sections included. */}
              {bottom.mode === "separate" &&
                independents.map((l) => <LaidOutProject key={groupKey(l.group)} layout={l} dragKey={null} dragging={false} searching={searching} />)}
              {bottom.mode === "merged" && <IndependentRows layouts={independents} searching={searching} />}
              {/* Projects quiet for the 更早的项目 setting, at the bottom (design 060 §4) — inside 未分组 when merged. */}
              {bottom.mode !== "compact" && !bottom.olderInUngrouped && <OlderProjects layouts={layout.older} foldId={olderFoldId()} />}
              {bottom.mode !== "compact" && chats.length > 0 && <ChatsGroup rows={chats} />}
              {bottom.mode === "compact" && (
                <CompactBottom items={bottom.compact} ungrouped={ungrouped ? { layouts: ungrouped, extra: layout.others } : null} older={layout.older} independents={independents} chats={chats} searching={searching} ungroupedDrop={ungroupedDrop} renderProject={laidOut} />
              )}
              {!searching && hostOnly.map((h) => <HostOnlyHeader key={h.look.id} look={h.look} state={h.state} />)}
            </>
          )}
        </nav>
        </div>
        {!nowAll && !searching && <RosterStick />}
        </div>
        </OutsideViewContext.Provider>
        </ProjectDragContext.Provider>
        </AllRowsCompact.Provider>
        <UserLayoutOfflineItems />
        <UserLayoutStatus />
        <SidebarFooter />
    </>
  );

  return (
    <SidebarHostsContext.Provider value={hostsCtx}>
    <AttentionContext.Provider value={attentionSource}>
      {/* Collapsed: nothing in the layout at all — the edge hint, the hot zone and the popped overlay
          (components/SidebarPeek) draw outside the flow, so no pane's width moves. */}
      {collapsed && <SidebarPeek>{full}</SidebarPeek>}
      {/* 在主界面调整: the region the 调整左侧栏 panel adjusts (a faint outline while it is open, styles.css; no layout
          change); a right-click / press inside is remembered as the entry the focus returns to. */}
      {!collapsed && (
      <aside
        // Tips go beside the sidebar (design 040 §2.1): a project row's path never covers the rows it just opened.
        data-tip-beside=""
        data-resizable-pane
        data-customize-region="sidebar"
        tabIndex={-1}
        onContextMenuCapture={(e) => noteCustomizeOpener((e.target as Element).closest(FOCUSABLE) ?? e.currentTarget)}
        onPointerDownCapture={(e) => noteCustomizeOpener((e.target as Element).closest(FOCUSABLE) ?? e.currentTarget)}
        data-sidebar-mode="open"
        // A rounded card like the conversation / Shelf cards (styles.css .sidebar-card), 8 px from the window
        // edge and from the next card; min-width lives in the width (max()).
        className="sidebar-card relative flex h-full max-w-[calc(100%-360px)] w-[max(180px,var(--sidebar-w,16rem))] shrink-0 flex-col outline-none"
        data-live-width="sidebarWidth"
      >
        <PaneResizer field="sidebarWidth" edge="right" />
        {full}
      </aside>
      )}
    </AttentionContext.Provider>
    </SidebarHostsContext.Provider>
  );
}
