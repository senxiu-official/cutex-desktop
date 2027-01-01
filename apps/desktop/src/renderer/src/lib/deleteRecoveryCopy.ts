// cutex `delete-keeps-recovery-copy` (audit 2B, r349): deleting ONE Claude agent moves its native files (transcript,
// sidecars, tasks/, file-history/ and account-switch copies) into a recovery copy under runtime/session-deletes/; after
// 14 days it is listed under 设置 → 存储 → 手动清理 → 旧备份 and deleted only when picked there. The flag says nothing
// about other runtimes, and project deletes keep no copy whatever the flag. Without the flag (r348 and older) a Claude
// agent's transcript stays in its account folder untouched. So the agent confirmations mention the recovery copy only
// when the host has the flag AND every agent being deleted is a Claude agent; otherwise they say only that the app
// cannot restore it.
import { featuresOf, useApp } from "../store";
import { agentFeaturesOf } from "./agentFeatures";

export const DELETE_KEEPS_RECOVERY_COPY_FEATURE = "delete-keeps-recovery-copy";

type AgentLike = Parameters<typeof agentFeaturesOf>[0];

/**
 * Whether deleting `agents` on `hostId` keeps a recovery copy of each: the host's flag, and every one a Claude agent
 * (an unknown agent counts as not). An empty list is false.
 */
export function keepsRecoveryCopy(hostId: string | null | undefined, agents: readonly AgentLike[], features?: ReadonlySet<string>): boolean {
  if (!(features ?? featuresOf(useApp.getState(), hostId)).has(DELETE_KEEPS_RECOVERY_COPY_FEATURE)) return false;
  return agents.length > 0 && agents.every((a) => !!a && agentFeaturesOf(a).runtime === "claude");
}
