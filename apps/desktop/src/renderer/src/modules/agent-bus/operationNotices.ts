// cutex `operation-notice-switches-v1` (r357; owner 2026-12-28, "减少打扰"): host-level switches for the routine
// operation notices cutex posts into agent conversations — members going online / offline / restarting, model /
// effort / fast / service-tier changes, and (`serviceChanges`, a later host) service setting / start / stop changes
// (SERVICE_CHANGED). A host without `serviceChanges` in its view shows only the first two rows. Off = this host's newly formed notice batches of only that kind are not
// delivered (business facts are still recorded; queued notices are untouched; a batch with anything else — a startup
// failure, a permission / account change, an archive — is always sent). Older hosts lack the feature: no section.
import type { GlobalSettings, OperationNoticeSwitches } from "../../../../shared/ipc";

export const OPERATION_NOTICE_SWITCHES_FEATURE = "operation-notice-switches-v1";

export type OperationNoticeKind = keyof OperationNoticeSwitches;
export const OPERATION_NOTICE_KINDS: readonly OperationNoticeKind[] = ["memberLifecycle", "runtimeSettings", "serviceChanges"];

/** The switches this host's view carries: the first two always, `serviceChanges` only when the host reports it. */
export function operationNoticeKinds(settings: Pick<GlobalSettings, "agentBus" | "agentBusDefault"> | null | undefined): readonly OperationNoticeKind[] {
  const raw = settings?.agentBus?.operationNotices;
  return OPERATION_NOTICE_KINDS.filter((kind) => kind !== "serviceChanges" || typeof raw?.serviceChanges === "boolean");
}

/** The host's switches, or null when its settings carry none (an old host or a partial view). A missing or non-boolean
 *  switch reads as on, as cutex does. */
export function readOperationNotices(settings: Pick<GlobalSettings, "agentBus" | "agentBusDefault"> | null | undefined): Required<OperationNoticeSwitches> | null {
  const raw = settings?.agentBus?.operationNotices;
  if (!raw || typeof raw !== "object") return null;
  return { memberLifecycle: raw.memberLifecycle !== false, runtimeSettings: raw.runtimeSettings !== false, serviceChanges: raw.serviceChanges !== false };
}

/** The defaults the host reports (all on when it reports none). */
export function operationNoticeDefaults(settings: Pick<GlobalSettings, "agentBus" | "agentBusDefault"> | null | undefined): Required<OperationNoticeSwitches> {
  const raw = settings?.agentBusDefault?.operationNotices;
  return { memberLifecycle: raw?.memberLifecycle !== false, runtimeSettings: raw?.runtimeSettings !== false, serviceChanges: raw?.serviceChanges !== false };
}
