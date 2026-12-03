// 个人助理 names on their agents (owner 2026-11-28, PA 小爱). cutex r299 names a PA's session after the PA row id
// ("pa-cc6ad18163d0468f92bd5ad861e34449") and keeps the name the owner gave in the PA record; its project is the PA's
// coordination project (display name = the PA's name, badge "PA"). The app shows the record's name on the agent
// wherever a session's display name is shown (header, sidebar, mentions, roster: store.ts preparedSidebar) while the
// session still has that placeholder; once cutex names the session itself (r301, or the owner's 重命名, which writes
// the session's display name too), the session's own name is used. A leaf module: store.ts reads it, and
// lib/personalAssistantStore fills it from each host's PA list.
import { create } from "zustand";
import { hostKey } from "./hostKeys";

export interface PaAgentEntry {
  sessionId: string | null;
  assistantId: string;
  coordinationProjectId: string;
  name: string;
  /** The name this app showed for the agent before the PA was renamed (replaced like the placeholder). */
  was?: string;
  /**
   * r301 hosts (the PA list carries `lifecycle`): cutex archives the whole assistant and renames its agent with it, so
   * the app goes through the assistant for both.
   */
  lifecycle?: string;
}

const byHost = new Map<string, readonly PaAgentEntry[]>();
/** Bumped on every change: the sidebar re-reads `paHostKeys` when it moves. */
export const usePaAgentsVersion = create<{ version: number }>(() => ({ version: 0 }));
const bump = () => usePaAgentsVersion.setState((s) => ({ version: s.version + 1 }));

/** A session name cutex made up from the PA row id (r299), not one anybody chose. */
export function isPlaceholderPaName(name: string, assistantId: string): boolean {
  const n = name.trim();
  return n === assistantId || /^pa-[0-9a-f]{16,}$/i.test(n);
}

/** Records one host's PAs; true when anything the sidebar draws changed. */
export function setPaAgents(hostId: string, entries: readonly PaAgentEntry[]): boolean {
  const old = byHost.get(hostId) ?? [];
  const strip = (list: readonly PaAgentEntry[]) => JSON.stringify(list.map(({ sessionId, assistantId, coordinationProjectId, name, lifecycle }) => ({ sessionId, assistantId, coordinationProjectId, name, lifecycle })));
  if (strip(entries) === strip(old)) return false;
  const next = entries.map(({ sessionId, assistantId, coordinationProjectId, name, lifecycle }) => {
    const prior = old.find((e) => e.assistantId === assistantId);
    const was = prior && prior.name !== name ? prior.name : prior?.was;
    return { sessionId, assistantId, coordinationProjectId, name, ...(was !== undefined && was !== name && { was }), ...(lifecycle !== undefined && { lifecycle }) };
  });
  if (next.length) byHost.set(hostId, next);
  else byHost.delete(hostId);
  bump();
  return true;
}

export function forgetPaAgents(hostId?: string): void {
  if (hostId === undefined ? byHost.size === 0 : !byHost.has(hostId)) return;
  if (hostId === undefined) byHost.clear();
  else byHost.delete(hostId);
  bump();
}

/** The PA whose agent `sessionId` is on `hostId`, if any. */
export function paAgentOf(hostId: string, sessionId: string): PaAgentEntry | undefined {
  return byHost.get(hostId)?.find((e) => e.sessionId === sessionId);
}

/** The name to show for a session that still has cutex's placeholder name, else null (the session's own name stands). */
export function paShownName(hostId: string, session: { cutexSessionId: string; displayName: string; displayNameOverride?: string | null }): string | null {
  const pa = paAgentOf(hostId, session.cutexSessionId);
  if (!pa || !pa.name.trim() || session.displayNameOverride?.trim()) return null;
  if (session.displayName === pa.name) return null;
  return isPlaceholderPaName(session.displayName, pa.assistantId) || (pa.was !== undefined && session.displayName === pa.was) ? pa.name : null;
}

/** Host keys of every PA agent and of every PA coordination project (lib/sidebarAssistants). */
export function paHostKeys(): { agents: Map<string, PaAgentEntry & { hostId: string }>; projects: Set<string> } {
  const agents = new Map<string, PaAgentEntry & { hostId: string }>();
  const projects = new Set<string>();
  for (const [hostId, list] of byHost) {
    for (const e of list) {
      if (e.sessionId) agents.set(hostKey(hostId, e.sessionId), { ...e, hostId });
      if (e.coordinationProjectId) projects.add(hostKey(hostId, e.coordinationProjectId));
    }
  }
  return { agents, projects };
}
