// @vitest-environment jsdom
// Side chat direction B (owner 2026-12-22): still one side chat per agent, never 「关了重开」. An ended side chat stays
// read-only for this run (modules/side-chat/archive.ts) under 「之前的 (N)」; a side chat its host lost (a runtime or
// daemon restart) is taken over by a new one at once, from the same start, the earlier one shown above it; 带上之前的内容
// sends it along as background; a request from another turn goes into the open one (改为从 … 另开, one click).
import { act, createElement as h, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SideChat, SideEvent } from "../src/shared/sideChat";

const fx = vi.hoisted(() => ({
  menu: vi.fn((..._args: unknown[]) => {}),
  api: { sideOpen: vi.fn(), sideRead: vi.fn(), sideSend: vi.fn(), sideInterrupt: vi.fn(), sideRespond: vi.fn(), sideClose: vi.fn(), notesCreate: vi.fn(), history: vi.fn() },
}));
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "en" }) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/lib/contextMenu", async (original) => ({ ...(await original<object>()), openMenuFrom: (...args: unknown[]) => fx.menu(...args) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { side: { open: vi.fn() }, refs: { open: vi.fn() }, ui: { notice: vi.fn() }, daemonFor: () => fx.api } }));
vi.mock("../src/renderer/src/lib/hostGatingView", () => ({ useModuleHostGate: () => ({ ok: true, waiting: false }) }));

const { useApp } = await import("../src/renderer/src/store");
const { viewKey } = await import("../src/renderer/src/lib/viewKey");
const { initSide, reopenParams, sideStart, takeSideCarried, takeSideTurn } = await import("../src/renderer/src/modules/side-chat/cardState");
const { closeSideChat, sendSide, setSideCarry, sideKey, sideModuleActive, useSides } = await import("../src/renderer/src/modules/side-chat/state");
const { archiveSide, carryBlock, firstAsk, sideArchived, SIDE_ARCHIVE_PER_AGENT, SIDE_ARCHIVE_TOTAL, splitCarried, useSideArchive } = await import("../src/renderer/src/modules/side-chat/archive");
const { SideChatCard } = await import("../src/renderer/src/modules/side-chat/SideChatCard");
const { SideEntry } = await import("../src/renderer/src/modules/side-chat/SideEntry");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A promise settled from outside (Promise.withResolvers is past this tsconfig's lib). */
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>(r => { resolve = r; });
  return { promise, resolve };
}
function said(ask: string, reply: string, turnId = "t1"): SideEvent[] {
  return [
    { seq: 1, method: "item/completed", params: { threadId: "side-thread", turnId, item: { id: `${turnId}-user`, type: "userMessage", content: [{ type: "text", text: ask }] } } },
    { seq: 2, method: "item/completed", params: { threadId: "side-thread", turnId, item: { id: `${turnId}-reply`, type: "agentMessage", text: reply } } },
  ];
}
function chat(over: Partial<SideChat> = {}): SideChat {
  return {
    id: "side-1", sessionId: "agent-1", threadId: "side-thread", anchorTurnId: "turn-7", lastTurnId: null, forkedThroughTurnId: null, runtimeGeneration: 1,
    status: "ready", createdAt: "2026-12-22T00:00:00Z", updatedAt: "2026-12-22T00:00:01Z", activeTurnId: null, revision: 1, events: [], pendingRequests: [], truncated: false, model: "gpt-test", effort: "high", ...over,
  };
}
const skey = sideKey("local", "side-1");
function seed(over: Record<string, unknown> = {}, c: Partial<SideChat> = {}) {
  useSides.setState({ views: { [skey]: { chat: chat(c), draft: "", sending: false, error: null, summary: null, pendingMessage: null, unread: false, ...over } as never } });
}

let node: HTMLDivElement, root: Root;
const mount = () => { node = document.createElement("div"); document.body.append(node); root = createRoot(node); };
const unmount = () => { act(() => root.unmount()); node.remove(); };
function renderCard(state: Record<string, unknown>, setState = vi.fn()) {
  const props = { instance: { id: "inst-1", kind: "side-chat.chat", state, binding: { kind: "agent", hostId: "local", sessionId: "agent-1" } }, hostId: "local", sessionId: "agent-1", setState, visible: true, active: true, mode: "normal", where: "card", revealed: 0, close: () => {}, open: () => {} };
  return act(async () => root.render(h(SideChatCard, props as never)));
}

beforeEach(() => {
  sideModuleActive(true);
  useSides.setState({ views: {} });
  useSideArchive.setState({ byAgent: {} });
  for (const fn of Object.values(fx.api)) fn.mockReset();
  fx.menu.mockClear();
});
afterEach(() => sideModuleActive(false));

describe("the archive (memory only, read-only)", () => {
  it("keeps a side chat that said something, newest first, once per chat; an empty one is not kept", () => {
    archiveSide("local", chat({ id: "empty" }), "ended");
    expect(useSideArchive.getState().byAgent).toEqual({});
    archiveSide("local", chat({ id: "a", events: said("why?", "because") }), "reopened", 1);
    archiveSide("local", chat({ id: "b", events: said("how?", "so") }), "restarted", 2);
    archiveSide("local", chat({ id: "a", events: said("why?", "because, more") }), "ended", 3);
    const own = useSideArchive.getState().byAgent["local\0agent-1"]!;
    expect(own.map(a => [a.chat.id, a.reason])).toEqual([["a", "ended"], ["b", "restarted"]]);
    expect(firstAsk(own[0]!.chat)).toBe("why?");
  });

  it("is bounded per agent and in total, dropping the oldest", () => {
    for (let i = 0; i < SIDE_ARCHIVE_PER_AGENT + 5; i++) archiveSide("local", chat({ id: `c${i}`, events: said("q", "a") }), "ended", i);
    const own = useSideArchive.getState().byAgent["local\0agent-1"]!;
    expect(own).toHaveLength(SIDE_ARCHIVE_PER_AGENT);
    expect(own.at(-1)!.chat.id).toBe("c5");
    for (let i = 0; i < SIDE_ARCHIVE_TOTAL + 10; i++) archiveSide("local", chat({ id: `x${i}`, sessionId: `agent-${i}`, events: said("q", "a") }), "ended", 1000 + i);
    expect(Object.values(useSideArchive.getState().byAgent).flat()).toHaveLength(SIDE_ARCHIVE_TOTAL);
    expect(useSideArchive.getState().byAgent["local\0agent-1"]).toBeUndefined();
  });

  it("is gone when the module turns off", () => {
    archiveSide("local", chat({ events: said("q", "a") }), "ended");
    sideModuleActive(false);
    expect(useSideArchive.getState().byAgent).toEqual({});
  });

  it("closing a side chat keeps what it said, with why it ended; the live view is cleared as before", async () => {
    seed({}, { events: said("why?", "because") });
    fx.api.sideClose.mockResolvedValue({ closed: true });
    expect(await closeSideChat("local", "agent-1", "side-1", "reopened")).toBe(true);
    expect(sideArchived("local", "agent-1", "side-1")).toMatchObject({ reason: "reopened", chat: { id: "side-1" } });
    expect(useSides.getState().views[skey]!.chat.events).toEqual([]);
  });

  it("a close the host refused keeps nothing (the side chat still runs)", async () => {
    seed({}, { events: said("why?", "because") });
    fx.api.sideClose.mockRejectedValue(new Error("side_runtime_offline"));
    expect(await closeSideChat("local", "agent-1", "side-1")).toBe(false);
    expect(sideArchived("local", "agent-1", "side-1")).toBeUndefined();
  });
});

describe("带上之前的内容", () => {
  it("the block wraps the earlier side chat as background and keeps its latest part when long; the bubble folds it", () => {
    const block = carryBlock(chat({ events: said("first question", "first answer") }));
    expect(block).toContain("User: first question");
    expect(block).toContain("Assistant: first answer");
    expect(splitCarried(`${block}\n\nnew question`)).toEqual({ carried: expect.stringContaining("first answer"), rest: "new question" });
    expect(splitCarried("plain")).toBeNull();
    const long = carryBlock(chat({ events: said("q".repeat(50), "a".repeat(200)) }), 100);
    expect(long).toContain("…\n");
    expect(long).not.toContain("User:");
    mount();
    act(() => root.render(h(SideEntry, { entry: { kind: "user", id: "u", turnId: "t", text: `${block}\n\n> passage\n\nmy note` } as never })));
    expect(node.querySelector("[data-side-sent-carried] summary")?.textContent).toBe("side-chat.sentCarried");
    expect(node.querySelector("[data-side-sent-quote]")?.textContent).toBe("passage");
    unmount();
  });

  it("a send carries it before the message, then clears it", async () => {
    archiveSide("local", chat({ id: "old", events: said("earlier ask", "earlier reply") }), "restarted");
    seed({ draft: "follow-up" });
    setSideCarry("local", "side-1", { chatId: "old" });
    fx.api.sideSend.mockImplementation(async () => ({ chat: chat({ revision: 2, status: "running", activeTurnId: "t2" }), turnId: "t2" }));
    fx.api.sideRead.mockImplementation(() => new Promise(() => {}));
    await sendSide("local", "side-1");
    const text = (fx.api.sideSend.mock.calls[0]![2] as { text: string }).text;
    expect(splitCarried(text)).toEqual({ carried: expect.stringContaining("earlier reply"), rest: "follow-up" });
    expect(useSides.getState().views[skey]!.carry).toBeNull();
    // Sent along once: not offered again in this side chat.
    expect(useSides.getState().views[skey]!.carriedIds).toEqual(["old"]);
  });
});

describe("the card", () => {
  beforeEach(() => { fx.api.sideRead.mockImplementation(() => new Promise(() => {})); fx.api.sideClose.mockResolvedValue({ closed: true }); mount(); });
  afterEach(unmount);

  it("a side chat its host lost is taken over at once from the same start, the earlier one shown above it — once, no 已结束 · 新开", async () => {
    seed({ draft: "half typed" }, { status: "stale", lastTurnId: "turn-7", events: said("why?", "because") });
    // The new one opens (the card's own state follows setState, as in the Shelf).
    fx.api.sideOpen.mockResolvedValue({ chat: chat({ id: "side-2", revision: 1 }) });
    const states: Record<string, unknown>[] = [];
    function Live() {
      const [state, setState] = useState<Record<string, unknown>>({ chatId: "side-1" });
      const props = { instance: { id: "inst-1", kind: "side-chat.chat", state, binding: { kind: "agent", hostId: "local", sessionId: "agent-1" } }, hostId: "local", sessionId: "agent-1", setState: (next: Record<string, unknown>) => { states.push(next); setState(next); }, visible: true, active: true, mode: "normal", where: "card", revealed: 0, close: () => {}, open: () => {} };
      return h(SideChatCard, props as never);
    }
    await act(async () => root.render(h(Live)));
    await act(async () => {});
    expect(fx.api.sideClose).toHaveBeenCalledTimes(1);
    expect(sideStart(states[0]!.start as string)).toMatchObject({ turnId: "turn-7", lastTurnId: "turn-7" });
    expect(fx.api.sideOpen).toHaveBeenCalledWith("agent-1", { anchorTurnId: "turn-7", lastTurnId: "turn-7" });
    expect(sideArchived("local", "agent-1", "side-1")?.reason).toBe("restarted");
    expect(node.textContent).not.toContain("side-chat.ended");
    // The new side chat: the earlier one above it, the note still in the composer.
    expect(useSides.getState().views[sideKey("local", "side-2")]).toMatchObject({ previous: "side-1", draft: "half typed" });
    expect(node.querySelector("[data-side-previous='side-1']")?.textContent).toContain("because");
    expect(fx.api.sideClose).toHaveBeenCalledTimes(1);
  });

  it("the new side chat shows the earlier one above it, with 带上之前的内容", async () => {
    archiveSide("local", chat({ id: "old", events: said("earlier ask", "earlier reply") }), "restarted");
    seed({ previous: "old" });
    await renderCard({ chatId: "side-1" });
    const above = node.querySelector("[data-side-previous='old']")!;
    expect(above.textContent).toContain("earlier reply");
    await act(async () => above.querySelector<HTMLButtonElement>("[data-side-carry]")!.click());
    expect(useSides.getState().views[skey]!.carry).toEqual({ chatId: "old" });
    expect(node.querySelector("[data-side-carried]")).not.toBeNull();
    expect(node.querySelector("[data-side-carry-chip]")?.textContent).toContain("earlier ask");
  });

  it("之前的 (N) lists the agent's earlier side chats; one opens read-only and can be brought along into the open one", async () => {
    archiveSide("local", chat({ id: "old", events: said("earlier ask", "earlier reply") }), "reopened");
    seed();
    await renderCard({ chatId: "side-1" });
    const button = node.querySelector<HTMLButtonElement>("[data-side-archive-button]")!;
    expect(button.textContent).toContain('side-chat.earlier {"count":1}');
    await act(async () => button.click());
    const entries = fx.menu.mock.calls.at(-1)![1] as { label: string; hint: string; onSelect(): void }[];
    expect(entries[0]!.label).toContain("earlier ask");
    await act(async () => entries[0]!.onSelect());
    expect(node.querySelector("[data-side-archive-view='old']")?.textContent).toContain("earlier reply");
    expect(node.querySelector("textarea")).toBeNull();
    await act(async () => node.querySelector<HTMLButtonElement>("[data-side-archive-carry]")!.click());
    expect(useSides.getState().views[skey]!.carry).toEqual({ chatId: "old" });
    expect(node.querySelector("[data-side-archive-view]")).toBeNull();
  });

  it("from another turn with nothing to add: that turn's reply goes in as a quote; 另开 there does not quote it again", async () => {
    const timeline = { threadId: "main", turns: [{ id: "turn-7", entryIds: [] }, { id: "turn-9", entryIds: ["r9"] }], entries: new Map([["r9", { kind: "agent", id: "r9", turnId: "turn-9", text: "Turn nine's answer." }]]), activeTurnId: null };
    const before = useApp.getState().sessions;
    useApp.setState({ sessions: { ...before, [viewKey("local", "agent-1")]: { timeline, older: false } } } as never);
    seed();
    const request = initSide({ turnId: "turn-9" }, { chatId: "side-1" });
    const setState = vi.fn();
    await renderCard(request, setState);
    expect(useSides.getState().views[skey]!.quote).toEqual({ text: "Turn nine's answer.", turnId: "turn-9", wholeTurn: true });
    expect(node.querySelector("[data-side-moved]")?.textContent).toContain("side-chat.placed");
    expect(takeSideTurn(request.request)).toBeNull();
    await act(async () => node.querySelector<HTMLButtonElement>("[data-side-open-apart]")!.click());
    const next = setState.mock.calls.at(-1)![0] as { start: string };
    expect(sideStart(next.start)).toMatchObject({ turnId: "turn-9" });
    expect(sideStart(next.start).quote).toBeUndefined();
    useApp.setState({ sessions: before } as never);
  });
});

// The review of 1d81cf45b (astra-review, .claude/reports/side-chat-continue-review-1d81cf45b.md): its boundary probes.
describe("review 1d81cf45b probes", () => {
  beforeEach(() => {
    fx.api.sideRead.mockImplementation(() => new Promise(() => {}));
    fx.api.sideClose.mockResolvedValue({ closed: true });
    mount();
  });
  afterEach(unmount);
  it.each(["quote", "text"])("respects an explicit %s from a loaded turn", async field => {
    const timeline = { threadId: "main", turns: [{ id: "turn-7", entryIds: [] }, { id: "turn-9", entryIds: ["r9"] }], entries: new Map([["r9", { kind: "agent", id: "r9", turnId: "turn-9", text: "selected and unrelated" }]]), activeTurnId: null };
    const before = useApp.getState().sessions;
    useApp.setState({ sessions: { ...before, [viewKey("local", "agent-1")]: { timeline, older: false } } } as never);
    try {
      seed();
      await renderCard(initSide({ turnId: "turn-9", [field]: "selected" }, { chatId: "side-1" }));
      fx.api.sideSend.mockResolvedValue({ chat: chat({ revision: 2 }) });
      await act(async () => sendSide("local", "side-1"));
      expect(fx.api.sideSend.mock.calls[0]![2].text).toBe(field === "quote" ? "> selected" : "selected");
    } finally { act(() => useApp.setState({ sessions: before } as never)); }
  });
  it("folds a second generation carry and only sends the selected chat", () => {
    const old = carryBlock(chat({ events: said("first", "original") }));
    const block = carryBlock(chat({ events: said(`${old}\n\nsecond`, "answer2") }));
    expect.soft(splitCarried(`${block}\n\nthird`)?.rest).toBe("third");
    expect(block).not.toContain("original");
  });
  it("does not reoffer a sent archive via the list", async () => {
    archiveSide("local", chat({ id: "old", events: said("before", "answer") }), "restarted");
    seed({ draft: "question", previous: "old", carry: { chatId: "old" } });
    fx.api.sideSend.mockResolvedValue({ chat: chat({ revision: 2 }) });
    await sendSide("local", "side-1");
    await renderCard({ chatId: "side-1" });
    await act(async () => node.querySelector<HTMLButtonElement>("[data-side-archive-button]")!.click());
    const entries = fx.menu.mock.calls.at(-1)![1] as { onSelect(): void }[];
    await act(async () => entries[0]!.onSelect());
    await act(async () => node.querySelector<HTMLButtonElement>("[data-side-archive-carry]")?.click());
    expect(useSides.getState().views[skey]!.carry).toBeNull();
  });
  it("archives and clears when the final closed poll arrives before close ack", async () => {
    const { showSide } = await import("../src/renderer/src/modules/side-chat/state");
    const events = said("question", "answer");
    seed({ draft: "draft" }, { events });
    const ack = deferred(), poll = deferred();
    fx.api.sideClose.mockReturnValue(ack.promise);
    fx.api.sideRead.mockReturnValue(poll.promise);
    const hide = showSide("local", "side-1");
    try {
      const closing = closeSideChat("local", "agent-1", "side-1", "reopened");
      poll.resolve({ chat: chat({ status: "closed", revision: 2, events }) });
      await poll.promise;
      expect(useSides.getState().views[skey]?.chat.status).toBe("closed");
      ack.resolve({ closed: true });
      expect(await closing).toBe(true);
      expect.soft(sideArchived("local", "agent-1", "side-1")?.reason).toBe("reopened");
      expect(useSides.getState().views[skey]?.chat.events.length).toBe(0);
    } finally { hide(); }
  });
  it("keeps the archive empty after disabling with a close in flight", async () => {
    seed({}, { events: said("question", "answer") });
    const closing = closeSideChat("local", "agent-1", "side-1");
    sideModuleActive(false);
    await closing;
    expect(Object.keys(useSideArchive.getState().byAgent)).toHaveLength(0);
  });
  it("halts if each newly opened id is already missing on first read", async () => {
    seed({}, { status: "stale", events: said("question", "answer") });
    let counter = 0;
    fx.api.sideOpen.mockImplementation(async () => ({ chat: chat({ id: `replacement-${++counter}` }) }));
    fx.api.sideRead.mockImplementation(async (_session, id) => {
      if (counter < 5 && id.startsWith("replacement-")) throw new Error("side_chat_not_found");
      return new Promise(() => {});
    });
    function Live() {
      const [state, setState] = useState<Record<string, unknown>>({ chatId: "side-1" });
      const props = { instance: { id: "loop-inst", kind: "side-chat.chat", state, binding: { kind: "agent", hostId: "local", sessionId: "agent-1" } }, hostId: "local", sessionId: "agent-1", setState, visible: true, active: true, mode: "normal", where: "card", revealed: 0, close: () => {}, open: () => {} };
      return h(SideChatCard, props as never);
    }
    await act(async () => root.render(h(Live)));
    expect(counter).toBe(1);
  });
  it("does not silently send without an evicted chip", async () => {
    archiveSide("local", chat({ id: "old", events: said("before", "answer") }), "restarted", 0);
    seed({ draft: "explain it", carry: { chatId: "old" } });
    await renderCard({ chatId: "side-1" });
    act(() => {
      for (let index = 1; index <= 100; index++) archiveSide("local", chat({ sessionId: `agent-x${index}`, events: said("ask", "reply") }), "ended", index);
    });
    expect(sideArchived("local", "agent-1", "old")).toBeUndefined();
    const shown = !!node.querySelector("[data-side-carry-chip]");
    fx.api.sideSend.mockResolvedValue({ chat: chat({ revision: 2 }) });
    await act(async () => sendSide("local", "side-1"));
    expect({ shown, sent: fx.api.sideSend.mock.calls[0]?.[2]?.text, marked: useSides.getState().views[skey]?.carriedIds }).not.toMatchObject({ shown: true, sent: "explain it", marked: ["old"] });
  });
  it("does not restart an intentionally ended chat on returning to the card", async () => {
    seed({}, { events: said("question", "answer") });
    await closeSideChat("local", "agent-1", "side-1", "ended");
    fx.api.sideRead.mockRejectedValue(new Error("side_chat_not_found"));
    const setState = vi.fn();
    await renderCard({ chatId: "side-1" }, setState);
    expect(setState).not.toHaveBeenCalled();
  });
  it("reattaches once after a daemon loss with both poll and refresh returning not found", async () => {
    seed({ draft: "note" }, { events: said("question", "answer"), lastTurnId: "turn-7" });
    fx.api.sideRead.mockImplementation(async (_session, id) => {
      if (id === "side-1") throw new Error("side_chat_not_found");
      return new Promise(() => {});
    });
    fx.api.sideClose.mockRejectedValue(new Error("side_chat_not_found"));
    fx.api.sideOpen.mockResolvedValue({ chat: chat({ id: "side-ok" }) });
    function Live() {
      const [state, setState] = useState<Record<string, unknown>>({ chatId: "side-1" });
      const props = { instance: { id: "daemon-inst", kind: "side-chat.chat", state, binding: { kind: "agent", hostId: "local", sessionId: "agent-1" } }, hostId: "local", sessionId: "agent-1", setState, visible: true, active: true, mode: "normal", where: "card", revealed: 0, close: () => {}, open: () => {} };
      return h(SideChatCard, props as never);
    }
    await act(async () => root.render(h(Live)));
    expect(fx.api.sideOpen).toHaveBeenCalledTimes(1);
    expect(fx.api.sideOpen).toHaveBeenCalledWith("agent-1", { anchorTurnId: "turn-7", lastTurnId: "turn-7" });
    expect(useSides.getState().views[sideKey("local", "side-ok")]).toMatchObject({ draft: "note", previous: "side-1" });
  });
  it("isolates archive by host and agent, excludes reasoning and other item data", async () => {
    const { sideMessageText } = await import("../src/renderer/src/modules/side-chat/state");
    archiveSide("remote", chat({ id: "old", events: said("remote-question", "remote-answer") }), "ended");
    archiveSide("local", chat({ id: "old", sessionId: "agent-2", events: said("agent2-question", "agent2-answer") }), "ended");
    const events = said("ask", "reply");
    events.push({ seq: 3, method: "item/completed", params: { threadId: "side-thread", turnId: "t1", item: { id: "r", type: "reasoning", content: ["THINK"], summary: ["SUMMARY"] } } });
    events.push({ seq: 4, method: "item/completed", params: { threadId: "side-thread", turnId: "t1", item: { id: "tool", type: "commandExecution", command: "TOOL", aggregatedOutput: "OUT" } } });
    archiveSide("local", chat({ id: "old", events }), "ended");
    const view = { chat: chat(), draft: "next", carry: { chatId: "old" } };
    expect(sideMessageText("local", view)).toBe(`${carryBlock(chat({ events: said("ask", "reply") }))}\n\nnext`);
    expect(sideMessageText("remote", view)).toBe(`${carryBlock(chat({ events: said("remote-question", "remote-answer") }))}\n\nnext`);
  });
});

// The review's acceptance conditions beyond its probes (1d81cf45b → this fix).
describe("review 1d81cf45b acceptance", () => {
  beforeEach(() => { fx.api.sideRead.mockImplementation(() => new Promise(() => {})); fx.api.sideClose.mockResolvedValue({ closed: true }); mount(); });
  afterEach(unmount);

  it("P1-1: a second close changes nothing; the tombstone keeps no text", async () => {
    seed({ draft: "draft", quote: { text: "q", turnId: null } }, { events: said("question", "answer") });
    expect(await closeSideChat("local", "agent-1", "side-1", "reopened")).toBe(true);
    const archived = sideArchived("local", "agent-1", "side-1");
    expect(await closeSideChat("local", "agent-1", "side-1", "ended")).toBe(true);
    expect(sideArchived("local", "agent-1", "side-1")).toBe(archived);
    expect(useSides.getState().views[skey]).toMatchObject({ draft: "", quote: null, carry: null, retired: true, chat: { status: "closed", events: [] } });
  });

  it("P1-1: a read that lands after the close is dropped", async () => {
    const { receiveSide } = await import("../src/renderer/src/modules/side-chat/state");
    seed({}, { events: said("question", "answer") });
    await closeSideChat("local", "agent-1", "side-1");
    receiveSide("local", chat({ status: "closed", revision: 9, events: said("question", "answer") }));
    expect(useSides.getState().views[skey]!.chat.events).toEqual([]);
  });

  it("P1-2: once the replacement answered a read, a later loss is taken over again", async () => {
    seed({}, { status: "stale", events: said("question", "answer") });
    let n = 0;
    fx.api.sideOpen.mockImplementation(async () => ({ chat: chat({ id: `r${++n}` }) }));
    const reads = new Map<string, number>();
    fx.api.sideRead.mockImplementation(async (_s: string, id: string) => {
      reads.set(id, (reads.get(id) ?? 0) + 1);
      if (id === "r1" && reads.get(id) === 1) return { chat: chat({ id: "r1", revision: 2 }) };
      return new Promise(() => {});
    });
    function Live() {
      const [state, setState] = useState<Record<string, unknown>>({ chatId: "side-1" });
      const props = { instance: { id: "again-inst", kind: "side-chat.chat", state, binding: { kind: "agent", hostId: "local", sessionId: "agent-1" } }, hostId: "local", sessionId: "agent-1", setState, visible: true, active: true, mode: "normal", where: "card", revealed: 0, close: () => {}, open: () => {} };
      return h(SideChatCard, props as never);
    }
    await act(async () => root.render(h(Live)));
    expect(n).toBe(1);
    // The next restart: r1 turns stale on its host.
    await act(async () => useSides.setState(s => ({ views: { ...s.views, [sideKey("local", "r1")]: { ...s.views[sideKey("local", "r1")]!, chat: { ...s.views[sideKey("local", "r1")]!.chat, status: "stale" } } } })));
    await act(async () => {});
    expect(n).toBe(2);
  });

  it("P1-2: a replacement lost before it answered offers 新开 by hand, from the same start", async () => {
    seed({}, { status: "stale", anchorTurnId: "turn-7", events: said("question", "answer") });
    let n = 0;
    fx.api.sideOpen.mockImplementation(async () => ({ chat: chat({ id: `x${++n}` }) }));
    fx.api.sideRead.mockImplementation(async (_s: string, id: string) => { if (id.startsWith("x")) throw new Error("side_chat_not_found"); return new Promise(() => {}); });
    function Live() {
      const [state, setState] = useState<Record<string, unknown>>({ chatId: "side-1" });
      const props = { instance: { id: "manual-inst", kind: "side-chat.chat", state, binding: { kind: "agent", hostId: "local", sessionId: "agent-1" } }, hostId: "local", sessionId: "agent-1", setState, visible: true, active: true, mode: "normal", where: "card", revealed: 0, close: () => {}, open: () => {} };
      return h(SideChatCard, props as never);
    }
    await act(async () => root.render(h(Live)));
    expect(n).toBe(1);
    expect(node.querySelector("[data-side-ended='lost']")).not.toBeNull();
    // The earlier one stays readable under 之前的.
    expect(sideArchived("local", "agent-1", "side-1")).toBeDefined();
    await act(async () => node.querySelector<HTMLButtonElement>("[data-side-ended] button")!.click());
    expect(n).toBe(2);
    expect(fx.api.sideOpen).toHaveBeenLastCalledWith("agent-1", { anchorTurnId: "turn-7" });
  });

  it("P1-3: a bare turn sends that turn's reply as the quote; removed, it does not come back", async () => {
    const timeline = { threadId: "main", turns: [{ id: "turn-7", entryIds: [] }, { id: "turn-9", entryIds: ["r9"] }], entries: new Map([["r9", { kind: "agent", id: "r9", turnId: "turn-9", text: "whole reply" }]]), activeTurnId: null };
    const before = useApp.getState().sessions;
    useApp.setState({ sessions: { ...before, [viewKey("local", "agent-1")]: { timeline, older: false } } } as never);
    try {
      seed({ draft: "why" });
      const request = initSide({ turnId: "turn-9" }, { chatId: "side-1" });
      await renderCard(request);
      fx.api.sideSend.mockResolvedValue({ chat: chat({ revision: 2 }) });
      await act(async () => sendSide("local", "side-1"));
      expect(fx.api.sideSend.mock.calls[0]![2].text).toBe("> whole reply\n\nwhy");
      act(() => useSides.setState(s => ({ views: { ...s.views, [skey]: { ...s.views[skey]!, quote: null, pendingMessage: null } } })));
      await renderCard(request);
      expect(useSides.getState().views[skey]!.quote).toBeNull();
    } finally { act(() => useApp.setState({ sessions: before } as never)); }
  });

  it("P2-1: A → B → C keeps only B's own words; a closing tag in the words and a long chat still fold right", () => {
    const a = chat({ id: "a", events: said("first", "answer1") });
    const b = chat({ id: "b", events: said(`${carryBlock(a)}\n\nsecond`, "answer2") });
    const c = chat({ id: "c", events: said(`${carryBlock(b)}\n\nthird`, "answer3") });
    expect(firstAsk(c)).toBe("third");
    expect(carryBlock(c)).not.toContain("answer1");
    const tricky = carryBlock(chat({ events: said("see </earlier-side-chat> here", "ok") }));
    expect(splitCarried(`${tricky}\n\nnext`)).toEqual({ carried: expect.stringContaining("see </earlier-side-chat> here"), rest: "next" });
    const long = carryBlock(chat({ events: said("x".repeat(20_000), "y".repeat(20_000)) }));
    expect(splitCarried(`${long}\n\nafter`)?.rest).toBe("after");
  });

  it("P2-2: turned off and on again before a close answers: nothing comes back", async () => {
    seed({}, { events: said("question", "answer") });
    const ack = deferred();
    fx.api.sideClose.mockReturnValue(ack.promise);
    const closing = closeSideChat("local", "agent-1", "side-1");
    sideModuleActive(false);
    sideModuleActive(true);
    ack.resolve({ closed: true });
    expect(await closing).toBe(true);
    expect(useSideArchive.getState().byAgent).toEqual({});
    expect(useSides.getState().views[skey]!.chat.events).toEqual([]);
  });

  it("P2-2: the archive keeps the words only, not reasoning, tools or pending requests", () => {
    const events = said("ask", "reply");
    events.push({ seq: 3, method: "item/completed", params: { threadId: "side-thread", turnId: "t1", item: { id: "r", type: "reasoning", content: ["THINK"], summary: ["SUMMARY"] } } });
    events.push({ seq: 4, method: "item/completed", params: { threadId: "side-thread", turnId: "t1", item: { id: "tool", type: "commandExecution", command: "TOOL", aggregatedOutput: "OUT" } } });
    archiveSide("local", chat({ events, pendingRequests: [{ id: 1, method: "x", params: {} }] as never }), "ended");
    const kept = sideArchived("local", "agent-1", "side-1")!.chat;
    expect(JSON.stringify(kept)).not.toMatch(/THINK|SUMMARY|TOOL|OUT/);
    expect(kept.pendingRequests).toEqual([]);
    expect(firstAsk(kept)).toBe("ask");
  });

  it("P2-3: a carried side chat dropped from the archive: the chip says so, the send stops, removing it lets it go bare", async () => {
    archiveSide("local", chat({ id: "old", events: said("before", "answer") }), "restarted", 0);
    seed({ draft: "explain it", carry: { chatId: "old" } });
    await renderCard({ chatId: "side-1" });
    act(() => { for (let i = 1; i <= 100; i++) archiveSide("local", chat({ sessionId: `agent-y${i}`, events: said("ask", "reply") }), "ended", i); });
    expect(node.querySelector("[data-side-carry-chip]")?.getAttribute("data-side-carry-chip")).toBe("gone");
    await act(async () => sendSide("local", "side-1"));
    expect(fx.api.sideSend).not.toHaveBeenCalled();
    expect(useSides.getState().views[skey]!.error).toBe("side_chat_carry_gone");
    act(() => setSideCarry("local", "side-1", null));
    expect(useSides.getState().views[skey]!.error).toBeNull();
    fx.api.sideSend.mockResolvedValue({ chat: chat({ revision: 2 }) });
    await act(async () => sendSide("local", "side-1"));
    expect(fx.api.sideSend.mock.calls[0]![2].text).toBe("explain it");
    expect(useSides.getState().views[skey]!.carriedIds ?? []).toEqual([]);
  });

  it("P2-3: a retry pending before the drop resends the same bytes", async () => {
    archiveSide("local", chat({ id: "old", events: said("before", "answer") }), "restarted", 0);
    seed({ draft: "q", carry: { chatId: "old" } });
    fx.api.sideSend.mockRejectedValueOnce(new Error("boom"));
    await sendSide("local", "side-1");
    const first = fx.api.sideSend.mock.calls[0]![2] as { text: string; clientMessageId: string };
    for (let i = 1; i <= 100; i++) archiveSide("local", chat({ sessionId: `agent-z${i}`, events: said("ask", "reply") }), "ended", i);
    fx.api.sideSend.mockResolvedValue({ chat: chat({ revision: 2 }) });
    await sendSide("local", "side-1");
    expect(fx.api.sideSend.mock.calls[1]![2]).toEqual(first);
    expect(first.text).toContain("before");
  });
});

// The second review (dfb805ccb, .claude/reports/side-chat-continue-review-dfb805ccb.md): its probes.
describe("review dfb805ccb probes", () => {
  beforeEach(() => {
    fx.api.sideRead.mockImplementation(() => new Promise(() => {}));
    fx.api.sideClose.mockResolvedValue({ closed: true });
    mount();
  });
  afterEach(unmount);
  function Live({ initial, id }: { initial: Record<string, unknown>; id: string }) {
    const [state, setState] = useState(initial);
    const props = { instance: { id, kind: "side-chat.chat", state, binding: { kind: "agent", hostId: "local", sessionId: "agent-1" } }, hostId: "local", sessionId: "agent-1", setState, visible: true, active: true, mode: "normal", where: "card", revealed: 0, close: () => {}, open: () => {} };
    return h(SideChatCard, props as never);
  }
  it("does not loop when a replacement's first read is a successful stale snapshot", async () => {
    seed({}, { status: "stale", events: said("question", "answer") });
    let counter = 0;
    fx.api.sideOpen.mockImplementation(async () => ({ chat: chat({ id: `lost-${++counter}` }) }));
    fx.api.sideRead.mockImplementation(async (_session, id, afterRevision) => {
      if (afterRevision === undefined && counter < 5 && id.startsWith("lost-")) return { chat: chat({ id, status: "stale", revision: 2 }) };
      return new Promise(() => {});
    });
    await act(async () => root.render(h(Live, { initial: { chatId: "side-1" }, id: "stale-snapshot" })));
    expect(counter).toBe(1);
    expect(node.querySelector("[data-side-ended='lost']")).not.toBeNull();
  });
  it("does not let an old chat's late refresh confirm a different replacement", async () => {
    seed({}, { status: "stale", events: said("question", "answer") });
    let counter = 0;
    const old = deferred(), first = deferred();
    fx.api.sideOpen.mockImplementation(async () => ({ chat: chat({ id: `fresh-${++counter}` }) }));
    fx.api.sideRead.mockImplementation(async (_session, id, afterRevision) => {
      if (id === "side-1") return old.promise;
      if (id === "fresh-1" && afterRevision === undefined) {
        await first.promise;
        throw new Error("side_chat_not_found");
      }
      return new Promise(() => {});
    });
    await act(async () => root.render(h(Live, { initial: { chatId: "side-1" }, id: "stale-previous" })));
    expect(counter).toBe(1);
    await act(async () => old.resolve({ chat: chat({ status: "stale", revision: 2 }) }));
    await act(async () => first.resolve(null));
    expect(counter).toBe(1);
  });
  it.each(["quote", "text", "bare"])("keeps the %s request when sideOpen reattaches to an existing chat", async field => {
    const timeline = { threadId: "main", turns: [{ id: "turn-7", entryIds: [] }, { id: "turn-9", entryIds: ["r9"] }], entries: new Map([["r9", { kind: "agent", id: "r9", turnId: "turn-9", text: "selected and unrelated" }]]), activeTurnId: null };
    const before = useApp.getState().sessions;
    useApp.setState({ sessions: { ...before, [viewKey("local", "agent-1")]: { timeline, older: false } } } as never);
    try {
      fx.api.sideOpen.mockResolvedValue({ error: { code: "side_chat_already_open", message: "exists", details: { chatId: "side-1", anchorTurnId: "turn-7" } } });
      fx.api.sideRead.mockResolvedValueOnce({ chat: chat() });
      const initial = initSide({ turnId: "turn-9", ...(field === "bare" ? {} : { [field]: "selected" }) }, null);
      await act(async () => root.render(h(Live, { initial, id: `reattach-${field}` })));
      expect(fx.api.sideSend).not.toHaveBeenCalled();
      fx.api.sideSend.mockResolvedValue({ chat: chat({ revision: 2 }) });
      await act(async () => sendSide("local", "side-1"));
      expect(fx.api.sideSend.mock.calls[0]![2].text).toBe(field === "quote" ? "> selected" : field === "text" ? "selected" : "> selected and unrelated");
    } finally { act(() => useApp.setState({ sessions: before } as never)); }
  });
});

describe("cardState", () => {
  it("takeSideTurn: once, only for a request that brings nothing of its own", () => {
    const bare = initSide({ turnId: "t9" }, { chatId: "c" }).request!;
    expect(takeSideTurn(bare)).toBe("t9");
    expect(takeSideTurn(bare)).toBeNull();
    expect(takeSideTurn(initSide({ turnId: "t9", quote: "x" }, { chatId: "c" }).request)).toBeNull();
  });
  it("takeSideCarried: once", () => {
    const start = initSide({ after: "old", carry: "older" }, null).start!;
    expect(takeSideCarried(start)).toEqual({ after: "old", carry: "older" });
    expect(takeSideCarried(start)).toEqual({ after: null, carry: null });
  });
  it("reopenParams carries the earlier side chat brought along, never the in-app markers", () => {
    expect(reopenParams({ turnId: "t9", after: "x", turnTaken: true }, { carry: "old" })).toEqual({ turnId: "t9", carry: "old" });
  });
});
