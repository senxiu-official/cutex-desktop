// Task rows in the conversation (DESIGN §4.18): cutex task-service tool calls, delegation (委托)
// tool calls and task deliveries rendered as one mechanical line — verb, [avatar] counterpart,
// colored #N, title.
import { taskDeliveryText, tellDelivery, toolArgs as sharedToolArgs, toolResult as sharedToolResult } from "@cutex-desktop/cutex-client/toolRows";
import { ATTACHMENT_FORWARD_DENIED, toolAttachmentRefs } from "@cutex-desktop/cutex-client/attachmentRefs";
import { ultrafastReceiptOfCall, type UltrafastReceipt } from "@cutex-desktop/cutex-client/profileScope";
import { onHostSwitch } from "./hostSwitch";
import { isPaDirectorRuntimeTool } from "./paDirectorRuntimeHistory";
import { paRuntimeHistory } from "./paRuntimeHistory";
import { runtimeOutcome } from "./paRuntimeResult";
import { agentActionHistory, agentActionOutcome } from "./agentActionHistory";
import { directorTargetOf, isDirectorKeyword, resolvedTarget, type DirectorTarget } from "./directorTarget";
import { findById, isSessionRef } from "./shortIds";
import { formatAbsolute } from "./dateText";
import type { ExternalMessage, RawItem } from "./timeline";
import { cutexToolCall, hasCutexToolRow, type CutexToolCall } from "./cutexToolRows";

/** Removed task-service tools; still rendered for old transcripts. */
export const TASK_TOOLS = {
  director: "cutex_task_service_director",
  worker: "cutex_task_service",
  terminal: "cutex_task_service_terminal",
  read: "cutex_task_service_read",
} as const;

/**
 * Delegation / agent tools: current name → verb, plus the names older transcripts carry
 * (agent_ask, agent_wait, ask_close, ask_read, agent_reply, agent_respond, set_alarm,
 * cutex_agent_management, document_read). Close-type tools pick their verb from `outcome`.
 */
const AGENT_TOOL_VERB: Record<string, TaskVerb | "close" | "management"> = {
  agent_delegate: "delegate",
  agent_ask: "delegate",
  delegation_wait: "delegationWait",
  agent_wait: "delegationWait",
  delegation_stop: "delegationStop",
  delegation_reopen: "delegationReopen",
  delegation_resume: "delegationResume",
  delegation_await: "delegationAwait",
  delegation_close: "close",
  ask_close: "close",
  delegation_read: "delegationRead",
  ask_read: "delegationRead",
  read_overlength_content: "overlengthRead",
  document_read: "overlengthRead",
  delegation_progress: "delegationProgress",
  agent_reply: "delegationProgress",
  question_answer: "questionAnswer",
  agent_respond: "questionAnswer",
  agent_tell: "tell",
  alarm_set: "alarmSet",
  owner_notify: "ownerNotify",
  set_alarm: "alarmSet",
  pa_reminder_set: "alarmSet",
  agent_create: "agentCreate",
  agent_archive: "agentArchive",
  cutex_agent_management: "management",
};

/** The cutex agent tools drawn as task rows, and their verbs (dev/timelineGallery coverage). */
export const agentToolVerbs = (): Readonly<Record<string, string>> => AGENT_TOOL_VERB;

/** i18n key suffix under `taskrow.` for each operation. */
export type TaskVerb =
  | "assign"
  | "createRevision"
  | "query"
  | "accept"
  | "requestChanges"
  | "fail"
  | "cancel"
  | "start"
  | "report"
  | "block"
  | "resume"
  | "submit"
  | "decline"
  | "abort"
  | "read"
  | "received"
  | "changesRequested"
  | "delegate"
  | "delegationWait"
  | "delegationStop"
  | "delegationClose"
  | "delegationAccept"
  | "delegationAbandon"
  | "delegationChanges"
  | "delegationReopen"
  | "delegationResume"
  | "delegationAwait"
  | "delegationRead"
  /** delegation_read with view "details" (cutex B batch, 2026-12-03): a status look, no result read and no receipt. */
  | "delegationDetails"
  | "overlengthRead"
  | "delegationProgress"
  | "questionAnswer"
  | "tell"
  /** agent_tell sent as a revision of a delegation: 给 X · 补充委托「title」 (owner 2026-12-05: not the delegation id). */
  | "tellRevision"
  | "alarmSet"
  | "ownerNotify"
  | "agentCreate"
  | "agentArchive"
  /** Every other cutex tool (lib/cutexToolRows: one table of words, targets and result summaries). */
  | "cutex";

export interface TaskRowModel {
  verb: TaskVerb;
  /** The other party: assignee for Director actions, coordinator for deliveries. */
  counterpartId: string | null;
  counterpartName: string | null;
  /**
   * What the call says of a counterpart the sidebar may not hold yet (agent_create: the new agent's project, Profile and
   * model), so its avatar is the tile the sidebar will draw (components/Parties Who `hint`).
   */
  counterpartHint?: { projectId: string | null; profile: string | null; model: string | null } | null;
  /**
   * The counterpart is 「the project's Director」 (the keyword `director` or a projectDirector targetRef, lib/directorTarget),
   * which cutex resolves when it delivers. With no agent in the receipt (an alarm's `resolvedTarget` is null until it fires;
   * a delegation awaiting approval) the row says the role 「本项目主管」, never the keyword as a name and never today's
   * Director (a row is history: the Director may have changed, review 7dca2508 P2-1).
   */
  director?: DirectorTarget | null;
  taskId: string | null;
  assignmentId: string | null;
  /** Title / summary / decision text shown after the tag. */
  text: string | null;
  /** Shown only when the row is expanded (e.g. what a delegation wait received). */
  detail?: string | null;
  /** The list as recorded by this tool call, even when it was empty. */
  alarms?: AlarmHistoryEntry[];
  alarmCancelled?: true;
  /** Requested delay when the host has not confirmed an absolute time. */
  unconfirmedAlarmDelaySeconds?: number;
  /** Set when the call did not simply succeed (refused, failed, uncertain, awaiting the owner). */
  outcome?: TaskRowOutcome | null;
  /**
   * The delegation the call acts on (owner 2026-11-18: a bare `delegation-536a74` says nothing). The row names it
   * by title and target (the store's record, else what this transcript said of it) and opens it on click; the id
   * stays in the tooltip. `label`: the line shows it (false where the row already says it, e.g. agent_delegate).
   */
  delegation?: TaskRowDelegation | null;
  /**
   * agent_tell: whether it wakes the recipient (`wake: true`). The row reads like a received one (owner 2026-12-05): an
   * empty bubble for a 留言 that does not wake, the text bubble and 唤醒 for one that does.
   */
  wake?: boolean;
  /**
   * agent_tell asked to wake but cutex delivered a note (owner 2026-12-11: the sender's row said 唤醒): `loop` = this host's
   * loop guard (two agents woke each other more than WAKE_CHAIN_LIMIT times with no other input), `rateLimited` = the
   * other host's hourly limit of wakes from this host. The row shows 「已降级」 as the received one does.
   */
  wakeDowngraded?: "loop" | "rateLimited" | null;
  /** verb "cutex": the tool's words, targets and short result (lib/cutexToolRows). */
  cutex?: CutexToolCall;
  /**
   * A member create / replace / settings / start receipt's `ultrafastPolicy` (cutex project-profile-ultrafast-policy-v1):
   * the account is set to 总是 in the project; the row says whether 极速 went on, and why not (components/UltrafastReceipt).
   */
  ultrafast?: UltrafastReceipt | null;
}

export interface TaskRowDelegation {
  id: string;
  title: string | null;
  /** The handler: a session reference or a name, as the transcript gave it. */
  target: string | null;
  label: boolean;
  /** An agent_tell revision of it: the link reads 补充委托「title」 (or 补充委托), never the id or the handler. */
  revision?: boolean;
}

/**
 * How a cutex tool call ended when it did not plainly succeed. cutex refusals come back as MCP
 * `isError` and/or a body with `ok: false`, `status` (no_write | response_uncertain |
 * approval_required | conflict), `code` and `detail`.
 */
export interface TaskRowOutcome {
  kind: "failed" | "uncertain" | "approval" | "declined";
  code: string | null;
  detail: string | null;
}

const DIRECTOR_VERB: Record<string, TaskVerb> = {
  create_and_assign: "assign",
  assign: "assign",
  create_revision: "createRevision",
  query: "query",
  accept_result: "accept",
  request_changes: "requestChanges",
  fail_result: "fail",
  cancel: "cancel",
};

const WORKER_VERB: Record<string, TaskVerb> = {
  start: "start",
  report_status: "report",
  block: "block",
  resume: "resume",
  submit: "submit",
  decline: "decline",
  abort_attempt: "abort",
};

const assignmentTasks = new Map<string, string>();
const assignmentAssignees = new Map<string, string>();
/** delegation id → its title (or brief) and handler, learned from the delegate call. */
const delegations = new Map<string, { title: string; target: string | null }>();
/** action_id → what that agent_delegate / agent_create call was, so a later action_status row names it (owner 2026-12-05). */
const actions = new Map<string, ActionRecord>();
onHostSwitch(() => {
  assignmentTasks.clear();
  assignmentAssignees.clear();
  delegations.clear();
  actions.clear();
});

/** An agent_delegate / agent_create call this transcript showed, by its action_id (lib/operationToolRows actionStatus). */
export interface ActionRecord {
  tool: "agent_delegate" | "agent_create";
  /** agent_delegate: the delegation (when the call returned its id), its title and handler. */
  delegationId: string | null;
  title: string | null;
  target: string | null;
  /** agent_create: the new agent's name. */
  name: string | null;
}

export function actionRecord(actionId: string | null): ActionRecord | null {
  return actionId ? (actions.get(actionId) ?? null) : null;
}

/** Remember assignment → task so worker rows (which only carry assignment_id) get the task's #N. */
export function rememberAssignment(assignmentId: string | null | undefined, taskId: string | null | undefined): void {
  if (assignmentId && taskId) assignmentTasks.set(assignmentId, taskId);
}

export function taskIdForAssignment(assignmentId: string | null): string | null {
  return assignmentId ? (assignmentTasks.get(assignmentId) ?? null) : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** A tool call's arguments (shared with the phone: cutex-client toolRows). */
const args = (item: RawItem): Record<string, unknown> => sharedToolArgs(item);

function obj(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export interface AlarmHistoryEntry {
  id: string;
  at: string | null;
  message: string | null;
  state: string | null;
}

function alarmHistoryEntry(value: unknown): AlarmHistoryEntry | null {
  const alarm = obj(value);
  const id = str(alarm?.alarm_id);
  if (!alarm || !id) return null;
  const at = typeof alarm.at === "string" ? Date.parse(alarm.at) : NaN;
  return {
    id,
    at: Number.isFinite(at) ? formatAbsolute(at / 1000) : null,
    message: str(alarm.message),
    state: str(alarm.state),
  };
}

/** Older transcripts also carry the bare array from a list call. */
function alarmListResult(item: RawItem, reply: Record<string, unknown> | null): unknown[] | null {
  if (reply) return reply.ok === true && Array.isArray(reply.result) ? reply.result : null;
  const raw = obj(item.result);
  if (Array.isArray(raw?.structuredContent)) return raw.structuredContent;
  const text = Array.isArray(raw?.content) ? obj(raw.content[0])?.text : null;
  if (typeof text !== "string" || !text.trimStart().startsWith("[")) return null;
  try { return JSON.parse(text) as unknown[]; } catch { return null; }
}

const ALARM_CALLS = new Map<string, "alarm_list" | "alarm_cancel">([
  ["alarm_list", "alarm_list"], ["list_alarms", "alarm_list"],
  ["alarm_cancel", "alarm_cancel"], ["cancel_alarm", "alarm_cancel"], ["pa_reminder_cancel", "alarm_cancel"],
] as const);

export function isAlarmHistoryTool(item: RawItem): boolean {
  if (item.type !== "mcpToolCall" || item.server !== "cutex" || typeof item.tool !== "string") return false;
  return ALARM_CALLS.has(item.tool) || AGENT_TOOL_VERB[item.tool] === "alarmSet";
}

function alarmCall(item: RawItem, tool: "alarm_list" | "alarm_cancel", a: Record<string, unknown>): TaskRowModel {
  const reply = result(item);
  const outcome = taskRowOutcome(item);
  const finished = item.status === "completed" && item.truncated !== true && item.error == null && !outcome;
  const unconfirmed = item.status === "completed" && !outcome ? ALARM_UNCONFIRMED : outcome;
  const id = str(a.alarm_id ?? a.alarmId);
  const call = cutexToolCall(tool, id ? { alarm_id: id } : {}, null)!;
  const model = { verb: "cutex", counterpartId: null, counterpartName: null, taskId: null, assignmentId: null, text: null, cutex: call } as const;
  if (tool === "alarm_cancel") {
    const entry = finished && (reply?.ok === true || reply?.ok === undefined)
      ? alarmHistoryEntry(reply?.result ?? reply)
      : null;
    if (id && entry?.id === id && entry.state === "cancelled") {
      return { ...model, alarmCancelled: true, detail: [entry.at, entry.message].filter(Boolean).join(" · ") || null };
    }
    return { ...model, cutex: { ...call, fullKey: "taskrow.alarmHistory.cancel" }, outcome: unconfirmed };
  }
  const list = finished ? alarmListResult(item, reply) : null;
  const alarms = list?.map(alarmHistoryEntry);
  return alarms?.every((alarm): alarm is AlarmHistoryEntry => alarm !== null)
    ? { ...model, alarms, cutex: { ...call, summary: { key: alarms.length === 1 ? "alarmOne" : "alarmCount", vars: { n: alarms.length } } } }
    : { ...model, outcome: unconfirmed };
}

const ALARM_UNCONFIRMED: TaskRowOutcome = { kind: "uncertain", code: null, detail: null };

function alarmDelaySeconds(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** The host accepts zoned RFC3339 and a legacy local YYYY-MM-DD HH:MM request. */
function formatAlarmTime(at: unknown, allowLocal = false): string | null {
  if (typeof at !== "string") return null;
  const zoned = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.test(at);
  if (!zoned && (!allowLocal || !/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/.test(at))) return null;
  const day = at.slice(0, 10);
  const midnight = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || !midnight.toISOString().startsWith(day)) return null;
  const ms = Date.parse(zoned ? at : `${day}T${at.slice(11)}:00`);
  return Number.isFinite(ms) ? formatAbsolute(ms / 1000) : null;
}

/** A relative delay's absolute time is assigned by the host and preserved on replay. */
function delayedAlarmTime(item: RawItem, alarmId: unknown, delay: number, reply: Record<string, unknown> | null): string | null {
  const id = str(alarmId);
  if (!id || reply?.ok !== true || item.status !== "completed" || item.truncated === true || item.error != null) return null;
  const alarm = reply.result === undefined ? reply : obj(reply.result);
  if (alarm?.alarm_id !== id || (alarm.delay_seconds !== undefined && alarm.delay_seconds !== delay)) return null;
  return formatAlarmTime(alarm.at);
}

/** The tool's JSON result object (structuredContent, else the single text block), if any. */
export function toolResultObject(item: RawItem): Record<string, unknown> | null { return result(item); }
const result = (item: RawItem): Record<string, unknown> | null => sharedToolResult(item);

// tellDelivery (what an agent_tell delivered: a wake, or a wake downgraded to a note) is shared with the phone: cutex-client toolRows.

/**
 * An agent reference is a cutex session id or a unique name. The id may be the short form tool
 * results carry since cutex task 06 (`cutex.…3f9a1c`); `<Who>` resolves it against the sidebar.
 */
function party(ref: string | null): { id: string | null; name: string | null } {
  if (!ref) return { id: null, name: null };
  return isSessionRef(ref) ? { id: ref, name: null } : { id: null, name: ref };
}

/**
 * The delegation id a tool result object carries: `delegation` since cutex prompt revision A8
 * (117b2c8, value `delegation-<hex>`), `delegation_id` before, `ask_id` on the oldest daemons.
 */
export function resultDelegationId(r: Record<string, unknown> | null | undefined): string | null {
  return r ? (str(r.delegation) ?? str(r.delegation_id) ?? str(r.ask_id)) : null;
}

function delegationId(a: Record<string, unknown>, r: Record<string, unknown> | null): string | null {
  return str(a.delegation) ?? str(a.delegation_id) ?? str(a.ask) ?? str(a.ask_id) ?? resultDelegationId(r);
}

/** The delegation's title; `id` may be full or short (the delegate result and later calls can differ). */
function delegationLabel(id: string | null): string | null {
  return id ? (findById(delegations, id)?.title ?? id) : null;
}

/** What this call and this transcript say of the delegation `id` (the row resolves the rest from the store). */
function delegationRef(id: string | null, r: Record<string, unknown> | null, label = true): TaskRowDelegation | null {
  if (!id) return null;
  const seen = findById(delegations, id);
  return { id, title: str(r?.title) ?? seen?.title ?? null, target: str(r?.target_name) ?? str(r?.target) ?? seen?.target ?? null, label };
}

/** A row whose counterpart is the project's Director: the agent the receipt says it went to, else the Director marker. */
function directorRow(base: TaskRowModel, target: DirectorTarget | null, resolved: { id: string | null; name: string | null }): TaskRowModel {
  if (!target) return base;
  const id = resolvedTarget(resolved.id), name = isDirectorKeyword(resolved.name) ? null : resolved.name;
  return id || name ? { ...base, counterpartId: id, counterpartName: id ? null : name } : { ...base, counterpartId: null, counterpartName: null, director: target };
}

function row(verb: TaskVerb, who: { id: string | null; name: string | null }, text: string | null): TaskRowModel {
  return { verb, counterpartId: who.id, counterpartName: who.name, taskId: null, assignmentId: null, text };
}

/** The new agent's project / Profile / model an agent_create call names (top level, or an older `spec`; the project also from its receipt). */
function createHint(a: Record<string, unknown>, r: Record<string, unknown> | null): NonNullable<TaskRowModel["counterpartHint"]> {
  const spec = obj(a.spec);
  const receipt = obj(obj(r?.outcome)?.receipt);
  return { projectId: str(a.project_id) ?? str(spec?.project_id) ?? str(receipt?.project_id), profile: str(a.profile) ?? str(spec?.profile), model: str(a.model) ?? str(spec?.model) };
}

/** Delegation, note, alarm and agent-lifecycle calls (new and old tool names). */
function agentToolRow(item: RawItem, tool: string, a: Record<string, unknown>): TaskRowModel | null {
  const kind = AGENT_TOOL_VERB[tool];
  const history = kind === "delegate" || kind === "agentCreate" ? agentActionHistory(item) : null;
  const r = history ? history.reply : result(item);
  const none = { id: null, name: null };
  switch (kind) {
    case "delegate": {
      const target = party(str(a.target));
      const who = { id: str(r?.target_id) ?? target.id, name: str(r?.target) ?? target.name };
      const title = str(a.title) ?? str(r?.title);
      const brief = str(a.text);
      const id = history ? history.delegationId : resultDelegationId(r);
      const label = title ?? brief;
      const toDirector = directorTargetOf(a.target, a, r);
      // To the project's Director: remember the agent cutex says it went to, never the keyword as a handler's name.
      const handler = toDirector ? (resolvedTarget(str(r?.target_id)) ?? (isDirectorKeyword(r?.target) ? null : str(r?.target))) : (who.name ?? who.id);
      if (id && label) delegations.set(id, { title: label, target: handler });
      const action = history ? history.actionId : str(a.action_id) ?? str(r?.action_id);
      if (action) actions.set(action, { tool: "agent_delegate", delegationId: id, title: label, target: handler, name: null });
      const delegated = { ...row("delegate", who, [title, brief].filter(Boolean).join("\n\n") || null), delegation: delegationRef(id, r, false) };
      return directorRow(delegated, toDirector, { id: str(r?.target_id), name: str(r?.target) });
    }
    case "delegationWait": {
      const list = a.delegations ?? a.asks;
      const ids = Array.isArray(list) ? list.map(str).filter((x): x is string => !!x) : [];
      // Answers that arrived in this wait are the row's text (expand to read them).
      const results = r?.results;
      const answers = (Array.isArray(results) ? results : []).flatMap((entry) => {
        const e = obj(entry);
        const answer = str(e?.answer);
        if (!e || !answer) return [];
        const label = str(e.title) ?? delegationLabel(resultDelegationId(e));
        return [label ? `${label}: ${answer}` : answer];
      });
      // The line only says it waited (the delegation card shows the result); expanding shows what came.
      return { ...row("delegationWait", none, null), detail: answers.join("\n\n") || ids.map(delegationLabel).join(", ") || null };
    }
    case "close": {
      const outcome = str(a.outcome);
      const verb: TaskVerb = outcome === "stop" ? "delegationStop" : outcome === "accepted" ? "delegationAccept" : outcome === "abandoned" ? "delegationAbandon" : outcome === "changes_requested" ? "delegationChanges" : "delegationClose";
      return { ...row(verb, none, str(a.note)), delegation: delegationRef(delegationId(a, r), r) };
    }
    case "delegationStop":
      return { ...row(kind, none, null), delegation: delegationRef(delegationId(a, r), r) };
    case "delegationReopen":
    case "delegationResume":
    case "delegationAwait":
      return { ...row(kind, none, str(a.note)), delegation: delegationRef(delegationId(a, r), r) };
    case "overlengthRead":
      // The full text of an overlength message (doc- id; r214 name document_read).
      return row(kind, none, str(r?.text) ?? str(a.id) ?? str(a.document_id));
    case "delegationRead":
      // view "details": the delegation's status, not its result — 查看委托状态, never 读取委托结果 / a result text.
      if (str(a.view) === "details" || str(r?.view) === "details") return { ...row("delegationDetails", none, null), delegation: delegationRef(delegationId(a, r), r) };
      return { ...row(kind, none, str(r?.text)), delegation: delegationRef(delegationId(a, r), r) };
    case "delegationProgress":
      return { ...row(kind, none, str(a.text)), delegation: delegationRef(delegationId(a, r), r) };
    case "questionAnswer": {
      const answers = Object.values(obj(a.answers) ?? {}).flatMap((entry) => {
        const list = obj(entry)?.answers;
        return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
      });
      return row(kind, none, answers.join("; ") || null);
    }
    case "tell": {
      const to = party(str(a.to));
      const sent = party(str(r?.to));
      // A revision of a delegation goes to its handler: name the delegation too.
      const revision = str(a.delegation);
      const ref = revision ? delegationRef(revision, r) : null;
      const told = { ...row(ref ? "tellRevision" : kind, { id: sent.id ?? to.id, name: str(r?.name) ?? to.name }, str(a.text)), delegation: ref ? { ...ref, revision: true } : null, ...tellDelivery(a, r) };
      const toDirector = ref ? null : directorTargetOf(a.to, a, r);
      return directorRow(told, toDirector, { id: sent.id, name: str(r?.name) ?? sent.name });
    }
    case "alarmSet": {
      const hasAt = a.at != null;
      const delay = hasAt ? null : alarmDelaySeconds(a.delay_seconds);
      const outcome = taskRowOutcome(item);
      const at = hasAt ? formatAlarmTime(a.at, true)
        : delay !== null && !outcome ? delayedAlarmTime(item, a.alarm_id, delay, r) : null;
      const message = str(a.message);
      const toDirector = directorTargetOf(a.to, a, r);
      const model = row(kind, party(str(a.to)), [at, message].filter(Boolean).join(" · ") || null);
      const unconfirmedDelay = delay !== null && !at && (outcome?.kind === "uncertain" || (!outcome && item.status === "completed"));
      const alarm = unconfirmedDelay ? { ...model, unconfirmedAlarmDelaySeconds: delay, outcome: outcome ?? ALARM_UNCONFIRMED } : model;
      return directorRow(alarm, toDirector, { id: str(r?.resolvedTarget), name: null });
    }
    // 通知主人 · <text> (owner 2026-11-29): a compact row instead of 「调用工具 cutex.owner_notify」.
    case "ownerNotify":
      return row(kind, none, str(a.text) ?? str(a.message) ?? str(a.title));
    case "agentCreate": {
      const name = str(a.name) ?? str(obj(a.spec)?.name);
      // Management receipt: outcome.receipt.result.agent (older bodies: a flat cutex_session_id).
      const created = obj(obj(obj(r?.outcome)?.receipt)?.result);
      const agent = obj(created?.agent);
      // agent-create-task-delegation: the task went to the new agent as a delegation; remember its id
      // so later delegation_* rows show the task instead of a bare id.
      const task = str(a.task);
      const delegation = history ? history.delegationId : str(obj(created?.delegation)?.delegation);
      if (delegation && task) delegations.set(delegation, { title: task, target: name });
      const action = history ? history.actionId : str(a.action_id) ?? str(r?.action_id);
      if (action) actions.set(action, { tool: "agent_create", delegationId: history?.delegationId ?? null, title: null, target: null, name });
      return { ...row(kind, { id: str(agent?.cutex_session_id) ?? str(r?.cutex_session_id), name }, task), counterpartHint: createHint(a, r) };
    }
    case "agentArchive":
      return row(kind, party(str(a.agent) ?? str(a.cutex_session_id) ?? str(a.target) ?? str(a.name)), null);
    case "management": {
      const op = str(a.operation);
      if (op === "create") return { ...row("agentCreate", { id: null, name: str(obj(a.spec)?.name) }, null), counterpartHint: createHint(a, r) };
      if (op === "close") return row("agentArchive", party(str(a.cutex_session_id)), null);
      return null;
    }
    default:
      return null;
  }
}

/**
 * The refusal / failure / uncertainty a cutex tool result reports, or null when it succeeded.
 * Bus tools answer `{ok: false, status, code, detail}`. The Management tools (agent_create,
 * agent_archive, member_runtime, member_replace, director_rotate) answer their own envelope:
 * `{schema, action_id, outcome}` with outcome `{status: "no_write", code, detail}`,
 * `{status: "owner_action_required", failure: {code, detail, …}}` or `{status: "complete", receipt}`.
 */
export function taskRowOutcome(item: RawItem): TaskRowOutcome | null {
  const runtime = paRuntimeHistory(item);
  if (runtime) return runtimeOutcome(runtime);
  const history = agentActionHistory(item);
  if (history) {
    const outcome = agentActionOutcome(history.state, history.task);
    return outcome ? { ...outcome, code: history.code } : null;
  }
  const raw = obj(item.result);
  const r = result(item);
  const envelope = obj(r?.outcome);
  const failure = obj(envelope?.failure);
  const error = r?.error;
  const status = str(envelope?.status) ?? str(r?.status);
  const state = str(r?.state);
  const code = str(failure?.code) ?? str(envelope?.code) ?? str(r?.code) ?? str(obj(error)?.code);
  // A plain-text (non-JSON) error body is the detail itself.
  const first = Array.isArray(raw?.content) ? obj(raw.content[0]) : null;
  const plain = !r && typeof first?.text === "string" ? str(first.text) : null;
  // The item-level error comes last: the Claude adapter's is always "Cutex tool returned an error".
  const detail =
    str(failure?.detail) ?? str(envelope?.detail) ?? str(r?.detail) ?? str(r?.message) ?? str(error) ?? str(obj(error)?.message) ?? plain ?? str(obj(item.error)?.message);
  if (status === "approval_required" || code === "approval_required" || state === "pendingReview") return { kind: "approval", code, detail };
  // The owner turned the request down: declined, not a failure of the call.
  if (status === "approval_denied" || code === "approval_denied") return { kind: "declined", code, detail };
  // Management and the browser relay use different codes for the same unconfirmed result.
  if (status === "response_uncertain" || status === "outcome_unknown" || code === "response_uncertain" || code === "outcome_unknown") {
    return { kind: "uncertain", code, detail };
  }
  const itemStatus = item.status;
  const refused = status === "no_write" || status === "owner_action_required";
  if (refused || r?.ok === false || raw?.isError === true || itemStatus === "failed" || itemStatus === "errored" || itemStatus === "declined") {
    if (plain && isAlarmHistoryTool(item)) return { kind: "failed", code: "alarm_error_text", detail: null };
    return { kind: "failed", code, detail };
  }
  return null;
}

/**
 * The unfinished agent_create a tool row stands for (design 028 (d)): the call's own action when it
 * ended `owner_action_required`, or the older action a refused create names as still holding the name
 * (`unresolved_agent_reservation: unfinished action 'auto-…' …`). null otherwise.
 */
export function unfinishedCreateAction(item: RawItem): string | null {
  if (String(item.tool ?? "") !== "agent_create") return null;
  const r = result(item);
  const envelope = obj(r?.outcome);
  const status = str(envelope?.status);
  const own = str(r?.action_id);
  if (status === "owner_action_required" && own) return own;
  const detail = str(obj(envelope?.failure)?.detail) ?? str(envelope?.detail) ?? "";
  const named = /unfinished action '([A-Za-z0-9._:/@-]{1,256})'/.exec(detail);
  return named ? named[1]! : null;
}

/**
 * The full text a failed tool call returned (its text content blocks, else the item-level error
 * message), for the expanded row and copying; null when the call didn't fail or said nothing.
 */
export { ATTACHMENT_FORWARD_DENIED };

export function toolErrorText(item: RawItem): string | null {
  if (agentActionHistory(item)?.legacyOwnerAction) return null;
  const raw = obj(item.result);
  const blocks = Array.isArray(raw?.content) ? raw.content.map(obj).filter((b) => typeof b?.text === "string").map((b) => b!.text as string) : [];
  const structured = obj(raw?.structuredContent);
  // Dynamic tool calls (Claude agents' other tools) carry their text in contentItems.
  const items = Array.isArray(item.contentItems) ? item.contentItems.map(obj).filter((c) => typeof c?.text === "string").map((c) => c!.text as string) : [];
  const body = blocks.join("\n").trim() || (structured ? JSON.stringify(structured) : "") || items.join("\n").trim();
  // The item-level message only when the body is empty (the Claude adapter's is generic).
  const text = body || str(obj(item.error)?.message) || str(item.error);
  return text ? prettyJson(text) : null;
}

/** A pretty-printed JSON body (one line in → indented out); other text unchanged. */
function prettyJson(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return text;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return text;
  }
}

/** Cheap and pure renderer matching: parsing a row can populate transcript lookup caches. */
export function isTaskServiceTool(item: RawItem): boolean {
  return item.type === "mcpToolCall" && item.server === "cutex" && Object.values(TASK_TOOLS).some((name) => name === item.tool);
}

/** The owner images an agent_delegate / agent_tell call forwards (owner-attachment-forward-v1; art- IDs are not images). */
export function forwardedRefsOf(item: RawItem): string[] {
  if (item.type !== "mcpToolCall" || item.server !== "cutex" || (item.tool !== "agent_delegate" && item.tool !== "agent_tell")) return [];
  return toolAttachmentRefs(args(item));
}

export function isAgentTaskTool(item: RawItem): boolean {
  return item.type === "mcpToolCall" && item.server === "cutex" && typeof item.tool === "string" && (Object.prototype.hasOwnProperty.call(AGENT_TOOL_VERB, item.tool) || ALARM_CALLS.has(item.tool) || hasCutexToolRow(item.tool));
}

/** A cutex task-service or delegation tool call, or null for any other item. */
export function taskToolRow(item: RawItem): TaskRowModel | null {
  const model = taskToolRowBase(item);
  if (!model) return null;
  const ultrafast = ultrafastReceiptOfCall(String(item.tool ?? ""), args(item), result(item));
  const outcome = taskRowOutcome(item) ?? model.outcome ?? (model.verb === "alarmSet" && item.status === "completed" && item.truncated === true ? ALARM_UNCONFIRMED : null);
  return { ...model, outcome, ...(ultrafast ? { ultrafast } : {}) };
}

function taskToolRowBase(item: RawItem): TaskRowModel | null {
  if (item.type !== "mcpToolCall" || item.server !== "cutex") return null;
  // Pass through the approvals renderer to the safe runtime row in TimelineOutlet.
  if (isPaDirectorRuntimeTool(item)) return null;
  const tool = String(item.tool ?? "");
  const a = args(item);
  if (Object.prototype.hasOwnProperty.call(AGENT_TOOL_VERB, tool)) return agentToolRow(item, tool, a);
  const alarm = ALARM_CALLS.get(tool);
  if (alarm) return alarmCall(item, alarm, a);
  const call = cutexToolCall(tool, a, result(item));
  if (call) return { verb: "cutex", counterpartId: call.who?.id ?? null, counterpartName: call.who?.name ?? null, taskId: null, assignmentId: null, text: null, cutex: call };
  const op = str(a.operation) ?? "";
  const assignmentId = str(a.assignment_id) ?? str((a.selector as Record<string, unknown> | undefined)?.assignment_id);
  let verb: TaskVerb | undefined;
  if (tool === TASK_TOOLS.director || tool === TASK_TOOLS.terminal) verb = DIRECTOR_VERB[op];
  else if (tool === TASK_TOOLS.worker) verb = WORKER_VERB[op];
  else if (tool === TASK_TOOLS.read) verb = "read";
  if (!verb) return null;
  const taskId = str(a.task_id) ?? str((a.selector as Record<string, unknown> | undefined)?.task_id) ?? taskIdForAssignment(assignmentId);
  rememberAssignment(assignmentId, taskId);
  const assignee = str(a.assignee_cutex_session_id);
  if (assignmentId && assignee) assignmentAssignees.set(assignmentId, assignee);
  return {
    verb,
    // Decisions carry only the assignment id; reuse the assignee seen when it was assigned.
    counterpartId: assignee ?? (assignmentId ? (assignmentAssignees.get(assignmentId) ?? null) : null),
    counterpartName: null,
    taskId,
    assignmentId,
    text: str(a.summary) ?? str(a.decision_reference) ?? str(a.result_reference),
  };
}

/** A tool call's arguments / JSON result object (shared with lib/delegations). */
export { args as toolArgs, result as toolResult };

/** A task assignment / follow-up delivered to this agent (cutex.task-*.v1 views), or null. */
export function taskDeliveryRow(message: ExternalMessage): TaskRowModel | null {
  if (message.schema !== "cutex.task-assignment.v1" && message.schema !== "cutex.task-followup.v1") return null;
  const d = message.data;
  const assignmentId = str(d.assignmentId);
  const taskId = str(d.taskId);
  rememberAssignment(assignmentId, taskId);
  return {
    verb: message.schema === "cutex.task-assignment.v1" ? "received" : "changesRequested",
    counterpartId: str(d.coordinatorCutexSessionId),
    counterpartName: str(d.coordinatorName),
    taskId,
    assignmentId,
    text: str(d.title) ?? str(d.decisionReference),
  };
}

/**
 * What a task delivery's bubble shows (owner 2026-12-05, gallery P6): the words the coordinator wrote, not the
 * model-facing protocol around them. cutex's task service (removed in r219) wrapped them as
 * 「Message Type: TASK_SERVICE_ASSIGNMENT … Summary:\n<words>\nOpaque Contract: …」 (`Payload:` / `Decision Reference:` in
 * other versions); a 「[task … · assignment …] from …」 first line is dropped too. Nothing left: the view's title.
 */
export function taskDeliveryBody(message: ExternalMessage): string {
  return taskDeliveryText(message.text ?? "", message.data);
}
