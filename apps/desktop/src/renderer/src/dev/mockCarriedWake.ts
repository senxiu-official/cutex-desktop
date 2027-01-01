// ?inputLedger&ledgerScene=turn&carriedWake: one SYNTHETIC agent_tell waiting to be read in with the owner's queued
// message, shaped like the owner's 12-31 waveline record (wakeSchedule.held = carriedByOwner, a ride-along wait reason
// cutex puts in `held`). Before the fix it read 「暂停中，未发送」 with a grey 继续. Never captured evidence.
import type { InputRecord, SessionDelivery } from "@cutex-desktop/protocol";

const query = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
export const CARRIED_WAKE_SCENE = !!query?.has("carriedWake");
const FIXTURE = "SYNTHETIC preview row (dev/mockCarriedWake): shape of a carriedByOwner wake, not a capture";

/** The wake from cutex-Alice-3, on a session with a running turn. */
export function carriedWakeRecords(id: string, delivery: SessionDelivery, now: number, revision: number): InputRecord[] {
  if (!delivery.turn) return [];
  const at = new Date(now - 3_000).toISOString();
  return [{
    inputId: "wake-carried-1", cutexSessionId: id, kind: "agentMessage",
    sender: { kind: "agent", id: "cutex-Alice-3", name: "cutex-Alice-3", host: null, cutexSessionId: "cutex.alice-3" },
    intent: { strategy: null, deliveryMode: "after_turn", timing: "afterTurn" },
    preview: "新成员已建好，等你读完手头这条再看委托说明", createdAt: at, state: "waiting", reason: "afterTurn", since: at, deadline: null, stage: null,
    surface: "nextUp", order: null, turnId: null, timelineItemId: null, runtimeGeneration: delivery.runtimeGeneration, attempt: 1, supersededBy: null,
    batchId: null, askId: null, remote: null, stalled: null, actions: ["dismiss", "hold"], error: null, evidence: null, rev: 1, stateRevision: revision, updatedAt: at,
    wakeSchedule: { capability: "soon", timing: "nextStep", nextStepAt: null, waitSecs: 0, held: "carriedByOwner" },
    details: { fixture: FIXTURE },
  } as InputRecord];
}
