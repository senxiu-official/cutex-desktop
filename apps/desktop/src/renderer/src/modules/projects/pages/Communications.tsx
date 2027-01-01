import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PageToolbar } from "../../../components/Page";
import type { SessionResource } from "@cutex-desktop/protocol";
import { Icon } from "@cutex-desktop/ui-icons";
import { apiFor } from "../../../bridge";
import { EntitySelect } from "../../../components/EntitySelect";
import { Select } from "../../../components/settings/Form";
import { useI18n } from "../../../i18n";
import { captureHostAction, onHostReset } from "../../../lib/hostSwitch";
import { hasProjectComms } from "../../../lib/projectPages";
import { useTargetFeatures, useTargetSidebar } from "../../../lib/targetHost";
import { CommunicationRow } from "../comms/CommunicationRow";
import { matches, type Assignment, type KindFilter } from "../comms/model";
import { COMMUNICATION_BATCH as batch, CommunicationReader, type CommunicationWindow } from "../comms/reader";
import type { ProjectPageProps } from "./types";

export function CommunicationsPage({ projectId, project, hostId, focus }: ProjectPageProps) {
  const sidebar = useTargetSidebar();
  const features = useTargetFeatures();
  const [generation, reset] = useState(0);
  useEffect(() => onHostReset(id => { if (id === hostId) reset(n => n + 1); }), [hostId]);
  if (!sidebar || !hasProjectComms(hostId, features)) return null;
  const members = new Map(sidebar.active.filter(s => sidebar.hostRows[s.cutexSessionId]?.projectId === projectId &&
    s.lifecycle !== "retired").map(s => [s.cutexSessionId, s]));
  // Roster or connection changes invalidate cursors. A heartbeat or rename alone does not.
  const key = JSON.stringify([hostId, projectId, focus, generation, [...members.keys()].sort(), [...features].sort()]);
  return <Timeline key={key} host={hostId} project={projectId} members={members} features={features}
    director={project.director_cutex_session_id ?? ""} initial={focus ?? ""} />;
}

const typeLabels = {
  all: "projects.comms.all", tasks: "projects.comms.tasks", note: "projects.comms.note",
  wake: "projects.comms.wake", agenda: "projects.comms.agenda",
} as const;
type Position = { kind: "latest" } | { kind: "jump"; id: string } | { kind: "retain"; id: string; offset: number };

function Timeline({ host, project, director, members, initial, features }: {
  host: string; project: string; director: string; members: ReadonlyMap<string, SessionResource>;
  initial: string; features: ReadonlySet<string>;
}) {
  const { locale, t } = useI18n();
  const [member, setMember] = useState(members.has(initial) ? initial : "");
  const [filter, setFilter] = useState<KindFilter>("all");
  const [task, setTask] = useState("");
  const [limit, setLimit] = useState(batch);
  const [window, setWindow] = useState<CommunicationWindow>();
  const [busy, setBusy] = useState(true);
  const [above, setAbove] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const wantOlder = useRef(false);
  const previousTop = useRef(0);
  const position = useRef<Position | null>({ kind: "latest" });
  const active = useRef<{ reader: CommunicationReader; valid(): boolean; busy: boolean } | null>(null);
  // A late page can insert rows above OR below the viewport. Restore the actual
  // visible row, not the height delta. At the live edge keep the newest item in view.
  function remember(stickToLatest: boolean) {
    const el = viewport.current;
    if (!el || position.current) return;
    if (stickToLatest && el.scrollHeight - el.scrollTop - el.clientHeight < 4) {
      position.current = { kind: "latest" };
      return;
    }
    const top = el.getBoundingClientRect().top;
    for (const node of el.querySelectorAll<HTMLElement>("[data-communication]")) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > top) {
        position.current = { kind: "retain", id: node.dataset.communication!, offset: rect.top - top };
        return;
      }
    }
  }

  function load(cutoff?: number) {
    const run = active.current;
    if (!run || run.busy || !run.valid()) return;
    const first = cutoff === undefined;
    run.busy = true;
    setBusy(true);
    function show(next: CommunicationWindow) {
      if (!run?.valid()) return;
      remember(first);
      if (first && position.current?.kind === "retain") {
        const id = position.current.id;
        const visible = next.rows.filter(row => matches(row, member, filter, task));
        const index = visible.findIndex(row => row.id === id);
        if (index >= 0) setLimit(n => Math.max(n, visible.length - index));
      }
      setWindow(next);
    }
    void run.reader.read(run.valid, cutoff, first ? show : undefined).then(next => {
      if (!run.valid()) return;
      run.busy = false;
      show(next);
      if (!first) setLimit(n => n + batch);
      setBusy(false);
    });
  }

  function refresh() {
    const current = captureHostAction(host);
    const priority = member || director;
    const ids = new Set(members.has(priority) ? [priority, ...members.keys()] : members.keys());
    const reader = new CommunicationReader(apiFor(host), project, ids, features);
    active.current = { reader, valid: () => active.current?.reader === reader && current(), busy: false };
    position.current = { kind: "latest" };
    wantOlder.current = false;
    setTask("");
    setLimit(batch);
    setWindow(undefined);
    load();
  }

  useEffect(() => {
    refresh();
    return () => { active.current = null; };
  }, []); // Parent key owns connection, visibility and roster lifetime.

  const clock = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), [locale]);
  const day = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }), [locale]);
  const rows = useMemo(() => {
    if (!window) return [];
    return window.rows.filter(row => matches(row, member, filter, task));
  }, [window, member, filter, task]);
  const start = Math.max(0, rows.length - limit);
  const earlier = start > 0 || window?.earlier != null;
  const { openTasks, options } = useMemo(() => {
    const openTasks = new Set<string>();
    const options = [{ value: "", label: t("projects.comms.allTasks") }];
    for (const a of window?.assignments.values() ?? []) {
      if (!a.ask.closed) openTasks.add(a.to);
      if (!member || a.from === member || a.to === member) options.push({ value: a.ask.askId, label: a.text });
    }
    return { openTasks, options };
  }, [member, window, t]);

  useLayoutEffect(() => {
    const el = viewport.current;
    const pos = position.current;
    if (!el || !pos || !window) return;
    position.current = null;
    if (pos.kind === "latest") el.scrollTop = el.scrollHeight;
    else {
      const target = Array.from(el.querySelectorAll<HTMLElement>("[data-communication]")).find(node => node.dataset.communication === pos.id);
      if (pos.kind === "retain") {
        if (target) el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - pos.offset;
      } else if (target) {
        // scrollIntoView would also scroll the Shelf and displace its header.
        const rect = target.getBoundingClientRect();
        el.scrollTop += rect.top - el.getBoundingClientRect().top - (el.clientHeight - rect.height) / 2;
        target.focus({ preventScroll: true });
      }
    }
    previousTop.current = el.scrollTop;
    setAbove(el.scrollHeight - el.scrollTop - el.clientHeight > 100);
  }, [window, rows, start]);

  function older() {
    if (busy) { wantOlder.current = true; return; }
    if (!window || !earlier) return;
    const cutoff = rows[rows.length - limit - batch]?.at ?? -Infinity;
    if (window.earlier !== null && window.earlier >= cutoff) load(cutoff);
    else {
      remember(false);
      setLimit(n => n + batch);
    }
  }

  useEffect(() => {
    if (!busy && wantOlder.current) {
      wantOlder.current = false;
      if ((viewport.current?.scrollTop ?? 0) < 72) older();
    }
  }, [busy]);

  function select(next: string, kind: KindFilter, askId: string) {
    position.current = { kind: "latest" };
    wantOlder.current = false;
    setLimit(batch);
    setMember(next);
    setFilter(kind);
    setTask(askId);
  }

  function jump(a: Assignment) {
    if (!window) return;
    position.current = { kind: "jump", id: a.id };
    if (member && member !== a.from && member !== a.to) setMember("");
    // A reply to an old delegation must not fetch every member's intervening history.
    // Show its already-loaded original in the delegation filter instead.
    if (!rows.slice(start).some(row => row.id === a.id)) {
      setTask(a.ask.askId);
      setLimit(batch);
    }
    setWindow({ ...window });
  }

  const people = [{ value: "", label: t("projects.comms.allMembers") }, ...Array.from(members, ([id, s]) =>
    ({ value: id, label: s.displayName, entity: { kind: "agent" as const, id, name: s.displayName } }))];
  const count = t("projects.comms.count", { n: rows.length - start });
  const refreshLabel = t("projects.comms.refresh");
  return <>
    <PageToolbar align="start">
      <EntitySelect label={t("projects.comms.member")} width="w-36 max-w-full" options={people} value={member} onChange={id => select(id, "all", "")} />
      <Select<KindFilter> label={t("projects.comms.type")} width="w-32 max-w-full" value={filter} onChange={k => select(member, k, "")}
        options={(Object.keys(typeLabels) as KindFilter[]).map(value => ({ value, label: t(typeLabels[value]) }))} />
      {options.length > 1 && (filter === "all" || filter === "tasks") &&
        <EntitySelect label={t("projects.comms.task")} width="w-40 max-w-full" options={options} value={task} onChange={id => select(member, filter, id)} />}
      <div className="ml-auto flex items-center gap-2 text-xs text-muted">
        <span tabIndex={0} data-tip={t("projects.comms.scope")} className="inline-flex items-center gap-1">{count}<Icon name="info" size="xs" /></span>
        <button className="rounded-md p-1.5 hover:bg-surface-2 hover:text-foreground" data-tip={refreshLabel} aria-label={refreshLabel} onClick={refresh}>
          <Icon name="refresh" size="sm" />
        </button>
      </div>
    </PageToolbar>
    {!!window?.issues.length && <div role="status" className="-mt-2 mb-2 text-xs text-warn wrap-anywhere">{t("projects.comms.partial", { error: window.issues.join(" · ") })}</div>}
    {window?.truncated && <div className="-mt-2 mb-2 text-xs text-muted">{t("projects.comms.limit")}</div>}
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={viewport} role="region" aria-label={t("projects.page.communications")} aria-busy={busy}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-5 [overflow-anchor:none]" onScroll={e => {
          const el = e.currentTarget;
          const up = el.scrollTop < previousTop.current;
          previousTop.current = el.scrollTop;
          setAbove(el.scrollHeight - el.scrollTop - el.clientHeight > 100);
          if (up && el.scrollTop < 72) older();
        }}>
        <div className="flex min-w-0 flex-col gap-3">
          {(earlier || busy) && <div className="flex min-h-6 items-center justify-center text-xs text-muted">
            {busy ? <span role="status">{t("projects.comms.loading")}</span> :
              <button className="rounded-md px-2 py-1 hover:bg-surface-2 hover:text-foreground" onClick={older}>{t("projects.comms.older")}</button>}
          </div>}
          {!rows.length && !busy && <div className="py-8 text-center text-sm text-muted">{t("projects.comms.empty")}</div>}
          {window && rows.slice(start).map((row, i) => <div key={row.id} tabIndex={-1} data-communication={row.id} className="min-w-0 rounded-md focus:ring-1 focus:ring-accent focus:outline-none">
            {(!i || day.format(row.at) !== day.format(rows[start + i - 1]!.at)) &&
              <div className="mb-3 text-center text-xs text-muted">{day.format(row.at)}</div>}
            <CommunicationRow row={row} host={host} members={members} openTasks={openTasks} assignments={window.assignments}
              anchor={member || director} clock={clock} onMember={id => select(id, "all", "")} jump={jump} />
          </div>)}
        </div>
      </div>
      {above && <button onClick={() => { const el = viewport.current; if (el) el.scrollTop = el.scrollHeight; }}
        className="absolute right-4 bottom-3 inline-flex items-center gap-1 rounded-full border border-border bg-background px-3 py-1 text-xs shadow-sm hover:bg-surface-2">
        <Icon name="expand" size="xs" />{t("projects.comms.latest")}</button>}
    </div>
  </>;
}
