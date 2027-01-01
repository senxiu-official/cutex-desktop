// Shared file transfer v1, batch 1B: 保存到这台电脑 of a pinned artifact version through a download lease and fixed
// SHA-checked blocks (file-transfer-binary-v1 + artifact-binary-download-v1). Raw (artifact-raw-download) stays the
// path on hosts without it, and JSON pages on older ones.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { CutexApiError, type CutexClient } from "@cutex-desktop/cutex-client";
import { remoteCopyTransport, type RemoteCopyTransportOptions } from "../src/main/remoteCopyTransport";
import { RemoteCopyManager } from "../src/main/remoteCopies";
import type { CopySource } from "../src/shared/remoteCopies";

const id = `af-${"4".repeat(32)}`;
const MiB = 1024 * 1024;
const BLOCK = 2 * MiB;
const payload = Buffer.alloc(7 * MiB + 5);
for (let i = 0; i < payload.length; i++) payload[i] = (i * 7 + (i >> 9)) & 0xff;
const sha = createHash("sha256").update(payload).digest("hex");
const source: CopySource = { hostId: "ssh-a", hostLabel: "A", hostIdentity: "host-a", path: "/scp/data.bin", artifact: { id, version: 4 } };
const detail = { artifact: { name: "data.bin" }, versions: [{ artifactId: id, version: 4, sha256: sha, bytes: payload.length, createdAt: "2026-12-05T00:00:00Z", sourcePath: "/scp/data.bin", mediaType: "application/octet-stream" }] };

type Plan = {
  /** Block GETs (in order, counting all) that fail with a network error. */
  dropAt?: number[];
  /** Block GETs answered 410 lease expired. */
  expireAt?: number[];
  /** The expired lease's error code (1A: file_transfer_unavailable). */
  expireCode?: string;
  /** Block GETs answered 409 blob_unavailable (1A repairing the blob); later leases carry the repaired generation. */
  repairAt?: number[];
  /** Leases after the first describe other bytes (version changed). */
  changedOnRenew?: boolean;
  /** Body the host has (a corrupt block store) with the true block SHAs. */
  body?: Buffer;
  /** Lease creation refused. */
  refuse?: { status: number; code: string };
};

function host(plan: Plan = {}) {
  const leases: string[] = [];
  const blocks: number[] = [];
  let gets = 0;
  const request = vi.fn(async (method: string, url: string, opts?: { body?: { target?: unknown; requestId?: string } }) => {
    if (method === "POST" && url === "/v2/file-downloads") {
      if (plan.refuse) throw new CutexApiError(plan.refuse.status, plan.refuse.code, "refused");
      expect(opts?.body?.target).toEqual({ kind: "artifact-version", artifactId: id, version: 4 });
      leases.push(opts!.body!.requestId!);
      const changed = plan.changedOnRenew && leases.length > 1;
      const repaired = !!plan.repairAt?.length && leases.length > 1;
      return { downloadId: `dl-${leases.length}`, bytes: payload.length, blockBytes: BLOCK, sha256: changed ? "e".repeat(64) : sha, revision: changed ? "r-new" : repaired ? "r-4-gen2" : "r-4", expiresAt: "2026-12-05T01:00:00Z" };
    }
    if (url.endsWith("/content")) throw new Error("paged read on a binary host");
    return detail;
  });
  const fetchRaw = vi.fn(async (url: string) => {
    const m = /\/v2\/file-downloads\/(dl-\d+)\/chunks\/(\d+)$/.exec(url);
    if (!m) return new Response("{}", { status: 404 });
    const n = gets++;
    if (plan.dropAt?.includes(n)) throw new TypeError("fetch failed");
    if (plan.expireAt?.includes(n)) return new Response(JSON.stringify({ error: { code: plan.expireCode ?? "file_download_expired", message: "lease expired" } }), { status: 410 });
    if (plan.repairAt?.includes(n)) return new Response(JSON.stringify({ error: { code: "blob_unavailable", message: "blob is being repaired" } }), { status: 409 });
    const index = Number(m[2]);
    blocks.push(index);
    const start = index * BLOCK, end = Math.min(payload.length, start + BLOCK);
    const body = (plan.body ?? payload).subarray(start, end);
    return new Response(new Uint8Array(body), { status: 200, headers: {
      "content-type": "application/octet-stream", "content-length": String(end - start),
      "x-cutex-chunk-sha256": createHash("sha256").update(payload.subarray(start, end)).digest("hex"), etag: `"${sha}"`, // 1A: the ETag is the version sha256
    } });
  });
  const client = { headers: (extra: Record<string, string> = {}) => ({ Authorization: "Bearer synthetic-only", ...extra }), url: (p: string) => `http://private.invalid${p}`, request, fetchRaw } as unknown as CutexClient;
  return { client, leases, blocks, fetchRaw, request };
}

const dirs: string[] = [];
afterEach(async () => {
  // Only the fresh mkdtemp directories these tests made.
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
async function save(h: ReturnType<typeof host>, options: RemoteCopyTransportOptions) {
  const dir = await fs.mkdtemp(path.join(tmpdir(), "artifact-binary-save-"));
  dirs.push(dir);
  const delays: number[] = [];
  const retrySleep = async (ms: number) => { delays.push(ms); };
  const manager = new RemoteCopyManager({ root: dir, transport: async (s) => remoteCopyTransport(h.client, s, () => {}, { ...options, retrySleep }) });
  const copy = await manager.start(source, { revision: sha, size: payload.length });
  await manager["active"].get(copy)?.done;
  const row = (await manager.list()).copies.find((r) => r.id === copy)!;
  const files = await fs.readdir(path.join(dir, copy)).catch(() => [] as string[]);
  const bytes = row.status === "complete" ? await fs.readFile(await manager.file(copy)) : null;
  await manager.dispose();
  return { row, files, bytes, delays };
}

describe("artifact save over the shared binary download (1B)", () => {
  it("one lease, every block once, in order; binary wins over raw", async () => {
    const h = host();
    const { row, bytes } = await save(h, { artifactBinary: true, artifactRaw: true });
    expect(row).toMatchObject({ status: "complete", sha256: sha });
    expect(bytes!.equals(payload)).toBe(true);
    expect(h.leases).toHaveLength(1);
    expect(h.blocks).toEqual([0, 1, 2, 3]);
    expect(h.fetchRaw.mock.calls.every(([url]) => !String(url).includes("/raw"))).toBe(true);
  });

  it("a host without the binary download keeps raw", async () => {
    const h = host();
    h.fetchRaw.mockImplementation(async () => new Response("{}", { status: 404 }));
    const { row } = await save(h, { artifactRaw: true });
    expect(row.status).toBe("failed");
    expect(h.fetchRaw.mock.calls[0]![0]).toContain(`/v2/artifact-store/${id}/versions/4/raw`);
    expect(h.leases).toHaveLength(0);
  });

  it("a dropped block is asked again, not the file", async () => {
    const h = host({ dropAt: [2] });
    const { row, bytes } = await save(h, { artifactBinary: true });
    expect(row.status).toBe("complete");
    expect(bytes!.equals(payload)).toBe(true);
    expect(h.blocks).toEqual([0, 1, 2, 3]);
    expect(h.leases).toHaveLength(1);
  });

  it("an expired lease is renewed and the saved part continues", async () => {
    const h = host({ expireAt: [2] });
    const { row, bytes } = await save(h, { artifactBinary: true });
    expect(row.status).toBe("complete");
    expect(bytes!.equals(payload)).toBe(true);
    expect(h.leases).toHaveLength(2);
    expect(h.blocks).toEqual([0, 1, 2, 3]);
  });

  it("1A's lapsed-lease answer (410 file_transfer_unavailable) also renews", async () => {
    const h = host({ expireAt: [1], expireCode: "file_transfer_unavailable" });
    const { row } = await save(h, { artifactBinary: true });
    expect(row.status).toBe("complete");
    expect(h.leases).toHaveLength(2);
  });

  it("a blob under repair (409 blob_unavailable) is read again from the repaired generation, same bytes", async () => {
    const h = host({ repairAt: [2] });
    const { row, bytes, delays } = await save(h, { artifactBinary: true });
    expect(delays).toEqual([500]);
    expect(row.status).toBe("complete");
    expect(bytes!.equals(payload)).toBe(true);
    expect(h.leases).toHaveLength(2);
    expect(h.blocks).toEqual([0, 1, 2, 3]);
  });

  it("a renewed lease for other bytes fails as a changed version, leaving no partial file", async () => {
    const { row, files } = await save(host({ expireAt: [1], changedOnRenew: true }), { artifactBinary: true });
    expect(row.status).toBe("failed");
    expect(row.error).toMatch(/changed/);
    expect(files).toEqual([]);
  });

  it("a block that never matches its SHA fails the save and leaves no partial file", async () => {
    const wrong = Buffer.from(payload);
    wrong.writeUInt8(wrong.readUInt8(3 * MiB) ^ 0xff, 3 * MiB);
    const { row, files, delays } = await save(host({ body: wrong }), { artifactBinary: true });
    expect(delays).toEqual([250, 500, 1000, 2000]);
    expect(row.status).toBe("failed");
    expect(row.error).toMatch(/SHA-256/);
    expect(files).toEqual([]);
  });

  it("a refused lease (source changed / gone) fails with the host's error", async () => {
    for (const [status, code] of [[409, "artifact_source_changed"], [410, "artifact_bytes_missing"]] as const) {
      const { row, files } = await save(host({ refuse: { status, code } }), { artifactBinary: true });
      expect(row.status).toBe("failed");
      expect(row.error).toContain(code);
      expect(files).toEqual([]);
    }
  });
});
