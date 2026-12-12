import { describe, expect, it } from "vitest";
import type { ProjectSummary, ProjectsResponse } from "@cutex-desktop/protocol";
import { createProject, createWithFreeId, ensureNewProject, suggestedProjectDir, existingProjectChoice, freeProjectId, isProjectIdTakenError, ProjectDirectoryError, ProjectIdUnavailableError, projectNameMatch, ProjectNameTakenError, sameProjectElsewhere, slugifyProjectId, type NewProjectSpec } from "./projectCreate";

const summary = (id: string, name: string, patch: Partial<ProjectSummary> = {}): ProjectSummary => ({
  project_id: id,
  authority_epoch: 0,
  director_cutex_session_id: null,
  presentation: { display_name: name, badge_label: name.slice(0, 2), color: "cyan" },
  active_member_count: 0,
  lifecycle: "active",
  project_revision: 1,
  ...patch,
});
const list = (projects: ProjectSummary[], archived: ProjectSummary[] = []): ProjectsResponse => ({ schema: "v1", projects, archived_projects: archived });
const spec = (id = "reader", name = "Reader"): NewProjectSpec => ({ id, presentation: { display_name: name, badge_label: "RE", color: "cyan" }, workspaceRoot: "E:\\Project (Beta)\\Reader", director: null });

describe("existingProjectChoice", () => {
  it("creates when the id is free", () => {
    expect(existingProjectChoice(list([summary("other", "Other")]), "reader", "Reader")).toEqual({ kind: "create" });
    expect(existingProjectChoice(null, "reader", "Reader")).toEqual({ kind: "create" });
  });
  it("reuses an empty project of the same name", () => {
    expect(existingProjectChoice(list([summary("reader", "Reader")]), "reader", " reader ")).toEqual({ kind: "reuse", projectId: "reader" });
  });
  it("refuses a project with members, a Director, another name or archived", () => {
    expect(existingProjectChoice(list([summary("reader", "Reader", { active_member_count: 1 })]), "reader", "Reader").kind).toBe("taken");
    expect(existingProjectChoice(list([summary("reader", "Reader", { director_cutex_session_id: "d" })]), "reader", "Reader").kind).toBe("taken");
    expect(existingProjectChoice(list([summary("reader", "Reader!")]), "reader", "Reader").kind).toBe("taken");
    expect(existingProjectChoice(list([], [summary("reader", "Reader", { lifecycle: "archived" })]), "reader", "Reader").kind).toBe("taken");
  });
});

describe("isProjectIdTakenError", () => {
  it("recognises cutex's create_project conflict", () => {
    expect(isProjectIdTakenError(new Error("conflict: conflict: project_id_already_used"))).toBe(true);
    expect(isProjectIdTakenError(new Error("persistence_unavailable"))).toBe(false);
  });
});

function host(initial: ProjectSummary[] = [], archived: ProjectSummary[] = [], tombstones: string[] = []) {
  let projects = [...initial];
  const calls: string[] = [];
  let failNext: Error | null = null;
  let landAnyway = false;
  const deps = {
    listProjects: async () => {
      calls.push("list");
      return list(projects, archived);
    },
    create: async (s: NewProjectSpec) => {
      calls.push(`create(${s.id})`);
      await Promise.resolve();
      if ([...projects, ...archived].some((p) => p.project_id === s.id) || tombstones.includes(s.id)) throw new Error("conflict: conflict: project_id_already_used");
      if (failNext) {
        const e = failNext;
        failNext = null;
        if (landAnyway) projects.push(summary(s.id, s.presentation.display_name));
        throw e;
      }
      projects.push(summary(s.id, s.presentation.display_name));
    },
  };
  return {
    deps,
    calls,
    fail(e: Error, lands = false) {
      failNext = e;
      landAnyway = lands;
    },
  };
}

describe("ensureNewProject", () => {
  it("creates once when two submits run at the same time", async () => {
    const h = host();
    const [a, b] = await Promise.all([ensureNewProject(h.deps, "host-a", spec()), ensureNewProject(h.deps, "host-a", spec())]);
    expect(a).toEqual({ projectId: "reader", outcome: "created" });
    expect(b).toEqual(a);
    expect(h.calls.filter((c) => c.startsWith("create"))).toEqual(["create(reader)"]);
  });
  it("a later submit reuses the project it created instead of creating again", async () => {
    const h = host();
    await ensureNewProject(h.deps, "host-a", spec());
    await expect(ensureNewProject(h.deps, "host-a", spec())).resolves.toEqual({ projectId: "reader", outcome: "reused" });
    expect(h.calls.filter((c) => c.startsWith("create"))).toHaveLength(1);
  });
  it("other hosts are independent", async () => {
    const h = host();
    await Promise.all([ensureNewProject(h.deps, "local", spec("chores", "Chores")), ensureNewProject(h.deps, "host-a", spec("chores", "Chores")).catch(() => null)]);
    expect(h.calls.filter((c) => c.startsWith("create"))).toHaveLength(2);
  });
  it("refuses an id used by a project with members without calling create", async () => {
    const h = host([summary("reader", "Reader", { active_member_count: 2 })]);
    await expect(ensureNewProject(h.deps, "host-a", spec())).rejects.toBeInstanceOf(ProjectNameTakenError);
    expect(h.calls).toEqual(["list"]);
  });
  it("a create that landed but answered an error is used, not repeated", async () => {
    const h = host();
    h.fail(new Error("persistence_unavailable: store write"), true);
    await expect(ensureNewProject(h.deps, "host-a", spec())).resolves.toEqual({ projectId: "reader", outcome: "created" });
  });
  it("cutex's duplicate refusal for an id the list does not show (a removed project's tombstone): the next id", async () => {
    const h = host([], [], ["reader"]);
    await expect(ensureNewProject(h.deps, "host-a", spec())).resolves.toEqual({ projectId: "reader-2", outcome: "created" });
    expect(h.calls).toEqual(["list", "list", "create(reader)", "list", "create(reader-2)"]);
  });
  it("an archived project of the same name keeps its id; the new one gets the next free id, same name (owner 12-09: 「测试」)", async () => {
    const id = slugifyProjectId("测试");
    const h = host([], [summary(id, "测试", { lifecycle: "archived" }), summary(`${id}-2`, "测试旧", { lifecycle: "archived" })]);
    await expect(ensureNewProject(h.deps, "host-a", spec(id, "测试"))).resolves.toEqual({ projectId: `${id}-3`, outcome: "created" });
    expect(h.calls.filter((c) => c.startsWith("create"))).toEqual([`create(${id}-3)`]);
  });
  it("another name's project on the plain id: the new one just takes the next id", async () => {
    const h = host([summary("reader", "Reader!", { active_member_count: 3 })]);
    await expect(ensureNewProject(h.deps, "host-a", spec())).resolves.toEqual({ projectId: "reader-2", outcome: "created" });
  });
  it("a refusal on every id tried stops after four creates, with the code kept", async () => {
    const h = host([], [], ["reader", "reader-2", "reader-3", "reader-4", "reader-5"]);
    const e = await ensureNewProject(h.deps, "host-a", spec()).catch((x) => x);
    expect(e).toBeInstanceOf(ProjectIdUnavailableError);
    expect(isProjectIdTakenError(e)).toBe(true);
    expect(h.calls.filter((c) => c.startsWith("create"))).toEqual(["create(reader)", "create(reader-2)", "create(reader-3)", "create(reader-4)"]);
  });
  it("passes other errors through", async () => {
    const h = host();
    h.fail(new Error("invalid_request: workspace root"));
    await expect(ensureNewProject(h.deps, "host-a", spec())).rejects.toThrow("workspace root");
  });
});

describe("sameProjectElsewhere", () => {
  const hosts = [
    { hostId: "local", projects: list([summary("chores", "Chores")]) },
    { hostId: "host-a", projects: list([summary("reader", "Reader"), summary("chores", "Chores")]) },
  ];
  it("finds the name on another host only", () => {
    expect(sameProjectElsewhere(hosts, "local", "reader")).toEqual({ hostId: "host-a", projectId: "reader", displayName: "Reader" });
    expect(sameProjectElsewhere(hosts, "host-a", "Reader")).toBeNull();
    expect(sameProjectElsewhere(hosts, "host-a", "Chores")?.hostId).toBe("local");
    expect(sameProjectElsewhere(hosts, "local", " ")).toBeNull();
  });
});

describe("createProject", () => {
  const capture = () => {
    const ops: unknown[] = [];
    return { ops, api: { projectMutation: async (_id: string, _expected: unknown, op: unknown) => void ops.push(op) } };
  };
  it("asks cutex to create a missing directory only when told to and a directory is given", async () => {
    const a = capture();
    await createProject(a.api, { ...spec(), createDirectory: true }, true);
    expect(a.ops[0]).toMatchObject({ kind: "create_project", workspace_root: "E:\\Project (Beta)\\Reader", create_workspace_root: true });
    const b = capture();
    await createProject(b.api, spec(), true);
    expect(b.ops[0]).not.toHaveProperty("create_workspace_root");
    const c = capture();
    await createProject(c.api, { ...spec(), workspaceRoot: null, createDirectory: true }, true);
    expect(c.ops[0]).not.toHaveProperty("create_workspace_root");
  });
});

describe("a new project's name on this host (owner 2026-12-09)", () => {
  it("projectNameMatch: active (empty = reusable) before archived; none for another name", () => {
    expect(projectNameMatch(list([summary("x", "Reader")]), " reader ")).toMatchObject({ kind: "active", reusable: true });
    expect(projectNameMatch(list([summary("x", "Reader", { active_member_count: 1 })]), "Reader")).toMatchObject({ kind: "active", reusable: false });
    expect(projectNameMatch(list([], [summary("old", "Reader", { lifecycle: "archived" })]), "Reader")).toMatchObject({ kind: "archived", project: { project_id: "old" } });
    expect(projectNameMatch(list([summary("reader", "Other")]), "Reader")).toEqual({ kind: "none" });
    expect(projectNameMatch(list([summary("x", "Reader")]), "  ")).toEqual({ kind: "none" });
  });
  it("freeProjectId: the plain id when free, else the first free -N over active, archived and refused ids", () => {
    expect(freeProjectId(null, "Reader")).toBe("reader");
    expect(freeProjectId(list([summary("reader", "A")], [summary("reader-2", "B")]), "Reader")).toBe("reader-3");
    expect(freeProjectId(list([]), "Reader", new Set(["reader"]))).toBe("reader-2");
  });
  it("a suffixed id does not tie unrelated projects together on other hosts; the same name still finds it", () => {
    // Here 「Reader」 became reader-2 (an archived Reader holds reader). Elsewhere a project named 「Reader 2」 has the plain
    // id reader-2: a new 「Reader 2」 here is not matched to this host's 「Reader」 by id, only by name.
    const hosts = [{ hostId: "a", projects: list([summary("reader-2", "Reader")]) }, { hostId: "b", projects: list([summary("reader-2", "Reader 2")]) }];
    expect(sameProjectElsewhere(hosts, "c", "Reader")).toMatchObject({ hostId: "a", projectId: "reader-2" });
    expect(sameProjectElsewhere(hosts, "b", "Reader")).toMatchObject({ hostId: "a" });
    expect(sameProjectElsewhere([hosts[0]!], "c", "Reader 3")).toBeNull();
    // Typing 「Reader 2」 elsewhere: host a's reader-2 is its 「Reader」 with a suffix, not a 「Reader 2」.
    expect(sameProjectElsewhere([hosts[0]!], "c", "Reader 2")).toBeNull();
    // A renamed project keeps matching by its plain id.
    expect(sameProjectElsewhere([{ hostId: "a", projects: list([summary("reader-2", "Renamed")]) }], "c", "Reader 2")).toMatchObject({ projectId: "reader-2" });
  });
  it("createWithFreeId: a directory failure after the project exists is passed on as is", async () => {
    const deps = { listProjects: async () => list([]), create: async (s: NewProjectSpec) => { throw new ProjectDirectoryError(s.id, new Error("root")); } };
    await expect(createWithFreeId(deps, spec())).rejects.toBeInstanceOf(ProjectDirectoryError);
  });
});

describe("suggestedProjectDir (owner 2026-12-09)", () => {
  it("joins the host's home, cutex-projects and the name with the host's separator", () => {
    expect(suggestedProjectDir("C:\\Users\\me", "测试")).toBe("C:\\Users\\me\\cutex-projects\\测试");
    expect(suggestedProjectDir("/home/me/", "Reader")).toBe("/home/me/cutex-projects/Reader");
    expect(suggestedProjectDir("/Users/me", "a/b: c?")).toBe("/Users/me/cutex-projects/a-b- c-");
  });
  it("none without a home or a usable name", () => {
    expect(suggestedProjectDir(null, "Reader")).toBeNull();
    expect(suggestedProjectDir("/home/me", "  ")).toBeNull();
    expect(suggestedProjectDir("/home/me", "..")).toBeNull();
  });
});
