// @vitest-environment jsdom
// 新建项目 › 成员 (modules/projects/newMembers): what blocks 创建 and how a retry resumes the rows.
import { describe, expect, it, vi } from "vitest";
import type { ProfileItem } from "../src/shared/ipc";
import { memberOf, memberProblems, MemberStepError, rowMade, runMemberSteps, type MemberDraft } from "../src/renderer/src/modules/projects/newMembers";
import type { DirectorAccounts } from "../src/renderer/src/modules/projects/newDirector";

const profile = (name: string, model: string | null = "gpt-x") => ({ id: name, name, cliKind: "codex", authKind: "chatgpt", authPresent: true, model, isDefault: false }) as unknown as ProfileItem;
const accounts: DirectorAccounts = { ready: [profile("omega"), profile("bare", null)], blocked: [] };
const suggested = (n: number) => `Atlas member ${n}`;
const fresh = (key: string, over: Partial<Extract<MemberDraft, { kind: "new" }>> = {}): MemberDraft => ({ key, kind: "new", name: "", account: null, model: "", ...over });

describe("memberProblems", () => {
  it("numbers rows as the page does; account, model, agent and repeated names", () => {
    const rows: MemberDraft[] = [fresh("a", { account: "bare" }), { key: "b", kind: "existing", agent: "" }, fresh("c", { name: "Atlas Director" }), fresh("d", { name: "atlas member 1" }), fresh("e")];
    expect(memberProblems(rows, accounts, {}, suggested, ["Atlas Director"])).toEqual([
      { n: 1, kind: "model", account: "bare" },
      { n: 2, kind: "agent" },
      { n: 3, kind: "sameName" },
      { n: 4, kind: "sameName" },
    ]);
    expect(memberProblems([fresh("a")], { ready: [], blocked: [] }, {}, suggested, [])).toEqual([{ n: 1, kind: "account" }]);
    expect(memberProblems([fresh("a")], null, {}, suggested, [])).toEqual([{ n: 1, kind: "account" }]);
  });
  it("rows already made are not checked again", () => {
    expect(memberProblems([fresh("a", { account: "bare" })], accounts, { a: { agent: "m-1", directorAssigned: false } }, suggested, [])).toEqual([]);
    expect(rowMade({ added: true })).toBe(true);
    expect(rowMade({ agent: null, directorAssigned: false })).toBe(false);
  });
  // Review P3-2: an existing agent joins with its own name, and an existing Director's name is taken like a new one's.
  it("counts existing agents' names and the Director's, in either order, and rows already made", () => {
    const names: Record<string, string> = { x: "Scout", y: "Atlas Director" };
    const agentName = (agent: string) => names[agent] ?? null;
    const existing = (key: string, agent: string): MemberDraft => ({ key, kind: "existing", agent });
    expect(memberProblems([existing("a", "x"), fresh("b", { name: "scout" })], accounts, {}, suggested, [], agentName)).toEqual([{ n: 2, kind: "sameName" }]);
    expect(memberProblems([fresh("a", { name: "Scout " }), existing("b", "x")], accounts, {}, suggested, [], agentName)).toEqual([{ n: 2, kind: "sameName" }]);
    // The existing Director's name (passed as taken) against a new row and against an existing agent with the same name.
    expect(memberProblems([fresh("a", { name: "Pilot" })], accounts, {}, suggested, ["pilot"], agentName)).toEqual([{ n: 1, kind: "sameName" }]);
    expect(memberProblems([existing("a", "y")], accounts, {}, suggested, ["Atlas Director"], agentName)).toEqual([{ n: 1, kind: "sameName" }]);
    // A row already made keeps its name: a later row may not take it, and the made row itself is not flagged.
    expect(memberProblems([fresh("a", { name: "Scout" }), fresh("b", { name: "Scout" })], accounts, { a: { agent: "m-1", directorAssigned: false } }, suggested, [], agentName)).toEqual([{ n: 2, kind: "sameName" }]);
    expect(memberProblems([existing("a", "x"), fresh("b", { name: "Scout" })], accounts, { a: { added: true } }, suggested, [], agentName)).toEqual([{ n: 2, kind: "sameName" }]);
    // An unknown agent name is not a clash.
    expect(memberProblems([existing("a", "z"), fresh("b")], accounts, {}, suggested, [], agentName)).toEqual([]);
  });
});

describe("runMemberSteps", () => {
  const io = () => ({
    createAgent: vi.fn(async (req: { name: string }) => ({ cutexSessionId: `id:${req.name}` })),
    sidebar: vi.fn(async () => ({ projects: { projects: [{ project_id: "p", authority_epoch: 3, project_revision: 7 }] } })),
    refreshStore: vi.fn(async () => {}),
    projectMutation: vi.fn(async () => {}),
    online: vi.fn(async () => {}),
  });
  it("creates stopped then starts each new member; adds an existing one fenced by a fresh read", async () => {
    const host = io();
    const made = await runMemberSteps(host, { projectId: "p", rows: [fresh("a", { model: "gpt-y" }), { key: "b", kind: "existing", agent: "x" }], accounts, suggested }, {}, () => {});
    expect(host.createAgent).toHaveBeenCalledWith({ name: "Atlas member 1", projectId: "p", profile: "omega", start: false, launch: { model: "gpt-y" } }, "a");
    expect(host.online).toHaveBeenCalledWith("id:Atlas member 1");
    expect(host.projectMutation).toHaveBeenCalledWith("p", { authorityEpoch: 3, projectRevision: 7 }, { kind: "add_member", cutex_session_id: "x" });
    expect(made).toEqual({ a: { agent: "id:Atlas member 1", directorAssigned: false, started: true }, b: { added: true } });
  });
  // Review P3-1: the add landed but its answer was lost; the retry reads the project first and counts it as added.
  it("a retry after a lost answer finds the agent already in the project and does not add it again", async () => {
    const host = io();
    host.projectMutation.mockRejectedValueOnce(new Error("outcome_unknown: relay closed"));
    const rows: MemberDraft[] = [{ key: "b", kind: "existing", agent: "x" }];
    const err = await runMemberSteps(host, { projectId: "p", rows, accounts, suggested }, {}, () => {}).catch((e) => e);
    expect(err).toMatchObject({ n: 1, step: "add" });
    host.sidebar.mockResolvedValueOnce({ projects: { projects: [{ project_id: "p", authority_epoch: 3, project_revision: 8 }] }, hostRows: { x: { projectId: "p" } } } as never);
    const made = await runMemberSteps(host, { projectId: "p", rows, accounts, suggested }, {}, () => {});
    expect(host.projectMutation).toHaveBeenCalledTimes(1);
    expect(made).toEqual({ b: { added: true } });
  });
  it("knows a member from its host row or from the projects' agent list, and only for this project", () => {
    expect(memberOf({ hostRows: { x: { projectId: "p" } } }, "x", "p")).toBe(true);
    expect(memberOf({ projects: { projects: [], available_agents: [{ cutex_session_id: "x", current_project_id: "p" }] } }, "x", "p")).toBe(true);
    expect(memberOf({ hostRows: { x: { projectId: "other" } }, projects: { projects: [], available_agents: [{ cutex_session_id: "x", current_project_id: null }] } }, "x", "p")).toBe(false);
    expect(memberOf({}, "x", "p")).toBe(false);
  });
  it("a failed start keeps the made agent; the retry only starts it", async () => {
    const host = io();
    host.online.mockRejectedValueOnce(new Error("offline"));
    let kept = {};
    const err = await runMemberSteps(host, { projectId: "p", rows: [fresh("a")], accounts, suggested }, {}, (m) => { kept = m; }).catch((e) => e);
    expect(err).toBeInstanceOf(MemberStepError);
    expect(err).toMatchObject({ n: 1, step: "start" });
    await runMemberSteps(host, { projectId: "p", rows: [fresh("a")], accounts, suggested }, kept, () => {});
    expect(host.createAgent).toHaveBeenCalledTimes(1);
    expect(host.online).toHaveBeenCalledTimes(2);
  });
});
