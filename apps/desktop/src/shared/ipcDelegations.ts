import type { AskReviewFields } from "./delegationReviews";
import type { CrossHost } from "./crossHost";
import type { PeerCaps, PeerRateLimit, PeerOpenLimit } from "./peers";

// ---------- delegations (委托; cutex "asks", wire names kept) ----------

/** `execution` of a delegation (cutex asks model). */
export type AskExecution = "pendingReview" | "queued" | "admitted" | "running" | "answered" | "failed" | "interrupted" | "cancelled" | "rejected";
/** Why a queued / admitted / running delegation is held (zero or one reason). */
export type AskHold =
  | { reason: "targetBusy"; position?: number | null }
  | { reason: "paused"; by: "owner" | "planMode" }
  | { reason: "heldByRuntime"; native?: string | null }
  | { reason: "blocked"; by: string }
  | { reason: "waitingForApproval" }
  | { reason: "waitingForInput" }
  // The handler ended its turn with delegation_await (execution stays running, no lease, no turn). cutex serializes
  // these fields as written in Rust (`timeout_at`); the row's `await` has the same wait in camelCase.
  | { reason: "waitingForEvent"; jobs?: string[]; until?: "all" | "any"; since?: string; timeout_at?: string | null }
  | { reason: "profileSwitchPending" }
  | { reason: "runtimeUnsupported"; missing?: string }
  // peers-v2: an outgoing mirror whose peer cannot be reached / changed identity / speaks another
  // version; peerUnknown = the destination reported a state this cutex does not know (`raw`, display only).
  | { reason: "peerUnreachable" }
  | { reason: "peerIdentityChanged" }
  | { reason: "peerVersionMismatch" }
  | { reason: "peerUnknown"; raw?: string };
export type AskReview = "awaitingAcceptance" | "accepted" | "changesRequested" | "abandoned";
export type AskClosed = "completed" | "accepted" | "abandoned" | "stopped" | "cancelled" | "superseded";
export type AskInterruptReason = "stopped" | "ownerStopped" | "runtimeRestart" | "outcomeUnknown" | "peerRemoved" | "peerDisabled" | "peersDisabled" | "removedByPeer" | "peerStripped";
/**
 * Who made the delegation. The stored form is `{kind:"agent", cutex_session_id, name}`; cutex
 * `delegation-views` also emits `cutexSessionId` in views (both accepted).
 */
export type AskRequester =
  | { kind: "agent"; cutexSessionId?: string; cutex_session_id?: string; name?: string | null }
  | { kind: "owner" }
  /**
   * peers-v2: an agent of a paired host (`cutexSessionId` is the REMOTE session id, never a local one).
   * `name` / `label` are sanitized single lines; `claimedCaps` is what the remote says about the
   * requester — display only, never the approval baseline (that is the peer policy's assumedCaps).
   */
  | { kind: "peer"; peerId: string; cutexSessionId: string; name?: string | null; label: string; claimedCaps?: Partial<PeerCaps> | null };

/** peers-v2: the destination side of an outgoing mirror (`AskSummary.remote`). */
export interface AskRemote {
  peerId: string;
  label: string;
  targetName: string;
  /** "queued" | "synced" | "remoteStateUnknown" | a local error / reason code (peer_unreachable, outcomeUnknown, peerDisabled, …). */
  syncState: string;
  /** Receiver policy in a later outbound refusal. */
  rateLimit?: PeerRateLimit | PeerOpenLimit | null;
  /** Sanitized single-line diagnostic (≤ 512 bytes). */
  lastError?: string | null;
  interruptReason?: AskInterruptReason | (string & {}) | null;
  /** The destination's last snapshot metadata (no answer text). */
  remoteState?: { execution?: string; hold?: { reason?: string; raw?: string } | null; closed?: string | null; review?: string | null; lastError?: string | null; [key: string]: unknown } | null;
}

/** peers-v2: an answer that arrived after the mirror closed locally (no new delivery; full text in a local artifact). */
export interface AskLateAnswer {
  artifactId?: string | null;
  preview?: string | null;
  lastError?: string | null;
  execution?: string;
  [key: string]: unknown;
}

/** The current attempt as `AskSummary.attempt` carries it (cutex `delegation-views`). */
export interface AskAttemptView {
  n: number;
  state?: string;
  turnId?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  profile?: string | null;
  model?: string | null;
  activity?: { toolCalls?: number; line?: string | null } | null;
  interruptReason?: AskInterruptReason | null;
  lastError?: string | null;
  /** Latest progress notes kept by cutex (delegation-views, last 5). */
  progress?: { text: string; at: string }[] | null;
  /**
   * A stop (or the requester's abandon) was accepted and waits for the turn to end. The full record
   * (`GET /v2/asks/{id}`, `cutex/ask/created`) has it; list rows do not yet (cutex r222).
   */
  stopRequested?: boolean;
  /** ask-stop-settlement-v1: the absolute stop deadline (first stop request + N; never reset by reconnects), RFC 3339. */
  stopDeadline?: string | null;
  /** ask-stop-settlement-v1: the deadline passed and the attempt is still not proven ended. */
  stopUnconfirmed?: boolean;
}

/** The handler's current delegation_await (`AskSummary.await`, cutex delegation-await). */
export interface AskAwaitView {
  attempt?: number;
  jobs?: string[];
  until?: "all" | "any";
  resume?: "all" | "each";
  since?: string;
  timeoutAt?: string | null;
  /** The handler's own note on what it waits for. */
  note?: string | null;
}

/** A job bound to the delegation (`AskSummary.jobs`). */
export interface AskJobView {
  jobId: string;
  source?: string | null;
  /** "running" until it ends. */
  status?: string;
  exitCode?: number | null;
  ok?: boolean | null;
}

/** `GET /v2/asks` row. Fields after `revision` come with cutex `delegation-views` (absent before). */
export interface AskSummary extends AskReviewFields {
  /** The requester's own tool result said this wait can be resumed (`waiting.can_resume`); owner rows don't carry it. */
  canResume?: boolean;
  askId: string;
  title: string;
  requester: AskRequester;
  /** Target agent (cutex session id). */
  target: string;
  targetName?: string | null;
  projectId?: string | null;
  execution: AskExecution;
  hold?: AskHold | null;
  /** Reset on every hold change (incl. queue moves): not a wait time. */
  holdSince?: string | null;
  review?: AskReview | null;
  closed?: AskClosed | null;
  queuePosition?: number | null;
  /** Number of attempts. */
  attempts: number;
  /** ask-stop-settlement-v1: closed by the owner's 结束跟进 (closed = stopped, execution unconfirmed). */
  followUpEnded?: boolean;
  answerId?: string | null;
  openQuestions?: number;
  createdAt: string;
  updatedAt: string;
  revision: number;
  attempt?: AskAttemptView | null;
  closedAt?: string | null;
  followUpOf?: string | null;
  /** Open questions routed to the owner. */
  ownerQuestions?: number;
  /** First ≤300 chars of the answer. */
  answerPreview?: string | null;
  // ---------- peers-v2 ----------
  /** Cross-host hops along the delegation chain (0 = local). */
  hops?: number;
  /** An outgoing mirror: the remote target and its sync state. */
  remote?: AskRemote | null;
  /** peer-delivery-receipts-v1: the delivery receipt and the peer's instance id (shared/crossHost; read with asCrossHost). */
  crossHost?: CrossHost | null;
  lateAnswer?: AskLateAnswer | null;
  /** An incoming ask whose result could not be sent back to the requesting host. */
  resultUndeliverable?: boolean;
  // ---------- delegation-await ----------
  await?: AskAwaitView | null;
  jobs?: AskJobView[] | null;
  // ---------- r290 P14 ----------
  /** The handler ended its turn and continues this delegation later (yielded continuation); null = no such wait.
   *  Absent on hosts without it (the status then follows execution / hold as before). */
  continuationWait?: ContinuationWait | null;
  // ---------- r295 Z3 ----------
  /** Current blocker, next step and destination references (cutex `activityLink`), as the wire sent it: read it only
   *  through renderer lib/activityStep `askActivityLink`. Valid for this row's revision: a newer state event drops it
   *  until the next list read. Absent on older hosts. */
  activityLink?: unknown;
}

/** r290 P14 yielded wait (cutex docs/r290-p14-yielded-deliver.md). `nextWakeAt` (UTC) for a timed wait or a provider reset. */
export interface ContinuationWait {
  /** `paused` (delegation-continuation-stall-v1): stopped after wakes without progress or for a usage limit; `limited`: older hosts' fixed cap. */
  state: "waiting" | "ready" | "limited" | "paused" | (string & {});
  kind: "after" | "children" | "jobs" | (string & {});
  /** Why a `paused` wait paused (`stall` / `quota`; a newer host may add others); absent otherwise. */
  pauseReason?: string | null;
  /** On provider-limit pauses, whether the controller may request an early retry. Absent on older hosts. */
  canResume?: boolean;
  since: string | null;
  nextWakeAt: string | null;
  /** Why a wait has not continued (cutex continuation-audit, 2026-11-25); absent on older hosts or when none is known. */
  blockedReason?: string | null;
  // r357 (conditional wakes and stall notices): read only through shared/continuationFacts `continuationFacts`.
  waitKind?: unknown; deadlineAt?: unknown; lastProgressAt?: unknown; pausedAt?: unknown; notification?: unknown;
  resumeBlockedReason?: unknown; emptyWakes?: unknown; stallThreshold?: unknown;
}

export interface AskFilter {
  /** Local admission for automatic refreshes; never part of the daemon query. */
  background?: boolean;
  project?: string;
  /** A cutex session id or "owner". */
  requester?: string;
  target?: string;
  /** Requester or target (cutex `delegation-views`). */
  involving?: string;
  /** "open" | "closed" | an execution state. */
  state?: string;
  limit?: number;
}

/** One hit of cutex r296 short-id lookup (`GET /v2/asks?idPrefix=`): the full stored id and a few row fields. */
export interface AskIdLookupHit {
  askId: string;
  title?: string;
  target?: string;
  targetName?: string | null;
  projectId?: string | null;
  execution?: AskExecution;
  closed?: AskClosed | null;
  updatedAt?: string;
}
/** `hasMore`: the host's candidate window was cut — a longer id narrows it. */
export interface AskIdLookup {
  hostId: string | null;
  asks: AskIdLookupHit[];
  hasMore: boolean;
}

/** `GET /v2/asks/{id}` → `ask`: the stored record plus queue position, attempts, answer, questions. */
export interface AskDetail {
  incomingDispositions?: { deliveryId: string; kind: string; answerId?: string | null; incomingDisposition: string }[];
  askId: string;
  title: string;
  requester: AskRequester;
  targetCutexSessionId: string;
  targetName?: string | null;
  body?: { text?: string; textArtifact?: string | null; textBytes?: number } | null;
  execution: AskExecution;
  hold?: AskHold | null;
  review?: AskReview | null;
  closed?: AskClosed | null;
  attempts?: (AskAttemptView & { attemptId?: string; submittedAt?: string })[];
  answer?: { answerId?: string; status?: string; createdAt?: string; bytes?: number; metadata?: Record<string, unknown> | null } | null;
  questions?: AskQuestion[];
  queuePosition?: number | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
  [key: string]: unknown;
}

/** A question of a running delegation (cutex QuestionRecord). */
export interface AskQuestion {
  questionId: string;
  askId: string;
  attempt?: number;
  questions: unknown;
  route?: "requester" | "owner";
  routedToOwnerAt?: string | null;
  state: "open" | "resolved" | "stale";
  createdAt?: string;
}

/** `GET /v2/asks/{id}/answer?cursor=` page (8 KiB). */
export interface AskAnswerPage {
  askId: string;
  answerId: string;
  revision: number;
  status: string;
  cursor: number;
  nextCursor: number | null;
  bytes: number;
  text: string;
  metadata?: Record<string, unknown> | null;
}
