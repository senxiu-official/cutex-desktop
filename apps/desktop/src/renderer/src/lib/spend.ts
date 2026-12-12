// 花费 on the desktop (owner 2026-12-03: the phone shows each project's and agent's cost, the desktop too): the usage
// ledger of the host a project / agent lives on, last 7 days (@cutex-desktop/cutex-client/spend does the sums, shared
// with the phone). One report per host and grouping serves every project or agent of that host; kept a few minutes and
// shared by every reader (project page, conversation headers), so opening panes does not ask cutex again.
// New usage (an agent's turn ended, lib/usageSignal) refreshes the host's reports that are on screen, coalesced: one
// read per report a few seconds after the last turn, at most one per REFRESH_GAP_MS; an expired report (an empty one
// too) is read again by the next reader, on window focus, or on new usage.
import { useEffect, useSyncExternalStore } from "react";
import { agentSpend, AGENT_SPEND_GROUP, moneyText, PROJECT_SPEND_GROUPS, projectSpend, spendWindow, tokensText, type ProjectSpend, type Spend, type SpendLine, type SpendReport } from "@cutex-desktop/cutex-client/spend";
import type { UsageDimension } from "../../../shared/ipc";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { api, apiFor } from "../bridge";
import { featuresOf, useApp } from "../store";
import { PROJECT_STATS_MEMBERS, projectStats, type ProjectStats, type StatsReport } from "./projectStats";
import { onAgentUsageChanged } from "./usageSignal";

/** cutex's usage ledger (`GET /v2/usage`); the 用量 page asks for the same. */
export const USAGE_LEDGER_FEATURE = "usage-ledger";
/** How long a report is reused before the next reader asks again. */
const FRESH_MS = 3 * 60_000;
/** New usage waits this long for more turns to end before the reports are read again. */
export const REFRESH_DELAY_MS = 4_000;
/** At most one refresh of a host's reports per this long, however many turns end. */
export const REFRESH_GAP_MS = 30_000;

/** `again`: new usage came while the read ran; it is read once more after it. */
type Entry = { at: number; report: SpendReport | null | undefined; loading: boolean; again?: boolean };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

const keyOf = (hostId: string, groupBy: readonly string[], from: string, to: string) => `${hostId}|${groupBy.join(",")}|${from}|${to}`;

function load(hostId: string, focus: string, groupBy: readonly UsageDimension[], now: Date): void {
  const { from, to } = spendWindow(now);
  const key = keyOf(hostId, groupBy, from, to);
  const prev = entries.get(key);
  if (prev && (prev.loading || Date.now() - prev.at < FRESH_MS)) return;
  entries.set(key, { at: prev?.at ?? 0, report: prev?.report, loading: true });
  const done = (report: SpendReport | null) => {
    const again = entries.get(key)?.again;
    entries.set(key, { at: Date.now(), report, loading: false });
    if (again) usageChanged(hostId);
  };
  (hostId === focus ? api : apiFor(hostId))
    .usage({ from, to, groupBy: [...groupBy] })
    .then(
      (report) => done(report),
      // A failed read: nothing shown (as on the phone); the next reader after FRESH_MS tries again.
      () => done(prev?.report ?? null),
    )
    .finally(emit);
}

/** The reports on screen: key → its host, the focused host when it mounted, the grouping and how many readers. */
type Reader = { hostId: string; focus: string; groupBy: readonly UsageDimension[]; count: number };
const readers = new Map<string, Reader>();
const pending = new Map<string, ReturnType<typeof setTimeout>>();
const lastRefresh = new Map<string, number>();

function read(hostId: string | null): void {
  for (const r of readers.values()) if (hostId === null || r.hostId === hostId) load(r.hostId, r.focus, r.groupBy, new Date());
}

/** New usage on `hostId`: its reports expire, the ones on screen are read again (coalesced). */
function usageChanged(hostId: string): void {
  if (pending.has(hostId)) return;
  const at = Math.max(Date.now() + REFRESH_DELAY_MS, (lastRefresh.get(hostId) ?? -Infinity) + REFRESH_GAP_MS);
  pending.set(hostId, setTimeout(() => {
    pending.delete(hostId);
    lastRefresh.set(hostId, Date.now());
    for (const [key, e] of entries) {
      if (!key.startsWith(`${hostId}|`)) continue;
      if (e.loading) e.again = true;
      else e.at = 0;
    }
    read(hostId);
  }, at - Date.now()));
}

onAgentUsageChanged(usageChanged);
// Back to the window: expired reports on screen are read again (one read each, as for a new reader).
if (typeof window !== "undefined") window.addEventListener("focus", () => read(null));

function addReader(key: string, hostId: string, focus: string, groupBy: readonly UsageDimension[]): () => void {
  const r = readers.get(key);
  if (r) r.count += 1;
  else readers.set(key, { hostId, focus, groupBy, count: 1 });
  return () => {
    const cur = readers.get(key);
    if (cur && --cur.count <= 0) readers.delete(key);
  };
}

/** The host's report for `groupBy` over the last 7 days: undefined while the first read runs, null without a ledger. */
function useSpendReport(hostId: string | null, groupBy: readonly UsageDimension[], enabled = true): SpendReport | null | undefined {
  const focus = useApp((s) => s.hosts?.active ?? LOCAL_HOST_ID);
  const ledger = useApp((s) => (hostId ? featuresOf(s, hostId).has(USAGE_LEDGER_FEATURE) : false));
  const on = !!hostId && enabled && ledger;
  const now = new Date();
  const { from, to } = spendWindow(now);
  const key = hostId ? keyOf(hostId, groupBy, from, to) : "";
  useEffect(() => {
    if (!on) return;
    load(hostId!, focus, groupBy, new Date());
    return addReader(key, hostId!, focus, groupBy);
    // `groupBy` is one of the constants below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, hostId, focus, key]);
  const report = useSyncExternalStore(subscribe, () => entries.get(key)?.report);
  return on ? report : null;
}

/** A project's spend on its host. undefined: loading; null: nothing to show (no ledger, no usage, read failed). */
export function useProjectSpend(hostId: string | null, projectId: string, name: string): ProjectSpend | null | undefined {
  const byDay = useSpendReport(hostId, PROJECT_SPEND_GROUPS[0]);
  const byAgent = useSpendReport(hostId, PROJECT_SPEND_GROUPS[1]);
  if (byDay === undefined) return undefined;
  return projectSpend(byDay, byAgent ?? null, projectId, name, spendWindow(new Date()).to);
}

/**
 * A project's 统计 (the overview): the [project, day] report the spend reads (shared) and [project, agent, day] for the
 * members of each window. undefined: loading; null: nothing to show.
 */
export function useProjectStats(hostId: string | null, projectId: string, name: string): ProjectStats | null | undefined {
  const byDay = useSpendReport(hostId, PROJECT_SPEND_GROUPS[0]);
  const byMemberDay = useSpendReport(hostId, PROJECT_STATS_MEMBERS);
  if (byDay === undefined) return undefined;
  // The ledger sends every amount on each row (UsageReport); SpendReport names only the ones the spend sums.
  return projectStats(byDay as StatsReport | null, (byMemberDay ?? null) as StatsReport | null, projectId, name, spendWindow(new Date()).to);
}

/** An agent's (cutex session's) spend on its host; `enabled` false skips the read. */
export function useAgentSpend(hostId: string | null, agentId: string, enabled = true): Spend | null | undefined {
  const byDay = useSpendReport(hostId, AGENT_SPEND_GROUP, enabled);
  if (byDay === undefined) return undefined;
  return agentSpend(byDay, agentId, spendWindow(new Date()).to);
}

/** The amount shown: the cost, else (nothing priced) the tokens, as `tokens("12.3k")` words it. */
export function spendAmount(line: SpendLine, currency: string, tokens: (n: string) => string): string {
  return line.cost !== null ? moneyText(line.cost, currency) : tokens(tokensText(line.tokens));
}

export function resetSpendForTests(): void {
  entries.clear();
  readers.clear();
  pending.forEach((t) => clearTimeout(t));
  pending.clear();
  lastRefresh.clear();
}
