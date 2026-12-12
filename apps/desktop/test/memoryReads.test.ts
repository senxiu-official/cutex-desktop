// Project memory reads in the timeline (owner 2026-12-06): 「查看项目记忆 · <name>」, 「查看项目记忆索引」, 「搜索项目记忆」,
// gathered apart from 「更新项目记忆」. modules/projects/memoryReads.
import { describe, expect, it } from "vitest";
import type { RawItem } from "../src/renderer/src/lib/timeline";
import { memoryDirOf, memoryReadGatherKey, memoryReadOf, memoryReadRow } from "../src/renderer/src/modules/projects/memoryReads";
import { memoryGatherKey } from "../src/renderer/src/modules/projects/memoryEdits";

const DIR = "C:\\Users\\sample\\.cutex\\projects\\example-301fa5b7fa0d\\memory";
const claude = (tool: string, args: Record<string, unknown>, status = "completed", text = "ok"): RawItem =>
  ({ type: "dynamicToolCall", id: `${tool}-${JSON.stringify(args)}`, namespace: "claude", tool, arguments: args, status, contentItems: [{ type: "inputText", text }] }) as RawItem;
const codex = (action: Record<string, unknown>, status = "completed", output = ""): RawItem =>
  ({ type: "commandExecution", id: "c", command: "cat x", status, aggregatedOutput: output, commandActions: [action] }) as RawItem;

describe("memoryReadOf", () => {
  it("Claude Read of a memory entry and of the index", () => {
    expect(memoryReadOf(claude("Read", { file_path: `${DIR}\\project-team-roles.md` }))).toMatchObject({ kind: "read", file: "project-team-roles.md", status: "completed", error: null });
    expect(memoryReadOf(claude("Read", { file_path: `${DIR}\\MEMORY.md` }))).toMatchObject({ kind: "read", file: "MEMORY.md" });
  });
  it("Codex read action (cat / Get-Content), POSIX paths too", () => {
    expect(memoryReadOf(codex({ type: "read", command: "cat", name: "a.md", path: "/home/jy/.cutex/projects/demo-0123456789ab/memory/a.md" }))).toMatchObject({ kind: "read", file: "a.md", dir: "/home/jy/.cutex/projects/demo-0123456789ab/memory" });
  });
  it("a search whose path is the memory directory (or a file in it)", () => {
    expect(memoryReadOf(claude("Grep", { pattern: "Director", path: DIR }))).toMatchObject({ kind: "search", query: "Director", file: null });
    expect(memoryReadOf(claude("Glob", { pattern: "*.md", path: `${DIR}\\` }))).toMatchObject({ kind: "search" });
    expect(memoryReadOf(codex({ type: "search", query: "gate", path: DIR }))).toMatchObject({ kind: "search", query: "gate" });
    expect(memoryReadOf(codex({ type: "listFiles", path: DIR }))).toMatchObject({ kind: "search", query: null });
    expect(memoryReadOf(claude("Grep", { pattern: "x", path: `${DIR}\\a.md` }))).toMatchObject({ kind: "search", file: "a.md" });
  });
  it("not memory: other folders, Claude Code's own memory, mixed or unstructured commands, other tools", () => {
    expect(memoryReadOf(claude("Read", { file_path: "D:\\work\\README.md" }))).toBeNull();
    expect(memoryReadOf(claude("Read", { file_path: "C:\\Users\\x\\.claude\\projects\\D--work\\memory\\a.md" }))).toBeNull();
    expect(memoryReadOf(claude("Grep", { pattern: "x", path: "D:\\work" }))).toBeNull();
    expect(memoryReadOf(claude("Grep", { pattern: "x" }))).toBeNull();
    expect(memoryReadOf({ type: "commandExecution", id: "c", command: `cat ${DIR}\\a.md`, status: "completed", commandActions: [{ type: "unknown" }] } as RawItem)).toBeNull();
    expect(memoryReadOf({ type: "commandExecution", id: "c", command: "x", status: "completed", commandActions: [{ type: "read", path: `${DIR}\\a.md` }, { type: "read", path: `${DIR}\\b.md` }] } as RawItem)).toBeNull();
    expect(memoryReadOf(claude("Write", { file_path: `${DIR}\\a.md` }))).toBeNull();
  });
  it("a failed read keeps its error", () => {
    expect(memoryReadOf(claude("Read", { file_path: `${DIR}\\gone.md` }, "failed", "File does not exist."))).toMatchObject({ status: "failed", error: "File does not exist." });
    expect(memoryReadOf(codex({ type: "read", path: `${DIR}\\gone.md` }, "failed", "cat: no such file"))).toMatchObject({ status: "failed", error: "cat: no such file" });
  });
});

describe("gathering", () => {
  it("reads and searches each have their own key, never the edit row's", () => {
    const read = memoryReadGatherKey(claude("Read", { file_path: `${DIR}\\a.md` }));
    const search = memoryReadGatherKey(claude("Grep", { pattern: "x", path: DIR }));
    const edit = memoryGatherKey({ type: "fileChange", id: "f", status: "completed", changes: [{ path: `${DIR}\\a.md`, kind: { type: "add" }, diff: "x" }] } as RawItem);
    expect(read).toMatch(/^memory-read:/);
    expect(search).toMatch(/^memory-search:/);
    expect(new Set([read, search, edit]).size).toBe(3);
    expect(memoryReadGatherKey(claude("Read", { file_path: `c${DIR.slice(1)}\\b.md` }))).toBe(read);
  });
  it("the row: entries once in first-read order, the index apart, queries once, a failure marks it", () => {
    const reads = [`${DIR}\\b.md`, `${DIR}\\MEMORY.md`, `${DIR}\\a.md`, `${DIR}\\b.md`, `${DIR}\\c.md`].map((p) => memoryReadOf(claude("Read", { file_path: p }))!);
    expect(memoryReadRow(reads)).toMatchObject({ kind: "read", files: ["b.md", "a.md", "c.md"], index: true, status: "completed" });
    expect(memoryReadRow([memoryReadOf(claude("Read", { file_path: `${DIR}\\MEMORY.md` }))!])).toMatchObject({ files: [], index: true });
    const failed = memoryReadOf(claude("Read", { file_path: `${DIR}\\x.md` }, "failed", "nope"))!;
    expect(memoryReadRow([reads[0]!, failed])!.status).toBe("failed");
    expect(memoryReadRow([memoryReadOf(claude("Grep", { pattern: "x", path: DIR }))!, memoryReadOf(claude("Grep", { pattern: "x", path: DIR }))!])).toMatchObject({ kind: "search", queries: ["x"] });
    expect(memoryReadRow([])).toBeNull();
  });
  it("memoryDirOf", () => {
    expect(memoryDirOf(DIR)).toBe(DIR.replace(/\\/g, "/"));
    expect(memoryDirOf(`${DIR}\\`)).toBe(DIR.replace(/\\/g, "/"));
    expect(memoryDirOf("C:\\Users\\x\\.cutex\\projects\\NoHash\\memory")).toBeNull();
  });
});

describe("shared with the phone (cutex-client toolRows)", () => {
  it("the shared readers use the desktop's memory file rules", async () => {
    const shared = await import("@cutex-desktop/cutex-client/toolRows");
    const desktop = await import("../src/shared/projectMemory");
    expect(shared.MEMORY_INDEX_FILE).toBe(desktop.MEMORY_INDEX_FILE);
    expect(shared.MAX_MEMORY_FILE_NAME_CHARS).toBe(desktop.MAX_MEMORY_FILE_NAME_CHARS);
    expect(memoryReadOf).toBe(shared.memoryReadOf);
  });
});
