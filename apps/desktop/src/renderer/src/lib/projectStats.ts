// 统计 on the project overview (owner 2026-12-07; was 花费, as on the phone): today and the last 7 days of a project from
// its host's usage ledger (`GET /v2/usage`, the same reports as lib/spend and the 用量 page): tokens split into input
// (of it, cached), output (of it, reasoning), turns and requests, the estimated spend, and the members that used the
// most tokens. Pure; lib/spend reads the reports. Rows already carry every amount; members per day need the
// [project, agent, day] grouping (PROJECT_STATS_MEMBERS). Non-component file.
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

export interface ProjectStats {
  currency: string;
  today: StatsLine;
  week: StatsLine;
  /** Members by tokens (most first), per window. */
  members: { today: StatsMember[]; week: StatsMember[] };
}

/** The grouping for members per day (one report serves every project of the host). */
export const PROJECT_STATS_MEMBERS = ["project", "agent", "day"] as const;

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

export const statsUsed = (l: StatsLine): boolean => l.tokens > 0 || (l.cost ?? 0) > 0 || l.turns > 0;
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

/**
 * A project's 统计 from the host's reports of the last 7 days: by [project, day] (totals) and by [project, agent, day]
 * (members; null: not read, no members). Null: nothing recorded for it.
 */
export function projectStats(byDay: StatsReport | null, byMemberDay: StatsReport | null, projectId: string, name: string, today: string): ProjectStats | null {
  const dayRows = (byDay?.rows ?? []).filter((r) => ofProject(r, projectId, name));
  const memberRows = (byMemberDay?.rows ?? []).filter((r) => ofProject(r, projectId, name));
  if (dayRows.length === 0 && memberRows.length === 0) return null;
  const todayLine = empty(), week = empty();
  for (const r of dayRows) {
    add(week, r);
    if (r.key.day === today) add(todayLine, r);
  }
  if (!statsUsed(week) && memberRows.length === 0) return null;
  return {
    currency: byDay?.currency ?? byMemberDay?.currency ?? "USD",
    today: todayLine,
    week,
    members: { today: rank(memberRows.filter((r) => r.key.day === today)), week: rank(memberRows) },
  };
}
