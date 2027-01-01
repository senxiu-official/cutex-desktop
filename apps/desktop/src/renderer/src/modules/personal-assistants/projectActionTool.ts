// r307 the assistant's project creation as its tools report it (pa_project_manage createProject /
// pa_project_action_status → `cutex.personal-assistant-project-action.v1`): one status line in the assistant's
// conversation (./ProjectActionRow). The owner's approval card itself is the approvals dock below the conversation.
import type { RawItem } from "../../lib/timeline";
import { toolResultObject } from "../../lib/taskRows";
import { readActionStatus, type ProjectActionStatus } from "../../lib/paProjectCreation";

const TOOLS = new Set(["pa_project_manage", "pa_project_action_status"]);

function cutexTool(item: RawItem): string | null {
  if (item.type !== "mcpToolCall" || typeof item.tool !== "string") return null;
  const bare = item.tool.startsWith("mcp__cutex__") ? item.tool.slice("mcp__cutex__".length) : null;
  return bare ?? (item.server === "cutex" ? item.tool : null);
}

/** The status a finished call returned; null for other results (the ordinary tool row shows them). */
export function projectActionOfTool(item: RawItem): ProjectActionStatus | null {
  const tool = cutexTool(item);
  if (!tool || !TOOLS.has(tool) || item.status === "inProgress") return null;
  return readActionStatus(toolResultObject(item));
}

/** The first task a createProject call asked to send to the new project's Director (owner 2026-12-05: a request card). */
export interface FirstTask {
  text: string;
  /** cutex's request id once it queued the task (`result.firstTaskRequestId`); null before. */
  requestId: string | null;
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** The first task of a `pa_project_manage` createProject call (`operation.setup.firstTask`); null when it asks for none. */
export function firstTaskOfTool(item: RawItem): FirstTask | null {
  if (cutexTool(item) !== "pa_project_manage") return null;
  const op = obj(obj(item.arguments)?.operation);
  const text = obj(op?.setup)?.firstTask;
  if (op?.kind !== "createProject" || typeof text !== "string" || !text.trim()) return null;
  const id = obj(obj(toolResultObject(item))?.result)?.firstTaskRequestId;
  return { text: text.trim(), requestId: typeof id === "string" && id ? id : null };
}

/**
 * A createProject call stands outside the folded tool group (owner 2026-12-05: 「发出请求时看不见」): it is the request
 * the assistant sent. Status reads (pa_project_action_status) keep folding.
 */
export const projectActionStandalone = (item: RawItem): boolean =>
  cutexTool(item) === "pa_project_manage" && obj(obj(item.arguments)?.operation)?.kind === "createProject" && projectActionOfTool(item) !== null;
