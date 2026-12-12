// The @ list's agents on hosts this desktop is not connected to (delegation 727c85, owner 2026-12-10: on the desktop
// connected to Remote, @Griffin — an agent of HOST-A — stayed plain text). The list reads only the hosts this desktop
// is connected to (cutex-client mentions agentMentionCandidates); an agent of a host that is missing here or offline
// was never offered. The focus host's peer directory (`GET /v2/peers/{id}/agents`, cutex's last cached copy when the
// peer does not answer) names them: they are offered after the connected hosts' agents, inserted as a reference
// (`[@Griffin@HOST-A](cutex:agent/<id>@HOST-A)`) and never carry access (sharing needs the agent's own host).
import type { SessionResource } from "@cutex-desktop/protocol";
import { mentionRecentKey, parseAgentMentionHref, plainNameCompare, type AgentMentionCandidate, type NameCompare } from "@cutex-desktop/cutex-client/mentions";
import type { PeerRemoteAgent } from "../../../shared/peers";

/** A peer of the focus host and its agent directory. `connectedHere`: this desktop is connected to that host itself. */
export interface PeerDirectory {
  peerId: string;
  label: string;
  connectedHere: boolean;
  agents: readonly PeerRemoteAgent[];
}

/** The prefix of a peer-directory candidate's host id: never a host id of this desktop (no access, no host calls). */
export const PEER_MENTION_HOST = "peer:";
export const isPeerMention = (agent: { hostId: string }): boolean => agent.hostId.startsWith(PEER_MENTION_HOST);


/**
 * Candidates from peer directories, for agents not already offered (`known`: ids of the connected hosts' candidates and
 * the current agent). A peer this desktop is connected to is skipped (its own list already has its agents). Order:
 * recent mentions, then by name; at most `limit`.
 */
export function peerMentionCandidates(dirs: readonly PeerDirectory[], query: string, known: ReadonlySet<string>, recent: readonly string[] = [], compare: NameCompare = plainNameCompare, limit = 20): AgentMentionCandidate[] {
  const needle = query.toLocaleLowerCase();
  const rank = new Map(recent.map((key, i) => [key, i]));
  const seen = new Set(known);
  const out: AgentMentionCandidate[] = [];
  for (const dir of dirs) {
    if (dir.connectedHere || !dir.label.trim()) continue;
    const hostId = PEER_MENTION_HOST + dir.peerId;
    for (const agent of dir.agents) {
      const id = agent.cutexSessionId;
      if (typeof id !== "string" || parseAgentMentionHref(`cutex:agent/${id}`) !== id || seen.has(id)) continue;
      const name = (agent.name ?? "").trim() || agent.short || id;
      const label = `${name}@${dir.label}`;
      if (needle && ![label, name, id].some(v => v.toLocaleLowerCase().includes(needle))) continue;
      seen.add(id);
      // Only id / name / avatar are read for a list row and the inserted link.
      const session = { cutexSessionId: id, displayName: name, formalAgentName: agent.name ?? null, avatar: agent.avatar ?? null } as unknown as SessionResource;
      out.push({ id, name, wireName: name, label, hostId, hostLabel: dir.label, sameProject: false,
        presence: agent.status === "offline" ? "offline" : agent.status === "idle" || agent.status === "busy" ? "online" : "unknown", session });
    }
  }
  const rankOf = (c: AgentMentionCandidate) => rank.get(mentionRecentKey(c.hostId, c.id)) ?? Infinity;
  return out.sort((a, b) => rankOf(a) - rankOf(b) || compare(a.label, b.label) || a.id.localeCompare(b.id)).slice(0, Math.max(0, limit));
}
