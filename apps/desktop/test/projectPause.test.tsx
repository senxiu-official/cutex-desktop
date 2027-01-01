// @vitest-environment jsdom
// A project pause on a member (shared/projectPause, lib/projectPause, components/ProjectPauseParts): the row tag says
// 项目已暂停 (who paused it in the tooltip, from the run control); 恢复项目 resumes the project's run control; the queue's
// and the delegations' resume say 「项目已暂停」 instead of doing nothing; the member's menu offers 恢复项目.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const calls = vi.hoisted(() => ({
  control: { epoch: 2, phase: "paused", pauseId: "p-2", allowedActions: { pause: false, pauseAll: false, resume: true } } as Record<string, unknown>,
  writes: [] as unknown[],
}));
const api = vi.hoisted(() => new Proxy({}, {
  get: (_t, key) => key === "then" ? undefined
    : key === "projectBatchRunControl" ? () => Promise.resolve(calls.control)
    : key === "projectBatchControl" ? (projectId: string, action: unknown) => { calls.writes.push({ projectId, action }); return Promise.resolve({ outcome: "done" }); }
    : () => Promise.resolve(null),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
import { useApp } from "../src/renderer/src/store";
import { noteAgentPause, useAgentPauses } from "../src/renderer/src/lib/agentPause";
import { I18nProvider, loadLocale, requestLocale } from "../src/renderer/src/i18n";
import { projectPauseReasons, turnRunning } from "../src/shared/projectPause";
import { pausedProjectOf, pauserOf, projectPauseBlock, projectPauseOf, useRunControls } from "../src/renderer/src/lib/projectPause";
import { ProjectPausedHeader, ProjectPausedMark, ProjectPausedSection, ProjectPauseTag } from "../src/renderer/src/components/ProjectPauseParts";
import { SidebarPauseTag } from "../src/renderer/src/components/SidebarPauseTag";
import { AgentPauseTag } from "../src/renderer/src/components/AgentPauseParts";
import { agentLifecycleEntries, agentPauseItem } from "../src/renderer/src/lib/menus";
import { normalizeEntries } from "../src/renderer/src/lib/contextMenu";
import { viewKey } from "../src/renderer/src/lib/viewKey";
import { translate } from "../src/renderer/src/i18n";
import { DeliveryStatus } from "../src/renderer/src/components/DeliveryStatus";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const reason = { kind: "project", projectId: "desktop", pauseId: "p-2", epoch: 2 };
const session = (id: string, turn: string | null, extra: Record<string, unknown> = {}) => ({
  cutexSessionId: id, displayName: id, lifecycle: "active", revision: 1,
  runtime: { status: "online", activeTurnId: turn, runtimeGeneration: 1 }, pauseReasons: [reason], ...extra,
});
const projects = { schema: "cutex/human-management-projects/v1", projects: [{ project_id: "desktop", presentation: { display_name: "cutex-desktop" } }], archived_projects: [] };
function seed(active: unknown[], features: string[] = ["project-run-control-v1", "asks-pause-v2"]) {
  useApp.setState({ features: new Set(features), sidebar: { active, retired: [], hostRows: {}, projects } as never });
}
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  calls.control = { epoch: 2, phase: "paused", pauseId: "p-2", allowedActions: { pause: false, pauseAll: false, resume: true } };
  calls.writes = [];
  useAgentPauses.setState({ byKey: {} });
  useRunControls.setState({ byKey: {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useApp.setState({ features: new Set(), sidebar: null });
});
const render = (node: React.ReactNode) => act(async () => root.render(h(I18nProvider, null, node)));

it("reads cutex's project pause reasons and the running turn", async () => {
  expect(projectPauseReasons({ pauseReasons: [{ kind: "agent", phase: "paused" }, reason, { kind: "project", projectId: 3 }, { kind: "asks" }] })).toEqual([{ projectId: "desktop", pauseId: "p-2", epoch: 2 }]);
  expect(projectPauseReasons({ pauseReasons: [{ kind: "project", projectId: "x", pauseId: "y", epoch: -1 }] })).toEqual([{ projectId: "x", pauseId: "y", epoch: 0 }]);
  expect(projectPauseReasons({})).toEqual([]);
  expect(projectPauseReasons(null)).toEqual([]);
  expect(turnRunning({ runtime: { status: "online", activeTurnId: "t" } })).toBe(true);
  expect(turnRunning({ runtime: { status: "offline", activeTurnId: "t" } })).toBe(false);
  expect(turnRunning({ runtime: { status: "online", activeTurnId: null } })).toBe(false);
  seed([session("a", "t", { pauseReasons: [reason, { ...reason, projectId: "other" }] }), session("b", null, { pauseReasons: [] })]);
  expect(projectPauseOf(useApp.getState(), "local", "a")).toMatchObject({ projectId: "desktop", name: "cutex-desktop", pausing: true, more: 1 });
  expect(projectPauseOf(useApp.getState(), "local", "b")).toBeNull();
  await render(null);
  expect(projectPauseBlock(useApp.getState(), "local", "a")).toBe("项目「cutex-desktop」已暂停：恢复项目后才会继续");
});

it("the tag says 项目已暂停 whether or not the turn still runs, and the agent's own 已暂停 yields to it (owner 2026-12-02)", async () => {
  seed([session("run", "t"), session("idle", null), session("own", null, { agentPause: { cutexSessionId: "own", phase: "paused", by: "owner", requestedAt: "2026-11-29T00:00:00Z" } })]);
  useApp.setState({ features: new Set(["project-run-control-v1", "agent-pause"]) });
  await render([h(ProjectPauseTag, { key: 1, hostId: "local", sessionId: "run" }), h(ProjectPauseTag, { key: 2, hostId: "local", sessionId: "idle" })]);
  const tags = [...host.querySelectorAll("[data-project-pause]")];
  expect(tags.map((t) => [t.getAttribute("data-project-pause"), t.textContent])).toEqual([["pausing", "项目已暂停"], ["paused", "项目已暂停"]]);
  expect(tags[0]!.getAttribute("data-tip")).toContain("整个项目「cutex-desktop」已暂停");
  expect(tags[0]!.getAttribute("data-tip")).toContain("这个回合做完后才算暂停");
  // The agent's own pause too: one tag, 项目已暂停, which says that pause as well; 继续 on it changes no tag.
  await render([h(AgentPauseTag, { key: 1, hostId: "local", sessionId: "own" }), h(ProjectPauseTag, { key: 2, hostId: "local", sessionId: "own" })]);
  expect(host.querySelector("[data-agent-pause]")).toBeNull();
  expect(host.querySelector("[data-project-pause]")!.textContent).toBe("项目已暂停");
  expect(host.querySelector("[data-project-pause]")!.getAttribute("data-tip")).toContain("你也单独暂停了这个");
});

it("names who paused the project from the run control: the Director by name, the owner as 你, a redacted Director by role", async () => {
  expect(pauserOf({ requestedBy: null })).toBeNull();
  expect(pauserOf({ requestedBy: { kind: "owner", hostId: null, sessionId: null, name: null, redacted: false } })).toEqual({ kind: "owner" });
  expect(pauserOf({ requestedBy: { kind: "agent", hostId: "h", sessionId: "eva", name: "Eva", redacted: false } })).toEqual({ kind: "director", name: "Eva" });
  expect(pauserOf({ requestedBy: { kind: "agent", hostId: "h", sessionId: "eva", name: null, redacted: false } }, (id) => (id === "eva" ? "Eva (sidebar)" : null))).toEqual({ kind: "director", name: "Eva (sidebar)" });
  expect(pauserOf({ requestedBy: { kind: "agent", hostId: null, sessionId: null, name: null, redacted: true } })).toEqual({ kind: "director", name: null });
  calls.control = { ...calls.control, requestedBy: { kind: "agent", hostId: "local", sessionId: "eva", name: "Eva", redacted: false } };
  seed([session("idle", null)]);
  await render([h(ProjectPauseTag, { key: 1, hostId: "local", sessionId: "idle" }), h(ProjectPausedSection, { key: 2, hostId: "local", sessionId: "idle" })]);
  const tag = host.querySelector("[data-project-pause]")!;
  expect(tag.getAttribute("data-project-pause-by")).toBe("director");
  expect(tag.getAttribute("data-tip")!.split("\n")[0]).toBe(translate("projectPause.who.director", { project: "cutex-desktop", name: "Eva" }));
  expect(tag.getAttribute("data-tip")).toContain(" Eva 暂停了整个项目「cutex-desktop」");
  useRunControls.setState({ byKey: {} });
  calls.control = { ...calls.control, requestedBy: { kind: "owner", hostId: null, sessionId: null, name: null, redacted: false } };
  seed([session("idle2", null)]);
  await render(h(ProjectPauseTag, { hostId: "local", sessionId: "idle2" }));
  expect(host.querySelector("[data-project-pause]")!.getAttribute("data-tip")).toContain("你暂停了整个项目「cutex-desktop」");
});

it("the project header and 项目视图 show the project paused, from its members' reasons", async () => {
  calls.control = { ...calls.control, requestedBy: { kind: "owner", hostId: null, sessionId: null, name: null, redacted: false } };
  seed([session("a", null), session("b", null, { pauseReasons: [] })]);
  expect(pausedProjectOf(useApp.getState(), "local", "desktop")).toEqual({ projectId: "desktop", pauseId: "p-2", epoch: 2, name: "cutex-desktop" });
  expect(pausedProjectOf(useApp.getState(), "local", "other")).toBeNull();
  await render([h(ProjectPausedMark, { key: 1, hostId: "local", projectId: "desktop" }), h(ProjectPausedMark, { key: 2, hostId: "local", projectId: "other" }), h(ProjectPausedHeader, { key: 3, hostId: "local", projectId: "desktop" })]);
  const marks = host.querySelectorAll("[data-project-paused-mark]");
  expect(marks).toHaveLength(1);
  expect(marks[0]!.getAttribute("aria-label")).toBe("已暂停");
  expect(marks[0]!.getAttribute("data-tip")).toContain("你暂停了整个项目「cutex-desktop」");
  const header = host.querySelector('[data-testid="project-view-paused"]')!;
  expect(header.textContent).toContain("你暂停了整个项目「cutex-desktop」");
  expect(header.querySelector('[data-testid="project-resume"]')!.textContent).toContain("恢复项目");
});

it("a member's 继续 under a project pause is 恢复项目 in its menu, never a resume that bounces back", async () => {
  seed([session("own", null, { agentPause: { cutexSessionId: "own", phase: "paused", by: "owner", requestedAt: "2026-11-29T00:00:00Z" } }), session("free", null, { pauseReasons: [] })]);
  useApp.setState({ features: new Set(["project-run-control-v1", "agent-pause"]) });
  await render(null);
  const t = (k: Parameters<typeof translate>[0], v?: Record<string, string | number>) => translate(k, v);
  const item = agentPauseItem("local", "own", t);
  expect(item.label).toBe("恢复项目「cutex-desktop」");
  expect(item.armed).toBe("再左键点击一次恢复项目「cutex-desktop」");
  await act(async () => item.onSelect());
  expect(calls.writes).toEqual([{ projectId: "desktop", action: expect.objectContaining({ kind: "resume", pauseId: "p-2", expectedEpoch: 2 }) }]);
  // Without a project pause the row stays 暂停 / 继续 the agent.
  expect(agentPauseItem("local", "free", t).label).toBe(translate("agentPause.pause"));
});

it("恢复项目 takes one click (owner 2026-12-05) and resumes the run control's current pause", async () => {
  seed([session("idle", null)]);
  await render(h(ProjectPausedSection, { hostId: "local", sessionId: "idle" }));
  const section = host.querySelector('[data-testid="project-paused"]')!;
  expect(section.textContent).toContain("项目「cutex-desktop」已暂停 · 消息和委托排队等待");
  const button = () => host.querySelector<HTMLButtonElement>('[data-testid="project-resume"]')!;
  expect(button().textContent).toContain("恢复项目");
  await act(async () => button().click());
  expect(calls.writes).toHaveLength(1);
  expect(calls.writes[0]).toMatchObject({ projectId: "desktop", action: { kind: "resume", pauseId: "p-2", expectedEpoch: 2 } });
});

it("when the owner cannot resume the project here the button is disabled and says why", async () => {
  calls.control = { ...calls.control, allowedActions: { pause: false, pauseAll: false, resume: false } };
  seed([session("idle", null)]);
  await render(h(ProjectPausedSection, { hostId: "local", sessionId: "idle" }));
  const button = host.querySelector<HTMLButtonElement>('[data-testid="project-resume"]')!;
  expect(button.disabled).toBe(true);
  expect(button.getAttribute("data-tip")).toBe("项目「cutex-desktop」已暂停，这里不能恢复");
  // Without the run control on the host, the same.
  seed([session("idle", null)], []);
  await render(h(ProjectPausedSection, { hostId: "local", sessionId: "idle2" }));
  await render(h(ProjectPausedSection, { hostId: "local", sessionId: "idle" }));
  expect(host.querySelector<HTMLButtonElement>('[data-testid="project-resume"]')!.disabled).toBe(true);
});

it("the queue's 继续发送 is disabled and the delegations' resume refuses with 「项目已暂停」", async () => {
  seed([session("idle", null)]);
  const delivery = { state: "held", reason: "paused", turn: null, lease: null, runtimeConnected: true, runtimeGeneration: 1, heldCount: 2, heldUntil: null, stateRevision: 1, observedAt: "2026-11-29T00:00:00Z" };
  await render(h(DeliveryStatus, { delivery: delivery as never, sessionId: "idle", hostId: "local" }));
  const resume = [...host.querySelectorAll("button")].find((b) => b.textContent === "继续发送")!;
  expect(resume.disabled).toBe(true);
  expect(resume.getAttribute("data-tip")).toBe("项目「cutex-desktop」已暂停：恢复项目后才会继续");
  await expect(useApp.getState().resumeAsks("idle", "local")).rejects.toThrow("项目「cutex-desktop」已暂停：恢复项目后才会继续");
});

it("English", async () => {
  seed([session("run", "t")]);
  await render(null);
  await act(async () => { requestLocale("en"); await loadLocale("en"); });
  try {
    seed([session("run", "t")]);
    await render([h(ProjectPauseTag, { key: 1, hostId: "local", sessionId: "run" }), h(ProjectPausedSection, { key: 2, hostId: "local", sessionId: "run" })]);
    expect(host.querySelector("[data-project-pause]")!.textContent).toBe("Project paused");
    expect(host.querySelector('[data-testid="project-paused"]')!.textContent).toContain("Project “cutex-desktop” pausing · takes effect after this turn");
    expect(host.querySelector('[data-testid="project-resume"]')!.textContent).toContain("Resume project");
  } finally {
    await act(async () => requestLocale("zh-CN"));
  }
});
describe("sidebar pause layers", () => {
  const asks = { kind: "asks", since: "2026-12-26T11:00:00Z" };
  const owner = { cutexSessionId: "m", phase: "paused", requestedAt: asks.since, by: "owner" };
  const show = async (row: ReturnType<typeof session>, corner = false) => {
    act(() => seed([row], ["agent-pause", "asks-pause-v2"]));
    await render(h(SidebarPauseTag, { hostId: "local", session: row as never, corner }));
  };
  const mark = () => host.querySelector("[data-sidebar-pause]");
  const tip = () => mark()?.getAttribute("data-tip") ?? mark()?.getAttribute("title") ?? "";

  it("marks an online asks-only agent without an open conversation, then clears on the next snapshot", async () => {
    const row = session("m", null, { pauseReasons: [asks] });
    await show(row);
    expect(mark()?.textContent).toContain("新委托已暂停");
    expect(tip().match(/新委托已暂停/g)).toHaveLength(1);
    expect(tip()).not.toContain("新委托接收已暂停");
    expect(tip()).toContain("放行新委托");
    expect(tip()).not.toContain("你暂停");
    await show(row, true);
    expect(mark()?.getAttribute("aria-label")).toContain("放行新委托");
    await show(session("m", null, { pauseReasons: [] }));
    expect(mark()).toBeNull();
    await show(session("m", null, { pauseReasons: [null, {}, { kind: "unrelated" }] }));
    expect(mark()).toBeNull();
  });

  it("keeps a single mark and lists all project, maintenance and delegation holds and their releases", async () => {
    const row = session("m", "turn", { pauseReasons: [reason, { ...reason, projectId: "other", pauseId: "other" }, { kind: "agent" }, asks],
      agentPause: { ...owner, pauseId: "maintenance:release" } });
    await show(row);
    expect(host.querySelectorAll("[data-sidebar-pause]")).toHaveLength(1);
    for (const text of ["cutex-desktop", "other", "恢复项目", "维护期间暂停", "暂时无法确认维护状态", "放行新委托"]) expect(tip()).toContain(text);
    expect(tip()).not.toContain("你于");
    await act(async () => noteAgentPause("local", "m", null));
    expect(tip()).not.toContain("维护期间暂停");
    expect(tip()).toContain("放行新委托");
    expect(tip()).toContain("恢复项目");
  });

  it.each([
    ["ownerPause", "恢复接收委托"],
    ["ownerStop", "继续发送"],
    ["runtimeGate", "恢复输入"],
  ])("blocks only release actions for %s until the project resumes", async (origin, label) => {
    const row = session("m", null, { pauseReasons: [reason, { ...asks, origin }] });
    await show(row);
    expect(tip()).toMatch(/恢复项目后，若仍暂停/);
    expect(tip()).toContain("「" + label + "」");
    const menu = () => normalizeEntries(agentLifecycleEntries(row as never, translate, "local", { load: false }).pause);
    const setPause = (asksPaused: unknown) => useApp.setState({ sessions: { [viewKey("local", "m")]: { asksPaused } as never } });
    try {
      setPause({ ...asks, origin, stopHold: origin === "ownerStop" });
      expect(menu()).toContainEqual(expect.objectContaining({ label, disabled: true, title: projectPauseBlock(useApp.getState(), "local", "m") }));
      setPause(null);
      expect(menu()).toContainEqual(expect.objectContaining({ label: "暂停接收委托", disabled: false }));
      setPause({ ...asks, origin });
      await show(session("m", null, { pauseReasons: [{ ...asks, origin }] }));
      expect(menu()).toContainEqual(expect.objectContaining({ label, disabled: false }));
      expect(tip()).not.toContain("恢复项目后");
    } finally {
      useApp.setState({ sessions: {} });
    }
  });

  it("names maintenance even when the compatibility projection has an opaque id and says owner", async () => {
    await show(session("m", null, { agentPause: { ...owner, pauseId: "maint" },
      pauseReasons: [{ kind: "maintenance", source: "maintenance", pauseId: "maint" }] }));
    expect(tip().match(/维护期间暂停/g)).toHaveLength(1);
    expect(tip()).not.toContain("你于");
    expect(tip()).not.toContain("继续智能体");
  });

  it("never treats an agent reason as an inactive maintenance signal, including a matching projection", async () => {
    const agent = { kind: "agent", source: "maintenance", pauseId: "opaque", maintenanceActive: false };
    for (const agentPause of [undefined, { ...owner, pauseId: agent.pauseId }]) {
      await show(session("m", null, { agentPause, pauseReasons: [agent] }));
      expect(mark()?.getAttribute("data-tag")).toBe("attention");
      expect(tip()).not.toContain("遗留");
      expect(tip()).toContain("维护期间暂停");
      expect(tip()).toContain("暂时无法确认维护状态");
    }
    await show(session("m", null, { agentPause: { ...owner, pauseId: agent.pauseId },
      pauseReasons: [agent, { ...agent, kind: "maintenance", maintenanceActive: true }] }));
    expect(mark()?.getAttribute("data-tag")).toBe("attention");
    expect(tip()).toContain("由维护流程在维护结束时放行");
  });

  it("highlights a leftover only for an explicit inactive maintenance signal and keeps other holds", async () => {
    const maintenance = { kind: "maintenance", source: "maintenance", pauseId: "maintenance:kit" };
    for (const active of [false, true, undefined, "false", null]) {
      await show(session("m", null, { agentPause: { ...owner, pauseId: maintenance.pauseId },
        pauseReasons: [{ ...maintenance, maintenanceActive: active }, reason, asks] }));
      expect(mark()?.getAttribute("data-tag")).toBe(active === false ? "danger" : "attention");
      expect(tip()).toContain("放行新委托");
      expect(tip()).toContain("恢复项目");
      if (active === false) {
        expect(mark()?.textContent).toContain("上次升级遗留的暂停");
        expect(tip()).toContain("请联系主管或重新运行升级套件的释放命令");
        expect(tip()).toContain("维护期间暂停 · ");
        expect(tip()).not.toContain("你于");
        expect(tip()).not.toContain("维护结束时放行");
        await act(async () => noteAgentPause("local", "m", null));
        expect(tip()).not.toContain("遗留");
        expect(tip()).toContain("放行新委托");
      } else {
        expect(tip()).not.toContain("遗留");
        expect(tip()).toContain(active === true ? "由维护流程在维护结束时放行" : "暂时无法确认维护状态");
      }
    }
    await show(session("m", null, { pauseReasons: [{ ...maintenance, maintenanceActive: false, since: asks.since }] }), true);
    expect(mark()?.className).toContain("text-danger-text");
    expect(tip()).toContain("维护期间暂停 · ");
    expect(tip()).toContain("上次升级遗留的暂停");
    await show(session("m", null, { pauseReasons: [asks] }));
    expect(mark()?.getAttribute("data-tag")).toBe("attention");
  });

  it("keeps the full tool hold alongside an asks pause even without runtime.pausedAtTool", async () => {
    const held = ["Bash", "Read"].map((tool) => ({ tool, callId: tool, since: asks.since }));
    await show(session("m", "turn", { agentPause: { ...owner, held }, pauseReasons: [asks] }));
    for (const text of ["停在 Bash 之前", "2 个调用", "开始等待", "放行新委托"]) expect(tip()).toContain(text);
  });

  it("reads the agent hold from either projection and lets a newer resume override its old reason", async () => {
    await show(session("m", null, { agentPause: owner, pauseReasons: undefined }));
    expect(tip()).toContain("你于");
    await show(session("m", null, { pauseReasons: [{ kind: "agent", phase: "paused" }] }));
    expect(tip()).toContain("继续");
    expect(tip()).not.toContain("你于");
    await act(async () => noteAgentPause("local", "m", null));
    expect(mark()).toBeNull();
  });

  it.each([
    ["ownerPause", "你暂停了新委托", "恢复接收委托"],
    ["ownerStop", "中断", "继续发送"],
    ["runtimeGate", "输入", "恢复输入"],
  ])("uses the release for %s from the session without reading the queue", async (origin, source, action) => {
    await show(session("m", null, { pauseReasons: [{ ...asks, origin, source: "asks" }] }));
    expect(tip()).toContain(source);
    expect(tip()).toContain("智能体菜单");
    expect(tip()).not.toContain("输入区上方");
    expect(tip()).toContain("「" + action + "」");
    if (origin !== "ownerPause") expect(tip()).not.toContain("放行新委托");
    if (origin === "ownerStop") expect(tip().match(/新委托已随中断暂停/g)).toHaveLength(1);
    if (origin === "runtimeGate") {
      expect(mark()?.textContent).toBe("输入已暂停");
      expect(tip().match(/输入已暂停/g)).toHaveLength(1);
      expect(tip()).toContain("上一回合的工具操作结果未确认");
    }
  });

  it("keeps independent maintenance and agent reasons, deduplicates the detailed projection", async () => {
    const maintenance = { kind: "maintenance", source: "maintenance", pauseId: "maint" };
    const director = { kind: "agent", source: "director", pauseId: "single" };
    await show(session("m", null, { pauseReasons: [maintenance, director] }));
    expect(tip()).toContain("主管");
    expect(tip()).toContain("维护");
    await show(session("m", null, { pauseReasons: [maintenance, { ...director, source: "owner" }],
      agentPause: { ...owner, pauseId: "single" } }));
    expect(tip().match(/继续智能体/g)).toHaveLength(1);
    await act(async () => noteAgentPause("local", "m", null));
    expect(tip()).toContain("维护");
    expect(tip()).not.toContain("你于");
    await show(session("m", null, { pauseReasons: [maintenance] }));
    expect(tip()).toContain("维护");
  });

  it("describes a standalone delegation hold in English", async () => {
    await act(async () => { requestLocale("en"); await loadLocale("en"); });
    try {
      await show(session("m", null, { pauseReasons: [asks] }));
      expect(tip()).toContain("New delegations paused");
      expect(tip()).toContain("composer");
    } finally {
      await act(async () => requestLocale("zh-CN"));
    }
  });
});
