// Claude Code's built-in tools (dynamicToolCall namespace "claude"): the table lives in the shared tool-row module
// (cutex-client toolRows/claudeTools) so the phone's agent chat names them the same way. Here: the desktop's message
// keys for its word ids. Any other tool is 「调用工具 <name>」 (no `claude.`; lib/workGroups).
import { claudeToolWordId, type ToolItem } from "@cutex-desktop/cutex-client/toolRows";

export { CLAUDE_STANDARD_TOOLS, CLAUDE_TOOL_NAMES, claudeToolRow, type ClaudeToolKind, type ClaudeToolModel } from "@cutex-desktop/cutex-client/toolRows";

/**
 * A Claude tool call's words (the key of its row's label), or null (not a Claude tool call, or one without a row). One
 * table for the rows (lib/standardToolRows) and the personal assistant's step summary (lib/paChat stepAction), so both
 * say the same thing (Director 2026-12-05: 「用了 Read」 in the PA line).
 */
export function claudeToolWords(item: ToolItem): string | null {
  const id = claudeToolWordId(item);
  return id ? `conversation.tools.${id}` : null;
}
