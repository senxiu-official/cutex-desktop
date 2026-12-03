// Services: the owner's organised catalogue. Cards are the default; the details view keeps the
// operational table. Organisation lives on the cutex host, while the chosen view is per device.
import { useEffect, useMemo, useState } from "react";
import { RowMoreButton } from "../../components/RowMoreButton";
import { ReadIssueLine } from "../../components/ReadIssueLine";
import { useIssueRetry } from "../../lib/useIssueRetry";
import type { ReadIssue } from "../../lib/transientError";
import { isImeComposing } from "../../lib/ime";
import { Star } from "lucide-react";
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
import { groupServices, openService, serviceHealthTitle, serviceMenu } from "../../lib/services";
import { projectColor } from "../../lib/sidebar";
import { projectIcon } from "../../lib/projectIcons";
import { useProjectIcons } from "../../lib/projectIconSync";
import { useUiPrefs } from "../../lib/prefs";
import { serviceStatus } from "../../lib/status";
import { useApp } from "../../store";
import { Avatar } from "../../components/Avatar";
import { HostMark } from "../../components/HostMark";
import { MissingHosts, RowHost } from "../../components/HostListParts";
import { DataTable, type Column, type RowGroup } from "../../components/DataTable";
import { PageBody, PageToolbar } from "../../components/Page";
import { compareOrganizedServices, isOrganizeUnsupported, projectServiceList, serviceSection, type ServiceSection } from "./model";
import { ServiceLogs } from "../../components/ServiceLogs";
import { Segmented, Select } from "../../components/settings/Form";
import { ProjectLabel, StatusIcon } from "../../components/StatusIcon";
import { ServiceCards, type ServiceCardRow } from "./ServiceCards";
import { ServiceOwnerFlyout } from "../../components/ServiceOwnerFlyout";
import { ServiceClaimStrip } from "../../components/ServiceClaimStrip";
import { ProjectBadge } from "../../components/ProjectBadge";
import { serviceScope, type ServiceScope } from "../../lib/projectServices";
import { isSupervised, isWorker, serviceHealthKey } from "../../lib/serviceWorker";
import { WorkerBadge } from "../../components/WorkerBadge";
import type { PageParams } from "../slots";
import { Icon } from "@cutex-desktop/ui-icons";
import { useSizeFlags, widthAtLeast } from "../../lib/sizeFlags";
import { useClock } from "../../lib/time";
import { absoluteAt, relativeAt } from "./serviceTime";

type HealthScope = "all" | "running" | "down";
type Visibility = "active" | "hidden" | "archived";
type ViewMode = "cards" | "details";
type GroupMode = "purpose" | "project";
type ScopeFilter = "all" | ServiceScope;
type Row = HostItem<ServiceView>;
/**
 * The details list fits its width (owner 2026-12-03: 「这个服务页面居然需要左右滑动条才能展示完全」): `full` one row of
 * columns; `medium` the address under the name and 空闲后休眠 under 保留; `compact` a two-line row (status, name,
 * address / 保留 · 空闲后休眠 · 最近访问), no header. Thresholds are the fixed columns plus room for the name; the project
 * page has no 负责人 column (every service is that project's).
 */
type Fit = "full" | "medium" | "compact";
const FIT_FLAGS = { w32: widthAtLeast(32), w40: widthAtLeast(40), w44: widthAtLeast(44), w54: widthAtLeast(54) };
const VIEW_KEY = "cutex.services.view.v1";
const inHealth = (s: ServiceView, scope: HealthScope) => scope === "all" || (scope === "running" ? serviceStatus(s) === "running" : serviceStatus(s) !== "running");
const inScope = (s: ServiceView, filter: ScopeFilter) => filter === "all" || serviceScope(s) === filter;
const inVisibility = (s: ServiceView, visibility: Visibility) => (visibility === "archived" ? !!s.archived : visibility === "hidden" ? !!s.hidden && !s.archived : !s.hidden && !s.archived);

/** `params.q`: start searched (a background service opened from elsewhere is shown here, lib/serviceWorker). */
export function ServicesPage({ params }: { params?: PageParams } = {}) {
  const q = typeof params?.q === "string" ? params.q : undefined;
  return <PageBody width="wide"><ServicesTable initialQuery={q} key={q ?? ""} /></PageBody>;
}

export function ProjectServicesTab({ hostId, projectId }: { hostId: string; projectId: string }) {
  return <ServicesTable project={{ hostId, projectId }} />;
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
      error(isOrganizeUnsupported(message) ? t("services.organize.upgrade", { host: hostName }) : message);
    }
  };
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs">
      {s.lifetime === "persistent" && <Select width="w-32" label={t("services.purpose")} value={s.purpose === "foreground" || s.purpose === "background" ? s.purpose : "unknown"} options={(["foreground", "background", "unknown"] as const).map((purpose) => ({ value: purpose, label: t(`services.purpose.${purpose}`) }))} onChange={(purpose) => void patch({ purpose: purpose === "unknown" ? null : purpose })} />}
      <label className="grid gap-1 text-subtle">{t("services.group")}<input defaultValue={s.groupName ?? ""} maxLength={80}
        onBlur={(e) => { if (!isImeComposing(e)) void patch({ groupName: e.currentTarget.value.trim() || null }); }}
        onCompositionEnd={(e) => { if (e.currentTarget.ownerDocument.activeElement !== e.currentTarget) void patch({ groupName: e.currentTarget.value.trim() || null }); }}
        className="w-36 rounded border border-border bg-background px-2 py-1 text-foreground" /></label>
      <label className="grid min-w-52 flex-1 text-subtle">{t("services.note")}<input defaultValue={s.note ?? ""} maxLength={1000}
        onBlur={(e) => { if (!isImeComposing(e)) void patch({ note: e.currentTarget.value.trim() || null }); }}
        onCompositionEnd={(e) => { if (e.currentTarget.ownerDocument.activeElement !== e.currentTarget) void patch({ note: e.currentTarget.value.trim() || null }); }}
        className="w-full rounded border border-border bg-background px-2 py-1 text-foreground" /></label>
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

function ServicesTable({ project, initialQuery }: { project?: { hostId: string; projectId: string }; initialQuery?: string }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const [fitRef, fitFlags] = useSizeFlags(FIT_FLAGS);
  // full: the fixed columns (project 34rem, + 负责人 and host marks on 所有服务) and 10rem for the name; medium: 18.5rem
  // (+ 9.5rem) and 12rem. A page body is at most 48rem wide (components/Page), so a project page fits `full`.
  const fit: Fit = (project ? fitFlags.w44 : fitFlags.w54) ? "full" : (project ? fitFlags.w32 : fitFlags.w40) ? "medium" : "compact";
  const hosts = useProjectHosts(project, useListHosts());
  const projectId = project?.projectId;
  const refresh = useApp((s) => s.refreshServices);
  const [query, setQuery] = useState(initialQuery ?? "");
  const [scope, setScope] = useState<HealthScope>("all");
  const [visibility, setVisibility] = useState<Visibility>("active");
  const [view, setView] = useState<ViewMode>(() => (project ? "details" : localStorage.getItem(VIEW_KEY) === "details" ? "details" : "cards"));
  const [groupMode, setGroupMode] = useState<GroupMode>("purpose");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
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
  const icons = useProjectIcons();

  // Read the lists of the hosts shown (a project page shows its own host, not the focus host's).
  const servedKey = served.map((d) => d.hostId).join(",");
  useEffect(() => {
    for (const hostId of servedKey ? servedKey.split(",") : []) void refresh(hostId);
  }, [refresh, servedKey]);
  // A displayed host whose list read failed (store servicesIssues, per host): its own line, retry and 重新加载
  // (ServicesHostIssue); other hosts' issues are not this page's (a project page shows one host).
  const issues = useApp((s) => s.servicesIssues);
  const failed = served.filter((d) => issues[d.hostId]);
  useEffect(() => { if (!project) localStorage.setItem(VIEW_KEY, view); }, [view, project]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) => inVisibility(r.item, supportsOrganize ? visibility : "active")).filter((r) => inHealth(r.item, scope)).filter((r) => inScope(r.item, supportsScope ? scopeFilter : "all")).filter((r) => !q || `${r.item.displayName} ${r.item.slug} ${r.item.port ?? ""} ${r.item.url ?? ""} ${isWorker(r.item) ? t("services.worker.badge") : ""} ${r.item.groupName ?? ""} ${r.item.note ?? ""}`.toLowerCase().includes(q));
  }, [all, query, scope, visibility, supportsOrganize, supportsScope, scopeFilter]);

  const purpose = useMemo(() => purposeGroups(rows, t), [rows, t]);
  const projectGroups = useMemo(() => {
    if (projectId !== undefined) return rows.length ? [{ key: projectId, label: null, rows: [...rows].sort((a, b) => compareOrganizedServices(a.item, b.item)) }] : [];
    return served.flatMap((d) => {
      const mine = new Map(rows.filter((r) => r.hostId === d.hostId).map((r) => [r.item, r] as const));
      const look = hosts.look(d.hostId);
      return groupServices([...mine.keys()], d.sidebar?.projects?.projects ?? []).map((g) => ({ key: hosts.multi ? hostKey(d.hostId, g.project?.project_id ?? "") : (g.project?.project_id ?? ""), label: <span className="inline-flex items-center gap-1.5">{hosts.marks && look && <HostMark host={look} />}{g.project ? <ProjectLabel icon={projectIcon(icons, d.hostId, g.project.project_id)} name={g.project.presentation.display_name} badge={g.project.presentation.badge_label} color={projectColor(g.project.presentation.color)} /> : t("services.noProject")}</span>, rows: g.services.map((x) => mine.get(x)!).sort((a, b) => compareOrganizedServices(a.item, b.item)) }));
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
  const count = (sc: HealthScope) => all.filter((r) => inVisibility(r.item, supportsOrganize ? visibility : "active") && inHealth(r.item, sc) && inScope(r.item, supportsScope ? scopeFilter : "all")).length;
  const organizable = (row: Row) => served.some((host) => host.hostId === row.hostId && host.features.has(SERVICES_ORGANIZE_FEATURE));
  const tileEnabled = (row: Row) => served.some((host) => host.hostId === row.hostId && host.features.has("service-tiles"));
  const idleEnabled = (row: Row) => served.some((host) => host.hostId === row.hostId && host.features.has(SERVICES_IDLE_PRESETS_FEATURE));
  const ttlEnabled = (row: Row) => served.some((host) => host.hostId === row.hostId && host.features.has(SERVICES_EPHEMERAL_TTL_FEATURE));

  const bulk = async (kind: "hide" | "show" | "archive" | "restore") => {
    setError(null);
    try {
      await Promise.all(all.filter((row) => selected.has(row.key)).map((row) => kind === "archive" || kind === "restore" ? apiFor(row.hostId).serviceAction(row.item.slug, kind) : apiFor(row.hostId).patchService(row.item.slug, { hidden: kind === "hide" })));
      setSelected(new Set());
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const showOwner = !project;
  const showIdle = served.some((host) => host.features.has(SERVICES_IDLE_PRESETS_FEATURE));
  const head = (text: string) => <span className="block truncate whitespace-nowrap" title={text}>{text}</span>;
  const select = (r: Row) => organizable(r) ? <input type="checkbox" checked={selected.has(r.key)} onChange={() => toggleSet(setSelected, selected, r.key)} aria-label={r.item.displayName || r.item.slug} /> : null;
  const statusTitle = (r: Row) => serviceHealthTitle(t(serviceHealthKey(r.item)), r.item, t);
  const statusDot = (r: Row) => <span className={`flex shrink-0 items-center gap-1 ${stale(r) ? "opacity-50" : ""}`} title={statusTitle(r)} aria-label={t(serviceHealthKey(r.item))} role="img"><RowHost host={hosts.look(r.hostId)} show={hosts.marks} /><StatusIcon kind={serviceStatus(r.item)} /></span>;
  // The service's name: an entity in a row, semibold.
  const name = (r: Row) => <button data-service-name="" disabled={stale(r) || r.item.archived} onClick={() => isWorker(r.item) ? toggleLogs(r.key) : void openService(r.item, r.hostId).catch((e: unknown) => setError(String(e)))} title={isWorker(r.item) ? t("services.worker.nameHint") : (r.item.url ?? undefined)} className="press flex min-w-0 max-w-full items-center gap-1 rounded-sm text-left font-semibold enabled:hover:underline disabled:cursor-default disabled:text-subtle">{r.item.starred && <Star size={12} className="shrink-0 fill-current text-warn-text" />}<span className="truncate">{r.item.displayName || r.item.slug}</span><RemoteAccessMark on={r.item.remoteAccess} />{isWorker(r.item) && <WorkerBadge />}</button>;
  // 端口 is part of the address (a service without a URL shows its port).
  const address = (r: Row) => isWorker(r.item) ? <span className="block truncate text-caption/[inherit] text-subtle">{t("services.worker.noPage", { tag: t("services.worker.badge") })}</span> : <span data-service-address="" className="block min-w-0 truncate font-mono text-caption/[inherit] text-subtle" title={r.item.url ?? undefined}>{r.item.url ?? (r.item.port ? `:${r.item.port}` : "—")}</span>;
  const retention = (r: Row) => r.item.lifetime === "persistent" ? t(`services.purpose.${serviceSection(r.item)}` as MessageKey) : !ttlEnabled(r) ? "—" : r.item.effectiveIdleTtlMinutes == null ? t("services.idleTtl.0") : `${r.item.effectiveIdleTtlMinutes}m`;
  /** 空闲后休眠: the preset, then when it sleeps (or slept) as a relative time, the absolute one on hover. */
  const idle = (r: Row, inline = false) => {
    if (!(idleEnabled(r) && isSupervised(r.item) && r.item.lifetime === "persistent")) return null;
    const at = r.item.stoppedIdleAt ?? r.item.idleStopAt;
    const when = relativeAt(at, now, locale);
    return (
      <span data-service-idle="" title={t("services.idleStop.hint")} className={inline ? "inline-flex min-w-0 items-center gap-1" : "block min-w-0 text-xs text-muted"}>
        <span className="truncate">{t(`services.idleStop.${r.item.idleStopPreset ?? "forever"}`)}</span>
        {when && <span title={absoluteAt(at)} className={inline ? "text-subtle" : "block truncate text-caption text-subtle"}>{inline ? `· ${when}` : when}</span>}
        {r.item.idleWakeFailedAt && <span className={inline ? "text-warn-text" : "block truncate text-caption text-warn-text"}>{t("services.idleWakeFailed")}</span>}
      </span>
    );
  };
  const traffic = (r: Row) => r.item.lastTrafficAt ? <span data-service-traffic="" title={absoluteAt(r.item.lastTrafficAt)} className="whitespace-nowrap">{relativeAt(r.item.lastTrafficAt, now, locale)}</span> : <span>—</span>;
  const owner = (r: Row) => { const p = projectOf(r); if (p) return <span data-service-scope="project" title={scopeTitle(r)} className="flex min-w-0 items-center gap-1 text-xs text-muted"><ProjectBadge icon={projectIcon(icons, r.hostId, p.id)} badge={p.badge || p.name.slice(0, 1)} color={p.color} size="sm" /><span className="truncate">{t("services.ownerScope.project", { project: p.name })}</span></span>; const o = ownerOf(r); return o ? <button onClick={() => openHostAgent(r.hostId, o.row.cutexSessionId)} title={o.retired ? t("services.owner.retiredHint") : undefined} data-service-owner-retired={o.retired || undefined} className="press flex min-w-0 items-center gap-1 rounded-sm text-xs text-muted hover:text-foreground"><Avatar name={o.row.displayName} avatar={o.row.avatar} seed={o.row.cutexSessionId} size={16} /><span className="truncate">{o.retired ? t("services.owner.retired", { name: o.row.displayName }) : o.row.displayName}</span></button> : <span className="text-xs text-subtle">—</span>; };
  const more = (r: Row) => <RowMoreButton label={t("services.more")} disabled={stale(r)} onOpen={(e) => openMenuFrom(e.currentTarget, menu(r))} data-service-row-more="" />;
  const selectColumn: Column<Row>[] = supportsOrganize ? [{ key: "select", header: "", width: "2rem", cell: select }] : [];
  const menuColumn: Column<Row> = { key: "menu", header: "", width: "2rem", cell: more };
  const ownerColumn = (width: string): Column<Row>[] => (showOwner ? [{ key: "owner", header: head(t("table.owner")), width, cell: owner }] : []);
  const columns: Column<Row>[] = fit === "full" ? [
    ...selectColumn,
    { key: "status", header: "", width: hosts.marks ? "3.5rem" : "2rem", cell: statusDot },
    { key: "name", header: head(t("table.service")), cell: name },
    { key: "retention", header: head(t("services.retention")), width: "5rem", cell: (r) => <span className="block truncate text-xs text-muted">{retention(r)}</span> },
    ...ownerColumn("8rem"),
    { key: "url", header: head(t("services.url")), width: "11rem", cell: address },
    ...(showIdle ? [{ key: "idleStop", header: head(t("services.idleStop")), width: "6.5rem", cell: (r: Row) => idle(r) ?? <span>—</span> }] : []),
    { key: "traffic", header: head(t("services.lastTraffic")), width: "5.5rem", cell: (r) => <span className="block truncate text-caption/[inherit] text-subtle">{traffic(r)}</span> },
    menuColumn,
  ] : fit === "medium" ? [
    ...selectColumn,
    { key: "status", header: "", width: hosts.marks ? "3.5rem" : "2rem", cell: statusDot },
    { key: "name", header: head(t("table.service")), cell: (r) => <span className="flex min-w-0 flex-col py-1">{name(r)}{address(r)}</span> },
    { key: "retention", header: head(t("services.retention")), width: "6.5rem", cell: (r) => <span className="flex min-w-0 flex-col py-1 text-xs text-muted"><span className="truncate">{retention(r)}</span>{idle(r)}</span> },
    ...ownerColumn("8rem"),
    { key: "traffic", header: head(t("services.lastTraffic")), width: "6rem", cell: (r) => <span className="block truncate text-caption/[inherit] text-subtle">{traffic(r)}</span> },
    menuColumn,
  ] : [
    ...selectColumn,
    { key: "main", header: "", cell: (r) => (
      <span data-service-compact="" className="flex min-w-0 flex-col gap-0.5 py-1.5">
        <span className="flex min-w-0 items-center gap-1.5">{statusDot(r)}<span className="min-w-0 shrink">{name(r)}</span><span className="ml-auto min-w-0 max-w-[50%] shrink">{address(r)}</span></span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-caption/[inherit] text-subtle">
          <span>{retention(r)}</span>
          {idle(r, true) && <><span aria-hidden>·</span>{idle(r, true)}</>}
          {r.item.lastTrafficAt && <><span aria-hidden>·</span><span>{t("services.lastTraffic")} {traffic(r)}</span></>}
          {showOwner && <><span aria-hidden>·</span><span className="min-w-0 max-w-full">{owner(r)}</span></>}
        </span>
      </span>
    ) },
    menuColumn,
  ];

  return (
    <>
      <PageToolbar>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("services.search")} className="mr-auto w-48 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
        {supportsOrganize && <Select<Visibility> width="w-24" label={t("services.visibility.active")} value={visibility} onChange={setVisibility} options={(["active", "hidden", "archived"] as const).map((v) => ({ value: v, label: t(`services.visibility.${v}`) }))} />}
        {!project && <Segmented<ViewMode> value={view} onChange={setView} options={(["cards", "details"] as const).map((v) => ({ value: v, label: t(`services.view.${v}`) }))} />}
        {supportsScope && <Select<ScopeFilter> width="w-28" label={t("services.ownerScope.filter")} value={scopeFilter} onChange={setScopeFilter} options={(["all", "project", "session"] as const).map((v) => ({ value: v, label: t(`services.ownerScope.filter.${v}`) }))} />}
        {view === "details" && !project && <Select<GroupMode> width="w-28" label={t("services.group")} value={groupMode} onChange={setGroupMode} options={[{ value: "purpose", label: t("services.purpose") }, { value: "project", label: t("projects.title") }]} />}
        <Segmented<HealthScope> value={scope} onChange={setScope} options={(["all", "running", "down"] as const).map((s) => ({ value: s, label: `${t(`services.scope.${s}` as MessageKey)} ${count(s)}` }))} />
      </PageToolbar>
      {selected.size > 0 && supportsOrganize && <div className="mb-3 flex items-center gap-2 text-xs">{visibility === "active" && <button className="press rounded border border-border px-2 py-1 hover:bg-surface-2" onClick={() => void bulk("hide")}>{t("services.bulk.hide")}</button>}{visibility !== "archived" && <button className="press rounded border border-border px-2 py-1 hover:bg-surface-2" onClick={() => void bulk("archive")}>{t("services.bulk.archive")}</button>}{visibility === "hidden" && <button className="press rounded border border-border px-2 py-1 hover:bg-surface-2" onClick={() => void bulk("show")}>{t("services.bulk.show")}</button>}{visibility === "archived" && <button className="press rounded border border-border px-2 py-1 hover:bg-surface-2" onClick={() => void bulk("restore")}>{t("services.bulk.restore")}</button>}</div>}
      {hosts.multi && <MissingHosts hosts={hosts.missing} unsupported={unsupported} />}
      {error && <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
      {project && <ServiceClaimStrip hostId={project.hostId} projectId={project.projectId} className="mb-3" />}
      {!supported && hosts.missing.length === 0 && <p className="text-sm text-subtle">{t("services.unsupported")}</p>}
      {failed.map((d) => <ServicesHostIssue key={d.hostId} hostId={d.hostId} issue={issues[d.hostId]!} label={hosts.multi ? hosts.look(d.hostId)?.label ?? d.hostId : null} />)}
      {supported && !loaded && !failed.length && <p className="text-sm text-subtle">…</p>}
      {loaded && all.length === 0 && <p className="text-sm text-subtle">{t(projectId === undefined ? "services.none" : "services.projectNone")}</p>}
      {all.length > 0 && groups.length === 0 && <p className="text-sm text-subtle">{t("services.noMatch")}</p>}
      {rows.length > 0 && view === "cards" && !project && <ServiceCards rows={rows as ServiceCardRow[]} hostName={(row) => hosts.look(row.hostId)?.label ?? row.hostId} ownerName={(row) => { const p = projectOf(row); if (p) return t("services.ownerScope.project", { project: p.name }); const owner = ownerOf(row); return !owner ? t("services.reveal.someAgent") : owner.retired ? t("services.owner.retired", { name: owner.row.displayName }) : owner.row.displayName; }} ownerEntity={(row) => { const p = projectOf(row); if (p) return { kind: "project", id: p.id, hostId: row.hostId }; const owner = ownerOf(row); return owner ? { kind: "agent", id: owner.row.cutexSessionId, name: owner.row.displayName } : null; }} ownerTitle={(row) => scopeTitle(row) ?? (ownerOf(row)?.retired ? t("services.owner.retiredHint") : undefined)} stale={stale} tileEnabled={tileEnabled} organizable={organizable} menu={menu} logs={(row) => logs.has(row.key) ? <ServiceLogs slug={row.item.slug} hostId={row.hostId} /> : null} refresh={refresh} error={setError} />}
      {groups.length > 0 && (view === "details" || !!project) && <div ref={fitRef} data-services-fit={fit} className="min-w-0"><DataTable columns={columns} groups={groups} hideHeader={fit === "compact"} rowKey={(r) => r.key} foldPrefix="services" onRowContextMenu={(e, r) => !stale(r) && contextMenu(() => menu(r))(e)} after={(r) => editing.has(r.key) ? <tr className="border-b border-border/60"><td colSpan={columns.length} className="px-2 py-2"><ServiceOrganizer row={r} hostName={hosts.look(r.hostId)?.label ?? r.hostId} done={() => toggleEditing(r.key)} error={setError} /></td></tr> : logs.has(r.key) ? <tr className="border-b border-border/60"><td colSpan={columns.length} className="px-2 py-2"><ServiceLogs slug={r.item.slug} hostId={r.hostId} /></td></tr> : null} /></div>}
    </>
  );
}
