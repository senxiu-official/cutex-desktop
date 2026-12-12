// Project memory reads in the timeline (owner 2026-12-06: an edit read 「更新项目记忆 · project-team-roles」 while a read
// of the same file was 「读取文件 C:\Users\…\memory\project-team-roles.md」). Display only: the call, its permission
// and its output are unchanged. A read of a file inside a project memory directory is 「查看项目记忆 · <name>」, MEMORY.md
// 「查看项目记忆索引」; a search whose path is the memory directory (or a file in it) is 「搜索项目记忆」. A turn's reads
// gather into one row and its searches into another, never into the edit row (their own gather keys).
//
// Which calls: Codex commandExecution with exactly one structured read / search / listFiles action (never shell text),
// and Claude's Read / Grep / Glob (dynamicToolCall namespace "claude"). Shared by the desktop (modules/projects) and the
// phone (cutex-mobile agent chat). Pure.
import { record, toolArgs, type ToolItem } from "./item";

/** The index file of a project memory directory (desktop shared/projectMemory MEMORY_INDEX_FILE). */
export const MEMORY_INDEX_FILE = "MEMORY.md";
/** Longest entry file name (desktop shared/projectMemory MAX_MEMORY_FILE_NAME_CHARS). */
export const MAX_MEMORY_FILE_NAME_CHARS = 128;

const PROJECT_KEY = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?-[0-9a-f]{12}$/;
const ENTRY_FILE = /^[a-z0-9][a-z0-9._-]*\.md$/;
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Where a path sits in a project memory directory (`…/projects/<key>/memory/<file>`); null = not a memory file. */
export function memoryPathOf(path: string): { dir: string; projectKey: string; file: string } | null {
  const parts = path.replace(/^\\\\\?\\/, "").replace(/\\/g, "/").split("/");
  if (parts.length < 4) return null;
  const [projects, projectKey, memory, file] = parts.slice(-4) as [string, string, string, string];
  if (projects.toLowerCase() !== "projects" || memory.toLowerCase() !== "memory" || !PROJECT_KEY.test(projectKey)) return null;
  if (file !== MEMORY_INDEX_FILE && !(file.length <= MAX_MEMORY_FILE_NAME_CHARS && ENTRY_FILE.test(file))) return null;
  return { dir: parts.slice(0, -1).join("/"), projectKey, file };
}

/** A project memory directory itself (`…/projects/<key>/memory`, either separator, a trailing one allowed). */
export function memoryDirOf(path: string): string | null {
  const parts = path.replace(/^\\\\\?\\/, "").replace(/\\/g, "/").replace(/\/+$/, "").split("/");
  if (parts.length < 3) return null;
  const [projects, key, memory] = parts.slice(-3) as [string, string, string];
  return projects.toLowerCase() === "projects" && memory.toLowerCase() === "memory" && PROJECT_KEY.test(key) ? parts.join("/") : null;
}

export type MemoryReadKind = "read" | "search";

export interface MemoryRead {
  kind: MemoryReadKind;
  /** The path as the tool reported it (shown in the details). */
  path: string;
  /** The memory directory, `/`-separated. */
  dir: string;
  /** A read: `MEMORY.md` or an entry's file name. A search of the whole directory: null. */
  file: string | null;
  /** A search's pattern / query; null for a read. */
  query: string | null;
  status: "running" | "completed" | "failed";
  /** A failed call's output (its error), as the tool reported it. */
  error: string | null;
}

function statusOf(item: ToolItem): MemoryRead["status"] {
  const s = item.status;
  return s === "inProgress" || s === "running" ? "running" : s === "failed" || s === "declined" ? "failed" : "completed";
}

/** A read / search call's own output text (a command's output, a dynamic tool's text parts). */
function outputOf(item: ToolItem): string | null {
  if (typeof item.aggregatedOutput === "string") return item.aggregatedOutput;
  if (item.type === "dynamicToolCall" && Array.isArray(item.contentItems)) {
    const parts = (item.contentItems as { text?: unknown }[]).filter((c) => typeof c?.text === "string").map((c) => c.text as string);
    if (parts.length) return parts.join("\n");
  }
  return null;
}

/** The call's kind, path and query, from structured fields only. */
function callOf(item: ToolItem): { kind: MemoryReadKind; path: string; query: string | null } | null {
  if (item.type === "commandExecution") {
    const actions = Array.isArray(item.commandActions) ? item.commandActions : [];
    const action = actions.length === 1 ? record(actions[0]) : null;
    const type = String(action?.type ?? "");
    const path = text(action?.path);
    if (!action || !path) return null;
    if (type === "read") return { kind: "read", path, query: null };
    if (type === "search" || type === "listFiles") return { kind: "search", path, query: text(action.query) };
    return null;
  }
  if (item.type === "dynamicToolCall" && item.namespace === "claude") {
    const a = toolArgs(item);
    if (item.tool === "Read") {
      const path = text(a.file_path);
      return path ? { kind: "read", path, query: null } : null;
    }
    if (item.tool === "Grep" || item.tool === "Glob") {
      const path = text(a.path);
      return path ? { kind: "search", path, query: text(a.pattern) } : null;
    }
  }
  return null;
}

/** The memory read or search a call is; null = another call, or a path outside every project memory directory. */
export function memoryReadOf(item: ToolItem): MemoryRead | null {
  const call = callOf(item);
  if (!call) return null;
  const status = statusOf(item);
  const error = status === "failed" ? text(outputOf(item)) ?? text(record(item.error)?.message) : null;
  const at = memoryPathOf(call.path);
  if (call.kind === "read") return at ? { kind: "read", path: call.path, dir: at.dir, file: at.file, query: null, status, error } : null;
  const dir = memoryDirOf(call.path);
  if (dir) return { kind: "search", path: call.path, dir, file: null, query: call.query, status, error };
  return at ? { kind: "search", path: call.path, dir: at.dir, file: at.file, query: call.query, status, error } : null;
}

/** A turn's reads of one memory directory share a row, its searches another (never the edit row's `memory:`). */
export function memoryReadGatherKey(item: ToolItem): string | null {
  const read = memoryReadOf(item);
  return read ? `memory-${read.kind}:${read.dir.toLowerCase()}` : null;
}

export interface MemoryReadRowModel {
  kind: MemoryReadKind;
  /** Entry files read, first-read first, each once (MEMORY.md is not one). */
  files: string[];
  /** MEMORY.md was read. */
  index: boolean;
  /** Searches: their patterns, each once. */
  queries: string[];
  status: MemoryRead["status"];
  reads: MemoryRead[];
}

/** The row for a turn's memory reads (or searches). A failed call stays listed with its error. */
export function memoryReadRow(reads: readonly MemoryRead[]): MemoryReadRowModel | null {
  if (!reads.length) return null;
  const files: string[] = [];
  const queries: string[] = [];
  let index = false;
  let status: MemoryRead["status"] = "completed";
  for (const r of reads) {
    status = status === "running" || r.status === "running" ? "running" : status === "failed" || r.status === "failed" ? "failed" : "completed";
    if (r.query && !queries.includes(r.query)) queries.push(r.query);
    if (r.kind !== "read" || !r.file) continue;
    if (r.file === MEMORY_INDEX_FILE) index = true;
    else if (!files.includes(r.file)) files.push(r.file);
  }
  return { kind: reads[0]!.kind, files, index, queries, status, reads: [...reads] };
}

/** An entry file's name without `.md` (how the row names it). */
export const memoryEntryName = (file: string): string => file.replace(/\.md$/i, "");
