// Idle delivery stalls in 接下来 (cutex r359 idle-priority-stall): an idle agent's ride-along that cutex kept skipping.
// It goes before the delegations and messages behind it until cutex bypasses it (after about two minutes) or the owner
// holds it (暂缓). The admission `nextStep[].deliveryStall` is cutex's; this file only reads it.
import type { AdmissionDeliveryStall, AdmissionNextStep } from "@cutex-desktop/protocol";
import type { MessageKey } from "../i18n";

/** The stages cutex names (delivery_stall::STAGES); another stage shows its code. */
const STAGE_KEYS: Record<string, MessageKey> = {
  admissionStale: "queue.stall.stage.admissionStale",
  ownerHeld: "queue.stall.stage.ownerHeld",
  ownerCarry: "queue.stall.stage.ownerCarry",
  ownerFirst: "queue.stall.stage.ownerFirst",
  ownerPriority: "queue.stall.stage.ownerFirst",
  paused: "queue.stall.stage.paused",
  lease: "queue.stall.stage.lease",
  stopHold: "queue.stall.stage.stopHold",
  pauseGate: "queue.stall.stage.paused",
  notEligible: "queue.stall.stage.notEligible",
  maintenance: "queue.stall.stage.maintenance",
  projectionBlocked: "queue.stall.stage.projectionBlocked",
  continuationHeld: "queue.stall.stage.continuationHeld",
  busyHold: "queue.stall.stage.busyHold",
  imageBusy: "queue.stall.stage.busyHold",
  nativeWithheld: "queue.stall.stage.nativeWithheld",
  automaticBatch: "queue.stall.stage.automaticBatch",
  orderedAutomatic: "queue.stall.stage.automaticBatch",
  disposal: "queue.stall.stage.disposal",
  unobserved: "queue.stall.stage.unobserved",
  notSubmittable: "queue.stall.stage.notSubmittable",
  adapterCapability: "queue.stall.stage.adapterCapability",
  nativeOnly: "queue.stall.stage.nativeOnly",
  jobBatch: "queue.stall.stage.jobBatch",
  alarmCommit: "queue.stall.stage.alarmCommit",
  projectionFailed: "queue.stall.stage.projectionFailed",
  taskCapture: "queue.stall.stage.taskCapture",
  authorization: "queue.stall.stage.authorization",
  admissionUnavailable: "queue.stall.stage.admissionUnavailable",
  fenceBusy: "queue.stall.stage.fenceBusy",
  operationNotice: "queue.stall.stage.operationNotice",
  nativeReconcile: "queue.stall.stage.nativeReconcile",
};

export function stallStageKey(stage: string): MessageKey | null {
  return STAGE_KEYS[stage] ?? null;
}

/** This input's reported stall, if any. */
export function stallOf(nextStep: readonly AdmissionNextStep[] | null | undefined, inputId: string): AdmissionDeliveryStall | null {
  return nextStep?.find((item) => item.id === inputId)?.deliveryStall ?? null;
}

/** The stalled ride-along that still goes first (not bypassed): what the waiting rows behind it wait for. */
export function blockingStall(nextStep: readonly AdmissionNextStep[] | null | undefined): AdmissionNextStep | null {
  return nextStep?.find((item) => item.deliveryStall && !item.deliveryStall.bypassed) ?? null;
}

/** Whole minutes since the first skip (at least 1). */
export function stalledMinutes(stall: AdmissionDeliveryStall, now: number): number {
  const since = Date.parse(stall.since);
  return Number.isFinite(since) ? Math.max(1, Math.floor((now - since) / 60_000)) : 1;
}

/** How many stalled ride-alongs still go first (the folded 接下来 header's mark). */
export function stuckCount(nextStep: readonly AdmissionNextStep[] | null | undefined): number {
  return nextStep?.filter((item) => item.deliveryStall && !item.deliveryStall.bypassed).length ?? 0;
}
