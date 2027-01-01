// 花费: what a project or an agent cost, from cutex's usage ledger (`GET /v2/usage`, API-price estimates). Pure; shared
// by the phone (cutex-mobile lib/projectExtras) and the desktop (project page, conversation header). The reports are
// the host's own: a project is read on the host it lives on.

/** The fields of a usage row this needs (the phone's MobileUsageReport and the desktop's UsageReport both fit). */
export interface SpendRow {
  key: { day?: string | null; project?: string | null; agent?: string | null; agentName?: string | null };
  total?: number;
  /** Absent / null: nothing of the row is priced (cutex r331 omits it; older hosts sent 0 with unpricedTokens). */
  estimatedCost?: number | null;
  unpricedTokens?: number;
  /** cutex usage-pricing r331: how the row's usage is paid; absent when the host cannot tell (older hosts). */
  billingMode?: SpendBilling | "mixed" | null;
  /** cutex usage-pricing: the priced part in its own currency, when all of it was priced in one non-USD currency. */
  originalCost?: SpendOriginal | null;
}

/**
 * An amount in the currency it was priced in (cutex `originalCost`, e.g. DeepSeek's CNY prices) beside the report's USD.
 * `rate`: units of `currency` per 1 USD. `rateSource`: `auto` (fetched; `rateDate` says which day) or `config` (set by
 * hand; no date). Shown as a second, smaller amount (desktop 用量 rows, the header chip's tip); sums are USD only.
 */
export interface SpendOriginal {
  currency: string;
  amount: number;
  rate: number;
  rateDate?: string | null;
  rateSource?: string | null;
}
/** `subscription`: a plan, its cost is an API-equivalent value; `api`: billed per token, the cost is an estimate. */
export type SpendBilling = "subscription" | "api";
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
  /** The priced part in one non-USD currency (every priced row said so, in that currency); absent otherwise. */
  original?: SpendOriginal;
}

export interface Spend {
  currency: string;
  today: SpendLine;
  week: SpendLine;
  /** Last 7 days by day, newest first, only days with usage. */
  days: SpendLine[];
  /** Some usage of the window has no price (the cost leaves it out). */
  unpriced: boolean;
  /** Every row of the window is paid this way; null: mixed, or a host that does not say (`billingMode`). */
  billing: SpendBilling | null;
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

/**
 * The priced part of a row, or null when nothing of it is priced: `estimatedCost` absent / null (cutex r331), or 0
 * beside unpriced tokens (older hosts sent 0 for a row without any price, which showed as "$0.00*").
 */
export function rowCost(row: Pick<SpendRow, "estimatedCost" | "unpricedTokens">): number | null {
  const cost = row.estimatedCost;
  if (typeof cost !== "number" || !Number.isFinite(cost)) return null;
  return cost === 0 && (row.unpricedTokens ?? 0) > 0 ? null : cost;
}

/** Some of the row has no price: unpriced tokens, or tokens without any cost. */
export const rowUnpriced = (row: SpendRow): boolean => (row.unpricedTokens ?? 0) > 0 || ((row.total ?? 0) > 0 && rowCost(row) === null);

/** A valid `originalCost`, else null. */
export function readOriginal(v: unknown): SpendOriginal | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.currency !== "string" || !o.currency || o.currency === "USD") return null;
  if (typeof o.amount !== "number" || !Number.isFinite(o.amount) || typeof o.rate !== "number" || !Number.isFinite(o.rate) || o.rate <= 0) return null;
  return {
    currency: o.currency,
    amount: o.amount,
    rate: o.rate,
    ...(typeof o.rateDate === "string" && o.rateDate ? { rateDate: o.rateDate } : {}),
    ...(typeof o.rateSource === "string" && o.rateSource ? { rateSource: o.rateSource } : {}),
  };
}

/**
 * Adds a priced row's original amount to a running one. `acc`: undefined = no priced row yet; null = not one currency
 * (a priced row without `originalCost`, or another currency), which stays null. Rows priced at different rates keep
 * the sum but drop the rate / date (the tip then names no single rate).
 */
export function addOriginal(acc: SpendOriginal | null | undefined, row: Pick<SpendRow, "estimatedCost" | "unpricedTokens" | "originalCost">): SpendOriginal | null | undefined {
  if (rowCost(row) === null || acc === null) return acc;
  const o = readOriginal(row.originalCost);
  if (!o) return null;
  if (acc === undefined) return { ...o };
  if (acc.currency !== o.currency) return null;
  const same = acc.rate === o.rate && acc.rateDate === o.rateDate && acc.rateSource === o.rateSource;
  return same ? { ...acc, amount: acc.amount + o.amount } : { currency: acc.currency, amount: acc.amount + o.amount, rate: Number.NaN };
}

/** A line keeps its running original amount here until it is done (lines); `finishOriginals` moves it to `original`. */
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

/** How a window's rows are paid: one way for all of them, else null (mixed, or not said). */
function billingOf(rows: readonly SpendRow[]): SpendBilling | null {
  const modes = new Set(rows.map((r) => r.billingMode ?? null));
  const [only] = modes;
  return modes.size === 1 && (only === "subscription" || only === "api") ? only : null;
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
    if (rowUnpriced(r)) unpriced = true;
  }
  return { currency, today: finish(todayLine), week: finish(week), days: [...days.values()].map(finish).filter(used).sort((a, b) => b.key.localeCompare(a.key)), unpriced, billing: billingOf(rows) };
}

/** A project's row: by id, or by name for older ledgers that key projects by name. */
export const ofProject = (row: SpendRow, projectId: string, name: string): boolean => row.key.project === projectId || (!!name && row.key.project === name);

/** From two reports of the last 7 days: by [project, day] and by [project, agent]. Null: nothing recorded. */
export function projectSpend(byDay: SpendReport | null, byAgent: SpendReport | null, projectId: string, name: string, today: string): ProjectSpend | null {
  const dayRows = (byDay?.rows ?? []).filter((r) => ofProject(r, projectId, name));
  const agentRows = (byAgent?.rows ?? []).filter((r) => ofProject(r, projectId, name));
  if (dayRows.length === 0 && agentRows.length === 0) return null;
  const currency = byDay?.currency ?? byAgent?.currency ?? "USD";
  const base = byDays(dayRows, today, currency) ?? { currency, today: line("today"), week: line("week"), days: [], unpriced: false, billing: billingOf(agentRows) };
  const members = new Map<string, SpendLine>();
  for (const r of agentRows) {
    const key = r.key.agent ?? "";
    if (!key) continue;
    const m = members.get(key) ?? members.set(key, { ...line(key), ...(r.key.agentName ? { name: r.key.agentName } : {}) }).get(key)!;
    add(m, r);
    if (rowUnpriced(r)) base.unpriced = true;
  }
  const rank = (a: SpendLine, b: SpendLine) => (b.cost ?? 0) - (a.cost ?? 0) || b.tokens - a.tokens || a.key.localeCompare(b.key);
  return { ...base, members: [...members.values()].map(finish).filter(used).sort(rank) };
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

/** The rate of an original amount, or null when it was priced at several rates (addOriginal). */
export const originalRate = (o: SpendOriginal): number | null => (Number.isFinite(o.rate) && o.rate > 0 ? o.rate : null);

/** "7.20" / "0.6581": a rate with at least 2 and at most 4 decimals. */
export function rateText(rate: number): string {
  return rate >= 10 ? rate.toFixed(2) : rate.toFixed(rate >= 1 ? 2 : 4);
}

export function tokensText(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

/** The last `n` days ending `today` (YYYY-MM-DD), oldest first; a day without usage is a zero line (for a 7-day chart). */
export function spendDaySeries(days: readonly SpendLine[], today: string, n = 7): SpendLine[] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  if (!m) return [];
  const by = new Map(days.map((d) => [d.key, d]));
  const out: SpendLine[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const key = localDay(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - i));
    out.push(by.get(key) ?? line(key));
  }
  return out;
}

// A member named by the usage ledger (花费 / 统计 / 用量; owner 2026-12-07, desktop lib/spendMember): the ledger keys
// members by session ID (an older ledger: by agent name), and its own agentName may be missing or the key itself, which
// showed raw keys such as `cutex.ag-review`. The name comes from the app's agent lists first (by the full session ID,
// archived agents included when the app has them), then the ledger's own name, then a name-keyed ledger's key; a session
// ID that names no agent the app knows has no name: the app shows its words for 未知成员 and keeps the raw ID reachable
// (desktop: a tooltip; phone: an expandable line). Pure: each app injects how it finds agents and its words.

export interface SpendMember<E = unknown> {
  /** The ledger key (session ID, or an agent name on older ledgers). */
  key: string;
  /** The agent the app's lists hold for it, when found. */
  entry: E | null;
  /** The name to show; null: 未知成员 (spendMemberLabel). */
  name: string | null;
}

/** How an app finds agents for ledger keys. */
export interface SpendMemberLookup<E> {
  /** The agent with this full session ID (archived ones too, when the app has read them). */
  byId(id: string): E | null;
  /** The agent with this name (a name-keyed ledger, or the ledger's own name for one). */
  byName(name: string): E | null;
  /** An agent's names, preferred first (e.g. display name, then formal name). */
  names(entry: E): readonly (string | null | undefined)[];
}

/** A ledger key that is a session ID (never looked up by name). */
export const isSessionKey = (key: string): boolean => key.startsWith("cutex.");

const memberNamed = (s: string | null | undefined, key: string): string | null => (s && s.trim() && s !== key ? s.trim() : null);

/** Resolves a ledger member: by session ID; else by name (the key, then the ledger's own name); then the names. */
export function resolveSpendMember<E>(lookup: SpendMemberLookup<E>, key: string, ledgerName?: string | null): SpendMember<E> {
  const byId = isSessionKey(key);
  // A session ID names its agent only; a name-keyed ledger is looked up by that name.
  const entry = (byId ? lookup.byId(key) : lookup.byName(key))
    ?? (byId ? null : memberNamed(ledgerName, key) ? lookup.byName(ledgerName!) : null);
  const fromEntry = entry ? lookup.names(entry).map((n) => memberNamed(n, key)).find((n): n is string => !!n) ?? null : null;
  const name = fromEntry ?? memberNamed(ledgerName, key) ?? (byId ? null : key.trim() || null);
  return { key, entry, name };
}

/** The words for a member: its name, else the app's 未知成员 words (the raw ID is the app's to show apart). */
export function spendMemberLabel(member: Pick<SpendMember, "name">, unknownWords: string): string {
  return member.name ?? unknownWords;
}
