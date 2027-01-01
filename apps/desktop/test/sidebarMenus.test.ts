// Sidebar project / agent menus: the project menu's items (open, create, bulk, display prefs, copy,
// Director), 「在线空闲不收起」 as a host-keyed pref, and the agent menu's additions.
import { translate } from "../src/renderer/src/i18n";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { menuSnapshot } from "./menuStructure";
import type { SessionResource } from "@cutex-desktop/protocol";
import { normalizeEntries, type MenuAction, type MenuEntry } from "../src/renderer/src/lib/contextMenu";

function staticSubmenu(entries: MenuAction["submenu"]): MenuEntry[] {
  expect(Array.isArray(entries)).toBe(true);
  if (!Array.isArray(entries)) throw new Error("Expected a static submenu fixture");
  return entries;
}
import type { AgentRow, ProjectGroup, SidebarGroup } from "../src/renderer/src/lib/sidebar";

const projectMutation = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}));
vi.mock("../src/renderer/src/bridge", () => ({ api: { projectMutation: (...args: unknown[]) => projectMutation(...args) }, onEvent: () => () => {}, bridge: { on: () => () => {} }, cleanIpcMessage: (m: string) => m }));

const t = ((key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key)) as never;

function session(id: string, over: { busy?: boolean; status?: string } = {}): SessionResource {
  return { cutexSessionId: id, displayName: id.toUpperCase(), lifecycle: "active", revision: 1, cwd: "/w", runtime: { status: over.status ?? "online", activeTurnId: over.busy ? "t" : null, runtimeGeneration: 1 } } as unknown as SessionResource;
}

function row(id: string, status: AgentRow["status"], director = false): AgentRow {
  return { id, name: id.toUpperCase(), subtitle: "", status, isDirector: director, pinned: false, lastActivity: 0, profile: null, color: null, session: session(id, { busy: status === "running", status: status === "offline" ? "offline" : "online" }) };
}

const group: ProjectGroup = {
  kind: "project",
  id: "p1",
  name: "Proj",
  badge: "",
  color: "blue",
  online: [row("dir", "idle", true), row("a", "idle"), row("b", "running")],
  offline: [row("c", "offline")],
};

const labels = (entries: MenuEntry[]) => normalizeEntries(entries).map((e) => (e === "separator" ? "|" : (e as MenuAction).label));
const find = (entries: MenuEntry[], label: string) => normalizeEntries(entries).find((e): e is MenuAction => e !== "separator" && e.label.startsWith(label));
const directorRows = (entries: MenuEntry[]) => staticSubmenu(find(entries, "sidebar.director")?.submenu ?? []);

async function seed(features: string[] = []) {
  const { useApp } = await import("../src/renderer/src/store");
  const sessions = ["dir", "a", "b", "c"].map((id) => session(id));
  useApp.setState({
    features: new Set(features),
    sidebar: {
      active: sessions,
      retired: [],
      hostRows: { a: { projectId: "p1" } },
      projects: { projects: [{ project_id: "p1", director_cutex_session_id: "dir", authority_epoch: 1, project_revision: 1, presentation: { display_name: "Proj", badge_label: "", color: "blue", revision: 2 } }] },
    } as never,
  });
  return useApp;
}

describe("project menu", () => {
  // The first import loads the whole menu / store graph; under a full parallel run that alone can take
  // longer than one test's 5 s budget.
  beforeAll(async () => {
    await import("../src/renderer/src/lib/projectMenus");
  }, 60_000);

  it("groups open / create / bulk / display / copy / edit items", async () => {
    await seed();
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    expect(menuSnapshot(projectMenu(group, "/w", false, () => {}, t))).toEqual([
      "menu.openProjectPage [projects.page.overview, projects.page.members, projects.page.delegations, projects.page.communications, projects.page.memory, projects.page.settings | menu.allAgents], menu.openDirector(DIR), menu.newAgentHere, projects.addMember…",
      "menu.star, menu.moveToSection [menu.newSection], sidebarViews.addTo [sidebarViews.new]",
      "menu.stopIdle(1)",
      "menu.editProject [menu.renameProject, remark.menu], menu.copy [menu.copyName, menu.copyRoot, menu.copyId]",
      `settings.panel.sidebar [menu.collapse, customize.sidebar.menu, ${translate("settings.panel.menu.sidebar")} | ${translate("onboarding.panel.menu")}]`,
      "!projects.archive…",
    ]);
  });

  it("empty projects share the page menu without a fold, respecting ownership and permanent delete support", async () => {
    const app = await seed(["project-permanent-delete-v1"]);
    const { projectPageMenu } = await import("../src/renderer/src/lib/projectMenus");
    const snapshot = app.getState().sidebar!;
    app.setState({ sidebar: { ...snapshot, active: [], hostRows: {} } });
    const entries = projectPageMenu("local", "p1", t);
    expect(menuSnapshot(entries).at(-1)).toBe(`!projects.archive…, !${translate("projectDelete.menu")}`);
    expect(find(entries, "menu.more")).toBeUndefined();
    expect(labels(staticSubmenu(find(entries, "settings.panel.sidebar")!.submenu))).not.toContain("menu.collapse");
    expect(projectPageMenu("local", "missing", t)).toEqual([]);
    app.setState({ features: new Set(["desktop:restricted", "project-permanent-delete-v1"]) });
    const restricted = labels(projectPageMenu("local", "p1", t));
    expect(restricted).toContain("menu.openProjectPage");
    for (const item of ["menu.newAgentHere", "projects.addMember…", "projects.archive…", translate("projectDelete.menu")]) expect(restricted).not.toContain(item);
  });

  it("a project without a folder offers 选择项目目录… before 重命名 (owner 2026-12-09)", async () => {
    await seed();
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    const edit = (root: string | null) => labels(staticSubmenu(find(projectMenu(group, root, false, () => {}, t), "menu.editProject")!.submenu));
    const items = edit(null);
    expect(items.indexOf("menu.chooseProjectRoot")).toBe(items.indexOf("menu.renameProject") - 1);
    expect(edit("/w")).not.toContain("menu.chooseProjectRoot");
  });

  it("添加成员… / 更换主管… open the agent tab with its picker", async () => {
    const useApp = await seed(["owner-rotation"]);
    const openPage = vi.fn();
    useApp.setState({ openPage } as never);
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    find(projectMenu(group, null, false, null, t), "projects.addMember")!.onSelect();
    find(directorRows(projectMenu(group, null, false, null, t)), "projects.changeDirector")!.onSelect();
    expect(openPage.mock.calls).toEqual([
      ["projects.page", { project: "p1", tab: "members", pick: "add" }],
      ["projects.page", { project: "p1", tab: "members", pick: "director" }],
    ]);
  });

  it("停止在线空闲 skips the Director and busy agents, and asks first", async () => {
    const { idleStoppable } = await import("../src/renderer/src/lib/projectMenus");
    expect(idleStoppable(group).map((r) => r.id)).toEqual(["a"]);
    await seed();
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    expect(find(projectMenu(group, null, false, null, t), "menu.stopIdle")!.confirm).toContain("menu.stopIdleConfirm");
  });

  it("全部标为已读 appears with turn marks and clears them on the project's host", async () => {
    await seed();
    const unread = await import("../src/renderer/src/lib/turnUnread");
    unread.recordTurnEnd("c", { turnId: "t1", status: "completed" }, false);
    const { projectMenu, markedRows } = await import("../src/renderer/src/lib/projectMenus");
    expect(markedRows(group, "local").map((r) => r.id)).toEqual(["c"]);
    find(projectMenu(group, null, false, null, t), "menu.markProjectRead")!.onSelect();
    expect("c" in unread.getTurnMarks()).toBe(false);
    expect(find(projectMenu(group, null, false, null, t), "menu.markProjectRead")).toBeUndefined();
  });

  it("no 「在线空闲不收起」 any more (design 060 B: 其余 is folded per group in the sidebar)", async () => {
    await seed();
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    expect(find(projectMenu(group, null, false, null, t), "menu.sidebarDisplay")).toBeUndefined();
  });

  it("independent agents: no project-only items", async () => {
    await seed();
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    const indep: SidebarGroup = { kind: "independent", id: "__independent__", online: [], offline: [] };
    const items = labels(projectMenu(indep, null, false, null, t));
    expect(items).toContain("menu.newIndependentAgent");
    for (const l of ["menu.openProjectPage", "menu.moveToSection", "menu.renameProject", "remark.menu", "menu.copy"]) expect(items).not.toContain(l);
  });

  it("更换主管 with owner-rotation; 轮换 is no longer a separate item (owner 2026-12-26)", async () => {
    await seed(["owner-rotation"]);
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    const rows = labels(directorRows(projectMenu(group, null, false, null, t)));
    expect(rows).toContain("projects.changeDirector");
    expect(rows).not.toContain("projects.rotation.menu");
  });

  it("清除主管 only with project-optional-director and a Director; armed, then clear_director on the project's revision", async () => {
    const useApp = await seed();
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    expect(find(directorRows(projectMenu(group, null, false, null, t)), "projects.clearDirector")).toBeUndefined();
    await seed(["project-optional-director"]);
    const refresh = vi.fn(async () => {});
    useApp.setState({ refreshHostSidebar: refresh } as never);
    const clear = find(directorRows(projectMenu(group, null, false, null, t)), "projects.clearDirector")!;
    expect(clear.armed).toBe("projects.clearDirectorArmed(DIR)");
    expect(clear.danger).toBe(true);
    expect(clear.disabled).toBeFalsy();
    projectMutation.mockClear();
    await clear.onSelect();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledWith("local"));
    expect(projectMutation).toHaveBeenCalledWith("p1", { authorityEpoch: 1, projectRevision: 1 }, { kind: "clear_director" });
    // No Director: neither 清除 nor 轮换.
    const { useApp: app } = await import("../src/renderer/src/store");
    const snap = app.getState().sidebar!;
    app.setState({ sidebar: { ...snap, projects: { projects: [{ ...snap.projects!.projects[0]!, director_cutex_session_id: null }] } } as never, features: new Set(["project-optional-director", "owner-rotation"]) });
    const items = labels(directorRows(projectMenu(group, null, false, null, t)));
    expect(items).not.toContain("projects.clearDirector");
    expect(items).not.toContain("projects.rotation.menu");
  });

  it("清除主管 is disabled while a rotation runs; a refusal shows as a notice", async () => {
    const useApp = await seed(["project-optional-director", "owner-rotation"]);
    const { useRotations } = await import("../src/renderer/src/modules/projects/rotationStore");
    const { projectMenu } = await import("../src/renderer/src/lib/projectMenus");
    useRotations.setState({ byProject: { "local p1": { state: "handoff_requested" } as never } });
    const busy = find(directorRows(projectMenu(group, null, false, null, t)), "projects.clearDirector")!;
    expect(busy.disabled).toBe(true);
    expect(busy.title).toBe("projects.clearDirectorRotating");
    expect(find(directorRows(projectMenu(group, null, false, null, t)), "projects.changeDirector")).toMatchObject({ disabled: true, title: "projects.directorRotating" });
    useRotations.setState({ byProject: { "local p1": { state: "done" } as never } });
    const notify = vi.fn();
    useApp.setState({ notify } as never);
    projectMutation.mockRejectedValueOnce(new Error("conflict: project_has_agent_operators"));
    await find(directorRows(projectMenu(group, null, false, null, t)), "projects.clearDirector")!.onSelect();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith("projects.clearDirectorFailed(conflict: project_has_agent_operators)"));
    useRotations.setState({ byProject: {} });
  });
});

describe("升级运行时 (claude-runtime-repin)", () => {
  // The menu is built synchronously: an agent never opened has no cached runtime view.
  const sora = (claudeRuntime?: { release: string; pendingRelease: string | null }) => ({
    ...session("sora"),
    runtime: { status: "online", activeTurnId: null, runtimeGeneration: 1, backend: "claude_subscription", ...(claudeRuntime ? { claudeRuntime } : {}) },
  }) as unknown as SessionResource;
  async function seedClaude(agent: SessionResource, selectedRelease?: string) {
    const { useApp } = await import("../src/renderer/src/store");
    useApp.setState({
      features: new Set(["claude-runtime-repin", "session-claude-runtime"]),
      sidebar: { active: [agent], retired: [], hostRows: {}, projects: null, ...(selectedRelease ? { claudeRuntime: { selectedRelease } } : {}) } as never,
    });
  }

  it("shows on the first right-click of a Claude agent never opened (from the agent list)", async () => {
    const agent = sora({ release: "claude-r17", pendingRelease: null });
    await seedClaude(agent, "claude-r19");
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const item = find(agentMenu(agent, t, "local"), "menu.upgradeRuntime");
    expect(item?.hint).toBe("claude-r17 → claude-r19");
    expect(item?.danger).not.toBe(true);
  });

  it("not when already on the selected release or the repin is pending", async () => {
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const pending = sora({ release: "claude-r17", pendingRelease: "claude-r19" });
    await seedClaude(pending, "claude-r19");
    expect(find(agentMenu(pending, t, "local"), "menu.upgradeRuntime")).toBeUndefined();
    const current = sora({ release: "claude-r19", pendingRelease: null });
    await seedClaude(current, "claude-r19");
    expect(find(agentMenu(current, t, "local"), "menu.upgradeRuntime")).toBeUndefined();
  });
});

describe("agent menu additions", () => {
  it("keeps pin/unpin reachable for live and offline agents; no second 在旁边打开 next to the module's 并排打开", async () => {
    const app = await seed();
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    for (const status of ["online", "offline"]) {
      const entries = agentMenu(session("a", { status }), t, "local");
      expect(find(entries, "pane.openBeside")).toBeUndefined();
      expect(find(entries, "menu.pin")).toBeDefined();
    }
    app.setState({ pinned: new Set(["a"]) });
    expect(find(agentMenu(session("a"), t, "local"), "menu.unpin")).toBeDefined();
    app.setState({ pinned: new Set() });
  });

  it("并排打开 (the conversation module's agent ref action) routes through the existing beside effect", async () => {
    await seed();
    const effects = await import("../src/renderer/src/lib/workspaceEffects");
    const { default: conversation } = await import("../src/renderer/src/modules/conversation/index");
    const action = (conversation.contributes?.["ref.action"] ?? []).find((a) => a.id === "conversation.openAgentSide")!;
    expect(action.titleKey).toBe("conversation.agent.openSide");
    // Its ⓘ (module contract 1.33 infoKey): Ctrl / middle click and the narrow-window rule.
    expect(action.infoKey).toBe("conversation.agent.openSideInfo");
    const run = vi.fn();
    const effect = vi.spyOn(effects, "agentEffect").mockReturnValue({ run } as never);
    try {
      await action.run({ hostId: "local", kind: "agent", key: "a", title: "A", params: { sessionId: "a" } });
      expect(effect).toHaveBeenLastCalledWith({ hostId: "local", key: "a", title: "A" }, "beside");
      expect(run).toHaveBeenCalledTimes(1);
    } finally { effect.mockRestore(); }
    // A cold import of the whole conversation module.
  }, 30_000);
  it("opens the target agent's settings tab, never the currently focused agent's", async () => {
    const app = await seed();
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const { registerAgentSettings } = await import("../src/renderer/src/lib/agentPageOpen");
    const { openAgentSettings } = await import("../src/renderer/src/modules/conversation/agentViewItem");
    const { agentPageKey, useAgentPageState } = await import("../src/renderer/src/lib/agentPageState");
    const side = await import("../src/renderer/src/lib/sideOpen");
    const { selectedId, openAgent } = app.getState();
    const select = vi.fn(async () => {});
    app.setState({ selectedId: "a", openAgent: select });
    const open = vi.spyOn(side, "openSide").mockReturnValue({ status: "opened" } as never);
    const controller = new AbortController();
    const target = () => find(agentMenu(session("b"), t, "local"), "menu.editOther");
    try {
      registerAgentSettings(openAgentSettings, controller.signal);
      await target()!.onSelect();
      expect(select).toHaveBeenCalledWith("b", "local");
      expect(select).toHaveBeenCalledBefore(open);
      expect(open).toHaveBeenCalledWith("conversation.agentView", {}, { focus: true, reveal: true }, { hostId: "local", sessionId: "b" });
      expect(useAgentPageState.getState().tab[agentPageKey("local", "b")]).toBe("manage");
    } finally {
      controller.abort();
      open.mockRestore();
      app.setState({ selectedId, openAgent });
    }
    expect(target()).toBeUndefined();
  }, 30_000);
  it("offers an explicit restart for changed Operator tools and warns about any active turn", async () => {
    await seed();
    const { useApp } = await import("../src/renderer/src/store");
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const sidebar = useApp.getState().sidebar!;
    useApp.setState({ sidebar: { ...sidebar, operatorRestartRequired: ["a"] } });
    const action = find(agentMenu(session("a"), t, "local"), "projects.operatorRestartNow");
    expect(action?.armed).toBe("projects.operatorRestartArmed");
    expect(action?.danger).toBe(true);
    expect(labels(agentMenu(session("a", { status: "offline" }), t, "local"))).not.toContain("projects.operatorRestartNow");
  });
  it("keeps busy runtime actions on the first page and warns before interrupting", async () => {
    await seed(["agent-pause", "asks-pause-v2", "incoming-review-v1"]);
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const entries = agentMenu(session("a", { busy: true }), t, "local");
    expect(menuSnapshot(entries)).toContain("!menu.stop, !menu.restart");
    expect(find(entries, "menu.stop")?.armed).toBe("menu.stopArmedBusy");
    expect(find(entries, "menu.restart")?.armed).toBe("menu.restartArmedBusy");
    expect(labels(entries)).not.toContain("conversation.incoming.title");
  });
  it("marks only stop as dangerous when a runtime start is unconfirmed", async () => {
    await seed();
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const { beginRuntimeStart } = await import("../src/renderer/src/lib/runtimeStart");
    const finish = beginRuntimeStart("local", "a", 0);
    try {
      const entries = agentMenu(session("a", { status: "offline" }), t, "local");
      expect(menuSnapshot(entries)).toContain("-runtime.startUnconfirmed, runtime.reread, !menu.stop");
    } finally {
      finish();
    }
  });
  it("copy submenu, open project, restart; fork only with session-fork", async () => {
    const useApp = await seed();
    const openPage = vi.fn();
    useApp.setState({ openPage } as never);
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const items = labels(agentMenu(session("a"), t, "local"));
    expect(items).toEqual(expect.arrayContaining(["menu.open", "menu.copy", "menu.restart"]));
    const open = staticSubmenu(find(agentMenu(session("a"), t, "local"), "menu.open")!.submenu);
    expect(labels(open)).toEqual(["menu.openFiles", "agentPage.open", "menu.openProject", "projects.page.communications"]);
    find(open, "projects.page.communications")!.onSelect();
    expect(openPage).toHaveBeenCalledWith("projects.page", { project: "p1", tab: "communications", focus: "a", host: "local" });
    expect(items).not.toContain("menu.forkAgent");
    expect(items).not.toContain("menu.markRead");
    expect(labels(staticSubmenu(find(agentMenu(session("a"), t, "local"), "menu.copy")!.submenu))).toEqual(["menu.copyName", "menu.copyCwd", "menu.copyId"]);
    await seed(["session-fork"]);
    expect(labels(agentMenu(session("a"), t, "local"))).toContain("menu.forkAgent");
    // Offline: no restart.
    const offline = agentMenu(session("a", { status: "offline" }), t, "local");
    expect(labels(offline)).not.toContain("menu.restart");
    expect(menuSnapshot(offline)).toContain("menu.start");
  });

  it("groups view-only actions apart from the runtime ones (owner 2026-10-16)", async () => {
    await seed(["session-fork"]);
    const unread = await import("../src/renderer/src/lib/turnUnread");
    unread.recordTurnEnd("a", { turnId: "t7", status: "completed" }, false);
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const entries = agentMenu(session("a"), t, "local");
    const groups = menuSnapshot(entries);
    expect(groups).toEqual([
      "menu.open [menu.openFiles, agentPage.open, menu.openProject, projects.page.communications], menu.pin, menu.markRead, menu.copy [menu.copyName, menu.copyCwd, menu.copyId]",
      // A project member (lib/projectRoles, owner 2026-12-26: listed directly; without operator / Director features
      // only 移出项目, beside 归档).
      "menu.editInfo, menu.forkAgent",
      "!menu.stop, !menu.restart",
      "!projects.detach, !menu.archive",
    ]);
    expect(find(entries, "menu.stop")?.info).toBe("menu.runtimeOfflineInfo");
    expect(find(entries, "menu.restart")?.info).toBe("menu.runtimeRestartInfo");
    // No bookmark entry for an agent (pin instead).
    expect(groups.join(" ")).not.toContain("bookmarks.");
    find(agentMenu(session("a"), t, "local"), "menu.markRead")!.onSelect();
  });

  it("places Copy after the tray pin, moving it to Edit only when the view group is full", async () => {
    await seed(["session-fork", "owner-rotation", "session-delete", "asks-pause-v2"]);
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const refs = await import("../src/renderer/src/lib/refActions");
    const { registerAgentSettings } = await import("../src/renderer/src/lib/agentPageOpen");
    const unread = await import("../src/renderer/src/lib/turnUnread");
    const controller = new AbortController();
    registerAgentSettings(vi.fn(), controller.signal);
    const tray = vi.spyOn(refs, "refActionEntries").mockReturnValue([{ actionKey: "home.pin", label: "home.pin", onSelect: vi.fn() }]);
    const copy = "menu.copy [menu.copyName, menu.copyCwd, menu.copyId]";
    const snapshot = (inTray = false) => menuSnapshot(agentMenu(session("dir"), t, "local", { inTray }));
    try {
      expect(snapshot()[0]).toContain(`menu.pin, home.pin, ${copy}`);
      unread.recordTurnEnd("dir", { turnId: "t8", status: "completed" }, false);
      const groups = snapshot();
      expect(groups[0]).toMatch(/menu.pin, home.pin, menu.markRead$/);
      expect(groups[1]).toBe(`${copy}, menu.editInfo, menu.editOther`);
      expect(groups[2]).toBe("menu.forkAgent, projects.changeDirector");
      // The Director's 移出项目 is greyed with why, beside 归档 (lib/projectRoles).
      expect(groups.at(-1)).toBe("-projects.detach, !menu.archive, !menu.delete");
      expect(snapshot(true)[0]).toContain(`menu.pin, menu.markRead, ${copy}`);
    } finally {
      unread.markReadOn("local", "dir");
      tray.mockRestore();
      controller.abort();
    }
  });

  it("mentions the recovery copy only for a Claude agent on a host with delete-keeps-recovery-copy (cutex 2B)", async () => {
    const claude = (id: string, busy = false) => ({ ...session(id, { busy }), native: { schema: { protocol: "claude-app-server-subset" } } }) as unknown as SessionResource;
    const app = await seed(["session-delete"]);
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const dialogs = await import("../src/renderer/src/lib/contextMenu");
    const confirm = vi.spyOn(dialogs, "confirmPermanentDelete").mockResolvedValue(false);
    const asked = (agent: SessionResource) => {
      find(agentMenu(agent, t, "local"), "menu.delete")!.onSelect();
      return confirm.mock.lastCall?.[0];
    };
    try {
      // r348 and older: no flag, so even a Claude agent gets the neutral line (its transcript stays untouched there).
      expect(asked(claude("a"))).toBe("menu.deleteConfirm(A)");
      expect(asked(claude("a", true))).toBe("menu.deleteConfirmBusy(A)");
      app.setState({ features: new Set(["session-delete", "delete-keeps-recovery-copy"]) });
      expect(asked(claude("a"))).toBe("menu.deleteConfirmKept(A)");
      expect(asked(claude("a", true))).toBe("menu.deleteConfirmBusyKept(A)");
      // The flag covers Claude agents only: a Codex agent stays neutral.
      expect(asked(session("a"))).toBe("menu.deleteConfirm(A)");
      expect(asked(session("a", { busy: true }))).toBe("menu.deleteConfirmBusy(A)");
    } finally {
      confirm.mockRestore();
    }
  });

  it("keeps permanent delete last, red and confirmed online, offline, busy and archived", async () => {
    const app = await seed(["session-delete"]);
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const dialogs = await import("../src/renderer/src/lib/contextMenu");
    const confirm = vi.spyOn(dialogs, "confirmPermanentDelete").mockResolvedValue(false);
    const remove = vi.spyOn(app.getState(), "deleteSession");
    try {
      for (const agent of [session("a"), session("a", { status: "offline" }), session("a", { busy: true })]) {
        const entries = agentMenu(agent, t, "local");
        // A project member's 移出项目 joins the group; 永久删除 stays last.
        expect(menuSnapshot(entries).at(-1)).toBe("!projects.detach, !menu.archive, !menu.delete");
        expect(find(entries, "menu.more")).toBeUndefined();
        const action = find(entries, "menu.delete")!;
        expect(action.submenu).toBeUndefined();
        action.onSelect();
        expect(confirm).toHaveBeenLastCalledWith(agent.runtime.activeTurnId ? "menu.deleteConfirmBusy(A)" : "menu.deleteConfirm(A)", {
          ok: "menu.delete", cancel: "dialog.cancel",
        });
      }
      expect(confirm).toHaveBeenCalledTimes(3);
      expect(remove).not.toHaveBeenCalled();
      const archived = { ...session("a", { status: "offline" }), lifecycle: "retired" } as const;
      expect(menuSnapshot(agentMenu(archived, t, "local")).at(-1)).toBe("menu.restore, !menu.delete");
      expect(menuSnapshot(agentMenu({ ...archived, archiveKind: "permanent" }, t, "local")).at(-1))
        .toBe("-agentLifecycle.permanentlyRetired, -menu.restore, !menu.delete");
      app.setState({ features: new Set(["desktop:restricted", "session-delete"]) });
      const restricted = agentMenu(session("a"), t, "local");
      expect(find(restricted, "menu.delete")).toBeUndefined();
      expect(menuSnapshot(restricted)[0]).toContain("menu.copy [menu.copyName, menu.copyId]");
    } finally {
      confirm.mockRestore();
      remove.mockRestore();
    }
  });

  it("编辑信息… holds the display name (显示名称 folded in); /rename keeps its own dialog texts", async () => {
    await seed();
    const dialogs = await import("../src/renderer/src/lib/contextMenu");
    const info = vi.spyOn(dialogs, "agentInfoDialog").mockResolvedValue(null);
    const prompt = vi.spyOn(dialogs, "promptDialog").mockResolvedValue(null);
    const { agentMenu, renameAgent } = await import("../src/renderer/src/lib/menus");
    try {
      const named = { ...session("a"), displayName: "Shown", displayNameOverride: "Shown", formalAgentName: "formal-a" } as SessionResource;
      const menu = agentMenu(named, t, "local");
      expect(find(menu, "menu.displayName")).toBeUndefined();
      expect(find(menu, "menu.rename")).toBeUndefined();
      await find(menu, "menu.editInfo")!.onSelect();
      await vi.waitFor(() => expect(info).toHaveBeenCalled());
      expect((info.mock.calls.at(-1) as unknown[])[4]).toMatchObject({ realName: "formal-a", ownName: "formal-a" });
      // /rename without a value: the same words, now as the prompt's hint.
      await renameAgent(named, t, undefined, "local");
      expect(prompt).toHaveBeenLastCalledWith("menu.displayName", "Shown", { placeholder: "formal-a", hint: "menu.displayNameHint(formal-a)" });
      await renameAgent(session("b"), t, undefined, "local");
      expect(prompt).toHaveBeenLastCalledWith("menu.displayName", "B", { placeholder: undefined, hint: "menu.displayNameHintNoFormal" });
    } finally { info.mockRestore(); prompt.mockRestore(); }
  });

  it("Claude tools live on the agent page only; 分叉… only when a Profile is chosen first", async () => {
    await seed(["session-fork"]);
    const { agentMenu, agentSettingsParts } = await import("../src/renderer/src/lib/menus");
    const claude = { ...session("a"), runtimeDefaults: { claudeAllowWrite: false, claudeAllowExec: true } } as unknown as SessionResource;
    const menu = agentMenu(claude, t, "local");
    expect(find(menu, "menu.claudeTools")).toBeUndefined();
    expect(find(menu, "menu.agentSettings")).toBeUndefined();
    const inside = agentSettingsParts(claude, t, "local").claude;
    expect(inside.map((e) => [e.label, e.hint ?? null, !!e.note])).toEqual([["menu.claudeTools", null, true], ["menu.claudeWrite", "menu.off", false], ["menu.claudeExec", "menu.on", false]]);
    expect(inside.some((e) => e.submenu)).toBe(false);
    // Not a Claude agent: nothing to hold, no 设置 row.
    expect(find(agentMenu(session("a"), t, "local"), "menu.agentSettings")).toBeUndefined();
    expect(find(agentMenu(session("a"), t, "local"), "menu.forkAgent")).toBeDefined();
    await seed(["session-fork", "session-fork-profile"]);
    expect(find(agentMenu(session("a"), t, "local"), "menu.forkAgent…")).toBeDefined();
  });

  it("暂停 / 只停收新委托 are worded apart and grouped away from view and runtime rows", async () => {
    await seed(["asks-pause-v2", "agent-pause"]);
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    const groups = labels(agentMenu(session("a"), t, "local")).join(" ").split(" | ").map((g) => g.split(" "));
    const pause = groups.find((g) => g.includes("menu.asksPause"))!;
    expect(pause).toEqual(["agentPause.pause", "menu.asksPause"]);
    // Notes live in the info mark, never in the label or a hover title.
    const row = find(agentMenu(session("a"), t, "local"), "menu.asksPause")!;
    expect([row.info, row.title]).toEqual(["menu.asksPauseHint", undefined]);
    const pauseRow = find(agentMenu(session("a"), t, "local"), "agentPause.pause")!;
    expect([pauseRow.info, pauseRow.title]).toEqual(["agentPause.pauseHintNow", undefined]);
  });

  it("标为已读 with a turn mark", async () => {
    await seed();
    const unread = await import("../src/renderer/src/lib/turnUnread");
    unread.recordTurnEnd("a", { turnId: "t9", status: "failed" }, false);
    const { agentMenu } = await import("../src/renderer/src/lib/menus");
    find(agentMenu(session("a"), t, "local"), "menu.markRead")!.onSelect();
    expect("a" in unread.getTurnMarks()).toBe(false);
  });
});
