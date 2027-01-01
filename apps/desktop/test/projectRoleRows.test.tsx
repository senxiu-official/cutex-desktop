// @vitest-environment jsdom
// The agent page's 规则 › 项目角色 (owner 2026-12-31): the Director is told so and gets 更换主管…, never a greyed 副主管
// button; a member has the 副主管 switch and 设为主管…; 重启以生效 is the agent menu's own restart (click twice).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ set: vi.fn(async (..._a: unknown[]) => {}) }));
vi.mock("../src/renderer/src/lib/projectOperators", async (original) => ({ ...(await original<object>()), setProjectOperator: fx.set }));
vi.mock("../src/renderer/src/i18n", async (original) => {
  const t = (key: string) => key;
  return { ...(await original<object>()), translate: t, useI18n: () => ({ t, locale: "zh-CN" }) };
});

const { useApp } = await import("../src/renderer/src/store");
const { projectRoleView } = await import("../src/renderer/src/lib/projectRoleView");
const { ProjectRoleRows } = await import("../src/renderer/src/components/ProjectRoleRows");
const { RESTRICTED_FEATURE } = await import("../src/shared/users");
const { OWNER_ROTATION_FEATURE } = await import("../src/shared/directorRotation");
const { setPaAgents, forgetPaAgents } = await import("../src/renderer/src/lib/paNames");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = ((key: string) => key) as never;
const session = (id: string) => ({ cutexSessionId: id, displayName: id, lifecycle: "active", runtime: { status: "online", activeTurnId: "turn", runtimeGeneration: 4 } });
const project = { project_id: "p1", authority_epoch: 3, director_cutex_session_id: "boss", lifecycle: "active", access_role: "human_management", presentation: {} };
const openPage = vi.fn(), sessionAction = vi.fn(async () => ({}));

function seed(over: { operators?: Record<string, string[]>; project?: object; features?: string[]; due?: string[] } = {}) {
  useApp.setState({
    features: new Set(over.features ?? [OWNER_ROTATION_FEATURE]), notify: vi.fn(), refreshHostSidebar: vi.fn(async () => {}), openPage, sessionAction,
    sidebar: {
      active: ["boss", "deputy", "member", "loner"].map(session), retired: [],
      // The Director's row does not carry its project.
      hostRows: { boss: { projectId: null }, deputy: { projectId: "p1" }, member: { projectId: "p1" }, loner: { projectId: null } },
      projects: { schema: "x", projects: [{ ...project, ...over.project }] },
      projectOperators: "operators" in over ? over.operators : { p1: ["deputy"] },
      operatorRestartRequired: over.due ?? [],
    } as never,
  } as never);
}
const view = (id: string) => projectRoleView(useApp.getState().sidebar!.active.find((s) => s.cutexSessionId === id)!, "local", t);

const host = document.createElement("div");
document.body.append(host);
let root = createRoot(host);
const show = (id: string) => act(() => root.render(<ProjectRoleRows view={view(id)!} onDone={() => {}} />));
const toggle = () => host.querySelector<HTMLButtonElement>("[role=switch]");
const row = (label: string) => host.querySelector<HTMLButtonElement>(`[data-action-row="${label}"]`);
const click = (el: HTMLElement) => act(async () => { el.click(); });

beforeEach(() => { root = createRoot(host); seed(); });
afterEach(() => { act(() => root.unmount()); forgetPaAgents(); vi.clearAllMocks(); fx.set.mockImplementation(async () => {}); });

it("the Director: says so, with 更换主管… and no 副主管 control", async () => {
  show("boss");
  expect(host.querySelector("[data-project-role-now]")!.textContent).toBe("conversation.agentPage.roleIsDirector");
  expect(toggle()).toBeNull();
  expect(row("projects.changeDirector")!.disabled).toBe(false);
  await click(row("projects.changeDirector")!);
  expect(openPage).toHaveBeenCalledWith("projects.page", expect.objectContaining({ project: "p1", pick: "director" }));
});

it("a member: the switch grants, 设为主管… opens the picker with it chosen", async () => {
  show("member");
  expect(toggle()!.getAttribute("aria-checked")).toBe("false");
  await click(toggle()!);
  expect(fx.set).toHaveBeenCalledWith("local", "p1", "member", true);
  await click(row("projects.roles.makeDirector")!);
  expect(openPage).toHaveBeenCalledWith("projects.page", expect.objectContaining({ pick: "director", successor: "member" }));
});

it("a deputy: the switch revokes; making it the Director says what to do first", async () => {
  show("deputy");
  expect(toggle()!.getAttribute("aria-checked")).toBe("true");
  await click(toggle()!);
  expect(fx.set).toHaveBeenCalledWith("local", "p1", "deputy", false);
  expect(row("projects.roles.makeDirector")!.disabled).toBe(true);
  expect(row("projects.roles.makeDirector")!.textContent).toContain("projects.roles.operatorFirst");
});

it("a failed change says so under the switch", async () => {
  fx.set.mockRejectedValue(new Error("operator_unavailable"));
  show("member");
  await click(toggle()!);
  expect(host.querySelector("[role=alert]")!.textContent).toBe("conversation.agentPage.switchFailed");
  expect(toggle()!.getAttribute("aria-checked")).toBe("false");
});

it("重启以生效 shows only while a restart is due and needs the second click", async () => {
  show("deputy");
  expect(row("conversation.agentPage.roleRestart")).toBeNull();
  seed({ due: ["deputy"] });
  show("deputy");
  expect(host.textContent).toContain("sidebar.operatorRestartRequired");
  await click(row("conversation.agentPage.roleRestart")!);
  expect(sessionAction).not.toHaveBeenCalled();
  expect(host.textContent).toContain("projects.operatorRestartArmed");
  await click(row("conversation.agentPage.roleRestart")!);
  expect(sessionAction).toHaveBeenNthCalledWith(1, "deputy", "cutex/runtime/offline", { expectedRuntimeGeneration: 4 }, "local");
  expect(sessionAction).toHaveBeenNthCalledWith(2, "deputy", "cutex/runtime/online", { openVisibleTerminal: false }, "local");
});

it("flipping the switch takes back a restart waiting for its second click", async () => {
  seed({ due: ["deputy"] });
  show("deputy");
  await click(row("conversation.agentPage.roleRestart")!);
  expect(host.textContent).toContain("projects.operatorRestartArmed");
  await click(toggle()!);
  expect(host.textContent).not.toContain("projects.operatorRestartArmed");
  await click(row("conversation.agentPage.roleRestart")!);
  expect(sessionAction).not.toHaveBeenCalled();
});

it("what the host cannot do stays shown with why", () => {
  seed({ operators: undefined, features: [] });
  expect(view("member")).toMatchObject({ deputy: { reason: "conversation.agentPage.roleNoDeputies" }, director: { disabled: true, title: "conversation.agentPage.roleNoChange" } });
  seed({ project: { lifecycle: "archived" } });
  expect(view("member")).toMatchObject({ deputy: { reason: "conversation.agentPage.roleArchived" }, director: { disabled: true, title: "conversation.agentPage.roleArchived" } });
  seed({ project: { director_cutex_session_id: null } });
  expect(view("member")!.deputy!.reason).toBe("projects.operatorMenuUnavailable");
});

it("no section outside a project, for a personal assistant, or for another user", () => {
  expect(view("loner")).toBeNull();
  setPaAgents("local", [{ sessionId: "member", assistantId: "a", coordinationProjectId: "c", name: "A" }]);
  expect(view("member")).toBeNull();
  forgetPaAgents();
  seed({ features: [RESTRICTED_FEATURE] });
  expect(view("member")).toBeNull();
});
