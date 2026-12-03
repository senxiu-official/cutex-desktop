// The standalone agents a 个人助理 created (owner 2026-11-30): sessions of the assistant's host outside every project
// whose cutex `createdBy` names the assistant's own agent. Newest activity first; a name search.
import type { SidebarSnapshot } from "../../../../shared/ipc";
import { buildSidebar, shownName, type AgentRow } from "../../lib/sidebar";
import { compareRecent } from "../../lib/offlineAgents";

export const CREATED_PAGE = 20;

/** `lastOf`: a row's last activity as the sidebar shows it (lib/offlineAgents lastSeen). */
export function createdStandalone(snapshot: SidebarSnapshot | null, hostId: string, assistantSession: string | null | undefined, lastOf: (row: AgentRow) => number = (r) => r.lastActivity): AgentRow[] {
  if (!snapshot || !assistantSession) return [];
  const group = buildSidebar(snapshot, { hostId }).groups.find((g) => g.kind === "independent");
  if (!group) return [];
  const mine = (r: AgentRow) => r.session.createdBy?.kind === "agent" && r.session.createdBy.cutexSessionId === assistantSession;
  return [...group.online, ...group.offline].filter(mine).sort(compareRecent(lastOf));
}

export function searchCreated(rows: readonly AgentRow[], query: string): AgentRow[] {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => shownName(r).toLowerCase().includes(q) || r.name.toLowerCase().includes(q)) : [...rows];
}
