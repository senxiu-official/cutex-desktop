// The @ list's agents: candidates from the owner's host snapshots, ranked as the desktop composer ranks them.
import type { HostSessionRow, ProjectSummary, SessionResource } from "@cutex-desktop/protocol";
import { agentMentionMarkdown, parseAgentMentionHref } from "./agentMentions";
import { exactMatchFirst, isQuickChat, plainNameCompare, realAgentName } from "./names";

/**
 * What the @ list reads of a host's agent list: the desktop's sidebar snapshot (shared/ipc SidebarSnapshot) and the
 * phone's host summaries both fit. Only these fields are read.
 */
export interface MentionSidebar {
  active: readonly SessionResource[];
  hostRows?: Readonly<Record<string, Pick<HostSessionRow, "projectId" | "projectName" | "kind"> | undefined>>;
  projects?: { projects: readonly (Pick<ProjectSummary, "project_id" | "director_cutex_session_id" | "director_name"> & { presentation: Pick<ProjectSummary["presentation"], "display_name"> })[] } | null;
}
export interface MentionHost {
  id: string;
  label: string;
  instanceId?: string | null;
  connected: boolean;
  sidebar: MentionSidebar | null;
}
/** Name order of the lists (the desktop's follows the owner's name-order preference). */
export type NameCompare = (a: string, b: string) => number;
export interface AgentMentionCandidate {
  id: string;
  name: string;
  /** The agent's own name (names realAgentName): what the inserted link carries, so the agent reads its own name, not the owner's 显示名称. */
  wireName: string;
  label: string;
  hostId: string;
  hostLabel: string;
  hostInstanceId?: string | null;
  sameProject: boolean;
  /** Only a phonetic name hit. Literal matches precede these across all host directories. */
  pinyinOnly?: true;
  presence: "online" | "offline" | "unknown";
  session: SessionResource;
}

/** The desktop supplies a prefix matcher once its optional pronunciation data is ready. */
export type MentionNameMatch = (name: string) => boolean;

export function agentMentionMatch(needle: string, names: readonly (string | null | undefined)[], other: readonly (string | null)[], pinyin?: MentionNameMatch): "literal" | "pinyin" | null {
  const contains = (value: string | null | undefined) => value?.toLocaleLowerCase().includes(needle);
  if (!needle || names.some(contains) || other.some(contains)) return "literal";
  return pinyin && names.some(name => name && pinyin(name)) ? "pinyin" : null;
}

export function literalMentionFirst(a: AgentMentionCandidate, b: AgentMentionCandidate): number {
  return Number(!!a.pinyinOnly) - Number(!!b.pinyinOnly);
}

/** The recent-mention key of an agent (lib/agentPickerOptions recent memory, context "mention", host "*"). */
export const mentionRecentKey = (hostId: string, id: string): string => `${hostId}
${id}`;

/**
 * Only identities already returned in the user's authorized host snapshots are offered. Order (owner 2026-11-09):
 * literal before phonetic, then the current agent's project, then recent mentions (`recent`: mentionRecentKey values, newest first), then by
 * name. The query also matches the agent's project; quick chats outside a project show only when searched (or recent).
 */
export function agentMentionCandidates(hosts: readonly MentionHost[], currentHost: string, currentAgent: string, query: string, limit = 50, recent: readonly string[] = [], compare: NameCompare = plainNameCompare, pinyin?: MentionNameMatch): AgentMentionCandidate[] {
  const recentRank = new Map(recent.map((key, i) => [key, i]));
  const rankOf = (c: AgentMentionCandidate) => recentRank.get(mentionRecentKey(c.hostId, c.id)) ?? Infinity;
  const project = hosts.find(host => host.id === currentHost)?.sidebar?.hostRows?.[currentAgent]?.projectId;
  const needle = query.toLocaleLowerCase();
  const seen = new Set<string>();
  const candidates: AgentMentionCandidate[] = [];
  for (const host of hosts) for (const session of host.sidebar?.active ?? []) {
    const id = session.cutexSessionId;
    const key = mentionRecentKey(host.id, id);
    if ((host.id === currentHost && id === currentAgent) || seen.has(key) || session.visible === false || session.lifecycle === "retired" || !parseAgentMentionHref(`cutex:agent/${id}`)) continue;
    seen.add(key);
    const name = session.displayName || session.formalAgentName || id;
    const label = host.id === currentHost ? name : `${name}@${host.label}`;
    const row = host.sidebar?.hostRows?.[id];
    const projectId = row?.projectId ?? null;
    const projectName = projectId ? row?.projectName || host.sidebar?.projects?.projects.find(p => p.project_id === projectId)?.presentation.display_name || null : null;
    const match = agentMentionMatch(needle, [name, session.formalAgentName, session.threadName], [label, id, projectName], pinyin);
    if (!match) continue;
    if (!needle && !projectId && isQuickChat(session, row) && !recentRank.has(mentionRecentKey(host.id, id))) continue;
    candidates.push({ id, name, wireName: realAgentName(session) || name, label, hostId: host.id, hostLabel: host.label,
      ...(host.instanceId ? { hostInstanceId: host.instanceId } : {}),
      ...(match === "pinyin" && { pinyinOnly: true }),
      sameProject: !!project && host.id === currentHost && host.sidebar?.hostRows?.[id]?.projectId === project,
      // A phone snapshot may leave runtime out.
      presence: !host.connected ? "unknown" : session.runtime?.status === "online" ? "online" : session.runtime?.status === "offline" ? "offline" : "unknown",
      session,
    });
  }
  const sorted = candidates.sort((a, b) => literalMentionFirst(a, b) || Number(b.sameProject) - Number(a.sameProject) || rankOf(a) - rankOf(b) || compare(a.label, b.label) || a.id.localeCompare(b.id));
  return exactMatchFirst(sorted, query, c => [c.name, c.wireName, c.session.formalAgentName]).slice(0, Math.max(0, Math.min(100, limit)));
}

/**
 * What picking a candidate inserts (`hostId`: the conversation's host): another host's agent carries its host. The link's
 * label is the agent's own name (owner 2026-11-05); the chip still draws the current 显示名称 from the id.
 */
export function agentMentionInsert(agent: Pick<AgentMentionCandidate, "id" | "name" | "hostId" | "hostLabel" | "hostInstanceId"> & Partial<Pick<AgentMentionCandidate, "wireName">>, hostId: string): string {
  return agentMentionMarkdown(agent.wireName || agent.name, agent.id, agent.hostId === hostId ? null : agent.hostLabel, agent.hostInstanceId);
}
