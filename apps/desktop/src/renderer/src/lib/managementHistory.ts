import { OWNER_PIN_ID, OWNER_PIN_TOOL, type OwnerPinKind, type OwnerPinState } from "@cutex-desktop/cutex-client/ownerPins";
import { record, toolArgs, withCode } from "@cutex-desktop/cutex-client/toolRows";
import { ultrafastReceiptOfCall, type UltrafastReceipt } from "@cutex-desktop/cutex-client/profileScope";
import type { MessageKey } from "../i18n";
import { actionFailure, safeActionCode } from "./actionFailure";
import type { RawItem } from "./timeline";

type Fields = Record<string, unknown>;
type HistoryItem = { type: string; [key: string]: unknown };
type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;
type Status = "running" | "completed" | "unknown" | "refused" | "approvalRequired" | "approvalDenied" | "ownerActionRequired";
type ResultLine = { label?: MessageKey; key: MessageKey; code?: string | null };
type StatusFields = { status: Status; code?: string | null; approvalId?: string | null };

interface PinReceipt {
  pinId: string;
  kind: OwnerPinKind;
  state: OwnerPinState;
  title: string;
  action: "pinned" | "updated" | "resolved";
}

export interface ManagementHistory extends StatusFields {
  kind: "memberSettings" | "memberRuntime" | "ownerPin";
  title: MessageKey;
  target: string | null;
  lines?: readonly ResultLine[];
  ultrafast?: UltrafastReceipt | null;
  pin?: PinReceipt;
}

function isHistoryTool(item: HistoryItem, name: string): boolean {
  const alias = `mcp__cutex__${name}`;
  if (item.type === "mcpToolCall") {
    return item.server === "cutex" && (item.tool === name || item.tool === alias)
      || item.server === "claude" && item.tool === alias;
  }
  return item.type === "dynamicToolCall" && (item.namespace === "cutex" || item.namespace === "claude")
    && (item.tool === name || item.tool === alias);
}

function historyEnvelope(item: HistoryItem): Fields | null {
  return item.type === "dynamicToolCall" ? { content: item.contentItems } : record(item.result);
}

function historyReceipt(item: HistoryItem): Fields | null {
  if (item.truncated === true) return null;
  const envelope = historyEnvelope(item);
  const structured = record(envelope?.structuredContent);
  if (structured) return structured;
  // The current Bus serializes the object in the first block and may append rename notices.
  const first = Array.isArray(envelope?.content) ? record(envelope.content[0]) : null;
  if (typeof first?.text !== "string" || first.text.length > 65_536) return null;
  try { return record(JSON.parse(first.text)); } catch { return null; }
}

function isRunning(item: HistoryItem): boolean {
  return item.status === "running" || item.status === "inProgress";
}

function delivered(item: HistoryItem): boolean {
  return item.status === "completed" && item.error == null && item.success !== false && historyEnvelope(item)?.isError !== true;
}

function failureFields(reply: Fields): StatusFields | null {
  const status = reply.status;
  const code = safeActionCode(record(reply.failure)?.code ?? reply.code ?? record(reply.error)?.code);
  if (reply.outcomeUnknown === true || status === "response_uncertain" || status === "outcome_unknown"
    || code === "response_uncertain" || code === "outcome_unknown") return { status: "unknown" };
  if (status === "owner_action_required" || code === "owner_action_required") {
    return { status: "ownerActionRequired", code: code === "owner_action_required" ? null : code };
  }
  const gate = status === "approval_required" || code === "approval_required" ? "approvalRequired"
    : status === "approval_denied" || code === "approval_denied" ? "approvalDenied" : null;
  if (gate) {
    // Old Management no_write stores the approval reference in this bounded suffix alone.
    const suffix = typeof reply.detail === "string" && reply.detail.length <= 4096 ? /\(approval_id (apr-[0-9a-f]{8,64})\)\s*$/.exec(reply.detail)?.[1] : null;
    const approvalId = typeof reply.approval_id === "string" && /^apr-[0-9a-f]{8,64}$/.test(reply.approval_id) ? reply.approval_id : suffix ?? null;
    return { status: gate, approvalId };
  }
  return status === "no_write" ? { status: "refused", code } : null;
}

const SETTINGS_RESULT = {
  applied: "taskrow.memberChange.applied",
  unchanged: "taskrow.memberChange.unchanged",
  pending: "taskrow.memberChange.pending",
  unknown: "taskrow.outcome.uncertain",
  refused: "taskrow.memberChange.refused",
} as const;

function memberName(value: unknown): string | null {
  // A requested name is legitimate UI content. Paths, multiline payloads and arbitrary objects aren't names.
  return typeof value === "string" && /^[\p{L}\p{M}\p{N}@._ ·-]{1,80}$/u.test(value) ? value : null;
}

function runtimeId(value: unknown): string | null {
  return typeof value === "string" && /^cutex\.[a-f0-9-]{6,64}$/i.test(value) ? value : null;
}

function managementPolicy(tool: string, args: Fields, reply: Fields): UltrafastReceipt | null {
  const policy = ultrafastReceiptOfCall(tool, args, reply);
  return policy && ["never", "director_optional", "always"].includes(policy.policy)
    && ["project", "profile"].includes(policy.source)
    && (policy.reason === null || ["service_tier_unavailable", "service_tier_unverified", "service_tier_update_unconfirmed"].includes(policy.reason)) ? policy : null;
}

function memberSettingsHistory(item: HistoryItem): ManagementHistory {
  const args = toolArgs(item);
  const scope = Object.hasOwn(args, "scope");
  const runtime = ["model", "reasoning", "serviceTier", "service_tier"].some(key => args[key] != null);
  const title = scope && !runtime ? "taskrow.memberChange.scopeRequest" : "taskrow.memberChange.request";
  const target = memberName(args.target);
  const base = { kind: "memberSettings", title, target } as const;
  if (isRunning(item)) return { ...base, status: "running" };
  const r = historyReceipt(item);
  if (!r) return { ...base, status: "unknown" };
  const failure = failureFields(r);
  if (failure) return { ...base, ...failure };
  const state = r.state;
  const code = safeActionCode(r.code);
  const knownPending = r.ok === true && (state === "pending" || (state == null && code === "member_settings_outcome_pending")) && delivered(item);
  const knownUnknown = r.ok === false && (state === "unknown" || (state == null && code === "member_settings_outcome_unknown"));
  if (knownPending || knownUnknown) {
    const key = knownPending ? SETTINGS_RESULT.pending : SETTINGS_RESULT.unknown;
    return { ...base, status: "unknown", lines: [
      ...(runtime ? [{ label: "taskrow.memberChange.runtime" as const, key }] : []),
      ...(scope ? [{ label: "taskrow.memberChange.scope" as const, key: SETTINGS_RESULT.unknown }] : []),
    ] };
  }
  if (r.ok === false && state == null && code && r.outcome == null && r.http_status == null) {
    return { ...base, status: "refused", code };
  }
  const id = runtimeId(r.targetSessionId);
  const targetId = runtimeId(target);
  if (r.ok !== true || !delivered(item) || !id || typeof args.target !== "string" || !args.target.trim() || (!runtime && !scope)
    || (targetId && !id.startsWith(targetId))
    || (args.action_id != null && args.action_id !== r.actionId)
    || (state !== "applied" && state !== "unchanged")) return { ...base, status: "unknown" };

  const ultrafast = runtime ? managementPolicy("member_settings", args, r) : null;
  const timing = runtime && state === "applied" && r.effectiveWhen === "nextTurn" ? "composer.settings.nextTurn"
    : runtime && state === "applied" && r.effectiveWhen === "nextStart" ? "batchModel.done.nextStart" : null;
  const lines: ResultLine[] = [{ label: runtime ? "taskrow.memberChange.runtime" : "taskrow.memberChange.scope", key: SETTINGS_RESULT[state] }];
  if (timing) lines.push({ key: timing });
  let status: Status = "completed";
  if (runtime && scope) {
    const step = r.scopeState;
    if (step === "applied" || step === "unchanged" || step === "refused") {
      lines.push({ label: "taskrow.memberChange.scope", key: SETTINGS_RESULT[step], code: step === "refused" ? safeActionCode(r.scopeCode) : null });
    } else {
      lines.push({ label: "taskrow.memberChange.scope", key: SETTINGS_RESULT.unknown });
      status = "unknown";
    }
  }
  return { ...base, target: id, status, lines, ultrafast };
}

const RUNTIME_KEYS = {
  online: ["conversation.tools.memberRuntime.online", "taskrow.memberRun.online"],
  offline: ["conversation.tools.memberRuntime.offline", "taskrow.memberRun.offline"],
  restart: ["conversation.tools.memberRuntime.restart", "taskrow.memberRun.restart"],
} as const satisfies Record<string, readonly [MessageKey, MessageKey]>;

function memberRuntimeHistory(item: HistoryItem): ManagementHistory {
  const args = toolArgs(item);
  const change = args.change;
  const keys = change === "online" || change === "offline" || change === "restart" ? RUNTIME_KEYS[change] : null;
  const target = memberName(args.cutex_session_id);
  const base = { kind: "memberRuntime", title: keys?.[0] ?? "conversation.tools.memberRuntime", target } as const;
  if (isRunning(item)) return { ...base, status: "running" };
  const r = historyReceipt(item);
  if (!r || (r.schema != null && r.schema !== "cutex/agent-management/v1")) return { ...base, status: "unknown" };
  if (r.action_id != null && args.action_id != null && r.action_id !== args.action_id) return { ...base, status: "unknown" };
  const outcome = record(r.outcome);
  const failure = failureFields(r) ?? (outcome && failureFields(outcome));
  if (failure) return { ...base, ...failure };
  const receipt = record(outcome?.receipt);
  const result = record(receipt?.result);
  const observation = record(result?.observation);
  if (!keys || !runtimeId(target) || !delivered(item) || r.schema !== "cutex/agent-management/v1"
    || r.ok === false || r.error != null || r.status != null
    || typeof r.action_id !== "string" || !r.action_id
    || outcome?.status !== "complete" || outcome.failure != null
    || receipt?.schema !== "cutex/agent-management-receipt/v1" || receipt.action_id !== r.action_id
    || receipt.operation !== change || (args.project_id != null && receipt.project_id !== args.project_id)
    || result?.kind !== "lifecycle" || record(result.agent)?.cutex_session_id !== target
    || observation?.cutex_session_id !== target || observation.active !== (change !== "offline")) {
    return { ...base, status: "unknown", code: safeActionCode(outcome?.code ?? r.code) };
  }
  return { ...base, status: "completed", lines: [{ key: keys[1] }], ultrafast: managementPolicy("member_runtime", args, r) };
}

export const isOwnerPinTool = (item: HistoryItem): boolean => isHistoryTool(item, OWNER_PIN_TOOL);

function ownerPinHistory(item: HistoryItem): ManagementHistory {
  const base = { kind: "ownerPin", title: "taskrow.memoChange.request", target: null } as const;
  if (isRunning(item)) return { ...base, status: "running", title: "bookmarks.memo.tool.pinning" };
  const r = historyReceipt(item);
  if (!r) return { ...base, status: "unknown" };
  const failure = failureFields(r);
  if (failure) return { ...base, ...failure };
  const args = toolArgs(item);
  const { pinId, kind, state, title, created } = r;
  const requestedId = typeof args.pin_id === "string" ? args.pin_id.trim() : "";
  const requestedKey = typeof args.key === "string" ? args.key.trim() : "";
  if (r.ok !== true || !delivered(item) || typeof pinId !== "string" || !OWNER_PIN_ID.test(pinId)
    || (requestedId && requestedId !== pinId) || (requestedKey && requestedKey !== r.key)
    || (args.action_id != null && args.action_id !== r.action_id)
    || (kind !== "todo" && kind !== "decide" && kind !== "note")
    || (state !== "open" && state !== "done" && state !== "dropped")
    || (args.state != null && args.state !== state) || (args.kind != null && args.kind !== kind)
    || typeof title !== "string" || !title.trim() || [...title].length > 120 || /[\u0000-\u001f\u007f]/.test(title)
    || typeof created !== "boolean" || (created && state !== "open")) return { ...base, status: "unknown", code: safeActionCode(r.code) };
  const action = state !== "open" ? "resolved" : created ? "pinned" : "updated";
  const key = state === "open" ? "taskrow.memberChange.applied" : `bookmarks.memo.state.${state}` as const;
  return { ...base, status: "completed", pin: { pinId, kind, state, title, action }, lines: [{ key }] };
}

export function managementHistory(item: HistoryItem): ManagementHistory | null {
  if (isHistoryTool(item, "member_settings")) return memberSettingsHistory(item);
  if (isHistoryTool(item, "member_runtime")) return memberRuntimeHistory(item);
  if (isOwnerPinTool(item)) return ownerPinHistory(item);
  return null;
}

const statusKeys: Partial<Record<Status, MessageKey>> = {
  unknown: "taskrow.outcome.uncertain",
  refused: "taskrow.memberChange.refused",
  approvalRequired: "tool.approvalRequired",
  approvalDenied: "tool.declined",
  ownerActionRequired: "taskrow.memberChange.ownerAction",
};

function resultWithCode(t: Translate, words: string, code: string | null | undefined): string {
  if (!code) return words;
  const failure = actionFailure(code);
  if (failure.unknownCode) return withCode(t, "unknownCode.with", words, failure.unknownCode);
  return words + " · " + t(failure.reason);
}

export function managementResultText(history: ManagementHistory, t: Translate): string {
  if (history.lines?.length) return history.lines.map(({ label, key, code }) => {
    const result = resultWithCode(t, t(key), code);
    return label ? `${t(label)} · ${result}` : result;
  }).join(" · ");
  const key = statusKeys[history.status];
  if (!key) return "";
  return resultWithCode(t, t(key), history.code);
}

/** A private presentation item for PlainToolRow and its copy menu. */
export function managementDisplayItem(item: RawItem, history: ManagementHistory, text: string): RawItem {
  return {
    type: item.type,
    id: item.id,
    status: history.status === "running" ? item.status : "completed",
    durationMs: item.durationMs,
    ...(text && { aggregatedOutput: text }),
  };
}
