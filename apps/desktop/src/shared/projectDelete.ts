// Permanent project deletion (cutex `project-permanent-delete-v1`, owner 2026-12-09; contract: cutex
// docs/management/project-permanent-delete.md). A read-only preview lists what goes, what stays (workspace and user
// folders, never deleted) and what blocks it, each blocker with the exact remediation requests cutex fills in. The
// delete is bound to the preview's digest; an interrupted one continues with the very same request (action id +
// digest) and returns the same receipt. The deleted project's id stays reserved on its host.
//
// Main keeps the last preview per host + project and runs a remediation only from it, by index (the renderer never
// names a path or a body: AGENTS.md rule 4), and only on the paths the contract lists.

export const PROJECT_DELETE_FEATURE = "project-permanent-delete-v1";

export interface ProjectDeleteInventory {
  kind: string;
  count: number;
  /** Measured bytes; null = the store cannot size it reliably. */
  bytes: number | null;
}

export interface ProjectRetainedPath {
  /** project_workspace / user_directory / managed_worktree (others kept as sent). */
  kind: string;
  /** Absolute on `hostId`. */
  path: string;
  hostId: string;
}

export interface ProjectDeleteAction {
  code: string;
  method: string;
  path: string;
  body: Record<string, unknown>;
}

export interface ProjectDeleteBlocker {
  code: string;
  target: { kind: string; id: string; name: string; hostId: string };
  /** Empty: manual (the reason says what to do). */
  actions: ProjectDeleteAction[];
}

export interface ProjectDeletePreview {
  contractVersion: number;
  projectId: string;
  projectRevision: number;
  previewDigest: string;
  deletes: ProjectDeleteInventory[];
  retainedPaths: ProjectRetainedPath[];
  blockers: ProjectDeleteBlocker[];
}

export interface ProjectDeleteReceipt {
  contractVersion: number;
  actionId: string;
  projectId: string;
  state: string;
  retainedPaths: ProjectRetainedPath[];
}

/** The delete request: kept by the renderer for an exact retry. */
export interface ProjectDeleteRequest {
  actionId: string;
  previewDigest: string;
}

/**
 * A refused or failed request. `uncertain`: the request may or may not have been accepted (no answer, or a 503 cutex
 * documents as "replay the original request") — only the same request may follow. `resume`: cutex named the request
 * that owns this deletion (project_delete_in_progress / retry_required). Unknown codes stay as sent.
 */
export interface ProjectDeleteFailure {
  code: string;
  message: string;
  status: number | null;
  uncertain: boolean;
  blockers?: ProjectDeleteBlocker[];
  resume?: ProjectDeleteRequest;
  step?: string;
}

export type ProjectDeleteResult = { ok: true; receipt: ProjectDeleteReceipt } | { ok: false; error: ProjectDeleteFailure };
export type ProjectDeletePreviewResult = { ok: true; preview: ProjectDeletePreview } | { ok: false; error: ProjectDeleteFailure };
/** A remediation's outcome: done (read a fresh preview next) or its failure. */
export type ProjectDeleteActionResult = { ok: true } | { ok: false; error: ProjectDeleteFailure };

/** The inventory kinds in the contract's order (unknown ones after them, as sent). */
export const DELETE_KINDS = ["project_record", "project_memory", "delegations", "tasks", "board", "artifacts", "services", "member_conversations", "member_local_copies"] as const;

/** Blocker codes the desktop words (anything else shows its code). */
export const BLOCKER_CODES = [
  "project_not_archived", "member_not_archived", "member_busy", "delegation_open", "member_protected", "member_delete_unsupported", "member_referenced",
  "member_lifecycle_pending", "project_protected", "project_memory_unmanaged", "project_storage_overlap", "project_task_open", "project_action_pending", "project_delete_in_progress",
] as const;

/** Remediation codes the desktop words and may run (`resume_delete`: the delete itself, continued). */
export const ACTION_CODES = ["archive_project", "archive_member", "stop_member", "close_delegation", "cancel_task", "unprotect", "detach_member", "clear_director", "restore_project", "resume_delete"] as const;

/** 503s cutex documents as "retry the original request". */
const RETRY_SAME = new Set(["project_delete_retry_required", "project_delete_unavailable"]);

const SEGMENT = "[^/?#\\s]+";
/** The paths a remediation may use (contract § Blockers and actions), and the id field each takes fresh. */
const ACTION_ROUTES: readonly { pattern: RegExp; idField: string | null }[] = [
  { pattern: /^\/v2\/agent-management\/project-mutations$/, idField: "action_id" },
  { pattern: new RegExp(`^/v2/sessions/${SEGMENT}/cutex/requests$`), idField: "requestId" },
  { pattern: new RegExp(`^/v2/delegations/${SEGMENT}/stop$`), idField: "actionId" },
  { pattern: new RegExp(`^/v2/personal-assistants/${SEGMENT}/requests/${SEGMENT}/cancel$`), idField: "actionId" },
];
/** `resume_delete`: the original delete request, sent again as is. */
const DELETE_PATH = new RegExp(`^/v2/agent-management/projects/(${SEGMENT})/delete$`);

/**
 * What main may send for a remediation: the delete itself continued (`resume`), a POST on a listed path with a fresh
 * id in that route's field, or nothing (`null`: not something the desktop runs — shown as manual, with its code).
 */
export function actionRequest(action: ProjectDeleteAction, projectId: string, freshId: string): { kind: "resume"; request: ProjectDeleteRequest } | { kind: "post"; path: string; body: Record<string, unknown> } | null {
  if (!action || action.method !== "POST" || typeof action.path !== "string" || !action.body || typeof action.body !== "object") return null;
  const del = DELETE_PATH.exec(action.path);
  if (del) {
    const { actionId, previewDigest } = action.body as { actionId?: unknown; previewDigest?: unknown };
    if (decodeURIComponent(del[1]!) !== projectId || typeof actionId !== "string" || typeof previewDigest !== "string") return null;
    return { kind: "resume", request: { actionId, previewDigest } };
  }
  const route = ACTION_ROUTES.find((r) => r.pattern.test(action.path));
  if (!route) return null;
  return { kind: "post", path: action.path, body: route.idField ? { ...action.body, [route.idField]: freshId } : { ...action.body } };
}

/** Whether the desktop can run this remediation as a button. */
export function runnableAction(action: ProjectDeleteAction, projectId: string): boolean {
  return actionRequest(action, projectId, "x") !== null;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** A preview as sent, checked field by field (junk dropped, unknown kinds and codes kept). Throws on a missing core. */
export function readPreview(raw: unknown): ProjectDeletePreview {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object" || typeof r.previewDigest !== "string" || typeof r.projectId !== "string") throw new Error("invalid_response: project delete preview");
  return {
    contractVersion: typeof r.contractVersion === "number" ? r.contractVersion : 1,
    projectId: r.projectId,
    projectRevision: typeof r.projectRevision === "number" ? r.projectRevision : 0,
    previewDigest: r.previewDigest,
    deletes: (Array.isArray(r.deletes) ? r.deletes : []).flatMap((d): ProjectDeleteInventory[] => {
      const x = d as Record<string, unknown>;
      return typeof x?.kind === "string" && typeof x.count === "number" ? [{ kind: x.kind, count: x.count, bytes: typeof x.bytes === "number" ? x.bytes : null }] : [];
    }),
    retainedPaths: readPaths(r.retainedPaths),
    blockers: readBlockers(r.blockers),
  };
}

export function readPaths(raw: unknown): ProjectRetainedPath[] {
  return (Array.isArray(raw) ? raw : []).flatMap((p): ProjectRetainedPath[] => {
    const x = p as Record<string, unknown>;
    return typeof x?.path === "string" ? [{ kind: str(x.kind) ?? "other", path: x.path, hostId: str(x.hostId) ?? "" }] : [];
  });
}

export function readBlockers(raw: unknown): ProjectDeleteBlocker[] {
  return (Array.isArray(raw) ? raw : []).flatMap((b): ProjectDeleteBlocker[] => {
    const x = b as Record<string, unknown>;
    if (typeof x?.code !== "string") return [];
    const t = (x.target ?? {}) as Record<string, unknown>;
    const actions = (Array.isArray(x.actions) ? x.actions : []).flatMap((a): ProjectDeleteAction[] => {
      const y = a as Record<string, unknown>;
      return typeof y?.code === "string" && typeof y.path === "string" ? [{ code: y.code, method: str(y.method) ?? "POST", path: y.path, body: y.body && typeof y.body === "object" && !Array.isArray(y.body) ? (y.body as Record<string, unknown>) : {} }] : [];
    });
    return [{ code: x.code, target: { kind: str(t.kind) ?? "", id: str(t.id) ?? "", name: str(t.name) ?? str(t.id) ?? "", hostId: str(t.hostId) ?? "" }, actions }];
  });
}

export function readReceipt(raw: unknown): ProjectDeleteReceipt {
  const r = (raw ?? {}) as Record<string, unknown>;
  return { contractVersion: typeof r.contractVersion === "number" ? r.contractVersion : 1, actionId: str(r.actionId) ?? "", projectId: str(r.projectId) ?? "", state: str(r.state) ?? "complete", retainedPaths: readPaths(r.retainedPaths) };
}

/**
 * A failed call as the renderer needs it. `error`: a cutex API error (status, code, details) or anything else (no
 * answer: uncertain). `sent`: the delete request this was, when it was one (an uncertain delete may only be repeated).
 */
export function deleteFailure(error: unknown, sent?: ProjectDeleteRequest): ProjectDeleteFailure {
  const e = error as { status?: unknown; code?: unknown; message?: unknown; details?: unknown } | null;
  const status = typeof e?.status === "number" ? e.status : null;
  const code = status !== null && typeof e?.code === "string" ? e.code : "outcome_unknown";
  const full = error instanceof Error ? error.message : String(error);
  const message = full.startsWith(`${code}: `) ? full.slice(code.length + 2) : full;
  const details = (e?.details ?? {}) as Record<string, unknown>;
  const named = str(details.actionId) && str(details.previewDigest) ? { actionId: str(details.actionId)!, previewDigest: str(details.previewDigest)! } : undefined;
  const uncertain = status === null || RETRY_SAME.has(code);
  const resume = named ?? (uncertain && sent ? sent : undefined);
  const blockers = code === "project_delete_blocked" ? readBlockers(details.blockers) : undefined;
  return { code, message, status, uncertain, ...(blockers ? { blockers } : {}), ...(resume ? { resume } : {}), ...(str(details.step) ? { step: str(details.step)! } : {}) };
}

/** Whether `count` / `bytes` say there is nothing of this kind. */
export const emptyKind = (d: ProjectDeleteInventory) => d.count === 0 && (d.bytes === null || d.bytes === 0);
