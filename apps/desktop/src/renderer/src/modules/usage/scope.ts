// The ledger narrowed to one project or agent (lib/usageScope): cutex's report has no such filter, so the page asks
// for the extra grouping (`scopeQuery`) and keeps that project's / agent's rows (`scopeReport`), totals summed again.
import type { UsageAmounts, UsageDimension, UsageReport } from "../../../../shared/ipc";
import type { UsageScope } from "../../lib/usageScope";

const dimOf = (scope: Pick<UsageScope, "kind">): UsageDimension => scope.kind;

/** The query with the scope's dimension added (once). */
export function scopeQuery<Q extends { groupBy: UsageDimension[] }>(query: Q, scope: Pick<UsageScope, "kind"> | null): Q {
  if (!scope || query.groupBy.includes(dimOf(scope))) return query;
  return { ...query, groupBy: [...query.groupBy, dimOf(scope)] };
}

const AMOUNTS = ["turns", "requests", "input", "cachedInput", "cacheWriteInput", "output", "reasoningOutput", "total"] as const;

/** Only the scope's rows; totals are their sums (API value only when some row has one). */
export function scopeReport(report: UsageReport, scope: Pick<UsageScope, "kind" | "id" | "name"> | null): UsageReport {
  if (!scope) return report;
  const rows = report.rows.filter((r) => (scope.kind === "agent" ? r.key.agent === scope.id : r.key.project === scope.id || (!!scope.name && r.key.project === scope.name)));
  const totals: UsageAmounts = { turns: 0, requests: 0, input: 0, cachedInput: 0, cacheWriteInput: 0, output: 0, reasoningOutput: 0, total: 0 };
  let cost: number | undefined;
  let unpriced: number | undefined;
  for (const r of rows) {
    for (const k of AMOUNTS) totals[k] += r[k] ?? 0;
    if (typeof r.estimatedCost === "number") cost = (cost ?? 0) + r.estimatedCost;
    if (typeof r.unpricedTokens === "number") unpriced = (unpriced ?? 0) + r.unpricedTokens;
    if (typeof r.maxRequestInput === "number") totals.maxRequestInput = Math.max(totals.maxRequestInput ?? 0, r.maxRequestInput);
  }
  if (cost !== undefined || report.totals.estimatedCost !== undefined) totals.estimatedCost = cost ?? 0;
  if (unpriced !== undefined) totals.unpricedTokens = unpriced;
  return { ...report, rows, totals };
}
