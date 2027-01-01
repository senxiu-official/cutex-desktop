import { describe, expect, it, vi } from "vitest";
import type { EventEnvelope } from "@cutex-desktop/protocol";
import { historyActionFailure } from "../src/renderer/src/lib/actionFailure";
import { jobToolFailure } from "../src/renderer/src/lib/jobToolHistory";
import { taskRowOutcome } from "../src/renderer/src/lib/taskRows";
import { applyEvent, emptyTimeline, orderedEntries, type TimelineEntry } from "../src/renderer/src/lib/timeline";
import { matchesStandardTool } from "../src/renderer/src/lib/standardToolRows";
import { createWorkStatusSelector, segmentEntries, summarize, toolDetail, type ToolEntry } from "../src/renderer/src/lib/workGroups";

const tool = (id: string, item: Record<string, unknown>, turnId = "t1"): TimelineEntry => ({ kind: "tool", id, turnId, item: { id, ...item } as never });
const agent = (id: string, turnId = "t1"): TimelineEntry => ({ kind: "agent", id, text: "…", turnId, streaming: false });

describe("segmentEntries", () => {
  it("parses each list receipt once and reuses unchanged completed history across structural edits", () => {
    const text = JSON.stringify({ ok: true, agents: [], marker: "perf-history" }).padEnd(32 * 1024);
    const receipt = (id: string, isError = false) => tool(id, {
      type: "mcpToolCall", server: "cutex", tool: "agent_list", status: "completed",
      result: { content: [{ type: "text", text }], isError },
    }) as ToolEntry;
    const rows = Array.from({ length: 80 }, (_, n) => receipt(String(n)));
    const parse = vi.spyOn(JSON, "parse");
    const count = () => parse.mock.calls.filter(([source]) => source === text).length;
    try {
      expect(summarize(rows)).toMatchObject({ tools: 80, failed: 0 });
      expect(count()).toBe(80);
      parse.mockClear();
      const statusOf = createWorkStatusSelector();
      const group = (entries: TimelineEntry[]) => segmentEntries(entries, {
        statusOf, gather: item => { expect(matchesStandardTool(item)).toBe(true); return null; },
      })[0];
      const closed = [...rows, agent("reply")];
      expect(group(closed)).toMatchObject({ kind: "work", open: false, summary: { failed: 0 } });
      expect(count()).toBe(80);
      expect(group([...closed, receipt("next")])).toMatchObject({ summary: { failed: 0 } });
      expect(count()).toBe(81);
      expect(group([receipt("0", true), ...closed.slice(1)])).toMatchObject({ summary: { failed: 1 } });
      expect(count()).toBe(82);
      const structured = tool("0", { ...rows[0]!.item, result: { structuredContent: { ok: true, agents: [] } } });
      expect(group([structured, ...closed.slice(1)])).toMatchObject({ summary: { failed: 0 } });
      expect(count()).toBe(82);
    } finally {
      parse.mockRestore();
    }
  });
  it("keeps generated images and unavailable media visible outside work groups", () => {
    const image: TimelineEntry = { kind: "other", id: "image", turnId: "t1", item: { id: "image", type: "imageGeneration", result: "data:image/png;base64,aA==" } };
    const unavailable: TimelineEntry = { kind: "other", id: "missing", turnId: "t1", item: { id: "missing", type: "imageGeneration", result: { type: "imageNotLoaded", reason: "blob_size_limit" } } };
    const segments = segmentEntries([tool("cmd", { type: "commandExecution" }), image, unavailable]);
    expect(segments.map(s => s.kind)).toEqual(["work", "entry", "entry"]);
    expect(segments[1]).toEqual({ kind: "entry", entry: image });
    expect(segments[2]).toEqual({ kind: "entry", entry: unavailable });
  });
  it("counts a Claude agent's Agent / Task calls as subagent actions, not tools", () => {
    const segs = segmentEntries([
      tool("a", { type: "commandExecution", command: "ls", status: "completed", exitCode: 0 }),
      tool("b", { type: "dynamicToolCall", namespace: "claude", tool: "Agent", status: "completed" }),
      tool("c", { type: "dynamicToolCall", namespace: "claude", tool: "Task", status: "inProgress" }),
      tool("d", { type: "dynamicToolCall", namespace: "claude", tool: "WebSearch", status: "completed" }),
      agent("m1"),
    ]);
    const first = segs[0] as Extract<(typeof segs)[number], { kind: "work" }>;
    expect(first.summary).toMatchObject({ commands: 1, tools: 1, agents: 2 });
  });
  it("closes a work group when the agent writes text and summarizes it", () => {
    const segs = segmentEntries(
      [
        tool("a", { type: "commandExecution", command: "ls", status: "completed", exitCode: 0, durationMs: 1000 }),
        { kind: "other", id: "r", turnId: "t1", item: { id: "r", type: "reasoning" } },
        tool("b", { type: "commandExecution", command: "cargo test", status: "failed", exitCode: 101, durationMs: 2500 }),
        tool("c", { type: "fileChange", changes: [{ path: "a.ts" }, { path: "b.ts" }], status: "completed" }),
        tool("d", { type: "fileChange", changes: [{ path: "a.ts" }], status: "completed" }),
        agent("m1"),
        tool("e", { type: "mcpToolCall", server: "cutex", tool: "send_message", status: "completed" }),
      ],
    );
    expect(segs.map((s) => s.kind)).toEqual(["work", "entry", "work"]);
    const first = segs[0]!;
    if (first.kind !== "work") throw new Error();
    expect(first.open).toBe(false);
    expect(first.summary).toEqual({ commands: 2, files: 2, tools: 0, agents: 0, failed: 1, durationMs: 3500, reasoning: 0 });
    const last = segs[2]!;
    expect(last.kind === "work" && last.open).toBe(true);
  });

  it("keeps a trailing group open even after the turn ends", () => {
    const segs = segmentEntries([tool("a", { type: "commandExecution", status: "completed" })]);
    expect(segs[0]!.kind === "work" && segs[0]!.open).toBe(true);
  });

  it("received / sent messages also close the group", () => {
    const segs = segmentEntries(
      [
        tool("a", { type: "commandExecution", status: "completed" }),
        { kind: "sent", id: "s", turnId: "t1", to: "x", deliveryMode: "auto", text: "hi" },
        tool("b", { type: "commandExecution", status: "completed" }),
      ],
    );
    expect(segs.map((s) => s.kind)).toEqual(["work", "entry", "work"]);
  });

  it("folds reasoning with text into the steps, never empty reasoning, and names it only when alone", () => {
    const thought = (id: string, content: string[]): TimelineEntry => ({ kind: "reasoning", id, turnId: "t1", summary: [], content, streaming: false, startedAt: null, completedAt: null });
    const entries: TimelineEntry[] = [
      thought("r1", ["look at the queue"]),
      tool("a", { type: "commandExecution", command: "ls", status: "completed" }),
      thought("r2", [""]),
      agent("m1"),
      thought("r3", ["just thinking"]),
      thought("r4", ["more"]),
      agent("m2"),
    ];
    const segs = segmentEntries(entries);
    expect(segs.map((s) => s.kind)).toEqual(["work", "entry", "work", "entry"]);
    const [first, , second] = segs;
    if (first?.kind !== "work" || second?.kind !== "work") throw new Error();
    expect(first.steps.map((s) => s.id)).toEqual(["r1", "a"]);
    expect(first.summary).toMatchObject({ commands: 1, reasoning: 1 });
    expect(second.steps.map((s) => s.id)).toEqual(["r3", "r4"]);
    expect(second.summary).toMatchObject({ commands: 0, reasoning: 2 });
    // 推理过程 = 隐藏: reasoning leaves the timeline entirely.
    expect(segmentEntries(entries, { reasoning: false }).map((s) => s.kind)).toEqual(["work", "entry", "entry"]);
  });
});

describe("Claude interleaved turn, adapter wire events → timeline → work groups", () => {
  // Owner report 2026-10-21: short user-facing lines showed as 推理 · 0s inside a work group. The
  // desktop renders 推理 only for `reasoning` items; a Claude turn's interim text arrives as a
  // commentary `agentMessage` (claude-runtime subscription.py) and must stay normal text.
  const native = (method: string, params: unknown): EventEnvelope =>
    ({ contractVersion: 2, eventId: "e", cursor: "c", streamId: "s", sequence: 1, receivedAt: "", cutexSessionId: "me", hostId: "h", source: "app_server", sensitivity: "owner", correlation: {}, native: { kind: "notification", message: { method, params } } }) as EventEnvelope;
  const turnId = "turn-1";
  const item = (method: "item/started" | "item/completed", body: Record<string, unknown>) => native(method, { threadId: "t", turnId, item: body });

  it("thinking stays a 推理 step; interim text between tool calls is an agent entry, not reasoning", () => {
    const state = emptyTimeline();
    const events: EventEnvelope[] = [native("turn/started", { turn: { id: turnId, status: "inProgress" } })];
    for (const n of [1, 2]) {
      const r = { type: "reasoning", id: `r${n}`, summary: [] as string[], content: [] };
      const text = `我先看看第 ${n} 个文件。`;
      const cmd = { type: "commandExecution", id: `c${n}`, command: `ls ${n}`, status: "completed", exitCode: 0 };
      events.push(
        item("item/started", r),
        native("item/reasoning/summaryTextDelta", { threadId: "t", turnId, itemId: r.id, delta: `English thought ${n}`, summaryIndex: 0 }),
        item("item/completed", { ...r, summary: [`English thought ${n}`] }),
        item("item/started", { type: "agentMessage", id: `a${n}`, text: "", phase: "commentary" }),
        native("item/agentMessage/delta", { threadId: "t", turnId, itemId: `a${n}`, delta: text }),
        item("item/completed", { type: "agentMessage", id: `a${n}`, text, phase: "commentary" }),
        item("item/started", { ...cmd, status: "inProgress" }),
        item("item/completed", cmd),
      );
    }
    for (const e of events) applyEvent(state, e);
    const segs = segmentEntries(orderedEntries(state).filter((e) => e.turnId === turnId));
    const shape = segs.map((s) => (s.kind === "work" ? `work[${s.steps.map((st) => st.kind).join(",")}]` : s.entry.kind));
    expect(shape).toEqual(["work[reasoning]", "agent", "work[tool,reasoning]", "agent", "work[tool]"]);
    const agents = segs.flatMap((s) => (s.kind === "entry" && s.entry.kind === "agent" ? [s.entry.text] : []));
    expect(agents).toEqual(["我先看看第 1 个文件。", "我先看看第 2 个文件。"]);
    const reasoningText = segs.flatMap((s) => (s.kind === "work" ? s.steps.flatMap((st) => (st.kind === "reasoning" ? st.summary : [])) : []));
    expect(reasoningText).toEqual(["English thought 1", "English thought 2"]);
  });
});

describe("workGroupOutcome", () => {
  const cmd = (id: string, status: string, exitCode: number) => tool(id, { type: "commandExecution", status, exitCode }) as import("../src/renderer/src/lib/workGroups").ToolEntry;
  it("uses a later success after failures and ignores completed reasoning for the result", async () => {
    const { workGroupOutcome, summarize } = await import("../src/renderer/src/lib/workGroups");
    const steps: import("../src/renderer/src/lib/workGroups").StepEntry[] = [cmd("bad", "completed", 1), cmd("good", "completed", 0), { kind: "reasoning", id: "r", turnId: "t1", summary: ["done"], content: [], streaming: false, startedAt: null, completedAt: null }];
    expect(workGroupOutcome(steps).status).toBe("completed");
    expect(workGroupOutcome(steps).lastTool?.id).toBe("good");
    expect(summarize(steps).failed).toBe(1);
  });
  it("uses the last edit or tool call in a mixed group", async () => {
    const { workGroupOutcome } = await import("../src/renderer/src/lib/workGroups");
    const goodEdit = tool("edit", { type: "fileChange", status: "completed", changes: [] }) as import("../src/renderer/src/lib/workGroups").ToolEntry;
    const badTool = tool("call", { type: "dynamicToolCall", status: "failed", tool: "lookup" }) as import("../src/renderer/src/lib/workGroups").ToolEntry;
    expect(workGroupOutcome([cmd("bad", "failed", 1), goodEdit]).status).toBe("completed");
    expect(workGroupOutcome([cmd("good", "completed", 0), goodEdit, badTool]).status).toBe("failed");
  });
  it("keeps running ahead of historical failures", async () => {
    const { workGroupOutcome } = await import("../src/renderer/src/lib/workGroups");
    expect(workGroupOutcome([cmd("bad", "failed", 1), cmd("live", "inProgress", 1)]).status).toBe("running");
  });
  it("uses the sole command's result", async () => {
    const { workGroupOutcome } = await import("../src/renderer/src/lib/workGroups");
    expect(workGroupOutcome([cmd("good", "completed", 0)]).status).toBe("completed");
    expect(workGroupOutcome([cmd("bad", "failed", 1)]).status).toBe("failed");
  });
  it("combines PA runtime receipts with browser uncertainty, job approvals and genuine failures", async () => {
    const { workGroupOutcome, summarize, workToolStatus } = await import("../src/renderer/src/lib/workGroups");
    const call = (id: string, server: string, name: string, args: object, receipt: object, status = "completed") => tool(id, {
      type: "mcpToolCall", server, tool: name, status, arguments: args,
      result: { isError: status === "failed", content: [{ type: "text", text: JSON.stringify(receipt) }] },
    }) as ToolEntry;
    const args = { target: "cutex.00000000-0000-0000-0000-000000000124", actionId: "fixture-action", change: "restart" };
    const paRuntime = (status: string, ok: boolean) =>
      call(`pa-${status}`, "cutex", "pa_member_runtime", args, { ok: true, result: { ...args, ok, status } });
    const browser = call("browser", "cutex", "browser_files", {}, { error: { code: "outcome_unknown" } }, "failed");
    const jobApproval = call("job", "cutex_job", "submit", {}, { status: "approval_required" });
    const maintenance = call("maintenance", "cutex", "host_maintenance_command", {},
      { ok: false, status: "no_write", code: "maintenance_in_progress" });
    const agenda = call("agenda", "cutex", "agenda", { op: "list", projectId: "demo" }, { ok: true, result: { projectId: "demo", items: [] } });
    const unknown = paRuntime("response_uncertain", false);
    const refused = paRuntime("no_write", false);
    const completed = paRuntime("complete", true);
    const steps = [browser, jobApproval, agenda, maintenance, refused, unknown];
    expect(steps.map(({ item }) => workToolStatus(item)))
      .toEqual(["unknown", "approvalRequired", "completed", "failed", "failed", "unknown"]);
    expect(summarize(steps).failed).toBe(2);
    expect(workGroupOutcome(steps).status).toBe("unknown");
    expect(workGroupOutcome([...steps, completed]).status).toBe("completed");
    expect(summarize([...steps, completed]).failed).toBe(2);
  });
  it("distinguishes task file read success, refusal and unknown receipts in the same group", async () => {
    const { workGroupOutcome, summarize, workToolStatus } = await import("../src/renderer/src/lib/workGroups");
    const fileRef = "cutex:file/work-group-fixture";
    const read = (id: string, result: Record<string, unknown>, status: string) => tool(id, {
      type: "mcpToolCall", server: "cutex", tool: "task_file_read", status, arguments: { fileRef },
      result: { content: [{ type: "text", text: JSON.stringify(result) }] },
    }) as import("../src/renderer/src/lib/workGroups").ToolEntry;
    const success = read("read", { ok: true, file: { fileRef, bytes: 1 }, encoding: "base64", offset: 0, nextOffset: null, content: "YQ==" }, "completed");
    const refused = read("denied", { ok: false, code: "permission_denied" }, "completed");
    const unknown = read("unknown", { ok: false, code: "response_uncertain" }, "failed");
    expect([success, refused, unknown].map(({ item }) => workToolStatus(item))).toEqual(["completed", "failed", "unknown"]);
    const steps = [success, refused, unknown];
    expect(summarize(steps).failed).toBe(1);
    expect(workGroupOutcome(steps).status).toBe("unknown");
    expect(workGroupOutcome([refused, unknown, success]).status).toBe("completed");
  });

  it.each([
    [false, { ok: false, code: "custom_agenda_failure" }, "failed", 1],
    [true, { ok: false, code: "revision_conflict" }, "failed", 1],
    [false, { ok: false, code: "response_uncertain" }, "unknown", 0],
    [true, { ok: false, code: "approval_required" }, "approvalRequired", 0],
    [false, { ok: false, code: "approval_denied" }, "approvalDenied", 0],
    [true, { ok: true, result: { op: "update", agendaId: "ag-model-x", revision: 4 } }, "completed", 0],
  ] as const)("uses Claude agenda outcomes in the work group (transport success=%s, receipt=%j)", async (success, receipt, status, failed) => {
    const { workGroupOutcome, summarize } = await import("../src/renderer/src/lib/workGroups");
    const step = tool("claude-agenda", {
      type: "dynamicToolCall", namespace: "claude", tool: "agenda", status: "completed", success,
      arguments: { op: "update", agendaId: "ag-model-x" },
      contentItems: [{ type: "inputText", text: JSON.stringify(receipt) }],
    }) as ToolEntry;
    expect(workGroupOutcome([step]).status).toBe(status);
    expect(summarize([step]).failed).toBe(failed);
  });

  it("requires a complete MCP agenda receipt for a completed work group", async () => {
    const { workGroupOutcome, summarize } = await import("../src/renderer/src/lib/workGroups");
    const call = { type: "mcpToolCall", server: "cutex", tool: "agenda", status: "completed", arguments: { op: "update", agendaId: "ag-model-x" } };
    const result = { op: "update", agendaId: "ag-model-x" };
    const missingRevision = tool("missing-revision", { ...call, result: { structuredContent: { ok: true, result } } }) as ToolEntry;
    const truncated = tool("truncated", { ...call, result: { structuredContent: { ok: true, result: { ...result, revision: 1 } } }, truncated: true }) as ToolEntry;

    for (const step of [missingRevision, truncated]) {
      expect(workGroupOutcome([step]).status).toBe("unknown");
      expect(summarize([step]).failed).toBe(0);
    }
  });

  it.each([
    ["quota refusal in a completed envelope", "cutex", "quota_guard", "completed",
      { ok: false, status: "no_write", code: "quota_guard_self" }, "declined", "failed", 1],
    ["quota refusal in a failed envelope", "cutex", "quota_guard", "failed",
      { ok: false, status: "no_write", code: "quota_guard_self" }, "declined", "failed", 1],
    ["quota reply unconfirmed", "cutex", "quota_guard", "failed",
      { ok: false, status: "no_write", code: "response_uncertain" }, "completed", "unknown", 0],
    ["maintenance reply unconfirmed", "cutex", "host_maintenance_command", "failed",
      { ok: false, status: "response_uncertain" }, "completed", "unknown", 0],
    ["maintenance refused in a completed envelope", "cutex", "host_maintenance_command", "completed",
      { ok: false, status: "no_write", code: "maintenance_in_progress" }, "declined", "failed", 1],
    ["historical subagent start refused", "cutex", "external_subagent_start", "completed",
      { ok: false, status: "no_write", code: "not_granted" }, "declined", "failed", 1],
    ["supported subagent run refused", "cutex", "external_subagent_run", "completed",
      { ok: false, status: "no_write", code: "not_granted" }, "declined", "failed", 1],
    ["supported subagent run unconfirmed", "cutex", "external_subagent_run", "failed",
      { ok: false, code: "outcome_unknown" }, "completed", "unknown", 0],
    ["job approval pending", "cutex_job", "submit", "completed",
      { status: "approval_required" }, "completed", "approvalRequired", 0],
    ["job failure with a new reason code", "cutex_job", "query", "failed",
      { ok: false, code: "job.new_code:v2", message: "private error" }, "failed", "failed", 1],
    ["job reply unconfirmed", "cutex_job", "submit", "failed",
      { ok: false, code: "outcome_unknown" }, "completed", "unknown", 0],
    ["job request refused", "cutex_job", "submit", "completed",
      { ok: false, code: "job_request_refused" }, "declined", "failed", 1],
    ["owner declined quota approval", "cutex", "quota_guard", "failed",
      { ok: false, code: "approval_denied" }, "completed", "approvalDenied", 0],
  ] as const)("%s agrees with the receipt and counts the right number of failures", async (
    _name, server, name, status, result, rowStatus, groupStatus, failed,
  ) => {
    const { isWorkGroupFailure, summarize, workGroupOutcome } = await import("../src/renderer/src/lib/workGroups");
    const step = tool("receipt", { type: "mcpToolCall", server, tool: name, status,
      result: { isError: status === "failed", content: [{ type: "text", text: JSON.stringify(result) }] },
    }) as ToolEntry;
    const outcome = (server === "cutex_job" ? jobToolFailure(step.item) : null) ?? taskRowOutcome(step.item);
    expect(historyActionFailure(step.item, outcome).status).toBe(rowStatus);
    expect(isWorkGroupFailure(step.item)).toBe(failed === 1);
    expect(summarize([cmd("ok", "completed", 0), step]).failed).toBe(failed);
    expect(workGroupOutcome([step]).status).toBe(groupStatus);
  });
});

// Gemini (cutex r328 antigravity-r3): the host's own MCP calls project as `cutex.<tool>`, other Gemini dynamic tools in
// the `antigravity` namespace; both show as `namespace.tool` rows.
describe("Gemini tool rows", () => {
  it("names cutex.<tool> and antigravity.<tool>", () => {
    expect(toolDetail({ type: "mcpToolCall", server: "cutex", tool: "agent_list" } as never)).toBe("cutex.agent_list");
    expect(toolDetail({ type: "dynamicToolCall", namespace: "cutex", tool: "artifact_read" } as never)).toBe("cutex.artifact_read");
    expect(toolDetail({ type: "dynamicToolCall", namespace: "antigravity", tool: "web_fetch" } as never)).toBe("antigravity.web_fetch");
  });
});
