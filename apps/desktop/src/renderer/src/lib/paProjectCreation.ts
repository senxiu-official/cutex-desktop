// r307 a personal assistant creates a project (cutex `personal-assistants-project-creation-v1`, schema
// personal-assistant-project-creation.json, owner 2026-11-30): the owner's approval card read from the approval record,
// the owner's edits turned into the approve body's selection (only what differs from the proposal: omitted fields keep
// it), and the action status the assistant's tools report. Pure; the card is components/ProjectCreationCard.
// Validation is cutex's: nothing here checks more than the schema states.
import type { ApprovalRecord } from "../../../shared/ipc";
import { PA_PROJECT_ACTION_SCHEMA, PA_PROJECT_CREATION_KIND, type PaProjectCreationSelection, type PaProjectRef, type PaWorkspaceChoice } from "../../../shared/personalAssistants";
import type { MessageKey } from "../i18n";

export interface CreationProposal {
  name: string;
  /** How the proposal places the project: an existing folder, a new one under a chosen parent, or under the default root. */
  workspaceKind: "existing" | "new" | "managedRootNew" | "hostRootNew";
  /** The new folder's name (new / managedRootNew / hostRootNew). */
  directoryName: string | null;
  /** Where a new folder goes (cutex: the parent, the existing managed root, else `<home>/project-workspaces`; hostRootNew: the host's project workspace root). */
  parentPath: string | null;
  director: { name: string; profile: string; model: string; reasoning: string; runtime: "host" | "claude_subscription" | string };
  firstTask: string | null;
}

export interface CreationCard {
  approvalId: string;
  digest: string;
  state: ApprovalRecord["state"];
  assistantId: string;
  actionId: string;
  projectRef: PaProjectRef;
  /** The full target path and whether approving creates the folder (cutex's own description of the effect). */
  workspacePath: string;
  createsDirectory: boolean;
  proposal: CreationProposal;
}

const o = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const s = (v: unknown): string | null => (typeof v === "string" ? v : null);
const pathOf = (v: unknown): string | null => s(o(v)?.path);

export function isProjectCreation(record: Pick<ApprovalRecord, "kind">): boolean {
  return record.kind === PA_PROJECT_CREATION_KIND;
}

/** The card's facts, or null when the record is not a readable project creation card. */
export function readCreationCard(record: ApprovalRecord): CreationCard | null {
  if (!isProjectCreation(record) || !/^[0-9a-f]{64}$/.test(record.requestSha256)) return null;
  const d = o(record.details);
  const p = o(d?.proposal);
  const ref = o(d?.projectRef);
  const presentation = o(p?.presentation);
  const w = o(p?.workspace);
  const dir = o(p?.director);
  const assistantId = s(d?.assistantId);
  const actionId = s(d?.actionId);
  const workspacePath = s(d?.workspacePath);
  const kind = s(w?.kind);
  if (!d || !p || !assistantId || !actionId || workspacePath === null || !ref || !s(ref.instanceId) || !s(ref.projectId) || !presentation || !dir) return null;
  // hostRootNew (project-workspace-root): a new folder under the host's project workspace root; managedRootNew is older approvals.
  if (kind !== "existing" && kind !== "new" && kind !== "managedRootNew" && kind !== "hostRootNew") return null;
  // The schema models only `kind`; cutex sends the anchors beside it (readnow-backend 12-01).
  const parentPath = kind === "new" ? pathOf(w!.parent) : kind === "managedRootNew" ? (pathOf(w!.existingRoot) ?? joinPath(pathOf(w!.hostHome), "project-workspaces")) : kind === "hostRootNew" ? (pathOf(w!.existingRoot) ?? s(w!.root)) : null;
  return {
    approvalId: record.approvalId,
    digest: record.requestSha256,
    state: record.state,
    assistantId,
    actionId,
    projectRef: { instanceId: s(ref.instanceId)!, projectId: s(ref.projectId)! },
    workspacePath,
    createsDirectory: d.createsDirectory === true,
    proposal: {
      name: s(presentation.display_name) ?? "",
      workspaceKind: kind,
      directoryName: kind === "existing" ? null : s(w!.directoryName),
      parentPath,
      director: { name: s(dir.name) ?? "", profile: s(dir.profile) ?? "", model: s(dir.model) ?? "", reasoning: s(dir.reasoning) ?? "", runtime: s(dir.runtime_backend) ?? "" },
      firstTask: s(p.firstTask),
    },
  };
}

function joinPath(parent: string | null, leaf: string): string | null {
  if (!parent) return null;
  const sep = parent.includes("\\") && !parent.includes("/") ? "\\" : "/";
  return parent.endsWith(sep) ? parent + leaf : parent + sep + leaf;
}

/** Where a new folder named `name` lands (display only; cutex resolves the path itself). */
export function newFolderPath(card: CreationCard, name: string): string | null {
  return joinPath(card.proposal.parentPath, name);
}

/** What the owner has on the card. `model` / `reasoning` null: the Profile's own default (cutex resolves it). */
export interface CreationDraft {
  name: string;
  workspace: PaWorkspaceChoice;
  profile: string;
  model: string | null;
  reasoning: string | null;
  firstTask: string | null;
}

export function draftOf(card: CreationCard): CreationDraft {
  const p = card.proposal;
  return {
    name: p.name,
    workspace: p.workspaceKind === "existing" ? { kind: "existing", path: card.workspacePath } : { kind: "new", directoryName: p.directoryName ?? "" },
    profile: p.director.profile,
    model: p.director.model || null,
    reasoning: p.director.reasoning || null,
    firstTask: p.firstTask,
  };
}

const sameWorkspace = (a: PaWorkspaceChoice, b: PaWorkspaceChoice) => (a.kind === "existing" && b.kind === "existing" ? a.path === b.path : a.kind === "new" && b.kind === "new" ? a.directoryName === b.directoryName : false);

/**
 * The approve body's selection: the digest, plus each field the owner changed. A changed Profile sends the model and
 * reasoning only when the owner picked them (cutex resolves the new Profile's defaults for the rest); an unchanged
 * Profile sends just the launch options that differ. Approving as proposed is the digest alone.
 */
export function selectionOf(card: CreationCard, draft: CreationDraft): PaProjectCreationSelection {
  const base = draftOf(card);
  const out: PaProjectCreationSelection = { expectedProposalDigest: card.digest };
  if (draft.name !== base.name) out.projectName = draft.name;
  if (!sameWorkspace(draft.workspace, base.workspace)) out.workspace = draft.workspace;
  const director: NonNullable<PaProjectCreationSelection["director"]> = {};
  const profileChanged = draft.profile !== base.profile;
  if (profileChanged) director.profile = draft.profile;
  if (draft.model && (profileChanged || draft.model !== base.model)) director.model = draft.model;
  if (draft.reasoning && (profileChanged || draft.model !== base.model || draft.reasoning !== base.reasoning)) director.reasoning = draft.reasoning;
  if (Object.keys(director).length) out.director = director;
  // An emptied proposed task is removed (null; omitted would keep it); a new text replaces it.
  const task = draft.firstTask?.trim() ? draft.firstTask : null;
  if (task !== null ? task !== base.firstTask : base.firstTask !== null) out.firstTask = task;
  return out;
}

export function edited(selection: PaProjectCreationSelection): boolean {
  return Object.keys(selection).length > 1;
}

/** A refusal the card names in plain words (others show cutex's message). */
const REFUSALS: Record<string, MessageKey> = {
  project_creation_approval_changed: "paCreate.refusal.changed",
  project_workspace_changed: "paCreate.refusal.workspaceChanged",
  project_workspace_outside_allowed_roots: "paCreate.refusal.outsideRoots",
  project_workspace_already_exists: "paCreate.refusal.exists",
  invalid_workspace_root: "paCreate.refusal.invalidRoot",
  owner_required: "paCreate.refusal.ownerRequired",
  profile_unavailable: "paCreate.refusal.profile",
  assistant_unavailable: "paCreate.refusal.unavailable",
  approval_not_pending: "paCreate.refusal.notPending",
  approval_not_found: "paCreate.refusal.notPending",
  revision_conflict: "paCreate.refusal.revision",
  project_outside_scope: "paCreate.refusal.scope",
  director_runtime_unavailable: "paCreate.refusal.runtime",
  director_runtime_not_ready: "paCreate.refusal.runtime",
  project_creation_director_changed: "paCreate.refusal.directorChanged",
};
export function refusalKey(code: string | null | undefined): MessageKey | null {
  return (code && REFUSALS[code]) || null;
}

/** `cutex.personal-assistant-project-action.v1` as the assistant's tools report it. */
export interface ProjectActionStatus {
  actionId: string;
  state: "approvalRequired" | "approved" | "denied" | "expired" | "completed" | "notFound" | string;
  approvalId: string | null;
  /** The owner's setting decided (auto-confirm). */
  autoConfirmed: boolean;
  projectRef: PaProjectRef | null;
  outcomeUnknown: boolean;
  /** An approved action stopped before the project was published: `state: "blocked"`'s reason (39092455), or the
   *  agent tool's `execution.code`. */
  blocked: string | null;
  updatedAt: string | null;
  directorSessionId: string | null;
  runtime: { status: "ready" | "blocked" | string; code: string | null } | null;
  firstTask: "notRequested" | "pending" | "queued" | string | null;
}

export function readActionStatus(v: unknown): ProjectActionStatus | null {
  const r = o(v);
  if (!r || r.schema !== PA_PROJECT_ACTION_SCHEMA || !s(r.actionId) || !s(r.state)) return null;
  const ref = o(r.projectRef);
  const exec = o(r.execution);
  const result = o(r.result);
  const rt = o(result?.directorRuntime);
  return {
    actionId: s(r.actionId)!,
    state: s(r.state)!,
    approvalId: s(r.approvalId),
    autoConfirmed: r.decisionSource === "ownerSetting",
    projectRef: ref && s(ref.instanceId) && s(ref.projectId) ? { instanceId: s(ref.instanceId)!, projectId: s(ref.projectId)! } : null,
    outcomeUnknown: r.outcomeUnknown === true,
    blocked: r.state === "blocked" ? (s(r.reason) ?? s(exec?.code) ?? "") : exec?.state === "blocked" ? (s(exec.code) ?? "") : null,
    updatedAt: s(r.updatedAt),
    directorSessionId: s(result?.directorSessionId),
    runtime: rt && s(rt.status) ? { status: s(rt.status)!, code: s(rt.code) } : null,
    firstTask: s(result?.firstTaskDelivery),
  };
}

/** Pending creation cards of one assistant (the approvals list as read for its host). */
export function pendingCreations(approvals: readonly ApprovalRecord[] | null | undefined, assistantId: string): CreationCard[] {
  const out: CreationCard[] = [];
  for (const record of approvals ?? []) {
    if (record.state !== "pending" || !isProjectCreation(record)) continue;
    const card = readCreationCard(record);
    if (card && card.assistantId === assistantId) out.push(card);
  }
  return out;
}

/** UTF-8 bytes of the first task (the schema's limit counts bytes). */
export function taskBytes(text: string): number {
  return new TextEncoder().encode(text).length;
}
