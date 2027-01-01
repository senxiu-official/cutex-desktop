// Cross-device read state (design 061, cutex `attention-state-v1`): the owner person's unread replies and 需要你
// items as the host projects them. `GET /v2/attention` is the snapshot; `POST /v2/attention/read` advances the read
// cursor to the exact reply that was on screen; `POST /v2/attention/dismiss` hides 需要你 items on every device of the
// person; `cutex/summary/attentionChanged` on the summary stream says when to read the snapshot again. Older hosts
// keep the desktop's local marks (renderer lib/turnUnread, lib/needsYouDismiss).

/** The capability name in `GET /v2/capabilities` features. */
export const ATTENTION_FEATURE = "attention-state-v1";
/**
 * Who started a turn (draft contract .claude/reports/attention-turn-origin-contract-draft.md, owner 2026-12-21): a turn
 * is the owner's when an owner input (any client, a steer included) went into it. With it the snapshot says
 * `unreadOwnerTurns` and `latest.ownerInput` / `running.ownerInput`; without it (or malformed) every unread turn is
 * someone else's and no turn is the owner's.
 */
export const ATTENTION_TURN_ORIGIN_FEATURE = "attention-turn-origin-v1";

/** One 需要你 item of an agent; `itemKey` names this exact occurrence (a new occurrence has a new key). */
export interface AttentionNeed {
  /** `approval` / `question` (native requests), `ownerApproval`, a delegation kind (`question` / `acceptance` / `review` / `check` …), `ownerMessage` / `ownerReply`, `runtimeError`. */
  kind: string;
  id: string | null;
  title: string;
  at: string | null;
  itemKey: string;
  /** `personalAssistantRequest` (cutex r305): the assistant whose request it is; `id` is the request id. */
  assistantId?: string;
  /** A native approval of a workflow's hidden step (cutex r349): the run and step it belongs to. */
  workflowStep?: AttentionWorkflowStep;
  /** Where the item is handled (cutex r349): a native request of the step's session (`sessionId` is the step, not the author). */
  activityLink?: AttentionNativeRequestLink;
}

/** cutex r349 `workflowStep` (summary.rs): a hidden workflow step's session waits on the owner. */
export interface AttentionWorkflowStep {
  runId: string;
  /** The workflow's name. */
  name: string;
  projectId: string | null;
  stepKey: string;
  /** The step's call index (from 0). */
  callIndex: number;
  label: string | null;
  /** The step session's runtime generation the request belongs to. */
  runtimeGeneration: number;
}

/** cutex r349 `activityLink` of a hidden step's approval: `next: "openNativeRequest"`, target a native request. */
export interface AttentionNativeRequestLink {
  sessionId: string;
  /** The request id as the runtime sent it (its type kept: a number stays a number). */
  requestId: string | number;
}

/** The newest finished turn of an agent (interrupted turns never are one). `through`: opaque read token of exactly that turn. */
export interface AttentionLatest {
  turnId: string;
  status: "completed" | "failed";
  endedAt: string;
  through: string;
  /** attention-turn-origin-v1: an owner input went into this turn (absent: unknown / older host). */
  ownerInput?: boolean;
}

export interface AttentionAgent {
  agentId: string;
  /** Finished turns after the person's read cursor. */
  unreadTurns: number;
  /** attention-turn-origin-v1: how many of `unreadTurns` the owner started (0…unreadTurns; absent: unknown / older host). */
  unreadOwnerTurns?: number;
  latest: AttentionLatest | null;
  /** The turn running now (null: none, or an older host that does not say). */
  running: { turnId: string; observedAt: string | null; /** attention-turn-origin-v1: an owner input went into it so far. */ ownerInput?: boolean } | null;
  /** When the agent's last turn started (also after it ended; null: unknown / older host). */
  lastTurnStartedAt: string | null;
  /** 需要你 items the person has not dismissed (a runtime error is one, kind `runtimeError`). */
  needs: AttentionNeed[];
}

export interface AttentionSnapshot {
  /** The daemon instance; another one = a different host state (the desktop's cache of it goes). */
  instanceId: string;
  /** Which owner person this state belongs to (opaque). */
  personKey: string;
  cursor: { streamId: string; after: string };
  agents: AttentionAgent[];
  /** Needs of agents outside the summary's agent list. */
  unlistedNeeds: { agentId: string; needs: AttentionNeed[] }[];
  needsYouCount: number;
}

/**
 * Refusals the desktop handles: `attention_stale` (a read token of an older state: read the snapshot again and wait
 * for a new visible reply), `attention_dismissal_limit`, `attention_unavailable` (the host projection is still
 * starting), `attention_person_binding_required` / `attention_owner_identity_unconfirmed` (multi-person hosts), and
 * `owner_required`. Anything else (`http_*`, unreachable) is `unavailable` too.
 */
export type AttentionResult<T> = { ok: true; value: T } | { ok: false; code: string };

/** Whether main follows the host's attentionChanged events (`live`); while not, the renderer re-reads now and then. */
export interface AttentionFeedState { live: boolean }

/** `cutex/summary/attentionChanged` of one host (main forwards only this summary event). */
export type AttentionChange = { agentIds: string[] } | { resync: true };

export const ATTENTION_EVENT = "cutex/summary/attentionChanged";

const THROUGH = /^[0-9a-f]{32}\/[0-9a-f]{32}$/;
const ITEM_KEY = /^[0-9a-f]{64}$/;
const AGENT_ID = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
/** The host accepts at most this many reads / dismissals per call. */
export const ATTENTION_BATCH = 100;

export const isThrough = (v: unknown): v is string => typeof v === "string" && THROUGH.test(v);
export const isItemKey = (v: unknown): v is string => typeof v === "string" && ITEM_KEY.test(v);
export const isAttentionAgentId = AGENT_ID;

const SHORT = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const COUNT = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** A well-formed `workflowStep`, else null (the need then shows as before: without its workflow). */
export function workflowStepOf(v: unknown): AttentionWorkflowStep | null {
  const w = v as Record<string, unknown> | null;
  if (!w || typeof w !== "object" || !SHORT(w.runId) || !SHORT(w.name, 500) || !SHORT(w.stepKey, 500) || !COUNT(w.callIndex) || !COUNT(w.runtimeGeneration)) return null;
  return {
    runId: w.runId, name: w.name, stepKey: w.stepKey, callIndex: w.callIndex, runtimeGeneration: w.runtimeGeneration,
    projectId: SHORT(w.projectId) ? w.projectId : null,
    label: SHORT(w.label, 500) ? w.label : null,
  };
}

/** An `activityLink` that opens a native request (the only kind a 需要你 item carries), else null. */
export function nativeRequestLinkOf(v: unknown): AttentionNativeRequestLink | null {
  const l = v as { next?: unknown; target?: { kind?: unknown; sessionId?: unknown; requestId?: unknown } } | null;
  const t = l && typeof l === "object" ? l.target : null;
  if (!l || l.next !== "openNativeRequest" || !t || typeof t !== "object" || t.kind !== "nativeRequest" || !AGENT_ID(t.sessionId)) return null;
  const id = t.requestId;
  if (!(typeof id === "string" ? id.length > 0 && id.length <= 200 : typeof id === "number" && Number.isSafeInteger(id))) return null;
  return { sessionId: t.sessionId, requestId: id as string | number };
}

function needOf(v: unknown): AttentionNeed | null {
  const n = v as (Omit<Partial<AttentionNeed>, "workflowStep" | "activityLink"> & { workflowStep?: unknown; activityLink?: unknown }) | null;
  if (!n || typeof n !== "object" || typeof n.kind !== "string" || !isItemKey(n.itemKey)) return null;
  const out: AttentionNeed = { kind: n.kind, id: typeof n.id === "string" ? n.id : null, title: typeof n.title === "string" ? n.title : "", at: typeof n.at === "string" ? n.at : null, itemKey: n.itemKey };
  if (typeof n.assistantId === "string" && n.assistantId) out.assistantId = n.assistantId;
  // cutex r349: a hidden workflow step's approval keeps its run / step and where it is answered (both, or neither).
  const step = n.workflowStep === undefined ? null : workflowStepOf(n.workflowStep);
  const link = n.activityLink === undefined ? null : nativeRequestLinkOf(n.activityLink);
  if (step && link) {
    out.workflowStep = step;
    out.activityLink = link;
  }
  return out;
}

const needsOf = (v: unknown): AttentionNeed[] => (Array.isArray(v) ? v.map(needOf).filter((n): n is AttentionNeed => !!n) : []);

/** A checked snapshot (unknown fields dropped, malformed entries skipped); null when it is not one. */
export function readAttentionSnapshot(v: unknown): AttentionSnapshot | null {
  const s = v as Record<string, unknown> | null;
  if (!s || typeof s !== "object" || typeof s.instanceId !== "string" || typeof s.personKey !== "string") return null;
  const cursor = s.cursor as { streamId?: unknown; after?: unknown } | null;
  if (!cursor || typeof cursor.streamId !== "string" || typeof cursor.after !== "string" || !/^[0-9]+$/.test(cursor.after)) return null;
  const agents: AttentionAgent[] = [];
  for (const a of Array.isArray(s.agents) ? s.agents : []) {
    const row = a as Record<string, unknown> | null;
    if (!row || !AGENT_ID(row.agentId)) continue;
    const l = row.latest as Partial<AttentionLatest> | null;
    const latest = l && typeof l.turnId === "string" && (l.status === "completed" || l.status === "failed") && typeof l.endedAt === "string" && isThrough(l.through)
      ? { turnId: l.turnId, status: l.status, endedAt: l.endedAt, through: l.through, ...(typeof l.ownerInput === "boolean" ? { ownerInput: l.ownerInput } : {}) }
      : null;
    const unread = typeof row.unreadTurns === "number" && Number.isSafeInteger(row.unreadTurns) && row.unreadTurns > 0 ? row.unreadTurns : 0;
    // Owner-started unread turns: a safe integer within 0…unreadTurns, else unknown (all someone else's).
    const owner = row.unreadOwnerTurns;
    const unreadOwner = typeof owner === "number" && Number.isSafeInteger(owner) && owner >= 0 && owner <= unread ? owner : undefined;
    const r = row.running as { turnId?: unknown; observedAt?: unknown; ownerInput?: unknown } | null | undefined;
    const running = r && typeof r === "object" && typeof r.turnId === "string" && r.turnId
      ? { turnId: r.turnId, observedAt: typeof r.observedAt === "string" ? r.observedAt : null, ...(typeof r.ownerInput === "boolean" ? { ownerInput: r.ownerInput } : {}) }
      : null;
    const lastTurnStartedAt = typeof row.lastTurnStartedAt === "string" ? row.lastTurnStartedAt : null;
    agents.push({ agentId: row.agentId, unreadTurns: unread, ...(unreadOwner !== undefined ? { unreadOwnerTurns: unreadOwner } : {}), latest, running, lastTurnStartedAt, needs: needsOf(row.needs) });
  }
  const unlistedNeeds: AttentionSnapshot["unlistedNeeds"] = [];
  for (const g of Array.isArray(s.unlistedNeeds) ? s.unlistedNeeds : []) {
    const row = g as Record<string, unknown> | null;
    if (!row || !AGENT_ID(row.agentId)) continue;
    const needs = needsOf(row.needs);
    if (needs.length) unlistedNeeds.push({ agentId: row.agentId, needs });
  }
  const count = typeof s.needsYouCount === "number" && Number.isSafeInteger(s.needsYouCount) && s.needsYouCount >= 0 ? s.needsYouCount : 0;
  return { instanceId: s.instanceId, personKey: s.personKey, cursor: { streamId: cursor.streamId, after: cursor.after }, agents, unlistedNeeds, needsYouCount: count };
}

/** A checked `attentionChanged` payload; null when it is not one. */
export function readAttentionChange(v: unknown): AttentionChange | null {
  const d = v as { agentIds?: unknown; resync?: unknown } | null;
  if (!d || typeof d !== "object") return null;
  if (d.resync === true) return { resync: true };
  if (Array.isArray(d.agentIds)) {
    const ids = d.agentIds.filter(AGENT_ID);
    return ids.length ? { agentIds: ids } : null;
  }
  return null;
}
