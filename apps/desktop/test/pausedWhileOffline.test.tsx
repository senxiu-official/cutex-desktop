// @vitest-environment jsdom
// 离线时的暂停 (delivery-queue incident 2026-12-26: a Director paused a member while it was offline; it came online still
// paused while everyone read it as working) and cutex `runtime.pausedAtTool`: offline → 已暂停 · 离线 with who and when,
// starting → 已暂停 · 启动中, a failed start → 已暂停, online → 已暂停 (or 已暂停（回合被扣住）, no running look), resumed →
// nothing; a hand start that leaves it paused says so. Who paused it is one function (shared/agentPause agentPauseSource).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EventEnvelope } from "@cutex-desktop/protocol";
const fx = vi.hoisted(() => ({ notice: vi.fn(), resume: vi.fn(async () => ({ agentPause: null, changed: true })) }));
const api = vi.hoisted(() => new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : key === "agentResume" ? fx.resume : () => Promise.resolve(null)) }));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/lib/shelves", async (original) => ({ ...(await original<object>()), showShelfNotice: fx.notice }));
import { useApp } from "../src/renderer/src/store";
import { useAgentPauses, resumeAgent, startRuntimeByHand } from "../src/renderer/src/lib/agentPause";
import { agentPauseHint, agentPauseRequestedLine, agentPauseRequester, pausedRuntimeOf } from "../src/renderer/src/lib/agentPausePresentation";
import { AGENT_PAUSE_CHANGED, agentPauseSource, agentPauseSourceCode, parseAgentPause, pausedAtTool, type AgentPause } from "../src/shared/agentPause";
import { turnGateChange } from "../src/renderer/src/lib/workState";
import { beginRuntimeStart } from "../src/renderer/src/lib/runtimeStart";
import { agentStatus } from "../src/renderer/src/lib/sidebar";
import { showsRunningRing } from "../src/renderer/src/lib/agentAttention";
import { I18nProvider } from "../src/renderer/src/i18n";
import { AgentPauseTag, OfflinePauseNote } from "../src/renderer/src/components/AgentPauseParts";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}(${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(",")})` : k);
const pause = (extra: Partial<AgentPause> = {}): AgentPause => ({ cutexSessionId: "m", phase: "paused", by: "director", byCutexSessionId: "boss", requestedAt: "2026-12-26T01:07:00Z", ...extra });
const session = (status: string, agentPause: AgentPause | null, runtime: Record<string, unknown> = {}) => ({
  cutexSessionId: "m", displayName: "Member", lifecycle: "active", revision: 1,
  runtime: { status, activeTurnId: null, runtimeGeneration: 1, ...runtime }, agentPause,
});
function seed(member: ReturnType<typeof session>, features = ["agent-pause"]) {
  useApp.setState({ features: new Set(features), sidebar: { active: [member, { cutexSessionId: "boss", displayName: "Eva", lifecycle: "active", revision: 1, runtime: { status: "online", activeTurnId: null, runtimeGeneration: 1 } }], retired: [], hostRows: {} } as never });
}
afterEach(() => {
  useAgentPauses.setState({ byKey: {} });
  useApp.setState({ features: new Set(), sidebar: null } as never);
  fx.notice.mockReset();
  fx.resume.mockClear();
});

describe("paused while offline (pure)", () => {
  it("only while the runtime is not online, and only with a pause: 离线 / 启动中 / any other status", () => {
    expect(pausedRuntimeOf(session("offline", null), pause())).toBe("offline");
    expect(pausedRuntimeOf(session("offline", null), pause(), true)).toBe("starting");
    expect(pausedRuntimeOf(session("starting", null), pause())).toBe("starting");
    expect(pausedRuntimeOf(session("error", null), pause())).toBe("other");
    expect(pausedRuntimeOf(session("hibernating", null), pause())).toBe("other");
    expect(pausedRuntimeOf(session("online", null), pause())).toBeNull();
    expect(pausedRuntimeOf(session("online", null), pause(), true)).toBeNull();
    expect(pausedRuntimeOf(session("offline", null), null)).toBeNull();
  });

  it("who placed it: one function; an unknown prefix is the system (its code on hover), never 你", () => {
    const of = (by: AgentPause["by"], pauseId?: string) => agentPauseSource({ by, pauseId });
    expect(of("director", "assistant:1")).toBe("director");
    expect(of("owner")).toBe("owner");
    expect(of("owner", "3f1c2d4e-0000-4000-8000-000000000000")).toBe("owner");
    expect(of("owner", "review-pause")).toBe("owner");
    expect(of("owner", "maintenance:1")).toBe("maintenance");
    expect(of("owner", "assistant:1")).toBe("assistant");
    expect(of("personalAssistant")).toBe("assistant");
    expect(parseAgentPause(pause({ by: "personalAssistant" }))?.by).toBe("personalAssistant");
    expect(of("owner", "quota-guard:5h")).toBe("system");
    expect(agentPauseSourceCode({ by: "owner", pauseId: "quota-guard:5h" })).toBe("quota-guard");
    expect(agentPauseSourceCode({ by: "owner", pauseId: "maintenance:1" })).toBeNull();
    const quota = pause({ by: "owner", byCutexSessionId: undefined, pauseId: "quota-guard:5h" });
    // The quota guard's pause (cutex quota-guard) is named: 额度守卫 placed it and resumes it when the window resets.
    expect(agentPauseRequester(quota, t as never, () => null)).toBe("quotaGuard.who");
    expect(agentPauseHint(quota, t as never, "en", 0)).toBe("agentPause.tagHint.paused\nquotaGuard.pause.lineUnknown");
    // An assistant whose session is not known is still an assistant, not 你.
    expect(agentPauseRequester(pause({ by: "owner", byCutexSessionId: undefined, pauseId: "assistant:1" }), t as never, () => null)).toBe("agentPause.who.assistantUnnamed");
  });

  it("names who paused it and when it was asked (not when it settled)", () => {
    const names = (id: string) => (id === "boss" ? "Eva" : id === "pa" ? "Kai" : null);
    expect(agentPauseRequester(pause(), t as never, names)).toBe("agentPause.who.director(name=Eva)");
    expect(agentPauseRequester(pause({ by: "owner", byCutexSessionId: undefined }), t as never, names)).toBe("agentPause.who.owner");
    expect(agentPauseRequester(pause({ by: "owner", byCutexSessionId: undefined, pauseId: "maintenance:1" }), t as never, names)).toBe("agentPause.who.maintenance");
    expect(agentPauseRequester(pause({ by: "owner", byCutexSessionId: "pa", pauseId: "assistant:1" }), t as never, names)).toBe("agentPause.who.assistant(name=Kai)");
    const line = agentPauseRequestedLine(pause(), t as never, "en", Date.parse("2026-12-26T09:20:00Z"), names);
    expect(line).toMatch(/^agentPause\.requestedLine\(who=agentPause\.who\.director\(name=Eva\),time=.+,ago=8 hours ago\)$/);
    // Maintenance has its own sentence: 维护期间暂停 · {time}（{ago}）.
    const maintenance = pause({ by: "owner", byCutexSessionId: undefined, pauseId: "maintenance:1" });
    expect(agentPauseRequestedLine(maintenance, t as never, "en", Date.parse("2026-12-26T09:20:00Z"), names)).toMatch(/^agentPause\.requestedLineMaintenance\(time=.+,ago=8 hours ago\)$/);
    expect(agentPauseRequestedLine({ ...maintenance, requestedAt: "?" }, t as never, "en", 0, names)).toBe("agentPause.requestedMaintenance");
    expect(parseAgentPause({ ...pause(), pauseId: "assistant:x" })?.pauseId).toBe("assistant:x");
  });

  it("runtime.pausedAtTool: an open held turn is not running; without the field it still is", () => {
    const held = session("online", pause(), { activeTurnId: "t", pausedAtTool: true });
    const old = session("online", pause(), { activeTurnId: "t" });
    expect(pausedAtTool(held)).toBe(true);
    expect(pausedAtTool(old)).toBe(false);
    expect(agentStatus(held as never, false)).toBe("idle");
    expect(agentStatus(old as never, false)).toBe("running");
    expect(showsRunningRing("idle", held as never)).toBe(false);
    expect(showsRunningRing("idle", old as never)).toBe(true);
  });

  it("accepts a live PA pause at a held tool and the older pause ID form", () => {
    const row = session("online", null, { activeTurnId: "turn-1" });
    const current = pause({
      by: "personalAssistant", at: "toolBoundary", toolGate: true,
      held: [{ callId: "call-1", tool: "read", turnId: "turn-1", since: "2026-12-26T09:20:00Z" }],
    });
    for (const agentPause of [current, { ...current, by: "owner", pauseId: "assistant:old" }]) {
      const event = { correlation: { runtimeGeneration: 1 }, cutex: { method: AGENT_PAUSE_CHANGED, params: { agentPause } } } as unknown as EventEnvelope;
      expect(turnGateChange(event, row as never, "turn-1")).toEqual({ state: "held" });
      expect(agentPauseSource(parseAgentPause(event.cutex!.params.agentPause)!)).toBe("assistant");
    }
  });
});

describe("the tag through offline, online and resume", () => {
  it("offline: 已暂停 · 离线 with who and when; online: 已暂停 / 已暂停（回合被扣住）; resumed: nothing", async () => {
    localStorage.setItem("cutex-desktop.locale", "zh-CN");
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const render = () => act(async () => root.render(h(I18nProvider, null, h(AgentPauseTag, { hostId: "local", sessionId: "m" }), h(OfflinePauseNote, { hostId: "local", sessionId: "m" }))));
    try {
      seed(session("offline", pause()));
      await render();
      const tag = host.querySelector('[data-agent-pause="offline"]');
      expect(tag?.textContent).toBe("已暂停 · 离线");
      expect(tag?.getAttribute("data-tip")).toContain("上线后保持暂停");
      expect(tag?.getAttribute("data-tip")).toContain("Eva");
      expect(host.querySelector("[data-agent-pause-offline]")?.textContent).toContain("上线后保持暂停");
      // 启动运行时 clicked here, cutex not yet answered (still offline): 已暂停 · 启动中; cutex's own `starting` too.
      const end = beginRuntimeStart("local", "m");
      await render();
      expect(host.querySelector('[data-agent-pause="starting"]')?.textContent).toBe("已暂停 · 启动中");
      act(() => end());
      seed(session("starting", pause()));
      await render();
      expect(host.querySelector('[data-agent-pause="starting"]')?.textContent).toBe("已暂停 · 启动中");
      // The start failed (`error`): 已暂停, not 离线; the note still says it holds once online.
      seed(session("error", pause()));
      await render();
      expect(host.querySelector('[data-agent-pause="other"]')?.textContent).toBe("已暂停");
      expect(host.querySelector("[data-agent-pause-offline]")?.textContent).toContain("上线后保持暂停");
      // Came online: the pause took effect.
      seed(session("online", pause()));
      await render();
      expect(host.querySelector('[data-agent-pause="paused"]')?.textContent).toBe("已暂停");
      expect(host.querySelector("[data-agent-pause-offline]")).toBeNull();
      // Online with its open turn held at a tool call (cutex runtime.pausedAtTool).
      seed(session("online", pause({ held: [{ callId: "c", tool: "Bash", turnId: "t", since: "2026-12-26T09:21:00Z" }] }), { activeTurnId: "t", pausedAtTool: true }));
      await render();
      expect(host.querySelector('[data-agent-pause="atTool"]')?.textContent).toBe("已暂停（回合被扣住）");
      const assistantPause = pause({ by: "personalAssistant" });
      seed(session("offline", assistantPause));
      await render();
      expect(host.querySelector('[data-agent-pause="offline"]')?.getAttribute("data-tip")).toMatch(/助理.*Eva/);
      seed(session("online", assistantPause));
      await render();
      expect(host.querySelector('[data-agent-pause="paused"]')?.getAttribute("title")).toMatch(/由.*助理.*Eva.*暂停/);
      // An owner can resume via the same host action even while the sidebar still has a paused snapshot.
      await act(async () => { expect(await resumeAgent("local", "m")).toBe(true); });
      expect(fx.resume).toHaveBeenCalledExactlyOnceWith("m");
      expect(host.querySelector("[data-agent-pause]")).toBeNull();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("words beside the tag", () => {
  it("where ● 离线 is already shown the tag says 已暂停; the quota guard pause names it and when it resumes; maintenance its own line", async () => {
    localStorage.setItem("cutex-desktop.locale", "zh-CN");
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      seed(session("offline", pause()));
      await act(async () => root.render(h(I18nProvider, null, h(AgentPauseTag, { hostId: "local", sessionId: "m", runtimeShown: true }))));
      const tag = host.querySelector('[data-agent-pause="offline"]');
      expect(tag?.textContent).toBe("已暂停");
      expect(tag?.getAttribute("data-tip")).toContain("上线后保持暂停");
      seed(session("offline", pause({ by: "owner", byCutexSessionId: undefined, pauseId: "quota-guard:5h" })));
      await act(async () => root.render(h(I18nProvider, null, h(AgentPauseTag, { hostId: "local", sessionId: "m" }))));
      const tip = host.querySelector('[data-agent-pause="offline"]')?.getAttribute("data-tip") ?? "";
      expect(tip).toContain("额度守卫于");
      expect(tip).toContain("额度守卫暂停，窗口重置后恢复");
      expect(tip).not.toContain("你于");
      seed(session("offline", pause({ by: "owner", byCutexSessionId: undefined, pauseId: "maintenance:1" })));
      await act(async () => root.render(h(I18nProvider, null, h(AgentPauseTag, { hostId: "local", sessionId: "m" }))));
      expect(host.querySelector('[data-agent-pause="offline"]')?.getAttribute("data-tip")).toContain("维护期间暂停 · ");
      // Online, the owner's own pause says 你暂停了它; the quota guard's says when it resumes.
      seed(session("online", pause({ by: "owner", byCutexSessionId: undefined, pauseId: "quota-guard:5h" })));
      await act(async () => root.render(h(I18nProvider, null, h(AgentPauseTag, { hostId: "local", sessionId: "m" }))));
      const online = host.querySelector('[data-agent-pause="paused"]')?.getAttribute("title") ?? "";
      expect(online).toContain("额度守卫暂停，窗口重置后恢复");
      expect(online).not.toContain("你暂停了");
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });
});

describe("启动运行时 by hand", () => {
  it("still paused once online: says so with 继续 for the owner, which lifts the pause; never resumes by itself", async () => {
    seed(session("offline", pause()));
    await startRuntimeByHand("local", "m", async () => seed(session("online", pause())));
    expect(fx.notice).toHaveBeenCalledTimes(1);
    const [text, action] = fx.notice.mock.calls[0]!;
    expect(text).toBeTruthy();
    expect(fx.resume).not.toHaveBeenCalled();
    action.run();
    await vi.waitFor(() => expect(fx.resume).toHaveBeenCalledWith("m"));
  });

  it("nothing when no pause is left, or when the start did not bring it online; a failed start still throws", async () => {
    seed(session("offline", null));
    await startRuntimeByHand("local", "m", async () => seed(session("online", null)));
    seed(session("offline", pause()));
    await startRuntimeByHand("local", "m", async () => {});
    await expect(startRuntimeByHand("local", "m", async () => { throw new Error("start failed"); })).rejects.toThrow("start failed");
    expect(fx.notice).not.toHaveBeenCalled();
  });

  it("a connection that may not resume gets the line without 继续", async () => {
    const notify = vi.spyOn(useApp.getState(), "notify");
    seed(session("offline", pause()), ["agent-pause", "desktop:restricted"]);
    await startRuntimeByHand("local", "m", async () => seed(session("online", pause()), ["agent-pause", "desktop:restricted"]));
    expect(fx.notice).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(expect.any(String), "info", { hostId: "local", sessionId: "m" });
  });
});
