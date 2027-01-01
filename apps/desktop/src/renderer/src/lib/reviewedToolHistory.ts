import { readUltrafastReceipt, type UltrafastReceipt } from "@cutex-desktop/cutex-client/profileScope";
import { record, toolArgs } from "@cutex-desktop/cutex-client/toolRows";
import type { MessageKey } from "../i18n";
import { safeActionCode } from "./actionFailure";
import { runtimeFailure, type PaRuntimeResult, type RuntimeItem } from "./paRuntimeResult";
import { parseIdRef, sameId } from "./shortIds";

type Fields = Record<string, unknown>;

export interface ReviewedToolHistory extends PaRuntimeResult {
  title: MessageKey;
  notes?: readonly { key: MessageKey; values?: Record<string, number> }[];
  target?: string | null;
  targetName?: string;
  successor?: string | null;
  name?: string | null;
  ultrafast?: UltrafastReceipt | null;
}

function cutexName(item: RuntimeItem): string | null {
  if (typeof item.tool !== "string") return null;
  const prefix = "mcp__cutex__";
  const from = item.type === "mcpToolCall" ? item.server
    : item.type === "dynamicToolCall" ? item.namespace : null;
  if (from === "cutex" || (from === "claude" && item.tool.startsWith(prefix))) {
    return item.tool.startsWith(prefix) ? item.tool.slice(prefix.length) : item.tool;
  }
  return null;
}

function envelope(item: RuntimeItem): Fields | null {
  return item.type === "dynamicToolCall" ? { content: item.contentItems } : record(item.result);
}

/** The Bus puts business JSON in the first block and may append name resolution notices. */
function receipt(item: RuntimeItem): Fields | null {
  if (item.truncated === true) return null;
  const raw = envelope(item);
  const structured = record(raw?.structuredContent);
  if (structured) return structured;
  const first = Array.isArray(raw?.content) ? record(raw.content[0]) : null;
  if (typeof first?.text !== "string" || first.text.length > 65_536) return null;
  try { return record(JSON.parse(first.text)); } catch { return null; }
}

function delivered(item: RuntimeItem): boolean {
  return item.status === "completed" && item.success !== false && item.error == null && envelope(item)?.isError !== true;
}

function writeCheck(item: RuntimeItem, reply: Fields): PaRuntimeResult {
  if (!delivered(item)) return runtimeFailure(reply, true);
  if (Object.keys(reply).length === 0) return { status: "completed", resultKey: "r4tool.write.clear" };
  const hook = record(reply.hookSpecificOutput);
  if (hook?.hookEventName !== "PreToolUse" || hook.permissionDecision !== "deny") return runtimeFailure(reply, true);
  const reason = hook.permissionDecisionReason;
  // The legacy hook has no typed approval fields. Recognize only the Bus's exact preamble and ID field.
  if (typeof reason === "string" && reason.length <= 2048) {
    const pending = /^This explicit file write targets another project's workspace\. Owner approval is pending \((apr-[0-9a-f]{8,64})\) in cutex\./.exec(reason);
    if (pending) return { status: "approvalRequired", approvalId: pending[1] };
    const denied = /^The owner denied this cross-project file write \((apr-[0-9a-f]{8,64})\)\./.exec(reason);
    if (denied) return { status: "approvalDenied", approvalId: denied[1] };
  }
  return { status: "unknown", resultKey: "r4tool.write.blocked" };
}

function sessionId(value: unknown): string | null {
  return typeof value === "string" && /^cutex\.(?:[a-z0-9][a-z0-9_-]{0,63}|(?:…|\.\.\.)[a-f0-9]{6,32})$/i.test(value) ? value : null;
}

function requestedAgent(value: unknown): Pick<ReviewedToolHistory, "target" | "targetName"> {
  if (typeof value !== "string") return {};
  const reference = value.trim();
  if (!reference || reference.length > 160 || /\p{Cc}/u.test(reference)) return {};
  const abbreviated = parseIdRef(reference);
  if (sessionId(reference) || (abbreviated && abbreviated.hex.length >= 6)) return { target: reference };
  return { targetName: reference };
}

function managementFailure(reply: Fields): PaRuntimeResult {
  const failure = runtimeFailure(reply, true);
  if ((failure.status !== "approvalRequired" && failure.status !== "approvalDenied") || failure.approvalId) return failure;
  // Older management envelopes carry this reference as a terminal suffix on an explicit approval refusal.
  const suffix = typeof reply.detail === "string" && reply.detail.length <= 4096
    ? /\(approval_id (apr-[0-9a-f]{8,64})\)\s*$/.exec(reply.detail)?.[1] : null;
  return { ...failure, approvalId: suffix ?? null };
}

function replacement(item: RuntimeItem, args: Fields, reply: Fields, query: boolean): Omit<ReviewedToolHistory, "title"> {
  const requested = requestedAgent(args.predecessor_cutex_session_id);
  const uncertain = { status: "unknown", ...requested } as const;
  if (typeof args.action_id === "string" && reply.action_id !== args.action_id) return uncertain;
  if (query && (reply.schema !== "cutex.tool-action-receipt.v1" || reply.ok !== true || reply.tool !== "member_replace"
    || typeof args.action_id !== "string" || !args.action_id)) return uncertain;
  const body = query ? record(reply.result) : reply;
  if (query && body?.action_id != null && body.action_id !== reply.action_id) return uncertain;
  if (query && reply.outcomeUnknown === true && (reply.status === "completed" || reply.status === "failed" || reply.status === "awaitingApproval")) return uncertain;
  if (query && reply.status === "awaitingApproval" && body) {
    const outcome = record(body.outcome);
    const failure = managementFailure(outcome ? { ...outcome, approval_id: outcome.approval_id ?? body.approval_id } : body);
    const approval = record(body.approval);
    if (approval?.state === "denied") return { ...failure, status: "approvalDenied" };
    if (approval?.state === "expired") return { status: "unknown", resultKey: "taskrow.outcome.expired" };
    if (approval?.state === "approved") return { status: "unknown", resultKey: "taskrow.outcome.approved" };
    return failure;
  }
  if (query && reply.status !== "completed" && reply.status !== "failed") {
    if (reply.status === "notFound") return { status: "unknown", resultKey: "r4tool.replace.notFound" };
    if (reply.status === "running") return { status: "unknown", resultKey: "r4tool.replace.processing" };
    return uncertain;
  }
  if (!body || body.outcomeUnknown === true || (body.schema != null && body.schema !== "cutex/agent-management/v1")) return uncertain;
  const outcome = record(body.outcome);
  if (outcome?.status !== "complete") return { ...managementFailure(outcome ?? body), ...requested };
  const receipt = record(outcome.receipt);
  const result = record(receipt?.result);
  const predecessor = sessionId(result?.predecessor_cutex_session_id);
  const successor = sessionId(record(result?.successor)?.cutex_session_id);
  // Early response adapters may use the child's status for the outer envelope.
  // Only the independent receipt can establish that the replacement committed.
  if ((query && reply.status !== "completed" && !record(result?.delegation))
    || !delivered(item) || body.schema !== "cutex/agent-management/v1"
    || typeof reply.action_id !== "string" || !reply.action_id || body.action_id !== reply.action_id || body.outcomeUnknown === true || body.ok === false
    || receipt?.schema !== "cutex/agent-management-receipt/v1" || receipt.action_id !== reply.action_id || receipt.operation !== "replace"
    || (args.project_id != null && receipt.project_id !== args.project_id) || result?.kind !== "replaced"
    || !predecessor || !successor || sameId(predecessor, successor) || (requested.target && !sameId(requested.target, predecessor))
    || !sameId(sessionId(record(result.observation)?.cutex_session_id), successor)) return uncertain;

  const policy = readUltrafastReceipt(body.ultrafastPolicy);
  const ultrafast = policy && safeActionCode(policy.policy) && safeActionCode(policy.source)
    && (policy.reason == null || safeActionCode(policy.reason)) ? policy : null;
  const child = body.taskReceiptAvailable === false ? null : record(result.delegation);
  const code = safeActionCode(child?.code);
  const message = record(result.first_message);
  if (!child && typeof result.message_id === "string" && result.message_id && message?.message_id === result.message_id) {
    const key = startDelivery(message);
    const resultKey = key === "r4tool.review.delivered" || key === "r4tool.review.queued" ? "r4tool.replace.taskQueued"
      : key === "r4tool.review.undelivered" ? "r4tool.replace.taskRefused"
      : "r4tool.replace.taskUnknown";
    return { status: "completed", target: predecessor, successor, resultKey, ultrafast, notes: [{ key }] };
  }
  const resultKey = child
    ? child.outcomeUnknown === true || child.status === "response_uncertain" || code === "outcome_unknown" || code === "response_uncertain"
      ? "r4tool.replace.taskUnknown"
      : child.ok === false && code !== "approval_required" ? "r4tool.replace.taskRefused"
      : child.ok === true && typeof child.delegation === "string" && /^(?:delegation|ask)-[a-z0-9-]{6,64}$/i.test(child.delegation)
        && child.state !== "pendingReview"
        ? "r4tool.replace.taskQueued" : "r4tool.replace.taskUnknown"
    : query || (typeof args.task === "string" && args.task) ? "r4tool.replace.only" : "r4tool.replace.completed";
  return { status: "completed", target: predecessor, successor, resultKey, ultrafast, code: resultKey === "r4tool.replace.taskRefused" ? code : null };
}

const restartRefusals = new Set(["invalid_slug", "service_not_found", "not_service_owner", "not_managed", "service_archived", "service_stopped"]);

function serviceRestart(item: RuntimeItem, args: Fields, reply: Fields): Omit<ReviewedToolHistory, "title"> {
  const name = typeof args.slug === "string" && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(args.slug) ? args.slug : null;
  if (reply.ok === false) {
    const failure = managementFailure(reply);
    const status = failure.status === "unknown" && reply.outcomeUnknown !== true && restartRefusals.has(failure.code ?? "")
      ? "refused" : failure.status;
    return { ...failure, name, status };
  }
  if (!delivered(item) || reply.ok !== true || reply.outcomeUnknown === true || !name
    || reply.slug !== name || reply.restartRequested !== true || record(reply.service)?.slug !== name) return { status: "unknown", name };
  return { status: "completed", resultKey: "r4tool.restart.accepted", name };
}

function agentRestore(item: RuntimeItem, args: Fields, reply: Fields): Omit<ReviewedToolHistory, "title"> {
  const requested = requestedAgent(args.cutex_session_id);
  const uncertain = { status: "unknown", ...requested } as const;
  if (typeof args.action_id === "string" && reply.action_id !== args.action_id) return uncertain;
  if (reply.ok === false) return { ...managementFailure(reply), ...requested };
  const receipt = record(reply.receipt);
  const request = record(receipt?.request);
  const review = record(request?.review);
  const result = record(receipt?.result);
  const target = sessionId(result?.cutex_session_id);
  if (!delivered(item) || reply.ok !== true || reply.status !== "completed" || reply.outcomeUnknown === true
    || typeof reply.action_id !== "string" || !reply.action_id || request?.action_id !== reply.action_id
    || receipt?.stage !== "committed" || (receipt.archiveKind != null && receipt.archiveKind !== "active")
    || review?.operation !== "restore" || (args.project_id != null && review.current_project_id !== args.project_id)
    || !target || !sameId(sessionId(review.cutex_session_id), target) || !result
    || (requested.target ? !sameId(requested.target, target)
      : typeof review.formal_name !== "string" || requested.targetName?.toLowerCase() !== review.formal_name.toLowerCase())
    || result.lifecycle !== "active" || result.retiredAt != null || result.retired_at != null
    || ["runtime_pid", "app_server_runtime", "app_server_launch_claim_id", "current_runtime_agent_id", "alden_pid"].some(field => result[field] != null)) return uncertain;
  return { status: "completed", resultKey: "r4tool.restore.offline", target };
}

function revision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function registeredServiceId(value: unknown): string | null {
  return typeof value === "string" && /^[a-z0-9_]{1,40}$/.test(value) ? value : null;
}

function registeredMcp(item: RuntimeItem, args: Fields, reply: Fields): Omit<ReviewedToolHistory, "title"> {
  const target = sessionId(args.targetSessionId);
  const name = registeredServiceId(args.serviceId);
  const uncertain = { status: "unknown", target, name } as const;
  if (args.operation === "set" && typeof args.action_id === "string" && reply.action_id !== args.action_id) return uncertain;
  if (reply.ok === false) return { ...managementFailure(reply), target, name };
  if (!delivered(item) || reply.ok !== true || reply.outcomeUnknown === true) return uncertain;
  if (args.operation === "list") {
    if (!Array.isArray(reply.items)) return uncertain;
    const targets = new Set<string>();
    const grants = new Set<string>();
    let enable = 0;
    let disable = 0;
    for (const raw of reply.items) {
      const row = record(raw);
      const id = sessionId(row?.targetSessionId);
      const service = registeredServiceId(record(row?.service)?.id);
      if (!id || !service || !row || typeof row.enabled !== "boolean"
        || typeof row.enable !== "boolean" || typeof row.disable !== "boolean") return uncertain;
      const grant = `${id}/${service}`;
      if (grants.has(grant)) return uncertain;
      grants.add(grant);
      targets.add(id);
      if (row.enable && !row.enabled) enable++;
      if (row.disable && row.enabled) disable++;
    }
    return { status: "completed", notes: [{ key: "r4tool.mcp.list", values: { n: targets.size, enable, disable } }] };
  }
  const configuration = record(reply.configuration);
  if (args.operation !== "set" || !target || !name || typeof args.enabled !== "boolean"
    || typeof reply.action_id !== "string" || !reply.action_id || !configuration
    || !sameId(sessionId(configuration.targetSessionId), target) || configuration.serviceId !== name || configuration.enabled !== args.enabled
    || configuration.configSource !== "registered" || configuration.effectiveLayer !== "agent"
    || configuration.effective !== "pendingLaunch" || configuration.appliesOn !== "nextLaunch"
    || !revision(args.expectedRevision) || !revision(configuration.revision)
    || typeof configuration.changed !== "boolean" || configuration.revision !== args.expectedRevision + Number(configuration.changed)) return uncertain;
  return { status: "completed", target, name, resultKey: "batchModel.done.nextStart" };
}

const handoverRefusals = new Set([
  "invalid_arguments", "invalid_request", "not_director", "review_not_found", "authority_conflict",
  "ask_not_found", "owner_review_required", "revision_conflict", "director_not_found",
  "handover_review_required", "scope_required", "action_id_payload_conflict",
]);

function startDelivery(delivery: Fields | null): MessageKey {
  switch (delivery?.state) {
    case "delivered": return delivery.outcome == null ? "r4tool.review.delivered" : "r4tool.review.deliveryUnknown";
    case "queued": return delivery.outcome == null ? "r4tool.review.queued" : "r4tool.review.deliveryUnknown";
    case "quarantined":
    case "failed":
    case "discarded":
      if (delivery.outcome === "not_delivered") return "r4tool.review.undelivered";
      if (delivery.outcome === "owner_discarded") return "r4tool.review.ownerDiscarded";
  }
  return "r4tool.review.deliveryUnknown";
}

function directorReview(item: RuntimeItem, args: Fields, reply: Fields, name: string): Omit<ReviewedToolHistory, "title"> {
  const uncertain = { status: "unknown" } as const;
  if (typeof args.action_id === "string" && reply.action_id !== args.action_id) return uncertain;
  if (reply.ok === false) {
    const failure = managementFailure(reply);
    if (failure.code === "source_delivery_unknown") return { status: "unknown", resultKey: "r4tool.review.deliveryUnknown" };
    const handoverUncertain = !handoverRefusals.has(failure.code ?? "") || (args.decision === "accept" && failure.code === "ask_not_found");
    if (name === "director_handover_review" && failure.status === "refused" && handoverUncertain) {
      // Finishing an accepted handover can fail after the decision was committed.
      return { ...failure, status: "unknown" };
    }
    return failure;
  }
  if (!delivered(item) || reply.outcomeUnknown === true || typeof reply.action_id !== "string" || !reply.action_id
    || typeof args.review_id !== "string" || !args.review_id) return uncertain;

  if (name === "director_start_read") {
    const { offset, totalBytes, nextCursor, content } = reply;
    if ((reply.ok != null && reply.ok !== true) || reply.reviewId !== args.review_id || !revision(reply.authorityEpoch)
      || !revision(offset) || offset !== (args.offset ?? 0) || !revision(totalBytes)
      || typeof content !== "string" || content.length > 4096) return uncertain;
    const bytes = new TextEncoder().encode(content).length;
    const end = offset + bytes;
    if (bytes > 4096 || end > totalBytes || (end < totalBytes ? bytes === 0 || nextCursor !== end : nextCursor !== null)) return uncertain;
    return { status: "completed", resultKey: startDelivery(record(reply.delivery)),
      notes: [{ key: "r4tool.review.page", values: { start: offset, end, total: totalBytes } }] };
  }

  if (reply.ok !== true || !revision(args.expected_revision) || !revision(args.expected_epoch)
    || (args.decision !== "accept" && args.decision !== "discard")) return uncertain;
  const accept = args.decision === "accept";
  const result = record(reply.item);
  if (name === "director_handover_review" || !accept) {
    const handover = name === "director_handover_review";
    if (!result || (handover ? result.id : result.reviewId) !== args.review_id
      || result.revision !== args.expected_revision + 1 || result.state !== (accept ? "accepted" : "discarded")) return uncertain;
    return { status: "completed", resultKey: handover
      ? accept ? "taskrow.cutex.handoverAccept" : "taskrow.cutex.handoverDiscard"
      : "taskrow.cutex.startDiscard" };
  }

  const receipt = record(reply.receipt);
  if (receipt?.reviewId !== args.review_id || receipt.approveActionId !== reply.action_id || receipt.approvedEpoch !== args.expected_epoch) return uncertain;
  switch (receipt.state) {
    case "approved": return { status: "completed", resultKey: "r4tool.review.waiting" };
    case "submitted": return { status: "completed", resultKey: "r4tool.review.queued" };
    case "delivered": return { status: "completed", resultKey: "r4tool.review.delivered" };
    case "submissionUnknown": return { status: "unknown", resultKey: "r4tool.review.acceptedUnknown" };
    case "stale": return { status: "unknown", resultKey: "r4tool.review.stale" };
    default: return uncertain;
  }
}

const reviewTitles: Readonly<Record<string, MessageKey | undefined>> = {
  director_handover_review: "r4tool.review.handover",
  director_start_review: "r4tool.review.start",
  director_start_read: "taskrow.cutex.startRead",
};

function registeredMcpTitle(args: Fields): MessageKey {
  if (args.operation === "list") return "taskrow.cutex.registeredMcpList";
  if (args.operation !== "set" || typeof args.enabled !== "boolean") return "r4tool.mcp.title";
  return args.enabled ? "r4tool.mcp.enable" : "r4tool.mcp.disable";
}

export function reviewedToolHistory(item: RuntimeItem): ReviewedToolHistory | null {
  const name = cutexName(item);
  if (!name) return null;
  const reviewTitle = Object.hasOwn(reviewTitles, name) ? reviewTitles[name] : undefined;
  if (!reviewTitle && !["pa_file_write_check", "member_replace", "action_status", "service_restart", "agent_restore", "registered_mcp"].includes(name)) return null;
  const args = toolArgs(item);
  let title: MessageKey;
  switch (name) {
    case "action_status":
      if (args.tool !== "member_replace") return null;
      title = "r4tool.replace.status";
      break;
    case "pa_file_write_check": title = "r4tool.write.title"; break;
    case "member_replace": title = "r4tool.replace.title"; break;
    case "service_restart": title = "r4tool.restart.title"; break;
    case "agent_restore": title = "r4tool.restore.title"; break;
    case "registered_mcp": title = registeredMcpTitle(args); break;
    default:
      if (!reviewTitle) return null;
      title = reviewTitle;
  }

  if (item.status === "running" || item.status === "inProgress") return { title, status: "running" };
  const reply = receipt(item);
  if (!reply) {
    const target = name === "member_replace" ? args.predecessor_cutex_session_id : name === "agent_restore" ? args.cutex_session_id : null;
    return { title, status: "unknown", ...requestedAgent(target) };
  }
  switch (name) {
    case "pa_file_write_check": return { title, ...writeCheck(item, reply) };
    case "member_replace":
    case "action_status": return { title, ...replacement(item, args, reply, name === "action_status") };
    case "service_restart": return { title, ...serviceRestart(item, args, reply) };
    case "agent_restore": return { title, ...agentRestore(item, args, reply) };
    case "registered_mcp": return { title, ...registeredMcp(item, args, reply) };
    default: return { title, ...directorReview(item, args, reply, name) };
  }
}
