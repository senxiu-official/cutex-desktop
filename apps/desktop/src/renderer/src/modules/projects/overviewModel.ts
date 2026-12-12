// 项目 › 概览 v2 (owner 2026-11-26): what each block shows, from data the host already gives (sidebar rows, delegations,
// services, project memory). Pure functions; pages/OverviewPage.tsx draws them.
import type { AskSummary, ProjectMemoryView, ServiceView } from "../../../../shared/ipc";
import type { AgentRow } from "../../lib/sidebar";

/**
 * How many rows each list shows (owner 2026-12-03, 「明明没占满能不能智能一点」): the page fills its height. Every list
 * (需要你, 进行中, 最近完成, 最新成果, 成员's working ones) starts at FILL_MIN; the room left in its column goes, a row at
 * a time, to the list with the most rows still hidden, up to FILL_MAX; the rest stays 「还有 N 个」. Before the page is
 * measured (and where nothing is laid out) a list shows FILL_DEFAULT.
 */
export const FILL_MIN = 3;
export const FILL_MAX = 10;
export const FILL_DEFAULT = 4;
export const MEMORY_SHOWN = 3;

/** One list of a column: its rows, a row's height and its 「还有 N 个」 line's (gone when every row shows, unless
 *  `footerAlways`: the list draws a line even then — more than it can list, or a count of something else). */
export interface FillList {
  key: string;
  total: number;
  rowPx: number;
  footerPx: number;
  footerAlways?: boolean;
}

/** A list's first rows: FILL_MIN, or all of them. */
export const fillStart = (total: number): number => Math.min(total, FILL_MIN);

/** Height of a list's rows and its footer at `n` rows. */
export const fillHeight = (l: FillList, n: number): number => n * l.rowPx + (n < l.total || l.footerAlways ? l.footerPx : 0);

/**
 * Rows per list for `spare` px beyond every list's start (fillStart): one row at a time to the list with the most rows
 * still hidden (the earlier list on a tie), while it fits and the list is under FILL_MAX.
 */
export function fillCounts(lists: readonly FillList[], spare: number): Record<string, number> {
  const n: Record<string, number> = Object.fromEntries(lists.map((l) => [l.key, fillStart(l.total)]));
  for (;;) {
    let best: FillList | null = null;
    let bestCost = 0;
    for (const l of lists) {
      const c = n[l.key]!;
      if (c >= Math.min(l.total, FILL_MAX)) continue;
      const cost = fillHeight(l, c + 1) - fillHeight(l, c);
      if (cost > spare) continue;
      if (!best || l.total - c > best.total - n[best.key]!) { best = l; bestCost = cost; }
    }
    if (!best) return n;
    spare -= bestCost;
    n[best.key]! += 1;
  }
}

/** The overview's two-column layout needs this much room (rem); narrower (a side pane, a portrait screen) is one column. */
export const OVERVIEW_WIDE_REM = 44;

/** Working members (running, or waiting for the owner) other than the Director, the first `max`, and how many more. */
export function busyMembers(online: readonly AgentRow[], directorId: string | null, max = FILL_DEFAULT): { shown: AgentRow[]; more: number; total: number } {
  const busy = online.filter((r) => r.id !== directorId && (r.status === "running" || r.status === "needsInput"));
  return { shown: busy.slice(0, max), more: Math.max(0, busy.length - max), total: busy.length };
}

export type ClosedKind = "done" | "failed" | "stopped";

/** How a closed delegation ended, as the board reads it (shared/boardModel). */
export function closedKind(d: Pick<AskSummary, "execution" | "closed">): ClosedKind {
  if (d.execution === "failed") return "failed";
  return d.closed === "completed" || d.closed === "accepted" ? "done" : "stopped";
}

const closedMs = (d: AskSummary): number => Date.parse(d.closedAt ?? d.updatedAt ?? "") || 0;

export function localDayStart(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * 最近完成: the project's closed delegations, newest first, and today's count (this device's day; every closed one counts
 * as finished, failed ones are a part of it — the board's rule).
 */
export function recentClosed(rows: readonly AskSummary[], projectId: string, now: number, max = FILL_MAX): { rows: AskSummary[]; total: number; today: { done: number; failed: number } } {
  const closed = rows.filter((d) => d.projectId === projectId && (!!d.closed || !!d.closedAt)).sort((a, b) => closedMs(b) - closedMs(a));
  const start = localDayStart(now);
  const today = { done: 0, failed: 0 };
  for (const d of closed) {
    if (closedMs(d) < start) break;
    today.done += 1;
    if (closedKind(d) === "failed") today.failed += 1;
  }
  return { rows: closed.slice(0, max), total: closed.length, today };
}

/**
 * 「N 个要看看」 (Director 2026-12-11: the same rule as the 服务 page's 失败): a process that keeps crashing, failed to wake,
 * does not answer or is in a state this version cannot read, and a static page whose files cannot be served. Sleeping
 * or stopped is idle, not a problem; starting counts as running; an external link's state is only shown. Archived
 * ones are left out. Crash loops first, then unreachable ones; the rest is one count.
 */
export function serviceProblems(services: readonly ServiceView[]): { problems: ServiceView[]; rest: number } {
  const problems = services.filter((s) => !s.archived && serviceFailed(s)).sort((a, b) => Number(b.health === "crashLooped") - Number(a.health === "crashLooped") || Number(b.health === "unreachable") - Number(a.health === "unreachable"));
  return { problems, rest: services.length - problems.length };
}

const isProcess = (s: Pick<ServiceView, "runtime">) => s.runtime === "managed" || s.runtime === "worker";
const FAILED: ReadonlySet<ServiceRowState> = new Set(["crashLooped", "wakeFailed", "unreachable", "other"]);
/** The 服务 page's 失败 bucket (modules/services/overview bucketOf). */
function serviceFailed(s: Pick<ServiceView, "runtime" | "health" | "idleWakeFailedAt">): boolean {
  const { state } = serviceRowState(s);
  if (s.runtime === "static") return state !== "available";
  return isProcess(s) && FAILED.has(state);
}

/** How many services the 记忆 · 服务 card lists under its 服务 line (owner 2026-12-11). */
export const SERVICE_ROWS_MAX = 4;

/**
 * The services the overview card lists (owner 2026-12-11): the project's pinned ones first, in the 服务 page's pin
 * order (prefs `servicePins`, keyed hostKey(hostId, slug)); the rest of the SERVICE_ROWS_MAX rows are its most
 * recently used that are not pinned (the 服务 page's 最近用过: active, used through cutex, newest first), so pinning
 * one of them moves it up without the others going. An archived pin is left out.
 */
export function overviewServiceRows(services: readonly ServiceView[], pinKeys: readonly string[], keyOf: (slug: string) => string, max = SERVICE_ROWS_MAX): { s: ServiceView; pinned: boolean }[] {
  const byKey = new Map(services.map((s) => [keyOf(s.slug), s] as const));
  const pinned = pinKeys.map((k) => byKey.get(k)).filter((s): s is ServiceView => !!s && !s.archived).slice(0, max);
  const pinnedKeys = new Set(pinKeys);
  const recent = services.filter((s) => !s.hidden && !s.archived && s.lastTrafficAt && !pinnedKeys.has(keyOf(s.slug))).sort((a, b) => (b.lastTrafficAt ?? "").localeCompare(a.lastTrafficAt ?? ""));
  return [...pinned.map((s) => ({ s, pinned: true })), ...recent.slice(0, max - pinned.length).map((s) => ({ s, pinned: false }))];
}

/**
 * A listed service's state and dot tone, as the 服务 page marks it (modules/services/overview markOf): a process green
 * running, grey sleeping / stopped, amber starting / waiting to restart / an unknown state (the row shows its raw
 * code), red failed; a static page red when its files cannot be served; an external link amber when it does not answer.
 */
export type ServiceRowState = "running" | "available" | "starting" | "sleeping" | "stopped" | "unreachable" | "crashLooped" | "restarting" | "wakeFailed" | "other";
export type ServiceTone = "ok" | "idle" | "warn" | "danger";
export function serviceRowState(s: Pick<ServiceView, "runtime" | "health" | "idleWakeFailedAt">): { state: ServiceRowState; tone: ServiceTone } {
  const state = rowState(s);
  return { state, tone: toneOf(s, state) };
}

function rowState(s: Pick<ServiceView, "runtime" | "health" | "idleWakeFailedAt">): ServiceRowState {
  const up = s.health === "reachable" || s.health === "starting";
  if (s.idleWakeFailedAt && !up) return "wakeFailed";
  switch (s.health) {
    case "reachable": return s.runtime === "static" ? "available" : "running";
    case "starting": return "starting";
    case "stoppedIdle": return "sleeping";
    case "stopped": return "stopped";
    case "crashLooped": return "crashLooped";
    // A worker has no probe: unreachable = waiting to restart (lib/serviceWorker).
    case "unreachable": return s.runtime === "worker" ? "restarting" : "unreachable";
    default: return "other";
  }
}

function toneOf(s: Pick<ServiceView, "runtime">, state: ServiceRowState): ServiceTone {
  if (s.runtime === "static") return state === "available" ? "ok" : "danger";
  if (!isProcess(s)) return state === "running" || state === "available" || state === "starting" ? "ok" : "warn";
  if (state === "running") return "ok";
  if (state === "starting" || state === "restarting" || state === "other") return "warn";
  if (state === "crashLooped" || state === "wakeFailed" || state === "unreachable") return "danger";
  return "idle";
}

export type MemoryEntry = ProjectMemoryView["entries"][number];

/** 记忆 「N 条要处理」: the index's problems plus the files that have any (the memory page's needs list). */
export function memoryNeeds(memory: ProjectMemoryView | null | undefined): number {
  if (!memory) return 0;
  return (memory.indexProblems?.length ?? 0) + memory.entries.filter((e) => (e.problems?.length ?? 0) > 0).length;
}

/** Idle members: online, not the Director, not working. */
export function idleMembers(online: readonly AgentRow[], directorId: string | null): number {
  return online.filter((r) => r.id !== directorId && r.status !== "running" && r.status !== "needsInput").length;
}

/** The newest memory files by their update time; none when the host does not send times (older cutex). */
export function recentMemory(memory: ProjectMemoryView | null | undefined, max = MEMORY_SHOWN): MemoryEntry[] {
  const entries = (memory?.entries ?? []).filter((e) => typeof e.updatedAt === "string" && !Number.isNaN(Date.parse(e.updatedAt)));
  return entries.sort((a, b) => Date.parse(b.updatedAt!) - Date.parse(a.updatedAt!)).slice(0, max);
}
