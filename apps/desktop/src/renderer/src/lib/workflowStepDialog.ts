// Which workflow run's hidden-step approvals are open (components/WorkflowStepApprovals; lib/workflowStepNeeds).
// One dialog at a time; opened from a 需要你 item (lib/attentionActivate). Store-free so the 需要你 surfaces import it
// without the dialog.
import { useSyncExternalStore } from "react";

export interface WorkflowStepDialogState { hostId: string; runId: string }

let state: WorkflowStepDialogState | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of [...listeners]) l(); };

export function openWorkflowStepApprovals(hostId: string, runId: string): void {
  state = { hostId, runId };
  emit();
}

export function closeWorkflowStepApprovals(): void {
  if (!state) return;
  state = null;
  emit();
}

export function workflowStepDialogNow(): WorkflowStepDialogState | null {
  return state;
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useWorkflowStepDialog(): WorkflowStepDialogState | null {
  return useSyncExternalStore(subscribe, workflowStepDialogNow, workflowStepDialogNow);
}
