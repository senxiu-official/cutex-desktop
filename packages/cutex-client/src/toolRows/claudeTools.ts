// Claude Code's built-in tools that reach the timeline as `dynamicToolCall` in namespace "claude" (owner 2026-12-05,
// desktop timeline gallery: 「调用工具 claude.NotebookRun」 next to 「工具 imageView」). The Claude adapter (cutex
// components/claude-runtime native_tools.py) projects Bash / Read / Grep / Glob / LS onto commandExecution, Edit /
// MultiEdit / Write / NotebookEdit onto fileChange, WebSearch onto webSearch and TodoWrite / Task* checklists onto the
// plan; Read / Grep / Glob / ToolSearch / TaskStop (readSearch), WebFetch (webTools) and Agent / Task (subagents) have
// rows of their own. The rest are here: each says what it did, with its subject.
// One table for the desktop (rows, the PA step line) and the phone (cutex-mobile agent chat): each app words the ids
// below in its own catalog. Pure.
import { toolArgs, type ToolItem } from "./item";

export type ClaudeToolKind = "skill" | "slashCommand" | "shellOutput" | "shellKill" | "shell" | "askUser" | "lsp" | "notebookRead" | "mcpResources" | "mcpResource" | "planExit";

/** Tool name → kind (current names first; BashOutput / KillShell / KillBash are older SDKs' names). */
const TOOLS: Readonly<Record<string, ClaudeToolKind>> = {
  Skill: "skill",
  SlashCommand: "slashCommand",
  TaskOutput: "shellOutput",
  BashOutput: "shellOutput",
  KillShell: "shellKill",
  KillBash: "shellKill",
  PowerShell: "shell",
  AskUserQuestion: "askUser",
  LSP: "lsp",
  NotebookRead: "notebookRead",
  ListMcpResourcesTool: "mcpResources",
  ReadMcpResourceTool: "mcpResource",
  ExitPlanMode: "planExit",
};

/** The Claude tools with a row of their own here (desktop dev/timelineGallery coverage). */
export const CLAUDE_TOOL_NAMES: readonly string[] = Object.keys(TOOLS);

export interface ClaudeToolModel {
  kind: ClaudeToolKind;
  /** The subject after the words (a skill, a command, a question …); "" when the call names none. */
  detail: string;
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const oneLine = (v: string) => v.replace(/\s+/g, " ");

function detailOf(kind: ClaudeToolKind, a: Record<string, unknown>): string {
  switch (kind) {
    case "skill": return text(a.skill) ?? text(a.command) ?? text(a.name) ?? "";
    case "slashCommand": return text(a.command) ?? "";
    case "shellOutput": case "shellKill": return text(a.task_id) ?? text(a.bash_id) ?? text(a.shell_id) ?? "";
    case "shell": return oneLine(text(a.command) ?? "");
    case "askUser": {
      const questions = Array.isArray(a.questions) ? a.questions : [];
      const first = questions[0] && typeof questions[0] === "object" ? text((questions[0] as Record<string, unknown>).question) : null;
      return oneLine(first ?? text(a.question) ?? "");
    }
    case "lsp": return [text(a.operation), text(a.filePath) ?? text(a.file_path)].filter(Boolean).join(" · ");
    case "notebookRead": return text(a.notebook_path) ?? "";
    case "mcpResources": return text(a.server) ?? "";
    case "mcpResource": return text(a.uri) ?? "";
    case "planExit": return "";
  }
}

/** The row for a Claude built-in tool call, or null (another kind of item, or a tool not listed). */
export function claudeToolRow(item: ToolItem): ClaudeToolModel | null {
  if (item.type !== "dynamicToolCall" || item.namespace !== "claude") return null;
  const kind = TOOLS[String(item.tool ?? "")];
  return kind ? { kind, detail: detailOf(kind, toolArgs(item)) } : null;
}

/**
 * The words of a Claude tool that has a row of its own, as an id: `claude.<kind>` for the tools above, else the row
 * kind (`read` / `search` / `tools` / `taskStop` / `webSearch` / `webPage`). The desktop words them as
 * `conversation.tools.<id>`, the phone as `chat.tool.<id>`: one table, so every row and the PA step line say the same.
 */
export type ClaudeToolWordId = `claude.${ClaudeToolKind}` | "read" | "search" | "tools" | "taskStop" | "webSearch" | "webPage";

export const CLAUDE_TOOL_WORDS: Readonly<Record<string, ClaudeToolWordId>> = {
  ...(Object.fromEntries(Object.entries(TOOLS).map(([tool, kind]) => [tool, `claude.${kind}`])) as Record<string, ClaudeToolWordId>),
  Read: "read",
  Grep: "search",
  Glob: "search",
  ToolSearch: "tools",
  TaskStop: "taskStop",
  WebSearch: "webSearch",
  WebFetch: "webPage",
};

/** The Claude tools readSearchRow draws (read / search / find tools). */
export const CLAUDE_STANDARD_TOOLS: readonly string[] = ["Read", "Grep", "Glob", "ToolSearch"];

/** A Claude tool call's word id, or null (not a Claude tool call, or one without a row). */
export function claudeToolWordId(item: ToolItem): ClaudeToolWordId | null {
  if (item.type !== "dynamicToolCall" || item.namespace !== "claude") return null;
  return CLAUDE_TOOL_WORDS[String(item.tool ?? "")] ?? null;
}
