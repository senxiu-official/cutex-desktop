// r307: the project creations the owner approved on this desktop in this run (any surface: 审批, the assistant's
// conversation, À LA UNE). Until cutex publishes the project — its receipt in the owner's project-actions list —
// À LA UNE shows them as 「已批准，正在建」 (Alice v2 12-01: approved → published → Director / first task).
import { useSyncExternalStore } from "react";

export interface ApprovedCreation {
  hostId: string;
  assistantId: string;
  actionId: string;
  projectId: string;
  name: string;
  at: number;
}

let approved: readonly ApprovedCreation[] = [];
const listeners = new Set<() => void>();

export function noteCreationApproved(entry: ApprovedCreation): void {
  approved = [...approved.filter((a) => !(a.hostId === entry.hostId && a.actionId === entry.actionId)), entry];
  listeners.forEach((l) => l());
}

export function useApprovedCreations(): readonly ApprovedCreation[] {
  return useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => approved);
}

/** Tests: forget them. */
export function resetApprovedCreations(): void {
  approved = [];
  listeners.forEach((l) => l());
}
