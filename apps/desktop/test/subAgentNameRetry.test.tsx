// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SubAgentInfo } from "../src/renderer/src/lib/subagents";

const { read, state } = vi.hoisted(() => ({
  read: vi.fn(), state: { subAgentLive: {}, subAgentLiveGen: {} },
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => () => {} }, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((select: (s: object) => unknown) => select(state), { getState: () => state }),
  agentHost: () => "local", hostApi: () => ({ subAgentThread: read }), viewOf: () => ({ runtimeGeneration: 1 }),
}));
vi.mock("../src/renderer/src/lib/viewHost", () => ({ viewRow: () => ({ runtime: { runtimeGeneration: 1 } }) }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvScope: () => null }));
vi.mock("../src/renderer/src/lib/agentFeaturesView", () => ({ agentFeaturesFor: () => ({ runtime: "codex" }) }));
const { useSettleSubAgents } = await import("../src/renderer/src/lib/background");
const { NAME_READ_RETRY_MS: delay } = await import("../src/renderer/src/lib/subagents");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function children(id: string) {
  const child: SubAgentInfo = { threadId: id, status: "completed", name: id, task: null, message: null, nickname: null, role: null, path: null };
  return new Map([[id, child]]);
}

function Probe({ session, snapshots, online }: { session: string; snapshots: Map<string, SubAgentInfo>; online: boolean }) {
  useSettleSubAgents(session, null, snapshots, online);
  return null;
}

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset().mockRejectedValue(new Error("unavailable"));
});
afterEach(() => { vi.useRealTimers(); });

function mount() {
  const root = createRoot(document.createElement("div"));
  return {
    render: (session: string, snapshots: Map<string, SubAgentInfo>, online = true) =>
      act(async () => root.render(createElement(StrictMode, null, createElement(Probe, { session, snapshots, online })))),
    unmount: () => act(() => root.unmount()),
  };
}

it("retries on time without a snapshot change, keeps its original deadline and stops at three reads", async () => {
  const view = mount(), snapshots = children("quiet-child");
  try {
    await view.render("quiet", snapshots);
    expect(read).toHaveBeenCalledWith("quiet", "quiet-child", { mode: "light" });
    const scans = vi.spyOn(snapshots, "values");
    for (let i = 0; i < 10; i++) await view.render("quiet", snapshots);
    expect(scans).not.toHaveBeenCalled();
    await advance(delay - 1);
    await view.render("quiet", new Map(snapshots));
    expect(read).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(read).toHaveBeenCalledTimes(2);
    await advance(delay);
    await advance(delay * 3);
    expect(read).toHaveBeenCalledTimes(3);
  } finally { view.unmount(); }
});

it("cancels on switch, offline and unmount, and retries overdue names on return", async () => {
  const view = mount(), a = children("child-a"), b = children("child-b");
  try {
    await view.render("a", a);
    await advance(delay / 2);
    await view.render("b", b);
    await advance(delay / 2);
    expect(read).toHaveBeenCalledTimes(2);
    await view.render("b", b, false);
    await advance(delay);
    expect(read).toHaveBeenCalledTimes(2);
    await view.render("a", a);
    expect(read).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenLastCalledWith("a", "child-a", { mode: "light" });
  } finally { view.unmount(); }
  await advance(delay * 2);
  expect(read).toHaveBeenCalledTimes(3);
});

it("honours staggered deadlines when a second child arrives", async () => {
  const view = mount(), a = children("first"), b = children("later");
  try {
    await view.render("staggered", a);
    await advance(delay / 2);
    await view.render("staggered", new Map([...a, ...b]));
    await advance(delay / 2);
    expect(read.mock.calls.map(args => args[1])).toEqual(["first", "later", "first"]);
    await advance(delay / 2);
    expect(read.mock.calls.map(args => args[1])).toEqual(["first", "later", "first", "later"]);
  } finally { view.unmount(); }
});

it("shares a slow read across panes and stops on success", async () => {
  const first = mount(), second = mount(), snapshots = children("slow-child");
  let fail!: () => void;
  read.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject(new Error("timeout")); }))
    .mockResolvedValueOnce({ thread: { agentNickname: "Nova" } });
  try {
    await first.render("slow", snapshots);
    await second.render("slow", snapshots);
    await advance(delay + 1);
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => { fail(); });
    expect(read).toHaveBeenCalledTimes(2);
    await advance(delay * 2);
    expect(read).toHaveBeenCalledTimes(2);
  } finally { first.unmount(); second.unmount(); }
});
