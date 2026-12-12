// 永久删除项目 (cutex project-permanent-delete-v1, owner 2026-12-09): the contract's reading in shared/projectDelete —
// main runs only the remediations whose path the contract lists (with a fresh id in that route's field), continues an
// interrupted delete only with its own request, and keeps unknown kinds / codes as sent.
import { describe, expect, it } from "vitest";
import { actionRequest, deleteFailure, emptyKind, readPreview, readReceipt, runnableAction, type ProjectDeleteAction } from "../src/shared/projectDelete";

const action = (code: string, path: string, body: Record<string, unknown> = {}, method = "POST"): ProjectDeleteAction => ({ code, method, path, body });
const apiError = (status: number, code: string, details?: Record<string, unknown>) => Object.assign(new Error(`${code}: refused`), { status, code, details });

describe("actionRequest: only the contract's routes, with a fresh id", () => {
  it("project mutations take action_id; session requests requestId; delegation stop and PA cancel actionId", () => {
    expect(actionRequest(action("archive_project", "/v2/agent-management/project-mutations", { project_id: "p", operation: { kind: "archive" } }), "p", "id-1")).toEqual({
      kind: "post",
      path: "/v2/agent-management/project-mutations",
      body: { project_id: "p", operation: { kind: "archive" }, action_id: "id-1" },
    });
    expect(actionRequest(action("stop_member", "/v2/sessions/cutex.a/cutex/requests", { method: "cutex/turn/stop" }), "p", "id-2")).toMatchObject({ body: { method: "cutex/turn/stop", requestId: "id-2" } });
    expect(actionRequest(action("close_delegation", "/v2/delegations/d-1/stop", { expectedRevision: 3 }), "p", "id-3")).toMatchObject({ body: { expectedRevision: 3, actionId: "id-3" } });
    expect(actionRequest(action("cancel_task", "/v2/personal-assistants/pa/requests/r1/cancel", { expectedRevision: 1 }), "p", "id-4")).toMatchObject({ body: { actionId: "id-4" } });
  });

  it("a fresh id replaces one cutex filled in (a remediation is a new operation)", () => {
    expect(actionRequest(action("archive_project", "/v2/agent-management/project-mutations", { action_id: "old" }), "p", "new")).toMatchObject({ body: { action_id: "new" } });
  });

  it("refuses other paths, other methods, traversal and query strings: shown as manual", () => {
    for (const a of [
      action("archive_project", "/v2/agent-management/projects/p/delete-preview"),
      action("stop_member", "/v2/sessions/a/cutex/requests", {}, "DELETE"),
      action("stop_member", "/v2/sessions/a/../../admin/cutex/requests"),
      action("close_delegation", "/v2/delegations/d/stop?force=1"),
      action("wipe", "/v2/admin/wipe"),
      action("stop_member", "https://example.com/v2/sessions/a/cutex/requests"),
    ]) {
      expect(actionRequest(a, "p", "x"), a.path).toBeNull();
      expect(runnableAction(a, "p")).toBe(false);
    }
  });

  it("resume_delete continues the original delete of this project only, as sent", () => {
    const resume = action("resume_delete", "/v2/agent-management/projects/p%201/delete", { actionId: "a-1", previewDigest: "d-1" });
    expect(actionRequest(resume, "p 1", "fresh")).toEqual({ kind: "resume", request: { actionId: "a-1", previewDigest: "d-1" } });
    expect(actionRequest(resume, "other", "fresh")).toBeNull();
    expect(actionRequest(action("resume_delete", "/v2/agent-management/projects/p/delete", { actionId: "a" }), "p", "fresh")).toBeNull();
  });
});

describe("readers", () => {
  it("keeps unknown kinds and codes, drops junk, requires the digest", () => {
    const preview = readPreview({
      contractVersion: 1, projectId: "p", projectRevision: 4, previewDigest: "dg",
      deletes: [{ kind: "board", count: 2, bytes: 10 }, { kind: "new_kind", count: 1, bytes: null }, { kind: 3 }],
      retainedPaths: [{ kind: "project_workspace", path: "D:\\p", hostId: "eva" }, { path: "/x" }, { kind: "user_directory" }],
      blockers: [{ code: "member_future", target: { kind: "member", id: "m" }, actions: [{ code: "x", method: "POST", path: "/v2/x", body: [] }, { nope: 1 }] }, { target: {} }],
    });
    expect(preview.deletes).toEqual([{ kind: "board", count: 2, bytes: 10 }, { kind: "new_kind", count: 1, bytes: null }]);
    expect(preview.retainedPaths).toEqual([{ kind: "project_workspace", path: "D:\\p", hostId: "eva" }, { kind: "other", path: "/x", hostId: "" }]);
    expect(preview.blockers).toEqual([{ code: "member_future", target: { kind: "member", id: "m", name: "m", hostId: "" }, actions: [{ code: "x", method: "POST", path: "/v2/x", body: {} }] }]);
    expect(() => readPreview({ projectId: "p" })).toThrow(/invalid_response/);
    expect(readReceipt({ actionId: "a", projectId: "p", state: "complete", retainedPaths: [{ kind: "project_workspace", path: "/w", hostId: "h" }] }).retainedPaths).toHaveLength(1);
    expect(emptyKind({ kind: "tasks", count: 0, bytes: 0 })).toBe(true);
    expect(emptyKind({ kind: "tasks", count: 0, bytes: 12 })).toBe(false);
  });
});

describe("deleteFailure: what may follow a failed delete", () => {
  const sent = { actionId: "a-1", previewDigest: "d-1" };

  it("no answer: uncertain, only the same request may follow", () => {
    expect(deleteFailure(new Error("socket hang up"), sent)).toMatchObject({ code: "outcome_unknown", status: null, uncertain: true, resume: sent });
  });

  it("503 retry_required / unavailable: the original request again, with the step", () => {
    expect(deleteFailure(apiError(503, "project_delete_retry_required", { ...sent, step: "member_conversations" }), sent)).toMatchObject({ uncertain: true, resume: sent, step: "member_conversations" });
    expect(deleteFailure(apiError(503, "project_delete_unavailable"), sent)).toMatchObject({ uncertain: true, resume: sent });
  });

  it("in progress: the request cutex names (another window's), not ours", () => {
    const theirs = { actionId: "other", previewDigest: "d-0" };
    expect(deleteFailure(apiError(409, "project_delete_in_progress", theirs), sent)).toMatchObject({ uncertain: false, resume: theirs });
  });

  it("refusals that deleted nothing carry no resume; blocked carries the blockers; codes stay as sent", () => {
    expect(deleteFailure(apiError(409, "project_delete_preview_stale"), sent).resume).toBeUndefined();
    const blocked = deleteFailure(apiError(409, "project_delete_blocked", { blockers: [{ code: "member_busy", target: { kind: "member", id: "m", name: "M" }, actions: [] }] }), sent);
    expect(blocked.blockers?.map((b) => b.code)).toEqual(["member_busy"]);
    expect(deleteFailure(apiError(422, "brand_new_code"), sent)).toMatchObject({ code: "brand_new_code", message: "refused", uncertain: false });
  });
});
