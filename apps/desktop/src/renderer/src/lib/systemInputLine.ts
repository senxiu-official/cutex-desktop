// cutex's own inputs as one line in the owner's interface language, for the 「接下来」 row (owner 2026-12-15: a pending
// 「Cutex 系统」 row read `[Project routing approval requested] {"approvalId":"routing-approval-f7332c7c35d…`).
//
// What may be read (review of d6d8de96, P1: an agent's own alarm must never read as an owner decision):
// - `details.notice` on the ledger record (r336 contract: `{kind, code, …fields}`, made by cutex from a verified record
//   only): every kind below, whatever the sender.
// - Without it, text only from a source an agent cannot write: cutex's approvals service (ledger `sender.kind=approval`;
//   in the timeline, a Cutex Alarm message whose id carries the approvals prefix, which cutex keeps for owner
//   `cutex.approvals`) and the job service. An old PA alarm frame can get a generic display label only.
// - A whole body is parsed strictly (a broken review, an unknown tail: null). cutex's 80-character preview (cut with no
//   mark) gives only what its head settles: the kind, and approved / declined.
// Null: shown as written. Pure (tested).
import { maintenanceDelay, operationNotice, OPERATION_NOTICE_SCHEMA, QUOTA_NOTICE_SCHEMA, quotaNotice, safetyGrant, serviceChange, SERVICE_CHANGE_SOURCE, systemEventTip, systemJson } from "@cutex-desktop/cutex-client/systemEvents";
import type { MessageKey } from "../i18n";
import { legacyPeerLine, legacyPeerNotice, projectedPeerNotice, peerNoticeLine } from "./peerNotice";
import { firstSentence, ownerAlarmText, routingApprovalAlarm, routingApprovalFromFields, type RoutingApprovalAlarm } from "./alarmText";
import { identityLine, parseIdentity } from "./agentIdentity";
import { operationNoticeTexts, quotaNoticeTexts, safetyGrantTexts, systemTipSummary } from "./systemNoticeTexts";
import { serviceNoticeTexts, type ServiceNoticeContext } from "./serviceNoticeTexts";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** cutex's approvals notices (routing reviews, decisions, one-time grants): message ids only owner `cutex.approvals` may use (agent_bus/alarms.rs). */
export const APPROVAL_MESSAGE_PREFIX = "alarm-approval-";

/** Whose text it is, as cutex identified it: its approvals service, its job service, its identity event, its services
 *  (`cutex-services`: SERVICE_CHANGED), another cutex system sender (`system`: a JSON body with a `type` reads as that
 *  type, owner 2026-12-28), the Director's new-member-requests notice (`memberRequestInbox`: by the message id cutex keeps
 *  for it, never by its text), or anything else (null). */
export type SystemInputTrust = "approval" | "job" | "identity" | "service" | "system" | "alarm" | "memberRequestInbox" | null;

/** cutex's agent identity events (memory/identity_note.rs): message ids cutex allocates itself. */
export const IDENTITY_MESSAGE_PREFIX = "agent-identity-";

export interface SystemInput {
  /** The whole body (Agent Bus) or cutex's ledger preview. */
  text: string;
  /** `text` is the whole body (not the 80-character preview). */
  complete: boolean;
  /** The ledger record's `details.notice` (r336), else null. */
  notice: Readonly<Record<string, unknown>> | null;
  trust: SystemInputTrust;
}

export interface SystemInputContext {
  t: T;
  /** A session id as this host names it (the sidebar), else the id. */
  nameOf(id: string): string;
  /** A unix time as the chat labels it (「05:23」, 「昨天 05:23」). */
  labelAt(unixSeconds: number): string;
  now: number;
}

const ROUTING_MARKER = "[Project routing approval requested]";
const SAFETY_MARKERS = ["[safety_grant_once]", "主人已批准一次："];

// ── Approval decisions (management/v2/approvals.rs decision_notice) ──────────────────────────────────────────────────

/** An owner approval decision. From a preview, only `approved` is known. */
export interface ApprovalDecision { approved: boolean; approvalId: string | null; summary: string | null; note: string | null }

const DECISION_HEAD = /^\[cutex approvals\] The owner (approved|denied) (\S+) \(/;
const APPROVED_TAILS = ["). Retry the same tool call now with the same arguments; it proceeds once. The approval lapses after 24 h.",
  "). Retry the same tool call now with the same arguments and the same action_id; it proceeds once. The approval lapses after 24 h."];
const DENIED_TAIL = " Do not retry the same call; choose another way or ask the owner.";
const NOTE_JOIN = "). Owner's note: ";

/**
 * A whole decision notice, read only when cutex's fixed sentences frame it exactly; else null. The summary (≤300
 * characters) is the requested action, which an agent may word: when the denial's note marker appears more than once
 * the split is not certain, so only the decision is kept.
 */
export function approvalDecision(text: string): ApprovalDecision | null {
  const body = ownerAlarmText(text).trim();
  const head = DECISION_HEAD.exec(body);
  if (!head) return null;
  const approved = head[1] === "approved";
  const rest = body.slice(head[0].length);
  if (approved) {
    const tail = APPROVED_TAILS.find((s) => rest.endsWith(s));
    return tail ? { approved, approvalId: head[2]!, summary: rest.slice(0, -tail.length).trim(), note: null } : null;
  }
  if (!rest.endsWith(DENIED_TAIL)) return null;
  const middle = rest.slice(0, -DENIED_TAIL.length);
  const at = middle.indexOf(NOTE_JOIN);
  if (at < 0) return middle.endsWith(").") ? { approved, approvalId: head[2]!, summary: middle.slice(0, -2).trim(), note: null } : null;
  // Not certain: the marker twice, or once with the text still ending `).` — a summary holding the marker with no note
  // reads the same as a shorter summary with a note ending `).` (second review of 3334a28d).
  if (middle.indexOf(NOTE_JOIN, at + 1) >= 0 || middle.endsWith(").")) return { approved, approvalId: head[2]!, summary: null, note: null };
  return { approved, approvalId: head[2]!, summary: middle.slice(0, at).trim(), note: middle.slice(at + NOTE_JOIN.length).trim() || null };
}

/** From cutex's preview: only the decision its head states. */
function previewDecision(text: string): ApprovalDecision | null {
  const m = /^\[cutex approvals\] The owner (approved|denied) /.exec(text.trim());
  return m ? { approved: m[1] === "approved", approvalId: null, summary: null, note: null } : null;
}

/** From its fields (`details.notice` / cutex.alarm.v1 view, kind approvalDecision). */
export function approvalDecisionFromFields(data: Readonly<Record<string, unknown>> | null | undefined): ApprovalDecision | null {
  if (!data || (data.state !== "approved" && data.state !== "denied")) return null;
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return { approved: data.state === "approved", approvalId: s(data.approvalId), summary: s(data.summary), note: s(data.note) };
}

/** 「审批结果 · 主人已批准 · 保持服务 web 运行」 (with the owner's note after a denial). */
export function approvalDecisionLine(t: T, d: ApprovalDecision): string {
  return [t("approvalNotice.kind"), t(d.approved ? "approvalNotice.approved" : "approvalNotice.denied"), d.summary, d.note ? t("approvalNotice.note", { note: d.note }) : null].filter(Boolean).join(" · ");
}

// ── Lines ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

function routingLine(t: T, ctx: SystemInputContext, alarm: RoutingApprovalAlarm): string {
  const summary = firstSentence(alarm.briefPreview);
  return [t("delegation.routing.title"), `${ctx.nameOf(alarm.requester.id)} → ${ctx.nameOf(alarm.target.id)}`, summary ? t("alarm.routing.quote", { text: summary }) : null].filter(Boolean).join(" · ");
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export function isPaRequestNotice(notice: SystemInput["notice"]): boolean {
  return (notice?.kind === "paRequest" && notice.code === "personal_assistant_request")
    || (notice?.kind === "paRequestUpdate" && notice.code === "personal_assistant_request_update");
}

/** Old hosts have either the frame's first line or its start plus the JSON header. No fields come from it. */
export function legacyPaRequestLine(t: T, text: string, complete: boolean): string | null {
  const peer = legacyPeerNotice(text);
  if (peer) return legacyPeerLine(t, peer);
  const frame = /^Personal Assistant request( update)? v1(?:(\r?\n| )\{"requestId":|$)/.exec(text);
  if (!frame || (complete && (!frame[2] || frame[2] === " "))) return null;
  return t(frame[1] ? "systemNotice.paRequestUpdate" : "systemNotice.paRequest");
}

function paUpdateAction(update: unknown): MessageKey | null {
  if (!update || typeof update !== "object") return null;
  const fields = update as Record<string, unknown>;
  switch (fields.kind) {
    case "withdrawal":
      return fields.stopOutcome === "partiallyOccurred" ? "personal-assistants.notice.update.partiallyOccurred" : "personal-assistants.notice.state.cancelled";
    case "directorChanged":
      return "personal-assistants.notice.update.directorChanged";
    case "response":
      switch (fields.response) {
        case "accept": return "personal-assistants.notice.update.accept";
        case "clarify": return "personal-assistants.notice.update.clarify";
        case "decline": return "personal-assistants.notice.update.decline";
        case "progress": return "personal-assistants.notice.update.progress";
        case "report": return "personal-assistants.notice.update.report";
      }
  }
  return null;
}

/** The line for a `details.notice`, or null (an unknown kind: shown as written). */
function noticeLine(notice: Readonly<Record<string, unknown>>, text: string, ctx: SystemInputContext): string | null {
  const { t } = ctx;
  const peer = projectedPeerNotice(notice);
  if (peer) return peerNoticeLine(t, peer);
  if (isPaRequestNotice(notice)) {
    const request = notice.kind === "paRequest";
    const action = request ? (notice.stopRequested === true ? "personal-assistants.notice.state.stopping" : null) : paUpdateAction(notice.update);
    return [t(request ? "systemNotice.paRequest" : "systemNotice.paRequestUpdate"),
      action ? t(action) : null, str(notice.projectName), str(notice.title)].filter(Boolean).join(" · ");
  }
  const alarmView = { schema: "cutex.alarm.v1", data: notice };
  switch (notice.kind) {
    case "routingApprovalRequest": {
      const alarm = routingApprovalFromFields(notice);
      return alarm ? routingLine(t, ctx, alarm) : t("delegation.routing.title");
    }
    case "approvalDecision": {
      const d = approvalDecisionFromFields(notice);
      return d ? approvalDecisionLine(t, d) : null;
    }
    case "safetyGrant": {
      const grant = safetyGrant("", alarmView);
      return grant ? safetyGrantTexts(t, grant).summary : t("safetyGrant.kind");
    }
    case "schedule": {
      const tip = systemEventTip(text, "alarm", alarmView);
      return tip ? systemTipSummary(t, tip, ctx.labelAt) : t("systemTip.schedule");
    }
    case "profileQuota": {
      const quota = quotaNotice({ text: "", view: { schema: QUOTA_NOTICE_SCHEMA, data: notice } });
      return quota ? quotaNoticeTexts(t, quota, ctx.now).summary : t("quotaNotice.kind");
    }
    case "operationChanged": {
      const op = operationNotice({ schema: OPERATION_NOTICE_SCHEMA, data: notice });
      return op ? operationNoticeTexts(t, op).summary : t("operation.kind");
    }
    case "paBrief": {
      const at = str(notice.scheduledAt);
      const due = at ? Date.parse(at) / 1000 : NaN;
      return [t("systemNotice.paBrief"), Number.isFinite(due) ? t("systemTip.due", { time: ctx.labelAt(due) }) : null].filter(Boolean).join(" · ");
    }
    case "runtimeGate": {
      const from = str(notice.sourceId), to = str(notice.targetId);
      return [t("systemNotice.runtimeGate"), from && to ? `${ctx.nameOf(from)} → ${ctx.nameOf(to)}` : null].filter(Boolean).join(" · ");
    }
    case "claudeTask":
      return [t("systemNotice.claudeTask"), str(notice.description)?.split("\n")[0]].filter(Boolean).join(" · ");
    case "overlength":
      return [t("systemNotice.overlength"), str(notice.what), str(notice.documentId)].filter(Boolean).join(" · ");
    case "agentIdentity": {
      const { kind: _kind, code: _code, ...fields } = notice;
      const id = parseIdentity(`Current Cutex agent identity\n${JSON.stringify(fields)}`);
      return id ? identityLine(t, id) : t("agentIdentity.kind");
    }
  }
  return null;
}

/** Text from cutex's approvals service (no fields): strictly from a whole body, the kind (and decision) from a preview. */
function approvalLine(text: string, complete: boolean, ctx: SystemInputContext): string | null {
  const { t } = ctx;
  const body = ownerAlarmText(text).trim();
  if (complete) {
    const routing = routingApprovalAlarm(body);
    if (routing) return routingLine(t, ctx, routing);
    const decision = approvalDecision(body);
    if (decision) return approvalDecisionLine(t, decision);
    const grant = safetyGrant(body);
    return grant ? safetyGrantTexts(t, grant).summary : null;
  }
  if (body.startsWith(ROUTING_MARKER)) return t("delegation.routing.title");
  const decision = previewDecision(body);
  if (decision) return approvalDecisionLine(t, decision);
  return SAFETY_MARKERS.some((m) => body.startsWith(m)) ? t("safetyGrant.kind") : null;
}

function serviceContext(ctx: SystemInputContext): ServiceNoticeContext {
  return { nameOf: ctx.nameOf, labelAt: (iso) => { const at = Date.parse(iso); return Number.isFinite(at) ? ctx.labelAt(at / 1000) : null; } };
}

/** A cutex system body that is JSON with a `type` this desktop does not read: 「系统消息 · TYPE」, never the JSON itself. */
function typedLine(t: T, text: string): string | null {
  const typed = systemJson(text);
  return typed ? t("systemTip.typed", { type: typed.type }) : null;
}

function line(input: SystemInput, text: string, ctx: SystemInputContext): string | null {
  if (input.notice) return noticeLine(input.notice, text, ctx);
  if (input.trust === "memberRequestInbox") return `${ctx.t("memberRequestInbox.kind")} · ${ctx.t("memberRequestInbox.pending")}`;
  if (input.trust === "alarm") return legacyPaRequestLine(ctx.t, text, input.complete);
  if (input.trust === "service") {
    const notice = input.complete ? serviceChange({ text, sourceId: SERVICE_CHANGE_SOURCE }) : null;
    // cutex's 80-character preview cuts the JSON: only the kind (this sender sends nothing else).
    return notice ? serviceNoticeTexts(ctx.t, serviceContext(ctx), notice).summary : input.complete ? typedLine(ctx.t, text) : ctx.t("serviceNotice.kind");
  }
  if (input.trust === "system") return input.complete ? typedLine(ctx.t, text) : null;
  if (input.trust === "approval") return approvalLine(text, input.complete, ctx);
  // cutex's identity event (lib/agentIdentity): who the agent is now from a whole body (a row has no earlier one to
  // compare with); only the kind from cutex's preview.
  if (input.trust === "identity") {
    const id = input.complete ? parseIdentity(text) : null;
    return id ? identityLine(ctx.t, id) : text.trimStart().startsWith("Current Cutex agent identity") ? ctx.t("agentIdentity.kind") : null;
  }
  if (input.trust === "job") {
    const tip = systemEventTip(text, "job");
    return tip?.kind === "job" ? systemTipSummary(ctx.t, tip, ctx.labelAt) : null;
  }
  return null;
}

/** The one line for a cutex system input, or null (shown as written). */
export function systemInputLine(input: SystemInput, ctx: SystemInputContext): string | null {
  const delay = maintenanceDelay(input.text);
  const said = line(input, delay ? delay.rest : input.text, ctx);
  if (!delay || !said) return said;
  return `${said} · ${ctx.t("systemTip.maintenanceDelayed", { n: delay.minutes })}`;
}

/**
 * The text a row's full-text view shows for a cutex system input it read (owner 2026-12-28: the hover showed the raw JSON):
 * a service notice's details change by change, or an unread typed body pretty-printed. Null: the row's usual full text.
 */
export function systemInputDetails(input: SystemInput, ctx: SystemInputContext): string | null {
  // The queue has a summary only. Any full PA message belongs to its history card.
  if (projectedPeerNotice(input.notice) || isPaRequestNotice(input.notice) || (input.trust === "alarm" && !input.notice)) return systemInputLine(input, ctx);
  if (!input.complete || (input.trust !== "service" && input.trust !== "system")) return null;
  const notice = input.trust === "service" ? serviceChange({ text: input.text, sourceId: SERVICE_CHANGE_SOURCE }) : null;
  if (notice) return serviceNoticeTexts(ctx.t, serviceContext(ctx), notice).details;
  const typed = systemJson(input.text);
  return typed ? `${ctx.t("systemTip.typed", { type: typed.type })}\n\n${JSON.stringify(typed.payload, null, 2)}` : null;
}

/** The record's `details.notice` when it is an object with a kind (r336), else null. */
export function ledgerNotice(details: unknown): Readonly<Record<string, unknown>> | null {
  const notice = details && typeof details === "object" ? (details as Record<string, unknown>).notice : null;
  return notice && typeof notice === "object" && !Array.isArray(notice) && typeof (notice as Record<string, unknown>).kind === "string" ? (notice as Record<string, unknown>) : null;
}
