// Delegations (委托, cutex "asks") for the delegation cards, the received delegation rows and the
// open-delegations overviews: status words and glyphs, buckets and ordering, optimistic merging of
// `cutex/ask/*` events, and what a transcript alone tells (the `agent_delegate` call, wait results,
// close rows) for delegations cutex no longer has. Pure, so it is unit-tested; the live records are
// kept by lib/delegationStore. Wire names (askId, AskSummary, …) are kept as cutex sends them.
import type { AskAttemptView, AskClosed, AskDetail, AskExecution, AskHold, AskLateAnswer, AskQuestion, AskRemote, AskRequester, AskReview, AskSummary, ContinuationWait } from "../../../shared/ipc";
import { askReviewFields } from "../../../shared/delegationReviews";
import { agentActionHistory } from "./agentActionHistory";
import { asCrossHost } from "../../../shared/crossHost";
import { cutPreview } from "./cutPreview";
import { isSessionRef, parseIdRef, sameId } from "./shortIds";
import { resultDelegationId, toolArgs, toolResult } from "./taskRows";
import { isNormalAnswer, parseTerminalNotice, type TerminalNotice } from "./delegationTerminal";
import { pauseReasonOf, providerLimitWait, STALL_WAKES } from "./continuationWait";
import type { ExternalMessage, RawItem, TimelineEntry, TimelineState, TurnView } from "./timeline";

export type { AskSummary } from "../../../shared/ipc";

/** cutex capability gates. */
export const ASKS_FEATURE = "agent-asks";
export const DELEGATION_VIEWS_FEATURE = "delegation-views";

// ---------- parties ----------

/** The requesting agent's session id (stored `cutex_session_id`, view `cutexSessionId`); null for the owner. */
export function requesterSession(r: AskRequester | null | undefined): string | null {
  if (!r || r.kind !== "agent") return null;
  return r.cutexSessionId ?? r.cutex_session_id ?? null;
}

export function requesterName(r: AskRequester | null | undefined): string | null {
  if (r?.kind === "peer") return peerPartyText(r.name ?? null, r.cutexSessionId, r.label);
  return r && r.kind === "agent" ? (r.name ?? null) : null;
}

/** A requester on a paired host (peers-v2): never a local session, never the owner. */
export type PeerRequester = Extract<AskRequester, { kind: "peer" }>;
export function requesterPeer(r: AskRequester | null | undefined): PeerRequester | null {
  return r?.kind === "peer" ? r : null;
}

/** The remote id shortened like the short session ids (last 6). */
const shortRemote = (id: string) => (id.length > 12 ? `…${id.slice(-6)}` : id);

/** 「<name> @ <peer label>」 — the one spelling of an agent on another host. */
export function peerPartyText(name: string | null | undefined, remoteId: string | null | undefined, label: string): string {
  const who = name?.trim() || (remoteId ? shortRemote(remoteId) : "?");
  return `${who} @ ${label}`;
}

/**
 * The far end of a delegation when it lives on another host: the requester (incoming) or the target (outgoing mirror).
 * `instanceId`: the peer's cutex instance id from the record's receipt (peer-delivery-receipts-v1), null on older
 * records — PeerParty then keeps the record's label, as before.
 */
export function peerSideOf(d: Pick<AskSummary, "requester" | "remote" | "target" | "targetName"> & { crossHost?: unknown }): { side: "requester" | "target"; peerId: string; sessionId: string; label: string; name: string; instanceId: string | null } | null {
  const instanceId = asCrossHost(d.crossHost)?.peer.instanceId ?? null;
  const r = requesterPeer(d.requester);
  if (r) return { side: "requester", peerId: r.peerId, sessionId: r.cutexSessionId, label: r.label, name: peerPartyText(r.name ?? null, r.cutexSessionId, r.label), instanceId };
  if (d.remote) return { side: "target", peerId: d.remote.peerId, sessionId: d.target, label: d.remote.label, name: peerPartyText(d.remote.targetName || d.targetName || null, d.target, d.remote.label), instanceId };
  return null;
}

/**
 * The interrupt reason of a delegation: the attempt's, else the mirror's (an outgoing mirror has no
 * local attempt; peer removal / disable / expiry is recorded on `remote`).
 */
export function interruptReasonOf(d: Partial<Pick<AskSummary, "attempt" | "remote">>): string | null {
  return d.attempt?.interruptReason ?? d.remote?.interruptReason ?? null;
}

/** What a remote sync state means, as a `delegation.remote.sync.*` key suffix; null = in sync / nothing to say. */
export function remoteSyncKey(remote: Pick<AskRemote, "syncState"> | null | undefined): "queued" | "unknown" | "unreachable" | "rejected" | "incompatible" | "outcomeUnknown" | "disabled" | "removed" | "other" | null {
  const s = remote?.syncState;
  if (!s || s === "synced") return null;
  if (s === "queued") return "queued";
  if (s === "remoteStateUnknown") return "unknown";
  if (s === "peer_unreachable" || s === "peerUnreachable") return "unreachable";
  if (s === "peer_request_incompatible" || s === "peer_unsupported" || s === "peerVersionMismatch") return "incompatible";
  if (s === "recipient_outside_boundary" || s === "peer_rate_limited" || s === "remote_credential_refused") return "rejected";
  if (s === "outcomeUnknown") return "outcomeUnknown";
  if (s === "peerDisabled" || s === "peersDisabled") return "disabled";
  if (s === "peerRemoved" || s === "removedByPeer") return "removed";
  return "other";
}

/** A late answer worth showing (metadata only; the text lives in a local artifact). */
export function lateAnswerOf(d: Pick<AskSummary, "lateAnswer">): AskLateAnswer | null {
  const l = d.lateAnswer;
  return l && (l.artifactId || l.preview) ? l : null;
}

export const isOwnerRequest = (r: AskRequester | null | undefined): boolean => r?.kind === "owner";

/** Wire state words from peers/asks; unknown values remain visible for newer daemons. */
export function peerStateKey(state: string): DelegationStatusKey | null {
  const aliases: Record<string, DelegationStatusKey> = {
    admitted: "starting", completed: "answered", targetBusy: "waitTurn",
    waitingForApproval: "pendingReview", waitingForInput: "question",
    heldByRuntime: "waiting", runtimeUnsupported: "needsAction", profileSwitchPending: "waiting", blocked: "needsAction",
    waitingForEvent: "waitingForEvent",
  };
  if (Object.hasOwn(aliases, state)) return aliases[state]!;
  const known: readonly DelegationStatusKey[] = [
    "pendingReview", "queued", "running", "question", "answered", "interrupted",
    "failed", "rejected", "cancelled", "awaitingAcceptance", "accepted", "changesRequested",
    "abandoned", "stopped", "superseded", "paused", "waiting", "needsAction", "peerUnreachable",
    "peerIdentityChanged", "peerVersionMismatch", "peerUnknown",
  ];
  return known.includes(state as DelegationStatusKey) ? state as DelegationStatusKey : null;
}

// ---------- status ----------

export type DelegationStatusKey =
  | "interrupted"
  | "superseded"
  | "waitingForEvent"
  // r290 P14: the handler yielded and continues this delegation later (continuationWait); never 运行中
  | "continuationWait"
  | "continuationReady"
  | "continuationLimited"
  // delegation-continuation-stall-v1 (owner 2026-11-28): paused after wakes without progress or a legacy usage pause
  | "continuationPaused"
  | "continuationPausedStall"
  | "continuationPausedQuota"
  | "providerLimit"
  | "pendingReview"
  // peers-v2: an outgoing mirror whose destination waits for its own owner's review (「等 <host> 的主人审核」)
  | "remoteReview"
  | "queued"
  | "queuedAt"
  | "waitTurn"
  | "paused"
  | "planMode"
  | "offline"
  // state surfaces 4.1 (owner-approved wording 2026-11-17, W6a): no 受阻 any more. `waiting` (等待继续) resumes by itself
  // (a runtime hold, a profile switch, a turn that ended and waits for its next step); `needsAction` (需要你处理) does not
  // (unsupported, login, budget, an approval). The reason is the hover (`hint`).
  | "waiting"
  | "needsAction"
  | "waitingResume"
  // blocked(quota): the target's usage limit is used up; cutex redelivers it after the reset
  | "quota"
  | "starting"
  | "running"
  | "question"
  | "answered"
  | "ended"
  | "awaitingAcceptance"
  | "accepted"
  | "changesRequested"
  | "abandoning"
  | "abandoningOffline"
  | "stopping"
  | "stoppingOffline"
  // ask-stop-settlement-v1: the absolute stop deadline passed and the attempt is still not proven ended (N4).
  | "stopUnconfirmed"
  // closed by the owner's 结束跟进 (closed = stopped, outcome unconfirmed; N3).
  | "followUpEnded"
  | "abandoned"
  | "failed"
  | "rejected"
  | "cancelled"
  | "stopped"
  | "runtimeRestart"
  | "outcomeUnknown"
  // peers-v2: an outgoing mirror held by its peer, or interrupted by the peer relationship
  | "peerUnreachable"
  | "peerIdentityChanged"
  | "peerVersionMismatch"
  | "peerUnknown"
  | "peerRemoved"
  | "peerDisabled"
  | "peersDisabled"
  | "removedByPeer"
  | "peerStripped"
  // an execution value this desktop does not know (newer cutex): 状态无法识别; the raw value is the hover.
  | "unknown";

export type StatusTone = "warn" | "muted" | "accent" | "green" | "danger" | "neutral";
/** hollow = waiting on someone; ring = stopped but can resume; pulse = running. */
export type StatusGlyph = "hollow" | "dot" | "pulse" | "check" | "cross" | "ring";

export interface DelegationStatus {
  key: DelegationStatusKey;
  tone: StatusTone;
  glyph: StatusGlyph;
  /** Queue position for `queuedAt`. */
  n?: number;
  /** The other host's label for `remoteReview`. */
  host?: string;
  /** The word itself in danger colour (offline / blocked) while the glyph stays quiet. */
  dangerText?: boolean;
  /** `waitingForEvent`: what the handler waits for (delegation_await), shown instead of a run time. */
  wait?: DelegationWait;
  /** `continuation*`: the yielded wait (r290 P14), shown instead of a run time. */
  cont?: ContinuationWait;
  /** The hover explanation (a `delegation.statusHint.*` key and its values): why it waits, what it needs, its deadline. */
  hint?: StatusHint;
  /** A value a newer cutex sent that this app has no words for (an execution, a hold reason, a blocker): shown on the
   *  line next to the status words (「状态未知（code）」, owner 2026-12-06), not only in the hover. */
  code?: string;
}

/** A hover explanation of a status; `at` values are ISO times the view formats. */
export interface StatusHint {
  key: string;
  vars?: Record<string, string>;
  /** Vars that hold ISO times (formatted as clock times by the view). */
  at?: Record<string, string>;
}

/** A handler's delegation_await as the status shows it. */
export interface DelegationWait {
  /** Awaited jobs still running (all awaited ones when their states are unknown); null without job ids. */
  jobs: number | null;
  /** When the wait times out (ISO); null without a timeout. */
  timeoutAt: string | null;
  /** The handler's own note. */
  note: string | null;
}

/** The wait of a delegation held `waitingForEvent`: the row's `await`, else the hold's own fields. */
export function delegationWait(d: Pick<StatusInput, "hold" | "await" | "jobs">): DelegationWait {
  const hold = d.hold?.reason === "waitingForEvent" ? d.hold : null;
  const ids = d.await?.jobs ?? hold?.jobs ?? null;
  const known = new Map((d.jobs ?? []).map(job => [job.jobId, job.status]));
  const open = ids ? ids.filter(id => !known.has(id) || known.get(id) === "running").length : null;
  return { jobs: ids && ids.length ? open : null, timeoutAt: d.await?.timeoutAt ?? hold?.timeout_at ?? null, note: d.await?.note?.trim() || null };
}

export type StatusInput = Pick<AskSummary, "execution"> & Partial<Pick<AskSummary, "hold" | "review" | "closed" | "queuePosition" | "attempt" | "remote" | "await" | "jobs" | "requester" | "followUpEnded" | "continuationWait">>;

/** Executions a yielded wait can stand for (the record stays running / admitted / queued while it waits). */
const CONTINUING: ReadonlySet<AskExecution> = new Set(["running", "admitted", "queued"]);

/** The open delegation's yielded wait (r290 P14), else null: hosts without the field, closed or finished delegations,
 *  a pending question, a hold that reads 需要你处理, a stop or abandon cutex accepted (the wait may still be on the
 *  record until the close lands). Every consumer (status, bucket, the handler's composer) goes through this one selector. */
export function openContinuationWait(d: Pick<StatusInput, "execution" | "closed" | "continuationWait" | "hold" | "review" | "attempt" | "queuePosition">): ContinuationWait | null {
  const w = d.continuationWait;
  if (!w || d.closed || !CONTINUING.has(d.execution) || stopPending(d)) return null;
  // A question to the requester (hold waitingForInput) still reads 有提问: it needs someone, the wait does not.
  if (d.hold?.reason === "waitingForInput") return null;
  // A hold that will not clear by itself (W6a 需要你处理) wins too — the continuation cannot run until someone acts.
  if (continuationOwnerHold(d)) return null;
  return w;
}

/**
 * The 需要你处理 status of a hold on a delegation with a yielded wait (login, budget, approval, unsupported runtime, an
 * unknown hold), else null. Any execution: cutex keeps a resume-pending continuation `running` while admission is
 * blocked (scheduler target_plan / plan_target write the hold, not the execution), so the hold must show there too.
 */
function continuationOwnerHold(d: Pick<StatusInput, "continuationWait" | "hold" | "queuePosition">): DelegationStatus | null {
  if (!d.continuationWait || !d.hold || d.hold.reason === "waitingForInput") return null;
  const s = holdStatus(d.hold, d.queuePosition);
  return s.key === "needsAction" ? s : null;
}

/**
 * What the desktop knows besides the ask record: the target agent's runtime (sidebar). cutex keeps
 * a running attempt `running` while the target is offline (until reconciliation / stop settlement),
 * so the record alone cannot tell that nothing runs.
 */
export interface DelegationContext {
  /** The target is known (sidebar, archived agents included) and its runtime is not online. */
  targetOffline?: boolean;
}

const TERMINAL = new Set<AskExecution>(["failed", "rejected", "cancelled"]);
/** Interrupt reasons that come from the peer relationship (the mirror is closed for good). */
const PEER_INTERRUPTS = new Set<string>(["peerRemoved", "peerDisabled", "peersDisabled", "removedByPeer", "peerStripped"]);

/**
 * A stop cutex accepted but the target has not carried out yet; the ask is still open and closes
 * when the turn ends. `abandon`: the requester abandoned a running review delegation (cutex
 * `close_ask(abandoned)` on an admitted / running attempt sets review `abandoned`, the attempt's
 * `stopRequested` and queues the stop; `closed` comes with the turn's end). `stop`: the attempt says
 * `stopRequested` (full record; list rows have it only once cutex sends it).
 */
export function stopPending(d: StatusInput): "abandon" | "stop" | null {
  if (d.closed || (d.execution !== "admitted" && d.execution !== "running")) return null;
  if (d.review === "abandoned") return "abandon";
  return d.attempt?.stopRequested === true ? "stop" : null;
}

/** The word for a hold on a queued / admitted delegation. */
function holdStatus(hold: AskHold | null | undefined, queuePosition: number | null | undefined): DelegationStatus {
  const s = (key: DelegationStatusKey, extra: Partial<DelegationStatus> = {}): DelegationStatus => ({ key, tone: "muted", glyph: "hollow", ...extra });
  if (!hold) return queuePosition && queuePosition > 1 ? s("queuedAt", { n: queuePosition }) : s("queued");
  switch (hold.reason) {
    case "targetBusy": {
      const n = hold.position ?? queuePosition ?? null;
      // First in line: only the target's own current turn is in the way.
      return n && n > 1 ? s("queuedAt", { n }) : s("waitTurn");
    }
    case "paused":
      return s(hold.by === "planMode" ? "planMode" : "paused");
    case "blocked":
      if (hold.by === "quota") return s("quota");
      if (hold.by === "runtimeDown") return s("offline", { dangerText: true });
      if (hold.by === "login" || hold.by === "budget") return needsAction(`blocked.${hold.by}`, { by: hold.by });
      return { ...needsAction("blocked.other", { by: String(hold.by ?? "") }), ...(hold.by ? { code: String(hold.by) } : {}) };
    case "heldByRuntime":
      if (hold.native === "gate_closed") return s("waitingResume");
      // The runtime cannot take it at all: that will not clear by itself.
      if (hold.native === "unsupported") return needsAction("runtimeUnsupported", { missing: "" });
      return s("waiting", { hint: { key: "delegation.statusHint.heldByRuntime" } });
    case "profileSwitchPending":
      return s("waiting", { hint: { key: "delegation.statusHint.profileSwitchPending" } });
    case "runtimeUnsupported":
      return needsAction("runtimeUnsupported", { missing: hold.missing ?? "" });
    case "waitingForApproval":
      return needsAction("waitingForApproval");
    case "waitingForInput":
      return { key: "question", tone: "warn", glyph: "pulse" };
    case "waitingForEvent":
      return s("waitingForEvent");
    case "peerUnreachable":
    case "peerIdentityChanged":
    case "peerVersionMismatch":
      return s(hold.reason, { dangerText: true });
    case "peerUnknown":
      return s("peerUnknown");
    default:
      // A hold this desktop does not know (newer cutex): it may not clear by itself.
      return { ...needsAction("other", { reason: String((hold as { reason?: unknown }).reason ?? "") }), code: String((hold as { reason?: unknown }).reason ?? "") };
  }
}

/** 需要你处理 with its reason as the hover (`delegation.statusHint.<reason>`). */
function needsAction(reason: string, vars: Record<string, string> = {}): DelegationStatus {
  return { key: "needsAction", tone: "warn", glyph: "hollow", dangerText: true, hint: { key: `delegation.statusHint.${reason}`, vars } };
}

/** Whether `d` is held in a way that will not clear by itself (its status reads 需要你处理). */
export function holdNeedsAction(d: StatusInput): boolean {
  return !d.closed && !!d.hold && delegationStatus(d).key === "needsAction";
}

/** The attempt's own stop deadline (ask-stop-settlement-v1), if any. */
function stopHint(d: StatusInput): StatusHint | undefined {
  const deadline = d.attempt?.stopDeadline ?? null;
  if (!deadline) return undefined;
  return d.attempt?.stopUnconfirmed === true ? { key: "delegation.statusHint.stopUnconfirmed", at: { time: deadline } } : { key: "delegation.statusHint.stopping", at: { time: deadline } };
}

/** 本轮已结束: the attempt yielded (bounded continuation) and execution stays running; nothing runs until it continues. */
function turnEnded(d: StatusInput): boolean {
  return d.attempt?.state === "yielded";
}

/** What a yielded attempt waits for: its stage note when it left one, else the next continuation. */
function yieldedHint(d: StatusInput): StatusHint {
  const note = (d.attempt as { stageNote?: unknown } | null | undefined)?.stageNote;
  const text = typeof note === "string" ? note.trim().replace(/\s+/g, " ") : "";
  return text ? { key: "delegation.statusHint.yieldedNote", vars: { condition: text.length > 80 ? `${text.slice(0, 79)}…` : text } } : { key: "delegation.statusHint.yielded" };
}

/**
 * Waits for this host's owner's review (cutex pendingReview: a local delegation to a wider target, or
 * an incoming cross-host one its peer policy gates) — never an outgoing mirror, whose review (if any)
 * is the other host's owner's.
 */
export function awaitsOwnerReview(d: StatusInput): boolean {
  return !d.closed && !d.remote && d.execution === "pendingReview";
}

/**
 * An outgoing mirror (peers-v2) whose destination waits for its owner's review. cutex applies the
 * destination's snapshot to the mirror (`execution` pendingReview) and keeps it as
 * `remote.remoteState`; either says so. A local overlay hold (peer unreachable, …) wins: it is newer news.
 */
export function awaitsRemoteReview(d: StatusInput): boolean {
  if (d.closed || !d.remote || d.hold) return false;
  return d.execution === "pendingReview" || ((d.execution === "queued" || d.execution === "admitted") && d.remote.remoteState?.execution === "pendingReview");
}

/** Status word + glyph (never colour alone) of a delegation; the table in DESIGN §4.21. */
export function delegationStatus(d: StatusInput, ctx: DelegationContext = {}): DelegationStatus {
  if (d.closed === "accepted") return { key: "accepted", tone: "green", glyph: "check" };
  const stop = stopPending(d);
  if (stop) {
    const hint = stopHint(d);
    if (stop === "stop" && d.attempt?.stopUnconfirmed === true) return { key: "stopUnconfirmed", tone: "warn", glyph: "hollow", ...(hint ? { hint } : {}) };
    const key = stop === "abandon" ? (ctx.targetOffline ? "abandoningOffline" : "abandoning") : ctx.targetOffline ? "stoppingOffline" : "stopping";
    return { key, tone: "muted", glyph: "hollow", ...(ctx.targetOffline ? { dangerText: true } : {}), ...(hint ? { hint } : {}) };
  }
  if (d.closed === "stopped" && d.followUpEnded === true) return { key: "followUpEnded", tone: "neutral", glyph: "ring", hint: { key: "delegation.statusHint.followUpEnded" } };
  if (d.closed === "abandoned" || d.review === "abandoned") return { key: "abandoned", tone: "muted", glyph: "cross" };
  if (d.closed === "cancelled" && d.execution !== "failed" && d.execution !== "rejected") return { key: "cancelled", tone: "muted", glyph: "cross" };
  if (d.closed === "stopped" && d.execution !== "interrupted") {
    const reason = interruptReasonOf(d);
    return reason && PEER_INTERRUPTS.has(reason) ? { key: reason as DelegationStatusKey, tone: "neutral", glyph: "cross" } : stoppedStatus(d);
  }
  // A close event can precede the refreshed execution snapshot. completed includes failures too:
  // show a neutral end until the outcome is known, never the stale running / queued state.
  if (d.closed && (d.execution === "pendingReview" || d.execution === "queued" || d.execution === "admitted" || d.execution === "running"))
    return { key: "ended", tone: "neutral", glyph: "dot" };
  if (awaitsRemoteReview(d)) return { key: "remoteReview", tone: "muted", glyph: "hollow", host: d.remote!.label };
  // r290 P14: a yielded wait wins over the execution (nothing runs; the finished attempt's time is not a run time) —
  // unless a hold needs someone first: 需要你处理 even while the record stays running.
  if (!d.closed && CONTINUING.has(d.execution)) {
    const owner = continuationOwnerHold(d);
    if (owner) return owner;
  }
  const cont = openContinuationWait(d);
  if (cont) {
    // A job await (hold waitingForEvent) keeps its own facts beside the P14 form: its time limit (最晚 HH:MM) and the
    // handler's note — the limit may resume it before the jobs end (nextWakeAt is not that limit).
    const legacy = d.hold?.reason === "waitingForEvent" ? { wait: delegationWait(d) } : {};
    if (cont.state === "limited") return { key: "continuationLimited", tone: "warn", glyph: "hollow", cont, ...legacy };
    if (cont.state === "paused") {
      if (providerLimitWait(cont)) return { key: "providerLimit", tone: "warn", glyph: "hollow", cont };
      const why = pauseReasonOf(cont);
      return why === "stall" ? { key: "continuationPausedStall", tone: "warn", glyph: "hollow", n: STALL_WAKES, cont, ...legacy }
        : { key: why === "quota" ? "continuationPausedQuota" : "continuationPaused", tone: "warn", glyph: "hollow", cont, ...legacy };
    }
    if (cont.state === "ready") return { key: "continuationReady", tone: "muted", glyph: "hollow", cont, ...legacy };
    return { key: "continuationWait", tone: "muted", glyph: "hollow", cont, ...legacy };
  }
  switch (d.execution) {
    case "pendingReview":
      // A mirror held by a local overlay (peer unreachable, …): that hold, not the remote review.
      if (d.remote) return holdStatus(d.hold, d.queuePosition);
      return { key: "pendingReview", tone: "warn", glyph: "hollow" };
    case "queued":
      return holdStatus(d.hold, d.queuePosition);
    case "admitted":
      return d.hold ? holdStatus(d.hold, d.queuePosition) : { key: "starting", tone: "muted", glyph: "hollow", hint: { key: "delegation.statusHint.starting" } };
    case "running":
      if (d.hold?.reason === "waitingForInput") return { key: "question", tone: "warn", glyph: "pulse" };
      // delegation_await: the handler ended its turn and waits for its jobs or the timeout. Nothing runs, online or
      // not (no lease, no turn); the attempt's start / end belong to the turn that set the wait.
      if (d.hold?.reason === "waitingForEvent") return { key: "waitingForEvent", tone: "muted", glyph: "hollow", wait: delegationWait(d) };
      // Nothing runs while the target is offline; cutex owns reconciliation / stop settlement.
      if (ctx.targetOffline) return { key: "offline", tone: "muted", glyph: "hollow", dangerText: true };
      // W6c: 运行中 only while a turn runs; a turn that ended (bounded continuation) waits for its next step.
      if (turnEnded(d)) return { key: "waiting", tone: "muted", glyph: "hollow", hint: yieldedHint(d) };
      return { key: "running", tone: "accent", glyph: "pulse" };
    case "answered":
      if (d.review === "changesRequested") return { key: "changesRequested", tone: "muted", glyph: "ring" };
      if (d.closed) return { key: "answered", tone: "green", glyph: "check" };
      if (d.review === "awaitingAcceptance") return { key: "awaitingAcceptance", tone: "warn", glyph: "hollow" };
      if (d.review === "accepted") return { key: "accepted", tone: "green", glyph: "check" };
      return { key: "answered", tone: "green", glyph: "check" };
    case "failed":
      return { key: "failed", tone: "danger", glyph: "cross" };
    case "rejected":
      return { key: "rejected", tone: "danger", glyph: "cross" };
    case "cancelled":
      return { key: "cancelled", tone: "muted", glyph: "cross" };
    case "interrupted": {
      const reason = interruptReasonOf(d);
      // Owner decision 9: dismissing an unknown outcome closes the delegation as stopped; once closed it reads stopped.
      if (reason === "outcomeUnknown" && d.closed !== "stopped") return { key: "outcomeUnknown", tone: "warn", glyph: "hollow" };
      if (reason && PEER_INTERRUPTS.has(reason)) return { key: reason as DelegationStatusKey, tone: "neutral", glyph: "cross" };
      if (d.closed === "stopped") return stoppedStatus(d);
      // W7: who stopped it is not on the record; ownerStopped only narrows the cause (you, or a host upgrade).
      if (reason === "ownerStopped") return { key: "stopped", tone: "neutral", glyph: "ring", hint: { key: "delegation.statusHint.ownerStopped" } };
      if (reason === "runtimeRestart") return { key: reason, tone: "neutral", glyph: "ring" };
      return stoppedStatus(d);
    }
    default:
      // A newer cutex's execution value: say so, keep the raw value for the hover.
      return { key: "unknown", tone: "warn", glyph: "hollow", hint: { key: "delegation.statusHint.unknown", vars: { raw: String(d.execution ?? "") } }, code: String(d.execution ?? "") };
  }
}

/**
 * 已停止 (W7). The record does not say who stopped it: `interruptReason: stopped` is written for the owner's stop and the
 * requester's alike, and `requester` is who delegated, not who stopped. So no name is guessed.
 */
function stoppedStatus(_d: StatusInput): DelegationStatus {
  return { key: "stopped", tone: "neutral", glyph: "ring" };
}

// ---------- attempts (state surfaces 4.2: the detail's per-run table) ----------

/** The attempt states cutex sends (AttemptState); anything else reads 状态无法识别 with its raw value. */
export const ATTEMPT_STATES = ["submitting", "admitted", "running", "answered", "failed", "interrupted", "refused", "yielded"] as const;
export type AttemptStateKey = (typeof ATTEMPT_STATES)[number] | "unknown" | "unconfirmed";

/**
 * The `delegation.attempt.*` word of one attempt (W10: `answered` is 已有结果 here, not 已完成). A run the record still
 * calls submitting / admitted / running after the delegation closed (a stop or 结束跟进 that never saw it end) is
 * 结果未确认, never 运行中.
 */
export function attemptStateKey(state: string | null | undefined, delegationClosed = false): AttemptStateKey {
  const key = (ATTEMPT_STATES as readonly string[]).includes(state ?? "") ? (state as AttemptStateKey) : "unknown";
  return delegationClosed && (key === "running" || key === "admitted" || key === "submitting") ? "unconfirmed" : key;
}

/** An attempt row word. The newest ended turn of a delegation whose auto-continue expired reads 「本回合已结束，自动继续已到期」,
 *  not 「等待继续」: it will not continue by itself (owner 2026-11-25, Remote #47c47e); a paused one (stall / quota,
 *  owner 2026-11-28) 「本回合已结束，自动继续已暂停」. `stopped`: true is the older form of "limited". */
export function attemptRowKey(state: string | null | undefined, delegationClosed: boolean, newest: boolean, stopped: boolean | "limited" | "paused"): AttemptStateKey | "limited" | "paused" {
  const key = attemptStateKey(state, delegationClosed);
  if (!newest || !stopped || key !== "yielded") return key;
  return stopped === "paused" ? "paused" : "limited";
}

// ---------- buckets ----------

export type DelegationBucket = "needsYou" | "waiting" | "active" | "done";
export const DELEGATION_BUCKETS: DelegationBucket[] = ["needsYou", "waiting", "active", "done"];

type BucketInput = StatusInput & Pick<AskSummary, "requester"> & Partial<Pick<AskSummary, "ownerQuestions">>;

/**
 * 需要你: the owner must act (every gated delegation is reviewed by the owner in P1; a question routed
 * to the owner; an attempt whose outcome is unknown; a result awaiting the owner's acceptance).
 * 等待 / 受阻: held, waiting for a question's answer, stopped (retryable), awaiting an agent's
 * acceptance, a stop not carried out yet, running on an offline target. 进行中: admitted / running
 * without hold. 已结束: closed, answered, failed, …
 */
export function delegationBucket(d: BucketInput, ctx: DelegationContext = {}): DelegationBucket {
  if (d.closed || TERMINAL.has(d.execution)) return "done";
  if (awaitsOwnerReview(d) || (d.ownerQuestions ?? 0) > 0) return "needsYou";
  // A mirror waiting for the other host's owner: nothing to do here.
  if (d.execution === "pendingReview") return "waiting";
  if (d.execution === "interrupted") return interruptReasonOf(d) === "outcomeUnknown" ? "needsYou" : "waiting";
  if (d.execution === "answered") {
    if (d.review === "awaitingAcceptance") return isOwnerRequest(d.requester) ? "needsYou" : "waiting";
    return "done";
  }
  if (d.hold) return holdNeedsAction(d) ? "needsYou" : "waiting";
  if (openContinuationWait(d)) return "waiting";
  if (d.execution === "queued") return "waiting";
  if (stopPending(d) || (d.execution === "running" && ctx.targetOffline)) return "waiting";
  return "active";
}

export const isUnfinished = (d: BucketInput): boolean => delegationBucket(d) !== "done";

/** Counts as 运行中 (header count, accent chip, run time): exactly when the status word says so. */
export function isDelegationRunning(d: StatusInput, ctx: DelegationContext = {}): boolean {
  const key = delegationStatus(d, ctx).key;
  return key === "running" || key === "question";
}

const ms = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/** How long it has waited (s): from creation — `holdSince` resets on every queue move. */
export function waitSeconds(d: Pick<AskSummary, "createdAt">, now: number): number {
  return Math.max(0, Math.round((now - ms(d.createdAt)) / 1000));
}

/** Running / run time of the current attempt (s); null without the attempt's start (cutex delegation-views). */
export function attemptSeconds(attempt: AskAttemptView | null | undefined, now: number): number | null {
  const start = ms(attempt?.startedAt);
  if (!start) return null;
  const end = ms(attempt?.endedAt) || now;
  return Math.max(0, Math.round((end - start) / 1000));
}

/** Short duration: "3.3s", "12s", "4m", "1h 5m", "3d". */
export function formatSpan(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < 10) return `${Math.round(s * 10) / 10}s`;
  if (s < 60) return `${Math.round(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d`;
}

/** The context of a row (`DelegationContext`); none = the record alone. */
export type ContextOf = (d: AskSummary) => DelegationContext;
const NO_CONTEXT: ContextOf = () => ({});

/** Waiting buckets: oldest first (longest wait on top). Active: latest start first. Done: latest end first. */
export function sortDelegations(bucket: DelegationBucket, rows: readonly AskSummary[]): AskSummary[] {
  const key = (d: AskSummary): number => {
    if (bucket === "needsYou" || bucket === "waiting") return -ms(d.createdAt);
    if (bucket === "active") return ms(d.attempt?.startedAt) || ms(d.updatedAt);
    return ms(d.closedAt) || ms(d.updatedAt);
  };
  return [...rows].sort((a, b) => key(b) - key(a));
}

/** Rows in display order: bucket by bucket, each in its own order. */
export function orderDelegations(rows: readonly AskSummary[], ctxOf: ContextOf = NO_CONTEXT): AskSummary[] {
  return DELEGATION_BUCKETS.flatMap((b) => sortDelegations(b, rows.filter((d) => delegationBucket(d, ctxOf(d)) === b)));
}

/** "Needs you" count (sidebar 任务 badge). */
export function needsYouCount(rows: readonly AskSummary[]): number {
  return rows.filter((d) => delegationBucket(d) === "needsYou").length;
}

/**
 * The time an overview row shows (s): waiting buckets = since creation; active = the attempt's run
 * time (without delegation-views: since creation); done = null (the row shows when it ended).
 */
export function rowSeconds(d: AskSummary, bucket: DelegationBucket, now: number): number | null {
  if (bucket === "done") return null;
  if (bucket === "active") return attemptSeconds(d.attempt, now) ?? waitSeconds(d, now);
  return waitSeconds(d, now);
}

/**
 * An agent's delegations for the capsule: unfinished ones by direction (display order), the most
 * recent finished ones (newest first, at most `doneLimit`) and the finished count.
 */
export function agentDelegations(byId: Record<string, AskSummary>, sessionId: string, doneLimit = 10, ctxOf: ContextOf = NO_CONTEXT): { mine: AskSummary[]; toMe: AskSummary[]; done: AskSummary[]; finished: number } {
  const mine: AskSummary[] = [];
  const toMe: AskSummary[] = [];
  const done: AskSummary[] = [];
  for (const d of Object.values(byId)) {
    const isMine = requesterSession(d.requester) === sessionId;
    if (!isMine && d.target !== sessionId) continue;
    if (!isUnfinished(d)) done.push(d);
    else (isMine ? mine : toMe).push(d);
  }
  return { mine: orderDelegations(mine, ctxOf), toMe: orderDelegations(toMe, ctxOf), done: sortDelegations("done", done).slice(0, doneLimit), finished: done.length };
}

const NOT_STARTED = new Set<AskExecution>(["pendingReview", "queued", "admitted"]);

/**
 * The queue panel's 待处理委托: delegations to this agent that have not started (review, queued,
 * admitted) or are waiting for a provider reset, by queue position, then oldest first.
 */
export function pendingForAgent(byId: Record<string, AskSummary>, sessionId: string): AskSummary[] {
  return Object.values(byId)
    .filter((d) => d.target === sessionId && !d.closed && (NOT_STARTED.has(d.execution)
      || (d.execution === "running" && !d.followUpEnded && providerLimitWait(openContinuationWait(d)))))
    .sort((a, b) => (a.queuePosition ?? Infinity) - (b.queuePosition ?? Infinity) || ms(a.createdAt) - ms(b.createdAt));
}

/**
 * r357 (registry 2.24, Alice 2026-12-28 Q6): this agent's running delegations paused by a stall (not a provider limit,
 * which pendingForAgent already lists). They join 接下来 only where the viewer may continue them: the caller checks the
 * tree node (canResume) and the card (approve) first (lib/delegationsView usePendingDelegations).
 */
export function stalledForAgent(byId: Record<string, AskSummary>, sessionId: string): AskSummary[] {
  return Object.values(byId)
    .filter((d) => {
      if (d.target !== sessionId || d.closed || d.execution !== "running" || d.followUpEnded || stopPending(d)) return false;
      const cont = openContinuationWait(d);
      return cont?.state === "paused" && !providerLimitWait(cont);
    })
    .sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
}

export interface DelegationActions {
  stop: boolean;
  retry: boolean;
  accept: boolean;
  abandon: boolean;
  /** 结束跟进 (owner-ask-disposition-v1 `followUpEnded`; older hosts show it greyed). */
  endFollowUp: boolean;
}
/** One 结束跟进 per delegation attempt (the host replays an identical body; any other body with it is a conflict). */
export function followUpActionId(d: Pick<AskSummary, "askId" | "attempts"> & { attempt?: { n?: number } | null }): string {
  return `followup-${d.askId}-${d.attempt?.n ?? d.attempts ?? 0}`;
}

export const NO_DELEGATION_ACTIONS: DelegationActions = { stop: false, retry: false, accept: false, abandon: false, endFollowUp: false };

/**
 * The owner's commands that apply now (cutex/ask/stop | retry | close). No 停止 while a stop is
 * pending: cutex already queued it (another only queues the same stop again).
 */
export function delegationActions(d: StatusInput & { closed?: AskClosed | null }): DelegationActions {
  const open = !d.closed && !TERMINAL.has(d.execution);
  const key = open ? delegationStatus(d).key : null;
  return {
    // 结束跟进 (N1): where nothing else ends the wait: a stop not confirmed yet, accepted but not started, unknown.
    endFollowUp: open && !d.remote && (!!stopPending(d) || key === "stopUnconfirmed" || key === "starting" || key === "unknown"),
    stop: open && !stopPending(d) && (d.execution === "pendingReview" || d.execution === "queued" || d.execution === "admitted" || d.execution === "running"),
    // A mirror cannot be retried across hosts (cutex remote_unsupported).
    retry: open && d.execution === "interrupted" && !d.remote,
    accept: open && d.execution === "answered" && d.review === "awaitingAcceptance",
    abandon: open && (d.execution === "interrupted" || (d.execution === "answered" && d.review === "awaitingAcceptance")),
  };
}

/** Event waits and provider pauses carry separate permissions. A failure's resumesAt grants neither. */
export function delegationCanResume(d: StatusInput & Pick<AskSummary, "canResume">): boolean {
  if (d.closed || d.followUpEnded || d.execution !== "running" || d.remote || stopPending(d)) return false;
  if (providerLimitWait(d.continuationWait)) return openContinuationWait(d)?.canResume === true;
  return d.canResume === true && d.hold?.reason === "waitingForEvent";
}

/**
 * The owner steered text into the delegation's turn (「加入此委托」): the answer's metadata says
 * `ownerSteered` (cutex §5.6), else the latest attempt record does (answer not captured yet).
 * Only the full record has it (`GET /v2/asks/{id}`), not the list summary or the results view.
 */
export function ownerSteeredOf(detail: Pick<AskDetail, "answer" | "attempts"> | null | undefined): boolean {
  if (!detail) return false;
  if (detail.answer?.metadata?.ownerSteered === true) return true;
  const last = detail.attempts?.[detail.attempts.length - 1] as Record<string, unknown> | undefined;
  return last?.ownerSteered === true;
}

// ---------- events (optimistic, corrected by the next refresh) ----------

export interface ProgressNote {
  text: string;
  at: string;
}

export interface DelegationRecords {
  byId: Record<string, AskSummary>;
  progress: Record<string, ProgressNote[]>;
  questions: Record<string, AskQuestion[]>;
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A wire `continuationWait` (r290 P14): null for anything that is not one. */
export function continuationWaitOf(raw: unknown): ContinuationWait | null {
  const w = obj(raw);
  const state = str(w?.state), kind = str(w?.kind);
  if (!w || !state || !kind) return null;
  const blockedReason = str(w.blockedReason);
  const pauseReason = str(w.pauseReason);
  return {
    state, kind, since: str(w.since), nextWakeAt: str(w.nextWakeAt),
    ...(blockedReason ? { blockedReason } : {}),
    ...(pauseReason ? { pauseReason } : {}),
    ...(typeof w.canResume === "boolean" ? { canResume: w.canResume } : {}),
  };
}

/** A stored ask record (`cutex/ask/created`, `GET /v2/asks/{id}`) as a list row. */
export function summaryFromRecord(raw: unknown): AskSummary | null {
  const r = obj(raw);
  const askId = str(r?.askId);
  if (!r || !askId) return null;
  const attempts = Array.isArray(r.attempts) ? (r.attempts as AskAttemptView[]) : [];
  const last = attempts[attempts.length - 1] ?? null;
  const questions = Array.isArray(r.questions) ? (r.questions as AskQuestion[]) : [];
  return {
    askId,
    title: str(r.title) ?? "",
    requester: (obj(r.requester) as AskRequester | null) ?? { kind: "owner" },
    target: str(r.targetCutexSessionId) ?? str(r.target) ?? "",
    targetName: str(r.targetName),
    projectId: str(r.projectId),
    execution: (str(r.execution) as AskExecution | null) ?? "queued",
    hold: (obj(r.hold) as AskHold | null) ?? null,
    holdSince: str(r.holdSince),
    ...("continuationWait" in r ? { continuationWait: continuationWaitOf(r.continuationWait) } : {}),
    review: (str(r.review) as AskReview | null) ?? null,
    ...askReviewFields(r),
    closed: (str(r.closed) as AskClosed | null) ?? null,
    ...(r.followUpEnded === true ? { followUpEnded: true } : {}),
    queuePosition: num(r.queuePosition),
    attempts: typeof r.attempts === "number" ? r.attempts : attempts.length,
    answerId: str(r.answerId),
    openQuestions: questions.filter((q) => q.state === "open").length,
    ownerQuestions: questions.filter((q) => q.state === "open" && (q.route === "owner" || !!q.routedToOwnerAt)).length,
    createdAt: str(r.createdAt) ?? new Date(0).toISOString(),
    updatedAt: str(r.updatedAt) ?? str(r.createdAt) ?? new Date(0).toISOString(),
    revision: num(r.revision) ?? 0,
    attempt: last ? { n: last.n, state: last.state, turnId: last.turnId ?? null, startedAt: last.startedAt ?? null, endedAt: last.endedAt ?? null, profile: last.profile ?? null, model: last.model ?? null, activity: last.activity ?? null, interruptReason: last.interruptReason ?? null, lastError: last.lastError ?? null, ...(last.stopRequested ? { stopRequested: true } : {}) } : null,
    closedAt: str(r.closedAt),
    followUpOf: str(r.followUpOf),
    ...(num(r.hops) !== null ? { hops: num(r.hops)! } : {}),
    ...(obj(r.remote) ? { remote: obj(r.remote) as unknown as AskRemote } : {}),
    // peer-delivery-receipts-v1 (read defensively; shown only on hosts with the capability).
    ...(asCrossHost(r.crossHost) ? { crossHost: asCrossHost(r.crossHost) } : {}),
    ...(obj(r.lateAnswer) ? { lateAnswer: obj(r.lateAnswer) as AskLateAnswer } : {}),
    ...(r.resultUndeliverable === true ? { resultUndeliverable: true } : {}),
  };
}

const PROGRESS_KEEP = 20;

/**
 * Apply a `cutex/ask/*` host event to the records. Returns the changed parts (null = nothing to
 * apply here; a refresh follows every event anyway). Each event reaches the host feed once per
 * session stream (requester and target), so every step is idempotent: revisions guard state,
 * progress notes and questions are de-duplicated.
 */
export function applyAskEvent(records: DelegationRecords, method: string, rawParams: unknown): Partial<DelegationRecords> | null {
  const p = obj(rawParams) ?? {};
  const askId = str(p.askId);
  const current = askId ? records.byId[askId] : undefined;
  const put = (next: AskSummary): Partial<DelegationRecords> => ({ byId: { ...records.byId, [next.askId]: next } });
  // r295 Z3: `activityLink` describes the row's revision; events never carry it, so a change drops it and the surfaces
  // keep their old words until the refresh that follows every event brings the current one.
  const unlinked = (row: AskSummary): AskSummary => (row.activityLink === undefined ? row : withoutLink(row));
  switch (method) {
    case "cutex/ask/created": {
      const s = summaryFromRecord(p.ask);
      if (!s) return null;
      const known = records.byId[s.askId];
      return known && known.revision >= s.revision ? null : put(known ? { ...known, ...s } : s);
    }
    case "cutex/ask/stateChanged": {
      if (!current) return null;
      const revision = num(p.revision);
      // The `targetReverted` variant only says the target's history moved: the refresh tells. Its link is already stale
      // (review 2026-11-25 P3): dropped now, the revision left to the refresh.
      if (!("execution" in p)) return current.activityLink !== undefined && (revision === null || revision > current.revision) ? put(unlinked(current)) : null;
      if (revision !== null && revision <= current.revision) return null;
      const attempt = obj(p.attempt) as Partial<AskAttemptView> | null;
      return put({
        ...unlinked(current),
        execution: (str(p.execution) as AskExecution | null) ?? current.execution,
        hold: (obj(p.hold) as AskHold | null) ?? null,
        review: (str(p.review) as AskReview | null) ?? null,
        ...askReviewFields(p),
        // r290 P14: stateChanged carries the same wait projection (absent on older hosts: unchanged).
        ...("continuationWait" in p ? { continuationWait: continuationWaitOf(p.continuationWait) } : {}),
        // A newer revision's receipt (peer-delivery-receipts-v1), when the event carries one.
        ...(asCrossHost(p.crossHost) ? { crossHost: asCrossHost(p.crossHost) } : {}),
        revision: revision ?? current.revision,
        ...(attempt ? { attempt: { ...(current.attempt ?? { n: attempt.n ?? current.attempts }), ...attempt } as AskAttemptView } : {}),
      });
    }
    case "cutex/ask/answered": {
      if (!current) return null;
      const preview = str(p.preview);
      const answerId = str(p.answerId);
      if (answerId === current.answerId && (!preview || preview === current.answerPreview)) return null;
      return put({ ...unlinked(current), answerId: answerId ?? current.answerId, answerPreview: preview ?? current.answerPreview ?? null });
    }
    case "cutex/ask/closed": {
      if (!current) return null;
      const revision = num(p.revision);
      // cutex publishes `stateChanged` and `closed` for one mutation with the same revision
      // (asks/store.rs update_ask): the second still closes a row the first left open.
      if (revision !== null && (revision < current.revision || (revision === current.revision && current.closed))) return null;
      return put({ ...unlinked(current), closed: (str(p.outcome) as AskClosed | null) ?? current.closed ?? "completed", closedAt: current.closedAt ?? new Date().toISOString(), revision: revision ?? current.revision });
    }
    case "cutex/ask/progress": {
      const text = str(p.text);
      if (!askId || !text) return null;
      const at = str(p.at) ?? "";
      const list = records.progress[askId] ?? [];
      if (list.some((n) => n.at === at && n.text === text)) return null;
      return { progress: { ...records.progress, [askId]: [...list, { text, at }].slice(-PROGRESS_KEEP) } };
    }
    case "cutex/ask/question": {
      const q = obj(p.question) as AskQuestion | null;
      const id = q ? str(q.askId) : null;
      if (!q || !id || !str(q.questionId)) return null;
      const list = records.questions[id] ?? [];
      const routed = p.routedToOwner === true ? { route: "owner" as const } : {};
      const next = { ...q, ...routed };
      const at = list.findIndex((x) => x.questionId === q.questionId);
      return { questions: { ...records.questions, [id]: at >= 0 ? list.map((x, i) => (i === at ? { ...x, ...next } : x)) : [...list, next] } };
    }
    default:
      return null;
  }
}

/** The row without its `activityLink` (r295 Z3): what a newer state than the link's makes of it. */
export function withoutLink(row: AskSummary): AskSummary {
  const { activityLink: _stale, ...rest } = row;
  return rest;
}

/** Merge a fresh list (open refresh, per-agent fetch) into the records: newer revisions win. */
export function mergeSummaries(byId: Record<string, AskSummary>, rows: readonly AskSummary[]): Record<string, AskSummary> {
  let next: Record<string, AskSummary> | null = null;
  for (const row of rows) {
    const known = byId[row.askId];
    // Equal revision: the list is authoritative for fields events don't carry (attempt, preview, …).
    if (known && known.revision > row.revision) continue;
    (next ??= { ...byId })[row.askId] = known ? { ...row, answerPreview: row.answerPreview ?? known.answerPreview ?? null } : row;
  }
  return next ?? byId;
}

// ---------- transcript ----------

const DELEGATE_TOOLS = new Set(["agent_delegate", "agent_ask"]);
const WAIT_TOOLS = new Set(["delegation_wait", "agent_wait"]);
const CLOSE_TOOLS = new Set(["delegation_close", "ask_close"]);

/** An `agent_delegate` call (or the old `agent_ask`) and what its result said. */
export interface DelegateCall {
  /** null until the result is back, or when the call was refused. */
  askId: string | null;
  title: string | null;
  brief: string | null;
  targetId: string | null;
  targetName: string | null;
  /** false: cutex returned an existing delegation for the same action. */
  created: boolean | null;
  /** The delegation's state when the call returned. */
  snapshot: Partial<AskSummary>;
  /**
   * agent_create with a task (agent-create-task-delegation): the agent it created, the task delegated to it. The card says
   * 新建并委托 (owner 2026-12-18: 「创建 agent 可能发任务…会」被折叠). null: an agent_delegate call.
   */
  createdAgent?: { id: string | null; name: string | null } | null;
}

/**
 * An agent_create call with a `task` (cutex agent-create-task-delegation): how the task went to the new agent. `delegation`
 * (the default): a tracked delegation from the caller, its reply at `outcome.receipt.result.delegation` (the same reply as
 * agent_delegate's). `message`: a plain first message (`task_mode: "message"`; also how an older cutex sent a task). null:
 * no task (the agent starts idle) or another tool.
 */
export function createTaskOf(item: RawItem): { task: string; mode: "delegation" | "message" } | null {
  if (item.type !== "mcpToolCall" || item.server !== "cutex" || item.tool !== "agent_create") return null;
  const a = toolArgs(item);
  const task = typeof a.task === "string" ? a.task.trim() : "";
  if (!task) return null;
  return { task, mode: a.task_mode === "message" ? "message" : "delegation" };
}

/** A session id (full or the short `cutex.…3f9a1c` of tool results) or an agent name. */
const asParty = (ref: string | null) => (isSessionRef(ref) ? { id: ref, name: null } : { id: null, name: ref });

/** Requester view (`agent_delegate` result, `delegation_wait` `delegations[]`) → summary fields. */
function fromRequesterView(r: Record<string, unknown>): Partial<AskSummary> {
  const out: Partial<AskSummary> = askReviewFields(r);
  const state = str(r.state);
  if (state) out.execution = state as AskExecution;
  if ("hold" in r) out.hold = (obj(r.hold) as AskHold | null) ?? null;
  if ("review" in r) out.review = (str(r.review) as AskReview | null) ?? null;
  if ("closed" in r) out.closed = (str(r.closed) as AskClosed | null) ?? null;
  if ("waiting" in r) out.canResume = obj(r.waiting)?.can_resume === true;
  const pos = num(r.queue_position);
  if (pos !== null) out.queuePosition = pos;
  const n = num(r.attempt);
  const reason = str(r.interrupt_reason);
  if (n !== null || reason) out.attempt = { n: n ?? 1, interruptReason: (reason as AskAttemptView["interruptReason"]) ?? null, activity: (obj(r.activity) as AskAttemptView["activity"]) ?? null };
  return out;
}

/** A cutex delegate call (agent_delegate / old agent_ask, or agent_create delegating its task): cheap and pure, for renderer matching. */
export function isDelegateTool(item: RawItem): boolean {
  return (item.type === "mcpToolCall" && item.server === "cutex" && DELEGATE_TOOLS.has(String(item.tool ?? ""))) || createTaskOf(item)?.mode === "delegation";
}

export function delegateCallOf(item: RawItem): DelegateCall | null {
  if (!isDelegateTool(item)) return null;
  const a = toolArgs(item);
  const history = agentActionHistory(item);
  const r = history ? history.reply : toolResult(item);
  const refused = history ? !history.delegationId : r?.ok === false || obj(item.result)?.isError === true || item.status === "failed";
  const create = createTaskOf(item);
  if (create) {
    // The create's receipt (outcome.receipt.result): the agent, and the delegation of its task (ok: false — the agent
    // exists but never got it; absent — no agent was created, or an older cutex).
    const created = obj(obj(obj(r?.outcome)?.receipt)?.result);
    const agent = { id: str(obj(created?.agent)?.cutex_session_id) ?? str(r?.cutex_session_id), name: str(a.name) ?? str(obj(a.spec)?.name) };
    const d = obj(created?.delegation);
    const ok = !refused && !!d && d.ok !== false;
    return {
      askId: ok ? history?.delegationId ?? resultDelegationId(d) : null,
      title: str(d?.title),
      brief: create.task,
      targetId: str(d?.target_id) ?? agent.id,
      targetName: agent.name ?? str(d?.target),
      created: typeof d?.created === "boolean" ? d.created : null,
      snapshot: ok ? fromRequesterView(d!) : {},
      createdAgent: agent,
    };
  }
  const target = asParty(str(a.target));
  return {
    // A peer uses the receipt row and its delegation link. The card's name fallback looks up local agents.
    askId: refused || history?.crossHost ? null : history?.delegationId ?? resultDelegationId(r),
    title: str(a.title) ?? str(r?.title),
    brief: str(a.text),
    targetId: history ? history.targetId : str(r?.target_id) ?? target.id,
    targetName: history ? history.target : str(r?.target) ?? target.name,
    created: typeof r?.created === "boolean" ? r.created : null,
    snapshot: r && !refused ? fromRequesterView(r) : {},
  };
}

const isRunning = (item: RawItem) => item.status === "inProgress" || item.status === "running";

/** A finished `agent_delegate` call (or agent_create delegating its task) with a delegation id: shown as a card, never folded into a work group. */
export function isStandalone(entry: TimelineEntry): boolean {
  if (entry.kind !== "tool" || isRunning(entry.item)) return false;
  return !!delegateCallOf(entry.item)?.askId;
}

/** Of two spellings of one id, the more complete: a full id, else the longer abbreviation; ties keep `a`. */
function moreComplete(a: string, b: string): string {
  const x = parseIdRef(a);
  const y = parseIdRef(b);
  if (!x || !y || x.mode === "full") return a;
  if (y.mode === "full") return b;
  return y.hex.length > x.hex.length ? b : a;
}

/** What a transcript alone says about a delegation (cutex purges closed ones after 30 days). */
export type InferredDelegation = Partial<AskSummary> & { askId: string };

/**
 * Delegations as this requester's transcript shows them: the delegate call's result, then what
 * later `delegation_wait` results (answers, state) and close calls say. Later rows win.
 */
export function inferDelegations(entries: Iterable<TimelineEntry>): Map<string, InferredDelegation> {
  const out = new Map<string, InferredDelegation>();
  const full = new Map<string, Set<string>>();
  const short = new Set<string>();
  // Rows of one delegation may spell its id differently (full from an older daemon, a short
  // `ask-123456` that grows after a collision, an agent-written prefix): one entry, keyed by the
  // most complete spelling seen.
  const merge = (ref: string, patch: Partial<AskSummary>) => {
    let key = ref;
    if (!out.has(ref)) {
      // Distinct full ids cannot match. A short id can still match either end of a full one.
      const parsed = parseIdRef(ref);
      const candidates = parsed?.mode === "full" ? [...(full.get(parsed.hex) ?? []), ...short] : out.keys();
      let match: string | null = null;
      for (const candidate of candidates) {
        if (!sameId(candidate, ref)) continue;
        if (match !== null) { match = null; break; }
        match = candidate;
      }
      if (match !== null) key = match;
    }
    const prev = out.get(key);
    const askId = moreComplete(key, ref);
    if (askId !== key) {
      // moreComplete only replaces an abbreviation, never a full id.
      out.delete(key);
      short.delete(key);
    }
    if (!out.has(askId)) {
      const parsed = parseIdRef(askId);
      if (parsed?.mode === "full") {
        let aliases = full.get(parsed.hex);
        if (!aliases) full.set(parsed.hex, (aliases = new Set()));
        aliases.add(askId);
      } else if (parsed) short.add(askId);
    }
    out.set(askId, { ...(prev ?? { askId }), ...patch, askId });
  };
  for (const e of entries) {
    if (e.kind !== "tool" || e.item.type !== "mcpToolCall" || e.item.server !== "cutex") continue;
    const tool = String(e.item.tool ?? "");
    const call = delegateCallOf(e.item);
    if (call?.askId) {
      merge(call.askId, { title: call.title ?? call.brief ?? "", target: call.targetId ?? undefined, targetName: call.targetName, ...call.snapshot });
      continue;
    }
    if (!WAIT_TOOLS.has(tool) && tool !== "delegation_read" && !CLOSE_TOOLS.has(tool)) continue;
    const r = toolResult(e.item);
    if (WAIT_TOOLS.has(tool) && r) {
      for (const v of Array.isArray(r.delegations) ? r.delegations : Array.isArray(r.asks) ? r.asks : []) {
        const view = obj(v);
        const id = resultDelegationId(view);
        if (view && id) merge(id, fromRequesterView(view));
      }
      for (const x of Array.isArray(r.results) ? r.results : []) {
        const item = obj(x);
        const id = resultDelegationId(item);
        if (item && id && item.kind === "state") {
          // r295: a State item with its terminal notice (a closure / failure; no answer).
          const notice = parseTerminalNotice(item.notice);
          if (notice) merge(id, endedFrom(notice));
          continue;
        }
        if (!item || !id || item.kind !== "answer") continue;
        const answer = str(item.answer);
        merge(id, {
          execution: item.status === "failed" ? "failed" : item.status === "interrupted" ? "interrupted" : "answered",
          ...(item.awaiting_acceptance === true ? { review: "awaitingAcceptance" as const } : {}),
          // The preview as cutex cuts it (by Unicode scalar, with its 「…」), so the result knows it was cut.
          ...(answer ? { answerPreview: cutPreview(answer) } : {}),
        });
      }
    } else if (tool === "delegation_read" && r && r.view === "details" && r.ok !== false) {
      // cutex B batch: view "details" is the requester view (state / closed / hold / waiting / continuationWait …),
      // read without a receipt. Its state, never an answer.
      const id = resultDelegationId(r);
      if (id) merge(id, fromRequesterView(r));
    } else if (tool === "delegation_read" && r && "waiting" in r) {
      const id = resultDelegationId(r);
      if (id) merge(id, { canResume: obj(r.waiting)?.can_resume === true });
    } else if (tool === "delegation_read" && r && (r.kind === "state" || obj(r.delegation_state))) {
      // r295: a state record with no answer (closed / failed), or an answer read that names the delegation's state.
      const id = resultDelegationId(r);
      const state = r.kind === "state" ? r : obj(r.delegation_state)!;
      const execution = str(state.execution);
      const closed = str(state.closed);
      if (id && (execution || closed)) merge(id, { ...(execution ? { execution: execution as AskExecution } : {}), ...(closed ? { closed: closed as AskClosed } : {}) });
    } else if (CLOSE_TOOLS.has(tool) && r && r.ok !== false && obj(e.item.result)?.isError !== true) {
      const a = toolArgs(e.item);
      const id = str(a.delegation) ?? str(a.delegation_id) ?? str(a.ask) ?? str(a.ask_id) ?? resultDelegationId(r);
      const outcome = str(a.outcome);
      if (id && outcome) merge(id, { closed: outcome === "stop" ? "stopped" : (outcome as AskClosed) });
    }
  }
  return out;
}

/**
 * A delegation as a list row when cutex has no record (purged, or not loaded yet): what the call
 * and the rest of the transcript say. Unknown times are empty strings (no wait / run time shown).
 */
export function fallbackSummary(askId: string, call: DelegateCall | null, inferred: InferredDelegation | undefined, requesterId: string | null): AskSummary {
  return {
    askId,
    title: call?.title ?? call?.brief ?? "",
    requester: requesterId ? { kind: "agent", cutexSessionId: requesterId } : { kind: "owner" },
    target: call?.targetId ?? "",
    targetName: call?.targetName ?? null,
    execution: "queued",
    attempts: 0,
    createdAt: "",
    updatedAt: "",
    revision: -1,
    ...call?.snapshot,
    ...inferred,
  };
}

// ---------- received delegation rows (view schemas cutex.delegation-*.v1) ----------

/** A delegation this agent was given (ASK event, `cutex.delegation-ask.v1`). */
export interface DelegationAskRow {
  askId: string;
  attempt: number;
  requesterId: string | null;
  requesterName: string | null;
  owner: boolean;
  /** peers-v2: the requester is an agent on this paired host (label); `requesterName` is then 「name @ label」. */
  peerLabel?: string | null;
  peerId?: string | null;
  peerSessionId?: string | null;
  title: string;
  followUpOf: string | null;
  gated: boolean;
}

export function delegationAskRow(message: ExternalMessage): DelegationAskRow | null {
  if (message.schema !== "cutex.delegation-ask.v1") return null;
  const d = message.data;
  const askId = str(d.askId);
  if (!askId) return null;
  const requester = obj(d.requester) as AskRequester | null;
  return {
    askId,
    attempt: num(d.attempt) ?? 1,
    requesterId: requesterSession(requester),
    requesterName: requesterName(requester),
    owner: requester?.kind === "owner",
    ...(requester?.kind === "peer" ? { peerLabel: requester.label, peerId: str(requester.peerId), peerSessionId: str(requester.cutexSessionId) } : {}),
    title: str(d.title) ?? "",
    followUpOf: str(d.followUpOf),
    gated: d.gated === true,
  };
}

/** One item of an ANSWER / QUESTION batch (`cutex.delegation-results.v1`). */
export interface DelegationResultItem {
  /** r295: a State item's own terminal notice (authoritative for this item); null on older hosts / other items. */
  notice: TerminalNotice | null;
  kind: "answer" | "question" | "state";
  askId: string;
  title: string;
  targetId: string | null;
  targetName: string | null;
  /** The remote handler from the sending host's outbound receipt. */
  peerTarget?: { peerId: string; label: string };
  status: string | null;
  state: string | null;
  questionId: string | null;
  preview: string | null;
  /** delegation-continuation-stall-v1: who resumed / stopped a paused continuation (State items); null otherwise. */
  decidedBy: ContinuationActor | null;
}

/** cutex `decidedBy` of a continuation decision: the owner or an agent (the project's Director). */
export type ContinuationActor = { kind: "owner" } | { kind: "agent"; sessionId: string };

export function continuationActor(value: unknown): ContinuationActor | null {
  const v = value && typeof value === "object" ? value as Record<string, unknown> : null;
  if (v?.kind === "owner") return { kind: "owner" };
  return v?.kind === "agent" && typeof v.sessionId === "string" && v.sessionId ? { kind: "agent", sessionId: v.sessionId } : null;
}

/** A State item's continuation code (`state` is the delivery's reason: continuationPaused@rev → continuationPaused). */
export const CONTINUATION_RESULT_STATES = ["continuationPaused", "continuationApproved", "continuationMigrated", "continuationExpired"] as const;
export type ContinuationResultState = (typeof CONTINUATION_RESULT_STATES)[number];
export function continuationResultState(item: Pick<DelegationResultItem, "kind" | "state" | "notice">): ContinuationResultState | null {
  return item.kind === "state" && !item.notice && (CONTINUATION_RESULT_STATES as readonly string[]).includes(item.state ?? "") ? item.state as ContinuationResultState : null;
}

export function delegationResultItems(message: ExternalMessage): DelegationResultItem[] {
  if (message.schema !== "cutex.delegation-results.v1") return [];
  const items = Array.isArray(message.data.items) ? message.data.items : [];
  // r295: one notice (askId, ref) once per batch; a failure and the closure after it are distinct refs and both stay.
  const seen = new Set<string>();
  return items.flatMap((x): DelegationResultItem[] => {
    const i = obj(x);
    const askId = i ? str(i.askId) : null;
    if (!i || !askId) return [];
    const kind = i.kind === "question" || i.kind === "state" ? i.kind : "answer";
    const target = obj(i.target);
    const receipt = asCrossHost(i.crossHost);
    const peerTarget = receipt?.direction === "outbound" ? { peerId: receipt.peer.instanceId, label: receipt.peer.label } : null;
    // A normal answer's closure snapshot (cutex also sends one for an accepted answer) is not an ending.
    const parsed = kind === "state" ? parseTerminalNotice(i.notice) : null;
    const notice = parsed && !isNormalAnswer(parsed) ? parsed : null;
    if (notice) {
      const once = `${askId}\u0000${notice.ref}`;
      if (seen.has(once)) return [];
      seen.add(once);
    }
    return [{ kind, askId, title: str(i.title) ?? "", targetId: str(target?.id), targetName: str(target?.name), ...(peerTarget ? { peerTarget } : {}), status: str(i.status), state: str(i.state), questionId: str(i.questionId), preview: str(i.preview), notice, decidedBy: kind === "state" ? continuationActor(i.decidedBy) : null }];
  });
}

/**
 * Handler side: the final reply of each finished turn that a delegation (ASK row) started, keyed by
 * that reply's entry id — it gets the 已回复 badge. The turn is recognised by its ASK input, not by
 * the attempt's turn id.
 */
export function handlerReplies(entries: readonly TimelineEntry[], turns: readonly TurnView[]): Map<string, DelegationAskRow> {
  const finished = new Set(turns.filter((t) => t.status !== "inProgress").map((t) => t.id));
  const askOf = new Map<string, DelegationAskRow>();
  const lastReply = new Map<string, string>();
  for (const e of entries) {
    if (!e.turnId) continue;
    if (e.kind === "received") {
      const row = delegationAskRow(e.message);
      if (row && !askOf.has(e.turnId)) askOf.set(e.turnId, row);
    } else if (e.kind === "agent") lastReply.set(e.turnId, e.id);
  }
  const out = new Map<string, DelegationAskRow>();
  for (const [turnId, row] of askOf) {
    const reply = lastReply.get(turnId);
    if (reply && finished.has(turnId)) out.set(reply, row);
  }
  return out;
}

/** The delegation the running turn handles (its ASK input), if any. */
export function activeDelegationAsk(timeline: TimelineState): DelegationAskRow | null {
  const turn = timeline.turns.find((t) => t.id === timeline.activeTurnId);
  for (const id of turn?.entryIds ?? []) {
    const e = timeline.entries.get(id);
    if (e?.kind === "received") {
      const row = delegationAskRow(e.message);
      if (row) return row;
    }
  }
  return null;
}

/** Where the `agent_delegate` card of a delegation is: its entry and turn (focusDelegation). */
export function delegateEntryOf(entries: Iterable<TimelineEntry>, askId: string): { entryId: string; turnId: string } | null {
  for (const e of entries) {
    // The card's call result may carry the short form (`ask-123456`) of the full `askId`.
    if (e.kind === "tool" && sameId(delegateCallOf(e.item)?.askId, askId)) return { entryId: e.id, turnId: e.turnId };
  }
  return null;
}

/** Handler side: the latest turn a delegation's ASK row started (focusDelegation on the target's timeline). */
export function askRowTurnOf(entries: Iterable<TimelineEntry>, askId: string): string | null {
  let turn: string | null = null;
  for (const e of entries) {
    if (e.kind === "received" && e.turnId && delegationAskRow(e.message)?.askId === askId) turn = e.turnId;
  }
  return turn;
}

/**
 * The open delegation this agent (`sessionId`, the handler) waits on after ending its turn with delegation_await
 * (hold waitingForEvent) or a yielded continuation (r290 P14 continuationWait): no turn, no lease, so the session's
 * delivery is idle. The latest one when several wait.
 */
export function awaitingDelegation(byId: Record<string, AskSummary>, sessionId: string): AskSummary | null {
  let best: AskSummary | null = null;
  for (const d of Object.values(byId)) {
    // A stop / abandon cutex accepted wins on this path too (the handler is not waiting any more).
    if (d.target !== sessionId || d.closed || stopPending(d)) continue;
    if (!openContinuationWait(d) && (d.execution !== "running" || d.hold?.reason !== "waitingForEvent")) continue;
    if (!best || Date.parse(d.updatedAt) > Date.parse(best.updatedAt)) best = d;
  }
  return best;
}

/** r295: what a terminal notice says about the record (its execution and closure), for a transcript-only row. */
function endedFrom(n: TerminalNotice): Partial<AskSummary> {
  return { ...(n.execution ? { execution: n.execution as AskExecution } : {}), ...(n.closed ? { closed: n.closed as AskClosed } : {}) };
}
