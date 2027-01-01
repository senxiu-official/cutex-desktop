import { createHash, randomUUID } from "node:crypto";
import { artifactRawPath, createFileDownload, CutexApiError, fetchFileDownloadBlock, getFileAttachment, type CutexClient, type FileDownloadLease, type FileDownloadTarget } from "@cutex-desktop/cutex-client";
import type { ArtifactContent, ArtifactDetail } from "../shared/artifactStore";
import type { CopySource, TransferChunk, TransferMeta } from "../shared/remoteCopies";
import { downloadFilename } from "../shared/downloadFilename";

const MAX = 4 * 1024 * 1024;
function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("invalid transfer byte count");
  return value;
}
export function transferMetadata(value: TransferMeta): TransferMeta {
  if (!value || typeof value.path !== "string" || typeof value.name !== "string" || typeof value.modifiedAt !== "string" || !/^[a-f0-9]{64}$/.test(value.revision)) throw new Error("invalid file metadata");
  integer(value.size);
  if (integer(value.maxChunkBytes) < 1 || value.maxChunkBytes > MAX) throw new Error("invalid chunk bound");
  return value;
}

/** No bytes for this long: the raw stream is treated as dropped and reopened where it stopped. */
const RAW_STALL_MS = 30_000;
/** Reopens in a row without a single new byte before the save fails. */
const RAW_RESUMES = 5;

export interface RemoteCopyTransportOptions {
  /**
   * The host has `artifact-raw-download`: a pinned version streams from `…/versions/{n}/raw` (one response, resumed with
   * Range + If-Range after a drop) instead of the base64 JSON pages of `…/content` (1 GiB: 143 s paged, 3.8 s raw).
   */
  artifactRaw?: boolean;
  /**
   * The host has `file-transfer-binary-v1` + `artifact-binary-download-v1` (shared file transfer v1, batch 1B): a pinned
   * version is read through a download lease in fixed blocks, each checked against its SHA. Preferred over raw.
   */
  artifactBinary?: boolean;
  /** Tests: the stall watchdog. */
  stallMs?: number;
  /** Tests can observe the requested backoff without waiting on a real timer. */
  retrySleep?: (ms: number) => Promise<void>;
}

/** Main-only transport: the existing client owns credentials and the SSH forward. */
export function remoteCopyTransport(client: CutexClient, source: CopySource, check: () => void, options: RemoteCopyTransportOptions = {}) {
  const prefix = source.scope ? `/v2/${source.scope.kind === "project" ? "projects" : "sessions"}/${encodeURIComponent(source.scope.id)}` : "/v2";
  const artifact = source.artifact;
  if (artifact && (!/^af-[0-9a-f]{32}$/.test(artifact.id) || !Number.isSafeInteger(artifact.version) || artifact.version < 1)) throw new Error("invalid pinned artifact");
  const artifactPath = artifact ? `/v2/artifact-store/${artifact.id}` : "";
  const checked = async <T>(read: () => Promise<T>): Promise<T> => { check(); const value = await read(); check(); return value; };
  const file = source.file;
  const binary = file ? binaryDownload(client, { kind: "session-attachment", sessionId: file.sessionId, fileId: file.fileId }, check, options.retrySleep)
    : artifact && options.artifactBinary ? binaryDownload(client, { kind: "artifact-version", artifactId: artifact.id, version: artifact.version }, check, options.retrySleep) : null;
  const raw = artifact && !binary && options.artifactRaw ? rawArtifactStream(client, artifact, check, options.stallMs ?? RAW_STALL_MS) : null;
  return {
    /** Ends an open raw stream (the transfer finished, failed or was canceled). */
    close(): void { raw?.close(); },
    async metadata(signal: AbortSignal): Promise<TransferMeta> {
      signal = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
      if (file) {
        // A plain attachment: its committed size and SHA-256 (removed / unavailable ones cannot be saved).
        const info = await checked(() => getFileAttachment(client, file.sessionId, file.fileId, signal));
        if (info.state !== "available") throw new CutexApiError(410, "file_attachment_" + info.state, info.state === "removed" ? "the file was removed" : "the file is unavailable");
        if (!/^[a-f0-9]{64}$/.test(info.sha256)) throw new Error("file bytes cannot be verified");
        return transferMetadata({ path: `${file.sessionId}/${file.fileId}`, name: downloadFilename(info.name || "file", { mime: info.mime }), size: info.bytes, modifiedAt: info.createdAt ?? "", revision: info.sha256, sha256: info.sha256, maxChunkBytes: MAX });
      }
      if (!artifact) return transferMetadata(await checked(() => client.request<TransferMeta>("GET", `${prefix}/fs/transfer`, { query: { path: source.path }, signal, retryable: false })));
      const detail = await checked(() => client.request<ArtifactDetail>("GET", artifactPath, { signal, retryable: false }));
      const version = detail.versions.find(v => v.version === artifact.version && v.artifactId === artifact.id);
      // A pinned external version without a digest cannot prove that its moving source is that version.
      if (!version || !version.sha256 || !/^[a-f0-9]{64}$/.test(version.sha256)) throw new Error("pinned artifact bytes cannot be verified");
      const name = downloadFilename(detail.artifact.name.split(/[\\/]/).pop() || "artifact", {
        sourcePath: version.sourcePath, mime: version.mediaType,
      });
      return transferMetadata({ path: `${artifact.id}@${artifact.version}`, name, size: version.bytes, modifiedAt: version.createdAt, revision: version.sha256, sha256: version.sha256, maxChunkBytes: MAX });
    },
    async chunk(meta: TransferMeta, offset: number, maxBytes: number, signal: AbortSignal): Promise<TransferChunk> {
      integer(offset); integer(maxBytes);
      if (maxBytes < 1 || maxBytes > MAX) throw new Error("invalid chunk size");
      // The raw stream spans chunks and has its own stall watchdog; a page or file chunk is one request of 30 s at most.
      if (binary) return binary.chunk(meta, offset, maxBytes, signal);
      if (raw) return raw.chunk(meta, offset, maxBytes, signal);
      signal = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
      if (artifact) {
        const page = await checked(() => client.request<ArtifactContent>("GET", `${artifactPath}/versions/${artifact.version}/content`, { query: { offset, maxBytes }, signal, retryable: false }));
        if (page.version !== artifact.version || page.sha256 !== meta.revision || page.externalChanged === true || page.offset !== offset || page.totalBytes !== meta.size || !["base64", "utf8"].includes(page.encoding) || typeof page.content !== "string") throw new Error("artifact version changed or unavailable");
        const bytes = Buffer.from(page.content, page.encoding === "base64" ? "base64" : "utf8");
        if (bytes.length > maxBytes || page.truncated !== (offset + bytes.length < meta.size)) throw new Error("invalid artifact chunk");
        return { bytes, offset, next: offset + bytes.length, total: page.totalBytes, eof: !page.truncated, revision: meta.revision };
      }
      check();
      const response = await client.fetchRaw(client.url(`${prefix}/fs/transfer/chunk`, { path: source.path, revision: meta.revision, offset, maxBytes }), { method: "GET", headers: client.headers({ Accept: "application/octet-stream" }), signal, redirect: "error" }, { retryable: false });
      try {
        check();
        if (response.status !== 200 || !response.headers.get("content-type")?.startsWith("application/octet-stream")) throw new Error(`file transfer refused (${response.status})`);
        const header = (name: string) => {
          const raw = response.headers.get(name);
          if (!raw || !/^\d+$/.test(raw)) throw new Error(`invalid ${name}`);
          return integer(Number(raw));
        };
        const count = header("content-length");
        const start = header("x-cutex-file-offset"), next = header("x-cutex-file-next-offset"), total = header("x-cutex-file-total-bytes");
        const eof = response.headers.get("x-cutex-file-eof");
        if (count > maxBytes || count !== header("x-cutex-file-bytes") || start !== offset || next !== offset + count || total !== meta.size || next > total || eof !== String(next === total) || response.headers.get("etag") !== `"${meta.revision}"`) throw new Error("file transfer headers do not match metadata");
        const bytes = new Uint8Array(count);
        const reader = response.body?.getReader();
        if (!reader) throw new Error("missing file body");
        let received = 0;
        try {
          while (true) {
            const part = await reader.read(); check();
            if (part.done) break;
            if (received + part.value.length > count) throw new Error("file body exceeds advertised count");
            bytes.set(part.value, received); received += part.value.length;
          }
        } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
        if (received !== count) throw new Error("truncated file body");
        return { bytes, offset, total, next, eof: eof === "true", revision: meta.revision };
      } finally { await response.body?.cancel().catch(() => {}); }
    },
  };
}

type Open = { reader: ReadableStreamDefaultReader<Uint8Array>; controller: AbortController; at: number; left: Uint8Array | null };

/**
 * A pinned version's bytes as one raw response, handed out in chunks of at most `maxBytes` (the copy manager writes and
 * hashes each one, then checks the whole against the version's sha256). After a dropped connection or a stall it reopens at
 * the next byte with `Range: bytes=N-` and `If-Range` = the version's strong ETag; anything but a 206 for exactly that range
 * means the bytes are not that version any more. A refusal (409 source changed, 410 bytes missing) fails as the paged read did.
 */
function rawArtifactStream(client: CutexClient, artifact: { id: string; version: number }, check: () => void, stallMs: number) {
  let open: Open | null = null;
  const close = () => {
    const was = open;
    open = null;
    if (!was) return;
    was.controller.abort();
    void was.reader.cancel().catch(() => {});
  };
  const start = async (meta: TransferMeta, at: number, signal: AbortSignal): Promise<Open> => {
    close();
    const controller = new AbortController();
    const etag = `"sha256-${meta.revision}"`;
    const headers = client.headers({ Accept: "*/*", ...(at > 0 ? { Range: `bytes=${at}-`, "If-Range": etag } : {}) });
    check();
    const response = await client.fetchRaw(client.url(artifactRawPath(artifact.id, artifact.version)), { method: "GET", headers, signal: AbortSignal.any([signal, controller.signal]), redirect: "error" }, { retryable: false, jsonErrorsOnly: true });
    try {
      check();
      if (!response.ok) {
        let body: unknown = null;
        try { body = await response.json(); } catch { body = null; }
        throw CutexApiError.fromBody(response.status, body);
      }
      const h = (name: string) => response.headers.get(name)?.trim() ?? "";
      // 200 to a resumed request: If-Range did not match, so the host is sending other bytes from the start.
      if (response.status !== (at > 0 ? 206 : 200)) throw new Error("artifact version changed or unavailable");
      if (h("x-cutex-artifact-version") !== String(artifact.version) || h("x-cutex-integrity") !== "sha256" || h("x-cutex-sha256").toLowerCase() !== meta.revision || h("etag") !== etag) throw new Error("artifact version changed or unavailable");
      if (!/^\d+$/.test(h("content-length")) || Number(h("content-length")) !== meta.size - at) throw new Error("raw artifact headers do not match metadata");
      if (at > 0 && h("content-range") !== `bytes ${at}-${meta.size - 1}/${meta.size}`) throw new Error("raw artifact headers do not match metadata");
      const reader = response.body?.getReader();
      if (!reader) throw new Error("missing file body");
      return { reader, controller, at, left: null };
    } catch (e) {
      controller.abort();
      await response.body?.cancel().catch(() => {});
      throw e;
    }
  };
  /** One read, or null when the connection dropped or stalled (the owner's cancel or a changed host throws). */
  const read = async (stream: Open, signal: AbortSignal): Promise<Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]>> | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    try {
      return await Promise.race([
        stream.reader.read(),
        new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), stallMs); }),
        // Cancel answers at once, even while the host sends nothing.
        new Promise<never>((_, reject) => { onAbort = () => reject(signal.reason); signal.addEventListener("abort", onAbort, { once: true }); }),
      ]);
    } catch {
      signal.throwIfAborted();
      check();
      return null;
    } finally {
      clearTimeout(timer);
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
  };
  return {
    close,
    async chunk(meta: TransferMeta, offset: number, maxBytes: number, signal: AbortSignal): Promise<TransferChunk> {
      const want = Math.min(maxBytes, meta.size - offset);
      const bytes = new Uint8Array(Math.max(want, 0));
      let got = 0;
      let resumes = 0;
      while (got < want) {
        signal.throwIfAborted(); check();
        if (!open || open.at !== offset + got) open = await start(meta, offset + got, signal);
        const stream = open;
        if (stream.left) {
          const take = Math.min(stream.left.length, want - got);
          bytes.set(stream.left.subarray(0, take), got);
          got += take;
          stream.at += take;
          stream.left = take < stream.left.length ? stream.left.subarray(take) : null;
          continue;
        }
        const part = await read(stream, signal);
        signal.throwIfAborted(); check();
        if (part === null || part.done) {
          // Dropped, stalled or ended early: reopen where it stopped, unless it keeps failing without a byte.
          close();
          if (++resumes > RAW_RESUMES) throw new Error("artifact download keeps dropping");
          continue;
        }
        if (stream.at + part.value.length > meta.size) throw new Error("file body exceeds advertised count");
        if (part.value.length) resumes = 0;
        stream.left = part.value;
      }
      const next = offset + got;
      if (next >= meta.size) close();
      return { bytes, offset, next, total: meta.size, eof: next === meta.size, revision: meta.revision };
    },
  };
}

/** Attempts of one block (network drop, a busy host) before the save fails. */
const BLOCK_ATTEMPTS = 5;

const transient = (e: unknown) => !(e instanceof CutexApiError) || e.status === 429 || e.status === 503 || e.status >= 500 && e.code === "file_transfer_truncated";
// 1A answers a lapsed / unknown lease with 404 / 410 (`file_transfer_not_found`, `file_transfer_unavailable`): ask for a new
// lease (its sha / bytes must still match; a removed file fails there). `blob_unavailable` (409): the host is repairing the
// blob, and a new lease reads the repaired generation (r297-release 2026-12-05).
const leaseGone = (e: unknown) => e instanceof CutexApiError && (e.status === 404 || e.status === 410);
const blobRepairing = (e: unknown) => e instanceof CutexApiError && e.status === 409 && e.code === "blob_unavailable";

/**
 * Shared file transfer v1 download of a pinned artifact version: one lease (`POST /v2/file-downloads`), then the blocks
 * in order, each hashed against the SHA the host states for it; the copy manager hashes the whole against the version's
 * sha256. A dropped block is asked again; an expired lease is renewed and accepted only for the same bytes / sha / revision
 * (so the saved part continues). Changed or missing sources fail with the host's error, as the other reads do.
 */
function binaryDownload(
  client: CutexClient,
  target: FileDownloadTarget,
  check: () => void,
  retrySleep: (ms: number) => Promise<void> = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
) {
  let lease: FileDownloadLease | null = null;
  const renew = async (meta: TransferMeta, signal: AbortSignal, newGeneration = false): Promise<FileDownloadLease> => {
    check();
    const next = await createFileDownload(client, target, { requestId: randomUUID(), signal });
    check();
    // The same bytes: the version's sha256 and size; a repaired blob may carry a new revision, never other bytes.
    if (next.sha256 !== meta.revision || next.bytes !== meta.size || (lease && (next.blockBytes !== lease.blockBytes || (!newGeneration && next.revision !== lease.revision)))) throw new Error("artifact version changed or unavailable");
    lease = next;
    return next;
  };
  return {
    async chunk(meta: TransferMeta, offset: number, maxBytes: number, signal: AbortSignal): Promise<TransferChunk> {
      if (meta.size === 0) return { bytes: new Uint8Array(0), offset, next: 0, total: 0, eof: true, revision: meta.revision };
      let current = lease ?? await renew(meta, signal);
      if (offset % current.blockBytes !== 0 || current.blockBytes > maxBytes) throw new Error("invalid chunk alignment");
      const index = offset / current.blockBytes;
      for (let attempt = 1; ; attempt++) {
        signal.throwIfAborted(); check();
        try {
          const block = await fetchFileDownloadBlock(client, current, index, { signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]), check });
          if (createHash("sha256").update(block.bytes).digest("hex") !== block.sha256) throw new CutexApiError(502, "file_transfer_chunk_sha_mismatch", "a block did not match its SHA-256");
          const next = offset + block.bytes.byteLength;
          return { bytes: block.bytes, offset, next, total: meta.size, eof: next === meta.size, revision: meta.revision };
        } catch (e) {
          signal.throwIfAborted(); check();
          if (leaseGone(e) && attempt < BLOCK_ATTEMPTS) { current = await renew(meta, signal); continue; }
          if (blobRepairing(e) && attempt < BLOCK_ATTEMPTS) {
            await retrySleep(Math.min(4000, 500 * 2 ** (attempt - 1)));
            current = await renew(meta, signal, true);
            continue;
          }
          if ((transient(e) || (e instanceof CutexApiError && e.code === "file_transfer_chunk_sha_mismatch")) && attempt < BLOCK_ATTEMPTS) {
            await retrySleep(Math.min(4000, 250 * 2 ** (attempt - 1)));
            continue;
          }
          throw e;
        }
      }
    },
  };
}
