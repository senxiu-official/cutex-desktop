// @vitest-environment jsdom
// Owner 2026-12-05 「二次确认太过分」: recoverable actions act at once and offer 撤销 (lib/undoToast offerUndo) instead of a
// click-twice (lib/armedConfirm) or a confirm dialog. Sites here: the goal's 清除 (GoalCard), 整理不常用的智能体's 归档所选
// (IdleAgents), the 全部项目 batch bar's 归档所选 / 暂停成员 / 恢复所选 (AllProjects) and 项目目录's 修改 / 清除
// (ProjectRootEditor). Behaviour of IdleAgents / AllProjects: idleAgents.test.tsx / projectsTable.test.tsx.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThreadGoal } from "@cutex-desktop/protocol/codex/v2";

const fx = vi.hoisted(() => ({
  offerUndo: vi.fn(),
  setGoal: vi.fn(async () => {}),
  clearGoal: vi.fn(async () => {}),
  replaceGoal: vi.fn(async () => {}),
}));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: fx.offerUndo }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ setGoal: fx.setGoal, clearGoal: fx.clearGoal, replaceGoal: fx.replaceGoal }) } }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvSession: () => "s1", useConvHost: () => "ws" }));
vi.mock("../src/renderer/src/lib/ownerContext", () => ({ useOwnerWindow: () => window }));
vi.mock("../src/renderer/src/lib/remoteMode", () => ({ pickDirectory: async () => null, useFolderPickBlocked: () => false }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "zh-CN", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Button: ({ children, onClick, disabled }: { children: React.ReactNode; onClick(): void; disabled?: boolean }) => h("button", { type: "button", onClick, disabled }, children),
  TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
}));

const { GoalCard } = await import("../src/renderer/src/components/GoalBar");
const { ProjectRootEditor } = await import("../src/renderer/src/modules/projects/ProjectRootEditor");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = join(__dirname, "../src/renderer/src");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");

describe("confirm trim: source", () => {
  it("GoalCard: 清除 clears at once and 撤销 sets the same goal again", () => {
    const s = source("components/GoalBar.tsx");
    expect(s).not.toMatch(/useArmed|armedConfirm|confirmDialog|goal\.clearAgain/);
    expect(s).toMatch(/offerUndo\(t\("undoToast\.goalCleared"\), \(\) => setGoal\(before\)\)/);
  });
  it("IdleAgents: 归档所选 archives at once and 撤销 restores each archived one", () => {
    const s = source("modules/archive/IdleAgents.tsx");
    expect(s).not.toMatch(/useArmed|armedConfirm|confirmDialog|archive\.idle\.archiveArmed/);
    expect(s).toMatch(/offerUndo\(t\("undoToast\.archivedN"/);
    expect(s).toMatch(/restoreArchived\(x\.session, true, hostId\)/);
  });
  it("AllProjects: 归档 / 暂停 / 恢复 at once; 撤销 runs the inverse batch (restore / resume)", () => {
    const s = source("modules/projects/AllProjects.tsx");
    expect(s).not.toMatch(/useArmed|armedConfirm|confirmDialog|Armed"|data-projects-armed/);
    expect(s).toMatch(/"undoToast\.archivedN" : "undoToast\.pausedN"/);
    expect(s).toMatch(/startProjectBatch\(kind === "archive" \? "restore" : "resume", inverse\)/);
  });
  it("ProjectRootEditor: no confirm dialog; 撤销 applies the previous root", () => {
    const s = source("modules/projects/ProjectRootEditor.tsx");
    expect(s).not.toMatch(/confirmDialog|useArmed|changeConfirm|clearConfirm/);
    expect(s).toContain('offerUndo(`${t(next ? "undoToast.rootChanged" : "undoToast.rootCleared")} · ${t("projects.root.oldFolderHint")}`, () => applyNow.current(previous));');
  });
});

describe("confirm trim: behaviour", () => {
  let host: HTMLDivElement; let root: Root;
  beforeEach(() => {
    host = document.createElement("div"); document.body.append(host); root = createRoot(host);
    fx.offerUndo.mockReset(); fx.setGoal.mockClear(); fx.clearGoal.mockClear();
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const click = (el: Element | null | undefined) => act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === text);
  const lastUndo = () => fx.offerUndo.mock.calls.at(-1) as [string, () => Promise<unknown>];

  const goal = (over: Partial<ThreadGoal> = {}): ThreadGoal => ({ threadId: "t1", objective: "ship it", status: "paused", tokenBudget: 50_000, tokensUsed: 1200, timeUsedSeconds: 30, createdAt: 0, updatedAt: 0, ...over }) as ThreadGoal;

  it("GoalCard: one click on 清除 clears; 撤销 sets the same objective and budget (paused unless it was running)", async () => {
    await act(async () => root.render(h(GoalCard, { goal: goal(), request: null, className: "" })));
    await click(host.querySelector("[data-goal-clear]"));
    expect(fx.clearGoal).toHaveBeenCalledOnce();
    expect(fx.clearGoal).toHaveBeenCalledWith("s1", "ws");
    expect(fx.offerUndo).toHaveBeenCalledOnce();
    const [text, undo] = lastUndo();
    expect(text).toBe("undoToast.goalCleared");
    expect(fx.setGoal).not.toHaveBeenCalled();
    await act(async () => { await undo(); });
    expect(fx.setGoal).toHaveBeenCalledWith({ objective: "ship it", tokenBudget: 50_000, status: "paused" }, "s1", "ws");

    await act(async () => root.render(h(GoalCard, { goal: goal({ objective: "go", status: "active", tokenBudget: null }), request: null, className: "" })));
    await click(host.querySelector("[data-goal-clear]"));
    await act(async () => { await lastUndo()[1](); });
    expect(fx.setGoal).toHaveBeenLastCalledWith({ objective: "go", tokenBudget: null, status: "active" }, "s1", "ws");
  });

  it("GoalCard: a refused clear offers no 撤销", async () => {
    fx.clearGoal.mockRejectedValueOnce(new Error("nope"));
    await act(async () => root.render(h(GoalCard, { goal: goal(), request: null, className: "" })));
    await click(host.querySelector("[data-goal-clear]"));
    expect(fx.offerUndo).not.toHaveBeenCalled();
    expect(host.textContent).toContain("nope");
  });

  it("ProjectRootEditor: 修改 applies at once (no 清除: a project always has a folder, owner 2026-12-09); 撤销 applies the previous root with the latest apply", async () => {
    const first = vi.fn(async () => {});
    await act(async () => root.render(h(ProjectRootEditor, { hostId: "local", current: "/srv/old", remote: true, apply: first })));
    await click(button("projects.change"));
    const input = host.querySelector("input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "/srv/new"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await click(button("projects.root.apply"));
    expect(first).toHaveBeenCalledWith("/srv/new");
    expect(document.querySelector("dialog")).toBeNull();
    const [text, undo] = lastUndo();
    // Members keep the old folder until they restart: the toast says so.
    expect(text).toBe("undoToast.rootChanged · projects.root.oldFolderHint");
    // The page re-rendered after the change (a new CAS revision): 撤销 uses that apply.
    const second = vi.fn(async () => {});
    await act(async () => root.render(h(ProjectRootEditor, { hostId: "local", current: "/srv/new", remote: true, apply: second })));
    await act(async () => { await undo(); });
    expect(second).toHaveBeenCalledWith("/srv/old");
    expect(first).toHaveBeenCalledOnce();

    // No 清除 any more.
    await click(button("projects.change"));
    expect([...host.querySelectorAll("button")].some((b) => b.textContent === "projects.root.clear")).toBe(false);
  });

  it("ProjectRootEditor: a first root (none before) and a refusal offer no 撤销", async () => {
    const apply = vi.fn(async () => {});
    await act(async () => root.render(h(ProjectRootEditor, { hostId: "local", current: null, remote: true, apply })));
    await click(button("projects.change"));
    const input = host.querySelector("input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "/srv/a"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await click(button("projects.root.apply"));
    expect(apply).toHaveBeenCalledWith("/srv/a");
    expect(fx.offerUndo).not.toHaveBeenCalled();

    const refused = vi.fn(async () => { throw new Error("invalid_request: workspace_root_not_found"); });
    await act(async () => root.render(h(ProjectRootEditor, { hostId: "local", current: "/srv/a", remote: true, apply: refused })));
    await click(button("projects.change"));
    const field = host.querySelector("input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "/srv/gone"); field.dispatchEvent(new Event("input", { bubbles: true })); });
    await click(button("projects.root.apply"));
    expect(refused).toHaveBeenCalledWith("/srv/gone");
    expect(fx.offerUndo).not.toHaveBeenCalled();
    expect(host.textContent).toContain("projects.rootError.notFound");
  });
});
