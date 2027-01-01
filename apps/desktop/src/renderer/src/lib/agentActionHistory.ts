// History only. A call's daemon receipt and its MCP delivery have separate states.
import { record, toolArgs } from "@cutex-desktop/cutex-client/toolRows";
import { safeActionCode } from "./actionFailure";
import { directorTargetOf, isDirectorKeyword, resolvedTarget } from "./directorTarget";
import { splitHostName } from "./hostName";
import { parseIdRef, sameId } from "./shortIds";
import type { TaskRowOutcome } from "./taskRows";
import type { RawItem } from "./timeline";

const SCHEMA = "cutex.tool-action-receipt.v1";
type ActionTool = "agent_delegate" | "agent_create";
type Target = { tool: ActionTool | null; query: boolean };
type State = "live" | "running" | "completed" | "failed" | "refused" | "unknown" | "notFound" |
  "awaitingApproval" | "approved" | "denied" | "expired" | "ownerActionRequired";

const actionTool = (name: unknown): ActionTool | null =>
  name === "agent_create" ? name : name === "agent_delegate" || name === "agent_ask" ? "agent_delegate" : null;

function toolName(item: RawItem): string | null {
  if (typeof item.tool !== "string") return null;
  if (item.type === "mcpToolCall" && (item.server === "cutex" || item.server === "claude" && item.tool.startsWith("mcp__cutex__"))) {
    return item.tool.replace(/^mcp__cutex__/, "");
  }
  return item.type === "dynamicToolCall" && (item.namespace === "cutex" || item.namespace === "claude")
    ? item.tool.replace(/^mcp__cutex__/, "") : null;
}

function agentActionTarget(item: RawItem): Target | null {
  const name = toolName(item);
  if (name === "action_status") {
    const requested = toolArgs(item).tool;
    if (requested === "member_runtime" || requested === "member_replace") return null;
    return { tool: actionTool(requested), query: true };
  }
  const tool = actionTool(name);
  return tool ? { tool, query: false } : null;
}

export interface AgentActionHistory extends Target {
  state: State;
  actionId: string | null;
  code: string | null;
  approvalId: string | null;
  delegationId: string | null;
  agentId: string | null;
  name: string | null;
  title: string | null;
  target: string | null;
  targetId: string | null;
  director: boolean;
  crossHost: boolean;
  brief: string | null;
  task: "failed" | "unknown" | "approval" | "denied" | null;
  retryAdmissionCode: string | null;
  abandonId: string | null;
  legacyOwnerAction?: true;
  /** Bound business receipt for the existing delegation card and metadata readers. No raw display. */
  reply: Record<string, unknown> | null;
}

const actionId = (value: unknown) => typeof value === "string" && value.trim() === value && /^[A-Za-z0-9._:/@-]{1,128}$/.test(value)
  ? value : null;
const publicCode = (value: unknown) => typeof value === "string" && value.trim() === value ? safeActionCode(value) : null;
const approvalId = (value: unknown) => typeof value === "string" && /^apr-[0-9a-f]{8,64}$/.test(value) ? value : null;
const delegationId = (r: Record<string, unknown> | null) => {
  const id = r?.delegation ?? r?.delegation_id ?? r?.ask_id;
  return typeof id === "string" && id.trim() === id && /^(?:ask|delegation|d)-[a-zA-Z0-9-]{1,64}$/.test(id) ? id : null;
};

/** Only named, user-facing fields are eligible for these displays. */
const label = (value: unknown): string | null => typeof value === "string" && value.trim()
  ? value.trim().split(/\r?\n/, 1)[0]!.slice(0, 160) : null;
const briefText = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 8192) || null : null;
const sessionId = (value: unknown) => typeof value === "string" && /^cutex\.(?:…)?[0-9a-f-]{6,64}$/i.test(value)
  ? resolvedTarget(value) : null;
const uncertainCode = (value: unknown) => value === "response_uncertain" || value === "outcome_unknown";
const RETRY_REFUSALS = new Set(["action_worker_capacity", "action_caller_capacity", "action_receipt_capacity", "action_worker_unavailable"]);

function readReply(item: RawItem): { outer: Record<string, unknown> | null; v1: boolean } {
  const envelope = record(item.result);
  if (envelope?.structuredContent != null) {
    const outer = record(envelope.structuredContent);
    return { outer, v1: outer?.schema === SCHEMA };
  }
  const content = item.type === "dynamicToolCall" ? item.contentItems : envelope?.content;
  const block = Array.isArray(content) ? record(content[0]) : null;
  const wire = block?.type === "text" || block?.type === "inputText" ? block.text : null;
  // The first block is the business response. A rename notice can follow it.
  if (typeof wire === "string") {
    if (wire.length <= 65_536) {
      try {
        const outer = record(JSON.parse(wire));
        return { outer, v1: outer?.schema === SCHEMA };
      } catch { /* An incomplete block can still carry the v1 discriminator. */ }
    }
    // The schema token alone selects the safe rendering path, never a business state.
    return { outer: null, v1: /^\s*\{/.test(wire) && /"schema"\s*:\s*"cutex\.tool-action-receipt\.v1"/.test(wire.slice(0, 65_536)) };
  }
  return { outer: null, v1: false };
}

function businessState(reply: Record<string, unknown> | null, status: unknown, code: string | null): State {
  if (status === "owner_action_required" || code === "owner_action_required") return "ownerActionRequired";
  if (reply?.outcomeUnknown === true || uncertainCode(status) || uncertainCode(code)) return "unknown";
  if (status === "approval_denied" || code === "approval_denied") return "denied";
  if (reply?.ok !== false && reply?.state === "rejected") return "denied";
  if (status === "approval_required" || code === "approval_required" || reply?.state === "pendingReview") return "awaitingApproval";
  if (status === "no_write" || status === "conflict") return "refused";
  if (reply?.ok === false) return "failed";
  if (reply?.ok === true || status === "complete") return "completed";
  return "unknown";
}

const histories = new WeakMap<RawItem, AgentActionHistory | null>();
export function agentActionHistory(item: RawItem): AgentActionHistory | null {
  const cached = histories.get(item);
  if (cached !== undefined) return cached;
  const target = agentActionTarget(item);
  if (!target) return null;
  const { outer, v1 } = readReply(item);
  const flatOutcome = !v1 && !target.query && target.tool === "agent_create" && outer?.schema === "cutex/agent-management/v1"
    ? record(outer.outcome) : null;
  const ownerOutcome = flatOutcome?.status === "owner_action_required" ? flatOutcome : null;
  const history = target.query || v1 || ownerOutcome ? project(item, target, outer, ownerOutcome) : null;
  histories.set(item, history);
  return history;
}

function project(item: RawItem, target: Target, outer: Record<string, unknown> | null, ownerOutcome: Record<string, unknown> | null): AgentActionHistory {
  const a = toolArgs(item);
  const explicit = Object.hasOwn(a, "action_id") ? a.action_id : a.actionId;
  const requested = target.tool === "agent_delegate" && !target.query ? label(a.target) : null;
  const director = target.tool === "agent_delegate" && !target.query && !!directorTargetOf(requested, a, null);
  const crossHost = !!splitHostName(requested);
  const base: AgentActionHistory = {
    ...target, state: "unknown", actionId: null, code: null, approvalId: null, delegationId: null, agentId: null,
    ...(ownerOutcome ? { legacyOwnerAction: true as const } : {}),
    name: target.tool === "agent_create" && !target.query ? label(a.name ?? record(a.spec)?.name) : null,
    title: target.query ? null : label(a.title), target: director ? null : requested,
    targetId: crossHost ? null : sessionId(requested), director, crossHost,
    brief: target.query ? null : briefText(target.tool === "agent_delegate" ? a.text : a.task),
    task: null, retryAdmissionCode: null, abandonId: null, reply: null,
  };
  if (item.status === "inProgress" || item.status === "running") return { ...base, state: "live" };
  if (!target.tool || item.truncated === true || (explicit !== undefined && !actionId(explicit))
    || (a.action_id != null && a.actionId != null && a.action_id !== a.actionId)) return base;

  const id = actionId(outer?.action_id);
  if (ownerOutcome) {
    if (!id || (explicit !== undefined && id !== explicit)) return base;
    const code = publicCode(record(ownerOutcome.failure)?.code ?? ownerOutcome.code);
    return { ...base, state: "ownerActionRequired", actionId: id, abandonId: id, code: code === "owner_action_required" ? null : code };
  }

  const inner = record(outer?.result);
  if (!outer || outer.schema !== SCHEMA || outer.tool !== target.tool || outer.ok !== true || !id
    || (explicit !== undefined && explicit !== id) || (target.query && explicit === undefined)
    || (inner?.action_id !== undefined && inner.action_id !== id)) return base;
  if (outer.outcomeUnknown !== undefined && outer.outcomeUnknown !== (outer.status === "unknown" || outer.status === "notFound")) return base;
  if (!["running", "completed", "awaitingApproval", "failed", "unknown", "notFound"].includes(String(outer.status))) {
    return { ...base, code: publicCode(outer.status) };
  }
  const outcome = record(inner?.outcome);
  const receipt = record(outcome?.receipt);
  if (receipt?.action_id !== undefined && receipt.action_id !== id) return base;
  const result = record(receipt?.result);
  const agent = record(result?.agent);
  const child = record(result?.delegation);
  const approval = record(inner?.approval);
  const status = outcome?.status ?? inner?.status;
  const admission = record(outer.retryAdmission);
  const retryCode = admission?.status === "no_write" && admission.retryable === true && typeof admission.code === "string"
    && RETRY_REFUSALS.has(admission.code) ? admission.code : null;
  const code = publicCode(record(outcome?.failure)?.code ?? outcome?.code ?? inner?.code ?? record(inner?.error)?.code);
  const business = businessState(inner, status, code);
  // Early status replies may contain only a delegation reference instead of an explicit ok.
  const legacy = business === "unknown" && target.tool === "agent_delegate" && inner?.ok === undefined
    && inner?.outcomeUnknown !== true && status === undefined && code === null && delegationId(inner) ? "completed" : business;
  const transportError = item.status === "failed" || item.status === "errored" || item.status === "declined"
    || item.error != null || item.success === false || record(item.result)?.isError === true;
  const state = receiptState(outer, inner, legacy, transportError);
  let decided = state;
  if (state === "awaitingApproval" && approval?.state === "approved") decided = "approved";
  if (state === "failed" || state === "refused") {
    if (approval?.state === "denied") decided = "denied";
    if (approval?.state === "expired") decided = "expired";
  }
  const review = decided === "awaitingApproval" || decided === "approved" || decided === "denied" || decided === "expired";
  const detail = typeof outcome?.detail === "string" ? outcome.detail : typeof inner?.detail === "string" ? inner.detail : "";
  const apr = review ? approvalId(inner?.approval_id ?? approval?.approval_id)
    ?? (code === "approval_required" && detail.length <= 4096 ? approvalId(/\(approval_id (apr-[0-9a-f]+)\)\s*$/.exec(detail)?.[1]) : null) : null;

  const canConfirmCreation = target.tool === "agent_create" && outcome?.status === "complete"
    && (receipt?.operation === undefined || receipt.operation === "create") && agent !== null
    && (state === "completed" || state === "failed" || state === "unknown");
  const childUnknown = child?.outcomeUnknown === true || uncertainCode(child?.status) || uncertainCode(child?.code);
  const task = !canConfirmCreation ? null : childUnknown || state === "unknown" ? "unknown"
    : child?.ok === false ? "failed" : state === "failed" ? "unknown" : child?.state === "pendingReview" ? "approval"
    : child?.state === "rejected" ? "denied" : null;
  const childCode = publicCode(child?.code);
  const applied = state === "completed" || state === "awaitingApproval";
  const delegation = target.tool === "agent_create" ? canConfirmCreation && task !== "failed" && task !== "unknown" ? child : null : applied || review ? inner : null;
  const candidate = delegation?.ok === false ? null : delegationId(delegation);
  const ref = parseIdRef(candidate);
  const linked = ref?.kind === "ask" && ref.hex.length >= 6 ? candidate : null;
  const snapshot = applied || canConfirmCreation || linked && review ? inner : null;
  const settled = decided === "completed" && (target.tool === "agent_delegate" ? !linked && (!target.query || !delegationId(inner)) : !canConfirmCreation && !inner?.cutex_session_id)
    ? "unknown" : decided;
  const targetName = label(delegation?.target_name ?? delegation?.target);
  const remote = crossHost || !!splitHostName(targetName) || delegation?.crossHost != null || delegation?.remote != null;
  const returnedId = sessionId(delegation?.target_id);
  if (target.tool === "agent_delegate" && !remote && base.targetId && returnedId && !sameId(base.targetId, returnedId)) return base;
  const localTargetId = remote ? null : returnedId ?? base.targetId;
  const resolvedDirector = director && (localTargetId !== null || (targetName !== null && !isDirectorKeyword(targetName)));
  return {
    ...base, state: settled, actionId: id, approvalId: apr ?? (task === "approval" ? approvalId(child?.approval_id) : null),
    abandonId: !target.query && target.tool === "agent_create" && state === "ownerActionRequired" && outcome?.status === "owner_action_required" ? id : null,
    delegationId: linked, task, retryAdmissionCode: retryCode,
    code: task ? childCode : (state === "ownerActionRequired" && code === "owner_action_required") ? null : code,
    reply: snapshot,
    agentId: target.tool === "agent_create" && (canConfirmCreation || state === "completed") ? sessionId(agent?.cutex_session_id ?? inner?.cutex_session_id) : null,
    name: base.name ?? (canConfirmCreation ? label(agent?.name ?? record(agent?.spec)?.name) : null),
    title: base.title ?? label(delegation?.title),
    director: director && !resolvedDirector, targetId: localTargetId, crossHost: remote,
    target: remote ? base.target ?? targetName : (isDirectorKeyword(targetName) ? null : targetName) ?? base.target,
  };
}

function receiptState(outer: Record<string, unknown>, inner: Record<string, unknown> | null, legacy: State, transportError: boolean): State {
  const status = outer.status;
  switch (status) {
    case "running": return inner || transportError ? "unknown" : "running";
    case "completed":
      if (legacy === "denied" && inner?.state === "rejected") return "denied";
      return !inner || transportError || legacy !== "completed" ? "unknown" : "completed";
    case "awaitingApproval": return legacy === "awaitingApproval" ? legacy : "unknown";
    case "failed":
      if (legacy === "ownerActionRequired" || legacy === "denied" || legacy === "refused" || legacy === "unknown") return legacy;
      return inner ? "failed" : "unknown";
    case "notFound": return "notFound";
    default: return legacy === "ownerActionRequired" ? legacy : "unknown";
  }
}

export function agentActionOutcome(state: State | "decided", task: AgentActionHistory["task"]): TaskRowOutcome | null {
  const kind = task === "failed" || state === "failed" || state === "refused" ? "failed"
    : task === "unknown" || state === "unknown" || state === "ownerActionRequired" ? "uncertain"
    : task === "approval" || state === "awaitingApproval" ? "approval"
    : task === "denied" || state === "denied" ? "declined" : null;
  return kind ? { kind, code: null, detail: null } : null;
}
