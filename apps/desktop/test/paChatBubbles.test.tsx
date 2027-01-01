// @vitest-environment jsdom
// A personal assistant's conversation as a chat (owner 2026-12-05, lib/paChat): continuous text is one bubble, a tool
// call or reasoning ends it (one faint line between bubbles), cards stay out of bubbles. Tables, code blocks, pictures
// and formulas are inside the bubble (owner 2026-12-20, like the phone; v2 of 2026-12-05 had put them between bubbles).
// Other agents' timelines are unchanged.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: () => ({ status: "opened" }) }, refs: {}, ui: { notice: () => {} } } }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideShowsHost: () => true, sideOpen: vi.fn() }));

const { bareToolName, chatWorkLine, mergeTextRuns, stepAction, stepAttention, stepPhrase, withRunPrefix } = await import("../src/renderer/src/lib/paChat");
const { splitStandalone } = await import("../src/renderer/src/lib/interactionTools");
const { zhCN, en } = await import("../src/renderer/src/lib/paChatMessages");
const { zhCN: fullZh } = await import("../src/renderer/src/i18n/zh-CN");
const { en: fullEn } = await import("../src/renderer/src/i18n/en");
const { applyTerms, DEFAULT_TERMS } = await import("../src/renderer/src/lib/terms");
const { segmentEntries } = await import("../src/renderer/src/lib/workGroups");
const { timelineFromThreadRead, orderedEntries } = await import("../src/renderer/src/lib/timeline");
const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fmt = (msgs: Record<string, string>) => (key: string, vars?: Record<string, string | number>) => (msgs[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ""));
const tool = (id: string, server: string, name: string, status = "completed") => ({ type: "mcpToolCall", id, server, tool: name, status, arguments: {}, result: null });
const agent = (id: string, text: string) => ({ type: "agentMessage", id, text });
const TABLE = "| 时间 | 安排 |\n|---|---|\n| 周六 | 看展 |";
const thread = (items: unknown[], status = "completed") => timelineFromThreadRead({ thread: { id: "t", turns: [{ id: "turn-1", status, items }] } } as never);
const segmentsOf = (items: unknown[]) => segmentEntries(orderedEntries(thread(items)));

describe("text runs (one bubble per continuous run)", () => {
  it("joins agent texts that follow each other; a tool call ends the run", () => {
    const segs = mergeTextRuns(segmentsOf([
      { type: "userMessage", id: "u", content: [{ type: "text", text: "hi" }] },
      agent("a1", "one"), agent("a2", "two"),
      tool("t1", "maps", "search_places"),
      agent("a3", "three"),
    ]));
    expect(segs.map((s) => (s.kind === "work" ? "work" : s.entry.kind))).toEqual(["user", "agent", "work", "agent"]);
    const run = segs[1]!;
    expect(run.kind === "entry" && run.entry.kind === "agent" && run.entry.text).toBe("one\n\ntwo");
    // the run keeps its first row (stable key while it grows) and answers to its last item (reply actions, fold)
    expect(run.kind === "entry" && "runKey" in run && run.runKey?.id).toBe("a1");
    expect(run.kind === "entry" && run.entry.id).toBe("a2");
    expect(segs[3]!.kind === "entry" && !("runKey" in segs[3]!)).toBe(true);
  });

  it("reasoning between texts is a step too: two bubbles", () => {
    const segs = mergeTextRuns(segmentsOf([agent("a1", "one"), { type: "reasoning", id: "r", summary: ["thinking"], content: [] }, agent("a2", "two")]));
    expect(segs.map((s) => s.kind === "work" ? "work" : s.entry.kind)).toEqual(["agent", "work", "agent"]);
  });

  it("a card between texts is not in a bubble and splits them", () => {
    const segs = mergeTextRuns(segmentsOf([agent("a1", "before"), { type: "plan", id: "p", text: "1. plan step" }, agent("a2", "after")]));
    expect(segs.map((s) => s.kind === "work" ? "work" : s.entry.kind)).toEqual(["agent", "plan", "agent"]);
  });

  it("while the last text streams, the run's earlier text stays in front of it", () => {
    const segs = mergeTextRuns(segmentsOf([agent("a1", "one"), agent("a2", "tw")]));
    const run = segs[0]!;
    if (run.kind !== "entry" || run.entry.kind !== "agent") throw new Error("no run");
    const live = { ...run.entry, text: "two, longer", runPrefix: undefined, streaming: true };
    expect(withRunPrefix(run.entry, live).text).toBe("one\n\ntwo, longer");
    expect(withRunPrefix(run.entry, run.entry)).toBe(run.entry);
  });
});

describe("the line between bubbles", () => {
  const steps = (items: unknown[]) => { const s = segmentsOf(items).find((x) => x.kind === "work"); if (!s || s.kind !== "work") throw new Error("no work"); return s.steps; };
  it("names what the calls did: 「看了日程、查了地图、查了天气 · 3 步」", () => {
    const s = steps([tool("t1", "calendar", "list_events"), tool("t2", "maps", "search_places"), tool("t3", "weather", "forecast"), agent("a", "ok")]);
    expect(chatWorkLine(s, fmt(zhCN), false)).toBe("看了日程、查了地图、查了天气 · 3 步");
    expect(chatWorkLine(s, fmt(en), false)).toBe("Checked the calendar, Searched the map, Checked the weather · 3 steps");
  });
  it("one step reads as its action; a running step as 「正在…」; an unknown tool by name; reasoning only when alone", () => {
    expect(chatWorkLine(steps([tool("t1", "maps", "route"), agent("a", "ok")]), fmt(zhCN), false)).toBe("查了路线");
    expect(chatWorkLine(steps([tool("t1", "dining", "reserve_table", "inProgress")]), fmt(zhCN), true)).toBe("正在调用预订相关工具…");
    expect(stepAction({ kind: "tool", id: "x", turnId: "t", item: tool("x", "cutex", "frobnicate") } as never)).toEqual({ action: "tool", name: "frobnicate" });
    const thinking = steps([{ type: "reasoning", id: "r", summary: ["hm"], content: [] }, tool("t1", "web", "web_search"), agent("a", "ok")]);
    expect(chatWorkLine(thinking, fmt(zhCN), false)).toBe("搜了网页 · 2 步");
  });

  it("skips unneeded roster payloads but reads the returned target of supported calls", () => {
    const rosterText = JSON.stringify({ ok: true, agents: [], marker: "pa-roster" }).padEnd(32768);
    const resumeText = JSON.stringify({ name: "Fixture", ok: true });
    const step = (name: string, text: string, args: Record<string, string>) => ({
      kind: "tool" as const, id: name, turnId: "turn",
      item: { ...tool(name, "cutex", name), arguments: args, result: { content: [{ type: "text", text }] } },
    });
    const roster = step("agent_list", rosterText, {});
    const resume = step("agent_resume", resumeText, { target: "cutex.abcdef" });
    const parse = vi.spyOn(JSON, "parse");
    try {
      expect(stepAction(roster).call?.fullKey).toBe("conversation.tools.agents");
      expect(parse.mock.calls.filter(([source]) => source === rosterText)).toHaveLength(0);
      expect(stepAction(resume).call?.who).toEqual({ id: "cutex.abcdef", name: "Fixture" });
      expect(parse.mock.calls.filter(([source]) => source === resumeText)).toHaveLength(1);
      expect(chatWorkLine([resume], key => fullEn[key], false)).toBe("Resumed cutex.abcdef");
    } finally {
      parse.mockRestore();
    }
  });

  it("reuses the actual receipt titles for folded maintenance, quota guard, external and job calls", () => {
    const words = (messages: Record<string, string>, locale: "zh-CN" | "en") => (key: string, vars?: Record<string, string | number>) =>
      applyTerms(messages[key] ?? key, DEFAULT_TERMS[locale], locale).replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? ""));
    const zh = words(fullZh, "zh-CN");
    const english = words(fullEn, "en");
    const maintenance = steps([
      tool("m-status", "cutex", "host_maintenance_status"),
      tool("m-start", "cutex", "host_maintenance_start"),
      { ...tool("m-cancel", "claude", "mcp__cutex__host_maintenance_command"), arguments: { action: "cancel", requestId: "PRIVATE" } },
      agent("end", "ok"),
    ]);
    expect(chatWorkLine(maintenance, zh, false)).toBe("查看维护状态、请求启动维护、请求取消维护 · 3 步");
    expect(chatWorkLine(maintenance, english, false)).toBe("Check maintenance status, Request maintenance start, Request maintenance cancellation · 3 steps");
    const mixed = steps([
      { ...tool("quota", "cutex", "quota_guard"), arguments: { action: "resume_now", target: "PRIVATE" } },
      { ...tool("external", "cutex", "external_subagent_answer"), arguments: { text: "PRIVATE" } },
      { ...tool("job", "cutex_job", "submit"), arguments: { argv: ["PRIVATE"] } },
      agent("end", "ok"),
    ]);
    expect(chatWorkLine(mixed, zh, false)).toBe("请求立即恢复、提交外部子智能体答复、提交作业 · 3 步");
    const foreign = tool("other", "foreign-server", "host_maintenance_command");
    expect(chatWorkLine(steps([foreign, agent("end", "ok")]), zh, false)).toBe("用了 host_maintenance_command");
  });
});

describe("cutex's own tools (fix 2026-12-05: 「用了 pa_request_read」 / 「调用工具 cutex.pa_request_prepare」)", () => {
  const cutex = (id: string, name: string, status = "completed", result: unknown = null) => ({ type: "mcpToolCall", id, server: "cutex", tool: name, status, arguments: {}, result });
  const steps = (items: unknown[], standalone?: (item: never) => boolean) => {
    const s = segmentEntries(orderedEntries(thread(items)), { standalone: standalone as never }).find((x) => x.kind === "work");
    if (!s || s.kind !== "work") throw new Error("no work");
    return s.steps;
  };
  it("are named in words, never guessed from their names, and an unknown one loses its cutex. / mcp__ prefix", () => {
    const line = (items: unknown[]) => chatWorkLine(steps([...items, agent("a", "ok")]), fmt(zhCN), false);
    expect(line([cutex("t1", "pa_request_read"), cutex("t2", "pa_request_prepare")])).toBe("看了请求、起草了请求 · 2 步");
    expect(line([cutex("t1", "pa_memory_search")])).toBe("翻了记忆"); // not 「搜了网页」
    expect(line([cutex("t1", "pa_schedule_list")])).toBe("看了定时任务"); // not 「看了日程」
    expect(line([cutex("t1", "pa_agenda_read")])).toBe("看了日程");
    expect(line([{ ...cutex("t1", "mcp__cutex__pa_project_read"), server: "claude" }])).toBe("看了项目");
    expect(line([cutex("t1", "frobnicate_widgets")])).toBe("用了 frobnicate_widgets");
    expect(chatWorkLine(steps([cutex("t1", "pa_request_read"), cutex("t2", "pa_request_prepare")]), fmt(en), false)).toBe("Checked the requests, Drafted a request · 2 steps");
    expect(chatWorkLine(steps([cutex("t1", "pa_request_prepare", "inProgress")]), fmt(zhCN), true)).toBe("正在起草请求…");
    expect(bareToolName({ type: "dynamicToolCall", id: "x", tool: "mcp__anu_outlook__list_emails" } as never)).toBe("list_emails");
    expect(bareToolName({ type: "mcpToolCall", id: "x", server: "cutex", tool: "cutex.pa_x" } as never)).toBe("pa_x");
    // the expanded rows' words (components/PlainToolRow): a phrase, or null for an unknown tool
    expect(stepPhrase(cutex("t1", "pa_request_read") as never, fmt(zhCN), false)).toBe("看了请求");
    expect(stepPhrase(cutex("t1", "frobnicate") as never, fmt(zhCN), false)).toBeNull();
  });
  it("every cutex action has words in zh-CN and en", () => {
    for (const msgs of [zhCN, en]) for (const k of Object.keys(zhCN)) expect((msgs as Record<string, string>)[k], k).toBeTruthy();
  });
  it("in a chat a pa_request_prepare that draws no card (running, refused, an unknown answer) folds with the steps around it", () => {
    const items = [cutex("t1", "pa_request_read"), cutex("t2", "pa_request_prepare", "completed", { content: [{ type: "text", text: "{\"accepted\":true}" }] }), agent("a", "ok")];
    const noCard = () => false;
    // another agent's timeline (switch on): an interaction stands alone, as the owner set it (2026-11-29)
    const plain = segmentEntries(orderedEntries(thread(items)), { standalone: splitStandalone(true, null, noCard) });
    expect(plain.map((s) => s.kind === "work" ? `work:${s.steps.length}` : s.entry.kind)).toEqual(["work:1", "tool", "agent"]);
    // a personal assistant's chat: only a drawn card stands alone
    const chat = segmentEntries(orderedEntries(thread(items)), { standalone: splitStandalone(true, null, noCard, noCard) });
    expect(chat.map((s) => s.kind === "work" ? `work:${s.steps.length}` : s.entry.kind)).toEqual(["work:2", "agent"]);
    const card = segmentEntries(orderedEntries(thread(items)), { standalone: splitStandalone(true, null, noCard, () => true) });
    expect(card.map((s) => s.kind === "work" ? `work:${s.steps.length}` : s.entry.kind)).toEqual(["work:1", "tool", "agent"]);
  });
});

// owner 2026-12-05 (delegation 4cdb3b): steps whose result waits on the owner or stopped vanished into 「N 步」.
const answered = (id: string, name: string, value: unknown) => ({ type: "mcpToolCall", id, server: "cutex", tool: name, status: "completed", arguments: {}, result: { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value } });
const APPROVAL = { ok: false, status: "approval_required", code: "approval_required", detail: "Nothing was done yet: this needs the owner's approval.", approval_id: "apr-1" };
const PROJECT = "cutex.personal-assistant-project-action.v1";
const actionStatus = (state: string, over: Record<string, unknown> = {}) => ({ schema: PROJECT, actionId: "pa-create-photos", state, assistantId: "pa-1", ...over });

describe("steps that wait on the owner or stopped (需审批 / 被拦下 / 被拒绝)", () => {
  it("are read from the result: an approval refusal, a project action awaiting approval, blocked or denied", () => {
    expect(stepAttention(answered("a", "agent_create", APPROVAL) as never)).toBe("approval");
    expect(stepAttention(answered("a", "agent_tell", { ...APPROVAL, status: "approval_denied", code: "approval_denied" }) as never)).toBe("denied");
    expect(stepAttention(answered("s", "pa_project_action_status", actionStatus("approved", { execution: { state: "blocked", code: "project_workspace_changed" } })) as never)).toBe("blocked");
    expect(stepAttention(answered("s", "pa_project_action_status", actionStatus("blocked", { reason: "project_workspace_changed" })) as never)).toBe("blocked");
    expect(stepAttention(answered("s", "pa_project_action_status", actionStatus("approvalRequired")) as never)).toBe("approval");
    expect(stepAttention(answered("s", "pa_project_action_status", actionStatus("denied")) as never)).toBe("denied");
    for (const ok of [actionStatus("completed"), actionStatus("expired"), { results: [] }]) expect(stepAttention(answered("s", "pa_project_action_status", ok) as never)).toBeNull();
    expect(stepAttention({ ...answered("a", "agent_create", APPROVAL), status: "inProgress" } as never)).toBeNull();
    expect(stepAttention(tool("w", "weather", "forecast") as never)).toBeNull();
  });
  it("an image reads 「看了图片 name」 and agent_create 「调用了成员创建工具」 (no receipt read: never 「创建了成员」), not 「用了 imageView / agent_create」", () => {
    const image = { kind: "tool", id: "i", turnId: "t", item: { type: "imageView", id: "i", path: "D:\\Photos\\2026\\folder-error.png" } } as never;
    expect(chatWorkLine([image], fmt(zhCN), false)).toBe("看了图片 folder-error.png");
    expect(chatWorkLine([image], fmt(en), false)).toBe("Looked at image folder-error.png");
    expect(chatWorkLine([{ kind: "tool", id: "i", turnId: "t", item: { type: "imageView", id: "i" } } as never], fmt(zhCN), false)).toBe("看了图片");
    expect(stepPhrase(answered("c", "agent_create", { ok: true }) as never, fmt(zhCN), false)).toBe("调用了成员创建工具");
  });
});

describe("in the timeline", () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    usePa.setState({ byHost: {} });
  });
  const items = [
    { type: "userMessage", id: "u", content: [{ type: "text", text: "plan my weekend" }] },
    tool("t1", "maps", "search_places"),
    agent("a1", "first text"), agent("a2", "second text"),
    { type: "plan", id: "p", text: "1. a plan card" },
    tool("t2", "weather", "forecast"),
    agent("a3", `before the table\n\n${TABLE}\n\nafter the table\n\n${"```"}\nFD-1206-12\n${"```"}`),
  ];
  const render = async (sessionId: string) => {
    const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
    await act(async () => root.render(h(TimelineBody, { timeline: thread(items), version: 1, sessionId, nameOf: (id: string) => id, readOnly: true })));
  };

  it("a personal assistant: one bubble per run with its table and code inside, a line per work group, the card outside", async () => {
    usePa.setState({ byHost: { local: { assistants: [{ id: "pa-1", sessionId: "kai" }] } as never } });
    await render("kai");
    const bubbles = [...node.querySelectorAll("[data-pa-bubble]")];
    expect(bubbles).toHaveLength(2);
    expect(bubbles[0]!.textContent).toContain("first text");
    expect(bubbles[0]!.textContent).toContain("second text"); // two texts in a row: one bubble
    expect(node.querySelectorAll("[data-pa-work]")).toHaveLength(2);
    // owner 2026-12-20: text, table, text and code of one reply are one bubble, nothing left between bubbles
    const last = bubbles[1]!;
    for (const part of ["before the table", "after the table", "FD-1206-12"]) expect(last.textContent).toContain(part);
    expect(last.querySelector("table")).not.toBeNull();
    expect(last.querySelector("pre")).not.toBeNull();
    expect([...node.querySelectorAll("table, pre")].every((e) => e.closest("[data-pa-bubble]") === last)).toBe(true);
    const plan = [...node.querySelectorAll("*")].find((e) => e.children.length === 0 && e.textContent?.includes("a plan card"))!;
    expect(plan).toBeTruthy();
    expect(plan.closest("[data-pa-bubble]")).toBeNull();
    // the owner's own message stays the right-hand bubble it was
    expect([...node.querySelectorAll("[data-pa-bubble]")].some((b) => b.textContent?.includes("plan my weekend"))).toBe(false);
  }, 60_000);

  it("a request the card cannot draw folds into the line; open, its rows say what they did", async () => {
    usePa.setState({ byHost: { local: { assistants: [{ id: "pa-1", sessionId: "kai" }] } as never } });
    const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
    const owner = [
      { type: "userMessage", id: "u", content: [{ type: "text", text: "album" }] },
      { type: "mcpToolCall", id: "r1", server: "cutex", tool: "pa_request_read", status: "completed", arguments: {}, result: null },
      { type: "mcpToolCall", id: "r2", server: "cutex", tool: "pa_request_prepare", status: "completed", arguments: {}, result: { content: [{ type: "text", text: "{\"accepted\":true}" }] } },
      agent("a1", "asked the Director"),
    ];
    await act(async () => root.render(h(TimelineBody, { timeline: thread(owner), version: 1, sessionId: "kai", nameOf: (id: string) => id, readOnly: true })));
    const lines = node.querySelectorAll("[data-pa-work]");
    expect(lines).toHaveLength(1);
    expect(node.querySelectorAll("[data-tool-row]")).toHaveLength(0); // nothing outside the line
    await act(async () => (lines[0]!.querySelector("button") as HTMLButtonElement).click());
    const rows = [...node.querySelectorAll("[data-tool-row]")].map((r) => r.textContent ?? "");
    expect(rows).toHaveLength(2);
    expect(rows.join(" ")).not.toContain("cutex.");
    expect(rows[0]).toContain("paChat.step.requestRead.done");
  }, 60_000);

  it("the running call reads in words (「正在翻记忆」, not 「调用工具」): in a chat in the steps row under 「正在处理…」; other agents use the same words for cutex tools and keep 调用工具 for others", async () => {
    usePa.setState({ byHost: { local: { assistants: [{ id: "pa-1", sessionId: "kai" }] } as never } });
    const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
    const running = [
      { type: "userMessage", id: "u", content: [{ type: "text", text: "remember?" }] },
      { type: "mcpToolCall", id: "m1", server: "cutex", tool: "pa_memory_search", status: "inProgress", arguments: {}, result: null },
    ];
    const line = async (sessionId: string) => {
      await act(async () => root.render(h(TimelineBody, { timeline: thread(running, "inProgress"), version: 1, sessionId, nameOf: (id: string) => id })));
      return node.querySelector("[data-testid=turn-working]")?.textContent ?? "";
    };
    // A personal assistant (owner 2026-12-09): 「正在处理…」 by its avatar; the running step is in the steps row above.
    expect(await line("kai")).toContain("chatTime.typing");
    expect(node.querySelector("[data-chat-typing]")).not.toBeNull();
    expect(node.querySelector("[data-pa-work]")?.textContent).toContain("paChat.step.memoryRead.running");
    expect(await line("kai")).not.toContain("turn.activity.tool");
    expect(await line("eva")).toContain("paChat.step.memoryRead.running");
    running[1] = { type: "mcpToolCall", id: "m1", server: "github", tool: "search_issues", status: "inProgress", arguments: {}, result: null };
    expect(await line("eva")).toContain("turn.activity.tool");
  }, 60_000);

  it("a step that waits on the owner or stopped stands as its own row, outside the line; other agents fold it as before", async () => {
    usePa.setState({ byHost: { local: { assistants: [{ id: "pa-1", sessionId: "kai" }] } as never } });
    const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
    const work = [
      { type: "userMessage", id: "u", content: [{ type: "text", text: "photos?" }] },
      { type: "mcpToolCall", id: "m1", server: "cutex", tool: "pa_memory_search", status: "completed", arguments: {}, result: null },
      answered("s1", "pa_project_action_status", actionStatus("approved", { execution: { state: "blocked", code: "project_workspace_changed" } })),
      answered("c1", "agent_create", APPROVAL),
      { type: "mcpToolCall", id: "r1", server: "cutex", tool: "pa_request_read", status: "completed", arguments: {}, result: null },
      agent("a1", "blocked, and one waits for you"),
    ];
    const draw = async (sessionId: string) => act(async () => root.render(h(TimelineBody, { timeline: thread(work), version: 1, sessionId, nameOf: (id: string) => id, readOnly: true })));
    await draw("kai");
    // the line keeps the ordinary steps; the two others are rows of their own, in order
    const lines = [...node.querySelectorAll("[data-pa-work]")];
    expect(lines.map((l) => l.querySelector("[data-pa-work-text]")?.textContent)).toEqual(["paChat.step.memoryRead.done", "paChat.step.requestRead.done"]);
    const outside = [...node.querySelectorAll("[data-tool-row]")].filter((r) => !r.closest("[data-pa-work]"));
    expect(outside).toHaveLength(2);
    expect(outside[1]!.textContent).toContain("tool.approvalRequired");
    await draw("eva");
    expect(node.querySelector("[data-pa-work]")).toBeNull();
    expect(node.querySelectorAll("[data-tool-row]")).toHaveLength(0); // one folded work group, as before
  }, 60_000);

  it("another agent's timeline is unchanged", async () => {
    usePa.setState({ byHost: { local: { assistants: [{ id: "pa-1", sessionId: "kai" }] } as never } });
    await render("eva");
    expect(node.querySelector("[data-pa-bubble]")).toBeNull();
    expect(node.querySelector("[data-pa-work]")).toBeNull();
    expect(node.textContent).toContain("first text");
  }, 60_000);
});
