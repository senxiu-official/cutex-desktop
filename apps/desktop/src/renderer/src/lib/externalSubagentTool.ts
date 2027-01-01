import type { MessageKey } from "../i18n";
import { cutexToolName } from "./interactionTools";
import type { RawItem } from "./timeline";

export const EXTERNAL_SUBAGENT_TITLES = {
  external_subagent_list: "conversation.externalSubagent.list",
  external_subagent_run: "conversation.externalSubagent.run",
  external_subagent_read: "conversation.externalSubagent.read",
  external_subagent_answer: "conversation.externalSubagent.answer",
  external_subagent_cancel: "conversation.externalSubagent.cancel",
} as const satisfies Record<string, MessageKey>;

export function externalSubagentToolName(item: RawItem): keyof typeof EXTERNAL_SUBAGENT_TITLES | null {
  if (item.server !== "cutex" && item.server !== "claude") return null;
  const tool = cutexToolName(item);
  return tool && Object.hasOwn(EXTERNAL_SUBAGENT_TITLES, tool) ? tool as keyof typeof EXTERNAL_SUBAGENT_TITLES : null;
}

export const isExternalSubagentTool = (item: RawItem): boolean => externalSubagentToolName(item) !== null;

/** The generic row also expands on click. Retain only fields needed for its public tool name and lifecycle. */
export function externalSubagentHistoryItem(item: RawItem): RawItem {
  const status = typeof item.status === "string" && ["inProgress", "running", "completed", "failed", "errored", "declined"].includes(item.status)
    ? item.status : undefined;
  const durationMs = typeof item.durationMs === "number" && Number.isFinite(item.durationMs) ? item.durationMs : undefined;
  return { type: item.type, id: item.id, server: "cutex", tool: externalSubagentToolName(item), status, durationMs };
}
