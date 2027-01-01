// @vitest-environment jsdom
// 运行 › of the project menu (lib/projectRunMenu, owner 2026-12-26): counts from the whole member list, 暂停成员 /
// 暂停全部 after the 回合 with 撤销, 中断并暂停… behind a confirmation that chooses the scope, the paused state with
// 恢复项目 for the pause the owner saw, and main's check that lets members / interrupt through.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => localStorage.setItem("cutex-desktop.locale", "zh-CN"));
const calls = vi.hoisted(() => ({
  control: { epoch: 4, phase: "running", pauseId: null, scope: "members", allowedActions: { pause: true, pauseAll: true, resume: false } } as Record<string, unknown>,
  writes: [] as { projectId: string; action: Record<string, unknown> }[],
  deferred: [] as { text: string; commit: () => unknown; cancelled?: () => void }[],
  confirm: { ok: true, check: false, asked: [] as { message: string; check?: { label: string; checked: boolean } }[] },
}));
const api = vi.hoisted(() => new Proxy({}, {
  get: (_t, key) => key === "then" ? undefined
    : key === "projectBatchRunControl" ? () => Promise.resolve(calls.control)
    : key === "projectBatchControl" ? (projectId: string, action: Record<string, unknown>) => { calls.writes.push({ projectId, action }); return Promise.resolve({ outcome: "settling" }); }
    : () => Promise.resolve(null),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s }));
vi.mock("../src/renderer/src/lib/undoToast", async (orig) => ({
  ...(await orig<typeof import("../src/renderer/src/lib/undoToast")>()),
  deferWithUndo: (text: string, commit: () => unknown, cancelled?: () => void) => calls.deferred.push({ text, commit, cancelled }),
}));
vi.mock("../src/renderer/src/lib/contextMenu", async (orig) => ({
  ...(await orig<typeof import("../src/renderer/src/lib/contextMenu")>()),
  confirmDialog: (message: string, _danger: boolean, _labels: unknown, check?: { label: string; checked: boolean }) => {
    calls.confirm.asked.push({ message, check: check && { ...check } });
    if (check) check.checked = calls.confirm.check;
    return Promise.resolve(calls.confirm.ok);
  },
}));
import { useApp } from "../src/renderer/src/store";
import { translate } from "../src/renderer/src/i18n";
import type { MenuAction, MenuEntry } from "../src/renderer/src/lib/contextMenu";
import { useRunControls } from "../src/renderer/src/lib/projectPause";
import { projectRunCounts, projectRunMenuItem } from "../src/renderer/src/lib/projectRunMenu";
import { buildSidebar } from "../src/renderer/src/lib/sidebar";
import { runControlRequest } from "../src/shared/projectBatchOutcome";

const t = (k: Parameters<typeof translate>[0], v?: Record<string, string | number>) => translate(k, v);
const reason = { kind: "project", projectId: "desktop", pauseId: "p-9", epoch: 5 };
const session = (id: string, status: "online" | "offline", turn: string | null, extra: Record<string, unknown> = {}) => ({
  cutexSessionId: id, displayName: id, lifecycle: "active", revision: 1,
  runtime: { status, activeTurnId: turn, runtimeGeneration: 1 }, ...extra,
});
const projects = { schema: "cutex/human-management-projects/v1", projects: [{ project_id: "desktop", director_cutex_session_id: "eva", authority_epoch: 1, project_revision: 1, presentation: { display_name: "cutex-desktop", badge_label: "D", color: "blue" } }], archived_projects: [] };
const ids = ["eva", "op", "run", "idle", "off"];
function seed(extra: Record<string, Record<string, unknown>> = {}, features = ["project-run-control-v1", "agent-pause"]) {
  const active = [
    session("eva", "online", "t1"), session("op", "online", null), session("run", "online", "t2"),
    session("idle", "online", null), session("off", "offline", null),
  ].map((s) => ({ ...s, ...(extra[s.cutexSessionId] ?? {}) }));
  useApp.setState({
    features: new Set(features),
    sidebar: { active, retired: [], hostRows: Object.fromEntries(ids.map((id) => [id, { projectId: "desktop" }])), projects, projectOperators: { desktop: ["op"] } } as never,
  });
}
const group = () => buildSidebar(useApp.getState().sidebar as never, { hostId: "local" }).groups.find((g) => g.kind === "project" && g.id === "desktop")!;
const rows = (item: MenuAction | null) => ((item?.submenu ?? []) as MenuEntry[]).filter(Boolean).map((e) => (e === "separator" ? "|" : (e as MenuAction)));
const labels = (item: MenuAction | null) => rows(item).map((e) => (e === "|" ? "|" : e.label));
const idle: MenuEntry[] = [{ label: "stopIdle", onSelect: () => {} }];
const menu = (o: { paused?: boolean; rotating?: boolean } = {}) => projectRunMenuItem({
  group: group(), hostId: "local", name: "cutex-desktop", rotating: !!o.rotating, idle, t,
  paused: o.paused ? { projectId: "desktop", pauseId: "p-9", epoch: 5, name: "cutex-desktop" } : null,
});
const row = (item: MenuAction | null, label: string) => rows(item).find((e): e is MenuAction => e !== "|" && e.label === label)!;

beforeEach(() => {
  localStorage.setItem("cutex-desktop.locale", "zh-CN");
  calls.control = { epoch: 4, phase: "running", pauseId: null, scope: "members", allowedActions: { pause: true, pauseAll: true, resume: false } };
  calls.writes = [];
  calls.deferred = [];
  calls.confirm = { ok: true, check: false, asked: [] };
  useRunControls.setState({ byKey: {} });
});
afterEach(() => useApp.setState({ features: new Set(), sidebar: null }));

describe("运行 ›", () => {
  it("counts members apart from the Director and operators, offline ones included", () => {
    seed();
    const counts = projectRunCounts(group());
    expect(counts.members.map((r) => r.id).sort()).toEqual(["idle", "off", "run"]);
    expect(counts.all).toHaveLength(5);
    expect(counts.leads).toBe(true);
  });

  it("running: 暂停成员 / 暂停全部 / 中断并暂停… then 下线 inside; hidden without run control or for a non-owner", () => {
    seed();
    const item = menu();
    expect(item!.label).toBe("运行");
    expect(labels(item)).toEqual(["暂停成员（3）", "暂停全部，包括主管（5）", "中断并暂停…", "|", "stopIdle"]);
    const members = row(item, "暂停成员（3）");
    expect(members.info).toContain("主管和副主管照常工作");
    expect(members.info).toContain("1 个正在运行，回合结束后暂停 · 1 个离线");
    seed({}, ["agent-pause"]);
    expect(menu()).toBeNull();
    // A restricted connection (not the owner) never gets it.
    seed({}, ["project-run-control-v1", "desktop:restricted"]);
    expect(menu()).toBeNull();
  });

  it("a turn held at a tool call (runtime.pausedAtTool) is not counted running, but 中断并暂停… still offers to interrupt it", () => {
    seed({
      eva: { runtime: { status: "online", activeTurnId: null, runtimeGeneration: 1 } },
      run: { runtime: { status: "online", activeTurnId: "t2", runtimeGeneration: 1, pausedAtTool: true }, agentPause: { cutexSessionId: "run", phase: "paused", by: "owner", requestedAt: "2026-12-26T01:00:00Z" } },
    });
    const item = menu();
    expect(row(item, "暂停成员（3）").info).not.toContain("个正在运行，回合结束后暂停");
    expect(row(item, "暂停成员（3）").info).toContain("1 个已单独暂停");
    expect(labels(item)).toContain("中断并暂停…");
    // While paused: 还有 N 个在运行 leaves out the held turn.
    seed({ run: { runtime: { status: "online", activeTurnId: "t2", runtimeGeneration: 1, pausedAtTool: true }, pauseReasons: [reason], pauseReasonsAvailable: true } });
    expect(labels(menu({ paused: true })).some((l) => typeof l === "string" && l.startsWith("还有"))).toBe(false);
  });

  it("no running turn: no 中断并暂停…; a project without Director and operators offers 暂停全部 alone", () => {
    seed({ eva: { runtime: { status: "online", activeTurnId: null, runtimeGeneration: 1 } }, run: { runtime: { status: "online", activeTurnId: null, runtimeGeneration: 1 } } });
    expect(labels(menu())).toEqual(["暂停成员（3）", "暂停全部，包括主管（5）", "|", "stopIdle"]);
    seed();
    useApp.setState({ sidebar: { ...(useApp.getState().sidebar as object), projects: { ...projects, projects: [{ ...projects.projects[0], director_cutex_session_id: null }] }, projectOperators: {} } as never });
    expect(labels(menu())).toEqual(["暂停全部（5）", "中断并暂停…", "|", "stopIdle"]);
  });

  it("暂停成员 waits for its toast, rereads the run control and sends one members pause after the 回合; 撤销 sends nothing", async () => {
    seed();
    row(menu(), "暂停成员（3）").onSelect!();
    expect(calls.deferred.map((d) => d.text)).toEqual([translate("undoToast.pauseAfterTurn")]);
    // While the toast is up the rows say why they wait.
    expect(row(menu(), "暂停全部，包括主管（5）")).toMatchObject({ disabled: true, title: translate("projectRun.pending") });
    calls.control = { ...calls.control, epoch: 6 };
    await act(async () => { await calls.deferred[0]!.commit(); });
    expect(calls.writes).toEqual([{ projectId: "desktop", action: expect.objectContaining({ kind: "pause", mode: "afterTurn", scope: "members", expectedEpoch: 6 }) }]);
    row(menu(), "暂停全部，包括主管（5）").onSelect!();
    calls.deferred[1]!.cancelled!();
    expect(calls.writes).toHaveLength(1);
    expect(row(menu(), "暂停全部，包括主管（5）").disabled).toBeFalsy();
  });

  it("a pause the run control already holds (another window) is not sent again", async () => {
    seed();
    calls.control = { ...calls.control, phase: "paused", pauseId: "p-x" };
    row(menu(), "暂停全部，包括主管（5）").onSelect!();
    await act(async () => { await calls.deferred[0]!.commit(); });
    expect(calls.writes).toEqual([]);
  });

  it("中断并暂停… confirms first and its box chooses members or everyone", async () => {
    seed();
    await act(async () => { await row(menu(), "中断并暂停…").onSelect!(); });
    expect(calls.confirm.asked[0]!.message).toContain("正在运行的回合（1 个）");
    expect(calls.confirm.asked[0]!.message).toContain("被中断的委托不会自动继续");
    expect(calls.confirm.asked[0]!.check).toMatchObject({ label: "也中断并暂停主管和副主管", checked: false });
    expect(calls.writes.at(-1)!.action).toMatchObject({ mode: "interrupt", scope: "members" });
    calls.confirm.check = true;
    await act(async () => { await row(menu(), "中断并暂停…").onSelect!(); });
    expect(calls.writes.at(-1)!.action).toMatchObject({ mode: "interrupt", scope: "all" });
    calls.confirm.ok = false;
    await act(async () => { await row(menu(), "中断并暂停…").onSelect!(); });
    expect(calls.writes).toHaveLength(2);
  });

  it("rotating the Director: the pauses are greyed with the reason", () => {
    seed();
    const item = menu({ rotating: true });
    expect(row(item, "暂停成员（3）")).toMatchObject({ disabled: true, title: translate("projectRun.rotating") });
    expect(row(item, "中断并暂停…").disabled).toBe(true);
  });

  it("paused: what is paused and by whom, 恢复项目 for the pause seen, and 暂停全部 waits for a resume when only members are paused", async () => {
    seed(Object.fromEntries(["run", "idle", "off"].map((id) => [id, { pauseReasons: [reason] }])));
    calls.control = { epoch: 5, phase: "pausing", pauseId: "p-9", scope: "members", requestedBy: { kind: "owner", hostId: null, sessionId: null, name: null, redacted: false }, allowedActions: { pause: false, pauseAll: false, resume: true } };
    menu({ paused: true });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const item = menu({ paused: true });
    expect(labels(item)).toEqual(["已暂停：成员（不含主管和副主管） · 你暂停的", "还有 1 个在运行，回合结束后暂停", "恢复项目", "暂停全部，包括主管（5）", "|", "stopIdle"]);
    expect(row(item, "暂停全部，包括主管（5）")).toMatchObject({ disabled: true, title: translate("projectRun.resumeFirst") });
    await act(async () => { await row(item, "恢复项目").onSelect!(); });
    expect(calls.writes).toEqual([{ projectId: "desktop", action: expect.objectContaining({ kind: "resume", pauseId: "p-9", expectedEpoch: 5 }) }]);
    // Another pause made since: that one is not lifted.
    calls.control = { ...calls.control, pauseId: "p-10" };
    await act(async () => { await row(item, "恢复项目").onSelect!(); });
    expect(calls.writes).toHaveLength(1);
  });

  it("main lets a members pause and an interrupt through, nothing else", () => {
    expect(runControlRequest("desktop", { kind: "pause", actionId: "a", expectedEpoch: 1, mode: "interrupt", scope: "members" })).toMatchObject({ body: { mode: "interrupt", scope: "members" } });
    expect(() => runControlRequest("desktop", { kind: "pause", actionId: "a", expectedEpoch: 1, mode: "interrupt", scope: "director" })).toThrow();
  });
});
