// Shared file transfer v1 (cutex docs/management/shared-file-transfer-v1.md, r47 GO 2026-12-05): the binary data plane
// for session file attachments (upload) and pinned downloads (session attachments, artifact versions). Bytes move as
// raw `application/octet-stream` blocks of a fixed layout (`blockBytes`, 1–4 MiB, last block shorter), each with its
// SHA-256; the whole is checked against the declared SHA at commit / after the last block. Control requests are JSON.
// Used from Electron main (desktop) and the phone; callers hold one block in memory at a time, never the whole file.
// Field names follow the contract; anything the host sends is validated here before it is trusted.
import type { CutexClient } from "./client";
import { CutexApiError } from "./errors";

/** The binary data plane itself (upload and download routes). */
export const FILE_TRANSFER_BINARY = "file-transfer-binary-v1";
/** Plain files as session attachments (upload → `fileAttachments` on submit → history cards). */
export const SESSION_FILE_ATTACHMENTS = "session-file-attachments-v1";
/** Pinned artifact versions over `/v2/file-downloads`. */
export const ARTIFACT_BINARY_DOWNLOAD = "artifact-binary-download-v1";

/** The owner's hard limit for one plain attachment (2026-12-05): 1 GiB. */
export const FILE_ATTACHMENT_MAX_BYTES = 1024 * 1024 * 1024;
/** Per message (contract: at most eight files in one message). */
export const FILE_ATTACHMENTS_PER_MESSAGE = 8;
export const FILE_BLOCK_MAX_BYTES = 4 * 1024 * 1024;

const SHA = /^[0-9a-f]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export type FileDownloadTarget =
  | { kind: "session-attachment"; sessionId: string; fileId: string }
  | { kind: "artifact-version"; artifactId: string; version: number };

export interface FileDownloadLease {
  downloadId: string;
  bytes: number;
  blockBytes: number;
  sha256: string;
  /** The pinned version's identity: a renewed lease continues saved bytes only when this, bytes and sha256 match. */
  revision: string;
  expiresAt: string | null;
}

export type FileUploadState = "receiving" | "verifying" | "committed" | "canceled" | "expired" | "rejected";

/** A committed plain attachment as the host describes it (no host path: the desktop never needs one). */
export interface FileAttachmentInfo {
  fileId: string;
  name: string;
  bytes: number;
  mime: string;
  sha256: string;
  createdAt: string | null;
  /** `removed`: the owner removed it (history keeps name / size / type); `unavailable`: the bytes cannot be served. */
  state: "available" | "removed" | "unavailable";
}

export interface FileUploadStatus {
  transferId: string;
  state: FileUploadState;
  blockBytes: number;
  bytes: number;
  /** Bytes the host has confirmed (synced); progress counts only these. */
  confirmedBytes: number;
  /** Block indexes still missing (the page the host returned; empty when none are). */
  missing: number[];
  expiresAt: string | null;
  attachment: FileAttachmentInfo | null;
  error: { code: string; message: string } | null;
}

/** Only these two task identifiers can accompany a browser material read. */
type BrowserFileRead = { requestId: string; leaseId: string };

export interface FileUploadRequest {
  requestId: string;
  sessionId: string;
  name: string;
  bytes: number;
  mediaType: string;
  sha256: string;
  browserImport?: BrowserFileRead & { guestId: string; downloadId: string };
}

const enc = encodeURIComponent;
const safeInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const str = (v: unknown, max = 4096): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

function invalid(what: string): never {
  throw new CutexApiError(502, "file_transfer_invalid_response", `invalid ${what} from host`);
}

function blockBytesOf(v: unknown): number {
  if (!safeInt(v) || v < 1024 * 1024 || v > FILE_BLOCK_MAX_BYTES) invalid("block size");
  return v;
}

/** Number of blocks of a file in the fixed layout (zero-byte files have none). */
export function fileBlockCount(bytes: number, blockBytes: number): number {
  return bytes === 0 ? 0 : Math.ceil(bytes / blockBytes);
}

/** Exact length of block `index` in the fixed layout. */
export function fileBlockLength(bytes: number, blockBytes: number, index: number): number {
  const start = index * blockBytes;
  if (!Number.isSafeInteger(index) || index < 0 || start >= bytes) throw new RangeError("block index out of range");
  return Math.min(blockBytes, bytes - start);
}

export function parseFileAttachment(raw: unknown): FileAttachmentInfo {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object" || !str(r.fileId, 128) || !ID.test(r.fileId) || typeof r.name !== "string" || !safeInt(r.bytes)) invalid("file attachment");
  const sha = typeof r.sha256 === "string" ? r.sha256.toLowerCase() : "";
  const state = r.state === "removed" || r.state === "unavailable" ? r.state : "available";
  return {
    fileId: r.fileId,
    name: r.name.slice(0, 255),
    bytes: r.bytes,
    mime: typeof r.mime === "string" && r.mime ? r.mime : typeof r.mediaType === "string" && r.mediaType ? r.mediaType : "application/octet-stream",
    sha256: SHA.test(sha) ? sha : "",
    createdAt: typeof r.createdAt === "string" ? r.createdAt : null,
    state,
  };
}

function parseLease(raw: unknown): FileDownloadLease {
  const r = raw as Record<string, unknown> | null;
  if (!r || !str(r.downloadId, 128) || !ID.test(r.downloadId) || !safeInt(r.bytes) || typeof r.sha256 !== "string" || !SHA.test(r.sha256.toLowerCase())) invalid("download lease");
  return {
    downloadId: r.downloadId,
    bytes: r.bytes,
    blockBytes: blockBytesOf(r.blockBytes),
    sha256: r.sha256.toLowerCase(),
    revision: typeof r.revision === "string" && r.revision ? r.revision : r.sha256.toLowerCase(),
    expiresAt: typeof r.expiresAt === "string" ? r.expiresAt : null,
  };
}

function parseStatus(raw: unknown, fallback?: { bytes: number }): FileUploadStatus {
  const r = raw as Record<string, unknown> | null;
  if (!r || !str(r.transferId, 128) || !ID.test(r.transferId)) invalid("upload status");
  const states: FileUploadState[] = ["receiving", "verifying", "committed", "canceled", "expired", "rejected"];
  if (!states.includes(r.state as FileUploadState)) invalid("upload state");
  const bytes = safeInt(r.bytes) ? r.bytes : fallback?.bytes ?? 0;
  const confirmed = safeInt(r.confirmedBytes) ? r.confirmedBytes : safeInt(r.receivedBytes) ? r.receivedBytes : 0;
  const missing = Array.isArray(r.missing) ? r.missing.filter(safeInt)
    // Block numbers, half-open [from, to) (1A, 2026-12-05); `nextCursor` pages further gaps (blocks past this page are put again).
    : Array.isArray(r.missingRanges) ? (r.missingRanges as unknown[]).flatMap((x) => {
      const range = x as { from?: unknown; to?: unknown } | null;
      if (!range || !safeInt(range.from) || !safeInt(range.to) || range.to <= range.from || range.to - range.from > 4096) return [];
      return Array.from({ length: range.to - range.from }, (_, i) => (range.from as number) + i);
    }) : [];
  const error = r.error && typeof r.error === "object" ? { code: String((r.error as { code?: unknown }).code ?? "file_transfer_failed"), message: String((r.error as { message?: unknown }).message ?? "") } : null;
  const attachment = r.attachment ?? r.fileAttachment;
  return {
    transferId: r.transferId,
    state: r.state as FileUploadState,
    blockBytes: blockBytesOf(r.blockBytes ?? FILE_BLOCK_MAX_BYTES),
    bytes,
    confirmedBytes: Math.min(confirmed, bytes),
    missing,
    expiresAt: typeof r.expiresAt === "string" ? r.expiresAt : null,
    attachment: attachment ? parseFileAttachment(attachment) : null,
    error,
  };
}

async function errorFrom(response: Response): Promise<CutexApiError> {
  let body: unknown = null;
  try { body = await response.json(); } catch { body = null; }
  return CutexApiError.fromBody(response.status, body);
}

/** Read a response body of exactly `count` bytes into one buffer (one block: at most 4 MiB). */
async function exactBody(response: Response, count: number, check?: () => void): Promise<Uint8Array> {
  const bytes = new Uint8Array(count);
  const reader = response.body?.getReader();
  if (!reader) {
    if (count === 0) return bytes;
    throw new CutexApiError(502, "file_transfer_invalid_response", "missing block body");
  }
  let got = 0;
  try {
    for (;;) {
      const part = await reader.read();
      check?.();
      if (part.done) break;
      if (got + part.value.length > count) throw new CutexApiError(502, "file_transfer_invalid_response", "block body exceeds its length");
      bytes.set(part.value, got);
      got += part.value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (got !== count) throw new CutexApiError(502, "file_transfer_truncated", "truncated block body");
  return bytes;
}

// ---- downloads -----------------------------------------------------------------------------------------------

function browserId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !/^(?!\.+$)[A-Za-z0-9._:-]{1,200}$/.test(value)) throw new TypeError("invalid browser transfer id");
}

function browserHeaders(read: BrowserFileRead) {
  browserId(read?.requestId);
  browserId(read.leaseId);
  return { "X-Cutex-Browser-Request-Id": read.requestId, "X-Cutex-Browser-Lease-Id": read.leaseId };
}

function browserAttachment(sessionId: string, fileId: string) {
  browserId(sessionId);
  if (typeof fileId !== "string" || fileRefOf(`cutex:file/${fileId}`) !== fileId) throw new TypeError("invalid browser file id");
}

/** A short read lease for one pinned resource (`POST /v2/file-downloads`, a resource read). */
export async function createFileDownload(client: CutexClient, target: FileDownloadTarget, options: { requestId: string; signal?: AbortSignal; browserRead?: BrowserFileRead }): Promise<FileDownloadLease> {
  if (options.browserRead !== undefined) {
    browserId(options.requestId);
    if (target.kind !== "session-attachment") throw new TypeError("invalid browser file target");
    browserAttachment(target.sessionId, target.fileId);
  }
  const body = await client.request<unknown>("POST", "/v2/file-downloads", {
    body: { requestId: options.requestId, target }, retryable: false, ...(options.signal ? { signal: options.signal } : {}),
    ...(options.browserRead !== undefined ? { headers: browserHeaders(options.browserRead) } : {}),
  });
  return parseLease(body);
}

export interface FileDownloadBlock {
  index: number;
  bytes: Uint8Array;
  /** The block's SHA-256 as the host stated it (already checked against the bytes by the caller's hash). */
  sha256: string;
}

/**
 * One block of a lease. Checks the length (fixed layout), the stated block SHA and the pinned ETag; the caller hashes
 * the bytes and compares with `sha256`, then the whole file with the lease's SHA.
 */
export async function fetchFileDownloadBlock(client: CutexClient, lease: FileDownloadLease, index: number, options: { signal?: AbortSignal; check?: () => void; browserRead?: BrowserFileRead } = {}): Promise<FileDownloadBlock> {
  const length = fileBlockLength(lease.bytes, lease.blockBytes, index);
  if (options.browserRead !== undefined && (!str(lease.downloadId, 128) || !ID.test(lease.downloadId))) throw new TypeError("invalid browser download lease");
  const headers: Record<string, string> = options.browserRead !== undefined ? browserHeaders(options.browserRead) : {};
  const response = await client.fetchRaw(client.url(`/v2/file-downloads/${enc(lease.downloadId)}/chunks/${index}`), {
    method: "GET", headers: client.headers({ Accept: "application/octet-stream", ...headers }), redirect: "error", ...(options.signal ? { signal: options.signal } : {}),
  }, { retryable: false, jsonErrorsOnly: true });
  try {
    options.check?.();
    if (response.status !== 200) throw await errorFrom(response);
    const h = (name: string) => response.headers.get(name)?.trim() ?? "";
    const sha = h("x-cutex-chunk-sha256").toLowerCase();
    if (!/^\d+$/.test(h("content-length")) || Number(h("content-length")) !== length || !SHA.test(sha)) throw new CutexApiError(502, "file_transfer_invalid_response", "block headers do not match the lease");
    const etag = h("etag");
    if (etag && (options.browserRead !== undefined
      ? ![`"${lease.sha256}"`, `"sha256-${lease.sha256}"`, `"${lease.revision}"`].includes(etag)
      : !etag.includes(lease.sha256) && !etag.includes(lease.revision))) {
      throw new CutexApiError(409, "file_transfer_version_changed", "the pinned version changed");
    }
    const bytes = await exactBody(response, length, options.check);
    return { index, bytes, sha256: sha };
  } finally {
    await response.body?.cancel().catch(() => {});
  }
}

// ---- uploads -------------------------------------------------------------------------------------------------

export async function createFileUpload(client: CutexClient, request: FileUploadRequest, signal?: AbortSignal): Promise<FileUploadStatus> {
  let browserImport: FileUploadRequest["browserImport"];
  if (request.browserImport !== undefined) {
    browserId(request.requestId);
    browserId(request.sessionId);
    const { guestId, leaseId, requestId, downloadId } = request.browserImport;
    browserId(guestId);
    browserId(leaseId);
    browserId(requestId);
    if (requestId === request.requestId || typeof downloadId !== "string" || !/^[a-f0-9]{32}$/.test(downloadId)) throw new TypeError("invalid browser download binding");
    browserImport = { guestId, leaseId, requestId, downloadId };
  }
  const body = await client.request<unknown>("POST", "/v2/file-transfers", {
    body: { requestId: request.requestId, target: { kind: "session-attachment", sessionId: request.sessionId }, name: request.name, bytes: request.bytes, mediaType: request.mediaType, sha256: request.sha256, ...(browserImport ? { browserImport } : {}) },
    retryable: false, ...(signal ? { signal } : {}),
  });
  return parseStatus(body, { bytes: request.bytes });
}

export async function getFileUpload(client: CutexClient, transferId: string, signal?: AbortSignal): Promise<FileUploadStatus> {
  return parseStatus(await client.request<unknown>("GET", `/v2/file-transfers/${enc(transferId)}`, { ...(signal ? { signal } : {}) }));
}

/** One block; the host confirms it only after the bytes are synced. An exact replay returns the same confirmation. */
export async function putFileUploadBlock(client: CutexClient, transferId: string, index: number, bytes: Uint8Array, sha256: string, signal?: AbortSignal): Promise<void> {
  const response = await client.fetchRaw(client.url(`/v2/file-transfers/${enc(transferId)}/chunks/${index}`), {
    method: "PUT",
    headers: client.headers({ "Content-Type": "application/octet-stream", "Content-Length": String(bytes.byteLength), "X-Cutex-Chunk-SHA256": sha256 }),
    body: bytes as unknown as NonNullable<RequestInit["body"]>,
    redirect: "error",
    ...(signal ? { signal } : {}),
  }, { retryable: false, jsonErrorsOnly: true });
  try {
    if (response.status < 200 || response.status > 299) throw await errorFrom(response);
  } finally {
    await response.body?.cancel().catch(() => {});
  }
}

/** Verify and commit: `committed` with the attachment, or `verifying` (ask again with getFileUpload). */
export async function commitFileUpload(client: CutexClient, transferId: string, signal?: AbortSignal): Promise<FileUploadStatus> {
  return parseStatus(await client.request<unknown>("POST", `/v2/file-transfers/${enc(transferId)}/commit`, { body: {}, retryable: false, ...(signal ? { signal } : {}) }));
}

/** Cancel an uncommitted upload (replayable). */
export async function cancelFileUpload(client: CutexClient, transferId: string, signal?: AbortSignal): Promise<void> {
  await client.request<unknown>("DELETE", `/v2/file-transfers/${enc(transferId)}`, { retryable: false, ...(signal ? { signal } : {}) });
}

// ---- committed attachments ------------------------------------------------------------------------------------

export async function getFileAttachment(client: CutexClient, sessionId: string, fileId: string, signal?: AbortSignal, browserRead?: BrowserFileRead): Promise<FileAttachmentInfo> {
  if (browserRead !== undefined) browserAttachment(sessionId, fileId);
  const raw = await client.request<unknown>("GET", `/v2/sessions/${enc(sessionId)}/file-attachments/${enc(fileId)}`, {
    ...(signal ? { signal } : {}), ...(browserRead !== undefined ? { headers: browserHeaders(browserRead), retryable: false } : {}),
  });
  if (browserRead !== undefined && raw && typeof raw === "object") {
    if (("sessionId" in raw && raw.sessionId !== sessionId) ||
        ("state" in raw && raw.state !== "available" && raw.state !== "removed" && raw.state !== "unavailable")) invalid("browser attachment");
  }
  return parseFileAttachment(raw);
}

/**
 * The owner removes one attachment of this session after a native confirmation (idempotent; history keeps 已移除):
 * bound to that version (`sha256`, required) and the confirmed file (`confirmation` = its fileId).
 */
export async function removeFileAttachment(client: CutexClient, sessionId: string, fileId: string, options: { requestId: string; sha256: string }): Promise<void> {
  await client.request<unknown>("DELETE", `/v2/sessions/${enc(sessionId)}/file-attachments/${enc(fileId)}`, {
    body: { requestId: options.requestId, sha256: options.sha256, confirmation: fileId }, retryable: false,
  });
}

/** `cutex:file/<id>` (the owner-facing reference of a plain attachment). */
export function fileRefOf(text: string): string | null {
  const m = /^cutex:file\/([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/.exec(text.trim());
  return m ? m[1]! : null;
}

/**
 * The model-facing line the host adds for a plain attachment (`cutex_file_attachment_v1 {json}`, fixed prefix whatever
 * the UI language). Clients read history text with these lines folded into a file card; null when the line is not one.
 */
export function fileAttachmentLine(line: string): { name: string; bytes: number; mime: string; ref: string | null } | null {
  const m = /^cutex_file_attachment_v1 (\{.*\})$/.exec(line.trim());
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]!) as Record<string, unknown>;
    if (typeof v.name !== "string" || !safeInt(v.bytes)) return null;
    return { name: v.name, bytes: v.bytes, mime: typeof v.mime === "string" ? v.mime : "application/octet-stream", ref: typeof v.ref === "string" ? fileRefOf(v.ref) : null };
  } catch {
    return null;
  }
}

/** A plain attachment of a message as clients show it (a card: name, size, type, state; open / save when available). */
export interface MessageFile {
  fileId: string | null;
  name: string;
  bytes: number;
  mime: string;
  state: "available" | "removed" | "unavailable";
}

/**
 * An owner message's plain attachments, and its content without their `cutex_file_attachment_v1` lines: the structured
 * `fileAttachments` of history (when the host sends them) else the lines in its text parts (each line one file, in order).
 * The lines never show as message text.
 */
export function ownerMessageFiles<P extends { type: string; text?: unknown }>(content: readonly P[], structured?: unknown): { content: P[]; files: MessageFile[] } {
  const files: MessageFile[] = [];
  const out: P[] = [];
  for (const part of content) {
    if (part.type !== "text" || typeof part.text !== "string" || !part.text.includes("cutex_file_attachment_v1 ")) { out.push(part); continue; }
    const kept: string[] = [];
    for (const line of part.text.split("\n")) {
      const file = fileAttachmentLine(line);
      if (file) files.push({ fileId: file.ref, name: file.name, bytes: file.bytes, mime: file.mime, state: "available" });
      else kept.push(line);
    }
    const text = kept.join("\n").replace(/\n+$/, "");
    if (text || kept.length > 1) out.push({ ...part, text });
  }
  if (Array.isArray(structured) && structured.length) {
    const parsed = structured.flatMap((raw) => { try { return [parseFileAttachment(raw)]; } catch { return []; } });
    if (parsed.length) return { content: out, files: parsed.map((f) => ({ fileId: f.fileId, name: f.name, bytes: f.bytes, mime: f.mime, state: f.state })) };
  }
  return { content: out, files };
}

/**
 * Plain-attachment usage as the reader may see it: logical (each reference counts, no dedupe) apart from physical (the
 * bytes actually on disk: deduplicated blobs, runtime copies, staging). Proposed `GET /v2/file-attachments/usage`
 * (r47 P3); null when the host does not say.
 */
export interface FileAttachmentUsage {
  session: { logicalBytes: number; limitBytes: number | null } | null;
  host: { logicalBytes: number | null; physicalBytes: number | null; limitBytes: number | null; stagingBytes: number | null; stagingLimitBytes: number | null } | null;
}

export async function getFileAttachmentUsage(client: CutexClient, sessionId: string, signal?: AbortSignal): Promise<FileAttachmentUsage | null> {
  let raw: unknown;
  try {
    raw = await client.request<unknown>("GET", "/v2/file-attachments/usage", { query: { sessionId }, ...(signal ? { signal } : {}) });
  } catch (e) {
    if (e instanceof CutexApiError && (e.status === 404 || e.status === 405 || e.status === 501)) return null;
    throw e;
  }
  const r = raw as { session?: Record<string, unknown>; host?: Record<string, unknown> } | null;
  if (!r || typeof r !== "object") return null;
  const n = (v: unknown) => (safeInt(v) ? v : null);
  return {
    session: r.session && safeInt(r.session.logicalBytes) ? { logicalBytes: r.session.logicalBytes, limitBytes: n(r.session.limitBytes) } : null,
    host: r.host ? { logicalBytes: n(r.host.logicalBytes), physicalBytes: n(r.host.physicalBytes), limitBytes: n(r.host.limitBytes), stagingBytes: n(r.host.stagingBytes), stagingLimitBytes: n(r.host.stagingLimitBytes) } : null,
  };
}
