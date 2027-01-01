// The hosts a view reads (multi-host P1): the focus host, and the open agent's host when it is another
// one (an agent of another host in the scope opens in place). Names / statuses of agents mentioned in
// the open conversation (delegation cards, bus messages, parties) come from both hosts' sidebars.
import { useMemo } from "react";
import type { SidebarSnapshot } from "../../../shared/ipc";
import { sidebarOf, useApp } from "../store";
import { indexedRow } from "../store/selectors";
import { convHostOf, useConvScope, useConvSidebar } from "./conversationScope";
import { realNameTip } from "./agentAlias";

export type SessionRow = SidebarSnapshot["active"][number];

/** Active + archived agents of the given sidebars (later ones win on equal ids). */
export function rowsOf(...sidebars: (SidebarSnapshot | null | undefined)[]): SessionRow[] {
  const byId = new Map<string, SessionRow>();
  for (const sidebar of sidebars) for (const r of [...(sidebar?.retired ?? []), ...(sidebar?.active ?? [])]) byId.set(r.cutexSessionId, r);
  return [...byId.values()];
}

/**
 * The one agent named `name` in these sidebars: a live agent wins over retired namesakes (a member replaced or retired
 * under the same name, owner 2026-12-09); null when none or several live agents (or, with none live, several retired)
 * carry it.
 */
export function rowByName(name: string, ...sidebars: (SidebarSnapshot | null | undefined)[]): SessionRow | null {
  return rowNamed(name, (r) => r.displayName, sidebars)
    // The formal name agents address it by (agent_list, agent_delegate) after the owner gave it a 显示名称 (owner 2026-12-11).
    ?? rowNamed(name, (r) => r.formalAgentName, sidebars);
}

function rowNamed(name: string, nameOf: (r: SessionRow) => string | null | undefined, sidebars: (SidebarSnapshot | null | undefined)[]): SessionRow | null {
  const live = new Map<string, SessionRow>(), retired = new Map<string, SessionRow>();
  for (const sidebar of sidebars) {
    for (const r of sidebar?.retired ?? []) if (nameOf(r) === name) retired.set(r.cutexSessionId, r);
    for (const r of sidebar?.active ?? []) if (nameOf(r) === name) live.set(r.cutexSessionId, r);
  }
  for (const id of live.keys()) retired.delete(id);
  const pick = live.size > 0 ? live : retired;
  return pick.size === 1 ? [...pick.values()][0]! : null;
}

/** The agents of the focus host and of the open agent's host (the latter wins on equal ids; lib/conversationScope). */
export function useViewRows(): SessionRow[] {
  const focus = useApp((s) => s.sidebar);
  const selected = useConvSidebar();
  return useMemo(() => (focus === selected ? rowsOf(focus) : rowsOf(focus, selected)), [focus, selected]);
}

/**
 * One agent row of `hostId` (the agent's host: a conversation's scope host, else the open agent's) or,
 * failing that, of the focus host (non-React selectors).
 */
export function viewRow(s: Parameters<typeof sidebarOf>[0], hostId: string, id: string): SessionRow | undefined {
  const find = (sidebar: SidebarSnapshot | null) => indexedRow(sidebar?.active, id) ?? indexedRow(sidebar?.retired, id);
  const host = sidebarOf(s, hostId);
  return find(host) ?? (host === s.sidebar ? undefined : find(s.sidebar));
}

/**
 * The name the owner knows a sender by: its sidebar name (alias > formal name, read fresh), with the formal
 * name under an alias as `real` (a tooltip). Anyone the sidebar does not hold (a service, another host's
 * agent, a deleted one) keeps `name`, what the host reported. Display only: agents still see the formal name.
 */
export function useSenderName(id: string | null | undefined, name: string): { name: string; real: string | null } {
  const conv = useConvScope();
  const shown = useApp((s) => (id ? viewRow(s, convHostOf(conv, s), id)?.displayName : undefined));
  const real = useApp((s) => {
    const row = id ? viewRow(s, convHostOf(conv, s), id) : undefined;
    return row ? realNameTip(row) : null;
  });
  return { name: shown || name, real };
}
