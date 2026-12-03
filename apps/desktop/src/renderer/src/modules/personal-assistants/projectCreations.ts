// r307 an assistant's project creations waiting for the owner (cutex `personal-assistants-project-creation-v1`): the
// pending `personal_assistant_project_creation` approval cards of the assistant's host, for À LA UNE's decisions and the
// nav badge. Only the owner decides them (cutex owner_required): a connection that cannot decide approvals sees none.
// A host without the capability has no such cards: nothing changes there.
import { useEffect, useMemo } from "react";
import type { ApprovalRecord } from "../../../../shared/ipc";
import { PA_PROJECT_CREATION_FEATURE } from "../../../../shared/personalAssistants";
import { canDecideApprovals } from "../../lib/approvals";
import { useHostAccess } from "../../lib/hostAccess";
import { hostData } from "../../lib/hostScope";
import { pendingCreations } from "../../lib/paProjectCreation";
import { featuresOf, useApp } from "../../store";

const asked = new Set<string>();

/** The assistant's pending creation cards on `hostId` (its own host), oldest first. */
export function usePendingCreations(hostId: string, assistantId: string): ApprovalRecord[] {
  const features = useApp((s) => featuresOf(s, hostId));
  const access = useHostAccess(hostId);
  const on = features.has(PA_PROJECT_CREATION_FEATURE) && canDecideApprovals(features, access);
  const list = useApp((s) => (on ? (hostData(s, hostId)?.approvals ?? null) : null));
  const refresh = useApp((s) => s.refreshApprovalsOn);
  // A host whose list was never read here (not the focus host): read it once.
  useEffect(() => {
    if (!on || list !== null || asked.has(hostId)) return;
    asked.add(hostId);
    void refresh(hostId);
  }, [on, list, hostId, refresh]);
  return useMemo(() => {
    const ids = new Set(pendingCreations(list, assistantId).map((c) => c.approvalId));
    return (list ?? []).filter((r) => ids.has(r.approvalId)).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  }, [list, assistantId]);
}

/** Every assistant's pending creations on these hosts (the nav badge adds them to what waits). */
export function useCreationsWaiting(assistantsByHost: ReadonlyArray<readonly [hostId: string, assistantIds: readonly string[]]>): number {
  return useApp((s) => {
    let n = 0;
    for (const [hostId, ids] of assistantsByHost) {
      if (!featuresOf(s, hostId).has(PA_PROJECT_CREATION_FEATURE)) continue;
      const list = hostData(s, hostId)?.approvals;
      for (const id of ids) n += pendingCreations(list, id).length;
    }
    return n;
  });
}
