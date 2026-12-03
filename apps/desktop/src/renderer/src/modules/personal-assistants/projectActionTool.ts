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
