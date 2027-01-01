import { agentMentionMarkdown, realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { PEER_ID } from "../../../shared/peers";
import { scopeHosts } from "../../../shared/hosts";
import { sidebarOf, type useApp } from "../store";
import { activeRow } from "../store/selectors";
import { hostDaemon } from "./hostScope";

type App = ReturnType<typeof useApp.getState>;

export function mentionSessionOn(state: App, hostId: string, id: string) {
  const snapshot = sidebarOf(state, hostId);
  const active = activeRow(snapshot, id);
  return (active?.visible !== false ? active : null)
    ?? snapshot?.retired?.find(row => row.cutexSessionId === id && row.visible !== false) ?? null;
}

/** A bare link is relative to its conversation. An explicit address must first identify a unique connected host. */
export function mentionTargetHost(state: App, receiver: string, id: string, label: string | null, instanceId?: string | null, allowOutsideScope = false): string | null {
  if (!label) return !instanceId && mentionSessionOn(state, receiver, id) ? receiver : null;
  if (instanceId && !PEER_ID.test(instanceId)) return null;
  const matching = state.hosts?.hosts?.filter(host => instanceId
    ? connectedInstance(state, host.id) === instanceId
    : host.label === label || host.id === label);
  if (matching?.length !== 1) return null;
  const host = matching[0]!.id;
  if (hostDaemon(state, host)?.kind !== "connected") return null;
  if (!allowOutsideScope && state.hosts?.scope && host !== state.hosts.active && !scopeHosts(state.hosts).includes(host)) return null;
  return mentionSessionOn(state, host, id) ? host : null;
}

/** A clipboard link leaves the conversation, so bind it to the verified host instance. */
export function copyResolvedAgentMention(state: App, hostId: string, session: NonNullable<ReturnType<typeof mentionSessionOn>>): string {
  const host = state.hosts?.hosts?.find(host => host.id === hostId);
  const instanceId = host ? connectedInstance(state, hostId) : null;
  const name = realAgentName(session) || session.cutexSessionId;
  if (!host || !instanceId || !PEER_ID.test(instanceId)) return `@${session.displayName || name}`;
  return agentMentionMarkdown(name, session.cutexSessionId, host.label || host.id, instanceId);
}

function connectedInstance(state: App, hostId: string): string | null {
  const daemon = hostDaemon(state, hostId);
  return daemon?.kind === "connected" ? daemon.instanceId ?? null : null;
}
