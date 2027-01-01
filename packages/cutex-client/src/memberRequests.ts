// 成员请示 (cutex `project-member-requests`, owner 2026-12-14; contract .claude/reports/member-requests-contract-20261214.md):
// members — the operator included — ask their project's Director with `project_request` instead of delegating to it. The
// owner reads them (GET /v2/projects/{projectId}/member-requests) and turns the trial on / off per project (PATCH …/settings).
// A Director's reply reaches the member as a Cutex Alarm whose authenticated view (cutex.alarm.v1, kind
// projectMemberRequestReply, code project_member_request_reply; cutex de08fd23) carries its fields; the delivered English
// text stays the original. Read here for the desktop and the phone alike; unknown states / kinds keep their raw code. A
// notice without the fields (older host, frozen or historical notice) reads as an ordinary system input.
import type { SystemEventView } from "./systemEvents";

export const MEMBER_REQUESTS_FEATURE = "project-member-requests";
export const MEMBER_REQUEST_CHANGED_EVENT = "cutex/projectMemberRequest/changed";
/** Each page of the list holds at most this many (the host's limit). */
export const MEMBER_REQUESTS_PAGE_MAX = 50;

export const MEMBER_REQUEST_KINDS = ["decision", "staffing", "assistance"] as const;
export const MEMBER_REQUEST_STATES = ["pending", "needsDetails", "coordinating", "answered", "declined", "withdrawn"] as const;
export type MemberRequestKind = (typeof MEMBER_REQUEST_KINDS)[number];
export type MemberRequestState = (typeof MEMBER_REQUEST_STATES)[number];
/** Still open (waiting for the Director, for details, or being coordinated). */
export const OPEN_MEMBER_REQUEST_STATES: readonly string[] = ["pending", "needsDetails", "coordinating"];

export interface MemberRequestSettings {
  enabled: boolean;
  revision: number;
}

export interface MemberRequestResponse {
  text: string;
  directorSessionId: string;
  directorEpoch: number;
  revision: number;
  at: string;
}

export interface MemberRequest {
  requestId: string;
  projectId: string;
  requesterSessionId: string;
  /** decision / staffing / assistance, or a newer host's code as sent. */
  kind: string;
  text: string;
  /** What the member added later (project_request supplement), in the order sent; each puts the request back to pending. */
  supplements: string[];
  delegationId: string | null;
  /** One of MEMBER_REQUEST_STATES, or a newer host's code as sent. */
  state: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  /** The Director's latest reply. */
  response: MemberRequestResponse | null;
  /** Earlier replies (a clarify / coordinate before the answer), oldest first. */
  replies: MemberRequestResponse[];
}

export interface MemberRequestPage {
  projectId: string;
  settings: MemberRequestSettings;
  director: { sessionId: string; epoch: number } | null;
  items: MemberRequest[];
  nextCursor: string | null;
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

export function readMemberRequestSettings(v: unknown): MemberRequestSettings | null {
  const o = obj(v);
  const revision = int(o?.revision);
  return o && typeof o.enabled === "boolean" && revision !== null ? { enabled: o.enabled, revision } : null;
}

function readResponse(v: unknown): MemberRequestResponse | null {
  const o = obj(v);
  if (!o) return null;
  const text = str(o.text), directorSessionId = str(o.directorSessionId), at = str(o.at);
  const directorEpoch = int(o.directorEpoch), revision = int(o.revision);
  return text !== null && directorSessionId && at && directorEpoch !== null && revision !== null ? { text, directorSessionId, directorEpoch, revision, at } : null;
}

export function readMemberRequest(v: unknown): MemberRequest | null {
  const o = obj(v);
  if (!o) return null;
  const requestId = str(o.requestId), projectId = str(o.projectId), requesterSessionId = str(o.requesterSessionId);
  const kind = str(o.kind), text = str(o.text), state = str(o.state), createdAt = str(o.createdAt), updatedAt = str(o.updatedAt);
  const revision = int(o.revision);
  if (!requestId || !projectId || !requesterSessionId || !kind || text === null || !state || !createdAt || !updatedAt || revision === null) return null;
  return {
    requestId, projectId, requesterSessionId, kind, text, state, revision, createdAt, updatedAt,
    supplements: Array.isArray(o.supplements) ? o.supplements.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [],
    delegationId: str(o.delegationId) || null,
    response: o.response == null ? null : readResponse(o.response),
    replies: Array.isArray(o.replies) ? o.replies.map(readResponse).filter((r): r is MemberRequestResponse => !!r) : [],
  };
}

/** The list reply; null when it is not one (a record that does not read is left out, not the page). */
export function readMemberRequestPage(v: unknown): MemberRequestPage | null {
  const o = obj(v);
  const settings = readMemberRequestSettings(o?.settings);
  if (!o || !settings || typeof o.projectId !== "string" || !Array.isArray(o.items)) return null;
  const d = obj(o.director);
  const epoch = int(d?.epoch);
  return {
    projectId: o.projectId,
    settings,
    director: d && typeof d.sessionId === "string" && epoch !== null ? { sessionId: d.sessionId, epoch } : null,
    items: o.items.map(readMemberRequest).filter((r): r is MemberRequest => !!r),
    nextCursor: str(o.nextCursor) || null,
  };
}

/** The settings write's reply: `{settings}`. */
export const readMemberRequestSettingsReply = (v: unknown): MemberRequestSettings | null => readMemberRequestSettings(obj(v)?.settings);

// ── The reply notice a member receives ──

export interface MemberRequestReply {
  requestId: string;
  /** The request's state after the reply (answered / declined / needsDetails / coordinating, or a newer code). */
  state: string;
  revision: number;
  directorSessionId: string;
  directorEpoch: number;
  /** The Director's words, as written (author text: never translated). */
  text: string;
  /** When the Director replied (RFC 3339), when given. */
  at: string | null;
}

const posInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

/** cutex's alarm sender: the event's `source` and the view's `sourceName` (cutex ALARM_SYSTEM_SENDER). */
export const MEMBER_REQUEST_REPLY_SENDER = "Cutex Alarm";

/** Where an event came from, as its body says (`source.kind` / `source.id`, `type`). */
export interface MemberRequestReplySource {
  sourceKind: string | null | undefined;
  sourceId: string | null | undefined;
  eventType: string | null | undefined;
}

/**
 * The Director's 「new member requests」 notice (cutex member_requests/director_notice.rs): a Cutex Alarm whose Agent Bus
 * message id carries this prefix. cutex allocates it for that notice only and refuses it on any other alarm
 * (agent_bus/alarms.rs), the way it keeps `alarm-approval-` for its approvals. The notice has no view (its saved data is
 * the Director's seat, not shown). Its fixed lines are read for the listed requests (readMemberRequestInbox) once the id
 * says what it is; the text itself stays behind 显示原文.
 */
export const MEMBER_REQUEST_INBOX_PREFIX = "alarm-project-request-";

/** The Director's new-requests notice, from its message id and the event's source; never from the text. */
export function isMemberRequestInbox(busId: string | null | undefined, source: MemberRequestReplySource): boolean {
  return source.sourceKind === "service" && source.sourceId === MEMBER_REQUEST_REPLY_SENDER && source.eventType?.toLowerCase() === "alarm"
    && typeof busId === "string" && busId.startsWith(MEMBER_REQUEST_INBOX_PREFIX) && busId.length > MEMBER_REQUEST_INBOX_PREFIX.length;
}

/**
 * A Director's reply to a member's request, from its fields only: the cutex.alarm.v1 view cutex attaches to its own
 * authenticated alarm (never an agent's message, never the text). Every fact must agree — a `service` source named
 * Cutex Alarm, an `alarm` event, the view's sourceName — or it is not read as one. Null for anything else, or when a
 * field is missing.
 */
export function memberRequestReply(view: SystemEventView | null, source: MemberRequestReplySource): MemberRequestReply | null {
  if (source.sourceKind !== "service" || source.sourceId !== MEMBER_REQUEST_REPLY_SENDER || source.eventType?.toLowerCase() !== "alarm") return null;
  const data = view?.schema === "cutex.alarm.v1" ? view.data : null;
  if (!data || data.kind !== "projectMemberRequestReply" || data.code !== "project_member_request_reply" || data.sourceName !== MEMBER_REQUEST_REPLY_SENDER) return null;
  const requestId = str(data.requestId);
  const state = str(data.state);
  const directorSessionId = str(data.directorSessionId);
  const revision = posInt(data.revision);
  const directorEpoch = posInt(data.directorEpoch);
  if (!requestId || !state || !directorSessionId || revision === null || directorEpoch === null || typeof data.text !== "string") return null;
  return { requestId, state, revision, directorSessionId, directorEpoch, text: data.text, at: str(data.at) || null };
}

/** One request the Director's new-requests notice lists (cutex member_requests/director_notice.rs, up to 12). */
export interface MemberRequestInboxItem {
  requestId: string;
  /** The requester's name as cutex wrote it (its roster name, else the session id). */
  name: string;
  kind: string;
  revision: number;
  /** The member's own words (untrusted, ≤150 characters, whitespace folded). */
  summary: string;
}

export interface MemberRequestInbox {
  project: string | null;
  /** How many requests the notice is about (more than it lists past 12). */
  count: number | null;
  items: MemberRequestInboxItem[];
}

const INBOX_HEAD = /^Project member requests in (.+) \((\d+)\)\.$/;
const INBOX_LINE = /^- (.+) · (\S+) · (prq-[0-9A-Za-z-]+) · revision (\d+) — member summary: (".*")$/;

/**
 * The requests a Director's new-requests notice lists, from cutex's fixed lines — read only once the message is known to
 * be that notice by its reserved id (isMemberRequestInbox), like the approvals notices. Null when no line reads as one
 * (a newer wording): the row then stays the plain summary with the text behind 显示原文.
 */
export function readMemberRequestInbox(text: string): MemberRequestInbox | null {
  let project: string | null = null, count: number | null = null;
  const items: MemberRequestInboxItem[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const head = INBOX_HEAD.exec(line);
    if (head) { project = head[1]!; count = Number(head[2]); continue; }
    const m = INBOX_LINE.exec(line);
    if (!m) continue;
    let summary: unknown;
    try { summary = JSON.parse(m[5]!); } catch { continue; }
    if (typeof summary !== "string") continue;
    items.push({ name: m[1]!, kind: m[2]!, requestId: m[3]!, revision: Number(m[4]), summary });
  }
  return items.length ? { project, count, items } : null;
}
