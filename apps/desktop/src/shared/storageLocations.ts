// Where a host keeps new work and cold archives (owner 2026-12-10, cutex r329):
// - default directories (docs/management/storage-default-directories.md, `storage-default-directories-v1`):
//   the temporary, quick-chat and temporary-project roots of future sessions, per host;
// - Native archive location (docs/management/archive-location.md): archived agents' Native history moved to another
//   disk every 3 days while the host is idle, or at once after a preview and the owner's confirmation.
// Both are owner-local settings (the host's own desktop credential or SSH). Refusals come back as values so the
// renderer can show the reason code (`directory_unavailable`, `archive_location_invalid`…).

/** Capability (`storageDefaultDirectoriesV1` in the capability map). */
export const STORAGE_DEFAULT_DIRECTORIES_FEATURE = "storage-default-directories-v1";

export const DEFAULT_DIRECTORY_KINDS = ["runtimeTempRoot", "quickChatRoot", "temporaryProjectRoot"] as const;
export type DefaultDirectoryKind = (typeof DEFAULT_DIRECTORY_KINDS)[number];

/** directory_invalid · directory_not_private · directory_in_use · directory_changed · directory_settings_conflict ·
 *  directory_root_limit · directory_unavailable · directory_forbidden · directory_settings_unavailable; a later host may add more. */
export type DefaultDirectoryReason = string;

export interface DefaultDirectoryEntry {
  /** null: the built-in default under the instance home. */
  configuredPath: string | null;
  /** null while a custom root is unavailable (no silent fallback to the system drive). */
  effectivePath: string | null;
  rootId: string | null;
  reasonCode: DefaultDirectoryReason | null;
  status: "available" | "unavailable" | (string & {});
}

export interface DefaultDirectories {
  revision: number;
  directories: Record<DefaultDirectoryKind, DefaultDirectoryEntry>;
}

/** Omitted: kept. null: back to the built-in default for future sessions. */
export type DefaultDirectoryChanges = Partial<Record<DefaultDirectoryKind, string | null>>;

/** A host refusal: its code, message and (directories) the reason code and the field it is about. */
export interface StorageLocationRefusal {
  code: string;
  message: string;
  reasonCode?: string;
  kind?: string;
  /** The path that triggered the refusal (an overlap or scan failure), or the other instance's home with
   *  `directory_in_use` (cutex b6c60bed `details.path`). */
  path?: string;
}
export type StorageLocationResult<T> = { ok: true; value: T } | { ok: false; error: StorageLocationRefusal };

/** `GET/PUT /v2/storage/archive-location`. */
export interface ArchiveLocation {
  /** The saved location (null: none; the archive is opt-in since cutex 28dd0f00). */
  path: string | null;
  configuredPath: string | null;
  automatic: boolean;
}

/** `/v2/storage`'s `archive` object (hosts with the Native archive; absent on older hosts). */
export interface ColdArchiveStatus {
  location?: string | null;
  targetAvailable?: boolean;
  automatic?: boolean;
  intervalDays?: number;
  /** disabled · scheduled · waitingForIdle · locationUnavailable · unavailable (the host could not read it). */
  state: string;
  /** Unix seconds. */
  nextAt?: number | null;
  lastBatchAt?: number | null;
  /** Total archived bytes (newer hosts); older hosts: the desktop adds up finished runs. */
  archivedBytes?: number;
  /** Archives imported from archive-keeper (their sizes are not reported). */
  keeperReceipts?: number;
}

export interface ArchivePreviewItem {
  sessionId: string;
  status: "candidate" | "blocked" | (string & {});
  code?: string;
  reason?: string;
  bytes?: number;
}
export interface ArchivePreview {
  location: string | null;
  items: ArchivePreviewItem[];
  candidateCount: number;
  totalBytes: number;
  /** Only when it can run (a location is set and something can move); Unix seconds. */
  previewId?: string;
  expiresAt?: number;
}

/** preview · queued · finished. */
export type ArchiveJobState = "preview" | "queued" | "finished" | (string & {});
export interface ArchiveJobRow {
  id: string;
  state: ArchiveJobState;
  location: string | null;
  automatic: boolean;
  createdAt: number;
  finishedAt: number | null;
  totalItems: number;
  failedItems: number;
}
export interface ArchiveJob {
  id: string;
  state: ArchiveJobState;
  location: string | null;
  totalBytes: number;
  completedBytes: number;
  /** pending · running · moved · skipped · failed. */
  items: { sessionId: string; relativePath: string; bytes: number; status: string; error?: string | null; /** Newer hosts, e.g. archive_location_full. */ reasonCode?: string | null }[];
}

/** At most this many archived agents per preview (cutex). */
export const ARCHIVE_PREVIEW_LIMIT = 100;

export interface StorageLocationsApi extends WorkspaceMigrationsApi, TempRootRecoveryApi, DirectoryRootRecoveryApi {
  storageDefaultDirectories(): Promise<StorageLocationResult<DefaultDirectories>>;
  setStorageDefaultDirectories(expectedRevision: number, changes: DefaultDirectoryChanges): Promise<StorageLocationResult<DefaultDirectories>>;
  archiveLocation(): Promise<StorageLocationResult<ArchiveLocation>>;
  /** `{path, automatic}` saves a path (a path-only save turns automatic off); `{automatic}` keeps the saved path
   *  (enabling needs one); `{path: null}` clears it and turns automatic off. */
  setArchiveLocation(input: { path?: string | null; automatic?: boolean }): Promise<StorageLocationResult<ArchiveLocation>>;
  archivePreview(sessionIds: string[]): Promise<StorageLocationResult<ArchivePreview>>;
  /** Starts a confirmed preview (or retries a listed job's failed items). */
  archiveStart(id: string): Promise<StorageLocationResult<ArchiveJob>>;
  archiveJobs(): Promise<StorageLocationResult<{ jobs: ArchiveJobRow[] }>>;
  archiveJob(id: string): Promise<StorageLocationResult<ArchiveJob>>;
}

// ── Existing workspace migrations (cutex storage-workspace-migrations.md, `storage-workspace-migrations-v1`) ──
// Moves an agent's or quick chat's private workspace to the current default roots. The job waits for the current turn
// to end; the original directory is always kept, so starting needs no confirmation.
export const STORAGE_WORKSPACE_MIGRATIONS_FEATURE = "storage-workspace-migrations-v1";
/** Per preview request (cutex). */
export const WORKSPACE_PREVIEW_LIMIT = 100;

export interface WorkspaceMigrationPreviewItem {
  sessionId: string;
  eligible: boolean;
  /** Why not (workspace_explicit_cwd, workspace_already_at_default…); null when eligible. */
  reasonCode: string | null;
  revision?: number;
  currentCwd?: string;
  targetRoot?: string;
  targetTempRoot?: string | null;
  copiesWorkspace?: boolean;
  estimatedBytes?: number;
  estimatedFiles?: number;
  /** Opaque, bound to this session, revision, roots and source. */
  confirmation?: string;
}
/** waitingForIdle · stopping · copying · restarting · rollingBack · complete · failed; a later host may add more. */
export type WorkspaceMigrationStage = "waitingForIdle" | "stopping" | "copying" | "restarting" | "rollingBack" | "complete" | "failed" | (string & {});
export interface WorkspaceMigrationItem {
  sessionId: string;
  stage: WorkspaceMigrationStage;
  reasonCode: string | null;
  sourceCwd: string | null;
  targetCwd: string | null;
  restoresOnline?: boolean;
}
export interface WorkspaceMigrationJob {
  jobId: string;
  complete: boolean;
  items: WorkspaceMigrationItem[];
}

// ── Recovering an unavailable temporary directory (cutex storage-default-directories.md, `storage-temp-root-recovery-v1`) ──
// After a drive was reformatted, or the host name or instance home changed, sessions bound to a registered temporary
// root cannot start (startup reports `details.rootId` and `recoveryActions`). The owner either binds the same path
// again or moves the stopped sessions back to the built-in temporary directory. Neither copies or removes files.
export const STORAGE_TEMP_ROOT_RECOVERY_FEATURE = "storage-temp-root-recovery-v1";
export interface TempRootSession {
  sessionId: string;
  runtimeGeneration: number;
  /** Stopped (no runtime, no pending launch): can be moved back to the default now. */
  resettable: boolean;
}
export interface TempRootRecovery {
  rootId: string;
  configuredPath: string;
  revision: number;
  available: boolean;
  reasonCode: string | null;
  /** Next page cursor (`?after=`), null at the end. */
  next: string | null;
  /** What cutex offers for this root (`rebind`, `resetSessions`); the panel shows only these. Absent on hosts
   *  before the field: the b6c60bed set for the kind (both here). */
  recoveryActions?: string[];
  sessions: TempRootSession[];
}
export interface TempRootRecoveryApi {
  storageTempRoot(rootId: string, after?: string): Promise<StorageLocationResult<TempRootRecovery>>;
  /** Re-registers the same path, keeping the root ID and the sessions' bindings. */
  storageTempRootRebind(rootId: string, expectedRevision: number): Promise<StorageLocationResult<DefaultDirectories>>;
  /** Stopped sessions start in the built-in temporary directory from their next launch (atomic, up to 100). */
  storageTempRootResetSessions(rootId: string, sessions: { sessionId: string; expectedRuntimeGeneration: number }[]): Promise<StorageLocationResult<{ rootId: string; updated: number }>>;
}

// ── Recovering a quick-chat or temporary-project directory (`storage-directory-root-recovery-v1`) ──
// Only 重新绑定 (the same path); its sessions keep their own workspaces, so there is no reset.
export const STORAGE_DIRECTORY_ROOT_RECOVERY_FEATURE = "storage-directory-root-recovery-v1";
export interface DirectoryRootStatus {
  rootId: string;
  kind: DefaultDirectoryKind;
  configuredPath: string;
  revision: number;
  available: boolean;
  reasonCode: string | null;
  /** As TempRootRecovery.recoveryActions (absent on older hosts: `rebind`). */
  recoveryActions?: string[];
}
export interface DirectoryRootRecoveryApi {
  storageDirectoryRoot(rootId: string): Promise<StorageLocationResult<DirectoryRootStatus>>;
  /** Re-registers the same private path, keeping the root ID and per-workspace ownership. */
  storageDirectoryRootRebind(rootId: string, expectedRevision: number): Promise<StorageLocationResult<DefaultDirectories>>;
}

export interface WorkspaceMigrationsApi {
  workspaceMigrationPreview(sessionIds: string[]): Promise<StorageLocationResult<{ items: WorkspaceMigrationPreviewItem[] }>>;
  /** requestId: a fresh UUID per selection; the same body with the same ID reads the same job. */
  workspaceMigrationStart(requestId: string, sessions: { sessionId: string; confirmation: string }[]): Promise<StorageLocationResult<WorkspaceMigrationJob>>;
  workspaceMigrationJob(jobId: string): Promise<StorageLocationResult<WorkspaceMigrationJob>>;
  /** Cancels the job's items that have not started; started ones finish or roll back. */
  workspaceMigrationCancel(jobId: string): Promise<StorageLocationResult<WorkspaceMigrationJob>>;
}
