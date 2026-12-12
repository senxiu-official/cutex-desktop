// The part of a timeline item (cute-codex ThreadItem: commandExecution, dynamicToolCall …) the tool-row readers look at.
// Both apps' RawItem fit it.
export interface ToolItem {
  type: string;
  [key: string]: unknown;
}

/** A tool call's arguments: an object, or a JSON string of one; else {}. */
export function toolArgs(item: { readonly [key: string]: unknown }): Record<string, unknown> {
  const raw = item.arguments;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      // not JSON
    }
  }
  return {};
}

export const record = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A tool call's JSON result object (structuredContent, else the single text block), if any. */
export function toolResult(item: { readonly [key: string]: unknown }): Record<string, unknown> | null {
  const r = record(item.result);
  if (!r) return null;
  const structured = record(r.structuredContent);
  if (structured) return structured;
  const first = Array.isArray(r.content) ? record(r.content[0]) : null;
  if (typeof first?.text !== "string") return null;
  try {
    return record(JSON.parse(first.text));
  } catch {
    return null;
  }
}

/** What kind of tool a timeline item is, for its generic row's words and icon (desktop `tool.<kind>`, phone `chat.tool.kind.<kind>`). */
export type ToolItemKind = "command" | "fileChange" | "mcp" | "agent" | "web" | "imageView" | "other";

export function toolItemKind(item: { type: string }): ToolItemKind {
  switch (item.type) {
    case "commandExecution": return "command";
    case "fileChange": return "fileChange";
    case "mcpToolCall": case "dynamicToolCall": return "mcp";
    case "collabAgentToolCall": return "agent";
    case "webSearch": return "web";
    case "imageView": return "imageView";
    default: return "other";
  }
}

/**
 * The timeline item types the apps know (the desktop lib/timeline imports this set; the desktop unknownCodesSweep test keeps it equal to the generated protocol ThreadItem union). Any
 * other type keeps a row 「未知条目（type）」 that opens to the raw JSON (owner 2026-12-06), never dropped.
 */
export const KNOWN_ITEM_TYPES: ReadonlySet<string> = new Set([
  "agentMessage", "collabAgentToolCall", "commandExecution", "contextCompaction", "dynamicToolCall", "enteredReviewMode", "exitedReviewMode",
  "fileChange", "functionCallOutput", "hookPrompt", "imageGeneration", "imageView", "mcpToolCall", "plan", "reasoning", "sleep",
  "subAgentActivity", "userMessage", "webSearch",
]);
