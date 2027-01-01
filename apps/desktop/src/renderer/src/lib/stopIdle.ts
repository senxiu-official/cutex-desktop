// Stop idle agents (design 031, cutex `stop-idle-agents`; 下线空闲的智能体): cutex decides which online agents
// may be taken offline; the desktop shows its verdicts in one dialog (components/StopIdleDialog) for any scope
// (所有项目 / a project / 独立), sends the owner's choice, and can bring them back online (撤销). The idle time only
// pre-ticks (owner 2026-10-25): the listing and the stop ask cutex with 0, so the owner may tick any agent that
// is not blocked. The only desktop-side rule is the device-local sidebar pin: a pinned agent is not ticked by default.
import type { ReactNode } from "react";
import { create } from "zustand";
import { BLOCKING_REASONS, STOP_IDLE_FEATURE, type IdleAgent, type IdleReason, type StopIdleItemResult, type StopIdleMode } from "../../../shared/stopIdle";
import { translate, type MessageKey } from "../i18n";
import type { MenuEntry } from "./contextMenu";
import { isOwnerFeatures } from "../../../shared/users";
import { featuresOf, hostApi, pinnedOn, sidebarOf, useApp } from "../store";
import { parseHostKey } from "./hostKeys";
import { INDEPENDENT_GROUP } from "./agentList";
import { beginOperation, trackedOperationItem, updateOperationItem } from "./backgroundOperations";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** The direct click: idle 30 minutes or longer. */
export const DEFAULT_IDLE_SECS = 30 * 60;
/** The dialog's preset thresholds (0 = 全部, whatever the idle time; the owner can also type their own). */
export const IDLE_PRESETS = [0, 30 * 60, 60 * 60, 3 * 60 * 60, 24 * 60 * 60] as const;

export interface StopIdleScope {
  hostId: string;
  /** Only this project's agents (cutex filter). */
  projectId?: string;
  /** Only agents without a project (the sidebar's 独立智能体). */
  independent?: boolean;
  /** A sidebar folder's projects on this host (null = the host's independent agents); `folder` is its name. */
  folder?: string;
  projects?: readonly (string | null)[];
  /** The scope's name (host, project or 独立). */
  label: string;
}

export type StopIdlePhase = "loading" | "review" | "stopping" | "done" | "error";

/** One row as shown: cutex's verdict, plus the device-local pin as a caution. */
export interface IdleRow extends IdleAgent {
  /** Ticked by default when idle long enough (`preTicked`): stoppable, not a caution. */
  preselect: boolean;
  /** Can be ticked at all. */
  selectable: boolean;
}

interface StopIdleState {
  open: boolean;
  scope: StopIdleScope | null;
  /** The scopes the entry offered (本项目 / its folder on each host / the host): first in the scope dropdown. */
  offered: StopIdleScope[];
  /** Showing the last listing of this scope while cutex is asked again (owner 2026-12-16: never wait on a load to act). */
  refreshing: boolean;
  /** Asking again failed: the rows shown are the last listing. */
  refreshError: string | null;
  /** The idle time that pre-ticks (0 = every stoppable agent); never filters. */
  minIdleSecs: number;
  phase: StopIdlePhase;
  rows: IdleRow[];
  selected: ReadonlySet<string>;
  /** Rows the owner ticked / unticked by hand: a new idle time or scope keeps them (按阈值重选 clears). */
  touched: ReadonlyMap<string, boolean>;
  mode: StopIdleMode;
  results: StopIdleItemResult[];
  error: string | null;
  /** 撤销 ran: how many came back online (null = not yet). */
  undone: number | null;
  /** 撤销 is running. */
  undoing: boolean;
}

const initial: StopIdleState = {
  open: false, scope: null, offered: [], refreshing: false, refreshError: null, minIdleSecs: DEFAULT_IDLE_SECS, phase: "loading", rows: [], selected: new Set(), touched: new Map(), mode: "wakeable", results: [], error: null, undone: null, undoing: false,
};

export const useStopIdle = create<StopIdleState>(() => initial);

/** Never stopped from the desktop, whatever cutex says (owner 2026-10-24): the project's Director, and an agent waiting for the results of its own delegations. */
export const NEVER_STOP: ReadonlySet<IdleReason> = new Set<IdleReason>(["director", "awaitingDelegations"]);

/** The rows for `agents` in `scope`: pinned stoppable agents become a caution (not ticked); the Director and agents awaiting their delegations are blocked. */
export function idleRows(agents: readonly IdleAgent[], scope: Pick<StopIdleScope, "projectId" | "independent" | "projects">, pinned: ReadonlySet<string>): IdleRow[] {
  const order = { stoppable: 0, caution: 1, blocked: 2 } as const;
  return agents
    .filter((agent) => (!scope.projectId || agent.projectId === scope.projectId) && (!scope.independent || agent.projectId === null) && (!scope.projects || scope.projects.includes(agent.projectId)))
    .map((agent) => {
      const never = agent.reasons.some((reason) => NEVER_STOP.has(reason));
      const pin = !never && agent.verdict === "stoppable" && pinned.has(agent.cutexSessionId);
      const verdict = never ? ("blocked" as const) : pin ? ("caution" as const) : agent.verdict;
      const reasons: IdleReason[] = pin ? ["pinned", ...agent.reasons] : agent.reasons;
      return { ...agent, verdict, reasons, preselect: verdict === "stoppable", selectable: verdict !== "blocked" };
    })
    .sort((a, b) => order[a.verdict] - order[b.verdict] || (b.idleSecs ?? 0) - (a.idleSecs ?? 0));
}

/** Ticked by default at `minIdleSecs`: stoppable and idle that long (0: every stoppable one, unknown idle time too). */
export function preTicked(row: Pick<IdleRow, "preselect" | "idleSecs">, minIdleSecs: number): boolean {
  return row.preselect && (minIdleSecs === 0 || (row.idleSecs !== null && row.idleSecs >= minIdleSecs));
}

/** The ticks: the owner's own where they ticked by hand, else the idle time's. */
export function tickedRows(rows: readonly IdleRow[], minIdleSecs: number, touched: ReadonlyMap<string, boolean>): Set<string> {
  return new Set(rows.filter((row) => row.selectable && (touched.get(row.cutexSessionId) ?? preTicked(row, minIdleSecs))).map((row) => row.cutexSessionId));
}

/** Blocking reasons first (cutex already orders them; the pin is a caution). */
export const blockingReasons = (row: Pick<IdleAgent, "reasons">): IdleReason[] => row.reasons.filter((reason) => BLOCKING_REASONS.has(reason) || NEVER_STOP.has(reason));

let loadSeq = 0;

/**
 * Which project each listed agent is in. cutex (through r337) leaves `projectId` off active sessions, so its listing
 * says null for every agent and its `projectId` filter matches none (owner 2026-12-18: a project showed 0 agents).
 * The host's own membership (the sidebar's `/v2/host/sessions` rows) decides where it has the agent; otherwise the
 * listing's value stands.
 */
export function withProjects(agents: readonly IdleAgent[], hostRows: Readonly<Record<string, { projectId?: string | null }>> | null | undefined): IdleAgent[] {
  return agents.map((agent) => {
    const row = hostRows?.[agent.cutexSessionId];
    return row && row.projectId !== undefined ? { ...agent, projectId: row.projectId ?? null } : agent;
  });
}

/** The last listing of each host (this window's life): shown at once while cutex is asked again. The whole host is
 *  always asked (cutex's project filter cannot be relied on, see withProjects); the scope is applied here. */
const listings = new Map<string, readonly IdleAgent[]>();
const listingKey = (scope: StopIdleScope) => `${scope.hostId}|*`;

/** Forget the remembered listings (tests). */
export function clearIdleListings(): void {
  listings.clear();
}

/** The scope's rows from the last listing, or null (never listed). */
function cachedRows(scope: StopIdleScope): IdleRow[] | null {
  const agents = listings.get(listingKey(scope));
  return agents ? idleRows(withProjects(agents, sidebarOf(useApp.getState(), scope.hostId)?.hostRows), scope, pinnedOn(scope.hostId)) : null;
}

/** Show `scope`: its last listing at once (if any) while cutex is asked again, else the loading state. */
function show(scope: StopIdleScope): void {
  const rows = cachedRows(scope);
  useStopIdle.setState((s) =>
    rows
      ? { scope, phase: "review", rows, selected: tickedRows(rows, s.minIdleSecs, s.touched), error: null, refreshing: true, refreshError: null }
      : { scope, phase: "loading", rows: [], selected: new Set(), error: null, refreshing: false, refreshError: null },
  );
  void load(scope);
}

/**
 * Open the dialog for `scope` at once (owner 2026-12-16: a menu entry never waits on a load; the window shows it),
 * pre-ticking agents idle at least `minIdleSecs` (0 = all). cutex lists every online agent of the scope (asked with 0).
 * `offered`: the entry's other scopes (its folder, the host), first in the scope dropdown.
 */
export function openStopIdle(scope: StopIdleScope, minIdleSecs = DEFAULT_IDLE_SECS, offered: readonly StopIdleScope[] = []): void {
  const prev = useStopIdle.getState();
  useStopIdle.setState({ ...initial, open: true, minIdleSecs, mode: prev.mode, offered: [...offered] });
  show(scope);
}

async function load(scope: StopIdleScope): Promise<void> {
  const seq = ++loadSeq;
  try {
    const listing = await hostApi(scope.hostId).idleRuntimes({ minIdleSecs: 0 });
    if (seq !== loadSeq) return;
    if (!listing) throw new Error("unsupported");
    listings.set(listingKey(scope), listing.agents);
    const rows = idleRows(withProjects(listing.agents, sidebarOf(useApp.getState(), scope.hostId)?.hostRows), scope, pinnedOn(scope.hostId));
    const { minIdleSecs, touched, phase } = useStopIdle.getState();
    // Stopping (or done) on the last listing: the new one is only remembered.
    if (phase !== "review" && phase !== "loading") return;
    useStopIdle.setState({ phase: "review", rows, selected: tickedRows(rows, minIdleSecs, touched), refreshing: false, refreshError: null });
  } catch (error) {
    if (seq !== loadSeq) return;
    const message = error instanceof Error ? error.message : String(error);
    // With the last listing shown, keep it (still usable: cutex checks each agent again when stopping).
    if (useStopIdle.getState().refreshing) useStopIdle.setState({ refreshing: false, refreshError: message });
    else useStopIdle.setState({ phase: "error", error: message });
  }
}

/** 重试: ask cutex again for the open scope (after a failed listing or a failed update). */
export function retryStopIdle(): void {
  const s = useStopIdle.getState();
  if (!s.open || !s.scope || s.phase === "stopping" || s.phase === "done") return;
  if (s.phase === "review") useStopIdle.setState({ refreshing: true, refreshError: null });
  else useStopIdle.setState({ phase: "loading", error: null });
  void load(s.scope);
}

/** The scopes the dialog offers on `hostId`: 所有项目, each project, 独立 (the dialog's scope dropdown). */
export function stopIdleScopes(hostId: string, projects: readonly { project_id: string; presentation: { display_name: string } }[], t: T): StopIdleScope[] {
  return [
    { hostId, label: t("stopIdle.scope.all") },
    ...projects.map((p) => ({ hostId, projectId: p.project_id, label: p.presentation.display_name || p.project_id })),
    { hostId, independent: true, label: t("stopIdle.scope.independent") },
  ];
}

/** The same key for a scope (the dropdown's value; a folder's per host). */
export const scopeKey = (scope: Pick<StopIdleScope, "projectId" | "independent" | "folder" | "hostId">): string =>
  scope.folder !== undefined ? `f:${scope.hostId}:${scope.folder}` : scope.projectId ? `p:${scope.projectId}` : scope.independent ? "independent" : "all";

/** The host's name (the dialog title). */
export function hostLabel(hostId: string): string {
  return useApp.getState().hosts?.hosts.find((h) => h.id === hostId)?.label ?? hostId;
}

/** Another scope in the open dialog: a new listing; the idle time, the mode and the owner's own ticks stay. */
export function setStopIdleScope(scope: StopIdleScope): void {
  const s = useStopIdle.getState();
  if (!s.open || (s.scope && s.scope.hostId === scope.hostId && scopeKey(s.scope) === scopeKey(scope))) return;
  show(scope);
}

/** A new idle time: it re-ticks the rows the owner has not ticked by hand (no new listing). */
export function setIdleThreshold(minIdleSecs: number): void {
  useStopIdle.setState((s) => ({ minIdleSecs, selected: tickedRows(s.rows, minIdleSecs, s.touched) }));
}

/** 按阈值重选: forget the owner's own ticks. */
export function resetIdleTicks(): void {
  useStopIdle.setState((s) => ({ touched: new Map(), selected: tickedRows(s.rows, s.minIdleSecs, new Map()) }));
}

/** Tick (or untick) `ids` by hand: 全选 / 全不选 / a project's box. */
export function setIdleTicks(ids: readonly string[], on: boolean): void {
  useStopIdle.setState((s) => {
    if (s.phase !== "review") return {};
    const touched = new Map(s.touched);
    for (const id of ids) if (s.rows.some((r) => r.cutexSessionId === id && r.selectable)) touched.set(id, on);
    return { touched, selected: tickedRows(s.rows, s.minIdleSecs, touched) };
  });
}

export function toggleIdleRow(id: string): void {
  useStopIdle.setState((s) => {
    const row = s.rows.find((r) => r.cutexSessionId === id);
    if (!row?.selectable || s.phase !== "review") return {};
    const touched = new Map(s.touched).set(id, !s.selected.has(id));
    return { touched, selected: tickedRows(s.rows, s.minIdleSecs, touched) };
  });
}

export function setStopIdleMode(mode: StopIdleMode): void {
  useStopIdle.setState({ mode });
}

export function closeStopIdle(): void {
  loadSeq++;
  useStopIdle.setState({ ...initial, mode: useStopIdle.getState().mode });
}

/** Take the ticked agents offline (cutex checks each again and skips one that started work; any idle time, the owner chose). */
export async function confirmStopIdle(): Promise<void> {
  const s = useStopIdle.getState();
  if (!s.scope || s.phase !== "review" || s.selected.size === 0) return;
  const ids = s.rows.map((row) => row.cutexSessionId).filter((id) => s.selected.has(id));
  useStopIdle.setState({ phase: "stopping" });
  try {
    const result = await trackedStopIdle(s.scope.hostId, ids, 0, s.mode, new Map(s.rows.map(row => [row.cutexSessionId, row.name ?? row.cutexSessionId])));
    useStopIdle.setState({ phase: "done", results: result.results });
  } catch (error) {
    useStopIdle.setState({ phase: "error", error: error instanceof Error ? error.message : String(error) });
  }
}

/** Mirror cutex's returned per-agent outcomes; do not decide eligibility here. */
async function trackedStopIdle(host: string, ids: readonly string[], minIdleSecs: number, mode: StopIdleMode, names = new Map<string,string>()) {
  const operationId = beginOperation(host, "operations.kind.stopIdle", ids.map(id => ({key:id, name:names.get(id) ?? sidebarOf(useApp.getState(),host)?.active.find(row => row.cutexSessionId===id)?.displayName ?? id})));
  for (const id of ids) updateOperationItem({operationId,key:id}, {state:"running"});
  try {
    const result = await hostApi(host).stopIdle({requestId:crypto.randomUUID(),sessionIds:[...ids],minIdleSecs,mode});
    // The last listings of this host no longer hold (the stopped ones are offline now): the next open asks first.
    for (const key of [...listings.keys()]) if (key.startsWith(`${host}|`)) listings.delete(key);
    for (const id of ids) {
      const item = result.results.find(row => row.cutexSessionId === id);
      updateOperationItem({operationId,key:id}, {
        state: !item ? "uncertain" : item.result === "failed" ? "failed" : item.result === "skipped" ? "skipped" : "done",
        detail: item?.error ?? item?.reasons?.map(reason => translate(`stopIdle.reason.${reason}` as MessageKey)).join(" · "),
        retry: item?.result === "failed" ? () => trackedStopIdle(host,[id],minIdleSecs,mode,names) : undefined,
      });
    }
    return result;
  } catch (error) {
    for (const id of ids) updateOperationItem({operationId,key:id}, {state:"uncertain",detail:error instanceof Error?error.message:String(error)});
    throw error;
  }
}

/** 撤销: bring the agents this run stopped back online (the owner's start, as the agent menu's 启动). */
export async function undoStopIdle(): Promise<void> {
  const s = useStopIdle.getState();
  if (!s.scope || s.phase !== "done" || s.undoing || s.undone !== null) return;
  useStopIdle.setState({ undoing: true });
  const back = await bringBack(s.scope.hostId, s.results.filter((r) => r.result === "stopped").map((r) => r.cutexSessionId));
  useStopIdle.setState({ undone: back, undoing: false });
}

/** Online again, each by the owner's start; how many made it (the agent row shows the rest's own state). */
async function bringBack(host: string, ids: readonly string[]): Promise<number> {
  const operationId = beginOperation(host, "operations.kind.undoStopIdle", ids.map(id => ({key:id, name: sidebarOf(useApp.getState(),host)?.active.find(row => row.cutexSessionId===id)?.displayName ?? id})));
  let back = 0;
  for (const id of ids) {
    try {
      await trackedOperationItem({operationId, key:id}, () => useApp.getState().sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, host));
      back++;
    } catch {
      // Counted by the caller.
    }
  }
  return back;
}

/** Whether `hostId` offers stop-idle and this connection may use it (the owner). */
export function stopIdleAvailable(hostId: string): boolean {
  const features = featuresOf(useApp.getState(), hostId);
  return features.has(STOP_IDLE_FEATURE) && isOwnerFeatures(features);
}

/** Preset chip label key (the dialog's 全部 / 30 分钟 / 1 小时 / 3 小时 / 1 天). */
export function presetKey(secs: number): MessageKey {
  return `stopIdle.preset.${secs === 0 ? "all" : secs === 1800 ? "30m" : secs === 3600 ? "1h" : secs === 10800 ? "3h" : "1d"}` as MessageKey;
}

/** A custom idle time as typed: `amount` of `unit` in seconds (0 = 全部; null: not a whole number ≥ 0). */
export function customIdleSecs(amount: string, unit: "m" | "h" | "d"): number | null {
  const text = amount.trim();
  const n = Number(text);
  if (!text || !Number.isInteger(n) || n < 0 || n > 99999) return null;
  return n * (unit === "m" ? 60 : unit === "h" ? 3600 : 86400);
}

// ── The menu entry (owner 2026-12-16: a plain item that opens the dialog at once; a menu never waits on a load) ──

/** How many each idle time would pre-tick: `rows` (stoppable) idle at least that long (0: all of them). */
export function idleCounts(rows: readonly Pick<IdleRow, "idleSecs">[], secsList: readonly number[] = IDLE_PRESETS): number[] {
  return secsList.map((secs) => rows.filter((row) => secs === 0 || (row.idleSecs !== null && row.idleSecs >= secs)).length);
}

/** Agents of one host a menu scope covers: some projects (null = an independent agent), or all (`projects` absent). */
export interface StopIdleTarget {
  hostId: string;
  projects?: ReadonlySet<string | null>;
}

/** One scope of the menu: 本项目 / 独立 / a folder / a host, with what it covers on each host. */
export interface StopIdleMenuScope {
  kind: "Project" | "Independent" | "Folder" | "Host";
  /** The project, folder or host name. */
  label: string;
  targets: StopIdleTarget[];
  /** The dialog's scope (single-host scopes; a folder gets one per host). */
  dialog?: StopIdleScope;
}

/** The dialog scopes of a menu scope: its own, or a folder's on each of its hosts (「文件夹 · X（主机）」 when on several). */
function dialogScopesOf(scope: StopIdleMenuScope, t: T): StopIdleScope[] {
  if (scope.dialog) return [scope.dialog];
  const several = scope.targets.length > 1;
  return scope.targets.map((target) => ({
    hostId: target.hostId,
    folder: scope.label,
    ...(target.projects ? { projects: [...target.projects] } : {}),
    label: several ? t("stopIdle.scopeFolderOn", { name: scope.label, host: hostLabel(target.hostId) }) : t("stopIdle.scopeFolder", { name: scope.label }),
  }));
}

/**
 * The menu entry (empty without the capability): 下线空闲的{{agent}} — a plain item that opens the dialog at once on
 * the first scope (本项目 / 独立 / the folder / the host); the dialog lists, shows the last listing while it asks
 * again, and offers 重试. The entry's other scopes (its folder on each host) stand first in the dialog's scope dropdown.
 */
export function stopIdleMenuEntries(scopes: StopIdleMenuScope | readonly StopIdleMenuScope[], t: T, icon?: ReactNode): MenuEntry[] {
  const usable = (Array.isArray(scopes) ? (scopes as readonly StopIdleMenuScope[]) : [scopes as StopIdleMenuScope])
    .map((scope) => ({ ...scope, targets: scope.targets.filter((target) => stopIdleAvailable(target.hostId)) }))
    .filter((scope) => scope.targets.length > 0);
  if (!usable.length) return [];
  const offered = usable.flatMap((scope) => dialogScopesOf(scope, t));
  return [{ label: t("stopIdle.menu"), icon, title: t("stopIdle.entryHint"), onSelect: () => openStopIdle(offered[0]!, DEFAULT_IDLE_SECS, offered) }];
}

/** A host's scope: every project on it. */
export function hostIdleScope(hostId: string, label: string): StopIdleMenuScope {
  return { kind: "Host", label, targets: [{ hostId }], dialog: { hostId, label } };
}

/** A project's (or the independent agents') scope on its host. */
export function projectIdleScope(hostId: string, projectId: string | null, label: string): StopIdleMenuScope {
  return projectId === null
    ? { kind: "Independent", label, targets: [{ hostId, projects: new Set([null]) }], dialog: { hostId, independent: true, label } }
    : { kind: "Project", label, targets: [{ hostId, projects: new Set([projectId]) }], dialog: { hostId, projectId, label } };
}

/** A folder's scope: its projects, grouped by their host (`members` are host keys; `__independent__` = that host's independent agents). */
export function folderIdleScope(name: string, members: readonly string[]): StopIdleMenuScope {
  const byHost = new Map<string, Set<string | null>>();
  for (const member of members) {
    const parsed = parseHostKey(member);
    if (!parsed) continue;
    const [hostId, id] = parsed;
    if (!byHost.has(hostId)) byHost.set(hostId, new Set());
    byHost.get(hostId)!.add(id === INDEPENDENT_GROUP ? null : id);
  }
  return { kind: "Folder", label: name, targets: [...byHost].map(([hostId, projects]) => ({ hostId, projects })) };
}

/** The focus host's entries for the sidebar's own menu (then a separator; none without the capability). */
export function hostStopIdleEntries(t: T, icon?: ReactNode): MenuEntry[] {
  const app = useApp.getState();
  const hostId = app.hosts?.active ?? "local";
  const label = app.hosts?.hosts.find((h) => h.id === hostId)?.label ?? hostId;
  const entries = stopIdleMenuEntries(hostIdleScope(hostId, label), t, icon);
  return entries.length ? [...entries, "separator"] : [];
}

/** Why 下线 cannot act now (review P1-7): no online agent here, none that can go offline now, or none ticked. */
export function stopIdleBlock(listed: number, blocked: number, chosen: number): "noneOnline" | "none" | "pickFirst" | null {
  if (chosen > 0) return null;
  if (listed === 0) return blocked > 0 ? "none" : "noneOnline";
  return "pickFirst";
}
