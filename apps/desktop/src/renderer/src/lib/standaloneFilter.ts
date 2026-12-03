// The 独立智能体 group's filter row (owner 2026-11-30): 全部 · 我创建的 · each 个人助理 that created agents there. Who created
// an agent is cutex's session `createdBy` (session-created-by: `{kind:"owner"}` or `{kind:"agent", cutexSessionId}`);
// an agent made by a PA names the PA's own agent, which lib/paNames knows from the host's PA list. Nothing is guessed:
// a session without `createdBy` (older cutex, older sessions) is only under 全部. The row shows only while at least one
// agent of the group was made by a PA; the choice is kept per group (prefs `standaloneFilters`, host keys).
import type { AgentRow } from "./sidebar";
import { paAgentOf, type PaAgentEntry } from "./paNames";

/** "all", "owner", or "pa:" + the PA's assistant id. */
export type StandaloneFilter = "all" | "owner" | `pa:${string}`;

export function readStandaloneFilter(value: unknown): StandaloneFilter {
  if (value === "owner") return "owner";
  if (typeof value === "string" && /^pa:[\w.:-]{1,128}$/.test(value)) return value as StandaloneFilter;
  return "all";
}

/** The stored choices: only valid, non-default ones (prefs migration). */
export function migrateStandaloneFilters(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const f = readStandaloneFilter(v);
    if (k && k.length <= 512 && f !== "all") out[k] = f;
  }
  return out;
}

/** The PA whose agent created `session` on `hostId` (its createdBy names a PA's agent), if any. */
export function creatorAssistant(session: Pick<AgentRow["session"], "createdBy">, hostId: string): PaAgentEntry | undefined {
  const by = session.createdBy;
  if (!by || by.kind !== "agent" || !by.cutexSessionId) return undefined;
  return paAgentOf(hostId, by.cutexSessionId);
}

export interface StandaloneFilterOptions {
  all: number;
  owner: number;
  /** PAs that created agents of the group, by name; each with how many. */
  assistants: { entry: PaAgentEntry; count: number }[];
}

/** The row's choices for a group's agents on `hostId`; null when none of them was created by a PA (no row). */
export function standaloneFilterOptions(rows: readonly AgentRow[], hostId: string): StandaloneFilterOptions | null {
  let owner = 0;
  const byPa = new Map<string, { entry: PaAgentEntry; count: number }>();
  for (const r of rows) {
    if (r.session.createdBy?.kind === "owner") owner++;
    const pa = creatorAssistant(r.session, hostId);
    if (!pa) continue;
    const e = byPa.get(pa.assistantId) ?? { entry: pa, count: 0 };
    e.count++;
    byPa.set(pa.assistantId, e);
  }
  if (byPa.size === 0) return null;
  const assistants = [...byPa.values()].sort((a, b) => a.entry.name.localeCompare(b.entry.name) || a.entry.assistantId.localeCompare(b.entry.assistantId));
  return { all: rows.length, owner, assistants };
}

/** The choice in effect: a stored PA that no longer created any agent here (or no row at all) falls back to 全部. */
export function effectiveStandaloneFilter(stored: unknown, options: StandaloneFilterOptions | null): StandaloneFilter {
  if (!options) return "all";
  const f = readStandaloneFilter(stored);
  if (f.startsWith("pa:") && !options.assistants.some((a) => `pa:${a.entry.assistantId}` === f)) return "all";
  return f;
}

export function matchesStandaloneFilter(row: AgentRow, hostId: string, filter: StandaloneFilter): boolean {
  if (filter === "all") return true;
  if (filter === "owner") return row.session.createdBy?.kind === "owner";
  return `pa:${creatorAssistant(row.session, hostId)?.assistantId ?? ""}` === filter;
}
