// 统计 on the project overview (owner 2026-12-07; was 花费, as on the phone): 今天 / 7 天 / 30 天 / 全部 (owner 2026-12-14) of
// a project from its host's usage ledger (`GET /v2/usage`, the same reports as lib/spend and the 用量 page): tokens split
// into input (of it, cached), output (of it, reasoning), turns and requests, the estimated spend, and the members that
// used the most tokens. Days are the host's own calendar days (cutex buckets by its local date and reports its
// `to`). Pure; lib/spend reads the reports: the recent one (the 7 days ending the host's today, read again on new
// usage) and the settled past before it (read when 30 天 / 全部 needs it, kept). Non-component file.
import { ofProject, rowCost } from "@cutex-desktop/cutex-client/spend";

/** The amounts of one usage row this reads (UsageReport rows fit). */
export interface StatsRow {
  key: { day?: string | null; project?: string | null; agent?: string | null; agentName?: string | null };
  turns?: number;
  requests?: number;
  input?: number;
  cachedInput?: number;
  output?: number;
  reasoningOutput?: number;
  total?: number;
  /** Absent / null, or 0 beside unpriced tokens: unpriced (cutex-client rowCost). */
  estimatedCost?: number | null;
  unpricedTokens?: number;
}
export interface StatsReport {
  currency?: string;
  rows: readonly StatsRow[];
}

export interface StatsLine {
  tokens: number;
  /** Input tokens, cached ones included (cachedInput is part of it, as the ledger counts). */
  input: number;
  cached: number;
  /** Output tokens, reasoning included. */
  output: number;
  reasoning: number;
  turns: number;
  requests: number;
  /** Estimated cost of the priced part; null when nothing in the window is priced. */
  cost: number | null;
  /** Tokens of the window with no price (left out of `cost`). */
  unpricedTokens: number;
}

export interface StatsMember {
  key: string;
  name?: string;
  tokens: number;
  cost: number | null;
}

export type StatsWindow = "today" | "week" | "month" | "all";
export const STATS_WINDOWS: readonly StatsWindow[] = ["today", "week", "month", "all"];
/** Days a window covers, ending the host's today (全部: every recorded day). */
export const STATS_WINDOW_DAYS = { today: 1, week: 7, month: 30 } as const;

export interface ProjectStats {
  currency: string;
  /** The host's today (YYYY-MM-DD). */
  day: string;
  /** 30 天 / 全部: absent until the past before the 7 days has been read. */
  lines: { today: StatsLine; week: StatsLine; month?: StatsLine; all?: StatsLine };
  /** Members by tokens (most first), per window. */
  members: { today: StatsMember[]; week: StatsMember[]; month?: StatsMember[]; all?: StatsMember[] };
  /** The host's first recorded day (its usage ledger began then; 全部 counts from it). Null: not known. */
  since: string | null;
}

/** One report serves every project of the host: totals and members from the same rows. */
export const PROJECT_STATS_MEMBERS = ["project", "agent", "day"] as const;

/** `day` (YYYY-MM-DD) moved by `n` calendar days. */
export function addDays(day: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]! + n)).toISOString().slice(0, 10);
}

/** The first day of a window ending `today` (全部: none). */
export const windowStart = (win: StatsWindow, today: string): string | null => (win === "all" ? null : addDays(today, 1 - STATS_WINDOW_DAYS[win]));

/** cutex reads at most this many days per request (MAX_RANGE_DAYS). */
export const USAGE_MAX_RANGE_DAYS = 366;
const MAX_PAST_READS = 10;

/**
 * The reads of the settled past: from the host's first recorded day (`since`; unknown: one full read) to the day before
 * the recent 7 days, in ranges cutex accepts, newest first. Empty: nothing before the recent 7 days.
 */
export function pastRanges(today: string, since: string | null): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let to = addDays(today, -STATS_WINDOW_DAYS.week);
  while (out.length < MAX_PAST_READS && (!since || since <= to)) {
    const earliest = addDays(to, 1 - USAGE_MAX_RANGE_DAYS);
    const from = since && since > earliest ? since : earliest;
    out.push({ from, to });
    if (!since || from === since) break;
    to = addDays(from, -1);
  }
  return out;
}

const empty = (): StatsLine => ({ tokens: 0, input: 0, cached: 0, output: 0, reasoning: 0, turns: 0, requests: 0, cost: null, unpricedTokens: 0 });

function add(l: StatsLine, r: StatsRow): void {
  l.tokens += r.total ?? 0;
  l.input += r.input ?? 0;
  l.cached += r.cachedInput ?? 0;
  l.output += r.output ?? 0;
  l.reasoning += r.reasoningOutput ?? 0;
  l.turns += r.turns ?? 0;
  l.requests += r.requests ?? 0;
  l.unpricedTokens += r.unpricedTokens ?? 0;
  const cost = rowCost(r);
  if (cost !== null) l.cost = (l.cost ?? 0) + cost;
}

export const statsUsed = (l: StatsLine | undefined): boolean => !!l && (l.tokens > 0 || (l.cost ?? 0) > 0 || l.turns > 0);
/** Some of the window has no price: the amount is a part only. */
export const partlyUnpriced = (l: StatsLine): boolean => l.unpricedTokens > 0;

function rank(rows: readonly StatsRow[]): StatsMember[] {
  const by = new Map<string, StatsMember>();
  for (const r of rows) {
    const key = r.key.agent ?? "";
    if (!key) continue;
    const m = by.get(key) ?? by.set(key, { key, tokens: 0, cost: null, ...(r.key.agentName ? { name: r.key.agentName } : {}) }).get(key)!;
    m.tokens += r.total ?? 0;
    const cost = rowCost(r);
    if (cost !== null) m.cost = (m.cost ?? 0) + cost;
  }
  return [...by.values()].filter((m) => m.tokens > 0 || (m.cost ?? 0) > 0).sort((a, b) => b.tokens - a.tokens || (b.cost ?? 0) - (a.cost ?? 0) || a.key.localeCompare(b.key));
}

function window(rows: readonly StatsRow[], start: string | null): { line: StatsLine; members: StatsMember[] } {
  const inside = start ? rows.filter((r) => (r.key.day ?? "") >= start) : rows;
  const line = empty();
  for (const r of inside) add(line, r);
  return { line, members: rank(inside) };
}

/**
 * A project's 统计 from its host's reports by [project, agent, day]: `recent` = the 7 days ending the host's `today`,
 * `past` = the days before them (undefined: not read). Null: nothing recorded for it (in what was read).
 */
export function projectStats(recent: StatsReport | null, past: readonly StatsReport[] | undefined, projectId: string, name: string, today: string, since: string | null = null): ProjectStats | null {
  const weekStart = windowStart("week", today)!;
  const mine = (r: StatsRow) => ofProject(r, projectId, name);
  const recentRows = (recent?.rows ?? []).filter((r) => mine(r) && (r.key.day ?? "") >= weekStart && (r.key.day ?? "") <= today);
  // The past ends where the recent 7 days begin: a day is never counted twice.
  const pastRows = past?.flatMap((p) => p.rows.filter((r) => mine(r) && (r.key.day ?? "") < weekStart));
  const used = (rows: readonly StatsRow[]) => statsUsed(window(rows, null).line);
  if (!used(recentRows) && !used(pastRows ?? [])) return null;
  const todayW = window(recentRows, today), weekW = window(recentRows, null);
  const all = pastRows ? [...pastRows, ...recentRows] : null;
  const monthW = all ? window(all, windowStart("month", today)) : null;
  const allW = all ? window(all, null) : null;
  return {
    currency: recent?.currency ?? past?.find((p) => p.currency)?.currency ?? "USD",
    day: today,
    lines: { today: todayW.line, week: weekW.line, ...(monthW && allW ? { month: monthW.line, all: allW.line } : {}) },
    members: { today: todayW.members, week: weekW.members, ...(monthW && allW ? { month: monthW.members, all: allW.members } : {}) },
    since,
  };
}
