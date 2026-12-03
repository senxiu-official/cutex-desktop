// A project pause on one member (cutex project run control, docs/management/project-table.md): the session resource's
// `pauseReasons` lists every hold — `{kind:"project", projectId, pauseId, epoch}` for each paused project the agent is
// a member of, beside `{kind:"agent"}` (the agent's own pause, also in `agentPause`) and `{kind:"asks"}`. A project
// pause is not an agent pause: `cutex/agent/resume` and the queue's resume do not lift it; only resuming the project
// (`POST /v2/projects/{id}/resume` with its pauseId and epoch) does, and that resumes every member. `afterTurn` lets a
// running turn finish, so a member can be paused with a turn still running. Absent on older hosts: no reasons.

export interface ProjectPauseReason {
  projectId: string;
  pauseId: string;
  epoch: number;
}

/** The project reasons of a session resource (anything malformed is left out). */
export function projectPauseReasons(resource: unknown): ProjectPauseReason[] {
  const list = resource && typeof resource === "object" ? (resource as { pauseReasons?: unknown }).pauseReasons : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((r): ProjectPauseReason[] => {
    if (!r || typeof r !== "object") return [];
    const v = r as Record<string, unknown>;
    if (v.kind !== "project" || typeof v.projectId !== "string" || !v.projectId || typeof v.pauseId !== "string" || !v.pauseId) return [];
    return [{ projectId: v.projectId, pauseId: v.pauseId, epoch: typeof v.epoch === "number" && Number.isSafeInteger(v.epoch) && v.epoch >= 0 ? v.epoch : 0 }];
  });
}

/** A turn is still running on the member (cutex lets it finish behind an afterTurn pause). */
export function turnRunning(resource: unknown): boolean {
  const runtime = resource && typeof resource === "object" ? (resource as { runtime?: { activeTurnId?: unknown; status?: unknown } }).runtime : undefined;
  return !!runtime && typeof runtime.activeTurnId === "string" && !!runtime.activeTurnId && runtime.status !== "offline";
}
