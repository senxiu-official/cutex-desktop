// Shared file transfer v1 client helpers: fixed block layout, host responses validated, model-facing line parsed.
import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import {
  commitFileUpload, createFileDownload, createFileUpload, fetchFileDownloadBlock, fileAttachmentLine, fileBlockCount, fileBlockLength,
  fileRefOf, getFileUpload, parseFileAttachment, putFileUploadBlock,
} from "../src/fileTransfers";
import type { CutexClient } from "../src/client";

const MiB = 1024 * 1024;
const sha = "a".repeat(64);
function fake(reply: unknown, raw?: Response) {
  return {
    request: vi.fn(async () => reply),
    fetchRaw: vi.fn(async () => raw ?? new Response(null, { status: 204 })),
    url: (p: string) => `http://private.invalid${p}`,
    headers: (extra: Record<string, string> = {}) => ({ Authorization: "Bearer synthetic-only", ...extra }),
  } as unknown as CutexClient;
}

describe("file transfer layout", () => {
  it("counts blocks and the last block's length", () => {
    expect(fileBlockCount(0, 4 * MiB)).toBe(0);
    expect(fileBlockCount(4 * MiB, 4 * MiB)).toBe(1);
    expect(fileBlockCount(4 * MiB + 1, 4 * MiB)).toBe(2);
    expect(fileBlockLength(4 * MiB + 1, 4 * MiB, 1)).toBe(1);
    expect(() => fileBlockLength(4 * MiB, 4 * MiB, 1)).toThrow();
  });
});

describe("file transfer requests", () => {
  it("a download lease is a resource read of a pinned target; bad leases are refused", async () => {
    const client = fake({ downloadId: "dl-1", bytes: 10, blockBytes: 4 * MiB, sha256: sha.toUpperCase(), revision: "r", expiresAt: null });
    const lease = await createFileDownload(client, { kind: "artifact-version", artifactId: "af-1", version: 2 }, { requestId: "q" });
    expect(lease).toMatchObject({ downloadId: "dl-1", sha256: sha, blockBytes: 4 * MiB });
    expect(client.request).toHaveBeenCalledWith("POST", "/v2/file-downloads", expect.objectContaining({ body: { requestId: "q", target: { kind: "artifact-version", artifactId: "af-1", version: 2 } } }));
    await expect(createFileDownload(fake({ downloadId: "dl-1", bytes: 10, blockBytes: 64 * MiB, sha256: sha }), { kind: "artifact-version", artifactId: "af-1", version: 2 }, { requestId: "q" })).rejects.toThrow("block size");
    await expect(createFileDownload(fake({ downloadId: "../x", bytes: 10, blockBytes: 4 * MiB, sha256: sha }), { kind: "artifact-version", artifactId: "af-1", version: 2 }, { requestId: "q" })).rejects.toThrow();
  });

  it("a block must have its exact length and a SHA header", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const blockSha = createHash("sha256").update(bytes).digest("hex");
    const lease = { downloadId: "dl-1", bytes: 3, blockBytes: MiB, sha256: sha, revision: "r", expiresAt: null };
    const ok = await fetchFileDownloadBlock(fake(null, new Response(bytes, { headers: { "content-length": "3", "x-cutex-chunk-sha256": blockSha } })), lease, 0);
    expect([...ok.bytes]).toEqual([1, 2, 3]);
    expect(ok.sha256).toBe(blockSha);
    await expect(fetchFileDownloadBlock(fake(null, new Response(bytes, { headers: { "content-length": "4", "x-cutex-chunk-sha256": blockSha } })), lease, 0)).rejects.toThrow();
    await expect(fetchFileDownloadBlock(fake(null, new Response(bytes, { headers: { "content-length": "3" } })), lease, 0)).rejects.toThrow();
    await expect(fetchFileDownloadBlock(fake(null, new Response(JSON.stringify({ error: { code: "file_download_expired", message: "x" } }), { status: 410 })), lease, 0)).rejects.toMatchObject({ status: 410, code: "file_download_expired" });
  });

  it("upload: create, status pages, raw block PUT with its SHA, commit with the attachment", async () => {
    const created = fake({ transferId: "tr-1", state: "receiving", blockBytes: 4 * MiB, expiresAt: "x" });
    expect(await createFileUpload(created, { requestId: "q", sessionId: "s 1", name: "a.pdf", bytes: 9, mediaType: "application/pdf", sha256: sha })).toMatchObject({ transferId: "tr-1", state: "receiving", bytes: 9, confirmedBytes: 0 });
    expect(created.request).toHaveBeenCalledWith("POST", "/v2/file-transfers", expect.objectContaining({ body: expect.objectContaining({ target: { kind: "session-attachment", sessionId: "s 1" }, sha256: sha }) }));
    const status = await getFileUpload(fake({ transferId: "tr-1", state: "receiving", blockBytes: 4 * MiB, bytes: 9 * MiB, confirmedBytes: 4 * MiB, missingRanges: [{ from: 1, to: 3 }] }), "tr-1");
    expect(status).toMatchObject({ confirmedBytes: 4 * MiB, missing: [1, 2] });
    // Half-open: an empty or reversed range is no gap.
    expect((await getFileUpload(fake({ transferId: "tr-1", state: "receiving", blockBytes: 4 * MiB, bytes: 9 * MiB, confirmedBytes: 0, missingRanges: [{ from: 0, to: 1 }, { from: 2, to: 2 }, { from: 3, to: 1 }] }), "tr-1")).missing).toEqual([0]);
    const put = fake(null);
    await putFileUploadBlock(put, "tr-1", 3, new Uint8Array(5), sha);
    expect(put.fetchRaw).toHaveBeenCalledWith("http://private.invalid/v2/file-transfers/tr-1/chunks/3", expect.objectContaining({ method: "PUT", headers: expect.objectContaining({ "Content-Length": "5", "X-Cutex-Chunk-SHA256": sha }) }), expect.anything());
    const committed = await commitFileUpload(fake({ transferId: "tr-1", state: "committed", blockBytes: 4 * MiB, attachment: { fileId: "f1", name: "a.pdf", bytes: 9, mime: "application/pdf", sha256: sha } }), "tr-1");
    expect(committed.attachment).toMatchObject({ fileId: "f1", state: "available" });
  });
});

describe("references", () => {
  it("parses the model-facing line and cutex:file refs; anything else is plain text", () => {
    expect(fileAttachmentLine('cutex_file_attachment_v1 {"name":"report.pdf","bytes":642819,"mime":"application/pdf","path":"/x/report.pdf","ref":"cutex:file/4a1"}')).toEqual({ name: "report.pdf", bytes: 642819, mime: "application/pdf", ref: "4a1" });
    expect(fileAttachmentLine("cutex_file_attachment_v1 {broken")).toBeNull();
    expect(fileAttachmentLine("hello")).toBeNull();
    expect(fileRefOf("cutex:file/../x")).toBeNull();
    expect(parseFileAttachment({ fileId: "f", name: "n", bytes: 0, state: "removed" })).toMatchObject({ state: "removed", mime: "application/octet-stream" });
  });
});

describe("owner message files", () => {
  it("folds the model-facing lines into files and keeps the rest of the text", async () => {
    const { ownerMessageFiles } = await import("../src/fileTransfers");
    const line = (n: string, ref: string) => `cutex_file_attachment_v1 ${JSON.stringify({ name: n, bytes: 10, mime: "application/pdf", path: "/x", ref: `cutex:file/${ref}` })}`;
    const r = ownerMessageFiles([{ type: "text", text: `看看这两个\n${line("a.pdf", "f1")}\n${line("b.zip", "f2")}` }, { type: "localImage" }]);
    expect(r.content).toEqual([{ type: "text", text: "看看这两个" }, { type: "localImage" }]);
    expect(r.files.map((f) => [f.fileId, f.name])).toEqual([["f1", "a.pdf"], ["f2", "b.zip"]]);
    const only = ownerMessageFiles([{ type: "text", text: line("a.pdf", "f1") }]);
    expect(only.content).toEqual([]);
    const structured = ownerMessageFiles([{ type: "text", text: line("a.pdf", "f1") }], [{ fileId: "f1", name: "a.pdf", bytes: 10, mime: "application/pdf", state: "removed" }]);
    expect(structured.files).toEqual([{ fileId: "f1", name: "a.pdf", bytes: 10, mime: "application/pdf", state: "removed" }]);
  });
});
