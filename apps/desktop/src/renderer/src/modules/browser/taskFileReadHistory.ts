import { fileRefOf } from "@cutex-desktop/cutex-client";
import { record, toolArgs, toolResult } from "@cutex-desktop/cutex-client/toolRows";
import type { MessageKey } from "../../i18n";
import type { RawItem } from "../../lib/timeline";

const MAX_READ = 8192;
const MAX_ENCODED = Math.ceil(MAX_READ / 3) * 4;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

interface TaskFileReadHistory {
  key: MessageKey;
  tone: "running" | "failed" | "normal";
  code?: string;
  values?: { bytes: number; offset: number };
}

export function isTaskFileReadTool(item: RawItem): boolean {
  if (item.tool !== "task_file_read") return false;
  return (item.type === "mcpToolCall" && item.server === "cutex")
    || (item.type === "dynamicToolCall" && (item.namespace === "claude" || item.namespace === "cutex"));
}

function readWindow(args: Record<string, unknown>, result: Record<string, unknown>): TaskFileReadHistory | null {
  const file = record(result.file);
  const offset = result.offset;
  const size = file?.bytes;
  const data = result.content;
  if (result.ok !== true || result.encoding !== "base64" || typeof args.fileRef !== "string" || !fileRefOf(args.fileRef)
    || file?.fileRef !== args.fileRef || typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0
    || offset !== (args.offset ?? 0) || typeof size !== "number" || !Number.isSafeInteger(size) || size < offset
    || typeof data !== "string" || data.length > MAX_ENCODED || data.length % 4 !== 0 || !BASE64.test(data)) return null;
  const bytes = data.length / 4 * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
  const limit = args.maxBytes ?? MAX_READ;
  const after = offset + bytes;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > MAX_READ
    || bytes > limit || after > size || (bytes === 0 && offset !== size)
    || result.nextOffset !== (after < size ? after : null)) return null;
  return { key: after < size ? "browser.taskFileRead.partial" : "browser.taskFileRead.end", tone: "normal", values: { bytes, offset } };
}

export function taskFileReadHistory(item: RawItem): TaskFileReadHistory | null {
  if (!isTaskFileReadTool(item)) return null;
  if (item.status === "inProgress" || item.status === "running") return { key: "browser.taskFileRead.running", tone: "running" };

  const envelope: Record<string, unknown> | null = item.type === "dynamicToolCall" ? { content: item.contentItems } : record(item.result);
  const blocks = envelope?.content;
  const block = Array.isArray(blocks) && blocks.length === 1 ? record(blocks[0]) : null;
  const result = item.truncated !== true && envelope && (record(envelope.structuredContent) || (typeof block?.text === "string" && block.text.length <= 16384))
    ? toolResult({ result: envelope }) : null;
  const code = result?.code ?? record(result?.error)?.code;
  if (code === "file_unavailable") return { key: "browser.taskFileRead.unavailable", tone: "failed" };
  if (code === "permission_denied") return { key: "browser.taskFileRead.denied", tone: "failed" };
  if (code === "outcome_unknown" || code === "response_uncertain") return { key: "browser.taskFileRead.unknown", tone: "normal" };
  if (result?.ok === false || envelope?.isError === true || item.error != null || item.success === false
    || item.status === "failed" || item.status === "errored" || item.status === "declined") {
    // Display only a bounded identifier from the receipt, never a message or detail.
    const showCode = typeof code === "string" && /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/.test(code);
    return { key: "browser.taskFileRead.failed", tone: "failed", ...(showCode ? { code } : {}) };
  }
  const args = typeof item.arguments === "string" && item.arguments.length > 2048 ? {} : toolArgs(item);
  return (result && readWindow(args, result)) ?? { key: "browser.taskFileRead.unknown", tone: "normal" };
}
