// The project page's 委托 tab (project page v2, owner 2026-12-03: 委托 and 委托树 on one page): which delegations show
// under which filter, and how they nest. Pure, over the host's records (AskSummary) and the parent links cutex's tree
// snapshot reports (delegation-tree-stop-v1); without that snapshot every delegation is a root, as before.
import type { AskSummary } from "../../../../../shared/ipc";
import type { DelegationBucket } from "../../../lib/delegations";

export type DelegationFilter = "open" | "needs" | "issues" | "done" | "all";
export const DELEGATION_FILTERS: readonly DelegationFilter[] = ["open", "needs", "issues", "done", "all"];

/**
 * What cutex's tree snapshot says is off about one delegation (the former 委托树's 只看异常, owner 2026-12-03): quiet
 * (running, no activity for 15+ minutes), recovered after a host restart, a routing request still to decide (pending /
 * stale), a continuation that hit its limit. Read from the snapshot node; nothing is decided here.
 */
export interface DelegationSignals { quietMinutes: number | null; recovered: boolean; routing: boolean; limited: boolean }
export const QUIET_MINUTES = 15;
export function delegationSignals(node: {
  closed: string | null; execution: string; lastActivityAt: string | null; resumeEvidence?: { kind: string } | null;
  routingApproval?: { state: string } | null; continuation?: { state: string } | null;
}, nowMs: number): DelegationSignals {
  let quietMinutes: number | null = null;
  if (!node.closed && node.execution === "running" && node.lastActivityAt) {
    const minutes = Math.floor((nowMs - Date.parse(node.lastActivityAt)) / 60000);
    if (Number.isFinite(minutes) && minutes >= QUIET_MINUTES) quietMinutes = minutes;
  }
  const approval = node.routingApproval?.state;
  return { quietMinutes, recovered: node.resumeEvidence?.kind === "restartRecovery", routing: approval === "pending" || approval === "stale", limited: node.continuation?.state === "limited" };
}
export const isAnomaly = (s: DelegationSignals | undefined) => !!s && (s.quietMinutes !== null || s.recovered || s.routing || s.limited);

export function inFilter(filter: DelegationFilter, bucket: DelegationBucket, signals?: DelegationSignals): boolean {
  switch (filter) {
    case "open": return bucket !== "done";
    case "needs": return bucket === "needsYou";
    case "issues": return isAnomaly(signals);
    case "done": return bucket === "done";
    default: return true;
  }
}

export interface DelegationTreeRow { d: AskSummary; depth: number; hasChildren: boolean; open: boolean }

/** Bucket order of the roots: what needs the user, then waiting, running, ended; newest first inside each. */
const RANK: Record<DelegationBucket, number> = { needsYou: 0, waiting: 1, active: 2, done: 3 };
const newest = (a: AskSummary, b: AskSummary) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
const oldest = (a: AskSummary, b: AskSummary) => -newest(a, b);

/**
 * The rows to draw: a delegation shows when it matches (filter + search) or one of its descendants does (so a match keeps
 * its path). Children sit under their parent in creation order; a parent not in `rows` (another project, not loaded)
 * makes the child a root. `collapsed`: parents whose children are hidden.
 */
export function delegationTreeRows(
  rows: readonly AskSummary[], parentOf: ReadonlyMap<string, string>, bucketOf: (d: AskSummary) => DelegationBucket,
  matches: (d: AskSummary) => boolean, collapsed: ReadonlySet<string>,
): DelegationTreeRow[] {
  const byId = new Map(rows.map((d) => [d.askId, d]));
  const children = new Map<string, AskSummary[]>();
  const roots: AskSummary[] = [];
  for (const d of rows) {
    const parent = parentOf.get(d.askId);
    if (parent && parent !== d.askId && byId.has(parent)) children.set(parent, [...(children.get(parent) ?? []), d]);
    else roots.push(d);
  }
  // Whether a delegation or one below it matches (cycles in a bad snapshot stop at a visited node).
  const kept = new Map<string, boolean>();
  const keep = (d: AskSummary, seen: Set<string>): boolean => {
    const known = kept.get(d.askId);
    if (known !== undefined) return known;
    if (seen.has(d.askId)) return false;
    seen.add(d.askId);
    const yes = matches(d) || (children.get(d.askId) ?? []).some((c) => keep(c, seen));
    kept.set(d.askId, yes);
    return yes;
  };
  const out: DelegationTreeRow[] = [];
  const walk = (list: AskSummary[], depth: number, seen: Set<string>) => {
    for (const d of list) {
      if (seen.has(d.askId) || !keep(d, new Set())) continue;
      seen.add(d.askId);
      const kids = (children.get(d.askId) ?? []).filter((c) => keep(c, new Set())).sort(oldest);
      const open = !collapsed.has(d.askId);
      out.push({ d, depth, hasChildren: kids.length > 0, open });
      if (open) walk(kids, depth + 1, seen);
    }
  };
  walk([...roots].sort((a, b) => RANK[bucketOf(a)] - RANK[bucketOf(b)] || newest(a, b)), 0, new Set());
  return out;
}

/** child askId → parent askId from the tree snapshot's verified, visible, same-host parent links. */
export function parentLinks(nodes: readonly { kind: string; id?: string; hostId?: string; parentState?: string; parent?: { id: string; hostId: string } | null }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const n of nodes) {
    if (n.kind !== "delegation" || !n.id || n.parentState !== "visible" || !n.parent) continue;
    if (n.parent.hostId !== n.hostId) continue;
    out.set(n.id, n.parent.id);
  }
  return out;
}

/**
 * A tree row's left padding (px) at `depth` (owner 2026-12-03: the tree never scrolls sideways): 20 px a level up to
 * 6 levels; in a tight tree 10 px up to 4, so the title keeps its room.
 */
export function treeIndent(depth: number, tight: boolean): number {
  return 8 + Math.min(depth, tight ? 4 : 6) * (tight ? 10 : 20);
}
