// 花费: what a project or an agent cost, from cutex's usage ledger (`GET /v2/usage`, API-price estimates). Pure; shared
// by the phone (cutex-mobile lib/projectExtras) and the desktop (project page, conversation header). The reports are
// the host's own: a project is read on the host it lives on.

/** The fields of a usage row this needs (the phone's MobileUsageReport and the desktop's UsageReport both fit). */
export interface SpendRow {
  key: { day?: string | null; project?: string | null; agent?: string | null; agentName?: string | null };
  total?: number;
  estimatedCost?: number;
  unpricedTokens?: number;
}
export interface SpendReport {
  currency?: string;
  rows: readonly SpendRow[];
}

export interface SpendLine {
  key: string;
  /** Estimated cost; null when the host prices none of it. */
  cost: number | null;
  tokens: number;
  /** The ledger's name for `key` (members: the agent's name), when it sends one. */
  name?: string;
}

export interface Spend {
  currency: string;
  today: SpendLine;
  week: SpendLine;
  /** Last 7 days by day, newest first, only days with usage. */
  days: SpendLine[];
  /** Some usage of the window has no price (the cost leaves it out). */
  unpriced: boolean;
}

export interface ProjectSpend extends Spend {
  /** Last 7 days by member (most first). `key` = the usage agent key (session id or name). */
  members: SpendLine[];
}

/** The 7 days a spend covers, ending `today` (YYYY-MM-DD, local). */
export function spendWindow(now: Date): { from: string; to: string } {
  return { from: localDay(new Date(now.getTime() - 6 * 86_400_000)), to: localDay(now) };
}

export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The queries a project's spend reads: by [project, day] and by [project, agent]. */
export const PROJECT_SPEND_GROUPS = [["project", "day"], ["project", "agent"]] as const;
/** The query an agent's spend reads (one report covers every agent of the host). */
export const AGENT_SPEND_GROUP = ["agent", "day"] as const;

const line = (key: string): SpendLine => ({ key, cost: null, tokens: 0 });

function add(target: SpendLine, row: SpendRow): void {
  target.tokens += row.total ?? 0;
  if (typeof row.estimatedCost === "number") target.cost = (target.cost ?? 0) + row.estimatedCost;
}

const used = (l: SpendLine) => l.tokens > 0 || (l.cost ?? 0) > 0;

/** Today / 7 days / by day from rows that all belong to one project or agent. Null: nothing recorded. */
function byDays(rows: readonly SpendRow[], today: string, currency: string): Spend | null {
  if (rows.length === 0) return null;
  const todayLine = line("today"), week = line("week");
  const days = new Map<string, SpendLine>();
  let unpriced = false;
  for (const r of rows) {
    const day = r.key.day ?? "";
    add(week, r);
    if (day === today) add(todayLine, r);
    if (day) add(days.get(day) ?? days.set(day, line(day)).get(day)!, r);
    if ((r.unpricedTokens ?? 0) > 0) unpriced = true;
  }
  return { currency, today: todayLine, week, days: [...days.values()].filter(used).sort((a, b) => b.key.localeCompare(a.key)), unpriced };
}

/** A project's row: by id, or by name for older ledgers that key projects by name. */
export const ofProject = (row: SpendRow, projectId: string, name: string): boolean => row.key.project === projectId || (!!name && row.key.project === name);

/** From two reports of the last 7 days: by [project, day] and by [project, agent]. Null: nothing recorded. */
export function projectSpend(byDay: SpendReport | null, byAgent: SpendReport | null, projectId: string, name: string, today: string): ProjectSpend | null {
  const dayRows = (byDay?.rows ?? []).filter((r) => ofProject(r, projectId, name));
  const agentRows = (byAgent?.rows ?? []).filter((r) => ofProject(r, projectId, name));
  if (dayRows.length === 0 && agentRows.length === 0) return null;
  const currency = byDay?.currency ?? byAgent?.currency ?? "USD";
  const base = byDays(dayRows, today, currency) ?? { currency, today: line("today"), week: line("week"), days: [], unpriced: false };
  const members = new Map<string, SpendLine>();
  for (const r of agentRows) {
    const key = r.key.agent ?? "";
    if (!key) continue;
    const m = members.get(key) ?? members.set(key, { ...line(key), ...(r.key.agentName ? { name: r.key.agentName } : {}) }).get(key)!;
    add(m, r);
    if ((r.unpricedTokens ?? 0) > 0) base.unpriced = true;
  }
  const rank = (a: SpendLine, b: SpendLine) => (b.cost ?? 0) - (a.cost ?? 0) || b.tokens - a.tokens || a.key.localeCompare(b.key);
  return { ...base, members: [...members.values()].filter(used).sort(rank) };
}

/** One agent (cutex session id) from a report of the last 7 days by [agent, day]. Null: nothing recorded. */
export function agentSpend(byDay: SpendReport | null, agentId: string, today: string): Spend | null {
  return byDays((byDay?.rows ?? []).filter((r) => r.key.agent === agentId), today, byDay?.currency ?? "USD");
}

/** "¥1.24" / "$0.80" / "1.24 EUR"; under a cent "<$0.01". */
export function moneyText(cost: number, currency: string): string {
  const sign = currency === "CNY" ? "¥" : currency === "USD" ? "$" : "";
  const fmt = (v: string) => (sign ? `${sign}${v}` : `${v} ${currency}`);
  return cost > 0 && cost < 0.005 ? `<${fmt("0.01")}` : fmt(cost.toFixed(2));
}

export function tokensText(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
