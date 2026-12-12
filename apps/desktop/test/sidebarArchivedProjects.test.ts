// Archived projects in the sidebar (owner report 2026-12-06): a member whose project is archived used to rebuild the
// project as a live group from its host row's project name (lib/sidebar buildSidebar). Now archived projects (in
// `archived_projects`, or `lifecycle: "archived"` from an older / mid-archive host) are never a group; such members are
// under 独立智能体 tagged 项目已归档; a project missing from a loaded list tags 项目未列出; an unknown lifecycle keeps its code.
import { describe, expect, it } from "vitest";
import type { ProjectSummary, SessionResource } from "@cutex-desktop/protocol";
import { buildSidebar } from "../src/renderer/src/lib/sidebar";
import type { SidebarSnapshot } from "../src/shared/ipc";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";

const session = (id: string) => ({ cutexSessionId: id, displayName: id, lifecycle: "active", retiredAt: null, profile: null, runtime: { status: "offline", activeTurnId: null }, activity: null, createdAt: null, updatedAt: null, groups: [] }) as unknown as SessionResource;
const row = (id: string, projectId: string | null, projectName?: string) => ({ id, name: id, kind: "Agent", hostId: "h", profile: null, projectId, projectName, cwd: null, state: "", generation: 1, nativeId: null });
const summary = (id: string, lifecycle: string): ProjectSummary => ({ project_id: id, authority_epoch: 1, presentation: { display_name: `name-${id}`, badge_label: "X", color: "cyan" }, active_member_count: 1, lifecycle });

function build(projects: SidebarSnapshot["projects"], members: [string, string | null, string?][]) {
  return buildSidebar({
    active: members.map(([id]) => session(id)),
    retired: [],
    projects,
    hostRows: Object.fromEntries(members.map(([id, p, name]) => [id, row(id, p, name)])),
  } as SidebarSnapshot);
}
const projectIds = (m: ReturnType<typeof build>) => m.groups.filter((g) => g.kind === "project").map((g) => g.id);
const independent = (m: ReturnType<typeof build>) => m.groups.find((g) => g.kind === "independent");

describe("archived projects are not sidebar groups", () => {
  it.each([
    ["in archived_projects", { schema: "x", projects: [summary("live", "active")], archived_projects: [summary("old", "archived")] }],
    ["listed with lifecycle archived (older host)", { schema: "x", projects: [summary("live", "active"), summary("old", "archived")] }],
  ])("%s: its unarchived member is under 独立智能体, tagged 项目已归档", (_, projects) => {
    const m = build(projects, [["a", "live"], ["left", "old", "cutex-side"]]);
    expect(projectIds(m)).toEqual(["live"]);
    const left = independent(m)!.offline.find((r) => r.id === "left")!;
    expect(left.leftProject).toEqual({ id: "old", name: "name-old", reason: "archived" });
  });

  it("a project missing from a loaded list is not rebuilt from the member's project name (项目未列出)", () => {
    const m = build({ schema: "x", projects: [summary("live", "active")] }, [["a", "live"], ["gone", "ghost", "cutex-side"]]);
    expect(projectIds(m)).toEqual(["live"]);
    expect(independent(m)!.offline[0]!.leftProject).toEqual({ id: "ghost", name: "cutex-side", reason: "unlisted" });
  });

  it("before the project list loads, the host row's project name still groups (first paint, older hosts)", () => {
    const m = build(null, [["a", "p", "Project P"]]);
    expect(projectIds(m)).toEqual(["p"]);
    expect(m.groups[0]!.kind === "project" && m.groups[0]!.name).toBe("Project P");
  });

  it("an unknown project lifecycle keeps the project, with its code; known ones carry none", () => {
    const m = build({ schema: "x", projects: [summary("live", "active"), summary("cold", "frozen")] }, [["a", "live"], ["b", "cold"]]);
    const groups = m.groups.filter((g) => g.kind === "project");
    expect(groups.map((g) => g.id).sort()).toEqual(["cold", "live"]);
    expect(groups.find((g) => g.id === "cold")).toMatchObject({ lifecycleCode: "frozen" });
    expect(groups.find((g) => g.id === "live")).not.toHaveProperty("lifecycleCode");
  });

  it("the tag words exist in zh-CN, en and zh-Hant-CN; the unknown-state words carry the code", () => {
    for (const cat of [zhCN, en, zhHantCN] as Record<string, string>[]) {
      for (const k of ["sidebar.leftProject.archived", "sidebar.leftProject.archivedTip", "sidebar.leftProject.unlisted", "sidebar.leftProject.unlistedTip", "sidebar.projectLifecycleOther"]) expect(cat[k], k).toBeTruthy();
      expect(cat["sidebar.projectLifecycleOther"]).toContain("{code}");
      expect(cat["sidebar.leftProject.archivedTip"]).toContain("{name}");
    }
  });
});
