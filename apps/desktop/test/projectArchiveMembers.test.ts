// 「同时归档成员」 (cutex project-archive-members, dsh-runtime fix/project-archive-members-r320): the box only on hosts that
// report it, the request body (`archive_members: true` checked, omitted unchecked), one action id per confirm reused by
// the retry after a lost reply (identical request), a refusal never retried, the member_changes list with unknown codes
// raw, and the restore path not restoring the Director separately. lib/projectArchive, lib/projectMemberChanges,
// shared/projectMutationAction.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionResource } from "@cutex-desktop/protocol";

const mock = vi.hoisted(() => {
  const calls: { id: string; expected: unknown; op: unknown; opts: unknown }[] = [];
  const answers: (() => unknown)[] = [];
  const projectMutation = vi.fn(async (id: string, expected: unknown, op: unknown, opts?: unknown) => {
    calls.push({ id, expected, op: structuredClone(op), opts: structuredClone(opts) });
    const next = answers.shift();
    return next ? next() : {};
  });
  return { calls, answers, projectMutation, confirms: [] as boolean[], dialogs: [] as { message: string; check?: { label: string; info?: string; detail?: string; checked: boolean } }[], notices: [] as string[] };
});

vi.mock("../src/renderer/src/bridge", () => ({ api: { projectMutation: mock.projectMutation }, apiFor: () => ({ projectMutation: mock.projectMutation }), bridge: { on: () => () => {} }, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/lib/contextMenu", async (orig) => ({
  ...(await orig<typeof import("../src/renderer/src/lib/contextMenu")>()),
  confirmDialog: vi.fn(async (message: string, _danger?: boolean, _labels?: unknown, check?: { label: string; checked: boolean }) => {
    mock.dialogs.push({ message, check });
    return mock.confirms.shift() ?? false;
  }),
  noticeDialog: vi.fn(async (message: string) => { mock.notices.push(message); }),
}));

await import("../src/renderer/src/store");
await import("../src/renderer/src/lib/projectArchive");

const t = ((key: string, vars?: Record<string, string | number>) => (vars ? `${key}(${Object.values(vars).join(",")})` : key)) as never;
const session = (id: string, retired = false) => ({ cutexSessionId: id, displayName: id.toUpperCase(), lifecycle: retired ? "retired" : "active", revision: 1, runtime: { status: "online", activeTurnId: null, runtimeGeneration: 1 } }) as unknown as SessionResource;
const EXPECTED = { authorityEpoch: 1, projectRevision: 4 };

async function setup(features: string[], snapshot: { active?: SessionResource[]; retired?: SessionResource[] } = {}) {
  const { useApp } = await import("../src/renderer/src/store");
  const notify = vi.fn();
  useApp.setState({
    hosts: { active: "local" } as never,
    features: new Set(features) as never,
    sidebar: { active: snapshot.active ?? [], retired: snapshot.retired ?? [], hostRows: {}, projects: { projects: [], archived_projects: [] } } as never,
    byHost: {} as never,
    services: [],
    refreshHostSidebar: vi.fn(async () => {}) as never,
    notify: notify as never,
  });
  return { notify };
}

beforeEach(() => {
  mock.calls.length = 0;
  mock.answers.length = 0;
  mock.confirms.length = 0;
  mock.dialogs.length = 0;
  mock.notices.length = 0;
});

describe("the confirm", () => {
  it("offers 「同时归档成员」 (checked, with its (i)) only where the host reports project-archive-members", async () => {
    const { confirmProjectArchive } = await import("../src/renderer/src/lib/projectArchive");
    await setup(["project-archive-members"]);
    mock.confirms.push(true);
    const yes = await confirmProjectArchive({ displayName: "P", memberCount: 3, director: session("dir"), hostId: "local", t });
    expect(mock.dialogs[0]!.check).toMatchObject({ label: "projects.archiveWithMembers", info: "projects.archiveWithMembersInfo", checked: true });
    expect(yes).toMatchObject({ ok: true, withMembers: true, withDirector: false });
    expect(yes.actionId).toMatch(/^desktop-[0-9a-f-]{36}$/);

    await setup([]);
    mock.confirms.push(true);
    const old = await confirmProjectArchive({ displayName: "P", memberCount: 3, director: session("dir"), hostId: "local", t });
    expect(mock.dialogs[1]!.check?.label).toBe("projects.archiveWithDirector(DIR)");
    expect(old).toMatchObject({ ok: true, withMembers: false, withDirector: true });
  });

  it("each confirm has its own action id; no members, no box", async () => {
    const { confirmProjectArchive } = await import("../src/renderer/src/lib/projectArchive");
    await setup(["project-archive-members"]);
    mock.confirms.push(true, true);
    const a = await confirmProjectArchive({ displayName: "P", memberCount: 0, director: null, hostId: "local", t });
    const b = await confirmProjectArchive({ displayName: "P", memberCount: 0, director: null, hostId: "local", t });
    expect(mock.dialogs[0]!.check).toBeUndefined();
    expect(a.withMembers).toBe(false);
    expect(a.actionId).not.toBe(b.actionId);
  });
});

describe("the request", () => {
  it("checked: archive_members true; unchecked: the field omitted; both with the confirm's id", async () => {
    const { archiveProject } = await import("../src/renderer/src/lib/projectArchive");
    await setup(["project-archive-members"]);
    const id = "desktop-11111111-2222-4333-8444-555555555555";
    await archiveProject({ hostId: "local", projectId: "p", displayName: "P", expected: EXPECTED, directorId: "dir", withDirector: false, withMembers: true, actionId: id, t });
    await archiveProject({ hostId: "local", projectId: "p", displayName: "P", expected: EXPECTED, directorId: "dir", withDirector: false, withMembers: false, actionId: id, t });
    expect(mock.calls[0]).toEqual({ id: "p", expected: EXPECTED, op: { kind: "archive", archive_members: true }, opts: { actionId: id } });
    expect(mock.calls[1]!.op).toEqual({ kind: "archive" });
    expect(Object.keys(mock.calls[1]!.op as object)).toEqual(["kind"]);
  });

  it("a lost reply: 重试 sends the identical request with the same action id", async () => {
    const { archiveProject } = await import("../src/renderer/src/lib/projectArchive");
    await setup(["project-archive-members"], { active: [session("a")] });
    mock.answers.push(() => { throw new Error("Error invoking remote method 'cutex-desktop:invoke': Error: outcome_unknown: gateway_timeout"); }, () => ({ member_changes: [{ cutex_session_id: "a", action_id: "m", status: "archived" }] }));
    mock.confirms.push(true);
    const id = "desktop-aaaaaaaa-2222-4333-8444-555555555555";
    await archiveProject({ hostId: "local", projectId: "p", displayName: "P", expected: EXPECTED, directorId: null, withDirector: false, withMembers: true, actionId: id, t });
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[1]).toEqual(mock.calls[0]);
    expect(mock.dialogs.at(-1)!.message).toContain("projects.lifecycleUnknown");
  });

  it("a refusal is thrown, never retried; 稍后 after a lost reply throws it too", async () => {
    const { archiveProject } = await import("../src/renderer/src/lib/projectArchive");
    await setup(["project-archive-members"]);
    mock.answers.push(() => { throw new Error("project_revision_conflict: changed"); });
    await expect(archiveProject({ hostId: "local", projectId: "p", displayName: "P", expected: EXPECTED, directorId: null, withDirector: false, withMembers: true, t })).rejects.toThrow("project_revision_conflict");
    expect(mock.calls).toHaveLength(1);
    expect(mock.dialogs).toHaveLength(0);
    mock.answers.push(() => { throw new Error("outcome_unknown: timeout"); });
    mock.confirms.push(false);
    await expect(archiveProject({ hostId: "local", projectId: "p", displayName: "P", expected: EXPECTED, directorId: null, withDirector: false, withMembers: true, t })).rejects.toThrow("outcome_unknown");
    expect(mock.calls).toHaveLength(2);
  });
});

describe("the result", () => {
  it("lists the members not archived, with words for known reasons and raw unknown codes; a toast when all went", async () => {
    const { archiveProject } = await import("../src/renderer/src/lib/projectArchive");
    await setup(["project-archive-members"], { retired: [session("a", true)], active: [session("b"), session("c"), session("d")] });
    mock.answers.push(() => ({ member_changes: [
      { cutex_session_id: "a", action_id: "1", status: "archived" },
      { cutex_session_id: "b", action_id: "2", status: "skipped", reason: "project_member_open_delegations" },
      { cutex_session_id: "c", action_id: "3", status: "skipped", reason: "project_member_brand_new" },
      { cutex_session_id: "d", action_id: "4", status: "frozen" },
    ] }));
    await archiveProject({ hostId: "local", projectId: "p", displayName: "P", expected: EXPECTED, directorId: null, withDirector: false, withMembers: true, t });
    const text = mock.notices[0]!;
    expect(text).toContain("projects.memberChange.archiveHead(P,1,4)");
    expect(text).toContain("projects.memberChange.lineReason(B,projects.memberChange.skipped,projects.memberChange.reason.openDelegations)");
    expect(text).toContain("project_member_brand_new");
    expect(text).toContain("frozen");
    expect(text).not.toContain("(A,");

    const { notify } = await setup(["project-archive-members"], { retired: [session("a", true)] });
    mock.answers.push(() => ({ member_changes: [{ cutex_session_id: "a", action_id: "1", status: "archived" }] }));
    await archiveProject({ hostId: "local", projectId: "p", displayName: "P", expected: EXPECTED, directorId: null, withDirector: false, withMembers: true, t });
    expect(mock.notices).toHaveLength(1);
    expect(notify).toHaveBeenCalledWith("projects.memberChange.archivedAll(P,1)");
  });

  it("memberChangesOf: top level or under receipt, malformed rows dropped, none = null", async () => {
    const { memberChangesOf } = await import("../src/renderer/src/lib/projectMemberChanges");
    expect(memberChangesOf({ receipt: { member_changes: [{ cutex_session_id: "a", status: "restored" }, { status: "archived" }, null] } })).toEqual([{ id: "a", status: "restored", reason: null }]);
    expect(memberChangesOf({})).toBeNull();
    expect(memberChangesOf(null)).toBeNull();
  });
});

describe("restore", () => {
  it("on a host with project-archive-members: one project restore (with an id), the agent once, no separate Director restore", async () => {
    const { restoreWithDirector } = await import("../src/renderer/src/lib/projectArchive");
    const { useApp } = await import("../src/renderer/src/store");
    const archived = { ...session("m", true), projectId: "p", projectName: "P" } as unknown as SessionResource;
    const director = session("dir", true);
    for (const features of [["project-archive-members"], []]) {
      await setup(features, { retired: [archived, director] });
      const sessionAction = vi.fn(async () => null);
      useApp.setState({
        sessionAction: sessionAction as never,
        sidebar: { active: [], retired: [archived, director], hostRows: {}, projects: { projects: [], archived_projects: [{ project_id: "p", director_cutex_session_id: "dir", authority_epoch: 1, project_revision: 4, presentation: { display_name: "P", badge_label: "", color: "blue" } }] } } as never,
      });
      mock.calls.length = 0;
      mock.dialogs.length = 0;
      mock.confirms.push(true);
      await restoreWithDirector(archived, t, "local");
      if (features.length) {
        // The project restore brought the member back on the host; it is still listed retired here, so restored once.
        expect(mock.dialogs.filter((d) => d.check)).toHaveLength(0);
        expect(mock.calls.map((c) => c.op)).toEqual([{ kind: "restore" }]);
        expect((mock.calls[0]!.opts as { actionId: string }).actionId).toMatch(/^desktop-/);
        expect(sessionAction.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["m"]);
      } else {
        expect(mock.dialogs[0]!.check?.label).toBe("archive.restoreDirector(DIR)");
        expect(sessionAction.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["m", "dir"]);
      }
    }
  });
});

describe("the bridge's one field (main)", () => {
  it("accepts only the desktop action id shape; absent = a fresh one", async () => {
    const { projectActionIdOf, PROJECT_ACTION_ID } = await import("../src/shared/projectMutationAction");
    const id = "desktop-11111111-2222-4333-8444-555555555555";
    expect(projectActionIdOf({ actionId: id })).toBe(id);
    expect(projectActionIdOf(undefined)).toMatch(PROJECT_ACTION_ID);
    expect(projectActionIdOf({})).toMatch(PROJECT_ACTION_ID);
    for (const bad of [{ actionId: "x" }, { actionId: 3 }, { actionId: `${id} ` }, "str"]) expect(() => projectActionIdOf(bad)).toThrow("bad action id");
  });
});
