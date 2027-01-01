// Agent pause (cutex r259-A, docs/agent-pause.md): the owner, the project's Director or an authorized
// personal assistant pauses a whole agent. A tool-gated runtime pauses before its next call, while the turn stays open;
// a runtime without the gate pauses when the turn finishes. `paused` therefore does not imply an idle turn.
// Either way every later turn-starting input (owner messages, delegations and their
// results / questions, tells, alarms, bus messages) waits in its queue; resume only lifts this gate and the
// queues go on in their usual order. Separate from the older 暂停新委托 (`cutex/asks/pause`, delegations only).
// Feature: `featureList` has `agent-pause`. The state is on the session resource (`agentPause`), changes come as
// `cutex/agent/pauseChanged` `{agentPause}` on the session's stream; pause / resume are session requests.

export const AGENT_PAUSE_FEATURE = "agent-pause";
export const AGENT_PAUSE_METHOD = "cutex/agent/pause";
export const AGENT_RESUME_METHOD = "cutex/agent/resume";
export const AGENT_PAUSE_CHANGED = "cutex/agent/pauseChanged";

export interface HeldToolCall {
  callId: string;
  tool: string;
  turnId?: string;
  agentId?: string;
  since: string;
}

export interface AgentPause {
  cutexSessionId: string;
  phase: "pausing" | "paused";
  requestedAt: string;
  /** Only once `paused`. */
  pausedAt?: string;
  by: "owner" | "director" | "personalAssistant";
  /** Opaque ID; reserved prefixes `maintenance:` (the owner's upgrade kit) and `assistant:` (a Personal Assistant). */
  pauseId?: string;
  /** The session of the Director or personal assistant that paused it. */
  byCutexSessionId?: string;
  at?: "toolBoundary" | "turnEnd";
  toolGate?: boolean;
  /** Calls held before dispatch, oldest first (at most 64); the turn remains open. */
  held?: HeldToolCall[];
}

/** `cutex/agent/pause` / `cutex/agent/resume`. */
export interface AgentPauseResult {
  agentPause: AgentPause | null;
  changed: boolean;
}

/** A well-formed `agentPause` value, else null (absent on r258 hosts; anything malformed counts as not paused). */
export function parseAgentPause(value: unknown): AgentPause | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.phase !== "pausing" && v.phase !== "paused") return null;
  if (typeof v.cutexSessionId !== "string" || typeof v.requestedAt !== "string") return null;
  return {
    cutexSessionId: v.cutexSessionId,
    phase: v.phase,
    requestedAt: v.requestedAt,
    ...(typeof v.pausedAt === "string" ? { pausedAt: v.pausedAt } : {}),
    by: v.by === "director" || v.by === "personalAssistant" ? v.by : "owner",
    ...(typeof v.pauseId === "string" ? { pauseId: v.pauseId } : {}),
    ...(typeof v.byCutexSessionId === "string" ? { byCutexSessionId: v.byCutexSessionId } : {}),
    ...(v.at === "toolBoundary" || v.at === "turnEnd" ? { at: v.at } : {}),
    ...(typeof v.toolGate === "boolean" ? { toolGate: v.toolGate } : {}),
    ...(Array.isArray(v.held) ? { held: v.held.slice(0, 64).flatMap(parseHeldToolCall) } : {}),
  };
}

/** The session resource's `agentPause` (the sidebar snapshot carries the resources as cutex sent them). */
export function agentPauseOf(resource: unknown): AgentPause | null {
  return resource && typeof resource === "object" ? parseAgentPause((resource as { agentPause?: unknown }).agentPause) : null;
}

/**
 * cutex `runtime.pausedAtTool` (delivery-queue d144af75): a settled pause holds a tool call of the connected runtime's
 * current turn — the turn is open but held, so it is shown paused, not running. Absent on older hosts: false.
 */
export function pausedAtTool(resource: unknown): boolean {
  return (resource as { runtime?: { pausedAtTool?: unknown } } | null | undefined)?.runtime?.pausedAtTool === true;
}

/** Reserved `pauseId` prefixes (cutex src/asks/agent_pause.rs). A legacy assistant pause uses `by: "owner"`. */
export const MAINTENANCE_PAUSE_PREFIX = "maintenance:";
export const ASSISTANT_PAUSE_PREFIX = "assistant:";

/**
 * What placed the pause — the one answer for every place that says who paused an agent: the owner, the project's
 * Director, maintenance (`maintenance:`, the owner's upgrade kit), a 个人助理 for the owner (`assistant:`;
 * `byCutexSessionId` is the assistant) or `system`: any other `code:` prefix (e.g. cutex's quota guard,
 * `quota-guard:`), never shown as 你 (Director 2026-12-26); its code is agentPauseSourceCode. An ID without a prefix (a
 * plain UUID, or a caller's own ID) is the owner's, as on hosts that send no pauseId.
 */
export type AgentPauseSource = "owner" | "director" | "maintenance" | "assistant" | "system";
const SOURCE_PREFIX = /^([A-Za-z][\w.-]*):/;

export function agentPauseSource(pause: Pick<AgentPause, "by" | "pauseId">): AgentPauseSource {
  if (pause.by === "director") return "director";
  if (pause.by === "personalAssistant") return "assistant";
  const prefix = pause.pauseId?.match(SOURCE_PREFIX)?.[1];
  if (!prefix) return "owner";
  if (`${prefix}:` === MAINTENANCE_PAUSE_PREFIX) return "maintenance";
  if (`${prefix}:` === ASSISTANT_PAUSE_PREFIX) return "assistant";
  return "system";
}

/** A `system` pause's source code (its pauseId prefix, e.g. `quota-guard`), for the hover; else null. */
export function agentPauseSourceCode(pause: Pick<AgentPause, "by" | "pauseId">): string | null {
  return agentPauseSource(pause) === "system" ? pause.pauseId?.match(SOURCE_PREFIX)?.[1] ?? null : null;
}

function parseHeldToolCall(value: unknown): HeldToolCall[] {
  if (!value || typeof value !== "object") return [];
  const v = value as Record<string, unknown>;
  const text = (v: unknown): v is string => typeof v === "string" && !!v.trim();
  if (!text(v.callId) || !text(v.tool) || !text(v.since) || !Number.isFinite(Date.parse(v.since))
    || (v.turnId !== undefined && !text(v.turnId)) || (v.agentId !== undefined && !text(v.agentId))) return [];
  return [{ callId: v.callId, tool: v.tool, since: v.since,
    ...(typeof v.turnId === "string" ? { turnId: v.turnId } : {}), ...(typeof v.agentId === "string" ? { agentId: v.agentId } : {}) }];
}
