// Folding of tool steps (DESIGN §4.14). Consecutive foldable items (tools, and reasoning with text)
// form a work group. A non-foldable item after it — agent text (commentary / final answer), a user
// message, an agent-bus message — closes the group: it renders as one summary line. A group with
// nothing after it (still running, or the tail of a finished / interrupted turn) stays open: newest
// steps + "N earlier". Pure, so it is unit-tested.
import { historyActionFailure } from "./actionFailure";
import { agentActionHistory } from "./agentActionHistory";
import { agendaToolHistory } from "./agendaToolHistory";
import { approvalOfTool } from "./approvals";
import { artifactManagementHistory } from "./artifactManagementHistory";
import { browserFileOutcome } from "./browserFileTimeline";
import { browserBatchHistory, browserDialogRefusal, browserHistoryArgs, browserHistoryErrorCode, browserHistoryToolName } from "./browserToolHistory";
import { isClaudeAgentTool } from "./claudeTasks";
import { isExternalSubagentTool } from "./externalSubagentTool";
import { itemMedia } from "./itemMedia";
import { isJobTool, jobToolFailure } from "./jobToolHistory";
import { paRuntimeHistory } from "./paRuntimeHistory";
import type { PaRuntimeResult } from "./paRuntimeResult";
import { mergeRepeatedReasoning, reasoningText, type ReasoningEntry } from "./reasoning";
import { taskRowOutcome, taskToolRow, toolResult } from "./taskRows";
import { managementHistory } from "./managementHistory";
import type { RawItem, TimelineEntry } from "./timeline";
import { isMaintenanceTool, isQuotaGuardTool } from "./toolHistoryTitle";
import { reviewedToolHistory } from "./reviewedToolHistory";
import { changeAsDiff, changeRecords, countChange } from "./turnSummary";

export interface WorkSummary {
  commands: number;
  /** Distinct files touched by fileChange items. */
  files: number;
  /** MCP / dynamic / web-search / image tools. */
  tools: number;
  /** collabAgentToolCall items (sub-agent spawn / message / wait …) and Claude Agent / Task calls. */
  agents: number;
  failed: number;
  /** Sum of command durations, ms (null when none reported). */
  durationMs: number | null;
  /** Reasoning steps (folded with the tools; named in the summary only when nothing else is). */
  reasoning: number;
}

export type ToolEntry = Extract<TimelineEntry, { kind: "tool" }>;
/** A foldable step: a tool call or a reasoning item with text. */
export type StepEntry = ToolEntry | ReasoningEntry;

export type Segment =
  /** `gathered`: the turn's entries sharing this tool row (segmentEntries `gather`), this one first. */
  | { kind: "entry"; entry: TimelineEntry; gathered?: ToolEntry[] }
  | { kind: "work"; id: string; turnId: string; steps: StepEntry[]; open: boolean; summary: WorkSummary };

/** One-line detail of a tool row: the command, the files, `server.tool`, `namespace.tool`, … */
export function toolDetail(item: RawItem): string {
  switch (item.type) {
    case "commandExecution":
      return String(item.command ?? "");
    case "fileChange":
      return ((item.changes as { path: string }[] | undefined) ?? []).map((c) => c.path).join(", ");
    case "mcpToolCall":
      return `${String(item.server ?? "")}.${String(item.tool ?? "")}`;
    case "dynamicToolCall": {
      // Claude agents report their other tools (WebFetch, MCP, …) this way: `claude.WebFetch`.
      const ns = typeof item.namespace === "string" && item.namespace ? item.namespace : null;
      const tool = typeof item.tool === "string" ? item.tool : "";
      // Claude Code's own tools by their name alone (owner 2026-12-05: 「调用工具 NotebookRun」, not 「claude.NotebookRun」).
      return ns && ns !== "claude" ? `${ns}.${tool}` : tool || item.type;
    }
    case "collabAgentToolCall":
      return `${String(item.tool ?? "")}${item.prompt ? ` · ${String(item.prompt)}` : ""}`;
    case "webSearch":
      return String((item as { query?: unknown }).query ?? "");
    case "imageView": {
      // 看了图片 + the file's name (the whole path is in the details / hover).
      const path = typeof item.path === "string" ? item.path : "";
      return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    }
    default:
      return item.type;
  }
}

/**
 * A web search that has said nothing yet (item/started carries no query or action; webSearch has no status): while
 * its turn runs it reads 「正在搜索网页…」, not an empty 「搜索网页」 row (gallery review 2026-12-05).
 */
export function webSearchPending(item: RawItem, turnRunning: boolean): boolean {
  if (item.type !== "webSearch" || !turnRunning) return false;
  const action = item.action as Record<string, unknown> | null | undefined;
  return !toolDetail(item).trim() && !(action && typeof action === "object" && Object.keys(action).length);
}

/**
 * A file change's added / removed lines; null = no diff to count. An update's unified diff counts its
 * +/- lines (headers not counted); an add / delete carries the whole file body (FileUpdateChange), so
 * every line of it counts (r265 D6: a created file read 「+0 −0」 while the turn summary said +1).
 */
export function diffCounts(item: RawItem): { added: number; removed: number } | null {
  if (item.type !== "fileChange") return null;
  const changes = changeRecords(item).filter((c) => c.diff.length > 0);
  if (!changes.length) return null;
  let added = 0;
  let removed = 0;
  for (const c of changes) {
    const n = countChange(c);
    added += n.added;
    removed += n.deleted;
  }
  return { added, removed };
}

/**
 * Text shown when a tool row is expanded: command output, the unified diffs of a file change, the
 * text content of a dynamic tool call; null = fall back to the raw item.
 */
export function toolOutput(item: RawItem): string | null {
  if (typeof item.aggregatedOutput === "string") return item.aggregatedOutput;
  if (item.type === "fileChange") {
    // An add / delete carries the file body, not a diff: shown as one (+ / - lines) like the turn summary's 查看变更.
    const diffs = changeRecords(item).filter((c) => c.diff);
    if (diffs.length)
      return diffs
        .map((c) => (c.kind !== "update" ? changeAsDiff(c, undefined, false) : c.diff.startsWith("---") || c.diff.startsWith("diff ") ? c.diff : `--- ${c.path}\n${c.diff}`))
        .join("\n");
  }
  if (item.type === "dynamicToolCall" && Array.isArray(item.contentItems)) {
    const text = (item.contentItems as { type?: string; text?: unknown }[]).filter((c) => typeof c.text === "string").map((c) => c.text as string);
    if (text.length) return text.join("\n");
  }
  return null;
}

/**
 * A finished cutex tool call that stopped for the owner: `required` = it answered approval_required
 * (the request waits on 审批; the approvals module's line under the row says what became of it),
 * `denied` = approval_denied. Neither is a failure. While cutex approval-wait holds the call it is
 * still running (approvalOfTool is null for running rows).
 */
export function approvalOutcome(item: RawItem): "required" | "denied" | null {
  const runtime = paRuntimeHistory(item);
  if (runtime) return runtime.status === "approvalRequired" ? "required" : runtime.status === "approvalDenied" ? "denied" : null;
  const history = agentActionHistory(item);
  if (history) return history.state === "awaitingApproval" || history.task === "approval" ? "required"
    : history.state === "denied" || history.task === "denied" ? "denied" : null;
  const reviewed = reviewedToolHistory(item);
  if (reviewed) return reviewed.status === "approvalRequired" ? "required" : reviewed.status === "approvalDenied" ? "denied" : null;
  if (item.type !== "mcpToolCall" || item.server !== "cutex" || isRunning(item)) return null;
  // The approval's id in the text (approvals module line), else just the refusal's code (e.g. a
  // browser relay error `{error: {code: "approval_required"}}`).
  const management = managementHistory(item);
  if (management) return management.status === "approvalRequired" ? "required" : management.status === "approvalDenied" ? "denied" : null;
  const code = approvalOfTool(item)?.code ?? taskRowOutcome(item)?.code;
  return code === "approval_required" ? "required" : code === "approval_denied" ? "denied" : null;
}

export function isFailed(item: RawItem): boolean {
  const runtime = paRuntimeHistory(item);
  if (runtime) return runtime.status === "refused";
  const history = agentActionHistory(item);
  if (history) return failureStatus(agentActionWorkStatus(history));
  const reviewed = reviewedToolHistory(item);
  if (reviewed) return reviewed.status === "refused";
  if (approvalOutcome(item)) return false;
  const status = item.status as string | undefined;
  const management = managementHistory(item);
  if (management) return management.status === "refused";
  if (status === "failed" || status === "declined" || status === "errored") return true;
  // These operation views also preserve refusals reported in completed MCP envelopes.
  if (item.type === "mcpToolCall" && item.server === "cutex" && ["artifact_read", "action_status"].includes(String(item.tool)) && taskRowOutcome(item)?.kind === "failed") return true;
  // cutex tools answer a refusal as a completed call with `ok: false`.
  if (taskToolRow(item) && taskRowOutcome(item)?.kind === "failed") return true;
  return item.type === "commandExecution" && typeof item.exitCode === "number" && item.exitCode !== 0 && status !== "inProgress";
}

export type WorkToolStatus = "running" | "processing" | "failed" | "refused" | "completed" | "unknown" | "approvalRequired" | "approvalDenied"
  | "creationTaskFailed" | "creationTaskUnknown" | "approvalExpired" | "approvalGranted" | "receiptNotFound" | "ownerActionRequired";

export const WORK_OUTCOME_WORDS = {
  processing: "conversation.tools.actionStatus.running",
  unknown: "taskrow.outcome.uncertain",
  receiptNotFound: "conversation.tools.actionStatus.notFound",
  ownerActionRequired: "taskrow.paRuntime.owner",
  approvalRequired: "tool.approvalRequired",
  approvalDenied: "tool.declined",
  approvalExpired: "taskrow.outcome.expired",
  approvalGranted: "taskrow.outcome.approved",
  creationTaskFailed: "conversation.tools.actionStatus.create.delegationFailed",
  creationTaskUnknown: "delegations.action.creationTaskUnknown",
  running: null,
  completed: null,
  failed: null,
  refused: "tool.declined",
} as const satisfies Record<WorkToolStatus, string | null>;

const agentActionWorkStatuses = {
  live: "running",
  running: "processing",
  completed: "completed",
  failed: "failed",
  refused: "refused",
  unknown: "unknown",
  notFound: "receiptNotFound",
  awaitingApproval: "approvalRequired",
  approved: "approvalGranted",
  denied: "approvalDenied",
  expired: "approvalExpired",
  ownerActionRequired: "ownerActionRequired",
} as const;

function agentActionWorkStatus(history: NonNullable<ReturnType<typeof agentActionHistory>>): WorkToolStatus {
  if (history.task === "failed") return "creationTaskFailed";
  if (history.task === "unknown") return "creationTaskUnknown";
  if (history.task === "approval") return "approvalRequired";
  if (history.task === "denied") return "approvalDenied";
  return agentActionWorkStatuses[history.state];
}

const agendaWorkStatuses = {
  done: "completed",
  failed: "failed",
  unknown: "unknown",
  approval: "approvalRequired",
  declined: "approvalDenied",
  running: "running",
} as const;

/** Reuse the same refusal and receipt projection as these four history rows. */
function actionWorkToolStatus(item: RawItem): WorkToolStatus | null {
  const job = isJobTool(item);
  if (!job && !isQuotaGuardTool(item) && !isMaintenanceTool(item) && !isExternalSubagentTool(item)) return null;
  const receipt = (job ? jobToolFailure(item) : null) ?? taskRowOutcome(item);
  const { status, outcome } = historyActionFailure(item, receipt);
  if (outcome?.kind === "approval") return "approvalRequired";
  if (outcome?.kind === "declined") return "approvalDenied";
  if (outcome?.kind === "uncertain") return "unknown";
  // An ordinary refusal is a failed tool step even when the transport completed.
  if (status === "declined" || status === "failed" || status === "errored") return "failed";
  return "completed";
}

/** The displayed step result can differ from the runtime's delivery status. */
export function workToolStatus(item: RawItem): WorkToolStatus {
  return toolStatus(item, paRuntimeHistory(item));
}

function toolStatus(item: RawItem, paRuntime: PaRuntimeResult | null): WorkToolStatus {
  if (isRunning(item)) return "running";
  const reviewed = reviewedToolHistory(item);
  if (reviewed) return reviewed.status === "refused" ? "failed"
    : reviewed.resultKey === "taskrow.paRuntime.owner" ? "ownerActionRequired" : reviewed.status;
  const history = agentActionHistory(item);
  if (history) return agentActionWorkStatus(history);
  if (paRuntime) return paRuntime.status === "refused" ? "failed"
    : paRuntime.resultKey === "taskrow.paRuntime.owner" ? "ownerActionRequired" : paRuntime.status;
  const artifact = artifactManagementHistory(item);
  if (artifact) return artifact.status;
  const management = managementHistory(item);
  if (management) return management.status === "refused" ? "failed" : management.status;
  const agenda = agendaToolHistory(item);
  if (agenda) return agendaWorkStatuses[agenda.state];
  const action = actionWorkToolStatus(item);
  if (action) return action;

  const browserName = browserHistoryToolName(item);
  if (browserName === "browser_files") {
    const outcome = browserFileOutcome(item, browserHistoryArgs(item), approvalOutcome(item));
    if (outcome.approval) return outcome.approval === "required" ? "approvalRequired" : "approvalDenied";
    return outcome.state === "done" ? "completed" : outcome.state;
  }
  const outcomeItem = item.type === "mcpToolCall" && item.server === "cutex" ? item
    : item.type === "dynamicToolCall" && (item.namespace === "cutex" || browserName?.startsWith("browser_"))
      ? { ...item, result: { content: item.contentItems, isError: item.success === false } } : null;
  if (outcomeItem && browserName?.startsWith("browser_")) {
    const result = toolResult(outcomeItem);
    const error = result?.error;
    if (browserDialogRefusal(browserName, error)) return "failed";
    const batch = browserName === "browser_act" ? browserBatchHistory(browserHistoryArgs(item).actions, result) : null;
    const errorCode = typeof error === "object" && error !== null && "code" in error ? browserHistoryErrorCode(error.code) : null;
    const code = batch?.errorCode ?? errorCode;
    if (code === "outcome_unknown") return "unknown";
    if (code === "approval_required") return "approvalRequired";
    if (code === "approval_denied") return "approvalDenied";
    if (code) return "failed";
  }
  if (outcomeItem) {
    const outcome = taskRowOutcome(outcomeItem);
    if (outcomeItem === item) {
      // The specialized histories returned above. Preserve the generic approval priority
      // while sharing the already projected receipt with the remaining status checks.
      const code = approvalOfTool(item)?.code ?? outcome?.code;
      if (code === "approval_required") return "approvalRequired";
      if (code === "approval_denied") return "approvalDenied";
    }
    if (outcome?.kind === "uncertain") return "unknown";
    if (outcome?.kind === "approval" || outcome?.code === "approval_required") return "approvalRequired";
    if (outcome?.kind === "declined") return "approvalDenied";
    if (outcome?.kind === "failed") return "failed";
    // taskRowOutcome includes all MCP failure statuses and completed refusals.
    if (outcomeItem === item) return "completed";
  }
  return isFailed(item) ? "failed" : "completed";
}

export function isWorkGroupFailure(item: RawItem): boolean {
  return failureStatus(workToolStatus(item));
}

export function failureStatus(status: WorkToolStatus): boolean {
  return status === "failed" || status === "refused" || status === "creationTaskFailed";
}

export function isRunning(item: RawItem): boolean {
  return item.status === "inProgress" || item.status === "running";
}

/**
 * What a still-"inProgress" tool row really is. cute-codex keeps unified-exec processes alive when
 * a turn is interrupted (by design), and no item/completed follows for them: once the turn is no
 * longer running, a command whose process is still listed in thread/backgroundTerminals is running
 * in the background; anything else was cut off by the interrupt. Null when the row isn't running.
 */
export function toolLiveness(item: RawItem, turnRunning: boolean, backgroundItemIds: readonly string[]): "running" | "background" | "interrupted" | null {
  if (!isRunning(item)) return null;
  if (turnRunning) return "running";
  return backgroundItemIds.includes(item.id) ? "background" : "interrupted";
}

// One per timeline. Share the complete status across summary, attention and safety checks.
// Replacements get a fresh projection, and no parsed receipts are retained.
export function createWorkStatusSelector() {
  const statuses = new WeakMap<RawItem, WorkToolStatus>();
  return (item: RawItem): WorkToolStatus => {
    if (item.status !== "completed") return workToolStatus(item);
    const known = statuses.get(item);
    if (known !== undefined) return known;
    const status = workToolStatus(item);
    statuses.set(item, status);
    return status;
  };
}

/** Keep the last-step result alongside attention that any step in the group still calls for. */
export function workGroupOutcome(steps: readonly StepEntry[], statusOf = workToolStatus) {
  const last = steps.at(-1);
  const lastTool = steps.findLast((step): step is ToolEntry => step.kind === "tool");
  const running = last?.kind === "tool" ? isRunning(last.item) : last?.streaming ?? false;
  const runtime = lastTool ? paRuntimeHistory(lastTool.item) : null;
  const tailStatus = lastTool ? statusOf(lastTool.item) : "completed";
  let ownerAction = false;
  const approvalTools: ToolEntry[] = [];
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    const status = step === lastTool ? tailStatus : statusOf(step.item);
    ownerAction ||= status === "ownerActionRequired";
    if (status === "approvalRequired") approvalTools.push(step);
  }
  // A single completed operation can name its result. A group may contain unrelated actions.
  const reviewedLabel = lastTool ? reviewedToolHistory(lastTool.item)?.resultKey : undefined;
  const runtimeLabel = reviewedLabel ?? (steps.length === 1 || tailStatus === "ownerActionRequired" ? runtime?.resultKey : undefined);
  const status: WorkToolStatus = running ? "running" : tailStatus === "running" ? "completed" : tailStatus;
  return { status, lastTool, runtimeLabel, ownerAction, approval: approvalTools.length > 0, approvalTools };
}

export function summarize(steps: StepEntry[], statusOf = workToolStatus): WorkSummary {
  const files = new Set<string>();
  const s: WorkSummary = { commands: 0, files: 0, tools: 0, agents: 0, failed: 0, durationMs: null, reasoning: 0 };
  for (const step of steps) {
    if (step.kind === "reasoning") {
      s.reasoning += 1;
      continue;
    }
    const { item } = step;
    if (item.type === "commandExecution") {
      s.commands += 1;
      if (typeof item.durationMs === "number") s.durationMs = (s.durationMs ?? 0) + item.durationMs;
    } else if (item.type === "fileChange") {
      for (const c of (item.changes as { path: string }[] | undefined) ?? []) files.add(c.path);
    } else if (item.type === "collabAgentToolCall" || isClaudeAgentTool(item)) s.agents += 1;
    else s.tools += 1;
    if (failureStatus(statusOf(item))) s.failed += 1;
  }
  s.files = files.size;
  return s;
}

/**
 * `reasoning: false` (Settings → 推理过程 = 隐藏) leaves reasoning out entirely. Reasoning with no
 * text (encrypted / summaries off) is never a step: the turn's live line says 推理中 instead.
 */
export function segmentEntries(entries: TimelineEntry[], opts: { statusOf?: typeof workToolStatus; reasoning?: boolean; interactions?: boolean; standalone?: (item: RawItem) => boolean; gather?: (item: RawItem) => string | null } = {}): Segment[] {
  const showReasoning = opts.reasoning ?? true;
  // Settings → 在时间线中保留已处理的交互 off: a hidden row must not split a work group either.
  const showInteractions = opts.interactions ?? true;
  // A selected module can keep its card outside the foldable work group.
  const standalone = opts.standalone ?? (() => false);
  // One row for several calls of a turn (timeline.tool `gather`, project memory edits): the first holds the place.
  const gatherOf = opts.gather ?? (() => null);
  const gathered = new Map<string, ToolEntry[]>();
  const out: Segment[] = [];
  let group: StepEntry[] | null = null;
  const close = () => {
    if (!group) return;
    out.push({ kind: "work", id: `work:${group[0]!.id}`, turnId: group[0]!.turnId, steps: group, open: false, summary: summarize(group, opts.statusOf) });
    group = null;
  };
  // A summary sent again under another item id is one step, keyed by its first id (lib/reasoning mergeRepeatedReasoning).
  for (const entry of showReasoning ? mergeRepeatedReasoning(entries) : entries) {
    if (entry.kind === "other" && !entry.unknown && !itemMedia(entry.item).images.length && !itemMedia(entry.item).truncated) continue;
    if (entry.kind === "interaction" && !showInteractions) continue;
    if (entry.kind === "reasoning") {
      if (showReasoning && reasoningText(entry)) (group ??= []).push(entry);
      continue;
    }
    const gatherKey = entry.kind === "tool" ? gatherOf(entry.item) : null;
    if (entry.kind === "tool" && gatherKey !== null) {
      const key = `${entry.turnId}\u0000${gatherKey}`;
      const row = gathered.get(key);
      if (row) {
        row.push(entry);
        continue;
      }
      close();
      const rows: ToolEntry[] = [entry];
      gathered.set(key, rows);
      out.push({ kind: "entry", entry, gathered: rows });
      continue;
    }
    if (entry.kind === "tool" && !standalone(entry.item)) {
      (group ??= []).push(entry);
      continue;
    }
    close();
    out.push({ kind: "entry", entry });
  }
  close();
  const last = out[out.length - 1];
  if (last?.kind === "work") last.open = true;
  return out;
}
