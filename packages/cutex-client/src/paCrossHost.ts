// r308 personal-assistants-cross-host-scope-v1 (cutex feature/pa-crosshost-r307 1392d887; desktop contract
// pa-crosshost-desktop-contract.md): an assistant's rules may select projects on directly paired hosts of the same owner.
// The home keeps one projection per destination; each destination acknowledges a revision. This module reads what the
// owner's desk shows: per source host its projects with the role the rules want (desiredRole) and the role that host
// last acknowledged (acknowledgedRole, null until it acknowledges the current revision), paged per host; and the remote
// request cards (pending deliveries) of the owner overview. Routes, owner only:
//   GET /v2/personal-assistants/overview?assistantId=…  → remoteSources, remoteAwaitingOwner, remoteInProgress
//   GET /v2/personal-assistants/{id}/remote-projects?instanceId&cursor&limit → one source row
//   POST /v2/personal-assistants/cross-host/request-decision → the owner's decision on a remote request awaiting them
//        (from the home host: destinationInstanceId routes it; the home forwards it with its peer proof)
//   POST /v2/personal-assistants/cross-host/expired-decision → send again / drop a delivery older than 24 h
import { PA_PATH, paId, type PaProjectRef } from "./personalAssistants";
import type { PaRole } from "./personalAssistantsPhase1";

export const PA_CROSS_HOST_SCOPE_FEATURE = "personal-assistants-cross-host-scope-v1";
export const PA_REMOTE_PROJECTS_PAGE_MAX = 100;

export interface PaRemoteProject {
  projectRef: PaProjectRef;
  /** From the home's cached catalog (null: never seen by name). */
  name: string | null;
  desiredRole: PaRole;
  /** What the host acknowledged for the current projection; null while it has not (pending / offline). */
  acknowledgedRole: PaRole | null;
}
export interface PaRemoteSource {
  instanceId: string;
  /** cutex's peer status: "online" | "unreachable" | "pending" | "identityChanged" | … (unknown values kept). */
  status: string;
  desiredRevision: number;
  /** The projection revision the host acknowledged (0: never). */
  appliedRevision: number;
  ruleRevision: number;
  pairEpoch: string | null;
  /** The last complete catalog observation of that host (ISO time). */
  catalogObservedAt: string | null;
  totalProjects: number;
  projects: PaRemoteProject[];
  nextCursor: string | null;
}
/** `unavailable`: cutex could not read its sources (an incomplete view, not an empty one). */
export type PaRemoteSources = { unavailable: true } | { unavailable: false; sources: PaRemoteSource[] };

/** Home delivery and destination receipt states of a remote request card (unknown values kept as is). */
export const PA_REMOTE_DELIVERY_STATES = ["pendingDelivery", "reconciling", "expiredNeedsOwner", "directorChanged", "grantReplaced", "cancelled",
  "awaitingOwner", "pendingDispatch", "queued", "accepted", "clarification", "declined", "completed"] as const;
export interface PaRemoteCard {
  actionId: string;
  assistantId: string;
  projectRef: PaProjectRef;
  director: { sessionId: string | null; epoch: number };
  savedAtMs: number;
  checkedAtMs: number | null;
  epoch: string;
  scopeRevision: number;
  /** The destination host is online now (offline cards keep their last state and check time). */
  online: boolean;
  state: string;
  /** The destination request once admitted (offline: only id, state and revision). */
  receipt: { requestId: string | null; state: string | null; revision: number | null } | null;
  /** An unadmitted revision older than 24 h waiting for the owner (the draft's outcome only while online). */
  pendingRevision: { actionId: string; savedAtMs: number; director: { sessionId: string | null; epoch: number } | null; outcome: string | null } | null;
  outcome: string | null;
}
export interface PaRemoteCardPage { items: PaRemoteCard[]; nextCursor: number | null }
export interface PaRemoteOverview {
  /** null: cutex sent none (no projection yet, or an older host). */
  sources: PaRemoteSources | null;
  awaitingOwner: PaRemoteCardPage;
  inProgress: PaRemoteCardPage;
}
/** The owner's decision on a remote request awaiting them (cutex OwnerDecision; every field is bound by the destination). */
export interface PaRemoteRequestDecision {
  destinationInstanceId: string;
  homeInstanceId: string;
  assistantId: string;
  epoch: string;
  scopeRevision: number;
  projectId: string;
  requestId: string;
  expectedRevision: number;
  director: { sessionId: string | null; epoch: number };
  /** Kept with the whole body across retries (cutex replays the same reply; a different body: action_conflict). */
  actionId: string;
  approve: boolean;
}
export interface PaRemoteRequestDecisionReply { requestId: string; state: string; revision: number }
/** Send again (`send`) or drop a delivery that waited 24 h; `expectedCheckMs` is the card's checkedAtMs. */
export interface PaRemoteExpiredDecision { assistantId: string; actionId: string; decisionId: string; expectedCheckMs: number; send: boolean }
export interface PaRemoteExpiredDecisionReply { assistantId: string; actionId: string; state: string }
export interface PaRemoteOverviewQuery { assistantId?: string; remoteOwnerCursor?: number | null; remoteInProgressCursor?: number | null }
export interface PaRemoteProjectsQuery { instanceId: string; cursor?: string | null; limit?: number }

const bad = (): never => { throw new Error("invalid Personal Assistant cross-host contract"); };
const obj = (v: unknown): Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : bad();
const text = (v: unknown, max: number): string => typeof v === "string" && v.trim() && v.length <= max ? v : bad();
const optText = (v: unknown, max: number): string | null => v == null ? null : text(v, max);
const count = (v: unknown): number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : bad();
const optCount = (v: unknown): number | null => v == null ? null : count(v);
const list = (v: unknown, max: number): unknown[] => Array.isArray(v) && v.length <= max ? v : bad();
const role = (v: unknown): PaRole => v === "observe" || v === "coordinate" || v === "confirmForYou" ? v : bad();
const seat = (v: unknown) => { const d = obj(v); return { sessionId: optText(d.sessionId, 200), epoch: count(d.epoch) }; };
const ref = (v: unknown): PaProjectRef => { const r = obj(v); return { instanceId: text(r.instanceId, 100), projectId: text(r.projectId, 256) }; };

export function readPaRemoteSource(v: unknown): PaRemoteSource {
  const r = obj(v);
  return {
    instanceId: text(r.instanceId, 100), status: text(r.status, 64), desiredRevision: count(r.desiredRevision), appliedRevision: count(r.appliedRevision),
    ruleRevision: count(r.ruleRevision), pairEpoch: optText(r.pairEpoch, 200), catalogObservedAt: optText(r.catalogObservedAt, 64),
    totalProjects: count(r.totalProjects),
    projects: list(r.projects, PA_REMOTE_PROJECTS_PAGE_MAX).map((x) => {
      const p = obj(x);
      return { projectRef: ref(p.projectRef), name: optText(p.name, 500), desiredRole: role(p.desiredRole), acknowledgedRole: p.acknowledgedRole == null ? null : role(p.acknowledgedRole) };
    }),
    nextCursor: optText(r.nextCursor, 160),
  };
}
function sources(v: unknown): PaRemoteSources | null {
  if (v === undefined || v === null) return null;
  const rows = list(v, 256);
  // cutex answers a failed read with [{status:"unavailable"}].
  if (rows.some((x) => obj(x).instanceId === undefined && obj(x).status === "unavailable")) return { unavailable: true };
  return { unavailable: false, sources: rows.map(readPaRemoteSource) };
}
function card(v: unknown): PaRemoteCard {
  const c = obj(v);
  const receipt = c.receipt == null ? null : obj(c.receipt);
  const pending = c.pendingRevision == null ? null : obj(c.pendingRevision);
  return {
    actionId: text(c.actionId, 200), assistantId: paId(c.assistantId), projectRef: ref(c.projectRef),
    director: seat(c.director), savedAtMs: count(c.savedAtMs), checkedAtMs: optCount(c.checkedAtMs),
    epoch: text(c.epoch, 200), scopeRevision: count(c.scopeRevision), online: c.online === true, state: text(c.state, 64),
    receipt: receipt && {
      requestId: typeof receipt.requestId === "string" && receipt.requestId ? receipt.requestId : typeof receipt.id === "string" && receipt.id ? receipt.id : null,
      state: typeof receipt.state === "string" && receipt.state ? receipt.state : null,
      revision: typeof receipt.revision === "number" && Number.isSafeInteger(receipt.revision) ? receipt.revision : null,
    },
    pendingRevision: pending && {
      actionId: text(pending.actionId, 200), savedAtMs: count(pending.savedAtMs), director: pending.director == null ? null : seat(pending.director),
      outcome: pending.draft != null && typeof obj(pending.draft).outcome === "string" ? obj(pending.draft).outcome as string : null,
    },
    outcome: typeof c.outcome === "string" ? c.outcome : null,
  };
}
function cards(v: unknown): PaRemoteCardPage {
  if (v === undefined || v === null) return { items: [], nextCursor: null };
  const p = obj(v);
  return { items: list(p.items, 200).map(card), nextCursor: optCount(p.nextCursor) };
}
/** Only the remote parts of the owner overview (the rest is read elsewhere). */
export function readPaRemoteOverview(v: unknown): PaRemoteOverview {
  const r = obj(v);
  return { sources: sources(r.remoteSources), awaitingOwner: cards(r.remoteAwaitingOwner), inProgress: cards(r.remoteInProgress) };
}
export function paRemoteOverviewQuery(q: PaRemoteOverviewQuery = {}): Record<string, string> {
  const cursor = (v: number | null | undefined) => (v == null ? undefined : String(count(v)));
  const out: Record<string, string> = { limit: "20" };
  if (q.assistantId !== undefined) out.assistantId = paId(q.assistantId);
  const owner = cursor(q.remoteOwnerCursor), progress = cursor(q.remoteInProgressCursor);
  if (owner) out.remoteOwnerCursor = owner;
  if (progress) out.remoteInProgressCursor = progress;
  return out;
}
export function paRemoteProjectsQuery(q: PaRemoteProjectsQuery): Record<string, string> {
  const limit = q.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > PA_REMOTE_PROJECTS_PAGE_MAX) bad();
  return { instanceId: text(q.instanceId, 100), limit: String(limit), ...(q.cursor ? { cursor: text(q.cursor, 160) } : {}) };
}
const idText = (v: unknown) => text(v, 160);
export const PA_REMOTE_REQUEST_DECISION_PATH = `${PA_PATH}/cross-host/request-decision`;
export const PA_REMOTE_EXPIRED_DECISION_PATH = `${PA_PATH}/cross-host/expired-decision`;
/** The decision body rebuilt from known fields (cutex denies unknown ones). */
export function paRemoteRequestDecisionBody(d: PaRemoteRequestDecision): PaRemoteRequestDecision {
  const revision = typeof d.expectedRevision === "number" && Number.isSafeInteger(d.expectedRevision) && d.expectedRevision >= 0 ? d.expectedRevision : bad();
  return {
    destinationInstanceId: text(d.destinationInstanceId, 100), homeInstanceId: text(d.homeInstanceId, 100), assistantId: paId(d.assistantId),
    epoch: text(d.epoch, 200), scopeRevision: count(d.scopeRevision), projectId: text(d.projectId, 256), requestId: idText(d.requestId),
    expectedRevision: revision, director: seat(d.director), actionId: idText(d.actionId), approve: d.approve === true ? true : d.approve === false ? false : bad(),
  };
}
export function readPaRemoteRequestDecisionReply(v: unknown): PaRemoteRequestDecisionReply {
  const r = obj(v);
  return { requestId: idText(r.requestId), state: text(r.state, 64), revision: count(r.revision) };
}
export function paRemoteExpiredDecisionBody(d: PaRemoteExpiredDecision): PaRemoteExpiredDecision {
  return { assistantId: paId(d.assistantId), actionId: text(d.actionId, 200), decisionId: idText(d.decisionId), expectedCheckMs: count(d.expectedCheckMs), send: d.send === true ? true : d.send === false ? false : bad() };
}
export function readPaRemoteExpiredDecisionReply(v: unknown): PaRemoteExpiredDecisionReply {
  const r = obj(v);
  return { assistantId: paId(r.assistantId), actionId: text(r.actionId, 200), state: text(r.state, 64) };
}
export const paRemoteProjectsPath = (id: string) => `${PA_PATH}/${encodeURIComponent(paId(id))}/remote-projects`;
