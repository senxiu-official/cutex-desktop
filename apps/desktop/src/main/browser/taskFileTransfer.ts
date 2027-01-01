// Main-only. The caller has already authorized these exact inputs and owns stagingRoot.
// No desktop path is part of a Management request or a download receipt.
import { createHash, randomUUID } from "node:crypto";
import type { BigIntStats } from "node:fs";
import * as fs from "node:fs/promises";
import { isAbsolute, join, toNamespacedPath } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  cancelFileUpload, commitFileUpload, createFileDownload, createFileUpload, CutexApiError, fetchFileDownloadBlock,
  FILE_ATTACHMENT_MAX_BYTES, FILE_ATTACHMENTS_PER_MESSAGE, FILE_BLOCK_MAX_BYTES, fileBlockCount,
  fileBlockLength, fileRefOf, getFileAttachment, getFileUpload, putFileUploadBlock, type CutexClient,
  type ArtifactContentPage, type FileUploadStatus,
} from "@cutex-desktop/cutex-client";
import { BrowserRelayError, relayError, type RelayErrorCode } from "./relayTypes";
import { portableTaskFileName } from "./taskFileStorage";

export type BrowserTaskSource = { fileRef: string; name: string; bytes: number; sha256: string };
export type TaskTransferContext = {
  client: CutexClient; sessionId: string; signal: AbortSignal; check: () => void;
  guestId: string; leaseId: string; requestId: string;
};

class TransferError extends BrowserRelayError {
  constructor(code: RelayErrorCode, reason: string) {
    super(code, undefined, undefined, { reason });
  }
}

function invalid(): never { throw new TransferError("invalid_request", "invalid_task_file"); }
function changed(): never { throw new TransferError("invalid_result", "task_file_changed"); }
function unavailable(): never { throw new TransferError("service_unavailable", "task_file_unavailable"); }
function cancelled(reason: unknown): never {
  if (reason instanceof DOMException && reason.name === "TimeoutError") throw new TransferError("deadline_exceeded", "task_file_timeout");
  throw new TransferError("cancelled", "task_file_cancelled");
}
function tooLarge(): never { throw new TransferError("message_too_large", "task_file_too_large"); }

// Keep the binding stable across awaits. Neither a thrown check nor signal.reason is safe to relay.
function bind(context: TaskTransferContext): TaskTransferContext {
  if (!context?.client || !context.signal || typeof context.check !== "function") invalid();
  const { client, sessionId, signal, guestId, leaseId, requestId } = context;
  const check = context.check.bind(context);
  for (const id of [sessionId, guestId, leaseId, requestId]) {
    if (typeof id !== "string" || !/^(?!\.+$)[A-Za-z0-9._:-]{1,200}$/.test(id)) invalid();
  }
  return { client, sessionId, signal, guestId, leaseId, requestId, check() {
    if (signal.aborted) cancelled(signal.reason);
    try { check(); } catch (error) {
      const code = relayError(error);
      throw new TransferError(code === "browser_unavailable" ? "lease_revoked" : code, "task_file_revoked");
    }
    if (signal.aborted) cancelled(signal.reason);
  } };
}

function fail(ctx: TaskTransferContext, error: unknown): never {
  if (error instanceof TransferError) throw error;
  ctx.check();
  if (error instanceof CutexApiError) {
    if (error.status === 429) throw new TransferError("busy", "task_transfer_busy");
    if (error.status === 403 || error.status === 401) throw new TransferError("permission_denied", "task_file_denied");
    if (error.status === 413) tooLarge();
  }
  unavailable();
}

function timeout(ctx: TaskTransferContext, ms = 30_000): AbortSignal {
  return AbortSignal.any([ctx.signal, AbortSignal.timeout(ms)]);
}

function validateName(name: string): void {
  if (typeof name !== "string" || !portableTaskFileName(name)) invalid();
}

function parseSource(source: BrowserTaskSource) {
  if (!source || typeof source !== "object") invalid();
  const { fileRef, name, bytes, sha256 } = source;
  validateName(name);
  if (typeof fileRef !== "string" || !Number.isSafeInteger(bytes) || bytes < 0 ||
      typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) invalid();
  const fileId = fileRefOf(fileRef);
  if (fileId && fileRef === `cutex:file/${fileId}`) return { fileRef, name, bytes, sha256, fileId };
  const match = /^cutex:artifact\/(af-[a-f0-9]{32})@([1-9]\d{0,15})$/.exec(fileRef);
  if (!match || !Number.isSafeInteger(Number(match[2]))) invalid();
  return { fileRef, name, bytes, sha256, artifact: { id: match[1]!, version: Number(match[2]) } };
}
type Source = ReturnType<typeof parseSource>;

function parseBatch(files: readonly BrowserTaskSource[]): Source[] {
  if (!Array.isArray(files) || !files.length || files.length > FILE_ATTACHMENTS_PER_MESSAGE) invalid();
  const sources = Array.from(files, parseSource);
  if (new Set(sources.map(source => source.fileRef)).size !== sources.length) invalid();
  if (sources.reduce((sum, f) => sum + f.bytes, 0) > FILE_ATTACHMENT_MAX_BYTES) tooLarge();
  return sources;
}

// Windows ignores mkdir's mode. Supply a protected, inheritable DACL at creation so even
// the empty directory never inherits a shared TEMP ACL. Only use the existing Win32 SID lookup.
let winMkdir: Promise<(path: string) => void> | undefined;
async function loadWinMkdir() {
  const { win32Api } = await import("./passwords/win32");
  const { k, sid } = await win32Api();
  const kernel = k.load("kernel32.dll");
  const convert = k.load("advapi32.dll").func("int32 __stdcall ConvertStringSecurityDescriptorToSecurityDescriptorW(str16, uint32, _Out_ void **, void *)");
  const free = kernel.func("void * __stdcall LocalFree(void *)");
  const attrs = k.struct({ length: "uint32", descriptor: "void *", inherit: "int32" });
  const mkdir = kernel.func("__stdcall", "CreateDirectoryW", "int32", ["str16", k.pointer(attrs)]);
  return (path: string) => {
    const descriptor = [null];
    if (!convert(`D:P(A;OICI;FA;;;${sid})`, 1, descriptor, null)) unavailable();
    try {
      if (!mkdir(toNamespacedPath(path), { length: k.sizeof(attrs), descriptor: descriptor[0], inherit: 0 })) unavailable();
    } finally { free(descriptor[0]); }
  };
}

/** Create one new private directory at a main-owned absolute path. Never reuse an existing directory. */
export async function privateDirectory(path: string): Promise<void> {
  if (typeof path !== "string" || !isAbsolute(path) || path.includes("\0")) invalid();
  try {
    if (process.platform !== "win32") { await fs.mkdir(path, { mode: 0o700 }); return; }
    const mkdir = await (winMkdir ??= loadWinMkdir().catch(error => { winMkdir = undefined; throw error; }));
    mkdir(path);
  } catch { unavailable(); }
}

async function verifyAttachment(ctx: TaskTransferContext, fileId: string, file: { bytes: number; sha256: string }) {
  ctx.check();
  const info = await getFileAttachment(ctx.client, ctx.sessionId, fileId, timeout(ctx), ctx);
  ctx.check();
  if (info.state !== "available") unavailable();
  if (info.fileId !== fileId || info.bytes !== file.bytes || info.sha256 !== file.sha256) changed();
}

/** checkOnly: a pinned artifact's authorized declaration already contains its metadata.
 * No detail/latest probe, download lease, local file or content read. */
export async function preflightTaskFiles(context: TaskTransferContext, files: readonly BrowserTaskSource[]): Promise<void> {
  const ctx = bind(context);
  try {
    ctx.check();
    for (const file of parseBatch(files)) {
      if (file.fileId) await verifyAttachment(ctx, file.fileId, file);
    }
    ctx.check();
  } catch (error) { return fail(ctx, error); }
}

async function* readSource(ctx: TaskTransferContext, file: Source) {
  const { client, sessionId, check } = ctx;
  check();
  if (file.artifact) {
    // Same pinned content GET as remoteCopyTransport, with the task binding on every
    // page. Even an empty artifact must prove its availability before selection.
    const { id, version } = file.artifact;
    const headers = { "X-Cutex-Browser-Request-Id": ctx.requestId, "X-Cutex-Browser-Lease-Id": ctx.leaseId };
    let offset = 0;
    do {
      const maxBytes = Math.max(1, Math.min(FILE_BLOCK_MAX_BYTES, file.bytes - offset));
      check();
      const page = await client.request<ArtifactContentPage>("GET", `/v2/artifact-store/${id}/versions/${version}/content`, {
        headers, query: { offset, maxBytes }, signal: timeout(ctx), retryable: false,
      });
      check();
      if (page.version !== version || page.sha256 !== file.sha256 || page.offset !== offset || page.totalBytes !== file.bytes ||
          (page.externalChanged != null && page.externalChanged !== false) || typeof page.content !== "string" ||
          (page.encoding !== "base64" && page.encoding !== "utf8") || page.content.length > 4 * Math.ceil(maxBytes / 3)) changed();
      const bytes = Buffer.from(page.content, page.encoding);
      offset += bytes.length;
      if (bytes.length > maxBytes || offset > file.bytes || page.truncated !== (offset < file.bytes) ||
          (!bytes.length && offset < file.bytes) || bytes.toString(page.encoding) !== page.content) changed();
      yield bytes;
    } while (offset < file.bytes);
    return;
  }
  await verifyAttachment(ctx, file.fileId, file);
  check();
  const target = { kind: "session-attachment", sessionId, fileId: file.fileId } as const;
  const lease = await createFileDownload(client, target, { requestId: randomUUID(), signal: timeout(ctx), browserRead: ctx });
  check();
  if (lease.bytes !== file.bytes || lease.sha256 !== file.sha256) changed();
  for (let index = 0; index < fileBlockCount(file.bytes, lease.blockBytes); index++) {
    check();
    const block = await fetchFileDownloadBlock(client, lease, index, { check, signal: timeout(ctx, 60_000), browserRead: ctx });
    check();
    if (block.index !== index || block.bytes.length !== fileBlockLength(file.bytes, lease.blockBytes, index) ||
        createHash("sha256").update(block.bytes).digest("hex") !== block.sha256) changed();
    yield block.bytes;
  }
}

const stat = (path: string) => fs.lstat(path, { bigint: true });
const same = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;
function unchanged(original: BigIntStats, current: BigIntStats) {
  if (!same(original, current) || !current.isFile() || current.nlink !== 1n || current.size !== original.size ||
      current.mtimeNs !== original.mtimeNs || current.ctimeNs !== original.ctimeNs) changed();
}
type Staged = { dir: string; path: string; folder: BigIntStats; created?: BigIntStats };

async function stageOne(ctx: TaskTransferContext, file: Source, entry: Staged): Promise<void> {
  ctx.check();
  const handle = await fs.open(entry.path, "wx", 0o600);
  try {
    entry.created = await handle.stat({ bigint: true });
    const hash = createHash("sha256");
    let count = 0;
    for await (const bytes of readSource(ctx, file)) {
      ctx.check();
      count += bytes.byteLength;
      if (count > file.bytes) changed();
      hash.update(bytes);
      await handle.writeFile(bytes, { signal: ctx.signal });
      ctx.check();
    }
    if (count !== file.bytes || hash.digest("hex") !== file.sha256) changed();
  } finally { await handle.close(); }
  const written = await stat(entry.path);
  if (!entry.created || !same(written, entry.created) || written.size !== BigInt(file.bytes)) changed();
  entry.created = written;
}

export async function stageTaskFiles(context: TaskTransferContext, stagingRoot: string, files: readonly BrowserTaskSource[]): Promise<string[]> {
  const ctx = bind(context);
  const staged: Staged[] = [];
  try {
    ctx.check();
    if (typeof stagingRoot !== "string" || !isAbsolute(stagingRoot)) invalid();
    const sources = parseBatch(files);
    if (!(await stat(stagingRoot)).isDirectory()) invalid();
    for (const source of sources) {
      ctx.check();
      const dir = join(stagingRoot, randomUUID());
      await privateDirectory(dir);
      const entry: Staged = { dir, path: join(dir, source.name), folder: await stat(dir) };
      if (!entry.folder.isDirectory()) invalid();
      staged.push(entry);
      await stageOne(ctx, source, entry);
    }
    for (const file of sources) if (file.fileId) await verifyAttachment(ctx, file.fileId, file);
    for (const entry of staged) unchanged(entry.created!, await stat(entry.path));
    ctx.check();
    return staged.map(e => e.path);
  } catch (error) {
    for (const { dir, path, folder, created } of staged) {
      // Never recursively remove a directory, or unlink an entry that replaced ours.
      const current = await stat(dir).catch(() => undefined);
      if (!current?.isDirectory() || !same(folder, current)) continue;
      const now = created && await stat(path).catch(() => undefined);
      if (created && now && same(now, created)) await fs.unlink(path).catch(() => {});
      await fs.rmdir(dir).catch(() => {});
    }
    return fail(ctx, error);
  }
}

// Same two-transfer limit as FileUploadManager. Reserve before opening a handle or
// allocating a block. A cancelled waiter must not consume the next available slot.
const sessions = new Map<string, { active: number; waiting: Set<() => void> }>();
async function reserve(ctx: TaskTransferContext): Promise<() => void> {
  const { sessionId, signal } = ctx;
  const pool = sessions.get(sessionId) ?? { active: 0, waiting: new Set<() => void>() };
  sessions.set(sessionId, pool);
  if (pool.active < 2) pool.active++;
  else await new Promise<void>((resolve, reject) => {
    const abort = () => { pool.waiting.delete(start); reject(signal.reason); };
    const start = () => { signal.removeEventListener("abort", abort); resolve(); };
    pool.waiting.add(start);
    signal.addEventListener("abort", abort, { once: true });
  });
  return () => {
    const next = pool.waiting.values().next().value;
    if (next) { pool.waiting.delete(next); next(); }
    else if (--pool.active === 0) sessions.delete(sessionId);
  };
}

async function checkSource(ctx: TaskTransferContext, path: string, handle: fs.FileHandle, original: BigIntStats) {
  ctx.check();
  unchanged(original, await handle.stat({ bigint: true }));
  unchanged(original, await stat(path));
  ctx.check();
}

// Both passes use the same handle and bounded buffer. Recompute the whole digest over
// the bytes actually put, even if a writer managed to preserve the file's size and time.
async function readPass(ctx: TaskTransferContext, handle: fs.FileHandle, bytes: number, buffer: Buffer, upload?: FileUploadStatus) {
  const hash = createHash("sha256");
  const blockBytes = upload?.blockBytes ?? FILE_BLOCK_MAX_BYTES;
  const blocks = fileBlockCount(bytes, blockBytes);
  for (let index = 0; index < blocks; index++) {
    const length = fileBlockLength(bytes, blockBytes, index);
    let got = 0;
    while (got < length) {
      ctx.check();
      const { bytesRead } = await handle.read(buffer, got, length - got, index * blockBytes + got);
      if (!bytesRead) changed();
      got += bytesRead;
    }
    ctx.check();
    const block = buffer.subarray(0, length);
    hash.update(block);
    if (upload) {
      const digest = createHash("sha256").update(block).digest("hex");
      await putFileUploadBlock(ctx.client, upload.transferId, index, block, digest, timeout(ctx, 120_000));
      ctx.check();
    }
  }
  return hash.digest("hex");
}

async function commit(ctx: TaskTransferContext, upload: FileUploadStatus) {
  const { client, signal, check } = ctx;
  // A lost POST response may mean the attachment exists. Never restart, replay or
  // delete this transfer from this point on. Only an explicit pending result is polled.
  try {
    let status = await commitFileUpload(client, upload.transferId, timeout(ctx, 120_000));
    for (let polls = 0; ; polls++) {
      check();
      // Older commit responses omit counts (the client defaults them to zero).
      if (status.transferId !== upload.transferId || status.missing.length || (status.bytes && status.bytes !== upload.bytes)) changed();
      if (status.error) unavailable();
      if (status.state === "committed") return status.attachment;
      if (status.state !== "verifying" && status.state !== "receiving") unavailable();
      if (polls === 2400) throw new TransferError("outcome_unknown", "task_commit_unknown");
      await delay(500, undefined, { signal });
      check();
      status = await getFileUpload(client, upload.transferId, timeout(ctx));
    }
  } catch (error) {
    if (error instanceof TransferError || (error instanceof CutexApiError && error.status >= 400 && error.status < 500 && error.status !== 408)) throw error;
    throw new TransferError("outcome_unknown", "task_commit_unknown");
  }
}

async function uploadFile(ctx: TaskTransferContext, path: string, name: string, mime: string, downloadId: string) {
  const { client, sessionId, check, guestId, leaseId, requestId } = ctx;
  check();
  const original = await stat(path);
  if (!original.isFile() || original.nlink !== 1n) invalid();
  if (original.size > BigInt(FILE_ATTACHMENT_MAX_BYTES)) tooLarge();
  const bytes = Number(original.size);
  check();
  const handle = await fs.open(path, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    await checkSource(ctx, path, handle, original);
    const buffer = Buffer.allocUnsafe(Math.min(bytes, FILE_BLOCK_MAX_BYTES));
    const sha256 = await readPass(ctx, handle, bytes, buffer);
    await checkSource(ctx, path, handle, original);
    check();
    const upload = await createFileUpload(client, {
      requestId: randomUUID(), sessionId, name, bytes, mediaType: mime, sha256,
      browserImport: { guestId, leaseId, requestId, downloadId },
    }, timeout(ctx));
    check();
    if (upload.state !== "receiving" || upload.bytes !== bytes || upload.error || upload.attachment || upload.confirmedBytes !== 0) changed();
    try {
      await checkSource(ctx, path, handle, original);
      if (await readPass(ctx, handle, bytes, buffer, upload) !== sha256) changed();
      await checkSource(ctx, path, handle, original);
      check();
    } catch (error) {
      // Only this uncommitted upload. A disconnected or revoked host expires it itself.
      try {
        check();
        await cancelFileUpload(client, upload.transferId, timeout(ctx, 5000));
      } catch { /* best effort */ }
      throw error;
    }
    const attachment = await commit(ctx, upload);
    if (!attachment || attachment.state !== "available") unavailable();
    const fileRef = `cutex:file/${attachment.fileId}`;
    if (fileRefOf(fileRef) !== attachment.fileId || attachment.bytes !== bytes || attachment.sha256 !== sha256) changed();
    validateName(attachment.name);
    await checkSource(ctx, path, handle, original);
    return { fileRef, name: attachment.name, bytes, sha256 };
  } finally { await handle.close(); }
}

export async function storeTaskDownload(context: TaskTransferContext, path: string, name: string, mime: string, downloadId: string): Promise<BrowserTaskSource> {
  const ctx = bind(context);
  let release: (() => void) | undefined;
  try {
    ctx.check();
    validateName(name);
    if (typeof path !== "string" || !isAbsolute(path) || typeof downloadId !== "string" || !/^[a-f0-9]{32}$/.test(downloadId)) invalid();
    const mediaType = typeof mime === "string" && mime.length <= 128 && /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : "application/octet-stream";
    release = await reserve(ctx);
    const result = await uploadFile(ctx, path, name, mediaType, downloadId);
    ctx.check();
    return result;
  } catch (error) {
    return fail(ctx, error);
  } finally { release?.(); }
}
