// 作业 page: cutex Job Service jobs (long-running commands agents submit with cutex_job.submit) as
// a light table like the 委托 page — grouped by the submitting agent's project, agent filter, state
// segmented filter (进行中 / 排队 / 已结束), search. Row: state (glyph + word) · what runs · agent ·
// started · elapsed / duration · exit code · ⋯ (open agent, view output, cancel, copy). Polled while
// open; older finished jobs page in with 加载更多. The nav entry only exists with cutex job-service.
// Multi-host (RFC §9.2): the scope's hosts that have a Job Service (Linux hosts), one project group per
// (host, project), a host dot on each row; the other hosts' newest page is polled here and actions on
// their rows go to them. 加载更多 pages the focus host only.
// External (NCI PBS) jobs: a source badge + the PBS job id after the title, a 可能过时 hint when no
// source event arrived for a while (state unchanged), no output / cancel (they run on Gadi), and
// 手动标记结果… in the row menu when the job's host has job-external (MarkExternalDialog).
// 结束跟进 (state surfaces S7) in the row menu of every job the Job Service may still track; the status cell's hover
// explains 结果未确认 / 已结束跟进 / a local (this device only) mark.
// r296 phase 1 (cutex docs/development/r296-desktop-jobs-spec.md), per host by its Job Service's `humanOperations`:
// `activeList` — the toolbar's 运行中 N · 排队 M are the host's own totals (whole host, not the filter or the pages), the
// active list finds a job submitted long ago that still runs, and 等它的委托 lists each waiting delegation (#tag → its
// detail, which leads to its card); a waiting state the host could not read says so, never 「无人等待」. With the nci
// module on and job-external, a plain line says when Gadi was last verified and when the next check is.
import { useEffect, useMemo, useState } from "react";
import { RowMoreButton } from "../../components/RowMoreButton";
import { useArchivedAgents } from "../../lib/useArchivedAgents";
import type { SidebarSnapshot } from "../../../../shared/ipc";
import { useModuleEnabled } from "../react";
import type { JobRow } from "../../../../shared/ipc";
import { useI18n, type MessageKey } from "../../i18n";
import { contextMenu, openMenuFrom } from "../../lib/contextMenu";
import { formatSpan } from "../../lib/delegations";
import { jobMenu } from "../../lib/jobMenu";
import { hasLocalOutput, JOB_SERVICE_FEATURE, jobOperations, jobSeconds, jobStatus, jobTitle, mergeJobs, sortJobs, type JobGroup } from "../../lib/jobs";
import { useLocalJobMarks } from "../../lib/jobLocalMarks";
import { canMarkExternal, NCI_MODULE, sourceLabel } from "../../lib/remoteJobs";
import { JOB_EXTERNAL_FEATURE } from "../../../../shared/remoteJobs";
import { MarkExternalDialog } from "./MarkExternalDialog";
import { componentUsable, JOB_SERVICE_COMPONENT } from "../../lib/componentCard";
import { componentUsableNow, useComponentStore } from "../../lib/componentStore";
import { hostJobIndex, openJobOutput, refreshActiveJobs, refreshAllJobs, refreshHostJobs, useHostJobs, useJobs } from "../../lib/jobStore";
import { JobWaiters } from "../../components/JobParts";
import { NciCheckLine } from "./NciCheckLine";
import { searchMode, useJobSearch } from "./useJobSearch";
import { isJobId } from "./jobToolCall";
import { useListHosts } from "../../lib/hostLists";
import { hostKey, type HostKey } from "../../lib/hostScope";
import { useAllJobs } from "../../lib/jobsView";
import { openHostAgent } from "../../lib/hostLists";
import { projectColor } from "../../lib/sidebar";
import { projectIcon } from "../../lib/projectIcons";
import { useProjectIcons } from "../../lib/projectIconSync";
import { useUiPrefs } from "../../lib/prefs";
import { groupByProject } from "../../lib/tasks";
import { formatAbsolute, formatWhen, useClock } from "../../lib/time";
import { useApp } from "../../store";
import type { PageParams } from "../slots";
import { Avatar } from "../../components/Avatar";
import { HostMark } from "../../components/HostMark";
import { MissingHosts, RowHost } from "../../components/HostListParts";
import { DataTable, type Column } from "../../components/DataTable";
import { JobStatusMark } from "../../components/JobParts";
import { PageBody, PageToolbar } from "../../components/Page";
import { Segmented } from "../../components/settings/Form";
import { SearchableSelect } from "../../components/SearchablePicker";
import { agentPickerOptions, listPickerRows, pickerProjectRank } from "../../lib/agentPickerOptions";
import { useAgentPickerLabels } from "../../lib/useAgentPicker";
import { ProjectLabel } from "../../components/StatusIcon";
import { Tag } from "../../components/Tag";

type Scope = JobGroup | "all";
const SCOPES: Scope[] = ["active", "queued", "done"];
type Row = JobRow & { projectId: string | null; hostId: string; key: HostKey };
/** Other hosts' lists: polled like the focus host's (lib/jobsView), faster while something runs. */
const HOST_POLL_FAST_MS = 10_000;
const HOST_POLL_SLOW_MS = 30_000;

/** Agent names / avatars / projects of each host's sidebar. */
function useAgents(sidebars: ReadonlyMap<string, SidebarSnapshot | null>) {
  return useMemo(() => {
    const byKey = new Map<string, NonNullable<SidebarSnapshot["active"][number]>>();
    for (const [hostId, sidebar] of sidebars) for (const s of [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])]) byKey.set(hostKey(hostId, s.cutexSessionId), s);
    return {
      who: (hostId: string, id: string, fallback?: string | null) => {
        const s = byKey.get(hostKey(hostId, id));
        return { name: s?.displayName ?? fallback ?? id, avatar: s?.avatar };
      },
      projectOf: (hostId: string, id: string) => (sidebars.get(hostId)?.hostRows?.[id]?.projectId as string | null | undefined) ?? null,
    };
  }, [sidebars]);
}

function Time({ job }: { job: JobRow }) {
  const now = useClock();
  return <span className="text-caption/[inherit] text-subtle tabular-nums">{formatSpan(jobSeconds(job, Math.floor(now / 1000)))}</span>;
}

function Started({ at }: { at: number }) {
  const { locale } = useI18n();
  const now = useClock();
  return (
    <span className="text-caption/[inherit] text-subtle" title={formatAbsolute(at)}>
      {formatWhen(at, now, locale)}
    </span>
  );
}

/** NCI · 123456.gadi-pbs · 可能过时 after an external job's title. */
function ExternalTags({ job }: { job: JobRow }) {
  const { t, locale } = useI18n();
  const now = useClock();
  const label = sourceLabel(job.source);
  if (!label) return null;
  const last = job.lastSourceEventAt ? t("jobs.external.lastEvent", { at: formatWhen(job.lastSourceEventAt, now, locale) }) : t("jobs.external.noEvent");
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-caption/[inherit]" title={`${t("jobs.external.sourceTitle", { source: label })}\n${last}`}>
      <Tag>{label}</Tag>
      {job.remoteId && jobTitle(job) !== job.remoteId && <span className="font-mono text-subtle">{job.remoteId}</span>}
      {job.stale && jobStatus(job).group !== "done" && (
        <Tag tone="attention" title={t("jobs.external.staleHint")}>
          {t("jobs.external.stale")}
        </Tag>
      )}
    </span>
  );
}

function JobList({ preset, presetHost, presetScope, presetQuery, target }: { preset?: string; presetHost?: string; presetScope?: Scope; presetQuery?: string; target?: { hostId: string; jobId: string } }) {
  const { t } = useI18n();
  const nciOn = useModuleEnabled(NCI_MODULE);
  const hosts = useListHosts();
  const { byId, allIds } = useAllJobs(!target || target.hostId === hosts.focus);
  const nextCursor = useJobs((s) => s.nextCursor);
  const loading = useJobs((s) => s.allLoading);
  const error = useJobs((s) => s.error);
  const focusCaps = useJobs((s) => s.caps);
  const focusOps = useMemo(() => jobOperations(focusCaps), [focusCaps]);
  // A local 结束跟进 mark moves a row out of 进行中 at once (jobStatus reads the marks).
  useLocalJobMarks();
  const hostJobs = useHostJobs((s) => s.byHost);
  // Hosts with a Job Service (only Linux hosts have one; the others are simply not listed).
  // …and whose job-service component is usable (cutex `components`; an unread list counts as not yet).
  const components = useComponentStore((s) => s.byHost);
  useEffect(() => {
    for (const d of hosts.data) if ((!target || target.hostId === d.hostId) && d.features.has(JOB_SERVICE_FEATURE)) componentUsableNow(d.hostId, JOB_SERVICE_COMPONENT, d.features);
  }, [hosts.data, target]);
  const served = useMemo(() => hosts.data.filter((d) => (!target || target.hostId === d.hostId) &&
    d.features.has(JOB_SERVICE_FEATURE) && componentUsable(d.features, components[d.hostId]?.list, JOB_SERVICE_COMPONENT)), [hosts.data, components, target]);
  const others = useMemo(() => served.filter((d) => !d.focus).map((d) => d.hostId), [served]);
  const sidebars = useMemo(() => new Map(hosts.data.map((d) => [d.hostId, d.sidebar] as const)), [hosts.data]);
  const { who, projectOf } = useAgents(sidebars);
  const pickerLabels = useAgentPickerLabels();
  const pickerOrder = useUiPrefs().projectOrder;
  const hostLabels = useApp((s) => s.hosts?.hosts) ?? [];
  const focusServed = served.some((d) => d.focus);
  const [scope, setScope] = useState<Scope>(presetScope ?? "active");
  useEffect(() => setScope(presetScope ?? "active"), [presetScope, preset]);
  const presetKey = preset ? hostKey(presetHost ?? hosts.focus, preset) : "";
  const [agent, setAgent] = useState(presetKey);
  useEffect(() => setAgent(presetKey), [presetKey]);
  const [query, setQuery] = useState(presetQuery ?? "");
  useEffect(() => setQuery(presetQuery ?? ""), [presetQuery]);
  const [marking, setMarking] = useState<Row | null>(null);

  const othersRunning = others.some((id) => hostJobs[id]?.rows.some((j) => j.state === "running" || j.state === "launch_pending"));
  const otherIds = others.join("\n");
  useEffect(() => {
    const ids = otherIds ? otherIds.split("\n") : [];
    if (ids.length === 0) return;
    const run = () => ids.forEach((id) => void refreshHostJobs(id));
    run();
    const timer = setInterval(() => !document.hidden && run(), othersRunning ? HOST_POLL_FAST_MS : HOST_POLL_SLOW_MS);
    return () => clearInterval(timer);
  }, [otherIds, othersRunning]);

  const q = query.trim();
  const searchHosts = served.filter(({ hostId }) => (!target || !hosts.stale.has(hostId)) &&
    (!agent || hostId === (JSON.parse(agent) as [string, string])[0])).map(({ hostId, focus }) => {
    const caps = focus ? focusCaps : hostJobs[hostId]?.caps;
    return { hostId, mode: searchMode(caps), waiters: jobOperations(caps).activeList };
  });
  const search = useJobSearch(q, searchHosts);
  const loadedFor = (hostId: string) => hostId === hosts.focus ? byId : hostJobIndex(hostJobs[hostId]);
  const all: Row[] = served.flatMap(({ hostId }) => {
    const found = search.pages.get(hostId)?.rows;
    const cached = loadedFor(hostId);
    return Object.values(found ? mergeJobs(found, Object.values(cached)) : cached).map((j) => ({
      ...j, hostId, key: hostKey(hostId, j.jobId), projectId: projectOf(hostId, j.sessionId),
    }));
  });
  // r296: the hosts' own totals (only hosts that send them; others are left out and said so).
  const focusCounts = useJobs((s) => s.activeCounts);
  const focusWaiters = useJobs((s) => s.waitersAvailable);
  const activeCursor = useJobs((s) => s.activeCursor);
  const countsOf = (hostId: string) => (hostId === hosts.focus ? focusCounts : hostJobs[hostId]?.activeCounts) ?? null;
  const waitersOf = (hostId: string) => (hostId === hosts.focus ? focusWaiters : hostJobs[hostId]?.waitersAvailable) ?? null;
  const focusRetention = useJobs((s) => s.retention);
  const retentionOf = (hostId: string) => (hostId === hosts.focus ? focusRetention : hostJobs[hostId]?.retention) ?? null;
  const retained = served.flatMap((d) => { const r = retentionOf(d.hostId); return r ? [{ hostId: d.hostId, ...r }] : []; });
  const keepLimit = retained.find((r) => r.hostId === hosts.focus)?.limit ?? retained[0]?.limit ?? null;
  const full = retained.filter((r) => r.records >= r.limit);
  const maintenance = served.flatMap((d) => {
    const m = components[d.hostId]?.list?.components.find((c) => c.name === JOB_SERVICE_COMPONENT)?.maintenance;
    return m && m.state !== "verified" ? [{ hostId: d.hostId, ...m }] : [];
  });
  const counted = served.filter((d) => countsOf(d.hostId));
  const totals = counted.reduce((acc, d) => ({ running: acc.running + countsOf(d.hostId)!.running, queued: acc.queued + countsOf(d.hostId)!.queued }), { running: 0, queued: 0 });
  const agentOf = (j: Pick<Row, "hostId" | "sessionId">) => hostKey(j.hostId, j.sessionId);
  const agentKeys = [...new Set([...all.map(agentOf), ...(agent ? [agent] : [])])];
  const agentNames = new Map(all.map((j) => [agentOf(j), j.agentName]));
  const nameOfKey = (key: string) => {
    const [hostId, id] = JSON.parse(key) as [string, string];
    return who(hostId, id, agentNames.get(key)).name;
  };
  // The agent filter: the shared picker, per host (host name in the group when the page spans hosts).
  const agentOptions = [
    { value: "", label: t("delegations.allAgents"), group: "" },
    ...[...new Set(agentKeys.map((key) => (JSON.parse(key) as [string, string])[0]))].flatMap((hostId) => {
      const sidebar = sidebars.get(hostId);
      const keys = agentKeys.filter((key) => (JSON.parse(key) as [string, string])[0] === hostId);
      const rows = listPickerRows(keys.map((key) => ({ id: (JSON.parse(key) as [string, string])[1], name: nameOfKey(key) })), sidebar).map((r) => ({
        ...r,
        value: hostKey(hostId, r.value),
        hostLabel: hosts.multi ? (hostLabels.find((h) => h.id === hostId)?.label ?? hostId) : undefined,
      }));
      return agentPickerOptions(rows, pickerLabels, { rank: pickerProjectRank(sidebar, pickerOrder ?? [], hostId) });
    }),
  ];
  const exactId = q === target?.jobId ? q : null;
  const lower = q.toLowerCase();
  const filtered = all
    .filter((j) => !agent || agentOf(j) === agent)
    .filter((j) => exactId ? j.jobId === exactId : !q || search.pages.get(j.hostId)?.rows[j.jobId] ||
      [j.jobId, j.actionId, j.sessionId, j.command, j.cwd, j.remoteId, j.remoteName, j.agentName ?? who(j.hostId, j.sessionId).name]
        .some((field) => field?.toLowerCase().includes(lower)));
  const hostTotals = !q && !agent && counted.length > 0 && counted.length === served.length;
  const count = (s: Scope) =>
    s === "all" ? filtered.length : hostTotals && s !== "done" ? (s === "active" ? totals.running : totals.queued) : filtered.filter((j) => jobStatus(j).group === s).length;
  const rows = sortJobs(scope === "all" ? filtered : filtered.filter((j) => jobStatus(j).group === scope)) as Row[];
  const icons = useProjectIcons();
  const groups = served.flatMap((d) => {
    const projects = d.sidebar?.projects?.projects ?? [];
    const look = hosts.look(d.hostId);
    return groupByProject(rows.filter((r) => r.hostId === d.hostId), projects).map((g) => {
      const p = projects.find((x) => x.project_id === g.projectId);
      return {
        key: hosts.multi ? hostKey(d.hostId, g.projectId ?? "") : (g.projectId ?? ""),
        label: (
          <span className="inline-flex items-center gap-1.5">
            {hosts.marks && look && <HostMark host={look} />}
            {p ? <ProjectLabel icon={projectIcon(icons, d.hostId, p.project_id)} name={p.presentation.display_name} badge={p.presentation.badge_label} color={projectColor(p.presentation.color)} /> : t("tasks.noProject")}
          </span>
        ),
        rows: g.tasks,
      };
    });
  });
  const opsOf = (hostId: string) => (hostId === hosts.focus ? focusOps : jobOperations(hostJobs[hostId]?.caps));
  const anyOps = served.some((d) => {
    const o = opsOf(d.hostId);
    return o.cancel || o.output;
  });
  // NCI bits (tags, 手动标记结果…, 复制 PBS 作业号) only while module nci (NCI 远程作业) is on.
  const external = (hostId: string) => nciOn && !!served.find((d) => d.hostId === hostId)?.features.has(JOB_EXTERNAL_FEATURE);
  const menu = (j: Row) =>
    jobMenu(j, t, (id) => who(j.hostId, id).name, opsOf(j.hostId), { hostId: j.hostId, remote: nciOn, markExternal: canMarkExternal(j, external(j.hostId)) ? () => setMarking(j) : undefined });
  const output = (j: Row) => opsOf(j.hostId).output && hasLocalOutput(j);
  const loaded = allIds !== null || others.some((id) => hostJobs[id]);
  const listError = (focusServed && error) || others.map((id) => hostJobs[id]?.error).find((e) => !!e);
  const searchFailed = [...search.pages.values()].some((p) => !!p.error);
  const localSearch = [...search.pages.values()].some((p) => p.local);

  // 等它的委托 (r296 includeWaiters) in 进行中 / 排队, when a host answered about waiters: inline in the job cell (a
  // column of its own leaves the command no room in the side panel).
  const waitersShown = scope !== "done" && served.some((d) => waitersOf(d.hostId) !== null);
  const columns: Column<Row>[] = [
    {
      key: "status",
      header: t("table.status"),
      // 已结束 has the long words (已结束跟进 · 进程可能仍在运行); a cut word is whole in the hover.
      // Narrow enough that 作业 keeps room in the side panel (a <col> cannot clamp to a percentage).
      width: scope === "done" ? (hosts.marks ? "9rem" : "8rem") : hosts.marks ? "7.5rem" : "6.5rem",
      narrowWidth: hosts.marks ? "7.5rem" : "6.5rem",
      narrow: "tight",
      cell: (j) => (
        <span className={`flex min-w-0 items-center gap-1.5 ${hosts.stale.has(j.hostId) ? "opacity-50" : ""}`}>
          <RowHost host={hosts.look(j.hostId)} show={hosts.marks} />
          <JobStatusMark job={j} className="min-w-0 text-xs" />
        </span>
      ),
    },
    {
      key: "job",
      header: t("jobs.col.job"),
      cell: (j) => (
        <div className="flex min-w-0 items-center gap-2">
          <button
            onClick={() => output(j) && openJobOutput(j.jobId, j.hostId)}
            disabled={!output(j)}
            title={`${jobTitle(j)}\n${j.jobId}${nciOn && j.remoteId ? `\n${j.remoteId}` : ""}${j.cwd ? `\n${j.cwd}` : ""}`}
            className={`press min-w-0 truncate rounded-sm text-left enabled:hover:underline disabled:cursor-default ${j.command || jobTitle(j) === j.remoteId ? "font-mono text-xs" : ""}`}
          >
            {jobTitle(j)}
          </button>
          {waitersShown && <JobWaiters job={j} hostId={j.hostId} available={waitersOf(j.hostId)} inline />}
          {j.command && j.actionId && <span className="min-w-0 shrink truncate text-xs text-subtle">{j.actionId}</span>}
          {nciOn && <ExternalTags job={j} />}
        </div>
      ),
    },
    {
      key: "agent",
      header: t("jobs.col.agent"),
      width: "7rem",
      narrow: "second",
      cell: (j) => {
        const w = who(j.hostId, j.sessionId, j.agentName);
        return (
          <button onClick={() => openHostAgent(j.hostId, j.sessionId)} className="press flex min-w-0 items-center gap-1 rounded-sm text-xs text-muted hover:text-foreground">
            <Avatar name={w.name} avatar={w.avatar} seed={j.sessionId} size={16} />
            <span className="truncate">{w.name}</span>
          </button>
        );
      },
    },
    { key: "started", header: t("jobs.col.started"), width: "5rem", narrow: "second", cell: (j) => <Started at={j.createdAt} /> },
    {
      key: "time",
      header: t(scope === "done" ? "jobs.col.duration" : "jobs.col.elapsed"),
      width: "3.75rem",
      align: "right",
      narrow: "second",
      cell: (j) => <Time job={j} />,
      secondCell: (j) => <span className="inline-flex gap-1">{t(scope === "done" ? "jobs.col.duration" : "jobs.col.elapsed")}<Time job={j} /></span>,
    },
    {
      key: "exit",
      header: t("jobs.col.exit"),
      width: "3.5rem",
      align: "right",
      narrow: "second",
      cell: (j) => (j.exitCode != null ? <span className={`font-mono text-caption/[inherit] ${j.exitCode === 0 ? "text-subtle" : "text-danger"}`}>{j.exitCode}</span> : null),
      secondCell: (j) => (j.exitCode != null ? <span className="inline-flex gap-1">{t("jobs.col.exit")}<span className={`font-mono ${j.exitCode === 0 ? "" : "text-danger"}`}>{j.exitCode}</span></span> : null),
    },
    {
      key: "menu",
      header: "",
      width: "2rem",
      cell: (j) => (
        <RowMoreButton label={t("jobs.more")} onOpen={(e) => openMenuFrom(e.currentTarget, menu(j))} />
      ),
    },
  ];
  const shown = scope === "done" ? columns : columns.filter((c) => c.key !== "exit");

  return (
    <>
      <PageToolbar fixed>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("jobs.search")} className="mr-auto w-48 rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:border-accent" />
        <SearchableSelect value={agent} label={t("delegations.allAgents")} width="w-48" options={agentOptions} placeholder={pickerLabels.search} emptyLabel={pickerLabels.empty} hiddenNote={pickerLabels.hiddenNote} onChange={setAgent} />
        <Segmented<Scope> value={scope} onChange={setScope} options={(target ? ["all" as const, ...SCOPES] : SCOPES).map((s) => ({ value: s, label: `${t(`jobs.scope.${s}` as MessageKey)} ${count(s)}` }))} />
      </PageToolbar>
      {counted.length > 0 && (
        <p className="mb-1 flex flex-wrap items-center gap-x-3 px-1 text-xs text-muted" data-jobs-totals="">
          <span title={t("jobs.totals.hint")}>{t("jobs.totals", { running: totals.running, queued: totals.queued })}</span>
          {counted.length < served.length && <span className="text-subtle">{t("jobs.totals.partial")}</span>}
          {keepLimit !== null && !full.length && <span className="text-subtle" title={t("jobs.retention.hint")} data-jobs-retention="">{t("jobs.retention", { limit: keepLimit })}</span>}
        </p>
      )}
      {full.map((r) => (
        <p key={r.hostId} className="mb-1 flex items-center gap-1.5 px-1 text-xs text-warn-text" title={t("jobs.retention.hint")} data-jobs-retention-full="">
          {hosts.multi && hosts.look(r.hostId) && <HostMark host={hosts.look(r.hostId)!} />}
          {t("jobs.retention.full", { records: r.records, limit: r.limit })}
        </p>
      ))}
      {maintenance.map((m) => (
        <p key={m.hostId} className={`mb-1 flex items-center gap-1.5 px-1 text-xs ${m.state === "needsAttention" ? "text-warn-text" : "text-muted"}`} title={t("jobs.maintenance.versions", { running: m.runningVersion ?? "—", selected: m.selectedVersion ?? "—" })} data-jobs-maintenance={m.state}>
          {hosts.multi && hosts.look(m.hostId) && <HostMark host={hosts.look(m.hostId)!} />}
          {t(m.state === "waiting" || m.state === "handoffRequired" || m.state === "needsAttention" ? `jobs.maintenance.${m.state}` : "jobs.maintenance.other", { version: m.selectedVersion ?? "", state: m.state })}
        </p>
      ))}
      {nciOn && focusServed && external(hosts.focus) && <NciCheckLine key={hosts.focus} />}
      {hosts.multi && <MissingHosts hosts={hosts.missing} />}
      {q && searchHosts.map(({ hostId, mode }) => {
        const page = search.pages.get(hostId);
        if (!page) return null;
        const n = Object.keys(loadedFor(hostId)).length;
        const hint = page.error ? t("jobs.unavailableDetail", { error: page.error })
          : page.local ? t("jobs.searchLocal", { n })
          : mode === "ids" ? t("jobs.searchIds", { n }) : null;
        return hint && <p key={hostId} className="mb-1 flex items-center gap-1.5 px-1 text-xs text-muted">
          {hosts.multi && hosts.look(hostId) && <HostMark host={hosts.look(hostId)!} />}
          {hint}
        </p>;
      })}
      {listError && !searchFailed && <p className="py-2 text-sm text-subtle">{t("jobs.unavailableDetail", { error: listError.message || listError.code })}</p>}
      {(search.pending || (!q && !listError && !loaded)) && <p className="text-sm text-subtle">{t("delegations.loading")}</p>}
      {!listError && !searchFailed && !search.pending && (loaded || search.pages.size > 0) && rows.length === 0 &&
        <p className="py-2 text-sm text-subtle">{q || agent || (scope === "done" && nextCursor)
          ? t("jobs.noMatches") : t(`jobs.none.${scope}` as MessageKey)}</p>}
      {rows.length > 0 && (
        // Never sideways (owner 2026-12-03): where 作业 would get less than 12rem, 提交者 / 开始 / 用时 / 退出码 go under it.
        <div className="min-w-0" data-jobs-table="">
          <DataTable columns={shown} groups={groups} rowKey={(j) => j.key} foldPrefix="jobs" fit={12} onRowContextMenu={(e, j) => contextMenu(() => menu(j))(e)} />
        </div>
      )}
      {q && !search.pending && (search.hasMore || searchFailed) && (
        <button onClick={search.more} className="press mt-2 rounded-sm px-2 text-xs text-accent hover:underline">
          {t(searchFailed ? "jobs.searchRetry" : "jobs.searchMore")}
        </button>
      )}
      {(!q || localSearch) && focusServed && activeCursor && scope !== "done" && (
        <button onClick={() => void refreshActiveJobs(true)} className="press mt-2 rounded-sm px-2 text-xs text-accent hover:underline" data-jobs-active-more="">
          {t("jobs.loadMoreActive")}
        </button>
      )}
      {(!q || localSearch) && focusServed && nextCursor && (scope === "done" || scope === "all") && (
        <button onClick={() => void refreshAllJobs(true)} disabled={loading} aria-busy={loading || undefined} className="press mt-2 rounded-sm px-2 text-xs text-accent enabled:hover:underline disabled:cursor-default disabled:opacity-50">
          {loading ? t("delegations.loading") : t("jobs.loadMore")}
        </button>
      )}
      {!anyOps && loaded && <p className="mt-4 px-2 text-caption/[inherit] text-subtle">{t("jobs.listOnlyHint")}</p>}
      {marking && <MarkExternalDialog job={marking} hostId={marking.hostId} onClose={() => setMarking(null)} />}
    </>
  );
}

/** The 作业 page `jobs.page` (params `agent` / `scope` preset the filters: the capsule's 查看全部; `q` the search: a
 *  job-completion row opens its job by id). A job tool link supplies an exact job and its host. */
export function JobsPage({ params }: { params: PageParams }) {
  const agent = params.agent;
  const { hostId, jobId } = params;
  const target = useMemo(() => hostId && isJobId(jobId) ? { hostId, jobId } : undefined, [hostId, jobId]);
  useArchivedAgents(target?.hostId);
  const scope = params.scope === "active" || params.scope === "queued" || params.scope === "done" ? params.scope : undefined;
  return (
    <PageBody width="wide">
      <JobList key={target && hostKey(target.hostId, target.jobId)} preset={agent} presetHost={hostId}
        presetScope={target ? "all" : scope} presetQuery={target?.jobId ?? params.q} target={target} />
    </PageBody>
  );
}
