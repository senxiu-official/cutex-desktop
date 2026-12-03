// 花费 on the desktop (owner 2026-12-03: the phone shows each project's and agent's cost, the desktop too): the usage
// ledger of the host a project / agent lives on, last 7 days (@cutex-desktop/cutex-client/spend does the sums, shared
// with the phone). One report per host and grouping serves every project or agent of that host; kept a few minutes and
// shared by every reader (project page, conversation headers), so opening panes does not ask cutex again.
import { useEffect, useSyncExternalStore } from "react";
import { agentSpend, AGENT_SPEND_GROUP, moneyText, PROJECT_SPEND_GROUPS, projectSpend, spendWindow, tokensText, type ProjectSpend, type Spend, type SpendLine, type SpendReport } from "@cutex-desktop/cutex-client/spend";
import type { UsageDimension } from "../../../shared/ipc";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { api, apiFor } from "../bridge";
import { featuresOf, useApp } from "../store";

/** cutex's usage ledger (`GET /v2/usage`); the 用量 page asks for the same. */
export const USAGE_LEDGER_FEATURE = "usage-ledger";
/** How long a report is reused before the next reader asks again. */
const FRESH_MS = 3 * 60_000;

type Entry = { at: number; report: SpendReport | null | undefined; loading: boolean };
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
  (hostId === focus ? api : apiFor(hostId))
    .usage({ from, to, groupBy: [...groupBy] })
    .then(
      (report) => entries.set(key, { at: Date.now(), report, loading: false }),
      // A failed read: nothing shown (as on the phone); the next reader after FRESH_MS tries again.
      () => entries.set(key, { at: Date.now(), report: prev?.report ?? null, loading: false }),
    )
    .finally(emit);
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
    if (on) load(hostId!, focus, groupBy, new Date());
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
}
