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

/** One list of a column: its rows, a row's height and its 「还有 N 个」 line's (gone when every row shows). */
export interface FillList {
  key: string;
  total: number;
  rowPx: number;
  footerPx: number;
}

/** A list's first rows: FILL_MIN, or all of them. */
export const fillStart = (total: number): number => Math.min(total, FILL_MIN);

/** Height of a list's rows and its footer at `n` rows. */
export const fillHeight = (l: FillList, n: number): number => n * l.rowPx + (n < l.total ? l.footerPx : 0);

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

/** Services that need a look come first; the rest is one count. */
const PROBLEM: ReadonlySet<ServiceView["health"]> = new Set(["unreachable", "crashLooped", "starting"]);
export function serviceProblems(services: readonly ServiceView[]): { problems: ServiceView[]; rest: number } {
  const problems = services.filter((s) => PROBLEM.has(s.health)).sort((a, b) => Number(b.health === "crashLooped") - Number(a.health === "crashLooped") || Number(b.health === "unreachable") - Number(a.health === "unreachable"));
  return { problems, rest: services.length - problems.length };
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
