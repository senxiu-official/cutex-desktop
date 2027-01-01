// ?inputLedger&ledgerScene=turn&skipWait: the proposed cutex input-skip-wait-v1 (owner 2026-12-10, 「立即插入」) plus one
// SYNTHETIC wake from another agent counting down on the busy agent, laid over the captured scene. `&skipWaitFail=<code>`
// makes the mock host refuse with that code. Never captured evidence: the row says so in `details.fixture`.
import { INPUT_SKIP_WAIT_FEATURE, type InputRecord, type SessionDelivery } from "@cutex-desktop/protocol";

const query = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
export const SKIP_WAIT_SCENE = !!query?.has("skipWait");
export const SKIP_WAIT_FEATURES = [INPUT_SKIP_WAIT_FEATURE] as const;
/** The refusal code the mock host answers with (`?skipWaitFail=`), or null. */
export const SKIP_WAIT_FAIL = query?.get("skipWaitFail") || null;
const FIXTURE = "SYNTHETIC preview row (dev/mockSkipWait): proposed input-skip-wait-v1, not a capture";
/** agentBus.wakeBusyWaitSecs default (cutex src/agent_bus/delivery.rs). */
const WAIT_SECS = 120;

/** One wake from wardrobe-packaging, 45 s into its 120 s wait (1:15 left), on a session with a running turn. */
export function skipWaitRecords(id: string, delivery: SessionDelivery, now: number, revision: number): InputRecord[] {
  if (!delivery.turn) return [];
  const at = new Date(now - 45_000).toISOString();
  return [{
    inputId: "wake-skip-1", cutexSessionId: id, kind: "agentMessage",
    sender: { kind: "agent", id: "wardrobe-packaging", name: "wardrobe-packaging", host: null, cutexSessionId: "cutex.wardrobe-packaging" },
    intent: { strategy: null, deliveryMode: "after_turn", timing: "afterTurn" },
    preview: "打包清单已更新：冬季外套单独装箱，等你确认尺寸表", createdAt: at, state: "waiting", reason: "afterTurn", since: at, deadline: null, stage: null,
    surface: "nextUp", order: null, turnId: null, timelineItemId: null, runtimeGeneration: delivery.runtimeGeneration, attempt: 1, supersededBy: null,
    batchId: null, askId: null, remote: null, stalled: null, actions: ["hold", "dismiss"], error: null, evidence: null, rev: 1, stateRevision: revision, updatedAt: at,
    wakeSchedule: { nextStepAt: new Date(now + (WAIT_SECS - 45) * 1000).toISOString(), waitSecs: WAIT_SECS, capability: "soon", timing: "afterTurn" },
    details: { fixture: FIXTURE },
  } as InputRecord];
}
