/**
 * A session that cannot start because a registered default directory is unavailable (cutex b6c60bed,
 * storage-default-directories.md): the start / come-online refusal has a `directory_*` code and details
 * `reasonCode`, `kind`, `rootId` and `recoveryActions`. The conversation's start-error line then links to
 * Settings → 存储, where that directory's recovery panel is (重新绑定; for the temporary directory also
 * 改回默认临时目录). Startup never changes the binding by itself.
 *
 * Main turns the refusal into a fixed-shape wire message (IPC keeps only the message; no daemon text or path
 * crosses it), the renderer reads it back with `directoryRootBlock` (same as shared/pinnedModel).
 */
import { DEFAULT_DIRECTORY_KINDS, type DefaultDirectoryKind } from "./storageLocations";

const WIRE = "directory_root_blocked:";
const ROOT_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const CODE = /^directory_[a-z_]{1,64}$/;

export interface DirectoryRootBlock {
  /** The reason code (`directory_changed`, `directory_unavailable`, …). */
  code: string;
  rootId: string;
  kind: DefaultDirectoryKind | null;
}

function blockOf(code: unknown, details: unknown): DirectoryRootBlock | null {
  const d = (details && typeof details === "object" && !Array.isArray(details) ? details : {}) as Record<string, unknown>;
  const reason = typeof d.reasonCode === "string" && CODE.test(d.reasonCode) ? d.reasonCode : typeof code === "string" && CODE.test(code) ? code : null;
  if (!reason || typeof d.rootId !== "string" || !ROOT_ID.test(d.rootId)) return null;
  const kind = (DEFAULT_DIRECTORY_KINDS as readonly unknown[]).includes(d.kind) ? (d.kind as DefaultDirectoryKind) : null;
  return { code: reason, rootId: d.rootId, kind };
}

/** Main / store: the refusal (a CutexApiError, or a `startFailed` event's `{code, details}`) as a wire message, else null. */
export function directoryRootWire(error: unknown): string | null {
  const e = error as { code?: unknown; details?: unknown } | null;
  const block = e && typeof e === "object" ? blockOf(e.code, e.details) : null;
  return block ? wireOf(block) : null;
}

export function wireOf(block: DirectoryRootBlock): string {
  return WIRE + JSON.stringify(block);
}

/** Renderer: the refusal read back from an IPC error or a saved start-error message, else null. */
export function directoryRootBlock(error: unknown): DirectoryRootBlock | null {
  const direct = directoryRootWire(error);
  const message = (direct ?? (error instanceof Error ? error.message : String(error ?? "")))
    .replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
  if (!message.startsWith(WIRE)) return null;
  try {
    const data = JSON.parse(message.slice(WIRE.length)) as Record<string, unknown> | null;
    return data && typeof data === "object" ? blockOf(data.code, { reasonCode: data.code, rootId: data.rootId, kind: data.kind }) : null;
  } catch {
    return null;
  }
}

/** The Settings → 存储 anchor of a directory row (DefaultDirectoriesSection); the section when cutex named no kind. */
export function directoryRowAnchor(kind: DefaultDirectoryKind | null): string {
  return kind ? `storage-dir-${kind}` : "storage-dirs";
}
