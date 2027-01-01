// @vitest-environment jsdom
// A personal assistant's chat in time (owner 2026-12-09, delegation dbaf44): no 「已工作 …」 turn header; a centred time
// label only after more than five minutes; the turn's time and working time on hover / keyboard focus without moving
// anything; each message's exact time in a tooltip; 「正在处理…」 by the avatar while it works. cutex's own events (a
// schedule run, an alarm, a job end, a notice) read as a short tip in both a chat and an agent's timeline.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "zh-CN" }) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: () => ({ status: "opened" }) }, refs: {}, ui: { notice: () => {} } } }));
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideShowsHost: () => true, sideOpen: vi.fn() }));

const { timelineFromThreadRead } = await import("../src/renderer/src/lib/timeline");
const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
const { setChatHover, chatDuration } = await import("../src/renderer/src/lib/chatTimes");
const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { useApp } = await import("../src/renderer/src/store");
const realReload = useApp.getState().reloadSession;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A fixed afternoon clock: with the real clock, a run between 00:00 and 02:00 put the 2 h-old turn on 「昨天」.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date(2026, 11, 8, 15, 0, 0));
const now = Math.round(Date.now() / 1000);
const user = (id: string, text: string) => ({ type: "userMessage", id, content: [{ type: "text", text }] });
const agent = (id: string, text: string) => ({ type: "agentMessage", id, text });
const external = (id: string, sourceId: string, type: string, text: string) => ({ type: "functionCallOutput", id, name: "external_event", namespace: "external", output: JSON.stringify({ source: { kind: "service", id: sourceId }, type, text }), externalInputView: null });
const turn = (id: string, startedAgo: number, worked: number, items: unknown[], status = "completed") => ({ id, status, startedAt: now - startedAgo, completedAt: status === "inProgress" ? null : now - startedAgo + worked, items });
// Turns: 2 h ago; 1 h ago (label); 58 min ago, 1 min after the previous one ended (no label).
const turns = [
  turn("t1", 2 * 3600, 23, [user("u1", "IFM 巡检改成每 12 小时一次。"), agent("a1", "已改好。")]),
  turn("t2", 3600, 60, [external("r2", "Cutex Alarm", "alarm", "Message Type: ALARM\nPayload:\n[定时任务] 原定时间：2026-12-08T18:23:11.396+00:00（UTC）。\n\n检查 remote 的 IFM 是否有新活动。"), agent("a2", "IFM 没有新活动。")]),
  turn("t3", 58 * 60, 8, [user("u3", "好的"), agent("a3", "不客气。")]),
];
const thread = (list: unknown[]) => timelineFromThreadRead({ thread: { id: "th", turns: list } } as never);

describe("a personal assistant's chat in time", () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    node = document.createElement("div");
    document.body.append(node);
    root = createRoot(node);
    usePa.setState({ byHost: { local: { assistants: [{ id: "pa-1", sessionId: "kai" }] } as never } });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    usePa.setState({ byHost: {} });
  });
  const render = async (sessionId: string, list = turns) => {
    const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
    await act(async () => root.render(h(TimelineBody, { timeline: thread(list), version: 1, sessionId, nameOf: (id: string) => id })));
  };

  it("no turn header; a time label only where more than five minutes passed", async () => {
    await render("kai");
    expect(node.querySelector("[data-turn-header]")).toBeNull();
    const labels = [...node.querySelectorAll("[data-chat-time]")];
    expect(labels).toHaveLength(2);
    // Each label is in its turn's first row, before the owner's message / the alarm tip.
    expect(labels[0]!.closest("[data-turn-id]")?.getAttribute("data-turn-id")).toBe("t1");
    expect(labels[1]!.closest("[data-turn-id]")?.getAttribute("data-turn-id")).toBe("t2");
    expect(labels[0]!.textContent).toMatch(/^\d\d:\d\d$/);
    expect(labels[0]!.querySelector("[title]")?.getAttribute("title")).toMatch(/\d{4}.\d\d.\d\d.* \d\d:\d\d:\d\d/);
  }, 60_000);

  it("another agent keeps its turn headers and gets no time labels", async () => {
    await render("eva");
    expect(node.querySelectorAll("[data-turn-header]")).toHaveLength(3);
    expect(node.querySelector("[data-chat-time]")).toBeNull();
    expect(node.querySelector("[data-turn-meta]")).toBeNull();
  }, 60_000);

  it("the turn's meta shows on hover / focus of any of its rows, in the reply's action row (no layout change)", async () => {
    await render("kai");
    const metas = [...node.querySelectorAll<HTMLElement>("[data-turn-meta]")];
    expect(metas).toHaveLength(3);
    expect(metas.every((m) => m.className.includes("opacity-0"))).toBe(true);
    expect(metas[0]!.closest("[data-reply-row]")).not.toBeNull();
    expect(metas[0]!.textContent).toContain("chatTime.meta");
    expect(metas[0]!.textContent).toContain("chatTime.duration.s");
    // The pointer on the owner's message of turn 1 shows turn 1's meta.
    const row = node.querySelector<HTMLElement>("[data-turn-id='t1']")!;
    await act(async () => { row.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })); setChatHover("t1"); });
    expect(metas[0]!.className).toContain("opacity-100");
    expect(metas[1]!.className).toContain("opacity-0");
    await act(async () => setChatHover("t2"));
    expect(metas[0]!.className).toContain("opacity-0");
    expect(metas[1]!.className).toContain("opacity-100");
  }, 60_000);

  // Owner 12-31: 小爱's quiet scheduled turn (「无待办和更新时静默」) ended with an empty final_answer agentMessage
  // (text "", no deltas: the runtime's own); the desktop drew an empty bubble with the avatar over 「09:01 · 用时 37 秒」.
  describe("an empty final message draws no bubble; the turn keeps its time row", () => {
    const quiet = [
      turn("q1", 3600, 37, [external("r1", "Cutex Alarm", "alarm", "Message Type: ALARM\nPayload:\n[定时任务] 原定时间：2026-12-08T18:23:11.396+00:00（UTC）。\n\n检查收件箱，无待办时静默。"),
        agent("c1", "我会只读检查本机收件箱，并对照备忘去重。"), { type: "commandExecution", id: "x1", command: "outlook", status: "completed", aggregatedOutput: "33" }, agent("f1", "")]),
      turn("q2", 60, 5, [user("u2", "好的"), agent("f2", " \n ")]),
    ];
    it.each(["kai", "eva"])("%s: one bubble only, no empty one; the reply row stays", async (sessionId) => {
      await render(sessionId, quiet);
      const bubbles = sessionId === "kai" ? [...node.querySelectorAll("[data-pa-bubble]")] : [];
      if (sessionId === "kai") {
        expect(bubbles).toHaveLength(1);
        expect(bubbles[0]!.textContent).toContain("我会只读检查本机收件箱");
        expect(node.querySelectorAll("[data-turn-meta]")).toHaveLength(2);
      }
      expect(node.querySelectorAll("[data-blank-reply]")).toHaveLength(2);
      for (const row of node.querySelectorAll("[data-blank-reply]")) {
        expect(row.querySelector("[data-reply-row]")).not.toBeNull();
        expect(row.querySelector("[data-pa-bubble], .markdown, [data-avatar]")).toBeNull();
      }
    }, 60_000);
  });


  // Review empty-agent-message P3: a final message over the event size limit with nothing streamed before it is an
  // empty placeholder until main reads its full text — it says it is loading, and if nothing arrives (or the history
  // read fails) that it did not load, with 重新加载. An empty reply moderation withheld gets one neutral line.
  describe("an empty reply that is waiting for its full text, or was withheld", () => {
    const one = (items: unknown[]) => [turn("p1", 120, 9, [user("pu", "把发布说明全文贴出来。"), ...items])];
    const waiting = (agoMs: number) => {
      const timeline = thread(one([agent("pf", "")]));
      const e = timeline.entries.get("pf")!;
      timeline.entries.set("pf", { ...e, liveIncomplete: true, fullTextPending: { streamId: "s", sequence: 1, eventId: "e", at: Date.now() - agoMs } } as never);
      return timeline;
    };
    const show = async (sessionId: string, timeline: ReturnType<typeof thread>) => {
      const { TimelineBody } = await import("../src/renderer/src/components/Timeline");
      await act(async () => root.render(h(TimelineBody, { timeline, version: 1, sessionId, nameOf: (id: string) => id })));
    };
    afterEach(() => { useApp.setState({ reloadSession: realReload }); });

    it.each(["kai", "eva"])("%s: a fresh placeholder says the full text is loading, keeping the reply row", async (sessionId) => {
      await show(sessionId, waiting(1_000));
      const row = node.querySelector("[data-blank-reply]")!;
      expect(row.querySelector("[data-full-text-pending]")?.getAttribute("data-full-text-pending")).toBe("loading");
      expect(row.textContent).toContain("timeline.fullText.loading");
      expect(row.querySelector("[data-reply-row]")).not.toBeNull();
      expect(row.querySelector("[data-pa-bubble], .markdown")).toBeNull();
    }, 60_000);

    it("past the wait it says the full text did not load; 重新加载 reads the history again", async () => {
      const reload = vi.fn(() => new Promise<void>(() => {}));
      useApp.setState({ reloadSession: reload as never });
      await show("eva", waiting(60_000));
      const line = node.querySelector<HTMLElement>("[data-full-text-pending]")!;
      expect(line.getAttribute("data-full-text-pending")).toBe("failed");
      expect(line.getAttribute("role")).toBe("alert");
      expect(line.textContent).toContain("timeline.fullText.failed");
      await act(async () => line.querySelector<HTMLButtonElement>("[data-full-text-reload]")!.click());
      expect(reload).toHaveBeenCalledWith("eva", "local");
      // While it reads again: loading, not the failure.
      expect(node.querySelector("[data-full-text-pending]")?.getAttribute("data-full-text-pending")).toBe("loading");
    }, 60_000);

    it("a failed history read shows the failure without waiting", async () => {
      const { viewKey } = await import("../src/renderer/src/lib/viewKey");
      const sessions = useApp.getState().sessions;
      useApp.setState({ sessions: { ...sessions, [viewKey("local", "eva")]: { loading: false, error: "boom", resyncing: false, connection: "connected", runtimeGeneration: 0, timeline: thread([]), queue: [], queuePause: null, asksPaused: null, admission: null, version: 0, historySource: "live", startError: null } as never } });
      try {
        await show("eva", waiting(1_000));
        expect(node.querySelector("[data-full-text-pending]")?.getAttribute("data-full-text-pending")).toBe("failed");
      } finally { useApp.setState({ sessions }); }
    }, 60_000);

    it("the full text replaces the placeholder (no pending: an empty reply is still hidden)", async () => {
      await show("eva", thread(one([agent("pf", "")])));
      expect(node.querySelector("[data-full-text-pending]")).toBeNull();
      expect(node.querySelector("[data-moderated-reply]")).toBeNull();
    }, 60_000);

    it.each(["kai", "eva"])("%s: an empty reply moderation withheld says so in one neutral line", async (sessionId) => {
      await show(sessionId, thread(one([{ type: "agentMessage", id: "pm", text: "", moderation: { moderated: true, display: { mode: "block", version: 1, reason: { kind: "protection", protectionType: "x" } } } }])));
      const line = node.querySelector("[data-moderated-reply]")!;
      expect(line.textContent).toBe("timeline.moderated");
      expect(line.closest("[data-blank-reply]")).not.toBeNull();
    }, 60_000);

    it("the copy exists in Chinese and English", () => {
      for (const key of ["timeline.fullText.loading", "timeline.fullText.failed", "timeline.moderated"] as const) {
        expect(zhCN[key]).toBeTruthy();
        expect(en[key]).toBeTruthy();
      }
    });
  });
  it("each bubble has its exact time in a tooltip", async () => {
    await render("kai");
    expect(node.querySelector("[data-pa-bubble]")?.getAttribute("title")).toMatch(/\d\d:\d\d:\d\d/);
    expect(node.querySelector("[data-send-bubble]")?.getAttribute("title")).toMatch(/\d\d:\d\d:\d\d/);
  }, 60_000);

  it("a schedule run is a centred tip with the time in local time, the text on demand", async () => {
    await render("kai");
    const tip = node.querySelector<HTMLElement>("[data-system-tip='schedule']")!;
    expect(tip.className).toContain("items-center");
    const summary = tip.querySelector("[data-testid=system-tip-summary]")!.textContent!;
    expect(summary).toContain("systemTip.schedule");
    expect(summary).toContain("检查 remote 的 IFM 是否有新活动");
    expect(summary).toContain("systemTip.due");
    expect(summary).not.toContain("Message Type");
    await act(async () => tip.querySelector("button")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).not.toContain("Message Type");
    await act(async () => tip.querySelector<HTMLButtonElement>("[data-testid=system-tip-original]")!.click());
    expect(tip.querySelector("[data-testid=system-tip-body]")!.textContent).toContain("[定时任务] 原定时间");
  }, 60_000);

  it("in an agent's timeline the same tip is a one-line row", async () => {
    await render("eva");
    const tip = node.querySelector<HTMLElement>("[data-system-tip='schedule']")!;
    expect(tip.className).not.toContain("items-center");
    expect(tip.textContent).not.toContain("Message Type");
  }, 60_000);

  it("while it works: 「正在处理…」 by its avatar", async () => {
    await render("kai", [turn("t1", 30, 0, [user("u1", "在吗")], "inProgress")]);
    const typing = node.querySelector("[data-chat-typing]")!;
    expect(typing.textContent).toContain("chatTime.typing");
    expect(node.querySelector("[data-turn-header]")).toBeNull();
  }, 60_000);
});

describe("words", () => {
  const t = (key: string, vars?: Record<string, string | number>) => ((zhCN as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ""));
  it("durations and the meta line read in zh-CN; en has every key", () => {
    expect(chatDuration(23, t)).toBe("23 秒");
    expect(chatDuration(95, t)).toBe("1 分 35 秒");
    expect(chatDuration(7530, t)).toBe("2 小时 5 分");
    expect(t("chatTime.meta", { time: "05:23", duration: "23 秒" })).toBe("05:23 · 用时 23 秒");
    const keys = Object.keys(zhCN).filter((k) => k.startsWith("chatTime.") || k.startsWith("systemTip."));
    expect(keys.length).toBeGreaterThan(15);
    expect(keys.filter((k) => !(k in en))).toEqual([]);
  });
});

describe("an owner_notify in a personal assistant's chat (v2)", () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => { node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });
  const note = (key: string, over: Record<string, unknown>) => ({
    notificationId: `ntf-${key}`, agentId: "kai", agentName: null, origin: "agent", level: "info", requestedLevel: "info", downgraded: null, muted: false,
    channels: ["desktop"], needsReply: false, delegation: null, job: null, turnId: null, state: "open", createdAt: new Date(Date.now() - 60_000).toISOString(),
    acknowledgedAt: null, reply: null, closedAt: null, ...over,
  });
  const draw = async (id: string, chat: boolean) => {
    const { OwnerNotifyCard } = await import("../src/renderer/src/components/OwnerNotifyCard");
    const { PaChatContext } = await import("../src/renderer/src/lib/paChatContext");
    await act(async () => root.render(h(PaChatContext.Provider, { value: chat }, h(OwnerNotifyCard, { notificationId: id, sessionId: "kai", hostId: "local" }))));
  };
  const seed = async (records: unknown[]) => {
    const { seedOwnerNotes } = await import("../src/renderer/src/lib/ownerNotifyStore");
    seedOwnerNotes(records, "local");
  };

  it("open and waiting for a reply: a bubble with the level tag and 等你回复, actions always shown, no 已读", async () => {
    await seed([note("ask", { level: "attention", needsReply: true, text: "清掉缓存吗？" })]);
    await draw("ntf-ask", true);
    const bubble = node.querySelector<HTMLElement>("[data-note-look=bubble]")!;
    expect(bubble).not.toBeNull();
    expect(bubble.querySelector("[data-note-tag]")!.textContent).toContain("ownerNotify.level.attention");
    expect(bubble.querySelector("[data-note-tag]")!.textContent).toContain("ownerNotify.chat.awaitingReply");
    const actions = bubble.querySelector<HTMLElement>("[data-note-actions]")!;
    expect(actions.className).not.toContain("opacity-0");
    expect(actions.textContent).toContain("ownerNotify.reply");
    expect(actions.textContent).toContain("ownerNotify.dismiss");
    expect(bubble.querySelector("[data-note-state]")).toBeNull();
  }, 60_000);

  it("read: a tiny state under the bubble, actions on hover only; an agent's timeline keeps the card", async () => {
    await seed([note("done", { text: "装好了。", state: "acknowledged" })]);
    await draw("ntf-done", true);
    const bubble = node.querySelector<HTMLElement>("[data-note-look=bubble]")!;
    expect(bubble.querySelector("[data-note-tag]")!.textContent).toContain("ownerNotify.chat.level.info");
    expect(bubble.querySelector("[data-note-state]")!.textContent).toBe("ownerNotify.state.acknowledged");
    expect(bubble.querySelector<HTMLElement>("[data-note-actions]")?.className ?? "opacity-0").toContain("opacity-0");
    await draw("ntf-done", false);
    expect(node.querySelector("[data-note-look=bubble]")).toBeNull();
    expect(node.querySelector("[data-note-look=row]")).not.toBeNull();
  }, 60_000);

  it("urgent: the tag in the danger accent", async () => {
    await seed([note("urgent", { level: "urgent", requestedLevel: "urgent", text: "迁移卡住了" })]);
    await draw("ntf-urgent", true);
    expect(node.querySelector<HTMLElement>("[data-note-tag]")!.className).toContain("text-danger");
  }, 60_000);
});
