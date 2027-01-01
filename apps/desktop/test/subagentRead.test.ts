// Owner 2026-12-12: a Codex sub-agent card (Maidling) stayed on 「…」 and no sub-agent showed its model or
// reasoning effort. The card's `thread/read includeTurns:true` held the parent session's single cutex
// heavy-read slot while Native flushed and hydrated the running child (deprecated for paginated threads in
// 0.177). shared/subagentRead reads the thread without turns, then a page of its latest turns. The fixtures
// are Native r76 (0.172) and r77 (0.177) answers for a running child, read through cutex r332.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { olderTurnsOmitted, readSubAgentThread, SUBAGENT_CARD_TURNS, type NativeCall } from "../src/shared/subagentRead";
import { timelineFromThreadRead, orderedEntries, type TimelineState } from "../src/renderer/src/lib/timeline";
import { childStatusFromThreadRead, subAgentMetaFromThreadRead, subAgentModel, subAgentsOf } from "../src/renderer/src/lib/subagents";
import { subAgentSpanFromThreadRead } from "../src/renderer/src/lib/finishedSubagents";

type Fixture = { threadReadLight: { thread: Record<string, unknown> }; turnsListFull: { data: unknown[]; nextCursor: string | null }; parentSpawnItem: Record<string, unknown> };
const load = (tag: string): Fixture => JSON.parse(readFileSync(new URL(`./fixtures/subagent-read/${tag}-running-child.json`, import.meta.url), "utf8"));

class ApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`);
  }
}

function native(fx: Fixture, overrides: Partial<Record<string, (params: Record<string, unknown>) => unknown>> = {}) {
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const call: NativeCall = async (method, params) => {
    calls.push({ method, params });
    const own = overrides[method];
    if (own) return own(params);
    if (method === "thread/read") return params.includeTurns ? { ...fx.threadReadLight, thread: { ...fx.threadReadLight.thread, turns: fx.turnsListFull.data } } : fx.threadReadLight;
    if (method === "thread/turns/list") return fx.turnsListFull;
    throw new Error(`unexpected ${method}`);
  };
  return { call, calls };
}

/** "user" for the child's task, the raw item type for tool rows. */
const itemTypes = (timeline: TimelineState) => orderedEntries(timeline).map((e) => (e.kind === "tool" ? String(e.item.type) : e.kind));

describe.each(["r76", "r77"])("sub-agent card read on Native %s", (tag) => {
  const fx = load(tag);
  const threadId = String(fx.threadReadLight.thread.id);

  it("reads the thread without turns, then its latest turns, never the full hydration", async () => {
    const { call, calls } = native(fx);
    const result = await readSubAgentThread(call, threadId, "full");
    expect(calls).toEqual([
      { method: "thread/read", params: { threadId, includeTurns: false } },
      { method: "thread/turns/list", params: { threadId, limit: SUBAGENT_CARD_TURNS, sortDirection: "desc", itemsView: "full" } },
    ]);
    expect(itemTypes(timelineFromThreadRead(result))).toEqual(["user", "mcpToolCall"]);
    expect(childStatusFromThreadRead(result)).toBe("running");
    expect(subAgentMetaFromThreadRead(result).nickname).toBe(fx.threadReadLight.thread.agentNickname);
    expect(olderTurnsOmitted(result)).toBe(false);
  });

  it("settles from the last turn alone, without its items", async () => {
    const { call, calls } = native(fx);
    await readSubAgentThread(call, threadId, "settle");
    expect(calls[1]).toEqual({ method: "thread/turns/list", params: { threadId, limit: 1, sortDirection: "desc", itemsView: "notLoaded" } });
  });

  it("names the sub-agent's model and effort from the parent's spawn call", () => {
    const timeline = timelineFromThreadRead({ thread: { id: "parent", turns: [{ id: "t1", status: "completed", items: [fx.parentSpawnItem] }] } });
    const info = subAgentsOf(timeline).get(threadId);
    expect(info).toMatchObject({ model: "gpt-5.4", effort: "medium" });
    expect(subAgentModel(info, fx.threadReadLight)).toEqual({ model: "gpt-5.4", effort: "medium" });
    // Without the spawn row: the child's own model (its reasoningEffort is null on both versions).
    expect(subAgentModel(undefined, fx.threadReadLight)).toEqual({ model: "gpt-5.4", effort: null });
  });
});

describe("sub-agent card read fallbacks", () => {
  const fx = load("r77");
  const threadId = String(fx.threadReadLight.thread.id);

  it("reads a legacy-history thread the old way", async () => {
    const legacy = { ...fx, threadReadLight: { thread: { ...fx.threadReadLight.thread, historyMode: "legacy" } } };
    const { call, calls } = native(legacy);
    await readSubAgentThread(call, threadId, "full");
    expect(calls.map((c) => [c.method, c.params.includeTurns])).toEqual([["thread/read", false], ["thread/read", true]]);
  });

  it("falls back to the full read when thread/turns/list itself is refused", async () => {
    const { call, calls } = native(fx, { "thread/turns/list": () => { throw new ApiError("native_-32601", "method not found"); } });
    const result = await readSubAgentThread(call, threadId, "full");
    expect(calls.map((c) => c.method)).toEqual(["thread/read", "thread/turns/list", "thread/read"]);
    expect(itemTypes(timelineFromThreadRead(result))).toEqual(["user", "mcpToolCall"]);
  });

  it("falls back when cutex says the method is an unknown variant (an older Native)", async () => {
    const { call, calls } = native(fx, { "thread/turns/list": () => { throw new ApiError("native_-32600", "Invalid request: unknown variant `thread/turns/list`, expected one of `thread/read`"); } });
    await readSubAgentThread(call, threadId, "full");
    expect(calls.map((c) => c.method)).toEqual(["thread/read", "thread/turns/list", "thread/read"]);
  });

  it.each(["native_method_denied", "foreign_thread"])("falls back when cutex does not forward the method (%s)", async (code) => {
    const { call, calls } = native(fx, { "thread/turns/list": () => { throw new ApiError(code, "not forwarded"); } });
    await readSubAgentThread(call, threadId, "full");
    expect(calls.map((c) => c.method)).toEqual(["thread/read", "thread/turns/list", "thread/read"]);
  });

  // Review 95c18cf7b P2-1: only a missing method is read the old way; anything else goes to the card's retry.
  it.each([
    ["heavy_read_capacity_exceeded", "busy"],
    ["request_outcome_unknown", "lost"],
    ["native_-32603", "internal error"],
    ["native_-32600", "Invalid request: missing field `threadId`"],
    ["native_-32600", "Invalid request: unknown variant `another/method`, expected `thread/read`"],
    ["session_not_found", "gone"],
    ["runtime_offline", "offline"],
  ])("passes %s (%s) on instead of asking for the heavier read", async (code, message) => {
    const { call, calls } = native(fx, { "thread/turns/list": () => { throw new ApiError(code, message); } });
    await expect(readSubAgentThread(call, threadId, "full")).rejects.toThrow(code);
    expect(calls).toHaveLength(2);
  });

  it("light reads stay one call", async () => {
    const { call, calls } = native(fx);
    await readSubAgentThread(call, threadId, "light");
    expect(calls).toHaveLength(1);
  });

  it("marks a page that left older turns out; the span then starts at createdAt", async () => {
    const done = { ...fx.turnsListFull, nextCursor: "older", data: [{ ...(fx.turnsListFull.data[0] as object), status: "completed", startedAt: 1797076900, completedAt: 1797076950 }] };
    const settled = { ...fx, threadReadLight: { thread: { ...fx.threadReadLight.thread, status: { type: "idle" } } }, turnsListFull: done };
    const { call } = native(settled);
    const result = await readSubAgentThread(call, threadId, "settle");
    expect(olderTurnsOmitted(result)).toBe(true);
    expect(childStatusFromThreadRead(result)).toBe("completed");
    expect(subAgentSpanFromThreadRead(result)).toEqual({ startedAt: fx.threadReadLight.thread.createdAt, endedAt: 1797076950 });
  });

  it("accepts a page whose entries wrap the turn", async () => {
    const wrapped = { ...fx, turnsListFull: { ...fx.turnsListFull, data: fx.turnsListFull.data.map((turn) => ({ turn, metadata: null })) } };
    const { call } = native(wrapped);
    expect(itemTypes(timelineFromThreadRead(await readSubAgentThread(call, threadId, "full")))).toEqual(["user", "mcpToolCall"]);
  });
});

