// @vitest-environment jsdom
// `director` as a tool target (owner 2026-12-13: 「给 [Di] director 设闹钟」): alarm_set / agent_tell / agent_delegate to the
// keyword, or a projectDirector targetRef, show the project's current Director (avatar and name) when the sidebar knows
// it, else 「本项目主管」 — never the keyword as an agent with an initials tile. Same for a personal assistant's chat line
// and the 闹钟 list (cutex's alarm view says targetName "Director" and an all-zero placeholder until it resolves).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, m) => (m === "then" ? undefined : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/i18n", async (original) => {
  const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
  const cat = zhCN as Record<string, string>;
  const t = (key: string, vars?: Record<string, unknown>) => Object.entries(vars ?? {}).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), cat[key] ?? key).replace(/\{\{agents?\}\}/g, "智能体").replace(/\{\{director\}\}/g, "主管");
  return { ...(await original<object>()), useI18n: () => ({ t, locale: "zh-CN" }) };
});
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map(), usePlacement: () => () => "default" }));

import type { RawItem } from "../src/renderer/src/lib/timeline";
import { taskToolRow } from "../src/renderer/src/lib/taskRows";
import { callText, stepAction } from "../src/renderer/src/lib/paChat";
import type { StepEntry } from "../src/renderer/src/lib/workGroups";
import { DIRECTOR_ALARM_PLACEHOLDER, directorSessionOf, directorTargetOf, isDirectorKeyword } from "../src/renderer/src/lib/directorTarget";
import { alarmParties } from "../src/renderer/src/modules/alarms/model";
import type { AlarmView } from "../src/shared/alarms";
import type { SidebarSnapshot } from "../src/shared/ipc";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";

const { useApp } = await import("../src/renderer/src/store");
const { TaskToolRow } = await import("../src/renderer/src/components/TaskRows");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cutex = (id: string, tool: string, args: Record<string, unknown> = {}, result: unknown = { ok: true }): RawItem =>
  ({ type: "mcpToolCall", id, server: "cutex", tool, arguments: args, status: "completed", result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: null } }) as RawItem;
const t = (key: string, vars?: Record<string, string | number>) => {
  let s = (zhCN as Record<string, string>)[key] ?? key;
  for (const [k, v] of Object.entries(vars ?? {})) s = s.replace(`{${k}}`, String(v));
  return s.replace(/\{\{agents?\}\}/g, "智能体").replace(/\{\{director\}\}/g, "主管");
};
const SELF = "cutex.self-0000-0000-0000-000000000001";
const DIRECTOR = "cutex.dire-0000-0000-0000-000000000002";
const snapshot = (director: string | null): SidebarSnapshot => ({
  active: [
    { cutexSessionId: SELF, displayName: "worker", createdAt: "2026-12-01T00:00:00Z" },
    { cutexSessionId: DIRECTOR, displayName: "Alice", createdAt: "2026-12-02T00:00:00Z" },
  ],
  retired: [],
  hostRows: { [SELF]: { projectId: "proj" }, [DIRECTOR]: { projectId: "proj" } },
  projects: { schema: "test", projects: [{ project_id: "proj", director_cutex_session_id: director }] },
}) as unknown as SidebarSnapshot;

describe("the keyword and the targetRef", () => {
  it("knows `director` (any case) and a projectDirector targetRef, nothing else", () => {
    expect(isDirectorKeyword("director")).toBe(true);
    expect(isDirectorKeyword(" Director ")).toBe(true);
    expect(isDirectorKeyword("director@remote")).toBe(false);
    expect(isDirectorKeyword("directors")).toBe(false);
    expect(directorTargetOf("Mika", {}, null)).toBeNull();
    expect(directorTargetOf("director", {}, null)).toEqual({ projectId: null });
    expect(directorTargetOf(undefined, { targetRef: { kind: "projectDirector", projectId: "proj" } }, null)).toEqual({ projectId: "proj" });
    expect(directorTargetOf("director", {}, { targetRef: { kind: "projectDirector", projectId: "from-receipt" } })).toEqual({ projectId: "from-receipt" });
  });

  it("finds the project's current Director: the named project, else the caller's", () => {
    expect(directorSessionOf(snapshot(DIRECTOR), { projectId: "proj" }, null)).toBe(DIRECTOR);
    expect(directorSessionOf(snapshot(DIRECTOR), { projectId: null }, SELF)).toBe(DIRECTOR);
    expect(directorSessionOf(snapshot(DIRECTOR), { projectId: "other" }, SELF)).toBeNull();
    expect(directorSessionOf(snapshot(null), { projectId: "proj" }, null)).toBeNull();
    expect(directorSessionOf(null, { projectId: "proj" }, null)).toBeNull();
  });
});

describe("task rows", () => {
  it("alarm_set to director: a Director marker, not an agent named director", () => {
    const row = taskToolRow(cutex("a1", "alarm_set", { to: "director", at: "2026-12-13T09:00:00Z", message: "看构建" }, { ok: true, to: "director", targetRef: { kind: "projectDirector", projectId: "proj" }, resolvedTarget: null }))!;
    expect(row).toMatchObject({ verb: "alarmSet", counterpartId: null, counterpartName: null, director: { projectId: "proj" } });
  });

  it("agent_tell / agent_delegate to director name the agent cutex says it went to", () => {
    const tell = taskToolRow(cutex("t1", "agent_tell", { to: "director", text: "进度" }, { ok: true, to: DIRECTOR, name: "Alice" }))!;
    expect(tell).toMatchObject({ verb: "tell", counterpartId: DIRECTOR, counterpartName: null });
    expect(tell.director).toBeUndefined();
    const ref = taskToolRow(cutex("t2", "agent_tell", { targetRef: { kind: "projectDirector", projectId: "proj" }, text: "进度" }, { ok: false, code: "targetUnavailable" }))!;
    expect(ref).toMatchObject({ counterpartId: null, counterpartName: null, director: { projectId: "proj" } });
    // A receipt that names the agent but not its id (an older cutex): that name, not the role.
    expect(taskToolRow(cutex("t3", "agent_tell", { to: "director", text: "进度" }, { ok: true, to: "director", name: "Alice" }))).toMatchObject({ counterpartId: null, counterpartName: "Alice" });
    expect(taskToolRow(cutex("t4", "agent_tell", { to: "director", text: "进度" }, { ok: true, to: "director", name: "director" }))).toMatchObject({ counterpartName: null, director: { projectId: null } });
    const delegate = taskToolRow(cutex("d1", "agent_delegate", { target: "director", title: "复审", text: "看一下" }, { ok: true, delegation: "delegation-abc123", target_id: DIRECTOR, target: "Alice" }))!;
    expect(delegate).toMatchObject({ verb: "delegate", counterpartId: DIRECTOR, counterpartName: null });
    const pending = taskToolRow(cutex("d2", "agent_delegate", { target: "director", title: "复审" }, { ok: false, code: "approval_required" }))!;
    expect(pending).toMatchObject({ counterpartId: null, counterpartName: null, director: { projectId: null } });
  });

  it("a personal assistant's chat line says 「本项目主管」", () => {
    // alarm_set / agent_tell have their own chat words there (paChat CUTEX_ACTIONS); agent_delegate says the row's words.
    const item = cutex("d3", "agent_delegate", { target: "director", title: "复审" }, { ok: false, code: "approval_required" });
    const a = stepAction({ kind: "tool", id: item.id, turnId: "t", item } as StepEntry);
    expect(callText(a.call!, t)).toBe("委托 本项目主管");
  });

  it("has zh-CN and en words", () => {
    expect((zhCN as Record<string, string>)["taskrow.projectDirector"]).toBe("本项目{{director}}");
    expect((en as Record<string, string>)["taskrow.projectDirector"]).toBe("this project's {{director}}");
  });
});

describe("the drawn row", () => {
  let root: Root;
  let node: HTMLElement;
  beforeEach(() => { node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });
  const item = cutex("a3", "alarm_set", { to: "director", at: "2026-12-13T09:00:00Z", message: "看构建" }, { ok: true, to: "director", targetRef: { kind: "projectDirector", projectId: "proj" } });

  const drawn = async (row: RawItem) => { await act(async () => root.render(h(TaskToolRow, { item: row, task: taskToolRow(row)! }))); return node.textContent ?? ""; };

  it("says the role 「本项目主管」 even when the sidebar knows today's Director, with no initials tile", async () => {
    useApp.setState({ sidebar: snapshot(DIRECTOR), selectedId: SELF } as never);
    const text = await drawn(item);
    expect(node.querySelector("[data-task-director]")?.textContent).toBe("本项目主管");
    expect(text).toContain("给本项目主管设闹钟");
    expect(text).not.toContain("Alice");
    expect(text).not.toMatch(/director/);
    expect(text).not.toContain("Di");
  });

  it("a history row does not change when the Director changes (review 7dca2508 P2-1)", async () => {
    useApp.setState({ sidebar: snapshot(DIRECTOR), selectedId: SELF } as never);
    const before = await drawn(item);
    useApp.setState({ sidebar: snapshot("cutex.newd-0000-0000-0000-000000000003"), selectedId: SELF } as never);
    expect(await drawn(item)).toBe(before);
    useApp.setState({ sidebar: snapshot(null), selectedId: SELF } as never);
    expect(await drawn(item)).toBe(before);
  });

  it("「设闹钟」 for the caller only when the receipt says it went to the caller, not because the caller is today's Director", async () => {
    useApp.setState({ sidebar: snapshot(SELF), selectedId: SELF } as never);
    await drawn(item);
    expect(node.querySelector("[data-task-director]")?.textContent).toBe("本项目主管");
    const delivered = cutex("a4", "alarm_set", { to: "director", message: "看构建" }, { ok: true, to: "director", targetRef: { kind: "projectDirector", projectId: "proj" }, resolvedTarget: SELF });
    await drawn(delivered);
    expect(node.querySelector("[data-task-director]")).toBeNull();
    expect(node.querySelector("[data-task-who]")).toBeNull();
  });

  it("a receipt that names the agent shows that agent, whoever is Director now", async () => {
    useApp.setState({ sidebar: snapshot(SELF), selectedId: SELF } as never);
    await drawn(cutex("t5", "agent_tell", { to: "director", text: "进度" }, { ok: true, to: DIRECTOR, name: "Alice" }));
    expect(node.querySelector("[data-task-who]")?.textContent).toContain("Alice");
  });
});

describe("the 闹钟 list", () => {
  const view = (target: string): AlarmView => ({
    id: "m1", alarmId: "a1", ownerKind: "agent", ownerCutexSessionId: SELF, ownerName: "worker", targetCutexSessionId: target, targetName: "Director",
    targetRef: { kind: "projectDirector", projectId: "proj" }, at: "2026-12-13T09:00:00Z", delaySeconds: null, state: "scheduled", attempts: 0,
    lastAttemptAt: null, lastError: null, messagePreview: "看构建", messageChars: 3, messageTruncated: false,
  });

  it("a Director alarm resolves to its Director; the placeholder is no agent", () => {
    expect(alarmParties(view(DIRECTOR))).toMatchObject({ to: "", self: false, director: { projectId: "proj", id: DIRECTOR } });
    expect(alarmParties(view(DIRECTOR_ALARM_PLACEHOLDER))).toMatchObject({ to: "", self: false, director: { projectId: "proj", id: null } });
    expect(alarmParties({ ...view(SELF) })).toMatchObject({ self: true });
    // No targetRef (cutex could not read its Director routes): the placeholder alone still means the Director.
    expect(alarmParties({ ...view(DIRECTOR_ALARM_PLACEHOLDER), targetRef: undefined })).toMatchObject({ to: "", director: { projectId: null, id: null } });
    expect(alarmParties({ ...view("cutex.mika"), targetRef: undefined, targetName: "Mika" })).toMatchObject({ to: "Mika", director: null });
  });
});
