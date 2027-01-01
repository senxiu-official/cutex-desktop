// A personal assistant's conversation as a chat (owner 2026-12-05): the assistant's continuous text is ONE left bubble
// (tables, code blocks, pictures and formulas inside it: owner 2026-12-20), tool calls and reasoning are a faint line
// between bubbles (「查了日程、查了天气 · 3 步 ›」), cards stay as they are.
// Pure parts here (components/Timeline + components/WorkGroup draw them; lib/paChatContext says a timeline is one).
//
// The segments come from lib/workGroups segmentEntries: a work group already ends at the next agent text, so the only
// thing left to do is join agent texts that follow each other with nothing between them (hidden reasoning, a row the
// timeline skips) into one entry: one bubble that keeps growing while the reply streams, and ends when a tool call
// (a work group) or anything else comes.
import type { MessageKey } from "../i18n";
import { serviceEnvironmentHistoryItem } from "./serviceEnvironmentHistory";
import { isDirectorKeyword } from "./directorTarget";
import type { RawItem, TimelineEntry } from "./timeline";
import type { Segment, StepEntry } from "./workGroups";
import { claudeToolWords } from "./claudeToolRows";
import { cutexToolName } from "./interactionTools";
import { readActionStatus } from "./paProjectCreation";
import { directorRuntimeCall, isPaDirectorRuntimeTool } from "./paDirectorRuntimeHistory";
import { agentToolVerbs, isAlarmHistoryTool, taskToolRow, toolArgs, toolResultObject } from "./taskRows";
import { callSummaryKey, callWordsKey, cutexToolCall, fillToolPhrase, hasCutexToolRow, type CutexToolCall } from "./cutexToolRows";
import { approvalOutcome } from "./workGroups";
import { agentActionHistory } from "./agentActionHistory";
import { toolHistoryTitle } from "./toolHistoryTitle";

type AgentEntry = Extract<TimelineEntry, { kind: "agent" }>;
/** A joined run's entry: `runPrefix` is the text of the run before its last item (withRunPrefix puts it back in front
 *  of the last item's live text while it streams). */
export type RunEntry = AgentEntry & { runPrefix?: string };

/** A text run joined into one bubble: the entry carries the run's LAST item id (reply actions, fold, 已回复 key on the
 *  final reply) and the joined text; `runKey` is the run's first item, so its row keeps one React key as it grows. */
export type ChatSegment = Segment | { kind: "entry"; entry: RunEntry; gathered?: undefined; runKey: TimelineEntry; runIds: string[] };

const joinTexts = (texts: readonly string[]): string => texts.map((x) => x.trim()).filter(Boolean).join("\n\n");

const isAgent = (s: Segment): s is { kind: "entry"; entry: AgentEntry } => s.kind === "entry" && s.entry.kind === "agent" && !s.gathered;

/** Consecutive agent texts of one turn → one entry (texts joined by a blank line); everything else unchanged. */
export function mergeTextRuns(segments: readonly Segment[]): ChatSegment[] {
  const out: ChatSegment[] = [];
  let run: AgentEntry[] = [];
  const flush = () => {
    if (run.length === 1) out.push({ kind: "entry", entry: run[0]! });
    else if (run.length > 1) {
      const last = run.at(-1)!;
      const runPrefix = joinTexts(run.slice(0, -1).map((e) => e.text));
      out.push({ kind: "entry", entry: { ...last, text: joinTexts([runPrefix, last.text]), runPrefix }, runKey: run[0]!, runIds: run.map((e) => e.id) });
    }
    run = [];
  };
  for (const seg of segments) {
    if (isAgent(seg) && (!run.length || run[0]!.turnId === seg.entry.turnId)) {
      run.push(seg.entry);
      continue;
    }
    flush();
    if (isAgent(seg)) run.push(seg.entry);
    else out.push(seg);
  }
  flush();
  return out;
}

/** The entry to draw for a joined run whose last item streams: the live last text after the run's earlier text. */
export function withRunPrefix<E extends TimelineEntry>(initial: E, streamed: E): E {
  const prefix = (initial as RunEntry).runPrefix;
  if (!prefix || streamed === initial || streamed.kind !== "agent") return streamed;
  return { ...streamed, text: joinTexts([prefix, streamed.text]), runPrefix: prefix } as E;
}

// ── the line between bubbles ────────────────────────────────────────────────────────────────────────────────────

/** What a step did, in the chat's words. `tool`: an unknown tool, named. */
export type StepAction = "calendar" | "weather" | "route" | "map" | "mail" | "web" | "booking" | "command" | "files" | "subtask" | "thinking" | "tool" | "image"
  // cutex's own tools (personal assistant, Director side of requests, a few bus tools) — fix 2026-12-05
  | "requestRead" | "requestDraft" | "requestRevise" | "requestCancel" | "requestVerify" | "requestFollowup" | "requestRespond"
  | "projectRead" | "projectManage" | "memoryRead" | "memoryWrite" | "routineRead" | "routineManage" | "briefRead" | "briefWrite"
  | "briefSchedule" | "reminderSet" | "reminderCancel" | "messagesRead" | "messageSend" | "messageReply" | "ownerNotes" | "selfRead"
  | "selfChange" | "writeCheck" | "contactAssistant" | "notifyOwner" | "createMember" | "browser";

/**
 * cutex's own tools by name (cutex agent_bus/tool_policy.rs). Looked up before the word guesses below: their names
 * would mislead them (pa_memory_search is no web search, pa_schedule_* are the assistant's routines, not a calendar).
 */
const CUTEX_ACTIONS: Readonly<Record<string, StepAction>> = {
  pa_request_read: "requestRead", pa_request_list: "requestRead", director_request_list: "requestRead", director_request_image_read: "requestRead",
  pa_request_prepare: "requestDraft", pa_request_revise: "requestRevise", pa_request_cancel: "requestCancel",
  pa_request_verify: "requestVerify", pa_request_followup_set: "requestFollowup", director_request_respond: "requestRespond",
  pa_project_list: "projectRead", pa_project_read: "projectRead", pa_project_roles: "projectRead", pa_project_action_status: "projectRead",
  pa_project_manage: "projectManage",
  pa_memory_search: "memoryRead", pa_memory_write: "memoryWrite",
  pa_agenda_read: "calendar",
  pa_schedule_list: "routineRead", pa_schedule_read: "routineRead", pa_schedule_history: "routineRead", pa_schedule_manage: "routineManage",
  pa_brief_read: "briefRead", pa_brief_write: "briefWrite", pa_brief_schedule_set: "briefSchedule",
  pa_reminder_set: "reminderSet", alarm_set: "reminderSet", set_alarm: "reminderSet",
  pa_reminder_cancel: "reminderCancel", alarm_cancel: "reminderCancel", cancel_alarm: "reminderCancel",
  pa_communication_inbox: "messagesRead", pa_communication_read: "messagesRead", pa_contact_inbox: "messagesRead",
  pa_communication_send: "messageSend", agent_tell: "messageSend",
  pa_communication_respond: "messageReply", pa_contact_reply: "messageReply",
  pa_owner_notes_read: "ownerNotes", pa_owner_instruction_read: "ownerNotes",
  pa_self: "selfRead", pa_self_action_read: "selfRead", pa_self_actions: "selfRead", pa_lifecycle_actions: "selfRead",
  pa_self_action: "selfChange",
  pa_file_write_check: "writeCheck",
  director_contact_assistant: "contactAssistant",
  owner_notify: "notifyOwner",
  agent_create: "createMember",
  browser_open: "browser", browser_visit: "browser", browser_navigate: "browser", browser_read: "browser", browser_find: "browser",
  browser_act: "browser", browser_screenshot: "browser", browser_list: "browser", browser_claim: "browser", browser_release: "browser",
  browser_script: "browser", browser_script_reset: "browser", browser: "browser",
};

/** The words of a cutex tool's existing timeline row, for the chat line (null: none). */
function existingRowWords(tool: string, item: RawItem): CutexToolCall | null {
  const plain = (fullKey: string, who: CutexToolCall["who"] = null): CutexToolCall => ({ tool, key: "", fullKey, event: "task", who, project: null, name: null, summary: null });
  if (Object.prototype.hasOwnProperty.call(agentToolVerbs(), tool)) {
    const task = taskToolRow(item);
    if (!task || task.verb === "cutex") return null;
    // The project's Director (lib/directorTarget): the keyword stands in the slot; callText says 「本项目主管」.
    const who = task.counterpartId || task.counterpartName ? { id: task.counterpartId, name: task.counterpartName } : task.director ? { id: null, name: "director" } : null;
    return plain(task.verb === "alarmSet" && !who ? "taskrow.alarmSetSelf" : `taskrow.${task.verb}`, who);
  }
  if (tool === "agent_list") return plain("conversation.tools.agents");
  if (tool === "artifact_read") return plain("conversation.tools.artifactRead");
  if (tool === "action_status") return plain("conversation.tools.actionStatus");
  if (tool === "member_runtime") {
    const change = toolArgs(item).change;
    return plain(change === "online" || change === "offline" || change === "restart" ? `conversation.tools.memberRuntime.${change}` : "conversation.tools.memberRuntime");
  }
  return null;
}

/** A tool's name for people when nothing better is known: no `cutex.` / `mcp__<server>__` in front. */
export function bareToolName(item: RawItem): string {
  const name = toolName(item);
  const mcp = /^mcp__[^_]+(?:_[^_]+)*?__(.+)$/.exec(name);
  return (mcp?.[1] ?? name).replace(/^cutex\./, "");
}

/** Tool names → action, first match wins (server and tool name together, lower case). */
const ACTION_WORDS: [RegExp, StepAction][] = [
  [/calendar|event|schedule|agenda/, "calendar"],
  [/weather|forecast/, "weather"],
  [/route|direction|commute|transit/, "route"],
  [/\bmaps?\b|place|geo|location|nearby/, "map"],
  [/e?mail|inbox|outlook/, "mail"],
  [/search|browse|fetch|web/, "web"],
  // Whole words only: a bookmark, a notebook or a sort order is no booking. The words say a booking tool was called,
  // never that a booking was made (no receipt is read here).
  [/reserv|\bbook(?:s|ing|ings)?\b|\borders?\b/, "booking"],
];

/** The last part of a path ("" for none). */
const fileName = (path: unknown): string => (typeof path === "string" ? path.split(/[\\/]/).filter(Boolean).pop() ?? "" : "");

function toolName(item: RawItem): string {
  return String((item as { tool?: unknown }).tool ?? "") || item.type;
}

/** One step's action (and, for an unknown tool, its name). */
/**
 * How a chat line names an agent / a project a cutex tool row targets (components hand in the conversation host's
 * names, lib/stepNames): a session id or name → the agent's name; a project id → its display name.
 */
export interface StepNames { agent(ref: string): string; project(id: string): string }
const RAW_NAMES: StepNames = { agent: (ref) => ref, project: (id) => id };

export function stepAction(step: StepEntry): { action: StepAction; name?: string; words?: string; call?: CutexToolCall } {
  if (step.kind === "reasoning") return { action: "thinking" };
  const item = serviceEnvironmentHistoryItem(step.item);
  switch (item.type) {
    case "commandExecution":
      return { action: "command" };
    case "fileChange":
      return { action: "files" };
    case "webSearch":
      return { action: "web" };
    case "collabAgentToolCall":
      return { action: "subtask" };
    case "imageView":
      // 看了图片 + the file's name, as the ordinary row says it (gallery review 2026-12-05).
      return { action: "image", name: fileName(item.path) };
  }
  const title = toolHistoryTitle(item);
  if (title) return { action: "tool", words: title };
  if (isPaDirectorRuntimeTool(item)) return { action: "tool", call: directorRuntimeCall(item) };
  const management = agentActionHistory(item);
  if (management?.query) {
    return { action: "tool", words: management.tool === "agent_create" ? "conversation.tools.actionStatus.create"
      : management.tool === "agent_delegate" ? "conversation.tools.actionStatus.delegate" : "conversation.tools.actionStatus" };
  }
  const cutex = cutexToolName(item);
  if (isAlarmHistoryTool(item)) {
    const task = taskToolRow(item);
    if (task?.cutex) {
      const words = task.alarmCancelled ? "taskrow.alarmHistory.cancelled" : task.outcome ? `taskrow.outcome.${task.outcome.kind}` : undefined;
      return { action: "tool", call: task.cutex, ...(words ? { words } : {}) };
    }
  }
  const known = cutex !== null ? CUTEX_ACTIONS[cutex] : undefined;
  if (known) return { action: known };
  // The other cutex tools (lib/cutexToolRows): the timeline row's words with its targets as plain text.
  // Do not parse a large roster receipt for a tool the generic call table cannot render.
  const call = cutex !== null && hasCutexToolRow(cutex) ? cutexToolCall(cutex, toolArgs(item), toolResultObject(item)) : null;
  if (call) return { action: "tool", name: bareToolName(item), call };
  // A cutex tool whose timeline row already has words (delegations, agent_list …): the chat line says the same.
  const row = cutex !== null ? existingRowWords(cutex, item) : null;
  if (row) return { action: "tool", name: bareToolName(item), call: row };
  if (management?.tool === "agent_delegate") return { action: "tool", words: "delegations.action.delegate" };
  if (management?.tool === "agent_create") return { action: "createMember" };
  // A Claude tool with a row of its own says what its row says (lib/claudeToolRows, one table): no 「用了 Read」.
  const claude = claudeToolWords(item);
  if (claude) return { action: "tool", name: bareToolName(item), words: claude };
  const server = String((item as { server?: unknown; namespace?: unknown }).server ?? (item as { namespace?: unknown }).namespace ?? "");
  const tool = toolName(item);
  if (/^(Task|Agent)$/.test(tool)) return { action: "subtask" };
  const words = `${server} ${tool}`.toLowerCase().replace(/[._-]+/g, " ");
  const hit = ACTION_WORDS.find(([re]) => re.test(words));
  // cutex's tools are never guessed from their words (pa_memory_search is no web search): an unknown one is named.
  return hit && cutex === null ? { action: hit[1] } : { action: "tool", name: bareToolName(item) };
}

/** A step row's words in a chat (components/PlainToolRow): its action, or null for an unknown tool (the row keeps
 *  「调用工具」 with the bare name). */
export function stepPhrase(item: RawItem, t: T, running: boolean, names: StepNames = RAW_NAMES): string | null {
  const a = stepAction({ kind: "tool", id: item.id, turnId: "", item } as StepEntry);
  return a.action === "tool" && !a.words && !a.call ? null : stepText(a, t, running, names);
}

export type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const actionText = (a: { action: StepAction; name?: string }, t: T, running: boolean): string =>
  t(`paChat.step.${a.action}.${running ? "running" : "done"}` as MessageKey, { name: a.name ?? "" }).trim();

/**
 * A finished step whose result waits on the owner or stopped (owner 2026-12-05: 「被拦下」「需要审批」「被拒绝」 vanished
 * into 「N 步」): a cutex call that answered approval_required / approval_denied, or a project action reported as
 * awaiting approval, blocked or denied. In a personal assistant's chat such a step is not folded into the line between
 * bubbles: it stands as its own row, which already says it (amber shield, the reason). Null: an ordinary step.
 */
export function stepAttention(item: RawItem): "approval" | "blocked" | "denied" | null {
  const approval = approvalOutcome(item);
  if (approval) return approval === "required" ? "approval" : "denied";
  if (item.type !== "mcpToolCall" || item.status === "inProgress" || cutexToolName(item) === null) return null;
  const action = readActionStatus(toolResultObject(item));
  if (!action) return null;
  if (action.blocked !== null) return "blocked";
  return action.state === "approvalRequired" ? "approval" : action.state === "denied" ? "denied" : null;
}

/** A step's words: its row's label for a Claude tool with a row (the same words in the line and live), else its action's. */
const stepText = (a: { action: StepAction; name?: string; words?: string; call?: CutexToolCall }, t: T, running: boolean, names: StepNames = RAW_NAMES): string =>
  a.call ? [callText(a.call, t, names), a.words && t(a.words as MessageKey)].filter(Boolean).join(" · ") : a.words ? t(a.words as MessageKey) : actionText(a, t, running);

/** A cutex tool row's words as plain text (its targets by name; an empty slot goes with its space). */
export function callText(call: CutexToolCall, t: T, names: StepNames = RAW_NAMES): string {
  // `director` is cutex's keyword for the project's Director, never an agent's name (owner 2026-12-13).
  const who = call.who ? (!call.who.id && isDirectorKeyword(call.who.name) ? t("taskrow.projectDirector") : names.agent(call.who.id ?? call.who.name ?? "")) : "";
  const text = fillToolPhrase(t(callWordsKey(call) as MessageKey), { who, project: call.project ? names.project(call.project) : "", name: call.name ?? "" });
  return call.key === "alarmList" && call.summary ? `${text} · ${t(callSummaryKey(call.summary) as MessageKey, call.summary.vars)}` : text;
}

/** At most this many actions are named on the line; more read 「…」. */
const NAMED = 3;

function workStepAction(step: StepEntry) {
  const action = stepAction(step);
  // Alarm rows keep their reply's wording. The work group supplies approval attention from live state.
  return action.words === "taskrow.outcome.approval" ? { ...action, words: undefined } : action;
}

/**
 * The line for a run of steps: 「查了日程、查了天气 · 3 步」 (one step: just its action). While the last step runs,
 * `live` names it instead (「正在查天气…」). Reasoning is named only when the run has nothing else.
 */
export function chatWorkLine(steps: readonly StepEntry[], t: T, live: boolean, names: StepNames = RAW_NAMES): string {
  if (live) {
    const last = steps.at(-1);
    return last ? `${stepText(workStepAction(last), t, true, names)}…` : "";
  }
  const actions = steps.map(workStepAction);
  const named = actions.some((a) => a.action !== "thinking") ? actions.filter((a) => a.action !== "thinking") : actions;
  const texts = [...new Set(named.map((a) => stepText(a, t, false, names)))];
  const shown = texts.slice(0, NAMED).join(t("paChat.join")) + (texts.length > NAMED ? "…" : "");
  return steps.length > 1 ? `${shown} · ${t("paChat.steps", { n: steps.length })}` : shown;
}
