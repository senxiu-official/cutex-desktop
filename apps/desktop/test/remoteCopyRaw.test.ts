// 保存到这台电脑 of a pinned artifact version on a host with `artifact-raw-download`: one raw byte stream instead of base64
// JSON pages (file-transfer inventory 2026-12-05: 1 GiB 143 s paged, 3.8 s raw). Hash checked against the version's
// sha256 while writing; a drop resumes with Range + If-Range; refusals fail as before; older hosts keep the pages.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { tmpdir } from "node:os";
import type { CutexClient } from "@cutex-desktop/cutex-client";
import { remoteCopyTransport } from "../src/main/remoteCopyTransport";
import { RemoteCopyManager } from "../src/main/remoteCopies";
import type { CopySource } from "../src/shared/remoteCopies";

const id = `af-${"3".repeat(32)}`;
const MiB = 1024 * 1024;
const payload = Buffer.alloc(9 * MiB + 123);
for (let i = 0; i < payload.length; i++) payload[i] = (i * 31 + (i >> 11)) & 0xff;
const sha = createHash("sha256").update(payload).digest("hex");
const source: CopySource = { hostId: "ssh-a", hostLabel: "A", hostIdentity: "host-a", path: "/scp/data.bin", artifact: { id, version: 2 } };
const detail = { artifact: { name: "data.bin" }, versions: [{ artifactId: id, version: 2, sha256: sha, bytes: payload.length, createdAt: "2026-12-05T00:00:00Z", sourcePath: "/scp/data.bin", mediaType: "application/octet-stream" }] };

type Plan = {
  /** Bytes served before the connection breaks, per request (undefined: all). */
  dropAfter?: (number | undefined)[];
  /** Request index whose body stops sending (stall) after this many bytes. */
  stallAfter?: { request: number; bytes: number };
  /** Bytes the host actually has (a corrupt store). */
  body?: Buffer;
  /** A refusal for a request index. */
  refuse?: { request: number; status: number; code: string };
  /** The host's current ETag (a different one: If-Range does not match). */
  etagOf?: (request: number) => string;
};

/** A raw route the way cutex answers it: 200 / 206 with Content-Range, If-Range against the strong ETag. */
function rawHost(plan: Plan = {}) {
  const requests: { range: string | null; ifRange: string | null }[] = [];
  let served = 0;
  const fetchRaw = vi.fn(async (url: string, init: RequestInit) => {
    const n = requests.length;
    const headers = new Headers(init.headers);
    requests.push({ range: headers.get("range"), ifRange: headers.get("if-range") });
    if (!url.endsWith(`/v2/artifact-store/${id}/versions/2/raw`)) return new Response("{}", { status: 404 });
    if (plan.refuse?.request === n) return new Response(JSON.stringify({ error: { code: plan.refuse.code, message: "source file changed since this version" } }), { status: plan.refuse.status, headers: { "content-type": "application/json" } });
    const etag = plan.etagOf?.(n) ?? `"sha256-${sha}"`;
    const body = plan.body ?? payload;
    const range = /^bytes=(\d+)-$/.exec(headers.get("range") ?? "");
    const ranged = range && headers.get("if-range") === etag;
    const from = ranged ? Number(range[1]) : 0;
    const drop = plan.dropAfter?.[n];
    const stall = plan.stallAfter?.request === n ? plan.stallAfter.bytes : undefined;
    let at = from, sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (at >= body.length) return controller.close();
        if (drop !== undefined && sent >= drop) return controller.error(new TypeError("terminated"));
        if (stall !== undefined && sent >= stall) return new Promise(() => {});
        const end = Math.min(body.length, at + 256 * 1024, drop !== undefined ? from + drop : Infinity, stall !== undefined ? from + stall : Infinity);
        const part = new Uint8Array(body.subarray(at, end));
        sent += part.length; served += part.length; at = end;
        controller.enqueue(part);
      },
    });
    return new Response(stream, { status: ranged ? 206 : 200, headers: {
      "content-type": "application/octet-stream", "content-length": String(body.length - from), etag, "accept-ranges": "bytes",
      "x-cutex-sha256": sha, "x-cutex-integrity": "sha256", "x-cutex-artifact-version": "2",
      ...(ranged ? { "content-range": `bytes ${from}-${body.length - 1}/${body.length}` } : {}),
    } });
  });
  const request = vi.fn(async (_m: string, url: string, opts?: { query?: { offset: number; maxBytes: number } }) => {
    if (url.endsWith("/content")) {
      const { offset, maxBytes } = opts!.query!;
      const part = payload.subarray(offset, offset + maxBytes);
      return { version: 2, sha256: sha, externalChanged: false, encoding: "base64", content: part.toString("base64"), offset, totalBytes: payload.length, truncated: offset + part.length < payload.length };
    }
    return detail;
  });
  const client = { headers: (extra: Record<string, string> = {}) => ({ Authorization: "Bearer synthetic-only", ...extra }), url: (p: string) => `http://private.invalid${p}`, fetchRaw, request } as unknown as CutexClient;
  return { client, requests, fetchRaw, request, served: () => served };
}

const dirs: string[] = [];
afterEach(async () => {
  // Only the fresh mkdtemp directories these tests made.
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
async function save(host: ReturnType<typeof rawHost>, artifactRaw: boolean, opts: { stallMs?: number } = {}) {
  const dir = await fs.mkdtemp(path.join(tmpdir(), "artifact-raw-save-"));
  dirs.push(dir);
  const manager = new RemoteCopyManager({ root: dir, transport: async (s) => remoteCopyTransport(host.client, s, () => {}, { artifactRaw, ...opts }) });
  const copy = await manager.start(source, { revision: sha, size: payload.length });
  await manager["active"].get(copy)?.done;
  const row = (await manager.list()).copies.find((r) => r.id === copy)!;
  const files = await fs.readdir(path.join(dir, copy)).catch(() => [] as string[]);
  const bytes = row.status === "complete" ? await fs.readFile(await manager.file(copy)) : null;
  await manager.dispose();
  return { row, files, bytes };
}

describe("artifact save over the raw route", () => {
  it("streams the pinned version from …/raw, no JSON pages, and checks its sha256", async () => {
    const host = rawHost();
    const { row, bytes } = await save(host, true);
    expect(row).toMatchObject({ status: "complete", sha256: sha, received: payload.length });
    expect(bytes!.equals(payload)).toBe(true);
    expect(host.fetchRaw).toHaveBeenCalledTimes(1);
    expect(host.requests[0]).toEqual({ range: null, ifRange: null });
    expect(host.request.mock.calls.some(([, url]) => String(url).endsWith("/content"))).toBe(false);
    expect(host.fetchRaw.mock.calls[0]![1]).toMatchObject({ redirect: "error" });
  });

  it("an older host (no artifact-raw-download) keeps the paged read", async () => {
    const host = rawHost();
    const { row, bytes } = await save(host, false);
    expect(row.status).toBe("complete");
    expect(bytes!.equals(payload)).toBe(true);
    expect(host.fetchRaw).not.toHaveBeenCalled();
    expect(host.request.mock.calls.filter(([, url]) => String(url).endsWith("/content")).length).toBe(3);
  });

  it("a dropped connection resumes from the next byte with Range + If-Range, not from the start", async () => {
    const host = rawHost({ dropAfter: [5 * MiB + 7, 2 * MiB] });
    const { row, bytes } = await save(host, true);
    expect(row.status).toBe("complete");
    expect(bytes!.equals(payload)).toBe(true);
    expect(host.requests.length).toBe(3);
    expect(host.requests[1]!.ifRange).toBe(`"sha256-${sha}"`);
    // Resumed at a chunk boundary at or before the drop: at most one 4 MiB chunk is read twice per drop.
    const first = Number(/^bytes=(\d+)-$/.exec(host.requests[1]!.range!)![1]);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(5 * MiB + 7);
    expect(host.served()).toBeLessThan(payload.length + 2 * 4 * MiB);
  });

  it("a stalled stream is reopened where it stopped", async () => {
    const host = rawHost({ stallAfter: { request: 0, bytes: 3 * MiB } });
    const { row, bytes } = await save(host, true, { stallMs: 50 });
    expect(row.status).toBe("complete");
    expect(bytes!.equals(payload)).toBe(true);
    expect(host.requests[1]!.range).toMatch(/^bytes=\d+-$/);
  });

  it("bytes that do not match the version's sha256 fail the save and leave no partial file", async () => {
    const wrong = Buffer.from(payload);
    wrong.writeUInt8(wrong.readUInt8(MiB) ^ 0xff, MiB);
    const { row, files } = await save(rawHost({ body: wrong }), true);
    expect(row.status).toBe("failed");
    expect(row.error).toMatch(/hash mismatch/i);
    expect(files).toEqual([]);
  });

  it("a changed or missing source (409 / 410) fails with the host's error, as the paged read did", async () => {
    for (const [status, code] of [[409, "artifact_source_changed"], [410, "artifact_bytes_missing"]] as const) {
      const { row, files } = await save(rawHost({ refuse: { request: 0, status, code } }), true);
      expect(row.status).toBe("failed");
      expect(row.error).toContain(code);
      expect(files).toEqual([]);
    }
    // A resume refused the same way after a drop.
    const resumed = await save(rawHost({ dropAfter: [MiB], refuse: { request: 1, status: 409, code: "artifact_source_changed" } }), true);
    expect(resumed.row).toMatchObject({ status: "failed" });
    expect(resumed.row.error).toContain("artifact_source_changed");
  });

  it("a resume answered with the whole body (If-Range no longer matches) fails as a changed version", async () => {
    const host = rawHost({ dropAfter: [MiB], etagOf: (n) => (n === 0 ? `"sha256-${sha}"` : `"sha256-${"f".repeat(64)}"`) });
    const { row, files } = await save(host, true);
    expect(row.status).toBe("failed");
    expect(row.error).toMatch(/changed/);
    expect(files).toEqual([]);
  });

  it("cancel stops the stream and the copy reads canceled", async () => {
    const host = rawHost({ stallAfter: { request: 0, bytes: 5 * MiB } });
    const dir = await fs.mkdtemp(path.join(tmpdir(), "artifact-raw-cancel-"));
    dirs.push(dir);
    const manager = new RemoteCopyManager({ root: dir, transport: async (s) => remoteCopyTransport(host.client, s, () => {}, { artifactRaw: true }) });
    const copy = await manager.start(source, { revision: sha, size: payload.length });
    await vi.waitFor(async () => expect((await manager.list()).copies.find((r) => r.id === copy)!.received).toBeGreaterThan(0));
    await manager.cancel(copy);
    const row = (await manager.list()).copies.find((r) => r.id === copy)!;
    expect(row.status).toBe("canceled");
    expect(await fs.readdir(path.join(dir, copy))).toEqual([]);
    const signal = host.fetchRaw.mock.calls[0]![1].signal as AbortSignal;
    expect(signal.aborted).toBe(true);
    await manager.dispose();
  });
});
