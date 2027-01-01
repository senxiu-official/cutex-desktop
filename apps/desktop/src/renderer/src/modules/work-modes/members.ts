// The project's members as 构筑's editor offers them (a rule's side, a member's state): the project host's sidebar list,
// active agents whose host row names this project. The host checks membership again when a loadout is saved.
import { useMemo } from "react";
import { sidebarOf, useApp } from "../../store";
import type { SidebarSnapshot } from "../../../../shared/ipc";

export interface Member { id: string; name: string }

export function membersOf(snapshot: SidebarSnapshot | null, projectId: string): Member[] {
  if (!snapshot) return [];
  return snapshot.active
    .filter((s) => snapshot.hostRows[s.cutexSessionId]?.projectId === projectId)
    .map((s) => ({ id: s.cutexSessionId, name: s.displayName || s.cutexSessionId }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function useMembers(hostId: string, projectId: string): Member[] {
  const snapshot = useApp((s) => sidebarOf(s, hostId));
  return useMemo(() => membersOf(snapshot, projectId), [snapshot, projectId]);
}
