// Reads and searches as their own rows (「读取文件 · path」 / 「搜索文件 · pattern · path」 / 「查找工具 · query」): a Codex
// commandExecution with exactly one structured read / search / listFiles action (never shell text: a mixed or unknown
// command stays generic, its other effects are not hidden behind "read"), and Claude's Read / Grep / Glob / ToolSearch.
// Shared by the desktop (lib/standardToolRows) and the phone. Pure.
import { CLAUDE_STANDARD_TOOLS } from "./claudeTools";
import { record, toolArgs, type ToolItem } from "./item";

export interface ReadSearchModel {
  kind: "read" | "search" | "tools";
  summary: string;
  fields: { name: string; value: string }[];
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

export function readSearchRow(item: ToolItem): ReadSearchModel | null {
  if (item.type === "commandExecution") {
    const actions = Array.isArray(item.commandActions) ? item.commandActions : [];
    const action = actions.length === 1 ? record(actions[0]) : null;
    if (!action || !["read", "search", "listFiles"].includes(String(action.type))) return null;
    const kind = action.type === "read" ? "read" : "search";
    let summary = kind === "read" ? text(action.path) ?? text(action.name) : text(action.query) ?? text(action.path);
    if (!summary) return null;
    if (kind === "search" && text(action.query) && text(action.path)) summary = `${action.query} · ${action.path}`;
    const fields = [{ name: "command", value: text(item.command) ?? text(action.command) ?? "" }, ...["path", "query"].flatMap((name) => (text(action[name]) ? [{ name, value: action[name] as string }] : []))];
    return { kind, summary, fields };
  }
  if (item.type === "dynamicToolCall" && item.namespace === "claude" && CLAUDE_STANDARD_TOOLS.includes(String(item.tool))) {
    const a = toolArgs(item);
    const kind = item.tool === "Read" ? "read" : item.tool === "ToolSearch" ? "tools" : "search";
    let summary = text(a.file_path) ?? text(a.pattern) ?? text(a.query) ?? text(a.path);
    if (!summary) return null;
    if (kind === "search" && text(a.pattern) && text(a.path)) summary = `${a.pattern} · ${a.path}`;
    if (kind === "read" && typeof a.offset === "number" && Number.isFinite(a.offset)) summary += `:${a.offset}`;
    const fields = Object.entries(a).map(([name, value]) => ({ name, value: typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? String(value) }));
    return { kind, summary, fields };
  }
  return null;
}
