// Restore after an unclean stop (cutex runtime-restore-candidates, shared/runtimeRestore.ts): the
// owner brings back the agents that were online before a power loss / crash. Sequential on purpose
// (each start spawns a native runtime; cutex serialises launches anyway) and per agent, so one
// failure never hides the others.
import type { RestoreCandidate } from "../../../shared/runtimeRestore";
import { errorText } from "./legacyDelivery/agentMessages";
import { isHostBusyActionPending } from "./hostBusyActions";

export interface RestoreOutcome {
  cutexSessionId: string;
  displayName: string;
  /** null = no local error; pending actions are owned by the global host feedback. */
  error: string | null;
  pending?: boolean;
}

/** Start each agent in order; `start` is the ordinary `cutex/runtime/online`. */
export async function restoreSequentially(
  items: readonly RestoreCandidate[],
  start: (cutexSessionId: string) => Promise<unknown>,
  onProgress?: (done: number, total: number) => void,
): Promise<RestoreOutcome[]> {
  const outcomes: RestoreOutcome[] = [];
  for (const item of items) {
    let error: string | null = null;
    let pending = false;
    try {
      await start(item.cutexSessionId);
    } catch (e) {
      if (isHostBusyActionPending(e)) pending = true;
      else error = errorText(e instanceof Error ? e.message : e) ?? "failed";
    }
    outcomes.push({ cutexSessionId: item.cutexSessionId, displayName: item.displayName, error, ...(pending ? { pending } : {}) });
    onProgress?.(outcomes.length, items.length);
  }
  return outcomes;
}

/** The candidates the owner ticked, in list order. */
export function chosenCandidates(items: readonly RestoreCandidate[], chosen: ReadonlySet<string>): RestoreCandidate[] {
  return items.filter((item) => chosen.has(item.cutexSessionId));
}

/** Boot auto-online failure codes worded in the restore card (cutex r331 `autoOnlineFailure`); others show raw. */
const AUTO_ONLINE_FAILURE_KEYS = {
  maintenance_in_progress: "restore.failure.maintenance",
  workspace_migration_wait_timeout: "restore.failure.migrationTimeout",
  runtime_not_online: "restore.failure.notOnline",
  runtime_unavailable: "restore.failure.unavailable",
} as const;

type AutoOnlineState = Pick<RestoreCandidate, "autoOnlineFailure" | "autoOnlineWaiting">;

/** The terminal failure, using the reason as a failure on older hosts that omit the waiting flag. */
export function autoOnlineFailureOf(item: AutoOnlineState): { key: (typeof AUTO_ONLINE_FAILURE_KEYS)[keyof typeof AUTO_ONLINE_FAILURE_KEYS] } | { code: string } | null {
  if (item.autoOnlineWaiting === true) return null;
  const code = typeof item.autoOnlineFailure === "string" ? item.autoOnlineFailure.trim() : "";
  if (!code) return null;
  return code in AUTO_ONLINE_FAILURE_KEYS ? { key: AUTO_ONLINE_FAILURE_KEYS[code as keyof typeof AUTO_ONLINE_FAILURE_KEYS] } : { code };
}

/** Every candidate is a failed boot auto-online (no unclean stop): the card says that instead of 异常关机. */
export function onlyBootFailures(items: readonly AutoOnlineState[]): boolean {
  return items.length > 0 && items.every((i) => autoOnlineFailureOf(i) !== null);
}
