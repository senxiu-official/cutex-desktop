// r307 a personal assistant creates a project (cutex 53ae294f, schema personal-assistant-project-creation.json): the
// card read from the approval record, the owner's selection holding only what changed (bound to the digest), the
// schema-shape check main sends through, and the action status the assistant's tools report.
import { describe, expect, it } from "vitest";
import type { ApprovalRecord } from "../src/shared/ipc";
import { paProjectCreationSelection } from "../src/shared/personalAssistants";
import { draftOf, edited, newFolderPath, pendingCreations, readActionStatus, readCreationCard, refusalKey, selectionOf } from "../src/renderer/src/lib/paProjectCreation";
import { projectActionOfTool } from "../src/renderer/src/modules/personal-assistants/projectActionTool";

const DIGEST = "3f".repeat(32);
const record = (over: Record<string, unknown> = {}, workspace: Record<string, unknown> = { kind: "managedRootNew", hostHome: { path: "/home/sam/.cutex", identity: "h" }, directoryName: "family-ledger" }): ApprovalRecord => ({
  approvalId: "apr-1", kind: "personal_assistant_project_creation", reason: "personal_assistant_project_creation", requesterCutexSessionId: "kai", summary: "", requestSha256: DIGEST, state: "pending", createdAt: "2026-12-01T00:00:00Z",
  details: { assistantId: "pa-1", actionId: "act-1", projectRef: { instanceId: "i", projectId: "family-ledger" }, workspacePath: "/home/sam/.cutex/project-workspaces/family-ledger", createsDirectory: true,
    proposal: { presentation: { display_name: "家庭账本", badge_label: "家", color: "#2f9e44", icon: null }, workspace,
      director: { name: "ledger-lead", profile: "claude", model: "claude-sonnet-5-5", reasoning: "medium", cwd: "/x", runtime_backend: "claude_subscription" }, firstTask: "整理账单" }, ...over },
});

describe("the card", () => {
  it("reads the proposal; a new folder under the default root goes to <home>/project-workspaces unless a root exists", () => {
    const card = readCreationCard(record())!;
    expect(card).toMatchObject({ digest: DIGEST, assistantId: "pa-1", actionId: "act-1", createsDirectory: true, proposal: { name: "家庭账本", workspaceKind: "managedRootNew", directoryName: "family-ledger", parentPath: "/home/sam/.cutex/project-workspaces", director: { profile: "claude", runtime: "claude_subscription" }, firstTask: "整理账单" } });
    expect(readCreationCard(record({}, { kind: "managedRootNew", hostHome: { path: "/h", identity: "h" }, existingRoot: { path: "/srv/projects", identity: "r" }, directoryName: "x" }))!.proposal.parentPath).toBe("/srv/projects");
    expect(readCreationCard(record({}, { kind: "new", parent: { path: "D:\\Research", identity: "p" }, directoryName: "notes" }))!.proposal.parentPath).toBe("D:\\Research");
    expect(newFolderPath(readCreationCard(record({}, { kind: "new", parent: { path: "D:\\Research", identity: "p" }, directoryName: "notes" }))!, "books")).toBe("D:\\Research\\books");
    expect(readCreationCard(record({}, { kind: "existing", directory: { path: "/srv/a", identity: "d" } }))!.proposal).toMatchObject({ workspaceKind: "existing", directoryName: null, parentPath: null });
  });

  it("is nothing for another kind, a bad digest or missing facts", () => {
    expect(readCreationCard({ ...record(), kind: "agent_profile" })).toBeNull();
    expect(readCreationCard({ ...record(), requestSha256: "a51f…" })).toBeNull();
    expect(readCreationCard(record({ assistantId: undefined }))).toBeNull();
    expect(readCreationCard(record({}, { kind: "somewhere" }))).toBeNull();
  });

  it("lists one assistant's pending cards only", () => {
    expect(pendingCreations([record(), { ...record(), approvalId: "apr-2", state: "approved" }, record({ assistantId: "pa-2" })], "pa-1").map((c) => c.approvalId)).toEqual(["apr-1"]);
  });
});

describe("the owner's selection", () => {
  const card = readCreationCard(record())!;
  it("as proposed is the digest alone", () => {
    const s = selectionOf(card, draftOf(card));
    expect(s).toEqual({ expectedProposalDigest: DIGEST });
    expect(edited(s)).toBe(false);
  });

  it("carries each changed field and nothing else", () => {
    const d = draftOf(card);
    expect(selectionOf(card, { ...d, name: "账本", firstTask: "只整理 12 月" })).toEqual({ expectedProposalDigest: DIGEST, projectName: "账本", firstTask: "只整理 12 月" });
    expect(selectionOf(card, { ...d, workspace: { kind: "new", directoryName: "ledger" } })).toEqual({ expectedProposalDigest: DIGEST, workspace: { kind: "new", directoryName: "ledger" } });
    expect(selectionOf(card, { ...d, workspace: { kind: "existing", path: "/srv/ledger" } }).workspace).toEqual({ kind: "existing", path: "/srv/ledger" });
    expect(selectionOf(card, { ...d, reasoning: "high" }).director).toEqual({ reasoning: "high" });
    // A model change sends the model (and the level only when the owner picked one).
    expect(selectionOf(card, { ...d, model: "claude-opus-5-5", reasoning: null }).director).toEqual({ model: "claude-opus-5-5" });
  });

  it("a new Profile leaves the model and level to cutex unless the owner picked them", () => {
    const d = draftOf(card);
    expect(selectionOf(card, { ...d, profile: "gamma", model: null, reasoning: null }).director).toEqual({ profile: "gamma" });
    expect(selectionOf(card, { ...d, profile: "gamma", model: "gpt-5.5", reasoning: "high" }).director).toEqual({ profile: "gamma", model: "gpt-5.5", reasoning: "high" });
  });

  it("an emptied proposed task is removed with null; none proposed and none written sends nothing", () => {
    expect(selectionOf(card, { ...draftOf(card), firstTask: "   " }).firstTask).toBeNull();
    expect(selectionOf(card, { ...draftOf(card), firstTask: "" })).toEqual({ expectedProposalDigest: DIGEST, firstTask: null });
    expect(paProjectCreationSelection({ expectedProposalDigest: DIGEST, firstTask: null })).toEqual({ expectedProposalDigest: DIGEST, firstTask: null });
    const r = record();
    const bare = readCreationCard({ ...r, details: { ...r.details, proposal: { ...(r.details as { proposal: object }).proposal, firstTask: null } } })!;
    expect(selectionOf(bare, { ...draftOf(bare), firstTask: " " }).firstTask).toBeUndefined();
  });
});

describe("the approve body check (main)", () => {
  it("passes the schema's OwnerSelection and refuses anything else", () => {
    expect(paProjectCreationSelection({ expectedProposalDigest: DIGEST, projectName: "x", workspace: { kind: "new", directoryName: "x" }, director: { profile: "p" }, firstTask: "t" })).toMatchObject({ projectName: "x" });
    expect(() => paProjectCreationSelection({ expectedProposalDigest: "abc" })).toThrow();
    expect(() => paProjectCreationSelection({ expectedProposalDigest: DIGEST, other: 1 })).toThrow();
    expect(() => paProjectCreationSelection({ expectedProposalDigest: DIGEST, workspace: { kind: "existing", path: "" } })).toThrow();
    expect(() => paProjectCreationSelection({ expectedProposalDigest: DIGEST, director: { name: "x" } })).toThrow();
    expect(() => paProjectCreationSelection({ expectedProposalDigest: DIGEST, firstTask: "字".repeat(2731) })).toThrow();
    expect(paProjectCreationSelection({ expectedProposalDigest: DIGEST, firstTask: "字".repeat(2730) }).firstTask).toHaveLength(2730);
    // 39092455: "" removes the task like null; null on the other fields keeps the proposal (not sent on).
    expect(paProjectCreationSelection({ expectedProposalDigest: DIGEST, firstTask: "" })).toEqual({ expectedProposalDigest: DIGEST, firstTask: "" });
    expect(paProjectCreationSelection({ expectedProposalDigest: DIGEST, projectName: null, workspace: null, director: null })).toEqual({ expectedProposalDigest: DIGEST });
  });
});

describe("refusals", () => {
  it("names the ones the card explains; others show cutex's message", () => {
    expect(refusalKey("project_workspace_changed")).toBe("paCreate.refusal.workspaceChanged");
    expect(refusalKey("project_creation_approval_changed")).toBe("paCreate.refusal.changed");
    expect(refusalKey("invalid_request")).toBeNull();
  });
});

describe("the action status", () => {
  const status = (over: Record<string, unknown>) => ({ schema: "cutex.personal-assistant-project-action.v1", actionId: "act-1", ...over });
  it("reads blocked, completed and auto-confirmed actions", () => {
    expect(readActionStatus(status({ state: "approved", execution: { state: "blocked", code: "project_workspace_changed" } }))).toMatchObject({ state: "approved", blocked: "project_workspace_changed" });
    expect(readActionStatus(status({ state: "blocked", reason: "project_workspace_outside_allowed_roots", updatedAt: "2026-12-01T02:00:00Z" })))
      .toMatchObject({ state: "blocked", blocked: "project_workspace_outside_allowed_roots", updatedAt: "2026-12-01T02:00:00Z" });
    expect(readActionStatus(status({ state: "completed", decisionSource: "ownerSetting", result: { directorSessionId: "lead", directorRuntime: { status: "blocked", code: "owner_stopped" }, firstTaskDelivery: "pending" } })))
      .toMatchObject({ autoConfirmed: true, directorSessionId: "lead", runtime: { status: "blocked", code: "owner_stopped" }, firstTask: "pending", blocked: null });
    expect(readActionStatus({ actionId: "act-1", state: "completed" })).toBeNull();
  });

  it("only a cutex tool's result with the status schema is the status line", () => {
    const call = (tool: string, result: unknown, status = "completed") => ({ type: "mcpToolCall", id: "c", server: "cutex", tool, status, arguments: {}, result: { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result } }) as never;
    expect(projectActionOfTool(call("pa_project_manage", status({ state: "approvalRequired" })))?.state).toBe("approvalRequired");
    expect(projectActionOfTool(call("mcp__cutex__pa_project_action_status", status({ state: "denied" })))?.state).toBe("denied");
    expect(projectActionOfTool(call("pa_project_manage", { ok: true, projectRef: {} }))).toBeNull();
    expect(projectActionOfTool(call("artifact_publish", status({ state: "completed" })))).toBeNull();
    expect(projectActionOfTool(call("pa_project_manage", status({ state: "completed" }), "inProgress"))).toBeNull();
  });
});
