// The shared tool-row readers (desktop timeline + phone agent chat): one table each, pure.
import { describe, expect, it } from "vitest";
import {
  CLAUDE_TOOL_NAMES, claudeToolRow, claudeToolWordId, isBusWakeInput, jobCompletionFacts, knownOr, memoryReadOf, memoryReadRow, readSearchRow,
  shortToolError, TOOL_ERROR_CODES, toolArgs, toolErrorCode, toolItemKind, toolResult, webToolRow, withCode,
} from "../src/toolRows";

const claude = (tool: string, args: Record<string, unknown>, status = "completed") => ({ type: "dynamicToolCall", namespace: "claude", tool, arguments: args, status, contentItems: [{ type: "inputText", text: "boom" }] });
const MEM = "C:/Users/o/.cutex/projects/cutex-desktop-side-d671e65f52ab/memory";

describe("toolRows", () => {
  it("arguments and results: objects or JSON strings", () => {
    expect(toolArgs({ arguments: '{"a":1}' })).toEqual({ a: 1 });
    expect(toolArgs({ arguments: "nope" })).toEqual({});
    expect(toolResult({ result: { content: [{ type: "text", text: '{"ok":true}' }] } })).toEqual({ ok: true });
    expect(toolResult({ result: { structuredContent: { ok: false } } })).toEqual({ ok: false });
  });
  it("item kinds and Claude word ids", () => {
    expect(["commandExecution", "fileChange", "mcpToolCall", "dynamicToolCall", "collabAgentToolCall", "webSearch", "imageView", "x"].map((type) => toolItemKind({ type }))).toEqual(["command", "fileChange", "mcp", "mcp", "agent", "web", "imageView", "other"]);
    expect(claudeToolWordId(claude("Read", {}))).toBe("read");
    expect(claudeToolWordId(claude("Skill", {}))).toBe("claude.skill");
    expect(claudeToolWordId(claude("NotebookRun", {}))).toBeNull();
    expect(claudeToolRow(claude("Skill", { skill: "pdf" }))).toEqual({ kind: "skill", detail: "pdf" });
    expect(CLAUDE_TOOL_NAMES).toContain("AskUserQuestion");
  });
  it("reads, searches and web lookups from structured fields only", () => {
    expect(readSearchRow(claude("Read", { file_path: "a.ts", offset: 40 }))?.summary).toBe("a.ts:40");
    expect(readSearchRow(claude("Grep", { pattern: "foo", path: "src" }))).toMatchObject({ kind: "search", summary: "foo · src" });
    expect(readSearchRow({ type: "commandExecution", command: "cat a; rm b", commandActions: [{ type: "read", path: "a" }, { type: "unknown" }] })).toBeNull();
    expect(webToolRow(claude("WebFetch", { url: "https://x.dev/a" }))).toMatchObject({ kind: "webPage", url: "https://x.dev/a" });
    expect(webToolRow({ type: "webSearch", query: "", action: { type: "search", query: "rust" } })?.summary).toBe("rust");
  });
  it("memory reads and their row (a failed read keeps its error)", () => {
    const read = memoryReadOf(claude("Read", { file_path: `${MEM}/feedback-x.md` }));
    expect(read).toMatchObject({ kind: "read", file: "feedback-x.md" });
    const bad = memoryReadOf(claude("Read", { file_path: `${MEM}/MEMORY.md` }, "failed"));
    expect(bad?.error).toBe("boom");
    expect(memoryReadRow([read!, bad!])).toMatchObject({ files: ["feedback-x.md"], index: true, status: "failed" });
    expect(memoryReadOf(claude("Read", { file_path: "C:/x/notes.md" }))).toBeNull();
  });
  it("bus wake: the client id first, the text only without one", () => {
    expect(isBusWakeInput({ clientId: "agent-bus-wake-1", text: "anything" })).toBe(true);
    expect(isBusWakeInput({ clientId: "phone-1", text: "Read and handle the unread notes other agents left for you." })).toBe(false);
    expect(isBusWakeInput({ text: "Read and handle the unread notes other agents left for you." })).toBe(true);
  });
  it("tool error codes, aliases and bus_timeout seconds; unknown codes keep their text", () => {
    expect(toolErrorCode("target_unavailable", null)).toEqual({ code: "target_offline" });
    expect(toolErrorCode("bus_timeout", "no receipt within 10s")).toEqual({ code: "bus_timeout", seconds: 10 });
    expect(toolErrorCode("agent_not_found", null)).toBeNull();
    expect(shortToolError("agent_not_found", "no agent named nobody")).toBe("agent_not_found: no agent named nobody");
    expect(TOOL_ERROR_CODES).toContain("persistence_unavailable");
  });
  it("unknown codes with injected words", () => {
    const words: Record<string, string> = { with: "{words}（{code}）", "s.done": "完成", other: "其他状态" };
    const t = (k: string, v?: Record<string, string | number>) => (words[k] ?? k).replace(/\{(\w+)\}/g, (_, n: string) => String(v?.[n] ?? ""));
    const has = (k: string) => k in words;
    expect(knownOr(t, has, "with", "s", "done", "other")).toBe("完成");
    expect(knownOr(t, has, "with", "s", "retired_foo", "other")).toBe("其他状态（retired_foo）");
    expect(withCode(t, "with", "x", null)).toBe("x（null）");
  });
  it("job completion facts", () => {
    expect(jobCompletionFacts({ jobId: "job_1", actionId: "build", terminalStatus: "launchUnknown", execution: { observedRunDurationMillis: 61_400 } })).toEqual({ jobId: "job_1", actionId: "build", state: "launch_unknown", exitCode: null, seconds: 61, reason: null });
    expect(jobCompletionFacts({ jobId: "job_1" })).toBeNull();
  });
});

describe("cutex tool calls (shared with the desktop timeline and the phone)", () => {
  it("fills phrase slots and drops an empty one with its space", async () => {
    const { fillToolPhrase, loadedTools, cutexToolRowNames } = await import("../src/toolRows");
    expect(fillToolPhrase("查看了 {project} 的动态", { project: "Waveline" })).toBe("查看了 Waveline 的动态");
    expect(fillToolPhrase("搜索了网页 {name}", {})).toBe("搜索了网页");
    expect(fillToolPhrase("Paused {who}", { who: "peer-relay" })).toBe("Paused peer-relay");
    expect(loadedTools("select:mcp__cutex__agent_resume,Read")).toEqual(["agent_resume", "Read"]);
    expect(loadedTools("slack send")).toBeNull();
    expect(cutexToolRowNames().length).toBeGreaterThanOrEqual(40);
  });
  it("r337 account tool names and fields read like the profile ones", async () => {
    const { cutexToolCall } = await import("../src/toolRows");
    expect(cutexToolCall("account_list", {}, null)).toMatchObject({ key: "profileList", event: "read" });
    expect(cutexToolCall("pa_account_quota", { accountId: "p-sol" }, { accountId: "p-sol", accountName: "Sol" })).toMatchObject({ key: "profileQuota", name: "Sol" });
    expect(cutexToolCall("pa_account_quota", { accountId: "p-sol" }, null)?.name).toBe("p-sol");
    expect(cutexToolCall("pa_account_suggest", { accountId: "p-sol" }, { currentAccountName: "Sol" })).toMatchObject({ key: "profileSuggest", name: "Sol" });
    // Older history keeps the profile spelling.
    expect(cutexToolCall("pa_profile_quota", { profileId: "p-sol" }, { profileName: "Sol" })?.name).toBe("Sol");
    expect(cutexToolCall("pa_reset_credit_list", { accountId: "p-sol" }, null)?.name).toBe("p-sol");
    expect(toolErrorCode("project_account_out_of_scope", null)).toEqual({ code: "project_profile_out_of_scope" });
    expect(toolErrorCode("project_account_scope_revision_conflict", null)).toEqual({ code: "revision_conflict" });
  });
});

describe("steady tray rules (shared with the desktop and the phone 接下来)", () => {
  it("holds the old height when rows leave, at most the rows that left, and lingers 2 s", async () => {
    const { heldHeight, lingers, STEADY_GRACE_MS } = await import("../src/steadyTray");
    expect(heldHeight({ rows: 3, height: 140 }, 2, 96)).toBe(140);
    expect(heldHeight({ rows: 3, height: 300 }, 2, 96)).toBe(144);
    expect(heldHeight({ rows: 2, height: 96 }, 3, 140)).toBeNull();
    expect(heldHeight({ rows: 3, height: 300 }, 2, 96, 76)).toBe(172);
    expect(lingers(1000, 1000 + STEADY_GRACE_MS - 1)).toBe(true);
    expect(lingers(1000, 1000 + STEADY_GRACE_MS)).toBe(false);
    expect(lingers(null, 5)).toBe(false);
  });
});
