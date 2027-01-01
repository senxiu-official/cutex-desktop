// The @ list's agents on hosts this desktop is not connected to (delegation 727c85, owner 2026-12-10: on the desktop
// connected to Remote, @Griffin — an agent of HOST-A — stayed plain text). The list reads only the hosts this desktop
// is connected to (cutex-client mentions agentMentionCandidates); an agent of a host that is missing here or offline
// was never offered. The receiving host's current peer directory supplies references with the peer instance ID.
import type { SessionResource } from "@cutex-desktop/protocol";
import { agentMentionMatch, literalMentionFirst, type MentionNameMatch, mentionRecentKey, parseAgentMentionHref, plainNameCompare, type AgentMentionCandidate, type NameCompare } from "@cutex-desktop/cutex-client/mentions";
import { PEER_ID, type PeerRemoteAgent } from "../../../shared/peers";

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
export type PeerMentionCandidate = AgentMentionCandidate & { peerAgent: PeerRemoteAgent };
export const peerMentionRow = (agent: AgentMentionCandidate): PeerRemoteAgent | null => (agent as Partial<PeerMentionCandidate>).peerAgent ?? null;


/**
 * Candidates from peer directories. A peer this desktop is connected to is skipped (its own list already has its agents). Order:
 * literal before phonetic, then recent mentions and name; at most `limit`.
 */
export function peerMentionCandidates(dirs: readonly PeerDirectory[], query: string, recent: readonly string[] = [], compare: NameCompare = plainNameCompare, limit = 20, pinyin?: MentionNameMatch): PeerMentionCandidate[] {
  const needle = query.toLocaleLowerCase();
  const rank = new Map(recent.map((key, i) => [key, i]));
  const seen = new Set<string>();
  const out: PeerMentionCandidate[] = [];
  for (const dir of dirs) {
    if (dir.connectedHere || !dir.label.trim()) continue;
    const hostId = PEER_MENTION_HOST + dir.peerId;
    for (const agent of dir.agents) {
      const id = agent.cutexSessionId;
      const key = mentionRecentKey(hostId, id);
      if (typeof id !== "string" || parseAgentMentionHref(`cutex:agent/${id}`) !== id || seen.has(key)) continue;
      const name = (agent.name ?? "").trim() || agent.short || id;
      const label = `${name}@${dir.label}`;
      const match = agentMentionMatch(needle, [name], [label, id], pinyin);
      if (!match) continue;
      seen.add(key);
      const session = { cutexSessionId: id, displayName: name, formalAgentName: agent.name ?? null } as unknown as SessionResource;
      out.push({ id, name, wireName: name, label, hostId, hostLabel: dir.label, sameProject: false, peerAgent: agent,
        ...(PEER_ID.test(dir.peerId) ? { hostInstanceId: dir.peerId } : {}),
        ...(match === "pinyin" && { pinyinOnly: true }),
        presence: agent.status === "offline" ? "offline" : agent.status === "idle" || agent.status === "busy" ? "online" : "unknown", session });
    }
  }
  const rankOf = (c: AgentMentionCandidate) => rank.get(mentionRecentKey(c.hostId, c.id)) ?? Infinity;
  return out.sort((a, b) => literalMentionFirst(a, b) || rankOf(a) - rankOf(b) || compare(a.label, b.label) || a.id.localeCompare(b.id)).slice(0, Math.max(0, limit));
}
