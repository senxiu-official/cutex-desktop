// The agent page's 用量 (owner 2026-12-21): one agent's usage from its host's ledger (`GET /v2/usage`, the same
// reports as lib/spend and the 用量 page), over the 30 days ending today: today / 7 天 / 30 天, by model, by day. cutex
// prices every row; this only keeps the agent's rows and adds them up (cutex-client spend's rules: rowCost, unpriced
// parts, one original currency, how the rows are paid). Pure; lib/spend reads the report. Non-component file.
import { addOriginal, localDay, rowCost, rowUnpriced, spendDaySeries, type SpendBilling, type SpendLine, type SpendOriginal, type SpendRow } from "@cutex-desktop/cutex-client/spend";

/** One report by [agent, model, day] serves every agent of the host. */
export const AGENT_USAGE_GROUP = ["agent", "model", "day"] as const;
/** Days the page covers, ending today. */
export const AGENT_USAGE_DAYS = 30;

export interface AgentUsageRow extends SpendRow {
  key: SpendRow["key"] & { model?: string | null };
}
export interface AgentUsageReport {
  currency?: string;
  rows: readonly AgentUsageRow[];
}

/** A window's or a model's usage. */
export interface AgentUsageLine extends SpendLine {
  /** Some of this line's own usage has no price (its amount leaves it out). */
  unpriced: boolean;
}

export interface AgentUsage {
  currency: string;
  today: AgentUsageLine;
  week: AgentUsageLine;
  month: AgentUsageLine;
  /** The 30 days, oldest first; a day without usage is a zero line. */
  days: SpendLine[];
  /** The 30 days by model (`key`: the ledger's model id; "" when a row recorded none), most cost first. */
  models: AgentUsageLine[];
  /** Some usage of the 30 days has no price (the amounts leave it out). */
  unpriced: boolean;
  /** Every row of the 7 days (as the header's 花费; none in them: of the 30) is paid this way; null: mixed, or not said. */
  billing: SpendBilling | null;
}

/** The 30 days ending `now` (desktop calendar days, as lib/spend's 7). */
export function agentUsageWindow(now: Date): { from: string; to: string } {
  return { from: localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (AGENT_USAGE_DAYS - 1))), to: localDay(now) };
}

/** `day` (YYYY-MM-DD) moved by `n` calendar days. */
function addDays(day: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? localDay(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n)) : day;
}

const line = (key: string): SpendLine => ({ key, cost: null, tokens: 0 });
const windowLine = (key: string): AgentUsageLine => ({ ...line(key), unpriced: false });
const originals = new WeakMap<SpendLine, SpendOriginal | null | undefined>();
function add(target: SpendLine, row: SpendRow): void {
  target.tokens += row.total ?? 0;
  const cost = rowCost(row);
  if (cost !== null) target.cost = (target.cost ?? 0) + cost;
  originals.set(target, addOriginal(originals.get(target), row));
}
function finish<L extends SpendLine>(l: L): L {
  const o = originals.get(l);
  if (o) l.original = o;
  return l;
}
const used = (l: SpendLine) => l.tokens > 0 || (l.cost ?? 0) > 0;

/** The agent's usage of the 30 days ending `today`. Null: nothing recorded for it. */
export function agentUsage(report: AgentUsageReport | null, agentId: string, today: string): AgentUsage | null {
  const from = addDays(today, 1 - AGENT_USAGE_DAYS);
  const weekFrom = addDays(today, -6);
  const rows = (report?.rows ?? []).filter((r) => r.key.agent === agentId && (r.key.day ?? "") >= from && (r.key.day ?? "") <= today);
  const todayLine = windowLine("today"), week = windowLine("week"), month = windowLine("month");
  const days = new Map<string, SpendLine>();
  const models = new Map<string, AgentUsageLine>();
  let unpriced = false;
  for (const r of rows) {
    const day = r.key.day ?? "";
    const unpricedRow = rowUnpriced(r);
    add(month, r);
    if (unpricedRow) month.unpriced = true;
    if (day >= weekFrom) { add(week, r); if (unpricedRow) week.unpriced = true; }
    if (day === today) { add(todayLine, r); if (unpricedRow) todayLine.unpriced = true; }
    if (day) add(days.get(day) ?? days.set(day, line(day)).get(day)!, r);
    const key = r.key.model ?? "";
    const m = models.get(key) ?? models.set(key, windowLine(key)).get(key)!;
    add(m, r);
    if (unpricedRow) { unpriced = true; m.unpriced = true; }
  }
  if (!used(month)) return null;
  // How it is paid, over the 7 days as the header's 花费 (a recent change of plan reads the same in both).
  const recent = rows.filter((r) => (r.key.day ?? "") >= weekFrom);
  const modes = new Set((recent.length ? recent : rows).map((r) => r.billingMode ?? null));
  const [only] = modes;
  const rank = (a: SpendLine, b: SpendLine) => (b.cost ?? 0) - (a.cost ?? 0) || b.tokens - a.tokens || a.key.localeCompare(b.key);
  return {
    currency: report?.currency ?? "USD",
    today: finish(todayLine),
    week: finish(week),
    month: finish(month),
    days: spendDaySeries([...days.values()].map(finish), today, AGENT_USAGE_DAYS),
    models: [...models.values()].map(finish).filter(used).sort(rank),
    unpriced,
    billing: modes.size === 1 && (only === "subscription" || only === "api") ? only : null,
  };
}

/** A bar's height share: by cost when the 30 days have any priced, else by tokens. */
export function dayShares(usage: Pick<AgentUsage, "days" | "month">): number[] {
  const byCost = (usage.month.cost ?? 0) > 0;
  const value = (d: SpendLine) => (byCost ? d.cost ?? 0 : d.tokens);
  const max = Math.max(0, ...usage.days.map(value));
  return usage.days.map((d) => (max > 0 ? value(d) / max : 0));
}
