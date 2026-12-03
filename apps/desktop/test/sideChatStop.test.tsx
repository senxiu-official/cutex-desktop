// A side chat can always be stopped or ended (owner 2026-11-28: a side chat with no message of the owner's kept
// 正在回答… / 正在打开侧边对话… and had no stop control). Stop interrupts a known running turn; when the host has nothing
// to stop (still opening, running without a turn, a stop that changed nothing) the control ends the side chat; an
// open that never answers can be cancelled, and a chat it creates later is closed.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SideChat } from "../src/shared/sideChat";

const harness = vi.hoisted(() => ({
  api: { sideOpen: vi.fn(), sideRead: vi.fn(), sideSend: vi.fn(), sideInterrupt: vi.fn(), sideRespond: vi.fn(), sideClose: vi.fn() },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { daemonFor: vi.fn(() => harness.api), refs: { open: vi.fn() }, ui: { notice: vi.fn() } } }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (s: object) => unknown) => select({}), { getState: () => ({ hosts: { active: "host-a" }, sessions: {} }) }),
  viewOf: () => undefined, agentHost: () => "host-a", sidebarOf: () => undefined, viewHostOf: () => "host-a", featuresOf: () => new Set(),
}));
vi.mock("../src/renderer/src/modules/react", () => ({ useModulePref: (_m: string, _k: string, fallback: unknown) => [fallback, () => {}], useModuleStatuses: () => new Map() }));
vi.mock("../src/renderer/src/components/ModelName", () => ({ ModelName: () => null }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string) => key, locale: "en" }),
}));

const { sideStopKind } = await import("../src/renderer/src/modules/side-chat/model");
const { sideErrorText } = await import("../src/renderer/src/modules/side-chat/errors");
const state = await import("../src/renderer/src/modules/side-chat/state");
const { SideChatBody } = await import("../src/renderer/src/modules/side-chat/SideChatBody");

const chat = (over: Partial<SideChat> = {}): SideChat => ({
  id: "side-1", sessionId: "parent-1", threadId: "side-thread", anchorTurnId: null, lastTurnId: null, forkedThroughTurnId: null,
  runtimeGeneration: 1, status: "ready", createdAt: "2026-11-28T00:00:00Z", updatedAt: "2026-11-28T00:00:01Z", activeTurnId: null,
  revision: 1, events: [], pendingRequests: [], truncated: false, model: "gpt-test", effort: null, ...over,
} as SideChat);
// A server render reads the store's initial state (zustand getServerSnapshot), so the view goes there too.
const seed = (c: SideChat) => {
  const views = { [state.sideKey("host-a", c.id)]: { chat: c, draft: "", sending: false, error: null, summary: null, pendingMessage: null, unread: false, parentThreadId: "parent-thread" } };
  state.useSides.setState({ views });
  Object.assign(state.useSides.getInitialState().views, views);
};
const body = () => renderToStaticMarkup(h(SideChatBody, { hostId: "host-a", sessionId: "parent-1", chatId: "side-1", visible: false, revealed: 0 }));

beforeEach(() => {
  for (const fn of Object.values(harness.api)) fn.mockReset();
  harness.api.sideRead.mockImplementation(() => new Promise(() => {}));
  harness.api.sideClose.mockResolvedValue({ closed: true });
  state.useSides.setState({ views: {} });
  for (const key of Object.keys(state.useSides.getInitialState().views)) delete state.useSides.getInitialState().views[key];
});

describe("what the stop control does", () => {
  it("stop: a running turn the host knows; end: still opening, running without a turn, or a stop that changed nothing", () => {
    expect(sideStopKind({ status: "running", activeTurnId: "t1" })).toBe("stop");
    expect(sideStopKind({ status: "running", activeTurnId: "t1" }, true)).toBe("end");
    expect(sideStopKind({ status: "running", activeTurnId: null })).toBe("end");
    expect(sideStopKind({ status: "opening", activeTurnId: null })).toBe("end");
    for (const status of ["ready", "closed", "stale"] as const) expect(sideStopKind({ status, activeTurnId: null })).toBeNull();
  });

  it("the card shows the control in every running / opening state, and none when ready", () => {
    seed(chat({ status: "running", activeTurnId: "t1" }));
    expect(body()).toContain('data-side-stop="stop"');
    expect(body()).toContain("side-chat.running");
    seed(chat({ status: "running", activeTurnId: null }));
    expect(body()).toContain('data-side-stop="end"');
    expect(body()).toContain("side-chat.endHint");
    seed(chat({ status: "opening" }));
    expect(body()).toContain('data-side-stop="end"');
    expect(body()).toContain("side-chat.loading");
    seed(chat({ status: "ready" }));
    expect(body()).not.toContain("data-side-stop");
  });

  it("ending a side chat with nothing to stop closes it (结束 → 已结束)", async () => {
    seed(chat({ status: "running", activeTurnId: null }));
    expect(await state.closeSideChat("host-a", "parent-1", "side-1")).toBe(true);
    expect(harness.api.sideClose).toHaveBeenCalledWith("parent-1", "side-1");
    expect(state.useSides.getState().views[state.sideKey("host-a", "side-1")]!.chat.status).toBe("closed");
  });
});

describe("cancelling an open that does not answer", () => {
  it("stops waiting at once; a chat the open creates later is closed, never shown", async () => {
    let answer!: (v: unknown) => void;
    harness.api.sideOpen.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    const open = state.openSideChat("inst-1", "host-a", "parent-1", {}, "");
    state.abandonSideOpen("inst-1");
    // Closing / reopening the card no longer waits on the open.
    expect(await state.closeSideInstance("inst-1", "host-a", "parent-1")).toBe(true);
    answer({ chat: chat({ id: "late-1" }) });
    await expect(open).rejects.toThrow(state.SIDE_OPEN_CANCELLED);
    expect(harness.api.sideClose).toHaveBeenCalledWith("parent-1", "late-1");
    expect(state.useSides.getState().views[state.sideKey("host-a", "late-1")]).toBeUndefined();
  });

  it("an already open side chat it would have reattached to is left alone", async () => {
    harness.api.sideOpen.mockResolvedValue({ error: { code: "side_chat_already_open", message: "x", details: { chatId: "old-1", anchorTurnId: null } } });
    const open = state.openSideChat("inst-2", "host-a", "parent-1", {}, "");
    state.abandonSideOpen("inst-2");
    await expect(open).rejects.toThrow(state.SIDE_OPEN_CANCELLED);
    expect(harness.api.sideClose).not.toHaveBeenCalled();
  });

  it("a side chat opened with no text starts no turn", async () => {
    harness.api.sideOpen.mockResolvedValue({ chat: chat({ id: "quiet-1" }) });
    expect(await state.openSideChat("inst-3", "host-a", "parent-1", {}, "  ")).toBe("quiet-1");
    expect(harness.api.sideSend).not.toHaveBeenCalled();
  });

  it("「仍在打开」 refusals read as text, not the raw code", () => {
    expect(sideErrorText("side_chat_opening: Side is still opening", (k: string) => k)).toBe("side-chat.stillOpening");
  });
});
