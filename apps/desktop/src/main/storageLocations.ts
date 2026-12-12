import { CutexApiError, type CutexClient } from "@cutex-desktop/cutex-client";
import { ARCHIVE_PREVIEW_LIMIT, DEFAULT_DIRECTORY_KINDS, WORKSPACE_PREVIEW_LIMIT, type TempRootRecovery, type DirectoryRootStatus, type WorkspaceMigrationJob, type WorkspaceMigrationPreviewItem, type ArchiveJob, type ArchiveLocation, type ArchivePreview, type ArchiveJobRow, type DefaultDirectories, type DefaultDirectoryChanges, type StorageLocationResult, type StorageLocationsApi } from "../shared/storageLocations";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS: ReadonlySet<string> = new Set(DEFAULT_DIRECTORY_KINDS);

function uuid(input: unknown): string {
  if (typeof input !== "string" || !UUID.test(input)) throw new Error("invalid archive migration id");
  return input;
}
function rootIdOf(input: unknown): string {
  if (typeof input !== "string" || !/^[A-Za-z0-9._:-]{1,256}$/.test(input)) throw new Error("invalid storage root id");
  return input;
}
/** An absolute host path as typed or picked; cutex checks the rules (outside the home, private, no links). */
function hostPath(input: unknown): string {
  if (typeof input !== "string" || !input.trim() || input.length > 4096 || /[\x00-\x1f\x7f]/.test(input)) throw new Error("invalid storage path");
  return input;
}
function changes(input: unknown): DefaultDirectoryChanges {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("invalid default directory change");
  const entries = Object.entries(input as Record<string, unknown>);
  if (!entries.length || entries.some(([key, value]) => !KINDS.has(key) || (value !== null && typeof value !== "string"))) throw new Error("invalid default directory change");
  return Object.fromEntries(entries.map(([key, value]) => [key, value === null ? null : hostPath(value)]));
}
function sessionIds(input: unknown, limit = ARCHIVE_PREVIEW_LIMIT): string[] {
  if (!Array.isArray(input) || !input.length || input.length > limit || input.some((id) => typeof id !== "string" || !id || id.length > 256 || /[\x00-\x1f\x7f]/.test(id))) throw new Error("invalid archive session selection");
  return [...new Set(input as string[])];
}

/** A host refusal as a value (code, message and the directory reason / field when cutex gives them). */
async function result<T>(run: () => Promise<T>): Promise<StorageLocationResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    if (!(error instanceof CutexApiError)) throw error;
    const details = (error.details && typeof error.details === "object" ? error.details : {}) as { reasonCode?: unknown; kind?: unknown; path?: unknown };
    const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
    return { ok: false, error: { code: error.code, message, ...(typeof details.reasonCode === "string" ? { reasonCode: details.reasonCode } : {}), ...(typeof details.kind === "string" ? { kind: details.kind } : {}), ...(typeof details.path === "string" && details.path.length <= 4096 ? { path: details.path } : {}) } };
  }
}

/** Fixed routes only; mutations are sent once (cutex owns the revision and the preview binding). */
export function storageLocationsApi(client: Pick<CutexClient, "request">): StorageLocationsApi {
  return {
    storageDefaultDirectories: () => result(() => client.request<DefaultDirectories>("GET", "/v2/storage/default-directories")),
    setStorageDefaultDirectories(expectedRevision, input) {
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("invalid default directory revision");
      const body = { expectedRevision, changes: changes(input) };
      return result(() => client.request<DefaultDirectories>("PATCH", "/v2/storage/default-directories", { body }));
    },
    archiveLocation: () => result(() => client.request<ArchiveLocation>("GET", "/v2/storage/archive-location")),
    setArchiveLocation(input) {
      if (!input || typeof input !== "object" || Object.keys(input).some((key) => key !== "path" && key !== "automatic")) throw new Error("invalid archive location");
      if (input.automatic !== undefined && typeof input.automatic !== "boolean") throw new Error("invalid archive location");
      if (!("path" in input) && input.automatic === undefined) throw new Error("invalid archive location");
      const body = { ...("path" in input ? { path: input.path === null || input.path === undefined ? null : hostPath(input.path) } : {}), ...(input.automatic === undefined ? {} : { automatic: input.automatic }) };
      return result(() => client.request<ArchiveLocation>("PUT", "/v2/storage/archive-location", { body }));
    },
    archivePreview(ids) {
      const body = { sessionIds: sessionIds(ids) };
      return result(() => client.request<ArchivePreview>("POST", "/v2/storage/archive-migrations/preview", { body }));
    },
    archiveStart(id) {
      const body = { previewId: uuid(id), confirmed: true };
      return result(() => client.request<ArchiveJob>("POST", "/v2/storage/archive-migrations", { body }));
    },
    workspaceMigrationPreview(ids) {
      const body = { sessionIds: sessionIds(ids, WORKSPACE_PREVIEW_LIMIT) };
      return result(() => client.request<{ items: WorkspaceMigrationPreviewItem[] }>("POST", "/v2/storage/workspace-migrations/preview", { body }));
    },
    workspaceMigrationStart(requestId, sessions) {
      if (!Array.isArray(sessions) || !sessions.length || sessions.length > WORKSPACE_PREVIEW_LIMIT || sessions.some((s) => !s || typeof s.confirmation !== "string" || !s.confirmation || s.confirmation.length > 8192)) throw new Error("invalid workspace migration selection");
      const ids = sessionIds(sessions.map((s) => s.sessionId), WORKSPACE_PREVIEW_LIMIT);
      if (ids.length !== sessions.length) throw new Error("invalid workspace migration selection");
      const body = { requestId: uuid(requestId), sessions: sessions.map((s) => ({ sessionId: s.sessionId, confirmation: s.confirmation })) };
      return result(() => client.request<WorkspaceMigrationJob>("POST", "/v2/storage/workspace-migrations", { body }));
    },
    workspaceMigrationJob: (id) => { const checked = uuid(id); return result(() => client.request<WorkspaceMigrationJob>("GET", `/v2/storage/workspace-migrations/${checked}`)); },
    workspaceMigrationCancel: (id) => { const checked = uuid(id); return result(() => client.request<WorkspaceMigrationJob>("POST", `/v2/storage/workspace-migrations/${checked}/cancel`, { body: {} })); },
    storageTempRoot(rootId, after) {
      if (after !== undefined && (typeof after !== "string" || !/^[A-Za-z0-9._:-]{1,256}$/.test(after))) throw new Error("invalid temp root cursor");
      const path = `/v2/storage/default-directories/temp-roots/${encodeURIComponent(rootIdOf(rootId))}`;
      return result(() => client.request<TempRootRecovery>("GET", path, after === undefined ? undefined : { query: { after } }));
    },
    storageTempRootRebind(rootId, expectedRevision) {
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("invalid default directory revision");
      const path = `/v2/storage/default-directories/temp-roots/${encodeURIComponent(rootIdOf(rootId))}/rebind`;
      return result(() => client.request<DefaultDirectories>("POST", path, { body: { expectedRevision, confirmed: true } }));
    },
    storageTempRootResetSessions(rootId, sessions) {
      if (!Array.isArray(sessions) || !sessions.length || sessions.length > WORKSPACE_PREVIEW_LIMIT || sessions.some((s) => !s || !Number.isSafeInteger(s.expectedRuntimeGeneration) || s.expectedRuntimeGeneration < 0)) throw new Error("invalid temp root session selection");
      const ids = sessionIds(sessions.map((s) => s.sessionId), WORKSPACE_PREVIEW_LIMIT);
      if (ids.length !== sessions.length) throw new Error("invalid temp root session selection");
      const path = `/v2/storage/default-directories/temp-roots/${encodeURIComponent(rootIdOf(rootId))}/reset-sessions`;
      return result(() => client.request<{ rootId: string; updated: number }>("POST", path, { body: { confirmed: true, sessions: sessions.map((s) => ({ sessionId: s.sessionId, expectedRuntimeGeneration: s.expectedRuntimeGeneration })) } }));
    },
    storageDirectoryRoot: (rootId) => { const path = `/v2/storage/default-directories/roots/${encodeURIComponent(rootIdOf(rootId))}`; return result(() => client.request<DirectoryRootStatus>("GET", path)); },
    storageDirectoryRootRebind(rootId, expectedRevision) {
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("invalid default directory revision");
      const path = `/v2/storage/default-directories/roots/${encodeURIComponent(rootIdOf(rootId))}/rebind`;
      return result(() => client.request<DefaultDirectories>("POST", path, { body: { expectedRevision, confirmed: true } }));
    },
    archiveJobs: () => result(() => client.request<{ jobs: ArchiveJobRow[] }>("GET", "/v2/storage/archive-migrations")),
    archiveJob: (id) => { const checked = uuid(id); return result(() => client.request<ArchiveJob>("GET", `/v2/storage/archive-migrations/${checked}`)); },
  };
}
