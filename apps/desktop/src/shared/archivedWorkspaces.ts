// Archived workspace statistics (cutex feat/archived-workspace-stats; docs/management/archived-workspaces.md, schema
// archived-workspace-stats.json). Owner-only. Logical bytes of an archived project's workspace folder, never part of the
// host storage totals. The desktop shows stats and simple git warnings; the owner decides what to delete (owner
// 2026-12-06: no 「可以删」 verdict).

/** Capability (`archivedWorkspaceStats` in the capability map). */
export const ARCHIVED_WORKSPACE_FEATURE = "archived-workspace-stats";

export interface ArchivedWorkspaceCount { files: number; bytes: number }
/** gitUncommitted · gitUnpushed · gitStash · gitExternalWorktree; a later host may add more. */
export type ArchivedWorkspaceWarning = "gitUncommitted" | "gitUnpushed" | "gitStash" | "gitExternalWorktree" | (string & {});
/** complete · partial · cancelled · missingRoot · unavailableRoot. */
export type ArchivedWorkspaceOutcome = "complete" | "partial" | "cancelled" | "missingRoot" | "unavailableRoot" | (string & {});
/** Why a root failed: missingRoot → notFound; unavailableRoot → parentLink · rootLink · notDirectory · permissionDenied · invalidPath · ioError. */
export type ArchivedWorkspaceReason = "notFound" | "parentLink" | "rootLink" | "notDirectory" | "permissionDenied" | "invalidPath" | "ioError" | (string & {});
/** The scan job: queued · running · cancelling · publishing. */
export type ArchivedWorkspaceScanStatus = "queued" | "running" | "cancelling" | "publishing" | (string & {});
/** pending · scanning · ready · storageError · notScanned (an older archive: scanned only when the owner asks). */
export type ArchivedWorkspaceState = "pending" | "scanning" | "ready" | "storageError" | "notScanned" | (string & {});
export type ArchivedWorkspacePhase = "queued" | "walking" | "git" | "finished" | "publishing" | (string & {});

export interface ArchivedWorkspaceSummary {
  finishedAt: string;
  outcome: ArchivedWorkspaceOutcome;
  total: ArchivedWorkspaceCount;
  lastModifiedAt: string | null;
  linkCount: number;
  repositoryCount: number;
  warnings: ArchivedWorkspaceWarning[];
  /** Set for missingRoot / unavailableRoot. */
  reason?: ArchivedWorkspaceReason | null;
}

export interface ArchivedWorkspaceScan {
  id: string;
  cancelRequested: boolean;
  progress: { phase: ArchivedWorkspacePhase; entries: number; bytes: number; repositoriesChecked: number };
  status: ArchivedWorkspaceScanStatus;
  /** Stops advancing while a filesystem call blocks (e.g. an offline network drive). */
  lastProgressAt: string;
  /** Windows: the scan may hold handles that prevent deleting the folder (「扫描中，先取消再删」). */
  blocksWorkspaceDeletion: boolean;
}

export interface ArchivedWorkspaceRow {
  projectId: string;
  name: string;
  workspaceRoot: string;
  archivedAt: string;
  state: ArchivedWorkspaceState;
  insideCutexHome: boolean;
  overlappingStorageBuckets: string[];
  summary: ArchivedWorkspaceSummary | null;
  scan: ArchivedWorkspaceScan | null;
  lastScanOutcome: ArchivedWorkspaceOutcome | null;
}

export interface ArchivedWorkspaceRepository {
  path: string;
  uncommittedChanges: number | null;
  untrackedCount: number | null;
  unpushedCommits: number | null;
  branchesWithoutUpstream: string[] | null;
  stashCount: number | null;
  externalWorktrees: string[] | null;
  incomplete: boolean;
  bare: boolean;
}

export interface ArchivedWorkspaceSnapshot {
  startedAt: string;
  finishedAt: string;
  outcome: ArchivedWorkspaceOutcome;
  limits: string[];
  statErrors: number;
  entriesVisited: number;
  total: ArchivedWorkspaceCount;
  breakdown: { git: ArchivedWorkspaceCount; dependencies: ArchivedWorkspaceCount; buildCaches: ArchivedWorkspaceCount; other: ArchivedWorkspaceCount };
  lastModifiedAt: string | null;
  linkCount: number;
  links: { path: string; target: string | null }[];
  repositories: ArchivedWorkspaceRepository[];
  warnings: ArchivedWorkspaceWarning[];
  reason?: ArchivedWorkspaceReason | null;
}

export interface ArchivedWorkspacePage { projects: ArchivedWorkspaceRow[]; nextAfter: string | null }
export interface ArchivedWorkspaceDetail { project: ArchivedWorkspaceRow; snapshot: ArchivedWorkspaceSnapshot | null }

export interface ArchivedWorkspacesApi {
  /** `GET /v2/storage/archived-workspaces?limit=&after=` (ordered by project ID). */
  archivedWorkspaces(query?: { limit?: number; after?: string }): Promise<ArchivedWorkspacePage>;
  /** `GET /v2/storage/archived-workspaces/{projectId}`. */
  archivedWorkspace(projectId: string): Promise<ArchivedWorkspaceDetail>;
  /** `POST …/{projectId}/scan`: starts or joins the current scan (owner). */
  archivedWorkspaceScan(projectId: string): Promise<{ scan: ArchivedWorkspaceScan }>;
  /** `DELETE …/{projectId}/scan/{scanId}`: cancels that scan; deletes nothing. 409 scan_not_cancellable when it ended. */
  archivedWorkspaceCancelScan(projectId: string, scanId: string): Promise<{ scan: ArchivedWorkspaceScan }>;
}

/** A scan queued, running, cancelling or publishing (the row has a job), or the row says scanning. */
export function scanRunning(row: Pick<ArchivedWorkspaceRow, "state" | "scan">): boolean {
  return row.state === "scanning" || !!row.scan;
}

/** Running with no progress for this long: a filesystem call may be blocked (an offline network drive). */
export const STALLED_AFTER_MS = 30_000;
export function scanStalled(scan: Pick<ArchivedWorkspaceScan, "status" | "lastProgressAt"> | null | undefined, now: number): boolean {
  if (!scan || scan.status !== "running") return false;
  const at = Date.parse(scan.lastProgressAt);
  return Number.isFinite(at) && now - at > STALLED_AFTER_MS;
}
