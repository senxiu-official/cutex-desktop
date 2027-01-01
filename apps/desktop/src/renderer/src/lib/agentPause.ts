// 暂停智能体 / 继续 (cutex agent-pause, shared/agentPause): what the sidebar row, the conversation header, the
// agent menus and the composer show, and the two owner actions. Not 暂停新委托 (lib/asksPause: delegations only);
// this one holds every later turn and, on supporting runtimes, the next tool call in the current turn.
// The state is the session resource's `agentPause` (the sidebar snapshot). A pause / resume answer and the
// `cutex/agent/pauseChanged` event are newer than that resource: they are kept here, for that resource object only —
// the next snapshot of the session (lib/sidebarShare keeps unchanged ones) carries cutex's own value again.
// Hosts without the capability (r258): no state, no actions, nothing drawn.
import { create } from "zustand";
import { INCOMING_REVIEW } from "../../../shared/incomingReview";
import { AGENT_PAUSE_FEATURE, agentPauseOf, type AgentPause } from "../../../shared/agentPause";
import { featuresOf, hostApi, sidebarOf, useApp, viewOf } from "../store";
import { captureHostAction } from "./hostSwitch";
import { translate } from "../i18n";
import { projectPauseOf } from "./projectPause";
import { agentPauseTimingOf, type AgentPauseTiming } from "./agentPausePresentation";
import { isOwnerFeatures } from "../../../shared/users";
import { activeRow } from "../store/selectors";

export { agentPauseTimingOf, agentPauseWords, agentPausingWords, type AgentPauseTiming } from "./agentPausePresentation";

type Entry = { pause: AgentPause | null; base: unknown; toolGate?: boolean; generation?: number };
export const useAgentPauses = create<{ byKey: Readonly<Record<string, Entry>> }>(() => ({ byKey: {} }));

const keyOf = (hostId: string, sessionId: string) => `${hostId}\n${sessionId}`;
type App = ReturnType<typeof useApp.getState>;

function resourceOf(app: App, hostId: string, sessionId: string): unknown {
  return activeRow(sidebarOf(app, hostId), sessionId);
}

/** A newer state than the session resource (an answer, an event). */
export function noteAgentPause(hostId: string, sessionId: string, pause: AgentPause | null): void {
  const base = resourceOf(useApp.getState(), hostId, sessionId);
  useAgentPauses.setState((s) => {
    const prior = s.byKey[keyOf(hostId, sessionId)], generation = runtimeGeneration(base);
    const toolGate = pause?.toolGate ?? agentPauseOf(base)?.toolGate
      ?? (prior && (sameRuntime(base, prior)) ? prior.toolGate : undefined);
    return { byKey: { ...s.byKey, [keyOf(hostId, sessionId)]: { pause, base, toolGate, generation } } };
  });
}

/** The shown state from a resource and the kept newer one (pure; tests). */
export function shownAgentPause(resource: unknown, kept: Entry | undefined): AgentPause | null {
  return kept && kept.base === resource ? kept.pause : agentPauseOf(resource);
}

export function agentPauseSupported(app: App, hostId: string | null | undefined): boolean {
  return !!hostId && featuresOf(app, hostId).has(AGENT_PAUSE_FEATURE);
}

function runtimeGeneration(resource: unknown): number | undefined {
  const generation = (resource as { runtime?: { runtimeGeneration?: unknown } } | null)?.runtime?.runtimeGeneration;
  return typeof generation === "number" && Number.isSafeInteger(generation) ? generation : undefined;
}

function sameRuntime(resource: unknown, kept: Entry): boolean {
  const generation = runtimeGeneration(resource);
  return generation !== undefined ? kept.generation === generation : kept.generation === undefined && kept.base === resource;
}

/** UI-only runtime knowledge reported by cutex; never carried across a runtime generation. */
export function agentToolGateNow(hostId: string, sessionId: string): boolean {
  return agentToolGateState(hostId, sessionId) === true;
}

/** Whether the runtime holds the next tool call (true), only stops at the turn end (false), or not known yet. */
export function agentToolGateState(hostId: string, sessionId: string): boolean | undefined {
  const app = useApp.getState();
  if (!agentPauseSupported(app, hostId)) return undefined;
  const resource = resourceOf(app, hostId, sessionId), kept = useAgentPauses.getState().byKey[keyOf(hostId, sessionId)];
  const pause = shownAgentPause(resource, kept);
  if (pause?.toolGate !== undefined) return pause.toolGate;
  return kept?.toolGate !== undefined && sameRuntime(resource, kept) ? kept.toolGate : undefined;
}

/** agentPauseTimingOf for this agent now (menus). */
export function agentPauseTimingNow(hostId: string, sessionId: string): AgentPauseTiming {
  const app = useApp.getState();
  return agentPauseTimingOf(resourceOf(app, hostId, sessionId), agentToolGateState(hostId, sessionId), agentPauseNow(hostId, sessionId)?.at);
}

/** agentPauseTimingOf, live (the tag and the queue row while a pause is on its way). */
export function useAgentPauseTiming(hostId: string | null | undefined, sessionId: string | null | undefined): AgentPauseTiming {
  // Subscribed to both: the session resource (turn, runtime) and the kept newer pause (its tool gate, `at`).
  const kept = useAgentPauses((s) => (hostId && sessionId ? s.byKey[keyOf(hostId, sessionId)] : undefined));
  return useApp((s) => {
    void kept;
    if (!hostId || !sessionId || !agentPauseSupported(s, hostId)) return "now";
    return agentPauseTimingNow(hostId, sessionId);
  });
}

/** A sidebar row already carries its session. A newer resume clears the matching snapshot's agent reason too. */
export function useRowPause(hostId: string | null | undefined, session: { cutexSessionId: string }) {
  const kept = useAgentPauses((s) => hostId ? s.byKey[keyOf(hostId, session.cutexSessionId)] : undefined);
  return { pause: shownAgentPause(session, kept), superseded: kept?.base === session };
}

/** The agent's pause now (outside React: menus). */
export function agentPauseNow(hostId: string, sessionId: string): AgentPause | null {
  const app = useApp.getState();
  if (!agentPauseSupported(app, hostId)) return null;
  return shownAgentPause(resourceOf(app, hostId, sessionId), useAgentPauses.getState().byKey[keyOf(hostId, sessionId)]);
}

export function useAgentPauseSupported(hostId: string | null | undefined): boolean {
  return useApp((s) => agentPauseSupported(s, hostId));
}

/** The agent's pause (null: running, or the host lacks agent-pause). */
export function useAgentPause(hostId: string | null | undefined, sessionId: string | null | undefined): AgentPause | null {
  const supported = useAgentPauseSupported(hostId);
  const resource = useApp((s) => (supported && hostId && sessionId ? resourceOf(s, hostId, sessionId) : undefined));
  const kept = useAgentPauses((s) => (hostId && sessionId ? s.byKey[keyOf(hostId, sessionId)] : undefined));
  return supported ? shownAgentPause(resource, kept) : null;
}

async function act(hostId: string, sessionId: string, action: "pause" | "resume" | "resumeBoth"): Promise<boolean> {
  const resume = action !== "pause";
  const combined = action === "resumeBoth";
  const current = captureHostAction(hostId);
  try {
    const api = hostApi(hostId);
    const { agentPause } = await (resume ? api.agentResume(sessionId) : api.agentPause(sessionId));
    if (!current()) return false;
    noteAgentPause(hostId, sessionId, agentPause ?? null);
    if (combined && agentPause) {
      useApp.getState().notify(translate("agentPause.bothStillPaused"), "error", { hostId, sessionId });
      return false;
    }
    // The agent's own pause is lifted, but a project pause still holds it (lib/projectPause): say so, not nothing.
    const project = resume ? projectPauseOf(useApp.getState(), hostId, sessionId) : null;
    if (project) useApp.getState().notify(translate("projectPause.stillPaused", { project: project.name }), "info", { hostId, sessionId });
    return !combined || !project;
  } catch (e) {
    if (!current()) return false;
    const message = e instanceof Error ? e.message : String(e);
    // A sidebar action may run before this agent's review has ever been read.
    if (resume && featuresOf(useApp.getState(), hostId).has(INCOMING_REVIEW) &&
        ((e as { code?: string } | null)?.code === "revert_review_active" || /\brevert_review_active\b/.test(message))) {
      try {
        const { openIncoming } = await import("./incomingReview");
        await openIncoming(hostId, sessionId);
        return false; // A pending "resume and send" must leave its draft untouched.
      } catch (error) {
        useApp.getState().notify(String(error), "error", { hostId, sessionId });
        return false;
      }
    }
    useApp.getState().notify(combined ? `${translate("agentPause.bothStillPaused")} ${message}` : message, "error", { hostId, sessionId });
    return false;
  }
}

/** 暂停智能体: cutex chooses tool boundary or turn end; no later turn starts until 继续. */
export function pauseAgent(hostId: string, sessionId: string): Promise<boolean> {
  return act(hostId, sessionId, "pause");
}

/** 继续: lifts the pause; what waited goes on in its usual order. True when it worked. */
export function resumeAgent(hostId: string, sessionId: string): Promise<boolean> {
  return act(hostId, sessionId, "resume");
}

export async function resumeAgentAndQueue(hostId: string, sessionId: string): Promise<void> {
  const current = captureHostAction(hostId);
  if (!(await act(hostId, sessionId, "resumeBoth")) || !current()) return;
  const state = useApp.getState();
  if (!viewOf(state, hostId, sessionId)) {
    state.notify(translate("agentPause.sendingStillPaused"), "error", { hostId, sessionId });
    return;
  }
  try {
    await state.resumePaused(sessionId, hostId);
  } catch (error) {
    if (!current()) return;
    const message = error instanceof Error ? error.message : String(error);
    state.notify(`${translate("agentPause.sendingStillPaused")} ${message}`, "error", { hostId, sessionId });
  }
}

/**
 * 启动运行时 by hand (the menu, the agent page, the conversation's note): once cutex answered, a pause kept while it was
 * offline still holds it (离线时的暂停, delivery-queue incident 2026-12-26) — say so instead of letting it look started
 * and working, with 继续 beside it when this connection may lift it. Never lifts the pause by itself. A failed start
 * throws as before (its own error path).
 */
export async function startRuntimeByHand(hostId: string, sessionId: string, start: () => Promise<unknown>): Promise<void> {
  await start();
  const app = useApp.getState();
  const resource = resourceOf(app, hostId, sessionId) as { runtime?: { status?: unknown } } | undefined;
  if (resource?.runtime?.status !== "online" || !agentPauseNow(hostId, sessionId)) return;
  const text = translate("agentPause.startedStillPaused");
  // Loaded here: lib/shelves sits above this module in the import graph (a static import makes a cycle).
  if (isOwnerFeatures(featuresOf(app, hostId))) (await import("./shelves")).showShelfNotice(text, { label: translate("agentPause.resumeButton"), run: () => void resumeAgent(hostId, sessionId) });
  else app.notify(text, "info", { hostId, sessionId });
}

/**
 * 继续并发送 (the contract's two explicit steps): resume, and only once that succeeded send the message.
 * `send` is the composer's own send. Nothing is sent when resuming failed (the draft stays).
 */
export async function resumeAndSend(hostId: string, sessionId: string, send: () => Promise<void>): Promise<boolean> {
  if (!(await resumeAgent(hostId, sessionId))) return false;
  await send();
  return true;
}
