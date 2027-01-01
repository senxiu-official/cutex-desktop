import type { EventEnvelope, SessionDelivery, SessionResource, SessionWorkState } from "@cutex-desktop/protocol";

import { AGENT_PAUSE_CHANGED, parseAgentPause } from "../../../shared/agentPause";
import { deliveryBusy } from "./inputLedger/nextUp";
import { connectionProblem } from "./runtimeConnection";

type WorkSession = Pick<SessionResource, "runtime" | "workState">;

/** Bound-thread output or a Management observation for one runtime and turn. */
export interface WorkEvidence {
  generation: number;
  turnId: string;
  receivedAt?: string;
  workState: "generating" | "toolExecuting" | "held" | "unknown";
}

export function generationDelta(envelope: EventEnvelope, bound: string | null): WorkEvidence | undefined {
  const native = envelope.native;
  if (!bound || native?.kind !== "notification") return;
  const { method, params } = native.message;
  if (method !== "item/agentMessage/delta" && method !== "item/plan/delta" && method !== "item/reasoning/textDelta" && method !== "item/reasoning/summaryTextDelta") return;
  const generation = envelope.correlation?.runtimeGeneration;
  const value = params as { threadId?: string; agentId?: string; turnId?: string; delta?: string } | undefined;
  if (generation && value?.threadId === bound && value.agentId == null && value.turnId && typeof value.delta === "string" && value.delta.length)
    return { generation, turnId: value.turnId, receivedAt: envelope.receivedAt, workState: "generating" };
}

/** A gate closing alone is not a settled pause. Recheck Management when a bound
 * call actually waits, and use the durable pause change as soon as it arrives. */
export function turnGateChange(envelope: EventEnvelope, row: SessionResource, turnId: string) {
  const generation = envelope.correlation?.runtimeGeneration;
  if (generation != null && generation !== row.runtime.runtimeGeneration) return;
  if (envelope.cutex?.method === AGENT_PAUSE_CHANGED) {
    const value = envelope.cutex.params.agentPause;
    if (value === null) return { state: "unknown" as const };
    const pause = parseAgentPause(value);
    if (pause?.cutexSessionId === row.cutexSessionId && pause.phase === "paused" && pause.toolGate &&
        pause.at === "toolBoundary" && pause.held?.some(call => !call.agentId && call.turnId === turnId))
      return { state: "held" as const };
    return;
  }
  const native = envelope.native;
  if (!generation || native?.kind !== "notification" ||
      (native.message.method !== "thread/toolGate/changed" && native.message.method !== "claude/toolGate/changed")) return;
  const gate = native.message.params as { threadId?: string; held?: boolean; agentId?: string; waiting?: unknown[] } | undefined;
  if (!gate?.threadId || gate.threadId !== row.native.threadId || gate.agentId != null) return;
  if (gate.held === false) return { state: "unknown" as const };
  if (gate.held !== true || !Array.isArray(gate.waiting)) return;
  for (const item of gate.waiting) {
    const call = item as { turnId?: string; agentId?: string; threadId?: string; callId?: string } | null;
    if (call?.turnId === turnId && !call.agentId && (!call.threadId || call.threadId === gate.threadId) &&
        typeof call.callId === "string" && call.callId) return { callId: call.callId };
  }
}

function timestamp(value: string | undefined | null): number {
  return value ? Date.parse(value) || 0 : 0;
}

function knownWork(row: WorkSession): SessionWorkState | undefined {
  const work = row.workState;
  return work && work !== "unknown" ? work : row.runtime?.workState ?? work;
}

/** The delivery and the sidebar come from different streams. Compare host timestamps, not
 * arrival order or unrelated revision counters. A new runtime must establish its own work. */
export function projectWork(row: SessionResource, delivery: SessionDelivery | null | undefined, evidence?: WorkEvidence): SessionResource {
  const rt = row.runtime;
  if (!rt || connectionProblem(row) || !delivery?.runtimeConnected || delivery.runtimeGeneration !== rt.runtimeGeneration || !rt.runtimeGeneration) return row;
  const turn = delivery.turn;
  const observed = timestamp(delivery.observedAt);
  const activeAt = timestamp(rt.activeTurnObservedAt);
  const latest = Math.max(activeAt, timestamp(rt.lastEventAt), timestamp(row.observedAt));
  const current = knownWork(row);
  let work = current;
  let active = rt.activeTurnId;
  if (delivery.state === "idle" && !turn) {
    if (observed <= latest || !active) return row;
    work = "idle";
    active = null;
  } else {
    if (!turn?.turnId) return row;
    const same = active === turn.turnId;
    const started = timestamp(turn.startedAt);
    const paused = delivery.state === "held" && delivery.reason === "paused";
    const matching = delivery.state === "turn" && evidence?.generation === rt.runtimeGeneration && evidence.turnId === turn.turnId;
    const evidenceAt = Math.max(observed, matching ? timestamp(evidence.receivedAt) : 0);
    const confirmedHold = paused || (matching && evidence.workState === "held");
    // A fresh list can still contain a cached idle row. Only the runtime turn
    // clock (including an observed end) can contradict this specific hold.
    const idleHold = confirmedHold && (!work || work === "idle" || work === "unknown");
    if (!same) {
      // Both APIs expose the same runtime turn start. A later read of an old row
      // must not outrank that clock, and a completed turn cannot be resurrected.
      const newer = active && activeAt && started ? started > activeAt : evidenceAt > latest;
      if (!newer && !(idleHold && !active && activeAt <= evidenceAt)) return row;
      active = turn.turnId;
      // A different turn's verdict cannot be attributed to the new one.
      work = "unknown";
    }
    if (work === "idle" && delivery.state === "turn" && observed > latest) work = "unknown";
    if (idleHold || (paused && (work === "unknown" || !work || observed >= latest))) work = "held";
    else if (matching && (work === "unknown" || !work || timestamp(evidence.receivedAt) > latest)) {
      if (evidence.workState !== "unknown" || work === "held") work = evidence.workState;
    }
  }
  if (active === rt.activeTurnId && work === current && row.workState === current) return row;
  const runtime = { ...rt, activeTurnId: active, workState: work };
  if (active !== rt.activeTurnId) {
    runtime.activeTurnObservedAt = active ? turn?.startedAt ?? delivery.observedAt : null;
    runtime.pausedAtTool = false;
  }
  return { ...row, workState: work, runtime };
}

/** The ledger's admission state decides a send when the observer has no work verdict.
 * A paused turn stays stoppable, but is never busy just because it can be stopped. */
export function composerWork(row: SessionResource | undefined, delivery: SessionDelivery | null | undefined, legacyBusy: boolean) {
  const session = row && projectWork(row, delivery);
  const rt = session?.runtime;
  const matched = delivery && (!rt || ((delivery.runtimeGeneration == null || delivery.runtimeGeneration === rt.runtimeGeneration) &&
    (!delivery.turn || delivery.turn.turnId === rt.activeTurnId)));
  const fallback = delivery ? !!matched && deliveryBusy(delivery) : legacyBusy;
  const busy = session && knownWork(session) === "unknown" && matched && !connectionProblem(session)
    ? fallback : workBusy(session, fallback);
  return { busy, held: workHeld(session) };
}

/** A held turn can still have an id. Only use turn-based heuristics on older hosts. Send decisions (composer). */
export function workBusy(session: WorkSession | undefined, fallback: boolean): boolean {
  if (connectionProblem(session)) return false;
  const state = session && knownWork(session);
  return state === undefined ? fallback : state === "generating" || state === "toolExecuting";
}

/**
 * Whether to show a session as running (sidebar status, running ring, header avatar). Held and idle verdicts are
 * authoritative; while the host's observer has no verdict (`unknown`) the turn heuristic (`fallback`) decides: cutex
 * reports `unknown` for an open turn whenever it has no fresh proof, e.g. while the model thinks without streamed deltas
 * or right after a tool call (cutex app_server/work_state.rs). That is still a running turn (owner 2026-12-28: the
 * sidebar row showed no 运行中 while the conversation said 推理中). Never use this to admit or route a send.
 */
export function workShownRunning(session: WorkSession | undefined, fallback: boolean): boolean {
  if (connectionProblem(session)) return false;
  return session && knownWork(session) === "unknown" ? fallback : workBusy(session, fallback);
}

/** A held turn has a stop action even though it does no work. */
export function workHeld(session: WorkSession | undefined): boolean {
  // A held projection can arrive before the resource. Keep Stop available until
  // a runtime observation says the session is disconnected.
  return !!session && (!session.runtime || !connectionProblem(session)) && knownWork(session) === "held";
}

export function sessionBusy(session: WorkSession | undefined): boolean {
  return workShownRunning(session, !!session?.runtime.activeTurnId);
}
