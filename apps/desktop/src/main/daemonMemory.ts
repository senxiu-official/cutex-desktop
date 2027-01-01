import { CutexApiError } from "@cutex-desktop/cutex-client";
import type { ConfirmRevert } from "../shared/incomingReview";
import type { ProjectMemoryMutation } from "../shared/ipc";
import { isOpaqueId, memoryRestoreBody, type MemoryVersionResult } from "../shared/memoryRevert";

export function memoryFilePath(projectId: string, file: string): string {
  if (typeof projectId !== "string" || typeof file !== "string" || !projectId || !file) throw new Error("bad memory path");
  return `/v2/projects/${encodeURIComponent(projectId)}/memory/${encodeURIComponent(file)}`;
}

/** The project's version collection; `versionId` (required by the detail, undo / forget and release routes) is checked
 *  by each method, so a missing one never falls back to the collection. A "." or ".." segment stays a dot segment when
 *  encoded: refused before any request. */
export function memoryVersionPath(projectId: string, versionId?: string, action?: "undo" | "forget" | "release-rewind"): string {
  if (!isOpaqueId(projectId)) throw new Error("bad memory project");
  const base = `/v2/projects/${encodeURIComponent(projectId)}/memory-versions`;
  if (versionId === undefined && action === undefined) return base;
  if (!isOpaqueId(versionId)) throw new Error("bad memory version");
  return `${base}/${encodeURIComponent(versionId)}${action ? "/" + action : ""}`;
}

/** confirmRevert as sent: the memory selection checked here (both fields or neither, opaque ids), nothing else added. */
export function confirmRevertBody(params: ConfirmRevert): ConfirmRevert {
  const { restoreMemoryIds, memoryPlanDigest, ...rest } = params;
  const memory = memoryRestoreBody(restoreMemoryIds, memoryPlanDigest);
  return memory ? { ...rest, ...memory } : rest;
}

/** A coded cutex refusal of a memory version call as data; transport, auth and server failures still throw. */
export function memoryVersionRefusal(error: unknown): MemoryVersionResult {
  if (!(error instanceof CutexApiError) || error.status >= 500 || error.status === 401 || error.code.startsWith("http_")) throw error;
  return { ok: false, code: error.code, message: error.message };
}

/** A cutex memory refusal as data (`ProjectMemoryMutation`); transport and other failures still throw. */
export function memoryRefusal(error: unknown): ProjectMemoryMutation {
  if (!(error instanceof CutexApiError) || error.status >= 500 || error.status === 401 || error.status === 403) throw error;
  if (error.code === "revision_conflict") {
    const current = (error.details as { currentRevision?: unknown } | null | undefined)?.currentRevision;
    return { ok: false, code: "revision_conflict", currentRevision: typeof current === "string" ? current : null, message: error.message };
  }
  const code = error.code === "invalid_memory_file" || error.code === "invalid_memory_content" || error.code === "memory_not_found" || error.code === "memory_index_read_only" ? error.code : "other";
  return { ok: false, code, message: error.message };
}
