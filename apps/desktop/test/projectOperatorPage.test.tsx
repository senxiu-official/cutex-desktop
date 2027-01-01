// @vitest-environment jsdom
import { act, createElement as h, createContext, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MemberControls } from "../src/renderer/src/components/AgentList";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";
import type { MenuAction } from "../src/renderer/src/lib/contextMenu";

const fx = vi.hoisted(() => ({
  state: {} as Record<string, any>, sidebar: null as any, model: null as any, scope: null as any, prefs: { projectIcons: {}, projectRemarks: {} },
  view: null as any, read: vi.fn(), set: vi.fn(), refresh: vi.fn(), controls: undefined as MemberControls | undefined,
  tabs: [{ tab: "overview", titleKey: "projects.tab.overview", entry: null }, { tab: "agents", titleKey: "projects.tab.agents", entry: null }],
  api: null as any, opened: [] as string[],
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((select: (s: any) => unknown) => select(fx.state), { getState: () => fx.state }), sidebarOf: () => fx.sidebar, featuresOf: () => new Set<string>(), hostApi: () => fx.api }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({
  TargetHostContext: createContext(null), useTargetHostId: () => "remote", useTargetIsFocus: () => false, useTargetIsRemote: () => true,
  useTargetApi: () => fx.api, useTargetFeatures: () => fx.state.features, useTargetSidebar: () => fx.sidebar,
}));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostScope: () => fx.scope, useHostData: () => ({ services: [] }) }));
vi.mock("../src/renderer/src/lib/sidebarView", () => ({ useSidebarModel: () => fx.model }));
vi.mock("../src/renderer/src/lib/projectTabsView", () => ({ useProjectTabs: () => fx.tabs }));
vi.mock("../src/renderer/src/lib/projectAddonsView", () => ({ useProjectAddonPages: () => [], useProjectOverviewCards: () => [] }));
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => fx.prefs, setProjectIcon: vi.fn() }));
vi.mock("../src/renderer/src/lib/projectOperators", () => ({
  operatorSupported: (view: any) => !!view && Array.isArray(view.agent_operators) && Number.isSafeInteger(view.operator_grant_revision),
  operatorIds: (view: any) => new Set<string>(view?.agent_operators ?? []), setProjectOperator: fx.set,
}));
vi.mock("../src/renderer/src/modules/app", () => ({ services: { ui: {} } }));
vi.mock("../src/renderer/src/modules/projects/projectNav", () => ({ openProject: vi.fn(), openProjectFollow: vi.fn() }));
vi.mock("../src/renderer/src/modules/projects/rotationStore", () => ({ useProjectRotation: () => null, loadProjectRotation: vi.fn() }));
vi.mock("../src/renderer/src/lib/projectMenus", () => ({ editProjectRemark: vi.fn() }));
vi.mock("../src/renderer/src/lib/projectArchive", () => ({ archiveProject: vi.fn(), confirmProjectArchive: vi.fn() }));
vi.mock("../src/renderer/src/lib/remoteMode", () => ({ pickDirectory: vi.fn(), useFolderPickBlocked: () => false, folderPickBlockedOn: () => false }));
vi.mock("../src/renderer/src/lib/useCreateHost", () => ({ useCreateHost: () => ({}), rememberCreateHost: vi.fn() }));
vi.mock("../src/renderer/src/modules/projects/ProjectMcp", () => ({ ProjectMcpCard: () => null }));
vi.mock("../src/renderer/src/components/settings/SecuritySettings", () => ({ ExternalAgentsSection: () => null, ProjectLinksSection: () => null }));
vi.mock("../src/renderer/src/components/Sidebar", () => ({ OfflineSection: ({ rows }: { rows: AgentRow[] }) => h("div", null, rows.map((row) => h("span", { key: row.id, "data-agent-id": row.id }, row.name))) }));
vi.mock("../src/renderer/src/components/AgentRows", () => ({ AgentRowButton: ({ row }: { row: AgentRow }) => h("span", { "data-agent-id": row.id }, row.name) }));
vi.mock("../src/renderer/src/components/AgentList", () => ({ AgentList: ({ members }: { members?: MemberControls }) => { fx.controls = members; return h("div", { "data-agent-list": "" }); } }));
vi.mock("../src/renderer/src/components/DelegationList", () => ({ DelegationList: () => null }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({ loadClosedDelegations: vi.fn(), useHostDelegations: () => ({}) }));
vi.mock("../src/renderer/src/lib/delegationsView", () => ({ useDelegationContext: () => () => ({}) }));
vi.mock("../src/renderer/src/lib/delegationOpen", () => ({ openDelegationDetail: vi.fn() }));
vi.mock("../src/renderer/src/components/ProjectMemory", () => ({ ProjectMemoryList: () => null }));
vi.mock("../src/renderer/src/components/ServiceLine", () => ({ ServiceLine: () => null }));
vi.mock("../src/renderer/src/components/Page", () => ({ PageBody: ({ children }: { children: React.ReactNode }) => h("div", null, children), PageSections: ({ children }: { children: React.ReactNode }) => h("div", null, children), PageFill: ({ children }: { children: React.ReactNode }) => h("div", null, children), SubNav: ({ children }: { children: React.ReactNode }) => h("nav", null, children), SUBNAV_ITEM: "", SUBNAV_ON: "", SUBNAV_OFF: "" }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({ ScopeBaseline: ({ children }: any) => children, SettingsGroup: ({ children }: any) => children, Button: ({ primary, children, disabled, onClick }: any) => primary && fx.state.colorTest ? h("button", { "data-test-save": "", onClick, disabled }, children) : null, SettingRow: ({ children }: any) => fx.state.colorTest ? children : null, Section: ({ children, actions }: any) => fx.state.colorTest ? h(Fragment, null, actions, children) : null, Select: () => null, TextInput: ({ value, onChange }: any) => h("input", { "data-test-name": "", value, readOnly: true, onClick: () => onChange("Mine") }), Loading: () => null, ErrorNote: ({ children }: any) => h("p", { role: "alert" }, children), Banner: ({ children, actions }: any) => h("div", null, children, actions) }));
vi.mock("../src/renderer/src/components/ProjectColorPicker", () => ({ ProjectColorButton: ({ value, onChange, preview }: any) => fx.state.colorTest && preview ? h("button", { "data-test-color-row": preview.badge, onClick: () => onChange("#123456") }, value) : null }));
vi.mock("../src/renderer/src/components/ProjectBadge", () => ({ ProjectBadge: () => null }));
vi.mock("../src/renderer/src/components/ProjectIconPicker", () => ({ ProjectIconPicker: ({ color, onColor, disabled }: any) => fx.state.colorTest ? h("button", { "data-test-project-color": "", disabled, onClick: () => onColor("#A87956") }, color) : null }));
vi.mock("../src/renderer/src/components/HostPicker", () => ({ HostPicker: () => null }));
vi.mock("../src/renderer/src/components/HostMark", () => ({ HostMark: () => null }));
vi.mock("../src/renderer/src/modules/Outlet", () => ({ ItemBoundary: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../src/renderer/src/modules/projects/DirectorRotationDialog", () => ({ DirectorRotationDialog: () => null }));
vi.mock("../src/renderer/src/modules/projects/MemberPicker", () => ({
  MemberPicker: (props: { operators?: ReadonlySet<string>; onPickDirector(row: AgentRow): Promise<boolean> }) => {
    fx.state.picker = props;
    return null;
  },
}));
vi.mock("../src/renderer/src/modules/projects/ProjectRootEditor", () => ({ ProjectRootEditor: () => null }));
vi.mock("../src/renderer/src/modules/projects/useProjectFacts", () => ({ useProjectFacts: (list: any[]) => list.map((p) => ({ key: `${p.hostId}:${p.project.project_id}`, archived: p.archived })) }));
vi.mock("../src/renderer/src/modules/projects/AllProjects", () => ({ AllProjects: ({ facts }: { facts: unknown[] }) => h("div", { "data-all-projects": facts.length }) }));
vi.mock("../src/renderer/src/modules/projects/recentProjects", () => ({ noteProjectOpened: (key: string) => fx.opened.push(key) }));
import { ProjectsPage } from "../src/renderer/src/modules/projects/ProjectsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement; let root: Root;
const row = (id: string, retired = false) => ({ id, name: id, status: "idle", session: { cutexSessionId: id, displayName: id, lifecycle: retired ? "retired" : "active", runtime: { online: true } } }) as unknown as AgentRow;
beforeEach(() => {
  const project = { project_id: "p", authority_epoch: 1, project_revision: 1, director_cutex_session_id: "director", presentation: { display_name: "Project", badge_label: "P", color: "cyan" }, active_member_count: 3 };
  const online = [row("director"), row("operator"), row("member")];
  fx.sidebar = { active: online.map((r) => r.session), retired: [], hostRows: Object.fromEntries(online.map((r) => [r.id, { projectId: "p" }])), projects: { projects: [project] }, projectOperators: { p: ["director", "operator", "nonmember"] } };
  fx.model = { groups: [{ kind: "project", id: "p", online, offline: [] }] };
  fx.scope = { focus: "local", hostsInScope: [{ id: "remote" }], showHostMarks: false, host: () => null }; fx.opened = [];
  fx.state = { features: new Set(), sidebar: fx.sidebar, hosts: { active: "local" }, byHost: {}, refreshHostSidebar: fx.refresh };
  fx.view = { project_id: "p", authority_epoch: 1, director: { cutex_session_id: "director" }, lifecycle: "active", access_role: "human_management", operator_grant_revision: 2, agent_operators: ["director", "operator", "nonmember"] };
  fx.read.mockReset().mockImplementation(async () => fx.view); fx.set.mockReset().mockResolvedValue(undefined); fx.refresh.mockReset(); fx.controls = undefined;
  fx.api = { projectRead: fx.read, projectMemory: vi.fn().mockResolvedValue(null), projectMcp: vi.fn().mockResolvedValue(null) };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const mount = async (tab = "overview") => { await act(async () => root.render(h(ProjectsPage, { params: { project: "p", host: "remote", tab } }))); };
const operatorItem = (id: string) => fx.controls?.rowMenu(row(id)).find((item): item is MenuAction => !!item && typeof item === "object" && (item.label === "projects.setOperator" || item.label === "projects.revokeOperator"));

it("概览 v2: the 成员 block lists the Director once and working members only; the whole roster stays on the 智能体 tab", async () => {
  fx.model.groups[0].online[1].status = "running";
  await mount();
  const team = host.querySelector('[data-overview-block="team"]')!;
  expect([...team.querySelectorAll("[data-agent-id]")].map((el) => el.getAttribute("data-agent-id"))).toEqual(["director", "operator"]);
  expect(team.textContent).toContain("projects.overview.membersAll");
  // Nothing for the owner to handle: no 需要你处理 block at all (owner 2026-11-26).
  expect(host.querySelector('[data-overview-block="needs"]')).toBeNull();
  expect(host.querySelector("[data-project-role]")).toBeNull();
  // 委托 is one card (owner 2026-12-11): nothing running is one line, no 最近完成 part without closed ones, one 「全部委托」.
  const dl = host.querySelector('[data-overview-block="delegations"]')!;
  expect(dl.querySelector("[data-overview-none-active]")?.textContent).toBe("projects.overview.noneActive");
  expect(dl.querySelector('[data-overview-part="done"]')).toBeNull();
  expect([...dl.querySelectorAll("[data-overview-link]")].map((b) => b.textContent)).toEqual(["projects.allTasks"]);
  expect(host.querySelector('[data-overview-block="active"], [data-overview-block="done"]')).toBeNull();
});

it("offers grant/revoke only for active non-Directors and calls the action on the project's host then refetches", async () => {
  await mount("agents");
  expect(operatorItem("director")).toBeUndefined(); expect(operatorItem("nonmember")).toBeUndefined();
  const revoke = operatorItem("operator")!; const grant = operatorItem("member")!;
  expect("label" in revoke && revoke.label).toBe("projects.revokeOperator");
  expect("label" in grant && grant.label).toBe("projects.setOperator");
  await act(async () => { if ("onSelect" in grant) grant.onSelect?.(); });
  expect(fx.set).toHaveBeenCalledExactlyOnceWith("remote", "p", "member", true);
  expect(fx.read).toHaveBeenCalledTimes(2);
});

it.each(["primary_director", "agent_operator", "full", undefined])("does not offer owner Operator actions for workspace access %s", async (role) => {
  fx.view.access_role = role; await mount("agents"); expect(operatorItem("member")).toBeUndefined();
});

it("hides actions for a restricted connection even when workspace claims human management", async () => {
  fx.state.features = new Set(["desktop:restricted"]); await mount("agents"); expect(operatorItem("member")).toBeUndefined();
});

it("keeps older hosts without the projection unchanged", async () => {
  delete fx.view.agent_operators; delete fx.view.operator_grant_revision;
  await mount(); expect(host.querySelector("[data-project-role]")).toBeNull();
  await mount("agents"); expect(operatorItem("member")).toBeUndefined();
});

it("rejects a workspace response for a different project", async () => {
  fx.view.project_id = "other"; await mount("agents"); expect(operatorItem("member")).toBeUndefined();
});

it("ignores an older workspace read after the projected Operator roster changes", async () => {
  let reply!: (view: unknown) => void;
  fx.read.mockReturnValueOnce(new Promise((resolve) => { reply = resolve; }));
  await mount("agents"); expect(operatorItem("member")).toBeUndefined();
  fx.view = { ...fx.view, agent_operators: [] };
  fx.sidebar = { ...fx.sidebar, projectOperators: { p: [] } }; fx.state.sidebar = fx.sidebar;
  await mount("agents");
  await act(async () => reply({ ...fx.view, agent_operators: ["member"] }));
  const item = operatorItem("member")!;
  expect("label" in item && item.label).toBe("projects.setOperator");
});

it("keeps the roster and reports a failed owner mutation", async () => {
  fx.set.mockRejectedValue(new Error("revision conflict")); await mount("agents");
  const item = operatorItem("member")!;
  await act(async () => { if ("onSelect" in item) item.onSelect?.(); });
  expect(host.textContent).toContain("revision conflict");
  expect(fx.read).toHaveBeenCalledTimes(2);
  expect(operatorItem("member")).toBeDefined();
});

it.each(["archived", "no-director", "new-authority"])("hides actions when the canonical project cannot grant an Operator: %s", async (state) => {
  if (state === "archived") fx.view.lifecycle = "archived";
  if (state === "no-director") fx.view.director = null;
  if (state === "new-authority") fx.view.authority_epoch++;
  await mount("agents"); expect(operatorItem("member")).toBeUndefined();
});

it("explains that an Operator must be revoked before becoming Director, without rotating", async () => {
  fx.state.features.add("owner-rotation");
  fx.api.projectMutation = vi.fn();
  await mount("agents");
  const item = fx.controls!.rowMenu(row("operator")).find(entry => !!entry && typeof entry === "object" && "label" in entry && entry.label === "projects.roles.makeDirector") as MenuAction;
  // Greyed with why, as in the sidebar's agent menu; a member that is not an Operator can be chosen.
  expect(item).toMatchObject({ disabled: true, title: "projects.roles.operatorFirst" });
  const member = fx.controls!.rowMenu(row("member")).find(entry => !!entry && typeof entry === "object" && "label" in entry && entry.label === "projects.roles.makeDirector") as MenuAction;
  expect(member).toMatchObject({ disabled: false, title: undefined });
  await act(async () => { item.onSelect?.(); await Promise.resolve(); await Promise.resolve(); });
  expect(host.textContent).toContain("projects.operatorSuccessor");
  expect(fx.api.projectMutation).not.toHaveBeenCalled();
});


it("shares the roster with the general picker and returns a late operator refusal to it", async () => {
  fx.state.features.add("owner-rotation");
  fx.api.projectMutation = vi.fn();
  await act(async () => root.render(h(ProjectsPage, { params: { project: "p", host: "remote", tab: "agents", pick: "director" } })));
  expect(fx.state.picker.operators.has("operator")).toBe(true);
  expect(fx.state.picker.operators.has("member")).toBe(false);
  fx.view = { ...fx.view, agent_operators: ["operator", "member"] };
  await act(async () => {
    await expect(fx.state.picker.onPickDirector(row("member"))).rejects.toMatchObject({ reason: { kind: "operator", name: "member" } });
  });
  expect(fx.state.picker.operators.has("member")).toBe(true);
  expect(host.textContent).not.toContain("projects.operatorSuccessor");
  expect(fx.api.projectMutation).not.toHaveBeenCalled();
});

it("the Director's row: 清除主管 is a danger row the agent menu places before 移出项目, which is greyed with the project's name", async () => {
  fx.state.features.add("owner-rotation");
  fx.state.features.add("project-optional-director");
  await mount("agents");
  const items = fx.controls!.rowMenu(row("director")).filter((entry): entry is MenuAction => !!entry && typeof entry === "object");
  expect(items.map((item) => item.actionKey)).toEqual(["changeDirector", "clearDirector", "detachMember"]);
  expect(items[1]).toMatchObject({ label: "projects.clearDirector", danger: true });
  expect(items[2]).toMatchObject({ disabled: true, title: "projects.detachDirectorBlocked" });
});

it("claims a presentation write synchronously across save and colour, shows elapsed time and releases after refresh", async () => {
  fx.state.colorTest = true;
  fx.tabs.push({ tab: "settings", titleKey: "projects.tab.settings", entry: null });
  let finish!: () => void;
  fx.api.projectPresentation = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  fx.refresh.mockResolvedValue(undefined);
  try {
    await mount("settings");
    const input = host.querySelector<HTMLInputElement>("[data-test-name]")!;
    await act(async () => input.click());
    const save = host.querySelector<HTMLButtonElement>("[data-test-save]")!;
    vi.useFakeTimers();
    await act(async () => { save.click(); save.click(); host.querySelector<HTMLButtonElement>("[data-test-color-row]")!.click(); });
    expect(fx.api.projectPresentation).toHaveBeenCalledTimes(1);
    expect(save.disabled).toBe(true);
    expect(save.textContent).toBe("info.saving");
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(save.textContent).toBe("common.actionElapsed");
    await act(async () => finish());
    expect(fx.refresh).toHaveBeenCalledWith("remote");
    expect(save.disabled).toBe(false);
  } finally { vi.useRealTimers(); fx.tabs.pop(); fx.state.colorTest = false; }
});

it.each([true, false])("refreshes once after a presentation conflict, keeps edits, and only claims a newer revision if loaded (%s)", async loaded => {
  fx.state.colorTest = true;
  fx.tabs.push({ tab: "settings", titleKey: "projects.tab.settings", entry: null });
  fx.api.projectPresentation = vi.fn().mockRejectedValueOnce(new Error("conflict: conflict: project_presentation_revision_conflict"))
    .mockRejectedValueOnce(new Error("conflict: conflict: newly_added_code"));
  fx.refresh.mockImplementation(async () => {
    if (!loaded) throw Error("offline");
    const project = fx.sidebar.projects.projects[0];
    project.presentation = { ...project.presentation, display_name: "Remote", badge_label: "R", revision: 2 };
  });
  try {
    await mount("settings");
    const input = host.querySelector<HTMLInputElement>("[data-test-name]")!;
    await act(async () => input.click());
    await act(async () => host.querySelector<HTMLButtonElement>("[data-test-save]")!.click());
    await mount("settings");
    expect(fx.refresh).toHaveBeenCalledTimes(1);
    expect(fx.api.projectPresentation).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain(loaded ? "projects.basicsChanged" : "projects.basicsStale");
    expect(host.textContent).not.toContain("conflict:");
    expect(input.value).toBe("Mine");
    await act(async () => host.querySelector<HTMLButtonElement>("[data-test-save]")!.click());
    expect(host.textContent).toContain("conflict: newly_added_code");
    expect(host.textContent).not.toContain("conflict: conflict:");
    if (loaded) expect(fx.api.projectPresentation).toHaveBeenLastCalledWith("p", expect.objectContaining({ presentationRevision: 2 }), expect.objectContaining({ display_name: "Mine", badge_label: "R" }));
  } finally { fx.tabs.pop(); fx.state.colorTest = false; }
});

it("settings shows the colour as its own row with a badge preview, saved at once", async () => {
  fx.state.colorTest = true;
  fx.tabs.push({ tab: "settings", titleKey: "projects.tab.settings", entry: null });
  fx.api.projectPresentation = vi.fn().mockResolvedValue({});
  try {
    await mount("settings");
    const row = () => host.querySelector<HTMLButtonElement>("[data-test-color-row]")!;
    expect(row().getAttribute("data-test-color-row")).toBe("P");
    expect(row().textContent).toBe("cyan");
    await act(async () => row().click());
    expect(fx.api.projectPresentation).toHaveBeenLastCalledWith("p", { authorityEpoch: 1, presentationRevision: 0 }, { display_name: "Project", badge_label: "P", color: "#123456" });
    expect(row().textContent).toBe("#123456");
  } finally { fx.tabs.pop(); fx.state.colorTest = false; }
});

it("keeps the saved colour and reports legacy RGB rejection; applies only after success", async () => {
  fx.state.colorTest = true;
  fx.tabs.push({ tab: "settings", titleKey: "projects.tab.settings", entry: null });
  fx.api.projectPresentation = vi.fn().mockRejectedValueOnce(new Error("unsupported_project_color")).mockResolvedValue({});
  try {
    await mount("settings");
    const button = () => host.querySelector<HTMLButtonElement>("[data-test-project-color]")!;
    expect(button().textContent).toBe("cyan");
    await act(async () => button().click());
    expect(button().textContent).toBe("cyan");
    expect(host.textContent).toContain("unsupported_project_color");
    await act(async () => button().click());
    expect(button().textContent).toBe("#A87956");
    expect(fx.api.projectPresentation).toHaveBeenLastCalledWith("p", { authorityEpoch: 1, presentationRevision: 0 }, { display_name: "Project", badge_label: "P", color: "#A87956" });
  } finally { fx.tabs.pop(); }
});

// 项目 page routing (owner 2026-11-25, option B): no project = 「全部项目」; a project = its page (noted under 最近打开);
// a host still on its way shows 「正在读取」, never 「不提供这项数据」.
it("shows 全部项目 without a project, the project's page with one, and notes it as opened", async () => {
  await act(async () => root.render(h(ProjectsPage, { params: { host: "remote" } })));
  expect(host.querySelector("[data-all-projects]")?.getAttribute("data-all-projects")).toBe("1");
  expect(fx.opened).toEqual([]);
  await mount();
  expect(host.querySelector("[data-all-projects]")).toBeNull();
  expect(fx.opened).toEqual([JSON.stringify(["remote", "p"])]);
});

// A Shelf page following the current conversation (lib/projectFollow, owner 2026-12-03): its project, not noted under 最近.
it("a following page shows the current conversation's project (else 全部项目) and does not note it as opened", async () => {
  await act(async () => root.render(h(ProjectsPage, { params: { follow: "1", tab: "overview" } })));
  expect(host.querySelector("[data-all-projects]")).not.toBeNull();
  fx.state = { ...fx.state, selectedHost: "remote", selectedId: "member" };
  await act(async () => root.render(h(ProjectsPage, { params: { follow: "1", tab: "overview" } })));
  expect(host.querySelector("[data-all-projects]")).toBeNull();
  expect(fx.read).toHaveBeenCalledWith("p");
  expect(fx.opened).toEqual([]);
});

it("includes archived projects in the table and falls back to it for an unknown project", async () => {
  fx.sidebar = { ...fx.sidebar, projects: { ...fx.sidebar.projects, archived_projects: [{ ...fx.sidebar.projects.projects[0], project_id: "old" }] } };
  await act(async () => root.render(h(ProjectsPage, { params: { project: "old", host: "remote" } })));
  expect(host.querySelector("[data-all-projects]")?.getAttribute("data-all-projects")).toBe("2");
});

it("shows 正在读取 while a connected host has no snapshot yet, and 不提供 only once it answered without projects", async () => {
  fx.sidebar = null;
  fx.scope = { ...fx.scope, host: () => ({ connected: true }) };
  await act(async () => root.render(h(ProjectsPage, { params: { host: "remote" } })));
  expect(host.querySelector("[data-projects-loading]")?.textContent).toBe("projects.loading");
  fx.scope = { ...fx.scope, host: () => ({ connected: false }) };
  await act(async () => root.render(h(ProjectsPage, { params: { host: "remote" } })));
  expect(host.textContent).toContain("projects.unavailable");
});
