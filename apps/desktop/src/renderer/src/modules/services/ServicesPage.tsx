// Services: the owner's catalogue. 概览 is the default (owner 2026-12-06: 置顶, the number strip, 待处理, project groups and
// the batch bar; ./overview); 详细列表 keeps the operational table. Organisation lives on the cutex host; the chosen view
// and the pins are per device.
import { useEffect, useMemo, useRef, useState } from "react";
import { ReasonButton } from "../../components/ReasonButton";
import { btn } from "../../components/Button";
import { serviceBlock } from "./overview/reasons";
import { RowMoreButton } from "../../components/RowMoreButton";
import { ReadIssueLine } from "../../components/ReadIssueLine";
import { useIssueRetry } from "../../lib/useIssueRetry";
import type { ReadIssue } from "../../lib/transientError";
import { isImeComposing } from "../../lib/ime";
import { RemoteAccessMark } from "./RemoteAccessMark";
import type { ServicePatch, ServiceView, SidebarSnapshot } from "../../../../shared/ipc";
import { SERVICES_EPHEMERAL_TTL_FEATURE, SERVICES_ORGANIZE_FEATURE, SERVICES_PROJECT_SCOPE_FEATURE, SERVICES_IDLE_PRESETS_FEATURE } from "../../../../shared/servicesSettings";
import { useI18n, type MessageKey } from "../../i18n";
import { apiFor } from "../../bridge";
import { contextMenu, openMenuFrom } from "../../lib/contextMenu";
import { openHostAgent, useListHosts, type ListHosts } from "../../lib/hostLists";
import { staleHostIds } from "../../lib/hostCounts";
import { useHostData } from "../../lib/useHostScope";
import { hostKey, type HostItem, type HostLook } from "../../lib/hostScope";
import { groupServices, openService, serviceHealthTitle, serviceFailure, serviceMenu, serviceNoteValue, validateServiceNote } from "../../lib/services";
import { forcesNewTab } from "../../lib/serviceTabReuse";
import { projectColor } from "../../lib/sidebar";
import { projectIcon } from "../../lib/projectIcons";
import { useProjectIcons } from "../../lib/projectIconSync";
import { useUiPrefs } from "../../lib/prefs";
import { serviceStatus } from "../../lib/status";
import { useApp } from "../../store";
import { Avatar } from "../../components/Avatar";
import { MissingHosts, RowHost } from "../../components/HostListParts";
import { DataTable, type Column, type RowGroup } from "../../components/DataTable";
import { PageBody, PageFixed, PageToolbar } from "../../components/Page";
import { compareOrganizedServices, isOrganizeUnsupported, projectServiceList, serviceSection, type ServiceSection } from "./model";
import { ServiceLogs } from "../../components/ServiceLogs";
import { Segmented, Select } from "../../components/settings/Form";
import { ProjectLabel, StatusIcon } from "../../components/StatusIcon";
import { ServiceOverview } from "./overview/ServiceOverview";
import { ServicesEntry } from "./overview/ServicesEntry";
import { HostChip } from "./overview/parts";
import type { OverviewApi, OverviewGroup, RowProject, Timing } from "./overview/api";
import { compareOverview, inTile, isProcess, KIND_GROUPS, kindGroupOf, listsManyHosts, oneProject, purposeOf, TILES, tileCounts, type KindGroup, type Tile } from "./overview";
import { pinService, unpinService, moveServicePin } from "./pins";
import { listedTile } from "./serviceTiles";
import { insertComposerDraft } from "../../lib/composerDrafts";
import { parseHostKey } from "../../lib/hostKeys";
import { refreshPinNames } from "../../lib/servicePinList";
import { setUiPref } from "../../lib/prefs";
import { applyTerms, resolveTerms, useTermOverrides } from "../../lib/terms";
import { ServiceOwnerFlyout } from "../../components/ServiceOwnerFlyout";
import { ServiceClaimStrip } from "../../components/ServiceClaimStrip";
import { ProjectBadge } from "../../components/ProjectBadge";
import { serviceScope, type ServiceScope } from "../../lib/projectServices";
import { isSupervised, isWorker } from "../../lib/serviceWorker";
import { serviceMayManage } from "../../lib/projectServices";
import { healthWords, idleWaste, IDLE_PRESETS, PRESET_WORDS, kindHint, reclaimAt, serviceKind, kindWords, lifecycleState, nextStopAt, policyHint, policyWords, stateWords, stopPolicy, WASTE_DAYS, type IdlePreset } from "./lifecycle";
import { InfoMark } from "../../components/InfoMark";
import { WorkerBadge } from "../../components/WorkerBadge";
import type { PageParams } from "../slots";
import { Icon } from "@cutex-desktop/ui-icons";
import { useSizeFlags, widthAtLeast } from "../../lib/sizeFlags";
import { useClock } from "../../lib/time";
import { useInstanceShown } from "../../lib/instanceShown";
import { absoluteAt, relativeAt, shortDate } from "./serviceTime";

type HealthScope = "all" | "running" | "down";
type Visibility = "active" | "hidden" | "archived";
type ViewMode = "cards" | "details";
type GroupMode = "purpose" | "project";
type ScopeFilter = "all" | ServiceScope;
type Row = HostItem<ServiceView>;
/**
 * The details list fits its width (owner 2026-12-03: 「这个服务页面居然需要左右滑动条才能展示完全」) and shows each
 * service's lifecycle at a glance (owner 2026-12-06, ./lifecycle): `full` 状态 · 服务 (address under it) · 类型 · 停止策略
 * · 最近使用 (created under it) · 负责人; `medium` 类型 over 停止策略; `compact` a two-line row, no header. Thresholds
 * are the fixed columns plus room for the name; the project page has no 负责人 column (every service is that project's).
 */
type Fit = "full" | "medium" | "compact";
const FIT_FLAGS = { w32: widthAtLeast(32), w40: widthAtLeast(40), w44: widthAtLeast(44), w54: widthAtLeast(54), w64: widthAtLeast(64) };
const VIEW_KEY = "cutex.services.view.v1";
const inHealth = (s: ServiceView, scope: HealthScope) => scope === "all" || (scope === "running" ? serviceStatus(s) === "running" : serviceStatus(s) !== "running");
const inScope = (s: ServiceView, filter: ScopeFilter) => filter === "all" || serviceScope(s) === filter;
/** The project filter: "" = every project, NO_PROJECT = services without one (or with a project this host does not list). */
const NO_PROJECT = "\u0000none";

/** 最近用过 on the entry: the few last visited (pinned ones are already above). */
const RECENT_MAX = 8;
const inVisibility = (s: ServiceView, visibility: Visibility) => (visibility === "archived" ? !!s.archived : visibility === "hidden" ? !!s.hidden && !s.archived : !s.hidden && !s.archived);

/**
 * `params.q`: start searched (a background service opened from elsewhere is shown here, lib/serviceWorker).
 * `params.view=manage` (owner 2026-12-07): the management view in the same page — one Shelf tab that 管理 switches to
 * and 「服务」 (the back button, the breadcrumb, the sidebar entry) switches back from.
 */
export function ServicesPage({ params }: { params?: PageParams } = {}) {
  if (params?.view === "manage") return <ServicesManagePage params={params} />;
  const q = typeof params?.q === "string" ? params.q : undefined;
  return <PageBody width="wide"><ServicesTable mode="entry" initialQuery={q} key={q ?? ""} /></PageBody>;
}

/**
 * 管理服务 (the entry's 管理; also its own page id `services.manage` for older links). `params.tile`: start on a number
 * (「需要处理」 → `triage`); `params.project`: filtered to that project (the entry's 「全部 N 个」); `params.q`: searched.
 */
export function ServicesManagePage({ params }: { params?: PageParams } = {}) {
  const tile = typeof params?.tile === "string" && (TILES as readonly string[]).concat("triage").includes(params.tile) ? (params.tile as Tile) : null;
  const q = typeof params?.q === "string" ? params.q : undefined;
  const projectParam = typeof params?.project === "string" ? params.project : undefined;
  return <PageBody width="wide"><ServicesTable mode="manage" initialTile={tile} initialQuery={q} initialProject={projectParam} key={`${tile ?? ""}|${q ?? ""}|${projectParam ?? ""}`} /></PageBody>;
}

/** A project's 服务 tab: the management view of that project's services. */
export function ProjectServicesTab({ hostId, projectId }: { hostId: string; projectId: string }) {
  return <ServicesTable mode="manage" project={{ hostId, projectId }} />;
}

function useProjectHosts(project: { hostId: string; projectId: string } | undefined, scope: ListHosts): ListHosts {
  const one = useHostData(project?.hostId ?? "");
  return useMemo(() => {
    if (!project) return scope;
    const data = one ? [one] : [];
    return { ...scope, data, missing: [], stale: staleHostIds(data), marks: false, multi: false };
  }, [project, scope, one]);
}

const sectionOrder: ServiceSection[] = ["foreground", "background", "unknown", "temporary"];

function purposeGroups(rows: Row[], t: (key: MessageKey) => string): RowGroup<Row>[] {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const section = serviceSection(row.item);
    const group = row.item.groupName?.trim() || "";
    const key = `${section}\u0000${group}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      const [as, ag] = a.split("\u0000") as [ServiceSection, string];
      const [bs, bg] = b.split("\u0000") as [ServiceSection, string];
      return sectionOrder.indexOf(as) - sectionOrder.indexOf(bs) || ag.localeCompare(bg);
    })
    .map(([key, grouped]) => {
      const [section, group] = key.split("\u0000") as [ServiceSection, string];
      return {
        key,
        label: <span className="inline-flex items-center gap-1.5"><span>{t(`services.purpose.${section}` as MessageKey)}</span>{group && <span className="font-normal text-subtle">/ {group}</span>}</span>,
        rows: grouped.sort((a, b) => compareOrganizedServices(a.item, b.item)),
      };
    });
}

function ServiceOrganizer({ row, hostName, done, error }: { row: Row; hostName: string; done(): void; error(message: string): void }) {
  const { t } = useI18n();
  const s = row.item;
  const patch = async (value: ServicePatch) => {
    try {
      await apiFor(row.hostId).patchService(s.slug, value);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      error(isOrganizeUnsupported(message) ? t("services.organize.upgrade", { host: hostName }) : serviceFailure(t, e));
    }
  };
  const [invalidNote, setInvalidNote] = useState(false);
  const saveNote = (value: string) => {
    if (validateServiceNote(t, value)) return setInvalidNote(true);
    setInvalidNote(false);
    void patch({ note: serviceNoteValue(value) });
  };
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs">
      {s.lifetime === "persistent" && <Select width="w-32" label={t("services.purpose")} value={s.purpose === "foreground" || s.purpose === "background" ? s.purpose : "unknown"} options={(["foreground", "background", "unknown"] as const).map((purpose) => ({ value: purpose, label: t(`services.purpose.${purpose}`) }))} onChange={(purpose) => void patch({ purpose: purpose === "unknown" ? null : purpose })} />}
      <label className="grid gap-1 text-subtle">{t("services.group")}<input defaultValue={s.groupName ?? ""} maxLength={80}
        onBlur={(e) => { if (!isImeComposing(e)) void patch({ groupName: e.currentTarget.value.trim() || null }); }}
        onCompositionEnd={(e) => { if (e.currentTarget.ownerDocument.activeElement !== e.currentTarget) void patch({ groupName: e.currentTarget.value.trim() || null }); }}
        className="w-36 rounded border border-border bg-background px-2 py-1 text-foreground" /></label>
      <label className="grid min-w-52 flex-1 text-subtle">{t("services.note")}<textarea rows={1} defaultValue={s.note ?? ""} maxLength={1000}
        aria-invalid={invalidNote}
        onChange={(e) => setInvalidNote(!!validateServiceNote(t, e.currentTarget.value))}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || isImeComposing(e)) return;
          e.preventDefault();
          if (!validateServiceNote(t, e.currentTarget.value)) e.currentTarget.blur();
        }}
        onBlur={(e) => { if (!isImeComposing(e)) saveNote(e.currentTarget.value); }}
        onCompositionEnd={(e) => { if (e.currentTarget.ownerDocument.activeElement !== e.currentTarget) saveNote(e.currentTarget.value); }}
        className="w-full rounded border border-border bg-background px-2 py-1 text-foreground" />
        {invalidNote && <span role="alert" className="text-danger-text">{t("hostAction.singleLine")}</span>}
      </label>
      <label className="grid gap-1 text-subtle">{t("services.sortOrder")}<input type="number" defaultValue={s.sortOrder ?? 0} onBlur={(e) => void patch({ sortOrder: Number(e.currentTarget.value) || 0 })} className="w-20 rounded border border-border bg-background px-2 py-1 text-foreground" /></label>
      <button onClick={done} aria-label={t("common.close")} className="press-icon rounded px-2 py-1 text-muted hover:bg-surface-2 hover:text-foreground"><Icon name="close" size="xs" /></button>
    </div>
  );
}

/** One displayed host's failed services read: transient ones read that host again after 1, 2, 5, 10, then every
 *  30 s while shown; the last list stays; 重新加载 reads now. */
function ServicesHostIssue({ hostId, issue, label }: { hostId: string; issue: ReadIssue; label: string | null }) {
  const { t } = useI18n();
  const reload = useIssueRetry(issue, () => void useApp.getState().refreshServices(hostId));
  const text = (key: "services.listRetrying" | "services.listFailed") => (label ? `${label} · ${t(key)}` : t(key));
  return <ReadIssueLine className="mb-3 text-sm" issue={issue} retryingText={text("services.listRetrying")} failedText={text("services.listFailed")} onReload={reload} />;
}

function ServicesTable({ mode, project, initialQuery, initialTile = null, initialProject }: { mode: "entry" | "manage"; project?: { hostId: string; projectId: string }; initialQuery?: string; initialTile?: Tile | null; initialProject?: string }) {
  const { t, locale } = useI18n();
  // A Shelf page kept mounted while hidden does not tick (lib/instanceShown).
  const now = useClock(useInstanceShown());
  const [fitRef, fitFlags] = useSizeFlags(FIT_FLAGS);
  // full: the fixed columns (41rem with 负责人 on 所有服务, 32rem on a project page) and 10rem for the name; medium:
  // 31.5rem / 23.5rem and 8rem.
  const fit: Fit = (project ? fitFlags.w44 : fitFlags.w54) ? "full" : (project ? fitFlags.w32 : fitFlags.w40) ? "medium" : "compact";
  const hosts = useProjectHosts(project, useListHosts());
  const projectId = project?.projectId;
  const refresh = useApp((s) => s.refreshServices);
  const [query, setQuery] = useState(initialQuery ?? "");
  const [scope, setScope] = useState<HealthScope>("all");
  const [visibility, setVisibility] = useState<Visibility>("active");
  const [view, setView] = useState<ViewMode>(() => (localStorage.getItem(VIEW_KEY) === "details" ? "details" : "cards"));
  const [groupMode, setGroupMode] = useState<GroupMode>("purpose");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [projectFilter, setProjectFilter] = useState(initialProject ?? "");
  const [wasteOnly, setWasteOnly] = useState(false);
  const [tile, setTile] = useState<Tile | null>(initialTile);
  const [purposeFilter, setPurposeFilter] = useState<string | null>(null);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindGroup | null>(null);
  const pinsPref = useUiPrefs().servicePins;
  const latestOv = useRef<OverviewApi | null>(null);
  const stableOv = useMemo(() => new Proxy({} as OverviewApi, { get: (_, key) => Reflect.get(latestOv.current!, key) }), []);
  const termOverrides = useTermOverrides();
  const [logs, setLogs] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const served = useMemo(() => hosts.data.filter((d) => d.features.has("services")), [hosts.data]);
  const supportsOrganize = served.some((d) => d.features.has(SERVICES_ORGANIZE_FEATURE));
  // cutex services-project-scope: who manages a service (project / its registrant) is shown and filterable.
  const supportsScope = served.some((d) => d.features.has(SERVICES_PROJECT_SCOPE_FEATURE));
  const supported = served.length > 0;
  const unsupported = hosts.multi ? hosts.data.filter((d) => !d.features.has("services")).map((d) => hosts.look(d.hostId)).filter((h): h is HostLook => !!h) : [];
  const loaded = served.some((d) => d.services !== null);
  const all = useMemo(() => served.flatMap((d) => (projectId === undefined ? (d.services ?? []) : projectServiceList(d.services, projectId)).map((item): Row => ({ hostId: d.hostId, key: hostKey(d.hostId, item.slug), item }))), [served, projectId]);
  const sidebarOf = useMemo(() => new Map<string, SidebarSnapshot | null>(hosts.data.map((d) => [d.hostId, d.sidebar])), [hosts.data]);
  // The selected conversation's project (the entry's 本项目): its host's sidebar row, then the project's look.
  const selectedId = useApp((st) => st.selectedId);
  const selectedHost = useApp((st) => st.selectedHost ?? st.hosts?.active ?? "local");
  const selectedProject = (() => {
    if (!selectedId) return null;
    const sidebar = sidebarOf.get(selectedHost);
    const id = sidebar?.hostRows?.[selectedId]?.projectId;
    const p = id ? sidebar?.projects?.projects.find((x) => x.project_id === id) : undefined;
    return p ? { hostId: selectedHost, id: p.project_id, name: p.presentation.display_name || p.project_id, badge: p.presentation.badge_label, color: projectColor(p.presentation.color) } : null;
  })();
  const icons = useProjectIcons();
  // A pinned service's remembered name follows a rename (it is what a gone pin shows).
  useEffect(() => {
    const keys = new Set(pinsPref.map((p) => p.key));
    const next = refreshPinNames(pinsPref, new Map(all.filter((r) => keys.has(r.key)).map((r) => [r.key, r.item.displayName || r.item.slug] as const)));
    if (next) setUiPref("servicePins", next);
  }, [all, pinsPref]);

  // Read the lists of the hosts shown (a project page shows its own host, not the focus host's).
  const servedKey = served.map((d) => d.hostId).join(",");
  useEffect(() => {
    for (const hostId of servedKey ? servedKey.split(",") : []) void refresh(hostId);
  }, [refresh, servedKey]);
  // A displayed host whose list read failed (store servicesIssues, per host): its own line, retry and 重新加载
  // (ServicesHostIssue); other hosts' issues are not this page's (a project page shows one host).
  const issues = useApp((s) => s.servicesIssues);
  const failed = served.filter((d) => issues[d.hostId]);
  useEffect(() => { if (mode === "manage") localStorage.setItem(VIEW_KEY, view); }, [view, mode]);

  const idleOn = (hostId: string) => served.some((host) => host.hostId === hostId && host.features.has(SERVICES_IDLE_PRESETS_FEATURE));
  /** Projects to filter by: every displayed host's, by name (a project on two hosts is one entry). */
  const projectChoices = useMemo(() => {
    const byId = new Map<string, string>();
    for (const d of served) for (const p of d.sidebar?.projects?.projects ?? []) if (!byId.has(p.project_id)) byId.set(p.project_id, p.presentation.display_name || p.project_id);
    return [...byId.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [served]);
  const inProject = (r: Row) => !projectFilter || (projectFilter === NO_PROJECT ? !r.item.projectId || !projectChoices.some(([id]) => id === r.item.projectId) : r.item.projectId === projectFilter);
  const wasteful = (r: Row) => idleWaste(r.item, now, idleOn(r.hostId));
  const entry = mode === "entry";
  const overview = entry || view === "cards";
  const baseRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) => inVisibility(r.item, supportsOrganize ? visibility : "active")).filter((r) => inHealth(r.item, overview ? "all" : scope)).filter((r) => inScope(r.item, supportsScope ? scopeFilter : "all")).filter(inProject).filter((r) => !q || `${r.item.displayName} ${r.item.slug} ${r.item.port ?? ""} ${r.item.url ?? ""} ${isWorker(r.item) ? t("services.worker.badge") : ""} ${kindWords(t, r.item)} ${r.item.groupName ?? ""} ${r.item.note ?? ""}`.toLowerCase().includes(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, query, scope, visibility, supportsOrganize, supportsScope, scopeFilter, projectFilter, projectChoices, overview]);
  // 「常驻且 30 天未用」: counted on what the other filters leave (the clock moves it at most once a minute).
  const wasteCount = baseRows.filter(wasteful).length;
  const rows = useMemo(() => (wasteOnly ? baseRows.filter(wasteful) : baseRows),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseRows, wasteOnly, wasteOnly && now]);
  // Host marks only while the listed rows span hosts (overview listsManyHosts).
  const marks = useMemo(() => listsManyHosts(rows), [rows]);

  const purpose = useMemo(() => purposeGroups(rows, t), [rows, t]);
  const projectGroups = useMemo(() => {
    if (projectId !== undefined) return rows.length ? [{ key: projectId, label: null, rows: [...rows].sort((a, b) => compareOrganizedServices(a.item, b.item)) }] : [];
    return served.flatMap((d) => {
      const mine = new Map(rows.filter((r) => r.hostId === d.hostId).map((r) => [r.item, r] as const));
      const look = hosts.look(d.hostId);
      return groupServices([...mine.keys()], d.sidebar?.projects?.projects ?? []).map((g) => ({ key: hosts.multi ? hostKey(d.hostId, g.project?.project_id ?? "") : (g.project?.project_id ?? ""), label: <span className="inline-flex items-center gap-1.5">{g.project ? <ProjectLabel icon={projectIcon(icons, d.hostId, g.project.project_id)} name={g.project.presentation.display_name} badge={g.project.presentation.badge_label} color={projectColor(g.project.presentation.color)} /> : t("services.noProject")}{marks && look && <HostChip host={look} />}</span>, rows: g.services.map((x) => mine.get(x)!).sort((a, b) => compareOrganizedServices(a.item, b.item)) }));
    });
  }, [rows, served, hosts, t, icons, projectId]);
  const groups = projectId === undefined && groupMode === "purpose" ? purpose : projectGroups;

  const toggleSet = (write: (next: Set<string>) => void, current: ReadonlySet<string>, key: string) => { const next = new Set(current); if (!next.delete(key)) next.add(key); write(next); };
  const toggleLogs = (key: string) => toggleSet(setLogs, logs, key);
  const toggleEditing = (key: string) => toggleSet(setEditing, editing, key);
  const stale = (r: Row) => hosts.stale.has(r.hostId);
  const menu = (r: Row, organization: Parameters<typeof serviceMenu>[6] = []) => serviceMenu(r.item, t, setError, () => toggleLogs(r.key), r.hostId, view === "details" ? () => toggleEditing(r.key) : undefined, organization, <ServiceOwnerFlyout service={r.item} hostId={r.hostId} onError={setError} />);
  const ownerOf = ({ hostId, item: s }: Row) => {
    if (!s.ownerCutexSessionId) return null;
    const sidebar = sidebarOf.get(hostId);
    const active = sidebar?.active.find((x) => x.cutexSessionId === s.ownerCutexSessionId);
    const retired = active ? undefined : sidebar?.retired.find((x) => x.cutexSessionId === s.ownerCutexSessionId);
    return active ? { row: active, retired: false } : retired ? { row: retired, retired: true } : null;
  };
  /** A project-scope service: its project (from the host's sidebar) and that project's current Director. */
  const projectOf = ({ hostId, item: s }: Row) => {
    if (serviceScope(s) !== "project" || !s.projectId) return null;
    const sidebar = sidebarOf.get(hostId);
    const project = sidebar?.projects?.projects.find((p) => p.project_id === s.projectId) ?? null;
    const directorId = project?.director_cutex_session_id ?? null;
    const director = directorId ? sidebar?.active.find((x) => x.cutexSessionId === directorId)?.displayName ?? project?.director_name ?? null : null;
    return { id: s.projectId, name: project?.presentation.display_name || s.projectId, badge: project?.presentation.badge_label, color: projectColor(project?.presentation.color ?? ""), director };
  };
  /** The 负责人 cell / card line's tooltip for a project service: the registrant stays visible there. */
  const scopeTitle = (r: Row) => {
    const p = projectOf(r);
    if (!p) return undefined;
    const registrant = ownerOf(r)?.row.displayName ?? r.item.ownerCutexSessionId;
    return [t("services.ownerScope.projectTitle", { project: p.name }), p.director && t("services.ownerScope.directorTitle", { name: p.director }), registrant && t("services.owner", { name: registrant })].filter(Boolean).join(" · ");
  };
  const count = (sc: HealthScope) => all.filter((r) => inVisibility(r.item, supportsOrganize ? visibility : "active") && inHealth(r.item, sc) && inScope(r.item, supportsScope ? scopeFilter : "all") && inProject(r)).length;
  const organizable = (row: Row) => served.some((host) => host.hostId === row.hostId && host.features.has(SERVICES_ORGANIZE_FEATURE));
  const tileEnabled = (row: Row) => served.some((host) => host.hostId === row.hostId && host.features.has("service-tiles"));

  const bulk = async (kind: "hide" | "show" | "archive" | "restore") => {
    setError(null);
    try {
      await Promise.all(all.filter((row) => selected.has(row.key)).map((row) => kind === "archive" || kind === "restore" ? apiFor(row.hostId).serviceAction(row.item.slug, kind) : apiFor(row.hostId).patchService(row.item.slug, { hidden: kind === "hide" })));
      setSelected(new Set());
      await refresh();
    } catch (e) {
      setError(serviceFailure(t, e));
    }
  };

  const errorOf = (e: unknown) => setError(serviceFailure(t, e));
  const showOwner = !project;
  const head = (text: string) => <span className="block truncate whitespace-nowrap" title={text}>{text}</span>;
  const select = (r: Row) => organizable(r) ? <input type="checkbox" checked={selected.has(r.key)} onChange={() => toggleSet(setSelected, selected, r.key)} aria-label={r.item.displayName || r.item.slug} /> : null;
  const statusTitle = (r: Row) => serviceHealthTitle(healthWords(t, r.item), r.item, t);
  const statusDot = (r: Row) => <span className={`flex shrink-0 items-center gap-1 ${stale(r) ? "opacity-50" : ""}`} title={statusTitle(r)} aria-label={healthWords(t, r.item)} role="img"><RowHost host={hosts.look(r.hostId)} show={marks} /><StatusIcon kind={serviceStatus(r.item)} /></span>;
  // The service's name: an entity in a row, semibold.
  const name = (r: Row) => <ReasonButton data-service-name="" reason={serviceBlock(t, stale(r), r.item.archived)} onClick={(e) => isWorker(r.item) ? toggleLogs(r.key) : void openService(r.item, r.hostId, "/", { newTab: forcesNewTab(e) }).catch(errorOf)} onAuxClick={(e) => { if (e.button !== 1 || isWorker(r.item)) return; e.preventDefault(); void openService(r.item, r.hostId, "/", { newTab: true }).catch(errorOf); }} title={isWorker(r.item) ? t("services.worker.nameHint") : (r.item.url ?? undefined)} className="press flex min-w-0 max-w-full items-center gap-1 rounded-sm text-left font-semibold hover:underline aria-disabled:cursor-default aria-disabled:no-underline aria-disabled:text-subtle">{r.item.starred && <Icon name="star" size="xs" className="shrink-0 fill-current text-warn-text" />}<span className="truncate">{r.item.displayName || r.item.slug}</span><RemoteAccessMark on={r.item.remoteAccess} />{isWorker(r.item) && <WorkerBadge />}</ReasonButton>;
  // 端口 is part of the address (a service without a URL shows its port).
  const address = (r: Row) => isWorker(r.item) ? <span className="block truncate text-caption/[inherit] text-subtle">{t("services.worker.noPage", { tag: t("services.worker.badge") })}</span> : <span data-service-address="" className="block min-w-0 truncate font-mono text-caption/[inherit] text-subtle" title={r.item.url ?? undefined}>{r.item.url ?? (r.item.port ? `:${r.item.port}` : "—")}</span>;
  /** A column header with its (i). */
  const headInfo = (text: string, info: string) => <span className="flex min-w-0 items-center gap-1 whitespace-nowrap"><span className="truncate" title={text}>{text}</span><InfoMark text={info} /></span>;
  // An unknown code wraps instead of truncating: its raw code stays readable (lib/unknownCode).
  const fits = (known: boolean) => (known ? "truncate" : "break-words whitespace-normal");
  const kind = (r: Row) => <span data-service-kind={r.item.runtime} title={kindHint(t, r.item)} className={`block text-xs text-muted ${fits(serviceKind(r.item) !== null)}`}>{kindWords(t, r.item)}</span>;
  /** 停止策略: the preset as a small select where the owner may change it (the existing PATCH idleStopPreset), else words. */
  const policyEditable = (r: Row) => idleOn(r.hostId) && isSupervised(r.item) && r.item.lifetime === "persistent" && !r.item.archived && serviceMayManage(r.item) && !stale(r);
  const setPreset = (r: Row, preset: IdlePreset) => void apiFor(r.hostId).patchService(r.item.slug, { idleStopPreset: preset }).catch((e: unknown) => setError(serviceFailure(t, e)));
  const policy = (r: Row) => {
    const p = stopPolicy(r.item, idleOn(r.hostId));
    const hint = policyHint(t, p, isWorker(r.item));
    if ((p.kind === "preset" || p.kind === "presetUnknown") && policyEditable(r)) {
      const value = p.kind === "preset" ? p.preset : "";
      const select = (
        <select data-service-policy="" value={value} title={hint} aria-label={t("services.policy.change", { name: r.item.displayName || r.item.slug })} onChange={(e) => setPreset(r, e.currentTarget.value as IdlePreset)}
          className="max-w-full min-w-0 truncate rounded border border-transparent bg-transparent py-0.5 pr-1 text-xs text-foreground hover:border-border focus:border-accent">
          {p.kind === "presetUnknown" && <option value="" disabled>{t("services.policy.pick")}</option>}
          {IDLE_PRESETS.map((preset) => <option key={preset} value={preset}>{t(PRESET_WORDS[preset])}</option>)}
        </select>
      );
      // An unknown preset: its words with the code above the select (a select cannot wrap).
      return p.kind === "preset" ? select : <span className="flex min-w-0 flex-col"><span data-service-policy-code="" title={hint} className="block text-xs break-words whitespace-normal text-muted">{policyWords(t, p)}</span>{select}</span>;
    }
    return <span data-service-policy={p.kind} title={hint} className={`block text-xs ${fits(p.kind !== "presetUnknown")} ${p.kind === "none" ? "text-subtle" : "text-muted"}`}>{policyWords(t, p)}</span>;
  };
  /** 状态: the word, then when it sleeps next / slept / last failed to wake (relative; absolute on hover). */
  /** When it sleeps next / slept / last failed to wake / is reclaimed (relative; absolute on hover). */
  const timing = (r: Row): Timing | null => {
    const s = r.item;
    const state = lifecycleState(s);
    const stopAt = nextStopAt(s);
    const reclaim = reclaimAt(s);
    const [key, iso] = state === "wakeFailed" ? ["services.state.wakeFailedAt", s.idleWakeFailedAt] as const : state === "sleeping" ? ["services.state.sleptAt", s.stoppedIdleAt] as const : stopAt ? ["services.state.stopsAt", stopAt] as const : reclaim ? ["services.state.reclaimAt", reclaim.at] as const : [null, null] as const;
    const when = relativeAt(iso, now, locale);
    if (!key || !when) return null;
    // A temporary service's 「N 后回收」: the exact time and which deadline it is on hover.
    const title = key === "services.state.reclaimAt" && reclaim ? t(reclaim.why === "idle" ? "services.state.reclaimIdle.hint" : "services.state.reclaimExpires.hint", { at: absoluteAt(iso) ?? "" }) : absoluteAt(iso);
    return { text: t(key, { time: when }), title: title ?? "", warn: state === "wakeFailed", reclaim: key === "services.state.reclaimAt" ? reclaim!.why : null };
  };
  /** 状态 (详细列表): the word, then its timing. */
  const stateSub = (r: Row) => {
    const x = timing(r);
    return x ? <span data-service-state-at="" data-service-reclaim={x.reclaim ?? undefined} title={x.title} className={`block truncate text-caption/[inherit] ${x.warn ? "text-warn-text" : "text-subtle"}`}>{x.text}</span> : null;
  };
  const state = (r: Row) => (
    <span data-service-state={lifecycleState(r.item)} className="flex min-w-0 flex-col py-1">
      <span className={`flex min-w-0 items-center gap-1 text-xs ${stale(r) ? "opacity-50" : ""}`} title={statusTitle(r)}>
        <RowHost host={hosts.look(r.hostId)} show={marks} /><StatusIcon kind={serviceStatus(r.item)} />
        <span className={`${fits(lifecycleState(r.item) !== "other")} ${lifecycleState(r.item) === "wakeFailed" ? "text-warn-text" : ""}`}>{stateWords(t, r.item)}</span>
      </span>
      {stateSub(r)}
    </span>
  );
  /** 最近使用 (cutex-forwarded visits only), and when it was registered. */
  const used = (r: Row) => (
    <span className="flex min-w-0 flex-col py-1 text-caption/[inherit]">
      {r.item.lastTrafficAt ? <span data-service-traffic="" title={absoluteAt(r.item.lastTrafficAt)} className="truncate text-muted">{relativeAt(r.item.lastTrafficAt, now, locale)}</span> : <span data-service-traffic="none" className="truncate text-subtle">{t("services.lastUsed.none")}</span>}
      {r.item.createdAt && <span data-service-created="" title={absoluteAt(r.item.createdAt)} className="truncate text-subtle">{t("services.createdAt", { date: shortDate(r.item.createdAt, locale, now) })}</span>}
    </span>
  );
  const manageTitle = (r: Row) => !serviceMayManage(r.item) ? t("services.manage.agentNo") : t(serviceScope(r.item) === "project" ? "services.manage.project" : "services.manage.session");
  /** The registrant: the agent (from the host's sidebar), or its raw session id when the desktop cannot find it. */
  const registrant = (r: Row) => {
    const o = ownerOf(r);
    if (o) return <button onClick={() => openHostAgent(r.hostId, o.row.cutexSessionId)} title={o.retired ? t("services.owner.retiredHint") : undefined} data-service-owner-retired={o.retired || undefined} className="press flex min-w-0 items-center gap-1 rounded-sm text-xs text-muted hover:text-foreground"><Avatar name={o.row.displayName} avatar={o.row.avatar} seed={o.row.cutexSessionId} hostId={r.hostId} size={16} /><span className="truncate">{o.retired ? t("services.owner.retired", { name: o.row.displayName }) : o.row.displayName}</span></button>;
    const id = r.item.ownerCutexSessionId;
    return id ? <span data-service-owner-unknown="" title={`${t("services.registrant.unknownHint")}\n${id}`} className="block truncate font-mono text-caption/[inherit] text-subtle">{t("services.registrant.unknown", { id: id.length > 14 ? `…${id.slice(-8)}` : id })}</span> : <span className="text-xs text-subtle">—</span>;
  };
  /** 负责人: the project (a project service) over the registrant; 只读 where this view may not manage it. */
  const owner = (r: Row) => {
    const p = projectOf(r);
    return (
      <span data-service-scope={serviceScope(r.item)} title={[scopeTitle(r), manageTitle(r)].filter(Boolean).join("\n")} className="flex min-w-0 flex-col gap-0.5 py-1">
        {p && <span className="flex min-w-0 items-center gap-1 text-xs text-muted"><ProjectBadge icon={projectIcon(icons, r.hostId, p.id)} badge={p.badge || p.name.slice(0, 1)} color={p.color} size="sm" /><span className="truncate">{t("services.ownerScope.project", { project: p.name })}</span></span>}
        <span className="flex min-w-0 items-center gap-1">{registrant(r)}{!serviceMayManage(r.item) && <span data-service-readonly="" className="shrink-0 rounded bg-surface-2 px-1 text-caption/[inherit] text-subtle">{t("services.manage.readOnly")}</span>}</span>
      </span>
    );
  };
  const more = (r: Row) => <RowMoreButton label={t("services.more")} disabled={stale(r)} onOpen={(e) => openMenuFrom(e.currentTarget, menu(r))} data-service-row-more="" />;
  const selectColumn: Column<Row>[] = supportsOrganize ? [{ key: "select", header: "", width: "2rem", cell: select }] : [];
  const menuColumn: Column<Row> = { key: "menu", header: "", width: "2rem", cell: more };
  const ownerColumn = (width: string): Column<Row>[] => (showOwner ? [{ key: "owner", header: head(t("table.owner")), width, cell: owner }] : []);
  const nameCell = (r: Row) => <span className="flex min-w-0 flex-col py-1">{name(r)}{address(r)}</span>;
  const columns: Column<Row>[] = fit === "full" ? [
    ...selectColumn,
    { key: "state", header: head(t("services.state")), width: marks ? "8.5rem" : "7.5rem", cell: state },
    { key: "name", header: head(t("table.service")), cell: nameCell },
    { key: "kind", header: headInfo(t("services.kind"), t("services.kind.hint")), width: "6.5rem", cell: kind },
    { key: "policy", header: headInfo(t("services.policy"), t("services.policy.hint")), width: "7.5rem", cell: policy },
    { key: "used", header: headInfo(t("services.lastUsed"), t("services.lastUsed.hint")), width: "6.5rem", cell: used },
    ...ownerColumn("9rem"),
    menuColumn,
  ] : fit === "medium" ? [
    ...selectColumn,
    { key: "state", header: head(t("services.state")), width: marks ? "7.5rem" : "6.5rem", cell: state },
    { key: "name", header: head(t("table.service")), cell: nameCell },
    { key: "kind", header: headInfo(t("services.policy"), t("services.policy.hint")), width: "7rem", cell: (r) => <span className="flex min-w-0 flex-col py-1">{kind(r)}{policy(r)}</span> },
    { key: "used", header: headInfo(t("services.lastUsed"), t("services.lastUsed.hint")), width: "6rem", cell: used },
    ...ownerColumn("8rem"),
    menuColumn,
  ] : [
    ...selectColumn,
    { key: "main", header: "", cell: (r) => (
      <span data-service-compact="" className="flex min-w-0 flex-col gap-0.5 py-1.5">
        <span className="flex min-w-0 items-center gap-1.5">{statusDot(r)}<span className="min-w-0 shrink">{name(r)}</span><span className="ml-auto min-w-0 max-w-[50%] shrink">{address(r)}</span></span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-caption/[inherit] text-subtle">
          <span title={kindHint(t, r.item)}>{kindWords(t, r.item)}</span>
          <span aria-hidden>·</span><span className="min-w-0">{policy(r)}</span>
          <span aria-hidden>·</span><span>{stateWords(t, r.item)}</span>
          {stateSub(r) && <span className="min-w-0">{stateSub(r)}</span>}
          <span aria-hidden>·</span><span title={t("services.lastUsed.hint")}>{t("services.lastUsed")} {r.item.lastTrafficAt ? relativeAt(r.item.lastTrafficAt, now, locale) : t("services.lastUsed.none")}</span>
          {showOwner && <><span aria-hidden>·</span><span className="min-w-0 max-w-full">{registrant(r)}</span></>}
        </span>
      </span>
    ) },
    menuColumn,
  ];


  // ── 概览 (./overview): 置顶, the number strip, 待处理, project groups, the batch bar ──
  const ctx = { now, idleOn };
  const byKey = new Map(all.map((r) => [r.key, r] as const));
  // Pins of the hosts shown whose lists have loaded: a host still loading shows none rather than 已不存在.
  const loadedHosts = new Set(served.filter((d) => d.services !== null).map((d) => d.hostId));
  const pins = pinsPref.filter((p) => { const host = parseHostKey(p.key)?.[0]; return !!host && loadedHosts.has(host) && (!project || byKey.has(p.key)); });
  const pinnedKeys = new Set(pinsPref.map((p) => p.key));
  const byPurpose = purposeFilter ? baseRows.filter((r) => purposeOf(r.item) === purposeFilter) : baseRows;
  const kindCounts = Object.fromEntries(KIND_GROUPS.map((k) => [k, byPurpose.filter((r) => kindGroupOf(r.item) === k).length])) as Record<KindGroup, number>;
  const byKind = kindFilter ? byPurpose.filter((r) => kindGroupOf(r.item) === kindFilter) : byPurpose;
  const pinnedCount = byKind.filter((r) => pinnedKeys.has(r.key)).length;
  const purposed = pinnedOnly ? byKind.filter((r) => pinnedKeys.has(r.key)) : byKind;
  const counts = tileCounts(purposed, ctx);
  const shownRows = tile && tile !== "triage" ? purposed.filter((r) => inTile(r, tile, ctx)) : purposed;
  const shownMarks = listsManyHosts(shownRows);
  const overviewGroups: OverviewGroup[] = !overview || entry ? [] : served.flatMap((d) => {
    const mine = new Map(shownRows.filter((r) => r.hostId === d.hostId).map((r) => [r.item, r] as const));
    const look = hosts.look(d.hostId);
    return groupServices([...mine.keys()], d.sidebar?.projects?.projects ?? []).map((g) => ({
      key: hostKey(d.hostId, g.project?.project_id ?? ""),
      hostId: d.hostId,
      projectId: g.project?.project_id ?? null,
      label: <span className="inline-flex min-w-0 items-center gap-1.5">{g.project ? <ProjectLabel icon={projectIcon(icons, d.hostId, g.project.project_id)} name={g.project.presentation.display_name} badge={g.project.presentation.badge_label} color={projectColor(g.project.presentation.color)} /> : t("services.noProject")}{shownMarks && look && <HostChip host={look} />}</span>,
      rows: g.services.map((x) => mine.get(x)!).sort((a, b) => compareOverview(a.item, b.item)),
    }));
  });
  const supervisedRunning = (s: ServiceView) => s.health === "reachable" || s.health === "starting" || (isWorker(s) && s.health === "unreachable" && !s.stopped);
  /** The project of a row (any scope) and its Director, from the host's sidebar. */
  const rowProject = (r: Row): RowProject | null => {
    if (!r.item.projectId) return null;
    const sidebar = sidebarOf.get(r.hostId);
    const p = sidebar?.projects?.projects.find((x) => x.project_id === r.item.projectId);
    if (!p) return null;
    const directorId = p.director_cutex_session_id ?? null;
    const director = directorId ? sidebar?.active.find((x) => x.cutexSessionId === directorId)?.displayName ?? p.director_name ?? null : null;
    return { hostId: r.hostId, id: p.project_id, name: p.presentation.display_name || p.project_id, badge: p.presentation.badge_label, color: projectColor(p.presentation.color), directorId, director };
  };
  /** 请主管定策略: the drafted request (the owner reviews and sends it in the Director's conversation). */
  const draftFor = (rows: readonly Row[]) => {
    const termLocale = locale.startsWith("zh") ? "zh-CN" : "en";
    const lines = rows.map((r) => t("services.ov.draft.line", {
      name: r.item.displayName || r.item.slug,
      slug: r.item.slug,
      policy: policyWords(t, stopPolicy(r.item, idleOn(r.hostId))),
      visit: r.item.lastTrafficAt ? t("services.ov.lastVisit", { time: relativeAt(r.item.lastTrafficAt, now, locale) }) : t("services.ov.lastVisit.none"),
    }));
    return [applyTerms(t("services.ov.draft.head"), resolveTerms(termOverrides, termLocale), termLocale), ...lines].join("\n");
  };
  const ov: OverviewApi = {
    now,
    narrow: !fitFlags.w40,
    dense: !fitFlags.w64,
    pinColumns: fitFlags.w64 ? 4 : fitFlags.w40 ? 3 : 2,
    hostLook: (hostId) => hosts.look(hostId) ?? undefined,
    marks: shownMarks,
    idleOn,
    stale,
    organizable,
    tileEnabled,
    policyEditable,
    stoppable: (r) => isSupervised(r.item) && serviceMayManage(r.item) && !r.item.archived && !stale(r) && supervisedRunning(r.item),
    setPreset: (rows, preset) => void Promise.all(rows.map((r) => apiFor(r.hostId).patchService(r.item.slug, { idleStopPreset: preset }))).then(() => refresh()).catch(errorOf),
    action: (rows, kind) => void Promise.all(rows.map((r) => apiFor(r.hostId).serviceAction(r.item.slug, kind))).then(() => refresh()).catch(errorOf),
    hide: (rows) => void Promise.all(rows.filter(organizable).map((r) => apiFor(r.hostId).patchService(r.item.slug, { hidden: true }))).then(() => { setSelected(new Set()); return refresh(); }).catch(errorOf),
    menu: (r) => [
      !r.item.archived && { label: t(pinnedKeys.has(r.key) ? "services.ov.unpin" : "services.ov.pin"), onSelect: () => (pinnedKeys.has(r.key) ? unpinService(r.key) : pinService(r.key, r.item.displayName || r.item.slug)) },
      !r.item.archived && "separator",
      ...menu(r),
      // The entry's rows and cards: the same menu, then 在管理服务中查看 (searched to it).
      ...(entry ? ["separator" as const, { label: t("services.entry.viewInManage"), onSelect: () => useApp.getState().openPage("services.page", { view: "manage", q: r.item.slug }) }] : []),
    ],
    open: (r) => (isWorker(r.item) ? toggleLogs(r.key) : void openService(r.item, r.hostId).catch(errorOf)),
    toggleLogs: (r) => toggleLogs(r.key),
    logs: (r) => (logs.has(r.key) ? <ServiceLogs slug={r.item.slug} hostId={r.hostId} /> : null),
    timing,
    projectOf: rowProject,
    askDirector: (rows) => {
      const processes = rows.filter((r) => isProcess(r.item));
      const one = oneProject(processes);
      const p = one ? rowProject(processes[0]!) : null;
      if (!p?.directorId) return null;
      const directorId = p.directorId;
      return () => { insertComposerDraft(p.hostId, directorId, draftFor(processes), "append"); void openHostAgent(p.hostId, directorId).catch(errorOf); };
    },
    badgeOf: (r) => listedTile(r.item)?.tile?.badge || null,
    selected,
    toggleSelected: (key) => toggleSet(setSelected, selected, key),
    clearSelected: () => setSelected(new Set()),
    pins,
    pinned: pinnedKeys,
    pin: (r, at) => { pinService(r.key, r.item.displayName || r.item.slug); if (at) moveServicePin(r.key, at.key, at.after); },
    unpin: unpinService,
    movePin: moveServicePin,
    tile,
    setTile: (next) => { setTile(next); setSelected(new Set()); },
    purpose: purposeFilter,
    setPurpose: setPurposeFilter,
    pinnedOnly,
    setPinnedOnly,
    kind: kindFilter,
    setKind: (k) => { setKindFilter(k); setSelected(new Set()); },
  };

  // One OverviewApi object for the page's life, reading the latest one: memoised rows (rowSig) that skip a render still
  // act on the current selection, pins and filters.
  latestOv.current = ov;
  const searching = query.trim() !== "";
  const entryRows = !entry ? [] : searching
    ? [...baseRows].sort((a, b) => compareOverview(a.item, b.item))
    : all.filter((r) => inVisibility(r.item, "active") && r.item.lastTrafficAt && !pinnedKeys.has(r.key)).sort((a, b) => (b.item.lastTrafficAt ?? "").localeCompare(a.item.lastTrafficAt ?? "")).slice(0, RECENT_MAX);
  const triageCount = entry ? tileCounts(all.filter((r) => inVisibility(r.item, "active")), ctx).triage : 0;
  // 本项目 (owner 2026-12-07): the services of the selected conversation's project, after the pinned ones and before
  // 最近用过 (which then leaves them out); a few, then 「全部 N 个 →」 into 管理 filtered to the project.
  const here = selectedProject && !searching ? (() => {
    // Pinned ones are already above; the count of 「全部 N 个」 is what 管理 then lists (pinned included).
    const mine = all.filter((r) => r.hostId === selectedProject.hostId && r.item.projectId === selectedProject.id && inVisibility(r.item, "active"));
    const rows = mine.filter((r) => !pinnedKeys.has(r.key));
    return rows.length ? { ...selectedProject, total: mine.length, rows: [...rows].sort((a, b) => compareOverview(a.item, b.item)) } : null;
  })() : null;
  const hereKeys = new Set(here?.rows.map((r) => r.key));
  const entryShown = searching ? entryRows : all.filter((r) => inVisibility(r.item, "active") && r.item.lastTrafficAt && !pinnedKeys.has(r.key) && !hereKeys.has(r.key)).sort((a, b) => (b.item.lastTrafficAt ?? "").localeCompare(a.item.lastTrafficAt ?? "")).slice(0, RECENT_MAX);
  const manage = (triage: boolean, projectId?: string) => useApp.getState().openPage("services.page", { view: "manage", ...(triage ? { tile: "triage" } : {}), ...(projectId ? { project: projectId } : {}) });

  if (entry) return (
    <>
      <PageToolbar fixed>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("services.search")} className="mr-auto w-48 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
      </PageToolbar>
      {hosts.multi && <MissingHosts hosts={hosts.missing} unsupported={unsupported} />}
      {error && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
      {!supported && hosts.missing.length === 0 && <p className="text-sm text-subtle">{t("services.unsupported")}</p>}
      {failed.map((d) => <ServicesHostIssue key={d.hostId} hostId={d.hostId} issue={issues[d.hostId]!} label={hosts.multi ? hosts.look(d.hostId)?.label ?? d.hostId : null} />)}
      {supported && !loaded && !failed.length && <p className="text-sm text-subtle">…</p>}
      {loaded && all.length === 0 && <p className="text-sm text-subtle">{t("services.none")}</p>}
      {supported && loaded && all.length > 0 && <div ref={fitRef} data-services-fit={fitFlags.w40 ? "wide" : "narrow"} className="min-w-0"><ServicesEntry ov={stableOv} all={byKey} rows={entryShown} here={here} searching={searching} triage={triageCount} manage={manage} /></div>}
    </>
  );

  return (
    <>
      <PageToolbar fixed>
        {/* Back to the entry (owner 2026-12-07): not on a project's 服务 tab, which is its own place. */}
        {!project && <button type="button" data-services-back="" title={t("services.manage.back")} aria-label={t("services.manage.back")} onClick={() => useApp.getState().openPage("services.page", {})}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-sm text-muted hover:bg-surface-2 hover:text-foreground"><Icon name="back" size="sm" />{t("services.nav")}</button>}
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("services.search")} className="mr-auto w-48 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
        {supportsOrganize && <Select<Visibility> width="w-24" label={t("services.visibility.active")} value={visibility} onChange={setVisibility} options={(["active", "hidden", "archived"] as const).map((v) => ({ value: v, label: t(`services.visibility.${v}`) }))} />}
        {<Segmented<ViewMode> value={view} onChange={setView} options={(["cards", "details"] as const).map((v) => ({ value: v, label: t(`services.view.${v}`) }))} />}
        {supportsScope && <Select<ScopeFilter> width="w-28" label={t("services.ownerScope.filter")} value={scopeFilter} onChange={setScopeFilter} options={(["all", "project", "session"] as const).map((v) => ({ value: v, label: t(`services.ownerScope.filter.${v}`) }))} />}
        {!project && projectChoices.length > 0 && <Select<string> width="w-32" label={t("services.projectFilter")} value={projectFilter} onChange={setProjectFilter} options={[{ value: "", label: t("services.projectFilter.all") }, ...projectChoices.map(([id, label]) => ({ value: id, label })), { value: NO_PROJECT, label: t("services.noProject") }]} />}
        {view === "details" && !project && <Select<GroupMode> width="w-28" label={t("services.group")} value={groupMode} onChange={setGroupMode} options={[{ value: "purpose", label: t("services.purpose") }, { value: "project", label: t("projects.title") }]} />}
        {!overview && <Segmented<HealthScope> value={scope} onChange={setScope} options={(["all", "running", "down"] as const).map((s) => ({ value: s, label: `${t(`services.scope.${s}` as MessageKey)} ${count(s)}` }))} />}
        {!overview && <span className="flex items-center gap-1">
          <button type="button" data-services-waste={wasteCount} aria-pressed={wasteOnly} disabled={!wasteOnly && wasteCount === 0} onClick={() => setWasteOnly(!wasteOnly)}
            className={`press rounded-md border px-2 py-1 text-xs whitespace-nowrap disabled:opacity-50 ${wasteOnly ? "border-warn/60 bg-warn/10 text-warn-text" : "border-border text-muted enabled:hover:bg-surface-2 enabled:hover:text-foreground"}`}>
            {t("services.waste", { days: WASTE_DAYS })} {wasteCount}
          </button>
          <InfoMark text={t("services.waste.hint", { days: WASTE_DAYS })} />
        </span>}
      </PageToolbar>
      {selected.size > 0 && supportsOrganize && !overview && <PageFixed><div className="mb-3 flex items-center gap-2 text-xs">{visibility === "active" && <button type="button" className={btn({ size: "sm" })} onClick={() => void bulk("hide")}>{t("services.bulk.hide")}</button>}{visibility !== "archived" && <button type="button" className={btn({ size: "sm" })} onClick={() => void bulk("archive")}>{t("services.bulk.archive")}</button>}{visibility === "hidden" && <button type="button" className={btn({ size: "sm" })} onClick={() => void bulk("show")}>{t("services.bulk.show")}</button>}{visibility === "archived" && <button type="button" className={btn({ size: "sm" })} onClick={() => void bulk("restore")}>{t("services.bulk.restore")}</button>}</div></PageFixed>}
      {hosts.multi && <MissingHosts hosts={hosts.missing} unsupported={unsupported} />}
      {error && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
      {project && <ServiceClaimStrip hostId={project.hostId} projectId={project.projectId} className="mb-3" />}
      {!supported && hosts.missing.length === 0 && <p className="text-sm text-subtle">{t("services.unsupported")}</p>}
      {failed.map((d) => <ServicesHostIssue key={d.hostId} hostId={d.hostId} issue={issues[d.hostId]!} label={hosts.multi ? hosts.look(d.hostId)?.label ?? d.hostId : null} />)}
      {supported && !loaded && !failed.length && <p className="text-sm text-subtle">…</p>}
      {loaded && all.length === 0 && <p className="text-sm text-subtle">{t(projectId === undefined ? "services.none" : "services.projectNone")}</p>}
      {!overview && all.length > 0 && groups.length === 0 && <p className="text-sm text-subtle">{t("services.noMatch")}</p>}
      {overview && supported && loaded && all.length > 0 && <div ref={fitRef} data-services-fit={fitFlags.w40 ? "wide" : "narrow"} className="min-w-0"><ServiceOverview ov={stableOv} rows={purposed} groups={overviewGroups} counts={counts} organize={supportsOrganize} pinnedCount={pinnedCount} kindCounts={kindCounts} empty={<p className="px-2 text-sm text-subtle">{t("services.noMatch")}</p>} /></div>}
      {groups.length > 0 && view === "details" && <div ref={fitRef} data-services-fit={fit} className="min-w-0"><DataTable columns={columns} groups={groups} hideHeader={fit === "compact"} rowKey={(r) => r.key} foldPrefix="services" onRowContextMenu={(e, r) => !stale(r) && contextMenu(() => menu(r))(e)} after={(r) => editing.has(r.key) ? <tr className="border-b border-border/60"><td colSpan={columns.length} className="px-2 py-2"><ServiceOrganizer row={r} hostName={hosts.look(r.hostId)?.label ?? r.hostId} done={() => toggleEditing(r.key)} error={setError} /></td></tr> : logs.has(r.key) ? <tr className="border-b border-border/60"><td colSpan={columns.length} className="px-2 py-2"><ServiceLogs slug={r.item.slug} hostId={r.hostId} /></td></tr> : null} /></div>}
    </>
  );
}
