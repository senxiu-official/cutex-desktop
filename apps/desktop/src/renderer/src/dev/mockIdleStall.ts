// ?inputLedger&idleStall (`&stallBypassed`): the 12-28 Griffin stall (cutex r359 idle-priority-stall) in Lead's 「接下来」.
// Lead is idle; a stopped background task notice from Claude Task is the eligible ride-along cutex kept skipping
// (`admission.nextStep[].deliveryStall`), and a delegation request and an owner message wait behind it, the way the
// input ledger recorded them then (`explicitQueue` / `delegationLease`). Never captured evidence: `details.fixture` says so.
import type { AdmissionNextStep, InputRecord } from "@cutex-desktop/protocol";
import { ledgerPreview } from "./mockSystemInputs";

const query = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
export const IDLE_STALL_SCENE = !!query?.has("idleStall");
const BYPASSED = !!query?.has("stallBypassed");
const FIXTURE = "SYNTHETIC preview row (dev/mockIdleStall): the 12-28 idle priority stall, not a capture";
export const STALL_INPUT = "ctask-2809183fb605a370b13071c299621d34";
const TASK_TEXT = "Your background subagent stopped: FP32 vs FP64 solver benchmark";
const ASK = "ask-f101570cd4fd447395368bb1c805a8c6";

/** Lead's admission row for the stuck notice (merged into MOCK_NEXT_STEP by mockBridge). */
export function idleStallNextStep(now: number): AdmissionNextStep {
  return {
    id: STALL_INPUT, deliveryKind: "bus", label: "Claude Task", from: "Claude Task", preview: ledgerPreview(TASK_TEXT),
    enqueuedAt: new Date(now - 18 * 60_000).toISOString(), timing: "afterTurn", eligible: true,
    deliveryStall: { stage: "admissionStale", since: new Date(now - 15 * 60_000).toISOString(), bypassed: BYPASSED },
  };
}

export function idleStallRecords(id: string, now: number, revision: number): InputRecord[] {
  const base = (over: Record<string, unknown>, minutesAgo: number) => {
    const at = new Date(now - minutesAgo * 60_000).toISOString();
    return {
      cutexSessionId: id, createdAt: at, since: at, state: "waiting", deadline: null, stage: null, surface: "nextUp", order: null,
      turnId: null, timelineItemId: null, runtimeGeneration: 9, attempt: 1, supersededBy: null, batchId: null, askId: null, remote: null,
      error: null, evidence: null, rev: 2, stateRevision: revision, updatedAt: at, details: { fixture: FIXTURE }, ...over,
    } as unknown as InputRecord;
  };
  return [
    base({ inputId: STALL_INPUT, kind: "systemNotice", sender: { kind: "claudeTask", id: "Claude Task", name: "Claude Task", host: null, cutexSessionId: null },
      intent: { strategy: null, deliveryMode: "after_turn", timing: "afterTurn" }, preview: ledgerPreview(TASK_TEXT), reason: "afterTurn",
      stalled: { reason: "noProgress", since: new Date(now - 15 * 60_000).toISOString() }, actions: ["dismiss", "hold"] }, 18),
    base({ inputId: ASK, kind: "delegationRequest", askId: ASK, sender: { kind: "agent", id: "mika", name: "Mika", host: null, cutexSessionId: "cutex.mika" },
      intent: { strategy: null, deliveryMode: null, timing: "afterTurn" }, preview: "审查台第二轮整理：把 i228 的回复并进总表", reason: "explicitQueue",
      stalled: { reason: "noProgress", since: new Date(now - 14 * 60_000).toISOString() }, actions: [] }, 17),
    base({ inputId: "owner-stall-1", kind: "owner", sender: { kind: "owner", id: "owner", name: "Owner", host: null, cutexSessionId: null },
      intent: { strategy: "auto", deliveryMode: null, timing: "nextStep" }, preview: "你为啥一直没收到新的委托，你能看见吗？", reason: "delegationLease",
      stalled: null, actions: ["dismiss"] }, 10),
  ];
}
