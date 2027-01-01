// Plain files the owner attaches to a message (shared file transfer v1, batch 1C; owner 2026-12-05: PDFs, archives…,
// stored on the agent's host, at most 1 GiB each, removed with the session). Main-only: the renderer names a file it was
// given (a picked path, or a dropped / pasted File's path resolved in preload) and sees progress; it never reads bytes or
// holds the host's credentials. Bytes stream from a held file handle in fixed blocks (one block buffer per upload,
// constant memory): hashed once, then put block by block with each block's SHA-256, committed, and the committed
// attachment's id goes along with the message (`fileAttachments` on cutex/userInput/submit).
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import {
  cancelFileUpload, getFileAttachment, commitFileUpload, createFileUpload, CutexApiError, fileBlockCount, fileBlockLength, FILE_ATTACHMENT_MAX_BYTES, FILE_ATTACHMENTS_PER_MESSAGE, getFileUpload,
  getFileAttachmentUsage, putFileUploadBlock, removeFileAttachment, type CutexClient, type FileAttachmentUsage, type FileUploadStatus,
} from "@cutex-desktop/cutex-client";
import type { FileUploadState, FileUploadView } from "../shared/fileUploads";
import { formatFileSize, mimeOfName, safeFileName } from "../shared/fileUploads";

/** The host connection for one upload: its client and a check that it is still the same connection. */
export interface FileUploadHost {
  client: CutexClient;
  /** The host's identity when the upload was bound (a reconnect to another cutex is refused). */
  hostIdentity: string;
  check(): void;
}

export interface FileUploadManagerOptions {
  connect(hostId: string): Promise<FileUploadHost>;
  emit(views: FileUploadView[]): void;
  /** 移除文件: main's native dialog for this file (name / size as the host states them); true = remove. */
  confirmRemove?(file: { name: string; size: string }): Promise<boolean>;
  /** Tests: backoff and polling. */
  delays?: { retryMs?: (attempt: number) => number; verifyPollMs?: number };
}

/** Contract: at most two uploads of one session in flight; the rest wait. */
const PER_SESSION = 2;
const ATTEMPTS = 6;
const HASH_BLOCK = 4 * 1024 * 1024;

type Record_ = {
  view: FileUploadView;
  outbox?: boolean;
  file: string;
  stat: { size: number; mtimeMs: number; ino: number };
  sha256: string | null;
  transferId: string | null;
  requestId: string;
  controller: AbortController | null;
  confirmed: Set<number>;
};

const transient = (e: unknown) => !(e instanceof CutexApiError) || e.status === 429 || e.status === 503 || e.status === 502 || e.status === 504 || e.status === 408;
const expired = (e: unknown, status?: FileUploadStatus) => status?.state === "expired" || status?.state === "canceled" || (e instanceof CutexApiError && (e.status === 410 || (e.status === 404 && /transfer/i.test(e.code))));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown) => (e instanceof CutexApiError ? e.code : null);

export class FileUploadManager {
  private readonly records = new Map<string, Record_>();
  private closed = false;
  constructor(private readonly options: FileUploadManagerOptions) {}

  list(): FileUploadView[] {
    return [...this.records.values()].filter(r => !r.outbox).map((r) => ({ ...r.view }));
  }

  private emit(): void {
    if (!this.closed) this.options.emit(this.list());
  }

  private set(r: Record_, patch: Partial<FileUploadView>): void {
    Object.assign(r.view, patch);
    this.emit();
  }

  /**
   * Add files the owner chose for this session's draft. Each must be a regular file of at most 1 GiB; one over the limit
   * comes back as `tooLarge` (nothing starts). Returns the views in order.
   */
  async add(hostId: string, sessionId: string, files: string[]): Promise<FileUploadView[]> {
    if (this.closed) throw new Error("uploads closed");
    const out: FileUploadView[] = [];
    for (const file of files) {
      const name = safeFileName(path.basename(file));
      const id = randomUUID();
      let stat;
      try {
        const s = await fs.stat(file);
        if (!s.isFile()) throw new Error("not a file");
        stat = { size: s.size, mtimeMs: s.mtimeMs, ino: s.ino };
      } catch {
        out.push({ id, hostId, sessionId, name, size: 0, mime: mimeOfName(name), state: "failed", hashedBytes: 0, confirmedBytes: 0, fileId: null, error: "unreadable", errorCode: "unreadable" });
        continue;
      }
      const view: FileUploadView = { id, hostId, sessionId, name, size: stat.size, mime: mimeOfName(name), state: "queued", hashedBytes: 0, confirmedBytes: 0, fileId: null, error: null, errorCode: null };
      if (stat.size > FILE_ATTACHMENT_MAX_BYTES) {
        out.push({ ...view, state: "failed", error: "tooLarge", errorCode: "tooLarge" });
        continue;
      }
      // Different adds can interleave at stat. Check and occupy the slot together, before pumping.
      if (this.closed) throw new Error("uploads closed");
      let used = 0;
      for (const r of this.records.values()) {
        if (!r.outbox && r.view.hostId === hostId && r.view.sessionId === sessionId) used++;
      }
      if (used >= FILE_ATTACHMENTS_PER_MESSAGE) {
        out.push({ ...view, state: "failed", error: "tooMany", errorCode: "tooMany" });
        continue;
      }
      const record: Record_ = { view, file, stat, sha256: null, transferId: null, requestId: randomUUID(), controller: null, confirmed: new Set() };
      this.records.set(id, record);
      out.push({ ...view });
    }
    this.emit();
    this.pump();
    return out;
  }

  /** Start waiting uploads while their session has room (two in flight per session). */
  private pump(): void {
    const busy = new Map<string, number>();
    const key = (v: FileUploadView) => `${v.hostId}\u0000${v.sessionId}`;
    for (const r of this.records.values()) if (r.controller) busy.set(key(r.view), (busy.get(key(r.view)) ?? 0) + 1);
    for (const r of this.records.values()) {
      if (r.view.state !== "queued" || r.controller) continue;
      const n = busy.get(key(r.view)) ?? 0;
      if (n >= PER_SESSION) continue;
      busy.set(key(r.view), n + 1);
      const controller = new AbortController();
      r.controller = controller;
      void this.run(r, controller.signal).finally(() => {
        if (r.controller === controller) r.controller = null;
        this.pump();
      });
    }
  }

  private async sameFile(handle: fs.FileHandle, r: Record_): Promise<void> {
    const s = await handle.stat();
    if (s.size !== r.stat.size || s.mtimeMs !== r.stat.mtimeMs) throw Object.assign(new Error("the file changed while it was being sent"), { code: "sourceChanged" });
  }

  private async run(r: Record_, signal: AbortSignal): Promise<void> {
    let handle: fs.FileHandle | undefined;
    const delay = (attempt: number) => this.options.delays?.retryMs?.(attempt) ?? Math.min(8000, 500 * 2 ** (attempt - 1));
    try {
      handle = await fs.open(r.file, "r");
      const opened = await handle.stat();
      if (opened.size !== r.stat.size || opened.mtimeMs !== r.stat.mtimeMs || opened.ino !== r.stat.ino) throw Object.assign(new Error("the file changed since it was chosen"), { code: "sourceChanged" });
      // 1. The whole file's SHA-256, read once from the held handle.
      if (!r.sha256) {
        this.set(r, { state: "hashing", hashedBytes: 0, error: null, errorCode: null });
        const hash = createHash("sha256");
        const buffer = Buffer.allocUnsafe(Math.min(HASH_BLOCK, Math.max(1, r.stat.size)));
        for (let at = 0; at < r.stat.size;) {
          signal.throwIfAborted();
          const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, r.stat.size - at), at);
          if (bytesRead <= 0) throw new Error("short read");
          hash.update(buffer.subarray(0, bytesRead));
          at += bytesRead;
          if (at === r.stat.size || at % (32 * HASH_BLOCK) === 0) this.set(r, { hashedBytes: at });
        }
        await this.sameFile(handle, r);
        r.sha256 = hash.digest("hex");
        this.set(r, { hashedBytes: r.stat.size });
      }
      // 2. The transfer, its blocks and the commit; connection drops ask the host where it stands and go on.
      for (let attempt = 1; ; attempt++) {
        signal.throwIfAborted();
        try {
          const host = await this.options.connect(r.view.hostId);
          host.check();
          const fileId = await this.transfer(r, handle, host, signal);
          this.set(r, { state: "ready", fileId, confirmedBytes: r.stat.size, error: null, errorCode: null });
          return;
        } catch (e) {
          signal.throwIfAborted();
          if ((e as { code?: string }).code === "sourceChanged" || !transient(e) || attempt >= ATTEMPTS) throw e;
          this.set(r, { state: "retrying", error: message(e), errorCode: codeOf(e) });
          await new Promise((y) => setTimeout(y, delay(attempt)));
        }
      }
    } catch (e) {
      if (signal.aborted) return;
      this.set(r, { state: "failed", error: message(e), errorCode: (e as { code?: string }).code === "sourceChanged" ? "sourceChanged" : codeOf(e) });
    } finally {
      await handle?.close().catch(() => {});
    }
  }

  private async transfer(r: Record_, handle: fs.FileHandle, host: FileUploadHost, signal: AbortSignal): Promise<string> {
    const { client } = host;
    let status: FileUploadStatus | undefined;
    if (r.transferId) {
      try {
        status = await getFileUpload(client, r.transferId, signal);
      } catch (e) {
        if (!expired(e)) throw e;
      }
      if (!status || expired(null, status) || status.state === "rejected") {
        // The host dropped it (expired / canceled): a new transfer of the same bytes.
        r.transferId = null; r.requestId = randomUUID(); r.confirmed.clear();
        status = undefined;
      }
    }
    if (!status) {
      status = await createFileUpload(client, { requestId: r.requestId, sessionId: r.view.sessionId, name: r.view.name, bytes: r.stat.size, mediaType: r.view.mime, sha256: r.sha256! }, signal);
      r.transferId = status.transferId;
    }
    host.check();
    if (status.state === "committed" && status.attachment) return status.attachment.fileId;
    const blockBytes = status.blockBytes;
    const blocks = fileBlockCount(r.stat.size, blockBytes);
    // What the host confirmed counts (it is the authority after a reconnect); the rest is put again.
    // A missing-block page names the first gaps; blocks past the page are put again (an exact replay is confirmed as before).
    r.confirmed.clear();
    const known = status.missing.length ? Math.min(...status.missing)
      : status.confirmedBytes >= r.stat.size ? blocks : Math.floor(status.confirmedBytes / blockBytes);
    for (let i = 0; i < known; i++) r.confirmed.add(i);
    const counted = () => [...r.confirmed].reduce((sum, i) => sum + fileBlockLength(r.stat.size, blockBytes, i), 0);
    this.set(r, { state: "uploading", confirmedBytes: counted(), error: null, errorCode: null });
    const buffer = Buffer.allocUnsafe(Math.max(1, Math.min(blockBytes, r.stat.size)));
    for (let index = 0; index < blocks; index++) {
      if (r.confirmed.has(index)) continue;
      signal.throwIfAborted(); host.check();
      const length = fileBlockLength(r.stat.size, blockBytes, index);
      let got = 0;
      while (got < length) {
        const { bytesRead } = await handle.read(buffer, got, length - got, index * blockBytes + got);
        if (bytesRead <= 0) throw new Error("short read");
        got += bytesRead;
      }
      const bytes = buffer.subarray(0, length);
      const sha = createHash("sha256").update(bytes).digest("hex");
      await putFileUploadBlock(client, r.transferId!, index, bytes, sha, AbortSignal.any([signal, AbortSignal.timeout(120_000)]));
      r.confirmed.add(index);
      this.set(r, { confirmedBytes: counted() });
    }
    await this.sameFile(handle, r);
    this.set(r, { state: "verifying" });
    let done = await commitFileUpload(client, r.transferId!, signal);
    for (let polls = 0; done.state === "verifying" || done.state === "receiving"; polls++) {
      if (polls > 2400) throw new Error("the host is still verifying the file");
      await new Promise((y) => setTimeout(y, this.options.delays?.verifyPollMs ?? 500));
      signal.throwIfAborted(); host.check();
      done = await getFileUpload(client, r.transferId!, signal);
      if (done.state === "receiving" && done.missing.length) throw new CutexApiError(409, "file_transfer_missing_blocks", "the host is missing blocks");
    }
    if (done.state !== "committed" || !done.attachment) throw new CutexApiError(422, done.error?.code ?? "file_transfer_rejected", done.error?.message || `upload ${done.state}`);
    return done.attachment.fileId;
  }

  /** Try a failed upload again: the same transfer where the host still has it, else a new one of the same file. */
  retry(id: string): void {
    const r = this.records.get(id);
    if (!r || r.view.state !== "failed" || r.view.errorCode === "tooLarge") return;
    if (r.view.errorCode === "sourceChanged") { r.sha256 = null; r.transferId = null; r.confirmed.clear(); r.requestId = randomUUID(); }
    this.set(r, { state: "queued", error: null, errorCode: null });
    this.pump();
  }

  /** Remove a file from the draft: stops it and cancels an uncommitted transfer on the host. */
  async discard(id: string): Promise<void> {
    const r = this.records.get(id);
    if (!r) return;
    r.controller?.abort();
    this.records.delete(id);
    this.emit();
    this.pump();
    if (r.transferId && r.view.state !== "ready") {
      try {
        const host = await this.options.connect(r.view.hostId);
        await cancelFileUpload(host.client, r.transferId);
      } catch { /* The host expires unfinished transfers itself. */ }
    }
  }

  /**
   * The committed files of a message, in the order the owner attached them: all must be ready and of this host /
   * session, else the send stops and the draft stays.
   */
  forSubmit(hostIdentity: string, sessionId: string, ids: string[], hostOf: (id: string) => string | null): { fileId: string }[] {
    return ids.map((id) => {
      const r = this.records.get(id);
      if (!r || r.view.sessionId !== sessionId || r.view.state !== "ready" || !r.view.fileId || hostOf(r.view.hostId) !== hostIdentity) throw new Error("file_attachment_not_ready");
      return { fileId: r.view.fileId };
    });
  }

  /** Free the draft slots while retaining committed IDs for outbox retries. */
  moveToOutbox(hostId: string, sessionId: string, ids: string[]): void {
    for (const id of ids) {
      const r = this.records.get(id);
      if (r?.view.hostId === hostId && r.view.sessionId === sessionId && r.view.state === "ready") r.outbox = true;
    }
    this.emit();
  }

  /** After the message was accepted: the files leave the draft. */
  sent(ids: string[]): void {
    for (const id of ids) this.records.delete(id);
    this.emit();
  }

  /**
   * The owner removes a committed attachment from the session: main asks in its own native dialog, then deletes that
   * version (sha256) with the confirmation. False when the owner declined; true when removed (or it already was).
   */
  async removeAttachment(hostId: string, sessionId: string, fileId: string): Promise<boolean> {
    const host = await this.options.connect(hostId);
    host.check();
    const info = await getFileAttachment(host.client, sessionId, fileId);
    if (info.state === "removed") return true;
    if (!/^[a-f0-9]{64}$/.test(info.sha256)) throw new Error("the host did not state the file's version");
    const confirm = this.options.confirmRemove;
    if (!confirm || !(await confirm({ name: info.name, size: formatFileSize(info.bytes) }))) return false;
    host.check();
    await removeFileAttachment(host.client, sessionId, fileId, { requestId: randomUUID(), sha256: info.sha256 });
    return true;
  }

  async usage(hostId: string, sessionId: string): Promise<FileAttachmentUsage | null> {
    const host = await this.options.connect(hostId);
    host.check();
    return getFileAttachmentUsage(host.client, sessionId);
  }

  dispose(): void {
    this.closed = true;
    for (const r of this.records.values()) r.controller?.abort();
  }
}

export type { FileUploadState };
