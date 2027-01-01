// 智能体互动单独显示 (owner 2026-11-29; Settings → 对话, default on): cutex tool calls that act on another agent or the
// owner stand outside the folded work group as their own row, splitting it (「5 次工具调用」 → the interaction →
// 「5 次工具调用」). Lookups (lists, reads, waits, status) and housekeeping still fold. With the switch off nothing
// changes: cards that already stand alone (a finished delegation, a sent note, a 个人助理 request) still do.
// The interaction stands alone from its first moment (a running delegation no longer folds first, then jumps out).
import type { RawItem } from "./timeline";
import { agentActionHistory } from "./agentActionHistory";
import { toolArgs, toolResultObject } from "./taskRows";

/** Writes to another agent or the owner. Older names included (agent_ask, agent_reply, agent_respond, ask_close, set_alarm). */
export const INTERACTION_TOOLS: ReadonlySet<string> = new Set([
  "agent_delegate", "agent_ask",
  "agent_tell",
  "delegation_deliver", "delegation_progress", "agent_reply",
  "question_answer", "agent_respond",
  "delegation_stop", "delegation_close", "ask_close", "delegation_reopen", "delegation_resume",
  "owner_notify",
  "pa_request_prepare", "pa_request_revise", "director_request_respond",
]);

/** A reminder is an interaction only when it is for another agent; one an agent sets for itself keeps folding. */
const ALARM_TOOLS: ReadonlySet<string> = new Set(["alarm_set", "set_alarm"]);

/** The agent whose timeline this is (its own reminders are not interactions). */
export interface InteractionSelf { id: string; name?: string | null }

/** The cutex tool's own name (a Claude agent may spell it `mcp__cutex__<tool>`); null for anything else. */
export function cutexToolName(item: RawItem): string | null {
  if (item.type !== "mcpToolCall" || typeof item.tool !== "string") return null;
  if (item.tool.startsWith("mcp__cutex__")) return item.tool.slice("mcp__cutex__".length);
  return item.server === "cutex" ? item.tool : null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * Whether a reminder call is for the agent itself. cutex's result names the creator (`owner`) and the resolved full
 * session id (`to`); before it (running, refused) the `to` argument is compared with the agent's id and name.
 */
export function isSelfReminder(item: RawItem, self?: InteractionSelf | null): boolean {
  const r = toolResultObject(item);
  const owner = str(r?.owner), resolved = str(r?.to);
  if (owner && resolved) return owner === resolved;
  const to = str((item.arguments as Record<string, unknown> | undefined)?.to);
  if (!to || !self) return false;
  if (to === self.id) return true;
  // IDs accept a unique prefix or suffix of at least 6 characters (cutex agent_bus routing).
  if (to.length >= 6 && (self.id.startsWith(to) || self.id.endsWith(to))) return true;
  return !!self.name && to.toLowerCase() === self.name.trim().toLowerCase();
}

export function isInteractionTool(item: RawItem, self?: InteractionSelf | null): boolean {
  const tool = cutexToolName(item);
  if (tool === null) return false;
  if (ALARM_TOOLS.has(tool)) return !isSelfReminder(item, self);
  // An agent created with a task: the task goes to it (a delegation, or a first message with task_mode "message"; owner
  // 2026-12-18: 「委托现在不会被折叠，但是创建 agent 会」). Without a task the agent starts idle: housekeeping, it folds.
  if (tool === "agent_create") {
    const args = agentActionHistory(item) ? toolArgs(item) : item.arguments as Record<string, unknown> | undefined;
    return str(args?.task) !== null;
  }
  return INTERACTION_TOOLS.has(tool);
}

/**
 * The work-group `standalone` test of a timeline (lib/workGroups segmentEntries): with the switch on, interactions
 * too; `base` is what already stands alone (modules' cards), unchanged either way. `drawn` (a personal assistant's
 * chat, lib/paChat; fix 2026-12-05): an interaction stands alone only while a card draws it — a running or refused
 * pa_request_prepare is an ordinary tool row there, and folds into the line between bubbles with the other steps.
 */
export function splitStandalone(on: boolean, self: InteractionSelf | null, base: (item: RawItem) => boolean, drawn?: (item: RawItem) => boolean): (item: RawItem) => boolean {
  return on ? (item) => base(item) || (isInteractionTool(item, self) && (!drawn || drawn(item))) : base;
}
