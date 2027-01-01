import { scopeHosts } from "../../../shared/hosts";
import { sidebarOf, useApp } from "../store";
import { activeRow, indexedRow } from "../store/selectors";
import type { SessionRow } from "./viewHost";
import { peerHostIn } from "./crossHost";

export function directSenderSession(state: ReturnType<typeof useApp.getState>, hostId: string, id: string): SessionRow | null {
  const sidebar = sidebarOf(state, hostId);
  if (!sidebar || sidebar.cached) return null;
  const session = activeRow(sidebar, id) ?? indexedRow(sidebar.retired, id);
  return session && session.visible !== false ? session : null;
}

/** Same-id sessions on another connection never qualify. Recheck this at click time as well. */
export function directPeerHost(state: ReturnType<typeof useApp.getState>, instanceId: string | null, id: string): string | null {
  const direct = peerHostIn(state, instanceId, { unique: true })?.hostId;
  const hosts = state.hosts;
  if (!direct || (hosts?.scope && direct !== hosts.active && !scopeHosts(hosts).includes(direct))) return null;
  return directSenderSession(state, direct, id) ? direct : null;
}
