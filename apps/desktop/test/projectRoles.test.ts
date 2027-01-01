// 更换主管… / 设为主管… / 设为副主管 / 移出项目 in an agent's own menu (lib/projectRoles, owner 2026-12-26: listed directly,
// no 在项目「X」中 › submenu): the management rows and the danger row a member and the Director get, each naming the
// project in its ⓘ, the picker they open, an operator told to give that up first, and 移出项目 on the current revision.
import { afterEach, describe, expect, it, vi } from "vitest";
const fx = vi.hoisted(() => ({ mutation: vi.fn(async () => ({})) }));
vi.mock("../src/renderer/src/bridge", () => {
  const api = new Proxy({}, { get: (_t, key) => (key === "then" ? undefined : key === "projectMutation" ? fx.mutation : () => Promise.resolve(null)) });
  return { api, apiFor: () => api, bridge: { api, apiFor: () => api, on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (s: string) => s };
});
import { useApp } from "../src/renderer/src/store";
import type { MenuAction, MenuEntry } from "../src/renderer/src/lib/contextMenu";
import { projectRoleEntries, withPageRows } from "../src/renderer/src/lib/projectRoles";

const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}(${Object.values(v).join(",")})` : k);
const session = (id: string, lifecycle = "active") => ({ cutexSessionId: id, displayName: id.toUpperCase(), lifecycle, revision: 1, runtime: { status: "online", activeTurnId: null, runtimeGeneration: 1 } });
function seed(features: string[], director: string | null = "boss") {
  const open = vi.fn();
  useApp.setState({
    features: new Set(features),
    openPage: open,
    refreshHostSidebar: vi.fn(async () => {}),
    sidebar: {
      active: [session("boss"), session("ann"), session("dep")], retired: [],
      hostRows: { boss: { projectId: "p1" }, ann: { projectId: "p1" }, dep: { projectId: "p1" } },
      projectOperators: { p1: ["dep"] },
      projects: { projects: [{ project_id: "p1", lifecycle: "active", director_cutex_session_id: director, authority_epoch: 4, project_revision: 9, presentation: { display_name: "Proj" } }] },
    } as never,
  } as never);
  return open;
}
const rows = (entries: MenuEntry[]) => entries.filter((e): e is MenuAction => !!e && e !== "separator");
const groups = (id: string, lifecycle?: string) => {
  const g = projectRoleEntries(session(id, lifecycle) as never, "local", t);
  return { manage: rows(g.manage), danger: rows(g.danger) };
};
const labels = (entries: MenuAction[]) => entries.map((e) => e.label);
afterEach(() => useApp.setState({ features: new Set(), sidebar: null } as never));

describe("projectRoleEntries", () => {
  it("a member: 设为主管… · 设为副主管 to manage, 移出项目 to the danger group, no submenu; 设为主管… opens the picker with it chosen", () => {
    const open = seed(["owner-rotation"]);
    const { manage, danger } = groups("ann");
    expect(labels(manage)).toEqual(["projects.roles.makeDirector", "projects.setOperator"]);
    expect(labels(danger)).toEqual(["projects.detach"]);
    expect([...manage, ...danger].some((e) => e.submenu)).toBe(false);
    // The ⓘ names the project: the label alone does not say which one.
    expect(manage.map((e) => e.info)).toEqual(["projects.roles.makeDirectorInfo(Proj)", "projects.roles.setOperatorInfo(Proj)"]);
    expect(danger[0]!.info).toBe("projects.roles.detachInfo(Proj)");
    expect(manage.map((e) => e.actionKey)).toEqual(["setDirector", "setOperator"]);
    manage[0]!.onSelect!();
    expect(open).toHaveBeenCalledWith("projects.page", { project: "p1", tab: "members", pick: "director", successor: "ann" });
  });

  it("an operator is told to give that up first; its row says 取消副主管 for this project", () => {
    seed(["owner-rotation"]);
    const { manage } = groups("dep");
    expect(manage[0]).toMatchObject({ disabled: true, title: "projects.roles.operatorFirst" });
    expect(manage[1]).toMatchObject({ label: "projects.revokeOperator", info: "projects.roles.revokeOperatorInfo(Proj)" });
  });

  it("the Director: 更换主管… opening the picker, 移出项目 greyed with why; nothing to manage without owner-rotation", () => {
    const open = seed(["owner-rotation"]);
    const { manage, danger } = groups("boss");
    expect(labels(manage)).toEqual(["projects.changeDirector"]);
    expect(manage[0]).toMatchObject({ actionKey: "changeDirector", info: "projects.roles.changeDirectorInfo(Proj)" });
    manage[0]!.onSelect!();
    expect(open).toHaveBeenCalledWith("projects.page", { project: "p1", tab: "members", pick: "director" });
    expect(danger).toEqual([expect.objectContaining({ actionKey: "detachMember", disabled: true, title: "projects.detachDirectorBlocked(Proj)" })]);
    seed([]);
    expect(groups("boss").manage).toEqual([]);
  });

  it("no Director yet: 设为主管… needs project-optional-director", () => {
    seed([], null);
    expect(labels(groups("ann").manage)).not.toContain("projects.roles.makeDirector");
    seed(["project-optional-director"], null);
    expect(groups("ann").manage[0]).toMatchObject({ label: "projects.roles.makeDirector", info: "projects.roles.makeFirstDirectorInfo(Proj)" });
  });

  it("not for a restricted connection, an archived agent or an independent one", () => {
    const none = { manage: [], danger: [] };
    seed(["owner-rotation", "desktop:restricted"]);
    expect(groups("ann")).toEqual(none);
    seed(["owner-rotation"]);
    expect(groups("ann", "retired")).toEqual(none);
    expect(groups("solo")).toEqual(none);
  });

  it("移出项目 is armed and sends detach_member on the project's current revision", async () => {
    seed(["owner-rotation"]);
    const detach = groups("ann").danger[0]!;
    expect(detach).toMatchObject({ danger: true, armed: "projects.detachArmed(ANN)" });
    await detach.onSelect!();
    await vi.waitFor(() => expect(fx.mutation).toHaveBeenCalledWith("p1", { authorityEpoch: 4, projectRevision: 9 }, { kind: "detach_member", cutex_session_id: "ann" }));
  });

  it("the 项目 page's member rows take the agent menu's places: 移出项目 stays beside 归档, the ⓘ is kept, 清除主管 joins the danger group before 移出项目", () => {
    const page = (key: string | undefined, label: string, info?: string, danger?: boolean): MenuAction => ({ actionKey: key, label, info, danger, onSelect: () => {} });
    const agent: MenuEntry[] = [page(undefined, "menu.editInfo"), page("setDirector", "agent.make", "info.make"), page("setOperator", "agent.op", "info.op"), "separator", page("detachMember", "agent.detach", "info.detach"), page(undefined, "menu.archive")];
    const show = (entries: MenuEntry[]) => entries.map((e) => (e === "separator" ? "|" : e ? `${e.label}${e.info ? `(${e.info})` : ""}` : ""));
    const own: MenuEntry[] = [page("setOperator", "page.op"), page("setDirector", "page.make"), page("clearDirector", "page.clear", undefined, true), page("detachMember", "page.detach")];
    expect(show(withPageRows(own, agent))).toEqual(["menu.editInfo", "page.make(info.make)", "page.op(info.op)", "|", "page.clear", "page.detach(info.detach)", "menu.archive"]);
    // A page row that is not dangerous, or a menu with no 移出项目 to sit beside, still goes on top.
    expect(show(withPageRows([page(undefined, "page.other"), page("detachMember", "page.detach")], agent))).toEqual(["page.other", "|", "menu.editInfo", "agent.make(info.make)", "agent.op(info.op)", "|", "page.detach(info.detach)", "menu.archive"]);
    expect(show(withPageRows([page("clearDirector", "page.clear", undefined, true)], [page(undefined, "menu.editInfo")]))).toEqual(["page.clear", "|", "menu.editInfo"]);
    // Nothing of its own left: no leading separator.
    expect(withPageRows([page("detachMember", "page.detach")], agent)[0]).toMatchObject({ label: "menu.editInfo" });
  });
});
