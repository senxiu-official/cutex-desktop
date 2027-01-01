// An agent named by a 后台操作 item (lib/backgroundOperations `agentId`): where it belongs — its project's name, or
// "" for 独立 — read from the host lists the store holds (lib/agentLook agentIndex), and opening it from the panel.
// Only the operation's own host is looked at. An archived agent is listed only once the host's archived agents are read
// (useArchivedAgents / ensureArchived).
import { agentIndex } from "./agentLook";
import { sidebarOf, useApp } from "../store";

type State = ReturnType<typeof useApp.getState>;

/** The agent's entry on `hostId` (an agent of another host with the same ID is not it). */
const entryOn = (s: State, hostId: string, agentId: string) => {
  const entry = agentIndex(s).get(agentId);
  return entry?.hostId === hostId ? entry : undefined;
};

/** The agent's project name, "" when it is in no project (独立), null while the host's lists do not have it. */
export function agentPlace(s: State, hostId: string, agentId: string): string | null {
  const entry = entryOn(s, hostId, agentId);
  if (!entry) return null;
  const projectId = entry.row?.projectId;
  if (!projectId) return "";
  const project = sidebarOf(s, hostId)?.projects?.projects.find((p) => p.project_id === projectId);
  return project?.presentation?.display_name || projectId;
}

/** The host has not read its archived agents yet, and the agent is not among those listed (it may be archived). */
export function agentMaybeUnread(s: State, hostId: string, agentId: string): boolean {
  return !!sidebarOf(s, hostId)?.archivedPending && !entryOn(s, hostId, agentId);
}

/**
 * Opens the agent (an archived one opens its history), reading the host's archived agents first when needed.
 * False when the host does not list it (deleted meanwhile, or its archived agents could not be read).
 */
export async function openOperationAgent(hostId: string, agentId: string): Promise<boolean> {
  if (agentMaybeUnread(useApp.getState(), hostId, agentId)) await useApp.getState().ensureArchived(hostId);
  const entry = entryOn(useApp.getState(), hostId, agentId);
  if (!entry) return false;
  await useApp.getState().openAgent(entry.session.cutexSessionId, hostId);
  return true;
}
