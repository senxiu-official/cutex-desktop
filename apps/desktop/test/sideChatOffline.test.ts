// Owner 2026-12-02: an open side chat showed 「先唤起这个{{agent}}，再开侧边对话 · 重新连接」 mid-conversation while the
// agent was online and the chat was still 正在回答…. A Claude parent's Side request opens a new adapter connection each
// time and cutex reports any connect failure as side_runtime_offline; one such poll used to end the poll for good.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SideChat } from "../src/shared/sideChat";

const harness = vi.hoisted(() => ({
  api: { sideOpen: vi.fn(), sideRead: vi.fn(), sideSend: vi.fn(), sideClose: vi.fn() },
}));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { daemonFor: vi.fn(() => harness.api) } }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ hosts: { active: "host-a" }, sessions: {} }) }, viewHostOf: () => "host-a", viewOf: () => undefined }));

import { sideErrorText } from "../src/renderer/src/modules/side-chat/errors";
import { loadSide, openSideChat, sendSide, showSide, SIDE_QUIET_RETRY_MS, SIDE_SEND_RETRY_MS, sideKey, sideModuleActive, useSides } from "../src/renderer/src/modules/side-chat/state";

const UNREACHABLE = () => new Error("side_runtime_unreachable: the Claude adapter did not answer");
const OFFLINE = () => new Error("side_runtime_offline: start the main conversation before opening Side");
function chat(over: Partial<SideChat> = {}): SideChat {
  return {
    id: "side-1", sessionId: "parent-1", threadId: "side-thread", anchorTurnId: "parent-turn", lastTurnId: null,
    forkedThroughTurnId: "fork-cutoff", runtimeGeneration: 4, status: "running", createdAt: "2026-12-02T00:00:00Z",
    updatedAt: "2026-12-02T00:00:01Z", activeTurnId: "turn-1", revision: 1, events: [], pendingRequests: [], truncated: false,
    model: "claude-test", effort: "high", ...over,
  };
}
function seed(over: Partial<SideChat> = {}, draft = "") {
  useSides.setState({ views: { [sideKey("host-a", "side-1")]: { chat: chat(over), draft, sending: false, error: null, summary: null, pendingMessage: null, unread: false } } });
}
const current = () => useSides.getState().views[sideKey("host-a", "side-1")]!;
const never = () => new Promise(() => {});

beforeEach(() => {
  vi.useFakeTimers();
  sideModuleActive(false);
  for (const fn of Object.values(harness.api)) fn.mockReset();
  harness.api.sideClose.mockResolvedValue({ closed: true });
  seed();
  sideModuleActive(true);
});
afterEach(() => { sideModuleActive(false); vi.useRealTimers(); });

describe("an open side chat rides out a parent that is briefly unreachable", () => {
  it("a poll refused as offline retries quietly: no red box, and the reply keeps arriving", async () => {
    harness.api.sideRead.mockRejectedValueOnce(OFFLINE()).mockRejectedValueOnce(OFFLINE())
      .mockResolvedValueOnce({ chat: chat({ revision: 2 }) }).mockImplementation(never);
    const hide = showSide("host-a", "side-1");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(current().error).toBeNull();
    expect(current().chat.revision).toBe(2);
    expect(harness.api.sideRead).toHaveBeenCalledTimes(4);
    hide();
  });
  it("only a failure that lasts SIDE_QUIET_RETRY_MS shows the offline text; it keeps trying and clears itself", async () => {
    harness.api.sideRead.mockRejectedValue(OFFLINE());
    const hide = showSide("host-a", "side-1");
    await vi.advanceTimersByTimeAsync(SIDE_QUIET_RETRY_MS - 1_000);
    expect(current().error).toBeNull();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(current().error).toMatch(/side_runtime_offline/);
    harness.api.sideRead.mockReset();
    harness.api.sideRead.mockResolvedValueOnce({ chat: chat({ revision: 3 }) }).mockImplementation(never);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(current().error).toBeNull();
    expect(current().chat.revision).toBe(3);
    hide();
  });
  it("r311 side_runtime_unreachable (503, retryable: the parent runs, its adapter did not answer) retries the same way and reads as 正在重试", async () => {
    harness.api.sideRead.mockRejectedValueOnce(UNREACHABLE()).mockResolvedValueOnce({ chat: chat({ revision: 2 }) }).mockImplementation(never);
    const hide = showSide("host-a", "side-1");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(current().error).toBeNull();
    expect(current().chat.revision).toBe(2);
    hide();
    seed({ status: "ready", activeTurnId: null }, "follow-up");
    harness.api.sideSend.mockRejectedValueOnce(UNREACHABLE()).mockResolvedValueOnce({ chat: chat({ revision: 3 }), turnId: "turn-3" });
    const sending = sendSide("host-a", "side-1");
    await vi.advanceTimersByTimeAsync(SIDE_SEND_RETRY_MS);
    await sending;
    expect(harness.api.sideSend).toHaveBeenCalledTimes(2);
    expect(current().error).toBeNull();
    expect(sideErrorText(UNREACHABLE().message, (key: string) => key)).toBe("side-chat.unreachable");
    expect(sideErrorText(OFFLINE().message, (key: string) => key)).toBe("side-chat.offline");
  });
  it("any other refusal still ends the poll and shows at once", async () => {
    harness.api.sideRead.mockRejectedValueOnce(new Error("side_runtime_changed: the original runtime is no longer connected"));
    const hide = showSide("host-a", "side-1");
    await vi.advanceTimersByTimeAsync(0);
    expect(current().error).toMatch(/side_runtime_changed/);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(harness.api.sideRead).toHaveBeenCalledTimes(1);
    hide();
  });
  it("reopening the card (重新连接 / showing it again) retries an offline read quietly too", async () => {
    harness.api.sideRead.mockRejectedValueOnce(OFFLINE()).mockResolvedValueOnce({ chat: chat({ revision: 4 }) }).mockImplementation(never);
    const loading = loadSide("host-a", "parent-1", "side-1");
    await vi.advanceTimersByTimeAsync(1_000);
    await loading;
    expect(current().chat.revision).toBe(4);
  });
  it("a send refused as offline is sent once more with the same message id", async () => {
    seed({ status: "ready", activeTurnId: null }, "follow-up");
    harness.api.sideRead.mockImplementation(never);
    harness.api.sideSend.mockRejectedValueOnce(OFFLINE()).mockResolvedValueOnce({ chat: chat({ revision: 2 }), turnId: "turn-2" });
    const sending = sendSide("host-a", "side-1");
    await vi.advanceTimersByTimeAsync(SIDE_SEND_RETRY_MS);
    await sending;
    expect(harness.api.sideSend).toHaveBeenCalledTimes(2);
    expect(harness.api.sideSend.mock.calls[1]![2]).toEqual(harness.api.sideSend.mock.calls[0]![2]);
    expect(current().error).toBeNull();
    expect(current().draft).toBe("");
  });
  it("…but only once: still offline, the error shows and the message stays pending for 重试发送", async () => {
    seed({ status: "ready", activeTurnId: null }, "follow-up");
    harness.api.sideSend.mockRejectedValue(OFFLINE());
    const sending = sendSide("host-a", "side-1");
    await vi.advanceTimersByTimeAsync(SIDE_SEND_RETRY_MS);
    await sending;
    expect(harness.api.sideSend).toHaveBeenCalledTimes(2);
    expect(current().error).toMatch(/side_runtime_offline/);
    expect(current().pendingMessage?.text).toBe("follow-up");
  });
  it("opening while the parent is still starting retries the offline refusal instead of failing the card", async () => {
    harness.api.sideOpen.mockRejectedValueOnce(OFFLINE()).mockResolvedValueOnce({ chat: chat({ id: "side-9", status: "ready", activeTurnId: null }) });
    const opening = openSideChat("instance-1", "host-a", "parent-1");
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(opening).resolves.toBe("side-9");
  });
});
