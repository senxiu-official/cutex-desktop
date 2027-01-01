import { record, toolArgs, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import { AGENDA_LIMITS, isAgendaId } from "../../../shared/agendas";
import type { MessageKey } from "../i18n";
import { safeActionCode } from "./actionFailure";
import { refusalKey } from "./agendaCodes";
import type { RawItem } from "./timeline";

type Fields = Record<string, unknown>;
interface AgendaLocation { projectId: string; agendaId: string }
interface Summary {
  key: MessageKey;
  values?: Record<string, number>;
  target?: AgendaLocation;
  label?: string;
  state?: "open" | "paused" | "closed";
}
interface AgendaHistory {
  title: MessageKey;
  result: Summary;
  state: "running" | "failed" | "unknown" | "approval" | "declined" | "done";
  code?: string;
}

const failureKeys = {
  agenda_forbidden: "actionFailure.permission",
  invalid_arguments: "actionFailure.invalidRequest",
  agenda_not_found: "agenda.history.missing",
  revision_conflict: "agenda.history.conflict",
  agenda_authority_changed: "agenda.history.authorityChanged",
  agenda_already_pinned: "agenda.history.alreadyPinned",
  agenda_not_pinned: "agenda.history.notPinned",
} as const satisfies Record<string, MessageKey>;

function historyFailureKey(code: string): MessageKey | null {
  // Some live refusals say the page refreshed its data. History has no such refresh.
  return Object.hasOwn(failureKeys, code) ? failureKeys[code as keyof typeof failureKeys] : refusalKey(code);
}

export function isAgendaTool(item: RawItem): boolean {
  return item.tool === "agenda" && ((item.type === "mcpToolCall" && item.server === "cutex")
    || (item.type === "dynamicToolCall" && (item.namespace === "claude" || item.namespace === "cutex")));
}

function titleOf(args: Fields): MessageKey {
  switch (args.op) {
    case "list": return "agenda.history.list";
    case "get": return "agenda.history.read";
    case "refs": return args.change == null ? "agenda.history.refs" : "agenda.history.editRefs";
    case "create": return "agenda.history.create";
    case "update": return "agenda.history.update";
    case "setState": return "agenda.history.setState";
    case "attach": return args.artifactId != null ? "agenda.history.attachArtifact" : "agenda.history.attachAsk";
    case "detach": return args.artifactId != null ? "agenda.history.detachArtifact" : "agenda.history.detachAsk";
    case "undo": return "agenda.history.undo";
    default: return "agenda.history.action";
  }
}

function objectSummary(args: Fields, agenda: Fields, resultProject?: unknown): Pick<Summary, "target" | "label"> | null {
  const id = agenda.agendaId ?? args.agendaId;
  if (!isAgendaId(id) || (args.agendaId != null && args.agendaId !== id)) return null;
  const projectId = agenda.projectId ?? resultProject ?? args.projectId;
  const projects = [agenda.projectId, resultProject, args.projectId].filter(value => value != null);
  const target = isAgendaId(projectId) && projects.every(value => value === projectId) ? { projectId, agendaId: id } : undefined;
  const title = typeof agenda.title === "string" && agenda.title.length <= AGENDA_LIMITS.title * 2 && !/[\u0000-\u001f\u007f]/.test(agenda.title)
    ? agenda.title.trim() : "";
  return { ...(target && { target }), label: title || id };
}

function stateOf(value: unknown): Summary["state"] {
  return value === "open" || value === "paused" || value === "closed" ? value : undefined;
}

function hasRevision(data: Fields): boolean {
  return typeof data.revision === "number" && Number.isSafeInteger(data.revision) && data.revision >= 0;
}

function operationResult(args: Fields, data: Fields): Summary | null {
  if (args.op === "list") {
    const items = data.items;
    return isAgendaId(data.projectId) && (args.projectId == null || args.projectId === data.projectId)
      && Array.isArray(items) && items.length <= AGENDA_LIMITS.pageMax && items.every(item => isAgendaId(record(item)?.agendaId))
      ? { key: "agenda.history.agendaCount", values: { n: items.length } } : null;
  }
  if (args.op === "get") {
    const agenda = record(data.agenda);
    const subject = agenda && isAgendaId(agenda.agendaId) && objectSummary(args, agenda, data.projectId);
    return subject ? { key: "agenda.history.readDone", ...subject, state: stateOf(agenda?.state) } : null;
  }
  if (args.op === "refs" && args.change == null) {
    const refs = data.refs;
    const subject = objectSummary(args, data);
    return subject && hasRevision(data) && Array.isArray(refs) && refs.length <= AGENDA_LIMITS.refs
      ? { key: "agenda.history.refCount", values: { n: refs.length }, ...subject } : null;
  }
  if (!isAgendaId(data.agendaId) || !hasRevision(data) || data.op !== args.op) return null;
  const subject = objectSummary(args, data);
  if (!subject) return null;
  switch (args.op) {
    case "create": return { key: "agenda.history.created", ...subject };
    case "update": return { key: "agenda.history.updated", ...subject };
    case "setState": return { key: "agenda.history.stateSet", ...subject, state: stateOf(data.state ?? args.state) };
    case "refs": return { key: "agenda.history.refsEdited", ...subject };
    case "attach": return { key: "agenda.history.attached", ...subject };
    case "detach": return { key: "agenda.history.detached", ...subject };
    case "undo": return { key: "agenda.history.undone", ...subject };
    default: return null;
  }
}

export function agendaToolHistory(item: RawItem): AgendaHistory | null {
  if (!isAgendaTool(item)) return null;
  const args = typeof item.arguments === "string" && item.arguments.length > 65536 ? {} : toolArgs(item);
  const title = titleOf(args);
  if (item.status === "running" || item.status === "inProgress") return { title, result: { key: "agenda.history.running" }, state: "running" };
  const envelope: Fields | null = item.type === "dynamicToolCall" ? { content: item.contentItems } : record(item.result);
  const blocks = envelope?.content;
  const block = Array.isArray(blocks) && blocks.length === 1 ? record(blocks[0]) : null;
  const receipt = item.truncated !== true && envelope && (record(envelope.structuredContent) || (typeof block?.text === "string" && block.text.length <= 65536))
    ? toolResult({ result: envelope }) : null;
  const code = receipt?.code ?? record(receipt?.error)?.code;
  const outcome = code ?? receipt?.status;
  if (outcome === "approval_required") return { title, result: { key: "tool.approvalRequired" }, state: "approval" };
  if (outcome === "approval_denied") return { title, result: { key: "tool.declined" }, state: "declined" };
  if (outcome === "outcome_unknown" || outcome === "response_uncertain") return { title, result: { key: "agenda.history.unknown" }, state: "unknown" };
  if (receipt?.ok === false || receipt?.status === "failed" || envelope?.isError === true || item.error != null || item.success === false
    || item.status === "failed" || item.status === "errored" || item.status === "declined") {
    const safeCode = safeActionCode(code);
    const key = safeCode && historyFailureKey(safeCode);
    if (key) return { title, result: { key }, state: "failed" };
    return { title, result: { key: "agenda.history.failed" }, state: "failed", ...(safeCode && { code: safeCode }) };
  }
  const data = receipt?.ok === true ? record(receipt.result) : null;
  const result = data && operationResult(args, data);
  return result ? { title, result, state: "done" } : { title, result: { key: "agenda.history.unknown" }, state: "unknown" };
}
