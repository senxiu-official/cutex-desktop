// 花费 on the desktop (owner 2026-12-03: the phone shows each project's and agent's cost, the desktop too): the usage
// ledger of the host a project / agent lives on, last 7 days (@cutex-desktop/cutex-client/spend does the sums, shared
// with the phone). One report per host and grouping serves every project or agent of that host; kept a few minutes and
// shared by every reader (project page, conversation headers), so opening panes does not ask cutex again.
// New usage (an agent's turn ended, lib/usageSignal) refreshes the host's reports that are on screen, coalesced: one
// read per report a few seconds after the last turn, at most one per REFRESH_GAP_MS; an expired report (an empty one
// too) is read again by the next reader, on window focus, or on new usage.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { agentSpend, AGENT_SPEND_GROUP, localDay, moneyText, PROJECT_SPEND_GROUPS, projectSpend, spendWindow, tokensText, type ProjectSpend, type Spend, type SpendLine, type SpendReport } from "@cutex-desktop/cutex-client/spend";
import type { UsageDimension } from "../../../shared/ipc";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { api, apiFor } from "../bridge";
import { featuresOf, useApp } from "../store";
import { pastRanges, PROJECT_STATS_MEMBERS, projectStats, type ProjectStats, type StatsReport } from "./projectStats";
import { onAgentUsageChanged } from "./usageSignal";
import { agentUsage, agentUsageWindow, AGENT_USAGE_GROUP, type AgentUsage, type AgentUsageReport } from "./agentUsage";
import { settle } from "./resumeGate";

/** cutex's usage ledger (`GET /v2/usage`); the 用量 page asks for the same. */
export const USAGE_LEDGER_FEATURE = "usage-ledger";
/** How long a report is reused before the next reader asks again. */
const FRESH_MS = 3 * 60_000;
/**
 * A settled report (days before the host's recent 7 days) is kept this long. Past days only change when the host
 * relabels them at read time: a price edit, an agent moved to another project, an extra usage source scanned.
 */
export const SETTLED_MS = 60 * 60_000;
/** New usage waits this long for more turns to end before the reports are read again. */
export const REFRESH_DELAY_MS = 4_000;
/** At most one refresh of a host's reports per this long, however many turns end. */
export const REFRESH_GAP_MS = 30_000;

/** `again`: new usage came while the read ran; it is read once more after it. `settled`: past days, new usage leaves it. */
/** `failed`: the last read failed and there was no earlier report to keep (the agent page's 用量 says so, with 重试). */
type Entry = { at: number; report: SpendReport | null | undefined; loading: boolean; again?: boolean; settled?: boolean; failed?: boolean };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => {
  version += 1;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/**
 * What a report covers: `spend` = the 7 days ending the desktop's today (spendWindow); `host` = cutex's default range,
 * the 7 days ending the host's own today (its `to` says which day); `month` = the 30 days ending the desktop's today (the
 * agent page's 用量, lib/agentUsage); a fixed range of settled days (`settled`).
 */
export type ReportRange = "spend" | "host" | "month" | { from: string; to: string; settled: true };
const datesOf = (range: ReportRange, now: Date): { from?: string; to?: string } => (range === "spend" ? spendWindow(now) : range === "month" ? agentUsageWindow(now) : range === "host" ? {} : { from: range.from, to: range.to });
const keyOf = (hostId: string, groupBy: readonly string[], range: ReportRange, now: Date) => {
  const { from = "host", to = "host" } = datesOf(range, now);
  return `${hostId}|${groupBy.join(",")}|${from}|${to}`;
};

function load(hostId: string, focus: string, groupBy: readonly UsageDimension[], range: ReportRange, now: Date): void {
  const key = keyOf(hostId, groupBy, range, now);
  const settled = typeof range === "object";
  const prev = entries.get(key);
  if (prev && (prev.loading || Date.now() - prev.at < (settled ? SETTLED_MS : FRESH_MS))) return;
  entries.set(key, { at: prev?.at ?? 0, report: prev?.report, loading: true, settled });
  const done = (report: SpendReport | null, failed = false) => {
    const again = entries.get(key)?.again;
    entries.set(key, { at: Date.now(), report, loading: false, settled, ...(failed && !report ? { failed: true } : {}) });
    if (again) usageChanged(hostId);
  };
  (hostId === focus ? api : apiFor(hostId))
    .usage({ ...datesOf(range, now), groupBy: [...groupBy] })
    .then(
      (report) => done(report),
      // A failed read: nothing shown (as on the phone); the next reader after FRESH_MS tries again.
      () => done(prev?.report ?? null, true),
    )
    .finally(emit);
}

/** The reports on screen: key → its host, the focused host when it mounted, the grouping, range and how many readers. */
type Reader = { hostId: string; focus: string; groupBy: readonly UsageDimension[]; range: ReportRange; count: number };
const readers = new Map<string, Reader>();
const pending = new Map<string, ReturnType<typeof setTimeout>>();
const lastRefresh = new Map<string, number>();

function read(hostId: string | null): void {
  for (const r of readers.values()) if (hostId === null || r.hostId === hostId) load(r.hostId, r.focus, r.groupBy, r.range, new Date());
}

/** New usage on `hostId`: its reports expire, the ones on screen are read again (coalesced). */
function usageChanged(hostId: string): void {
  if (pending.has(hostId)) return;
  const at = Math.max(Date.now() + REFRESH_DELAY_MS, (lastRefresh.get(hostId) ?? -Infinity) + REFRESH_GAP_MS);
  pending.set(hostId, setTimeout(() => {
    pending.delete(hostId);
    lastRefresh.set(hostId, Date.now());
    for (const [key, e] of entries) {
      if (!key.startsWith(`${hostId}|`) || e.settled) continue;
      if (e.loading) e.again = true;
      else e.at = 0;
    }
    read(hostId);
  }, at - Date.now()));
}

onAgentUsageChanged(usageChanged);
// Back to the window: expired reports on screen are read again (one read each, as for a new reader).
// After the first frame back (lib/resumeGate).
if (typeof window !== "undefined") window.addEventListener("focus", () => settle("spend:focus", () => read(null)));

function addReader(key: string, hostId: string, focus: string, groupBy: readonly UsageDimension[], range: ReportRange): () => void {
  const r = readers.get(key);
  if (r) r.count += 1;
  else readers.set(key, { hostId, focus, groupBy, range, count: 1 });
  return () => {
    const cur = readers.get(key);
    if (cur && --cur.count <= 0) readers.delete(key);
  };
}

/** The host's report for `groupBy` over the last 7 days: undefined while the first read runs, null without a ledger. */
function useSpendReport(hostId: string | null, groupBy: readonly UsageDimension[], enabled = true, range: ReportRange = "spend"): SpendReport | null | undefined {
  return useSpendEntry(hostId, groupBy, enabled, range).report;
}

/** useSpendReport with whether the read failed (no report to show) and a retry that reads again now. */
function useSpendEntry(hostId: string | null, groupBy: readonly UsageDimension[], enabled: boolean, range: ReportRange): { report: SpendReport | null | undefined; failed: boolean; retry(): void } {
  const focus = useApp((s) => s.hosts?.active ?? LOCAL_HOST_ID);
  const ledger = useLedger(hostId);
  const on = !!hostId && enabled && ledger;
  const key = hostId ? keyOf(hostId, groupBy, range, new Date()) : "";
  useEffect(() => {
    if (!on) return;
    load(hostId!, focus, groupBy, range, new Date());
    return addReader(key, hostId!, focus, groupBy, range);
    // `groupBy` is one of the constants below; `range` is named by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, hostId, focus, key]);
  const report = useSyncExternalStore(subscribe, () => entries.get(key)?.report);
  const failed = useSyncExternalStore(subscribe, () => !!entries.get(key)?.failed);
  const retry = () => {
    if (!on) return;
    const e = entries.get(key);
    if (e && !e.loading) e.at = 0;
    load(hostId!, focus, groupBy, range, new Date());
    emit();
  };
  return on ? { report, failed, retry } : { report: null, failed: false, retry };
}

/** Whether the host keeps a usage ledger (`usage-ledger`): without one there is nothing to read. */
export const useUsageLedger = (hostId: string | null): boolean => useLedger(hostId);
const useLedger = (hostId: string | null) => useApp((s) => (hostId ? featuresOf(s, hostId).has(USAGE_LEDGER_FEATURE) : false));

/** Several settled reports of one host and grouping (null: none wanted): undefined until all have answered. */
function useSettledReports(hostId: string | null, groupBy: readonly UsageDimension[], ranges: readonly { from: string; to: string }[] | null): (SpendReport | null)[] | undefined {
  const focus = useApp((s) => s.hosts?.active ?? LOCAL_HOST_ID);
  const ledger = useLedger(hostId);
  const on = !!hostId && ledger && !!ranges;
  const now = new Date();
  const list = (ranges ?? []).map((r) => ({ from: r.from, to: r.to, settled: true as const }));
  const keys = on ? list.map((r) => keyOf(hostId!, groupBy, r, now)).join("\n") : "";
  useEffect(() => {
    if (!on) return;
    const off = list.map((r) => {
      load(hostId!, focus, groupBy, r, new Date());
      return addReader(keyOf(hostId!, groupBy, r, new Date()), hostId!, focus, groupBy, r);
    });
    return () => off.forEach((f) => f());
    // `keys` names every range; `groupBy` is a constant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, hostId, focus, keys]);
  const v = useSyncExternalStore(subscribe, () => version);
  return useMemo(() => {
    if (!on || !keys) return ranges ? [] : undefined;
    const reports = keys.split("\n").map((k) => entries.get(k)?.report);
    return reports.some((r) => r === undefined) ? undefined : (reports as (SpendReport | null)[]);
    // `v`: a read answered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, keys, v]);
}

/** A project's spend on its host. undefined: loading; null: nothing to show (no ledger, no usage, read failed). */
export function useProjectSpend(hostId: string | null, projectId: string, name: string): ProjectSpend | null | undefined {
  const byDay = useSpendReport(hostId, PROJECT_SPEND_GROUPS[0]);
  const byAgent = useSpendReport(hostId, PROJECT_SPEND_GROUPS[1]);
  if (byDay === undefined) return undefined;
  return projectSpend(byDay, byAgent ?? null, projectId, name, spendWindow(new Date()).to);
}

/**
 * A project's 统计 (the overview), on the host's own days. One report by [project, agent, day] serves every project of
 * the host: the recent 7 days ending the host's today (cutex's default range; read again on new usage, as the spend),
 * and with `past` (30 天 / 全部) the settled days before them back to the host's first recorded day, kept (SETTLED_MS)
 * and shared by every project of that host. A project with nothing in the 7 days reads the past too (its card can
 * still show 全部). undefined: loading; null: nothing to show.
 */
export function useProjectStats(hostId: string | null, projectId: string, name: string, past = false): ProjectStats | null | undefined {
  const recent = useSpendReport(hostId, PROJECT_STATS_MEMBERS, true, "host") as (StatsReport & { to?: string; recordingSince?: string | null }) | null | undefined;
  const today = recent?.to ?? spendWindow(new Date()).to;
  const since = recent?.recordingSince ? localDay(new Date(recent.recordingSince)) : null;
  const quiet = recent !== undefined && projectStats(recent, undefined, projectId, name, today, since) === null;
  const ranges = recent && (past || quiet) ? pastRanges(today, since) : null;
  const before = useSettledReports(hostId, PROJECT_STATS_MEMBERS, ranges);
  if (recent === undefined || (quiet && ranges && before === undefined)) return undefined;
  // The ledger sends every amount on each row (UsageReport); SpendReport names only the ones the spend sums.
  return projectStats(recent, before?.filter((r): r is SpendReport => !!r) as StatsReport[] | undefined, projectId, name, today, since);
}

/** An agent's (cutex session's) spend on its host; `enabled` false skips the read. */
export function useAgentSpend(hostId: string | null, agentId: string, enabled = true): Spend | null | undefined {
  const byDay = useSpendReport(hostId, AGENT_SPEND_GROUP, enabled);
  if (byDay === undefined) return undefined;
  return agentSpend(byDay, agentId, spendWindow(new Date()).to);
}

/**
 * An agent's usage of the last 30 days on its host (the agent page's 用量): one report by [agent, model, day] serves every
 * agent of the host, refreshed on new usage like the spend. `usage` undefined: loading; null: nothing to show (no ledger,
 * no usage in the 30 days, or the read failed: then `failed`, and `retry` reads again now).
 */
export function useAgentUsage(hostId: string | null, agentId: string): { usage: AgentUsage | null | undefined; /** The read failed (not: no usage). */ failed: boolean; retry(): void } {
  const { report, failed, retry } = useSpendEntry(hostId, AGENT_USAGE_GROUP, true, "month");
  const usage = useMemo(() => (report === undefined ? undefined : agentUsage(report as AgentUsageReport | null, agentId, agentUsageWindow(new Date()).to)), [report, agentId]);
  return { usage, failed, retry };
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
