// Mock cutex project-permanent-delete-v1 (cutex docs/management/project-permanent-delete.md), answering as main's
// DaemonService does (result objects built with shared/projectDelete deleteFailure). A project is deletable once archived
// and nothing blocks it; an active one lists project_not_archived with 归档项目.
//   ?projectDeleteBlocked     an archived project also lists a busy member (停止当前回合), an open delegation (结束委托),
//                             unmanaged memory files (manual) and a code this app does not know (manual, raw code)
//   ?projectDeleteInterrupt   the first delete of each action id is applied but its reply is lost (继续删除 finishes it)
//   ?projectDeleteRetry       the first delete answers 503 project_delete_retry_required (same request again)
import { deleteFailure, type ProjectDeleteActionResult, type ProjectDeleteBlocker, type ProjectDeletePreview, type ProjectDeletePreviewResult, type ProjectDeleteRequest, type ProjectDeleteResult, type ProjectRetainedPath } from "../../../shared/projectDelete";

export interface MockDeleteProject {
  projectId: string;
  name: string;
  archived: boolean;
  workspaceRoot: string | null;
  members: number;
}

interface Hooks {
  /** The project as the mock sidebar has it (null: gone or unknown). */
  find(projectId: string): MockDeleteProject | null;
  /** Archive it (the archive_project remediation: the mock's own project mutation). */
  archive(projectId: string): Promise<void>;
  /** Drop it from the mock sidebar (the delete went through). */
  remove(projectId: string): void;
}

const params = () => new URLSearchParams(typeof location === "undefined" ? "" : location.search);

/** Blockers the owner resolved, per project (by `${code}:${target id}`). */
const resolved = new Map<string, Set<string>>();
/** Bumped by every change: the digest moves with it. */
const versions = new Map<string, number>();
/** Accepted deletes by action id: the request and its receipt (a replay returns the same receipt). */
const accepted = new Map<string, { request: string; projectId: string; retainedPaths: ProjectRetainedPath[] }>();
const deleted = new Set<string>();
const lostOnce = new Set<string>();
const retriedOnce = new Set<string>();
const kept = new Map<string, ProjectDeletePreview>();

const cutexError = (status: number, code: string, message: string, details?: Record<string, unknown>) => Object.assign(new Error(`${code}: ${message}`), { status, code, details });
const bump = (projectId: string) => versions.set(projectId, (versions.get(projectId) ?? 0) + 1);

function blockersOf(p: MockDeleteProject): ProjectDeleteBlocker[] {
  const done = resolved.get(p.projectId) ?? new Set<string>();
  const all: ProjectDeleteBlocker[] = [];
  if (!p.archived) {
    all.push({
      code: "project_not_archived",
      target: { kind: "project", id: p.projectId, name: p.name, hostId: "eva" },
      actions: [{ code: "archive_project", method: "POST", path: "/v2/agent-management/project-mutations", body: { schema: "cutex.project-mutation.v1", project_id: p.projectId, expected_project_revision: 1, operation: { kind: "archive" } } }],
    });
  }
  if (params().has("projectDeleteBlocked")) {
    all.push(
      { code: "member_busy", target: { kind: "member", id: "proto-runner", name: "原型跑测", hostId: "eva" }, actions: [{ code: "stop_member", method: "POST", path: "/v2/sessions/proto-runner/cutex/requests", body: { method: "cutex/turn/stop", params: { turnId: "turn-7" } } }] },
      { code: "delegation_open", target: { kind: "delegation", id: "delegation-4c1f", name: "整理原型测试报告", hostId: "eva" }, actions: [{ code: "close_delegation", method: "POST", path: "/v2/delegations/delegation-4c1f/stop", body: { expectedRevision: 4, cascade: "none" } }] },
      { code: "project_memory_unmanaged", target: { kind: "project", id: p.projectId, name: p.name, hostId: "eva" }, actions: [] },
      { code: "member_shadow_lock", target: { kind: "member", id: "old5", name: "old5", hostId: "eva" }, actions: [] },
    );
  }
  return all.filter((b) => !done.has(`${b.code}:${b.target.id}`) && !(b.actions.length === 0 && done.has(`manual:${b.code}`)));
}

function previewOf(p: MockDeleteProject): ProjectDeletePreview {
  const blocked = params().has("projectDeleteBlocked");
  const root = p.workspaceRoot ?? `D:\\cutex-projects\\${p.name}`;
  return {
    contractVersion: 1,
    projectId: p.projectId,
    projectRevision: 3,
    previewDigest: `mock-${p.projectId}-${versions.get(p.projectId) ?? 0}-${p.archived ? "a" : "l"}`,
    deletes: [
      { kind: "project_record", count: 1, bytes: 2_048 },
      { kind: "project_memory", count: 6, bytes: 48_213 },
      { kind: "delegations", count: 14, bytes: 912_384 },
      { kind: "tasks", count: 0, bytes: 0 },
      { kind: "board", count: 23, bytes: 31_744 },
      { kind: "artifacts", count: 3, bytes: 5_402_112 },
      { kind: "services", count: 0, bytes: 0 },
      { kind: "member_conversations", count: Math.max(1, p.members), bytes: 184_320_000 },
      { kind: "member_local_copies", count: 2, bytes: null },
      ...(blocked ? [{ kind: "project_snapshots", count: 4, bytes: 1_024 }] : []),
    ],
    retainedPaths: [
      { kind: "project_workspace", path: root, hostId: "eva" },
      { kind: "user_directory", path: `D:\\Research\\${p.name}-data`, hostId: "eva" },
      ...(blocked ? [{ kind: "managed_worktree", path: `C:\\Users\\owner\\.cutex\\wt\\${p.projectId}-runner`, hostId: "eva" }] : []),
    ],
    blockers: blockersOf(p),
  };
}

export function mockProjectDeletePreview(projectId: string, hooks: Hooks): ProjectDeletePreviewResult {
  if (deleted.has(projectId)) return { ok: false, error: deleteFailure(cutexError(410, "project_deleted", "the project was permanently deleted")) };
  const p = hooks.find(projectId);
  if (!p) return { ok: false, error: deleteFailure(cutexError(404, "project_not_found", `no project ${projectId}`)) };
  const done = resolved.get(projectId);
  if (done?.has("member_busy:proto-runner") && done.has("delegation_open:delegation-4c1f") && !done.has("manual:project_memory_unmanaged")) resolveManual(projectId);
  const preview = previewOf(p);
  kept.set(projectId, preview);
  return { ok: true, preview };
}

export async function mockProjectDeleteAction(projectId: string, digest: string, blocker: number, action: number, hooks: Hooks): Promise<ProjectDeleteActionResult> {
  const preview = kept.get(projectId);
  const b = preview && preview.previewDigest === digest ? preview.blockers[blocker] : undefined;
  const a = b?.actions[action];
  if (!b || !a) return { ok: false, error: { code: "project_delete_preview_stale", message: "read the preview again", status: null, uncertain: false } };
  await new Promise((r) => setTimeout(r, 400));
  if (a.code === "resume_delete") {
    const result = await mockProjectDelete(projectId, a.body as unknown as ProjectDeleteRequest, hooks);
    return result.ok ? { ok: true } : result;
  }
  if (a.code === "archive_project") await hooks.archive(projectId);
  // The delegation refuses once (shows the row's error), then stops.
  if (a.code === "close_delegation" && !retriedOnce.has(`close:${projectId}`)) {
    retriedOnce.add(`close:${projectId}`);
    return { ok: false, error: deleteFailure(cutexError(409, "delegation_revision_conflict", "the delegation changed; read it again")) };
  }
  const done = resolved.get(projectId) ?? new Set<string>();
  done.add(`${b.code}:${b.target.id}`);
  resolved.set(projectId, done);
  bump(projectId);
  return { ok: true };
}

/** The manual blockers (no action) go away once the owner handled the others (standing in for a fix made outside). */
function resolveManual(projectId: string): void {
  const done = resolved.get(projectId) ?? new Set<string>();
  done.add("manual:project_memory_unmanaged").add("manual:member_shadow_lock");
  resolved.set(projectId, done);
  bump(projectId);
}

export async function mockProjectDelete(projectId: string, request: ProjectDeleteRequest, hooks: Hooks): Promise<ProjectDeleteResult> {
  const body = { actionId: request.actionId, previewDigest: request.previewDigest };
  const sent = JSON.stringify({ projectId, ...body });
  await new Promise((r) => setTimeout(r, 700));
  const replay = accepted.get(request.actionId);
  if (replay) {
    if (replay.request !== sent) return { ok: false, error: deleteFailure(cutexError(409, "action_id_payload_conflict", "this action id was used for another request"), body) };
    return { ok: true, receipt: { contractVersion: 1, actionId: request.actionId, projectId, state: "complete", retainedPaths: replay.retainedPaths } };
  }
  if (deleted.has(projectId)) return { ok: false, error: deleteFailure(cutexError(410, "project_deleted", "the project was permanently deleted"), body) };
  const p = hooks.find(projectId);
  if (!p) return { ok: false, error: deleteFailure(cutexError(404, "project_not_found", `no project ${projectId}`), body) };
  const current = previewOf(p);
  if (current.previewDigest !== request.previewDigest) return { ok: false, error: deleteFailure(cutexError(409, "project_delete_preview_stale", "the project changed since the preview"), body) };
  if (current.blockers.length) return { ok: false, error: deleteFailure(cutexError(409, "project_delete_blocked", "resolve the blockers first", { blockers: current.blockers }), body) };
  if (params().has("projectDeleteRetry") && !retriedOnce.has(request.actionId)) {
    retriedOnce.add(request.actionId);
    return { ok: false, error: deleteFailure(cutexError(503, "project_delete_retry_required", "a step could not finish; send the same request again", { ...body, step: "member_conversations" }), body) };
  }
  accepted.set(request.actionId, { request: sent, projectId, retainedPaths: current.retainedPaths });
  deleted.add(projectId);
  hooks.remove(projectId);
  if (params().has("projectDeleteInterrupt") && !lostOnce.has(request.actionId)) {
    lostOnce.add(request.actionId);
    return { ok: false, error: deleteFailure(new Error("socket hang up"), body) };
  }
  return { ok: true, receipt: { contractVersion: 1, actionId: request.actionId, projectId, state: "complete", retainedPaths: current.retainedPaths } };
}
