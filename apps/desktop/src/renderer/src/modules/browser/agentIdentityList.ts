// 「Maid 的身份」 as a long list (docs/ui/long-list.md; owner 2026-12-19 decisions 2 and 3): the card shows five live
// agents — open tabs first, then the most recently used — and 「全部（M）›」; the sub-page holds them all, in three ranges
// (在用 / 有 Cookie / 已归档; archived and agents no longer in their host's list are only under 已归档, never on the card),
// grouped by host (this computer first) and by name within a host.
import type { SessionResource } from "@cutex-desktop/protocol";
import { realAgentName } from "@cutex-desktop/cutex-client/mentions";
import type { BrowserAgentIdentityView } from "../../../../shared/browserIdentity";
import { LOCAL_HOST_ID } from "../../../../shared/hosts";
import { ON_PAGE } from "../../lib/listPages";

export type AgentIdScope = "live" | "cookies" | "archived";

/** One agent identity with what the desktop knows of its agent. */
export type AgentIdRow = {
  view: BrowserAgentIdentityView;
  /** The shown name (alias > own name), else the name the identity was made with. */
  name: string;
  /** Its own name when the shown name is an alias (grey after the name). */
  formal: string | null;
  session: Pick<SessionResource, "cutexSessionId" | "avatar"> | null;
  /** Archived on its host. */
  retired: boolean;
  /** Its host's list is read and has no such agent. */
  gone: boolean;
  /** Sites with cookies; "failed"; undefined while reading. */
  sites: number | "failed" | undefined;
};

type AgentSession = Pick<SessionResource, "cutexSessionId" | "displayName" | "avatar"> & Partial<Pick<SessionResource, "formalAgentName" | "displayNameOverride" | "threadName">>;
type HostAgents = { active: readonly AgentSession[]; retired: readonly AgentSession[] } | null;

export function agentIdRows(views: readonly BrowserAgentIdentityView[], hostAgents: (hostId: string) => HostAgents, sites: Readonly<Record<string, number | "failed">>): AgentIdRow[] {
  return views.map((view) => {
    const bar = hostAgents(view.hostId);
    const active = bar?.active.find((r) => r.cutexSessionId === view.sessionId);
    const retired = active ? undefined : bar?.retired.find((r) => r.cutexSessionId === view.sessionId);
    const session = active ?? retired ?? null;
    const name = session?.displayName || view.agentName;
    const formal = session ? realAgentName(session) : null;
    return { view, name, formal: formal && formal !== name ? formal : null, session, retired: !!retired, gone: !!bar && !session, sites: sites[view.key] };
  });
}

export const isArchived = (row: AgentIdRow): boolean => row.retired || row.gone;

export function inScope(row: AgentIdRow, scope: AgentIdScope): boolean {
  if (scope === "archived") return isArchived(row);
  return !isArchived(row) && (scope === "live" || (typeof row.sites === "number" && row.sites > 0));
}

const byName = (a: AgentIdRow, b: AgentIdRow) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.view.key.localeCompare(b.view.key);

/** The card's order: an agent with open tabs first, then the most recently used. */
export const recentFirst = (a: AgentIdRow, b: AgentIdRow): number =>
  Number(b.view.openTabs > 0) - Number(a.view.openTabs > 0) || b.view.lastUsedAt - a.view.lastUsedAt || byName(a, b);

/** The five on the card: live agents only (archived ones are on the sub-page's 已归档). */
export function cardRows(rows: readonly AgentIdRow[]): AgentIdRow[] {
  return rows.filter((r) => !isArchived(r)).sort(recentFirst).slice(0, ON_PAGE);
}

/** The sub-page's order: this computer first, then by host; by name within a host. */
export function hostThenName(hostName: (hostId: string) => string) {
  return (a: AgentIdRow, b: AgentIdRow): number =>
    Number(b.view.hostId === LOCAL_HOST_ID) - Number(a.view.hostId === LOCAL_HOST_ID)
    || (a.view.hostId === b.view.hostId ? 0 : hostName(a.view.hostId).localeCompare(hostName(b.view.hostId), undefined, { numeric: true }) || a.view.hostId.localeCompare(b.view.hostId))
    || byName(a, b);
}

/** What the filter matches: the names a person sees and the host. */
export const agentIdText = (hostName: (hostId: string) => string) => (row: AgentIdRow): string[] => [row.name, row.formal ?? "", row.view.agentName, hostName(row.view.hostId)];

/** 「63 个存了 Cookie · 3 台主机」: the 全部 row's summary; the cookies count is the 有 Cookie range's (agents in use). */
export function agentIdSummary(rows: readonly AgentIdRow[]): { cookies: number; hosts: number } {
  return { cookies: rows.filter((r) => inScope(r, "cookies")).length, hosts: new Set(rows.map((r) => r.view.hostId)).size };
}
