import { replayView, REPLAY_SCHEMA } from "./incomingReplay";
import { maintenanceDelay } from "@cutex-desktop/cutex-client/systemEvents";
import { forwardedImages, ownerMessageRefs, type ForwardedImage } from "@cutex-desktop/cutex-client/attachmentRefs";
import { legacyTurnAccessFailure, ownerMessageFiles, readTurnFailureKind, type MessageFile, type TurnFailureKind } from "@cutex-desktop/cutex-client";
import { KNOWN_ITEM_TYPES } from "@cutex-desktop/cutex-client/toolRows";
import { observeLiveDurable, type LiveTimelineState } from "./liveDeltas";
import { TimelineEntries, turnById } from "./timelineEntries";
import { applySteerReceipt, type SteerReceipt } from "./legacyDelivery/steerReceipts";
import { readAcpContext, readDshContext, type DshContext } from "./dshContext";
import { isForkSignatureRejection } from "./forkProfile";
import { translate } from "../i18n";
import { eventMediaNotice, mediaRecord } from "../../../shared/mediaBlobs";
// Projects cute-codex thread history (thread/read) + live app-server notifications into a
// renderable timeline. Pure and framework-free so it can be unit-tested.
import type { ClaudeModelStatus } from "./observedModel";
import { windowsSandboxSetupOutcomeOf, type WindowsSandboxSetupOutcome } from "../../../shared/windowsSandbox";
import type { EventEnvelope, LatestPlan, LatestTokenUsage, PendingServerRequest } from "@cutex-desktop/protocol";
import type { ApprovalsReviewer, GuardianApprovalReviewAction, GuardianApprovalReviewStatus, GuardianRiskLevel, GuardianUserAuthorization, ThreadGoal } from "@cutex-desktop/protocol/codex/v2";
import { messageImages, messageSkills, type MessageImage, type MessageSkill } from "../../../shared/input";
import { mergeRateLimits, type RateLimitsLike } from "./quota";
import { PEER_ID } from "../../../shared/peers";
import { nextPlan } from "./planState";
import { PEER_SOURCE_ID, PEER_VIEW_SCHEMA, agentMessageText, deliveryKindOf, isPeerSource, peerDisplayName, peerInstanceFromOrigin, peerTellSender, peerViewFacts, type AgentEnvelope, type DeliveryKind } from "./legacyDelivery/agentMessages";
import { ownerAlarmText } from "./alarmText";
import { receivedPeerNotice, peerNoticeLine, type PeerNotice } from "./peerNotice";
import type { InteractionRecord } from "./interactionLog";
import { retryNoticeOf, statusFromInfo, type RetryNotice } from "./retryNotice";
import { atTurnStart, pendingFromStatus, settledBy, statusTellsPending, type PendingSettings } from "./pendingSettings";

export type TurnStatus = "inProgress" | "completed" | "interrupted" | "failed";

/** Minimal structural view of the ThreadItem union we render; unknown variants pass through. */
export interface RawItem {
  type: string;
  id: string;
  [key: string]: unknown;
}

export interface ExternalMessage {
  peerNotice?: PeerNotice;
  senderId: string;
  senderName: string;
  deliveryMode: string | null;
  text: string;
  schema: string | null;
  /** Structured view data (externalInputView.data), e.g. task assignment fields. */
  data: Record<string, unknown>;
  /** The event body's `type` ("MESSAGE" | "ASK" | "ANSWER" | "QUESTION" | …; older cutex: "message", "alarm", …). */
  eventType: string | null;
  /** The event body's `source.kind` ("agent" | "service" | "owner" | …). */
  sourceKind: string | null;
  /** The event body's own `source.id` (`senderId` may be a view's display sender). */
  sourceId?: string | null;
  /** The authenticated sender's peer instance, carried by a peer view or its trusted envelope. */
  peerInstanceId?: string | null;
  /** The event body's `delivery` as sent, when the body has the key (Native / Claude history projections leave it out). */
  delivery?: unknown;
  hasDelivery?: boolean;
  /** Agent messages v2: the structured Sender header / view facts (absent on older messages). */
  envelope?: AgentEnvelope;
  /** owner-attachment-forward-v1: the owner images this message forwards (absent: none). */
  images?: ForwardedImage[];
  /**
   * The text as delivered to the agent, when `text` shows something else (the alarm view's body, a stripped envelope):
   * the collapsed 「原文」 of a localized system row (agent-language contract 2026-12-14). Absent: `text` is it.
   */
  raw?: string;
  /** cutex held it back for maintenance this many minutes (its first line said so; contract batch 2). */
  delayedMinutes?: number;
}

/** A final message too big for its event: main reads the full text (or history again). `at`: when this view started waiting (ms). */
export type FullTextPending = { streamId: string; sequence: number; eventId: string; at?: number };

/** agentMessage.moderation that hides or blocks the text (moderated, or a display of "hide" / "block"). */
function moderatedMessage(moderation: unknown): boolean {
  if (!moderation || typeof moderation !== "object") return false;
  const m = moderation as { moderated?: unknown; display?: { mode?: unknown } | null };
  return m.moderated === true || m.display?.mode === "hide" || m.display?.mode === "block";
}

export type TimelineEntry =
  | { kind: "user"; id: string; text: string; turnId: string; images?: MessageImage[]; /** Plain attachments (shared file transfer 1C): cards under the message. */ files?: MessageFile[]; /** Skills bound to it (编辑并重发 puts them back). */ skills?: MessageSkill[]; /** clientUserMessageId cutex passed through (cute-codex userMessage.clientId). */ clientId?: string }
  | { kind: "agent"; id: string; text: string; turnId: string; streaming: boolean; liveIncomplete?: boolean; fullTextPending?: FullTextPending; /** The runtime withheld its text (agentMessage.moderation): an empty one says so instead of vanishing. */ moderated?: true }
  | { kind: "received"; id: string; turnId: string; message: ExternalMessage; /** The bus message id when the runtime's item id is another one (ACP: `<turn>:external:<n>`, item `cutexMessageId`); Native and Claude key the item by the message id itself. */ messageId?: string }
  | { kind: "sent"; id: string; turnId: string | null; to: string; deliveryMode: string; text: string; /** Bus message id (status lookup); absent on older entries. */ messageId?: string; /** note / wake as cutex reported it (agent-messages-v2). */ deliveryKind?: DeliveryKind; /** The text the agent wrote, when the call that sent it is known (lib/sentToolPairs); `text` is the whole body. */ preview?: string }
  | { kind: "tool"; id: string; turnId: string; item: RawItem }
  /** `/review`: enteredReviewMode (what is reviewed) / exitedReviewMode (the review text). */
  | { kind: "review"; id: string; turnId: string; phase: "entered" | "exited"; text: string }
  /** Plan mode's proposed plan (native `plan` item, parsed out of `<proposed_plan>`). */
  | { kind: "plan"; id: string; turnId: string; text: string; streaming: boolean }
  /** `update_plan` checklist (turn/plan/updated), one per turn, replaced on each update. */
  | { kind: "checklist"; id: string; turnId: string; explanation: string | null; steps: PlanStep[] }
  /**
   * Native `reasoning` item: raw reasoning text (`content`, models that stream it) and/or reasoning
   * summaries (`summary`), filled live by item/reasoning/* deltas. Times are when this desktop saw it
   * start / end (unix s; null from history, which carries none).
   */
  | { kind: "reasoning"; id: string; turnId: string; summary: string[]; content: string[]; streaming: boolean; startedAt: number | null; completedAt: number | null; liveIncomplete?: boolean; fullTextPending?: FullTextPending }
  /** A handled server request (question / approval / elicitation) kept as one row (lib/interactionLog). */
  | { kind: "interaction"; id: string; turnId: string; record: InteractionRecord }
  /**
   * Native's automatic approval reviewer outside a tool row: a review without a target item (network
   * access) or a `guardianWarning` no running review accounts for.
   */
  | { kind: "notice"; id: string; turnId: string; review?: AutoReview; text?: string; media?: true; compaction?: CompactionMark; maintenance?: true }
  /** A known item without a row of its own (media only), or — `unknown` — an item type this app does not know (a newer
   *  host): that one keeps a row, 「未知条目（type）」 with its raw JSON (components/UnknownItemRow). */
  | { kind: "other"; id: string; turnId: string; item: RawItem; unknown?: true };

/**
 * One decision of Codex's automatic approval reviewer (`item/autoApprovalReview/started|completed`,
 * [UNSTABLE] native shape). A review with a target item is shown on that tool row: the item carries it
 * as `item.autoReview` (desktop-only field, re-attached whenever the item is replaced).
 */
export interface AutoReview {
  reviewId: string;
  targetItemId: string | null;
  turnId: string;
  status: GuardianApprovalReviewStatus;
  riskLevel: GuardianRiskLevel | null;
  userAuthorization: GuardianUserAuthorization | null;
  rationale: string | null;
  action: GuardianApprovalReviewAction | null;
}

/** The review a tool item carries (see {@link AutoReview}), else null. */
export function autoReviewOf(item: RawItem): AutoReview | null {
  const review = item.autoReview as AutoReview | undefined;
  return review && typeof review.reviewId === "string" ? review : null;
}

/** An `item/autoApprovalReview/*` payload as an {@link AutoReview}, else null. */
export function autoReviewFromParams(params: Record<string, unknown>, fallbackTurnId: string | null): AutoReview | null {
  const review = params.review as { status?: unknown; riskLevel?: unknown; userAuthorization?: unknown; rationale?: unknown } | undefined;
  if (typeof params.reviewId !== "string" || !review || typeof review.status !== "string") return null;
  return {
    reviewId: params.reviewId,
    targetItemId: typeof params.targetItemId === "string" && params.targetItemId ? params.targetItemId : null,
    turnId: typeof params.turnId === "string" && params.turnId ? params.turnId : (fallbackTurnId ?? ""),
    status: review.status as GuardianApprovalReviewStatus,
    riskLevel: typeof review.riskLevel === "string" ? (review.riskLevel as GuardianRiskLevel) : null,
    userAuthorization: typeof review.userAuthorization === "string" ? (review.userAuthorization as GuardianUserAuthorization) : null,
    rationale: typeof review.rationale === "string" && review.rationale.trim() ? review.rationale.trim() : null,
    action: params.action && typeof params.action === "object" ? (params.action as GuardianApprovalReviewAction) : null,
  };
}

/** One step of the model's `update_plan` todo list (TurnPlanStep on the wire). */
export interface PlanStep {
  step: string;
  status: "pending" | "inProgress" | "completed";
}

/** The latest `update_plan` snapshot of a thread (what the status capsule's 进程 shows). */
export interface PlanSnapshot {
  threadId: string | null;
  turnId: string;
  explanation: string | null;
  steps: PlanStep[];
  /** The agent emptied its list since (lib/planState): kept, shown greyed as 已清空. */
  cleared?: boolean;
  /** The owner hid it (×) until a different non-empty snapshot arrives. */
  dismissed?: boolean;
}

export interface TurnView {
  id: string;
  status: TurnStatus;
  startedAt: number | null;
  completedAt: number | null;
  entryIds: string[];
  /** A failed turn's error (`turn.error`: message, then additionalDetails), shown after the turn
   *  (TurnErrorRow). Absent / null otherwise. */
  error?: string | null;
  /** cutex's classification of that error (`turn.error.cutexCode`, r261: e.g. `tool_schema_rejected`); absent on
   *  older cutex. */
  errorCode?: string | null;
  /** Terminal classification only. Keep transient reconnects on the retry notice path. */
  failureKind?: TurnFailureKind | null;
  failureStatus?: number | null;
  /** Native is retrying the model request (`error` with willRetry): the latest attempt, shown under
   *  the running turn until the next output (delta / item) or the turn's end. */
  retry?: RetryNotice | null;
}

export interface TimelineState {
  /** Shell lifecycle notices invalidate the shared background-terminal snapshot, including after a turn ends. */
  backgroundTerminalsVersion?: number;
  /** Native input progress, independent of delayed transcript persistence. */
  steerReceipts?: Map<string, SteerReceipt>;
  /** Non-durable text identity and offset checks, bounded to current starts. */
  liveDeltas?: LiveTimelineState;
  fullTextItemTerminal?: boolean;
  fullTextItemTerminalGeneration?: number;
  threadId: string | null;
  turns: TurnView[];
  entries: Map<string, TimelineEntry>;
  /** Pending server requests (approvals / questions) keyed by native request id. */
  pending: Map<string, { id: string | number; method: string; params: unknown }>;
  /**
   * Requests this desktop answered whose reply is still in flight (store.respond): out of `pending`
   * already, back in if the reply fails — unless `serverRequest/resolved` removed them from here.
   */
  answering: Set<string>;
  activeTurnId: string | null;
  /** Live thread settings (model, effort, approvalPolicy, sandboxPolicy, …). */
  settings: ThreadSettingsView | null;
  /** A model / effort switch the runtime deferred to the next turn (lib/pendingSettings); `settings` keeps the effective pair. */
  pendingSettings?: PendingSettings | null;
  /** Context usage: last-turn input tokens vs model context window. */
  contextUsage: { used: number; window: number | null; dsh?: DshContext } | null;
  /** Account rate limits of this agent's app-server (sparse updates merged). */
  rateLimits: RateLimitsLike | null;
  /** When the last rate-limit update arrived (unix seconds; shown as "queried at"). */
  rateLimitsObservedAt: number | null;
  /** Thread goal (`/goal`): seeded by thread/goal/get, live via thread/goal/updated|cleared. */
  goal: ThreadGoal | null;
  /**
   * Latest `update_plan` snapshot (live from turn/plan/updated). Native history has none
   * (thread/read never contains it), so after a re-bootstrap it is re-seeded (`seedPlan`) from what
   * this desktop saw on the host feed, else from cutex `latestPlan` (recovered from the rollout).
   */
  plan: PlanSnapshot | null;
  /** Last native `windowsSandbox/setupCompleted` of this agent's runtime (cutex windows-sandbox-readiness). */
  windowsSandboxSetup?: WindowsSandboxSetupOutcome | null;
  /** Automatic-reviewer decisions seen live, by reviewId (thread/read has none). */
  autoReviews?: Map<string, AutoReview>;
  /** Last live `claude/model/observed` status (Claude adapters with modelObservation; lib/observedModel). */
  modelObservation?: ClaudeModelStatus | null;
}

export interface ThreadSettingsView {
  model?: string | null;
  modelProvider?: string | null;
  effort?: string | null;
  /** Selected service tier (`priority` = Fast, `default` = standard, null = profile config). */
  serviceTier?: string | null;
  approvalPolicy?: unknown;
  /** Who reviews escalations (native ThreadSettings / thread resume): `auto_review` = 「自动」. */
  approvalsReviewer?: ApprovalsReviewer | null;
  sandboxPolicy?: { type?: string } | null;
  activePermissionProfile?: { id?: string } | null;
  cwd?: string | null;
  /** cute-codex CollaborationMode (`/plan`). */
  collaborationMode?: { mode?: string | null; settings?: Record<string, unknown> | null } | null;
  [key: string]: unknown;
}

export function emptyTimeline(): TimelineState {
  return { threadId: null, turns: [], entries: new TimelineEntries(), pending: new Map(), answering: new Set(), activeTurnId: null, settings: null, contextUsage: null, rateLimits: null, rateLimitsObservedAt: null, goal: null, plan: null };
}

/** The `update_plan` snapshot carried by a native `turn/plan/updated` envelope, else null. */
export function planSnapshotOf(envelope: EventEnvelope): PlanSnapshot | null {
  const message = envelope.native?.message;
  if (envelope.native?.kind === "serverRequest" || message?.method !== "turn/plan/updated") return null;
  const params = (message.params ?? {}) as { threadId?: unknown; turnId?: unknown; explanation?: unknown; plan?: unknown };
  return {
    threadId: typeof params.threadId === "string" ? params.threadId : null,
    turnId: String(params.turnId ?? ""),
    explanation: typeof params.explanation === "string" ? params.explanation : null,
    steps: Array.isArray(params.plan) ? (params.plan as PlanStep[]) : [],
  };
}

/** cutex `latestPlan` (bootstrap / offline history) as a snapshot, else null. */
export function planFromLatest(latest: LatestPlan | null | undefined): PlanSnapshot | null {
  if (!latest || typeof latest.turnId !== "string" || !Array.isArray(latest.plan)) return null;
  return { threadId: latest.threadId ?? null, turnId: latest.turnId, explanation: latest.explanation ?? null, steps: latest.plan };
}

/**
 * After a re-bootstrap (agent re-opened, resync, revert), put back the kept snapshot — thread/read has
 * no plan. Only for this thread and when the timeline has no live plan yet; which snapshot (local
 * cache or cutex `latestPlan`) and whether its turn was reverted is decided by lib/planState
 * (bootPlan / planTurnGone). Returns true if seeded.
 */
export function seedPlan(state: TimelineState, plan: PlanSnapshot | null | undefined): boolean {
  if (!plan || state.plan || !state.threadId) return false;
  if (plan.threadId !== state.threadId) return false;
  state.plan = plan;
  return true;
}

/**
 * Put one handled-interaction record (lib/interactionLog) into its turn, after the entries already
 * there (records are created when the reply lands, so at that moment they are chronologically last;
 * later items append behind them). An update of an existing row (same identity, `record.key`) keeps its
 * entry id and position, so an open row stays open. The record's turn gone (revert, history window) or
 * unknown → not shown. A saved record (cutex history) goes only into its own loaded 回合 — never the
 * active one, never without a turn — right after its request's item when the 回合 has it, else at the
 * end. Returns true if anything changed.
 */
export function insertInteraction(state: TimelineState, record: InteractionRecord): boolean {
  const id = `interaction:${record.key}`;
  const known = state.entries.get(id);
  if (known?.kind === "interaction") {
    // Upgraded in place: same id, same turn, same position.
    if (known.record === record) return false;
    state.entries.set(id, { kind: "interaction", id, turnId: known.turnId, record });
    return true;
  }
  const loaded = (turnId: string) => state.turns.some((t) => t.id === turnId);
  // A record of a turn this view no longer has (reverted, outside the loaded history window) stays
  // out — never moved into whatever turn runs now. Only a live record without a turn falls back to it.
  const turnId = record.saved
    ? record.turnId && loaded(record.turnId) ? record.turnId : null
    : !record.turnId ? state.activeTurnId : loaded(record.turnId) || record.turnId === state.activeTurnId ? record.turnId : null;
  if (!turnId) return false;
  const entryIds = ensureTurn(state, turnId).entryIds;
  const anchor = record.saved && record.itemId ? entryIds.indexOf(record.itemId) : -1;
  if (anchor >= 0) {
    // After the item and any rows already anchored behind it (a batch is applied oldest first).
    let at = anchor + 1;
    while (at < entryIds.length && state.entries.get(entryIds[at]!)?.kind === "interaction") at++;
    entryIds.splice(at, 0, id);
  } else entryIds.push(id);
  state.entries.set(id, { kind: "interaction", id, turnId, record });
  return true;
}

/** Re-put this run's interaction rows into a freshly bootstrapped timeline (load / resync). */
export function seedInteractions(state: TimelineState, records: readonly InteractionRecord[]): boolean {
  let changed = false;
  for (const record of records) if (insertInteraction(state, record)) changed = true;
  return changed;
}

/** Context usage carried by a native `thread/tokenUsage/updated` envelope (with its thread), else null. */
export function contextUsageOf(envelope: EventEnvelope): { threadId: string | null; used: number; window: number | null; dsh?: DshContext } | null {
  const message = envelope.native?.message;
  if (envelope.native?.kind === "serverRequest") return null;
  if (message?.method === "dsh/contextUsage/updated" || message?.method === "kimi/contextUsage/updated" || message?.method === "antigravity/contextUsage/updated") {
    const params = message.params as Record<string, unknown> | undefined;
    const dsh = readAcpContext(params);
    return dsh ? { threadId: typeof params?.threadId === "string" ? params.threadId : null, used: dsh.used, window: dsh.size, dsh } : null;
  }
  if (message?.method !== "thread/tokenUsage/updated") return null;
  const params = (message.params ?? {}) as { threadId?: unknown; tokenUsage?: { last?: { inputTokens?: number }; modelContextWindow?: number | null } };
  if (!params.tokenUsage) return null;
  return {
    threadId: typeof params.threadId === "string" ? params.threadId : null,
    used: params.tokenUsage.last?.inputTokens ?? 0,
    window: params.tokenUsage.modelContextWindow ?? null,
  };
}

/**
 * cutex `latestTokenUsage` (bootstrap / offline history, recovered from the rollout) in the shape
 * of {@link contextUsageOf}, else null.
 */
export function contextUsageFromLatest(latest: LatestTokenUsage | null | undefined): { threadId: string | null; used: number; window: number | null; dsh?: DshContext } | null {
  if (!latest || typeof latest.threadId !== "string" || !latest.tokenUsage) return null;
  return {
    threadId: latest.threadId,
    used: latest.tokenUsage.last?.inputTokens ?? 0,
    window: latest.tokenUsage.modelContextWindow ?? null,
  };
}

/**
 * After a re-bootstrap, put back the context usage this desktop last saw for the thread: thread/read
 * has no token usage and the runtime only reports it at the end of a model request, so without this
 * the composer's context ring stays empty until the next turn. Returns true if seeded.
 */
export function seedContextUsage(state: TimelineState, cached: { threadId: string | null; used: number; window: number | null; dsh?: DshContext } | null | undefined): boolean {
  if (!cached || state.contextUsage || !state.threadId || cached.threadId !== state.threadId) return false;
  state.contextUsage = { used: cached.used, window: cached.window, ...(cached.dsh ? { dsh: cached.dsh } : {}) };
  return true;
}

/**
 * An alarm's owner-visible text (cutex r302): the `cutex.alarm.v1` view's `body` is the reminder as it was set; the
 * model-facing text can carry internal references to the owner message it came from (a personal assistant's
 * recurring alarm). Null when this is not an alarm or has no such body (older hosts, r301): its text stays as today.
 * The view decides, not the event type (timeline gallery 2026-12-05): cutex attaches it only to event type `alarm`
 * today (codex bridge, Claude runtime, recurring-task alarms), and one on another type shows the same body. An agent's
 * message never carries cutex's alarm view, so an agent source keeps its text.
 */
function alarmViewBody(view: { schema?: string; data?: Record<string, unknown>; body?: unknown } | null | undefined, sourceKind: unknown): string | null {
  if (view?.schema !== "cutex.alarm.v1" || sourceKind === "agent") return null;
  const body = view.data?.body ?? view.body;
  return typeof body === "string" ? body : null;
}

/** Decode cute-codex external input (functionCallOutput name=external_event). */
export function parseExternalInput(item: RawItem): ExternalMessage | null {
  if (item.type !== "functionCallOutput" || item.name !== "external_event") return null;
  let view = item.externalInputView as { schema?: string; data?: Record<string, unknown> } | null | undefined;
  let body: { source?: { id?: string; kind?: unknown }; text?: string; type?: unknown; eventType?: unknown; delivery?: unknown; images?: unknown; attachments?: unknown } = {};
  // FunctionCallOutputBody = string | Array<{type:"input_text", text} | ...>
  const output = item.output;
  const outputText =
    typeof output === "string"
      ? output
      : Array.isArray(output)
        ? output
            .filter((part): part is { type: "input_text"; text: string } => part?.type === "input_text")
            .map((part) => part.text)
            .join("")
        : JSON.stringify(output ?? "");
  try {
    body = JSON.parse(outputText) as typeof body;
  } catch {
    body = { text: outputText };
  }
  // cutex's maintenance-delay first line (agent-language contract batch 2): read off before the text is parsed; the
  // delivered text (with it) stays the 原文.
  const delivered = typeof body.text === "string" ? body.text : null;
  const delay = delivered !== null ? maintenanceDelay(delivered) : null;
  if (delay) body = { ...body, text: delay.rest };
  if (!view?.schema && body) view = replayView(body) ?? view;
  const data = view?.data ?? {};
  // Agent messages: the view body (v2) or the payload after the header; the v2 Sender header is
  // returned as nvelope. Other views keep their raw text (lib/agentMessages).
  const agentView = !view?.schema || view.schema === "cutex.agent-message.v1";
  const parsed = agentMessageText(String(body.text ?? ""), agentView ? data : {});
  const alarmBody = alarmViewBody(view, body.source?.kind);
  // Without the alarm view's body, an alarm (or a personal-assistant request without its view) still drops the model-facing header (lib/alarmText).
  const { text, envelope } = alarmBody === null ? { ...parsed, text: parsed.envelope ? parsed.text : ownerAlarmText(parsed.text) } : { text: alarmBody, envelope: null };
  const eventType = typeof body.type === "string" ? body.type : typeof body.eventType === "string" ? body.eventType : null;
  // Leave model-facing JSON out of copies, transcripts, search and the original-text affordance.
  const peerNotice = receivedPeerNotice(body.source ?? {}, eventType, view?.schema, data, text, typeof body.text === "string" ? body.text : "");
  if (peerNotice) {
    const senderId = body.source?.id ?? "unknown";
    return {
      peerNotice, senderId, senderName: senderId, sourceId: senderId, sourceKind: "service", eventType,
      schema: view?.schema ?? null, data: {}, deliveryMode: null, text: peerNoticeLine(translate, peerNotice),
      ...(delay ? { delayedMinutes: delay.minutes } : {}),
    };
  }
  // A cross-host note (cutex frames it as the cutex-peers service): its remote agent — from the Claude runtime's
  // cutex.peer-message.v1 view (validated facts), else (Codex: no view) from cutex's own Sender header.
  const peerView = view?.schema === PEER_VIEW_SCHEMA && isPeerSource(body.source);
  const fromView = peerView ? peerViewFacts(data) : null;
  // A view cut at 16 KB: the whole body is cutex's own Payload in the text (what the model got), when it has the
  // header (review 1d2017c9c P3-5).
  const viewFacts = fromView?.bodyTruncated && envelope ? { ...fromView, body: null, bodyTruncated: false } : fromView;
  // No view (Codex), or a peer view missing its sender facts (review 1d2017c9c P3-4): cutex's Sender header.
  const header = !view?.schema || (peerView && !fromView) ? peerTellSender(body.source, eventType, envelope) : null;
  const viewMode = peerView && typeof data.deliveryMode === "string" ? data.deliveryMode : null;
  const peer = viewFacts ?? (header ? { ...header, deliveryMode: typeof body.delivery === "string" ? body.delivery : viewMode, kind: null, body: null, bodyTruncated: false, downgraded: peerView && data.wakeDowngraded === true } : null);
  const senderId = peer ? peer.id : String((view?.schema === REPLAY_SCHEMA ? body.source?.id : data.senderId ?? body.source?.id) ?? "unknown");
  // owner-attachment-forward-v1: images a Director forwarded (and the text-only model's fallback lines, shown as a status).
  if (peer) {
    // An agent on another host: its name@host, a note / wake by the delivery cutex gave it. Its Reply line is how to
    // answer across hosts, not 只能回复 (that one is about this host's agent_list; it is reachable there); no 原文.
    const name = peerDisplayName(peer.label, peer.host);
    const peerInstanceId = fromView && typeof data.peerId === "string" && PEER_ID.test(data.peerId)
      ? data.peerId
      : peerInstanceFromOrigin(String(body.text ?? ""), peer.host);
    const forwarded = forwardedImages(body, data.ownerImageRefs, peer.body ?? text);
    return {
      senderId, senderName: name, deliveryMode: peer.deliveryMode, text: forwarded.text, schema: null,
      ...(forwarded.images.length ? { images: forwarded.images } : {}),
      data: { ...data, senderId, senderName: name, peerHost: peer.host, ...(peer.deliveryMode ? { deliveryMode: peer.deliveryMode } : {}) },
      eventType, sourceKind: "peer", sourceId: PEER_SOURCE_ID, peerInstanceId,
      ...("delivery" in body ? { delivery: body.delivery, hasDelivery: true } : {}),
      envelope: {
        sender: envelope?.sender ?? name, narrower: envelope?.narrower ?? false, replyOnly: false,
        kind: peer.kind ?? envelope?.kind ?? deliveryKindOf(null, peer.deliveryMode),
        bodyTruncated: peer.bodyTruncated || !!envelope?.bodyTruncated, downgraded: peer.downgraded || !!envelope?.downgraded,
      },
      ...(delay ? { delayedMinutes: delay.minutes } : {}),
    };
  }
  const forwarded = forwardedImages(body, data.ownerImageRefs, text);
  return {
    senderId,
    senderName: String(data.senderName ?? senderId),
    deliveryMode: typeof data.deliveryMode === "string" ? data.deliveryMode : null,
    text: forwarded.text,
    schema: view?.schema ?? null,
    ...(forwarded.images.length ? { images: forwarded.images } : {}),
    data,
    // `type` (Codex runtimes) or `eventType` (the Claude runtime's external input, e.g. `memory_index_changed`).
    eventType,
    sourceKind: typeof body.source?.kind === "string" ? body.source.kind : null,
    // A cutex service's own id (lib/agentIdentity checks it; an agent's message does not need it).
    ...(body.source?.kind === "service" && typeof body.source.id === "string" ? { sourceId: body.source.id } : {}),
    ...(body && typeof body === "object" && "delivery" in body ? { delivery: body.delivery, hasDelivery: true } : {}),
    ...(envelope ? { envelope } : {}),
    // Only cutex's own events show a 原文 (an agent's message shows its own body): no second copy of every message.
    ...(body.source?.kind !== "agent" && delivered !== null && delivered !== forwarded.text ? { raw: delivered } : {}),
    ...(delay ? { delayedMinutes: delay.minutes } : {}),
  };
}


/** Image refs by position; only when every image part made a thumbnail (else the order is not known). */
function withRefs(images: MessageImage[], refs: readonly (string | null)[]): MessageImage[] {
  if (!refs.some(Boolean) || refs.length !== images.length) return images;
  return images.map((img, i) => (refs[i] ? { ...img, attachmentRef: refs[i]! } : img));
}

export function userText(item: RawItem): string {
  // The 附件引用 lines are never text (activity lines, 编辑并重发); a no-op on already parsed content.
  const { content: withRefs } = ownerMessageRefs((item.content as { type: string; text?: string }[] | undefined) ?? [], item.attachmentRefs);
  // Nor the cutex_file_attachment_v1 lines of plain attachments (they show as file cards).
  const { content } = ownerMessageFiles(withRefs);
  return content
    // Only the text: images and skills show as thumbnails / chips, and an unknown item type is never shown as
    // 「[type]」 (this text is what 编辑并重发 sends again).
    .filter((part) => part.type === "text")
    .map((part) => part.text ?? "")
    .join("\n");
}

const TOOL_TYPES = new Set([
  "commandExecution",
  "fileChange",
  "mcpToolCall",
  "dynamicToolCall",
  "webSearch",
  "collabAgentToolCall",
  "imageView",
]);

/** Every ThreadItem type of the generated protocol (packages/protocol codex/v2/ThreadItem): any other is unknown. Shared
 *  with the phone (cutex-client toolRows). */
export { KNOWN_ITEM_TYPES };

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map((v) => (typeof v === "string" ? v : "")) : []);

/** When a native event arrived (cutex's receive time), unix seconds. */
function eventTime(envelope: EventEnvelope): number {
  const received = Date.parse(envelope.receivedAt);
  return (Number.isFinite(received) ? received : Date.now()) / 1000;
}

/** Live reasoning text: append `delta` to part `index` of `summary` / `content` (creating the entry). */
function appendReasoning(state: TimelineState, itemId: string, turnId: string, field: "summary" | "content", index: number, delta: string, at: number): void {
  const existing = state.entries.get(itemId);
  const entry = existing?.kind === "reasoning" ? existing : { kind: "reasoning" as const, id: itemId, turnId, summary: [], content: [], streaming: true, startedAt: at, completedAt: null };
  const parts = [...entry[field]];
  while (parts.length <= index) parts.push("");
  parts[index] += delta;
  upsert(state, { ...entry, [field]: parts });
}

export function entryFromItem(item: RawItem, turnId: string, streaming = false): TimelineEntry {
  if (eventMediaNotice(item)) return { kind: "notice", id: item.id, turnId, media: true, text: translate("image.eventTruncated") };
  switch (item.type) {
    case "userMessage": {
      // owner-attachment-forward-v1: the structured attachmentRefs (history-read-v1) else the 附件引用 text part after an
      // image is its reference; that text part is never message text.
      const { content: referenced, refs } = ownerMessageRefs((item.content as { type: string; text?: unknown }[] | undefined) ?? [], item.attachmentRefs);
      // Plain attachments: history's fileAttachments, else the model-facing lines in the text (never message text).
      const { content, files } = ownerMessageFiles(referenced, item.fileAttachments);
      const images = withRefs(messageImages(content), refs);
      const skills = messageSkills(content);
      const clientId = typeof item.clientId === "string" && item.clientId ? item.clientId : undefined;
      return { kind: "user", id: item.id, text: userText({ ...item, content }), turnId, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), ...(skills.length ? { skills } : {}), ...(clientId ? { clientId } : {}) };
    }
    case "agentMessage":
      return { kind: "agent", id: item.id, text: String(item.text ?? ""), turnId, streaming, ...(moderatedMessage(item.moderation) ? { moderated: true as const } : {}) };
    case "functionCallOutput": {
      const message = parseExternalInput(item);
      // ACP runtimes (Kimi / Antigravity / DSH) number their items per turn and carry the bus id as cutexMessageId.
      const messageId = typeof item.cutexMessageId === "string" && item.cutexMessageId && item.cutexMessageId !== item.id ? item.cutexMessageId : undefined;
      if (message) return { kind: "received", id: item.id, turnId, message, ...(messageId ? { messageId } : {}) };
      return { kind: "other", id: item.id, turnId, item };
    }
    case "plan":
      return { kind: "plan", id: item.id, turnId, text: String(item.text ?? ""), streaming };
    case "enteredReviewMode":
    case "exitedReviewMode":
      return { kind: "review", id: item.id, turnId, phase: item.type === "enteredReviewMode" ? "entered" : "exited", text: String(item.review ?? "") };
    case "reasoning":
      return { kind: "reasoning", id: item.id, turnId, summary: strings(item.summary), content: strings(item.content), streaming, startedAt: null, completedAt: null };
    case "contextCompaction":
      return { kind: "notice", id: item.id, turnId, compaction: { at: null } };
    default:
      if (TOOL_TYPES.has(item.type)) return { kind: "tool", id: item.id, turnId, item };
      return KNOWN_ITEM_TYPES.has(item.type) ? { kind: "other", id: item.id, turnId, item } : { kind: "other", id: item.id, turnId, item, unknown: true };
  }
}

interface RawTurn {
  id: string;
  status: TurnStatus;
  items?: RawItem[];
  startedAt?: number | null;
  completedAt?: number | null;
  error?: { failureKind?: unknown; message?: unknown; additionalDetails?: unknown; cutexCode?: unknown; codexErrorInfo?: unknown; code?: unknown; status?: unknown } | null;
}

/**
 * The runtime compacted the conversation's context here (contextCompaction item): a light 「已压缩上下文」 divider,
 * with the time when it was seen live (a history read has no time for it). Gallery review 2026-12-05: it was skipped.
 */
export interface CompactionMark {
  /** Unix seconds when cutex received it; null from a history read. */
  at: number | null;
}

/** cutex's code on a native turn error (`cutexCode`, r261), null when absent. */
export function turnErrorCode(error: RawTurn["error"]): string | null {
  return error && typeof error === "object" && typeof error.cutexCode === "string" && error.cutexCode ? error.cutexCode : null;
}

/**
 * cutex r295 (Claude): `additionalDetails` may be a JSON string whose `diagnosticCode` classifies the failure;
 * "unreachable" = the model provider could not be reached (an identified network error, this request only).
 * Parsed defensively: anything else is not a diagnostic.
 */
export function turnDiagnosticCode(error: RawTurn["error"]): string | null {
  const details = error && typeof error === "object" ? error.additionalDetails : null;
  if (typeof details !== "string" || details.length > 8192 || !details.trimStart().startsWith("{")) return null;
  try {
    const value = JSON.parse(details) as { diagnosticCode?: unknown } | null;
    return value && typeof value === "object" && typeof value.diagnosticCode === "string" && value.diagnosticCode ? value.diagnosticCode : null;
  } catch {
    return null;
  }
}

/**
 * The provider refused the request for its rate limit (HTTP 429), whichever runtime reports it: Native's
 * `codexErrorInfo` (`{ responseTooManyFailedAttempts: { httpStatusCode: 429 } }` and the like), DSH / Kimi's ACP error
 * (`code: "RATE_LIMIT"`, `status: 429`, dsh-runtime 2026-12-01), or the provider's own words in the message.
 */
export function turnRateLimited(error: RawTurn["error"]): boolean {
  if (!error || typeof error !== "object") return false;
  if (error.status === 429 || (typeof error.code === "string" && /^rate[_ -]?limit(ed)?$/i.test(error.code))) return true;
  const info = error.codexErrorInfo;
  if (info && typeof info === "object") {
    for (const value of Object.values(info as Record<string, unknown>)) if ((value as { httpStatusCode?: unknown } | null)?.httpStatusCode === 429) return true;
  }
  const message = typeof error.message === "string" ? error.message : "";
  return /\b429\b.{0,24}too many requests|rate_limit_error|\brate[_ ]limit(?:ed)?\b.{0,40}\b429\b/i.test(message);
}

/** Keep only the HTTP number for the disclosure, never request headers or the provider's body. */
function failureStatus(error: RawTurn["error"]): number | null {
  if (!error || typeof error !== "object") return null;
  const status = error.status ?? error.code;
  if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) return status;
  const match = typeof error.message === "string" && /^(?:unexpected status|API Error:) ([45]\d\d)\b/i.exec(error.message);
  return statusFromInfo(error.codexErrorInfo) ?? (match ? Number(match[1]) : null);
}

/** Preserve older hosts' explicit signals. Do not infer account type or delivery from HTTP status. */
function terminalKind(error: RawTurn["error"]): TurnFailureKind | null {
  if (!error || typeof error !== "object") return null;
  const kind = readTurnFailureKind(error);
  if (kind) return kind;
  const status = failureStatus(error);
  if (status === 403) return "provider_refused";
  if (error.codexErrorInfo === "unauthorized" || status === 401 || error.code === "unauthorized" ||
      error.code === "INVALID_API_KEY" || legacyTurnAccessFailure(error.message) === "auth_invalid")
    return "auth_invalid";
  if (turnRateLimited(error)) return "rate_limited";
  if (turnDiagnosticCode(error) === "unreachable") return "network";
  return null;
}

/** The text of a native `turn.error` (`TurnError`: message + optional additionalDetails); null when absent. */
export function turnErrorText(error: RawTurn["error"]): string | null {
  if (!error || typeof error !== "object") return null;
  // Rate limited (any runtime): the same plain words first, then the provider's own message.
  if (turnRateLimited(error)) {
    const message = typeof error.message === "string" ? error.message.trim() : "";
    return [translate("turn.error.rateLimited"), message].filter(Boolean).join("\n");
  }
  // A classified Claude failure: plain words first, then the provider's own message (the JSON details are not text).
  if (turnDiagnosticCode(error) === "unreachable") {
    const message = typeof error.message === "string" ? error.message.trim() : "";
    return [translate("turn.error.unreachable"), message].filter(Boolean).join("\n");
  }
  const parts = [error.message, error.additionalDetails]
    .filter((part): part is string => typeof part === "string")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.some(isForkSignatureRejection)) return translate("fork.error.signature");
  if (parts.length) return [...new Set(parts)].join("\n");
  // An ACP runtime's error may carry only a code / status (no message): show those rather than an empty row.
  const code = typeof error.code === "string" && error.code.trim() ? error.code.trim() : null;
  const status = typeof error.status === "number" && Number.isInteger(error.status) ? error.status : null;
  return code || status !== null ? [code, status !== null ? `status ${status}` : null].filter(Boolean).join(" · ") : null;
}

/** A bootstrap turn's `claudeRetry`, when it is a well-formed willRetry for this very turn; else null. */
function bootstrapRetry(turn: RawTurn & { claudeRetry?: unknown }): RetryNotice | null {
  const ext = turn.claudeRetry;
  if (!ext || typeof ext !== "object" || Array.isArray(ext)) return null;
  const params = ext as { willRetry?: unknown; turnId?: unknown; error?: unknown };
  if (params.willRetry !== true) return null;
  if (params.turnId !== undefined && params.turnId !== turn.id) return null;
  return retryNoticeOf(params.error, params);
}

/**
 * Build initial state from bootstrap `native.result` (thread/read) and
 * `cutexState.pendingServerRequests` (each `{runtimeGeneration, native: {id, method, params}}`).
 */
export function timelineFromThreadRead(result: unknown, pending: readonly PendingServerRequest[] = [], opts: { runtimeLive?: boolean } = {}): TimelineState {
  const state = emptyTimeline();
  const thread = (result as { thread?: { id?: string; turns?: RawTurn[]; dshContext?: unknown; kimiContext?: unknown; antigravityContext?: unknown } } | null)?.thread;
  const dsh = readDshContext(thread?.dshContext ?? (result as { dshContext?: unknown } | null)?.dshContext) ?? readAcpContext(thread?.kimiContext ?? (result as { kimiContext?: unknown } | null)?.kimiContext) ?? readAcpContext(thread?.antigravityContext ?? (result as { antigravityContext?: unknown } | null)?.antigravityContext);
  if (dsh) state.contextUsage = { used: dsh.used, window: dsh.size, dsh };
  state.threadId = thread?.id ?? null;
  // A thread read starts empty. Keep this index local to the read, so that
  // appends, reverts and prepended pages need no persistent invalidation.
  const readTurns = new Map<string, TurnView>();
  for (const turn of thread?.turns ?? []) {
    const view = ensureTurn(state, turn.id, readTurns);
    view.status = turn.status;
    view.startedAt = turn.startedAt ?? null;
    view.completedAt = turn.completedAt ?? null;
    view.error = turnErrorText(turn.error);
    view.errorCode = turnErrorCode(turn.error);
    if (turn.status === "failed") {
      view.failureKind = terminalKind(turn.error);
      view.failureStatus = failureStatus(turn.error);
    }
    // A running turn the Claude runtime keeps retrying (its optional `claudeRetry`, the same fields as an `error`
    // notification with willRetry): the retry notice after a reopen / restart, not a failure.
    const retry = turn.status === "inProgress" ? bootstrapRetry(turn as RawTurn & { claudeRetry?: unknown }) : null;
    if (retry) {
      view.retry = retry;
      view.error = null;
      view.errorCode = null;
    }
    for (const item of turn.items ?? []) upsert(state, entryFromItem(item, turn.id), readTurns);
    if (turn.status === "inProgress") state.activeTurnId = turn.id;
  }
  // Only the newest turn of a live runtime can still run; older ones a runtime left "inProgress"
  // (an adapter killed mid-turn, older Claude runtimes) were cut off. Offline history: none runs.
  settleStaleTurns(state, opts.runtimeLive === false ? null : (state.turns.at(-1)?.id ?? null), null);
  for (const request of pending) {
    const native = request.native;
    if (native && (typeof native.id === "string" || typeof native.id === "number") && typeof native.method === "string")
      state.pending.set(String(native.id), { id: native.id, method: native.method, params: native.params ?? {} });
  }
  return state;
}

/**
 * Mark every still-running turn except `keepTurnId` as interrupted: a thread runs one turn at a time,
 * so a turn that is still "inProgress" when a newer one starts, or when its runtime was replaced or
 * went offline, was cut off without its turn/completed (a runtime restarted mid-turn: older Claude
 * adapters never report it). Its streaming rows stop; its tool rows, still "inProgress", then read
 * 已中断 (toolLiveness: the turn is no longer running). A turn/completed arriving later still wins.
 * Returns true if anything changed.
 */
export function settleStaleTurns(state: TimelineState, keepTurnId: string | null, at: number | null = Date.now() / 1000): boolean {
  let changed = false;
  for (const turn of state.turns) {
    if (turn.status !== "inProgress" || turn.id === keepTurnId) continue;
    turn.status = "interrupted";
    turn.completedAt ??= at;
    turn.retry = null;
    if (state.activeTurnId === turn.id) state.activeTurnId = null;
    stopStreaming(state, turn);
    changed = true;
  }
  return changed;
}

function stopStreaming(state: TimelineState, view: TurnView): void {
  for (const id of view.entryIds) {
    const entry = state.entries.get(id);
    if ((entry?.kind === "agent" || entry?.kind === "plan") && entry.streaming) state.entries.set(id, { ...entry, streaming: false });
    if (entry?.kind === "reasoning" && entry.streaming) state.entries.set(id, { ...entry, streaming: false, completedAt: entry.startedAt === null ? null : view.completedAt });
  }
}

function ensureTurn(state: TimelineState, turnId: string, readTurns?: Map<string, TurnView>): TurnView {
  let turn = readTurns ? readTurns.get(turnId) : turnById(state.turns, turnId);
  if (!turn) {
    turn = { id: turnId, status: "inProgress", startedAt: null, completedAt: null, entryIds: [] };
    state.turns.push(turn);
    readTurns?.set(turnId, turn);
  }
  return turn;
}

function upsert(state: TimelineState, entry: TimelineEntry, readTurns?: Map<string, TurnView>): void {
  if (!state.entries.has(entry.id) && entry.turnId) ensureTurn(state, entry.turnId, readTurns).entryIds.push(entry.id);
  state.entries.set(entry.id, entry.kind === "tool" ? withReview(state, entry) : entry);
}

/** A tool entry with the latest review of its item attached (a replaced item loses the field). */
function withReview(state: TimelineState, entry: Extract<TimelineEntry, { kind: "tool" }>): TimelineEntry {
  let latest: AutoReview | null = null;
  for (const review of state.autoReviews?.values() ?? []) if (review.targetItemId === entry.item.id) latest = review;
  if (!latest || entry.item.autoReview === latest) return entry;
  return { ...entry, item: { ...entry.item, autoReview: latest } };
}

/** Record a review and show it: on its tool row (now or once the item arrives), else as a notice. */
function applyAutoReview(state: TimelineState, review: AutoReview): boolean {
  const reviews = (state.autoReviews ??= new Map());
  reviews.delete(review.reviewId); // keep insertion order = latest last
  reviews.set(review.reviewId, review);
  if (!review.targetItemId) {
    if (!review.turnId) return true;
    upsert(state, { kind: "notice", id: `autoReview:${review.reviewId}`, turnId: review.turnId, review });
    return true;
  }
  const entry = state.entries.get(review.targetItemId);
  if (entry?.kind === "tool") upsert(state, entry);
  return true;
}

/**
 * Apply one management event. Mutates `state` in place and returns true if anything changed
 * (callers clone shallowly for React).
 */
/** Native thread an event belongs to (cutex forwards subagent threads on the parent's stream). */
export function eventThreadId(envelope: EventEnvelope): string | null {
  const params = envelope.native?.message.params as { threadId?: unknown } | undefined;
  const fromParams = typeof params?.threadId === "string" ? params.threadId : null;
  const correlation = envelope.correlation as { threadId?: string | null } | undefined;
  return fromParams ?? correlation?.threadId ?? null;
}

/** True for a native event of another (subagent) thread than `boundThreadId`. */
export function isChildThreadEvent(envelope: EventEnvelope, boundThreadId: string | null): boolean {
  if (!envelope.native || !boundThreadId) return false;
  const tid = eventThreadId(envelope);
  return tid !== null && tid !== boundThreadId;
}

/**
 * Server requests of every thread wait in the bound thread's dock (a subagent's approvals are
 * answered there too), so the request and its `serverRequest/resolved` both belong to that timeline.
 */
export function isDockEvent(envelope: EventEnvelope): boolean {
  const native = envelope.native;
  return !!native && (native.kind === "serverRequest" || native.message.method === "serverRequest/resolved");
}

/** Output arrived again: the turn's retry notice (if any) is over. */
function clearRetry(state: TimelineState, turnId: string | null | undefined): boolean {
  const turn = turnById(state.turns, turnId || state.activeTurnId);
  if (!turn?.retry) return false;
  turn.retry = null;
  return true;
}

export function applyEvent(state: TimelineState, envelope: EventEnvelope, liveDeltas = false): boolean {
  if (applySteerReceipt(state, envelope)) return true;
  const nativeMessage = envelope.native?.message;
  const completedItemId = (nativeMessage?.params as { item?: { id?: string } } | undefined)?.item?.id;
  const prior = completedItemId ? state.entries.get(completedItemId) : undefined;
  const pending = prior && (prior.kind === "agent" || prior.kind === "reasoning") ? prior.fullTextPending : undefined;
  const observed = state.liveDeltas?.generation === envelope.correlation?.runtimeGeneration && completedItemId
    ? state.liveDeltas?.items.get(completedItemId)?.observed === true : false;
  const authoritativeLive = observed || (state.fullTextItemTerminal === true && state.fullTextItemTerminalGeneration === envelope.correlation?.runtimeGeneration) ||
    !!pending && pending.streamId === envelope.streamId && pending.sequence === envelope.sequence && pending.eventId === envelope.eventId;
  observeLiveDurable(state, envelope, liveDeltas);
  const cutexParams = envelope.cutex?.params;
  const fullTextPending = nativeMessage?.method === "item/completed" && ("_cutexFullText" in nativeMessage || (mediaRecord(nativeMessage.params) && "_cutexFullText" in nativeMessage.params));
  const textParams = mediaRecord(nativeMessage?.params) ? nativeMessage.params : null;
  const textItem = textParams && mediaRecord(textParams.item) ? textParams.item : null;
  if (nativeMessage?.method === "item/completed" && (fullTextPending ||
      (textItem && ["agentMessage", "reasoning"].includes(String(textItem.type)) && (eventMediaNotice(nativeMessage) || eventMediaNotice(textParams))))) {
    const previous = typeof textItem?.id === "string" ? state.entries.get(textItem.id) : undefined;
    const pending = { streamId: envelope.streamId, sequence: envelope.sequence, eventId: envelope.eventId, at: Date.now() };
    if (previous?.kind === "agent" || previous?.kind === "reasoning")
      state.entries.set(previous.id, { ...previous, streaming: false, liveIncomplete: true, fullTextPending: pending });
    else if (textItem && typeof textItem.id === "string" && ["agentMessage", "reasoning"].includes(String(textItem.type))) {
      const turnId = typeof textParams?.turnId === "string" ? textParams.turnId : envelope.correlation.turnId ?? "";
      const placeholder = entryFromItem({ id: textItem.id, type: String(textItem.type), text: "", summary: [], content: [] }, turnId, false);
      if (placeholder.kind === "agent" || placeholder.kind === "reasoning") upsert(state, { ...placeholder, liveIncomplete: true, fullTextPending: pending });
    }
    // The inline preview is not an authoritative item. Main hydrates it or reloads history.
    return true;
  }
  const truncated = eventMediaNotice(nativeMessage) || eventMediaNotice(nativeMessage?.params) || eventMediaNotice(cutexParams);
  if (truncated) {
    const params = nativeMessage?.params ?? cutexParams;
    const record = mediaRecord(params) ? params : {};
    const turnId = typeof record.turnId === "string" ? record.turnId : mediaRecord(record.turn) && typeof record.turn.id === "string" ? record.turn.id
      : state.activeTurnId ?? state.turns.at(-1)?.id ?? "media-notices";
    if (turnId === "media-notices") ensureTurn(state, turnId).status = "completed";
    upsert(state, { kind: "notice", id: `media-truncated:${envelope.streamId}:${envelope.eventId}`, turnId, media: true, text: translate("image.eventTruncated") });
    // Keep trustworthy turn lifecycle metadata; never append partial deltas or execute a partial request.
    if (!nativeMessage || !["turn/started", "turn/completed"].includes(nativeMessage.method)) return true;
  }
  if (envelope.native) {
    const message = envelope.native.message;
    const params = (message.params ?? {}) as Record<string, unknown>;
    if (envelope.native.kind === "serverRequest" && message.id !== undefined) {
      state.pending.set(String(message.id), { id: message.id, method: message.method, params });
      return true;
    }
    const retryCleared = message.method.startsWith("item/") && clearRetry(state, typeof params.turnId === "string" ? params.turnId : null);
    switch (message.method) {
      case "claude/task/updated": {
        const task = params.task as { taskType?: unknown } | undefined;
        if (params.threadId !== state.threadId || !["local_bash", "local_shell", "bash"].includes(String(task?.taskType))) return false;
        state.backgroundTerminalsVersion = (state.backgroundTerminalsVersion ?? 0) + 1;
        return true;
      }
      case "turn/started": {
        const turn = params.turn as RawTurn;
        // A deferred model / effort switch takes effect with the next turn (lib/pendingSettings) — unless the adapter's
        // model status says when (a CLI background wake may still run on the old pair): then the status decides.
        if (state.pendingSettings && !statusTellsPending(state.modelObservation)) ({ settings: state.settings, pending: state.pendingSettings } = atTurnStart(state.pendingSettings, state.settings, turn.id));
        settleStaleTurns(state, turn.id);
        const view = ensureTurn(state, turn.id);
        view.status = "inProgress";
        view.failureKind = null;
        view.failureStatus = null;
        view.startedAt = turn.startedAt ?? Date.now() / 1000;
        state.activeTurnId = turn.id;
        return true;
      }
      case "turn/completed": {
        const turn = params.turn as RawTurn;
        const view = ensureTurn(state, turn.id);
        view.status = turn.status;
        view.completedAt = turn.completedAt ?? Date.now() / 1000;
        // A final `error` (willRetry false) may have set it already; turn/completed's own wins.
        view.error = turnErrorText(turn.error) ?? (turn.status === "failed" ? (view.error ?? null) : null);
        view.errorCode = turnErrorCode(turn.error) ?? (turn.status === "failed" ? (view.errorCode ?? null) : null);
        view.failureKind = turn.status === "failed" ? readTurnFailureKind(turn.error) ?? view.failureKind ?? terminalKind(turn.error) : null;
        view.failureStatus = turn.status === "failed" ? failureStatus(turn.error) ?? view.failureStatus ?? null : null;
        view.retry = null;
        if (state.activeTurnId === turn.id) state.activeTurnId = null;
        stopStreaming(state, view);
        return true;
      }
      case "item/started":
      case "item/completed": {
        const item = params.item as RawItem;
        const turnId = String(params.turnId ?? (authoritativeLive ? envelope.correlation.turnId : state.activeTurnId) ?? "");
        const started = message.method === "item/started";
        const next = entryFromItem(item, turnId, started);
        if (next.kind === "reasoning") {
          // Keep what the deltas built when the item arrives without text; time it as seen here.
          const prev = state.entries.get(item.id);
          const live = prev?.kind === "reasoning" ? prev : null;
          const at = eventTime(envelope);
          upsert(state, {
            ...next,
            ...(!started && authoritativeLive && (!Array.isArray(item.summary) || !Array.isArray(item.content)) ? { liveIncomplete: true } : {}),
            summary: (!started && authoritativeLive && Array.isArray(item.summary)) || next.summary.some(Boolean) ? next.summary : (live?.summary ?? []),
            content: (!started && authoritativeLive && Array.isArray(item.content)) || next.content.some(Boolean) ? next.content : (live?.content ?? []),
            startedAt: live?.startedAt ?? (started ? at : null),
            completedAt: started ? null : live?.startedAt != null ? at : null,
          });
          return true;
        }
        if (!started && authoritativeLive && next.kind === "agent" && typeof item.text !== "string") {
          const previous = state.entries.get(item.id);
          if (previous?.kind === "agent") {
            upsert(state, { ...previous, streaming: false, liveIncomplete: true });
            return true;
          }
        }
        if (next.kind === "notice" && next.compaction) {
          // Live: the time it was first seen (started, else completed).
          const previous = state.entries.get(item.id);
          next.compaction = { at: (previous?.kind === "notice" ? previous.compaction?.at : null) ?? eventTime(envelope) };
        }
        if (next.kind === "tool") {
          const previous = state.entries.get(item.id);
          const at = typeof params.startedAtMs === "number" ? params.startedAtMs : previous?.kind === "tool" ? previous.item.startedAtMs : undefined;
          if (typeof at === "number" && Number.isFinite(at) && at > 0) next.item = { ...next.item, startedAtMs: at };
        }
        upsert(state, next);
        return true;
      }
      case "item/reasoning/summaryPartAdded":
      case "item/reasoning/summaryTextDelta":
      case "item/reasoning/textDelta": {
        const field = message.method === "item/reasoning/textDelta" ? "content" : "summary";
        const index = Number(field === "summary" ? params.summaryIndex : params.contentIndex) || 0;
        const delta = message.method === "item/reasoning/summaryPartAdded" ? "" : String(params.delta ?? "");
        appendReasoning(state, String(params.itemId), String(params.turnId ?? state.activeTurnId ?? ""), field, index, delta, eventTime(envelope));
        return true;
      }
      case "item/agentMessage/delta": {
        const id = String(params.itemId);
        const existing = state.entries.get(id);
        const delta = String(params.delta ?? "");
        if (existing?.kind === "agent") state.entries.set(id, { ...existing, text: existing.text + delta });
        else upsert(state, { kind: "agent", id, text: delta, turnId: String(params.turnId ?? ""), streaming: true });
        return true;
      }
      case "item/plan/delta": {
        const id = String(params.itemId);
        const existing = state.entries.get(id);
        const delta = String(params.delta ?? "");
        if (existing?.kind === "plan") state.entries.set(id, { ...existing, text: existing.text + delta });
        else upsert(state, { kind: "plan", id, text: delta, turnId: String(params.turnId ?? ""), streaming: true });
        return true;
      }
      case "turn/plan/updated": {
        const plan = planSnapshotOf(envelope);
        if (!plan) return false;
        state.plan = nextPlan(state.plan, { ...plan, threadId: plan.threadId ?? state.threadId });
        upsert(state, { kind: "checklist", id: `checklist:${plan.turnId}`, turnId: plan.turnId, explanation: plan.explanation, steps: plan.steps });
        return true;
      }
      case "error": {
        // willRetry: native retries the request (StreamError, "Reconnecting... 3/5") — a transient
        // notice. Otherwise the turn's final error: turn/completed (failed) carries the same text, kept
        // here too in case that never arrives (runtime gone).
        const turnId = typeof params.turnId === "string" && params.turnId ? params.turnId : state.activeTurnId;
        if (!turnId) return false;
        const view = ensureTurn(state, turnId);
        if (params.willRetry === true) {
          if (view.status === "inProgress") {
            view.failureKind = null;
            view.failureStatus = null;
          }
          view.retry = retryNoticeOf(params.error, params);
          return true;
        }
        view.retry = null;
        view.error = turnErrorText(params.error as RawTurn["error"]) ?? view.error ?? null;
        view.errorCode = turnErrorCode(params.error as RawTurn["error"]) ?? view.errorCode ?? null;
        view.failureKind = terminalKind(params.error as RawTurn["error"]) ?? view.failureKind ?? null;
        view.failureStatus = failureStatus(params.error as RawTurn["error"]) ?? view.failureStatus ?? null;
        return true;
      }
      case "serverRequest/resolved": {
        const key = String(params.requestId);
        // Answered while our reply was in flight (another client, or ours landed): a failing reply must not put it back.
        state.answering.delete(key);
        return state.pending.delete(key);
      }
      case "item/autoApprovalReview/started":
      case "item/autoApprovalReview/completed": {
        const review = autoReviewFromParams(params, state.activeTurnId);
        return review ? applyAutoReview(state, review) : false;
      }
      case "guardianWarning": {
        // The reviewer's one-line summary of a decision its review events already show; kept only
        // when no review of the running turn is in progress (another reviewer message).
        const turnId = state.activeTurnId;
        const text = typeof params.message === "string" ? params.message.trim() : "";
        if (!turnId || !text) return false;
        for (const review of state.autoReviews?.values() ?? []) if (review.turnId === turnId && review.status === "inProgress") return false;
        const id = `guardianWarning:${turnId}:${text}`;
        if (state.entries.has(id)) return false;
        upsert(state, { kind: "notice", id, turnId, text });
        return true;
      }
      case "thread/goal/updated": {
        state.goal = (params.goal as ThreadGoal | undefined) ?? state.goal;
        return true;
      }
      case "thread/goal/cleared": {
        if (!state.goal) return false;
        state.goal = null;
        return true;
      }
      case "claude/model/observed": {
        state.modelObservation = params as ClaudeModelStatus;
        state.pendingSettings = pendingFromStatus(state.modelObservation, state.pendingSettings, state.activeTurnId);
        return true;
      }
      case "claude/runtime/statusChanged": {
        // The same model status as claude/model/status (`modelObservation`): the pending pair follows it.
        const observation = params.modelObservation;
        if (!observation || typeof observation !== "object") return false;
        state.modelObservation = observation as ClaudeModelStatus;
        state.pendingSettings = pendingFromStatus(state.modelObservation, state.pendingSettings, state.activeTurnId);
        return true;
      }
      case "thread/settings/updated": {
        state.settings = (params.threadSettings as ThreadSettingsView) ?? state.settings;
        if (!statusTellsPending(state.modelObservation)) state.pendingSettings = settledBy(state.pendingSettings, state.settings);
        return true;
      }
      case "dsh/contextUsage/updated":
      case "kimi/contextUsage/updated":
      case "antigravity/contextUsage/updated":
      case "thread/tokenUsage/updated": {
        const usage = contextUsageOf(envelope);
        if (!usage) return false;
        if (usage.threadId && state.threadId && usage.threadId !== state.threadId) return false;
        state.contextUsage = { used: usage.used, window: usage.window, ...(usage.dsh ? { dsh: usage.dsh } : {}) };
        return true;
      }
      case "windowsSandbox/setupCompleted": {
        const outcome = windowsSandboxSetupOutcomeOf(params);
        if (!outcome) return false;
        state.windowsSandboxSetup = outcome;
        return true;
      }
      case "account/rateLimits/updated": {
        const update = params.rateLimits as RateLimitsLike | undefined;
        if (!update) return false;
        state.rateLimits = mergeRateLimits(state.rateLimits, update);
        const received = Date.parse(envelope.receivedAt);
        state.rateLimitsObservedAt = Math.round((Number.isFinite(received) ? received : Date.now()) / 1000);
        return true;
      }
      default:
        return retryCleared;
    }
  }
  if (envelope.cutex) {
    const { method, params } = envelope.cutex;
    if (method === "cutex/runtime/maintenanceCatalogStatus") {
      const id = `maintenance-catalog:${envelope.eventId}`;
      if (state.entries.has(id) || params.server !== "cutex") return false;
      const turn = state.turns.at(-1) ?? ensureTurn(state, id);
      if (turn.id === id) turn.status = "completed";
      const text = params.status === "degraded" ? translate("timeline.maintenanceCatalogDegraded")
        : params.status === "recovered" ? translate("timeline.maintenanceCatalogRecovered") : String(params.status);
      upsert(state, { kind: "notice", id, turnId: turn.id, text, maintenance: true });
      return true;
    }
    if (method === "cutex/runtime/maintenanceInterrupt" || method === "cutex/runtime/maintenanceDeliveryHandoff") {
      if (typeof params.operationId !== "string" || !params.operationId) return false;
      const interrupt = method === "cutex/runtime/maintenanceInterrupt";
      const reference = interrupt ? params.requestId : params.inputId;
      if (typeof reference !== "string" || !reference) return false;
      if (!interrupt && (typeof params.result !== "string" || !params.result)) return false;
      const source = typeof params.source === "string" ? params.source : "";
      const id = `${method}/${params.operationId}/${source}/${reference}`;
      if (state.entries.has(id)) return false;
      const interruptedTurn = typeof params.turnId === "string"
        ? state.turns.find((turn) => turn.id === params.turnId) : undefined;
      const turn = interruptedTurn ?? state.turns.at(-1) ?? ensureTurn(state, `maintenance:${params.operationId}`);
      if (turn.id.startsWith("maintenance:")) turn.status = "completed";
      const text = interrupt ? translate("timeline.maintenanceInterrupt")
        : params.result === "outcomeUnknown" ? translate("timeline.maintenanceUnknown")
        : params.result === "recipientUnavailable" ? translate("timeline.maintenanceRecipientUnavailable")
        : params.result === "delegationAttemptExpired" ? translate("timeline.maintenanceDelegationAttemptExpired")
        : params.result === "delegationUnavailable" ? translate("timeline.maintenanceDelegationUnavailable")
        : params.result === "clientMessageConflict" ? translate("timeline.maintenanceClientMessageConflict")
        : params.result === "delegationAttemptChanged" ? translate("timeline.maintenanceDelegationAttemptChanged")
        : params.result === "ordinaryDelivery" || params.result === "alreadyDelivered" || params.result === "queued"
          ? translate("timeline.maintenanceHandoff")
          : typeof params.result === "string" ? params.result : "";
      if (!text) return false;
      upsert(state, { kind: "notice", id, turnId: turn.id, text, maintenance: true });
      return true;
    }
    if (method === "cutex/agentBus/messageSent" && params.fromCutexSessionId === envelope.cutexSessionId) {
      const messageId = String(params.messageId);
      const id = `sent:${messageId}`;
      const kind = typeof params.deliveryKind === "string" ? deliveryKindOf(params.deliveryKind) : null;
      // A send whose event lands after its turn ended (no turn running) goes at the end of the last turn: a row
      // without a turn is never drawn (orderedEntries walks the turns; timeline gallery 2026-12-05).
      const entry: TimelineEntry = {
        kind: "sent",
        id,
        turnId: state.activeTurnId ?? state.turns.at(-1)?.id ?? null,
        to: String(params.toCutexSessionId),
        deliveryMode: String(params.deliveryMode ?? ""),
        text: String((typeof params.body === "string" ? params.body : params.content) ?? ""),
        messageId,
        ...(kind ? { deliveryKind: kind } : {}),
      };
      if (entry.turnId) upsert(state, entry);
      else state.entries.set(id, entry);
      return true;
    }
  }
  return false;
}

/** Flatten to display order. */
export function orderedEntries(state: TimelineState): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  for (const turn of state.turns) {
    for (const id of turn.entryIds) {
      const entry = state.entries.get(id);
      if (entry) out.push(entry);
    }
  }
  return out;
}
