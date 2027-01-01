// Plain file attachments, main side (shared file transfer v1, 1C): hash once from the held handle, put SHA-checked
// blocks, resume after a drop from what the host confirmed, a new transfer when the host dropped it, commit (also via
// verifying), refuse >1 GiB and a file changed underneath, cancel on discard, and only ready files go with a message.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { ARTIFACT_BINARY_DOWNLOAD, CutexApiError, FILE_ATTACHMENTS_PER_MESSAGE, FILE_TRANSFER_BINARY, SESSION_FILE_ATTACHMENTS, type CutexClient } from "@cutex-desktop/cutex-client";
import { FileUploadManager } from "../src/main/fileUploads";
import type { FileUploadView } from "../src/shared/fileUploads";

const MiB = 1024 * 1024;
const BLOCK = 1 * MiB;

type Plan = { dropPut?: number[]; expireAfterDrop?: boolean; verifying?: number; rejectCommit?: boolean };
function host(plan: Plan = {}) {
  const transfers = new Map<string, { bytes: number; sha: string; blocks: Map<number, Buffer>; state: string; name: string }>();
  const puts: number[] = [];
  const creates: string[] = [];
  let putN = 0, verifyPolls = 0, dropped = false;
  const status = (id: string) => {
    const t = transfers.get(id)!;
    const n = Math.ceil(t.bytes / BLOCK);
    const missing = Array.from({ length: n }, (_, i) => i).filter((i) => !t.blocks.has(i));
    // As 1A states them: block numbers in half-open ranges [from, to).
    const missingRanges: { from: number; to: number }[] = [];
    for (const i of missing) { const last = missingRanges.at(-1); if (last && last.to === i) last.to = i + 1; else missingRanges.push({ from: i, to: i + 1 }); }
    return { transferId: id, state: t.state, blockBytes: BLOCK, bytes: t.bytes, confirmedBytes: [...t.blocks.values()].reduce((s, b) => s + b.length, 0), missingRanges,
      ...(t.state === "committed" ? { attachment: { fileId: `file-${id}`, name: t.name, bytes: t.bytes, mime: "application/pdf", sha256: t.sha } } : {}) };
  };
  const request = vi.fn(async (method: string, url: string, opts?: { body?: Record<string, unknown> }) => {
    if (method === "POST" && url === "/v2/file-transfers") {
      const b = opts!.body!;
      creates.push(String(b.requestId));
      const id = `tr-${creates.length}`;
      transfers.set(id, { bytes: Number(b.bytes), sha: String(b.sha256), blocks: new Map(), state: "receiving", name: String(b.name) });
      return status(id);
    }
    const m = /^\/v2\/file-transfers\/(tr-\d+)(\/commit)?$/.exec(url);
    if (m) {
      const t = transfers.get(m[1]!);
      if (!t || t.state === "expired") throw new CutexApiError(410, "file_transfer_expired", "expired");
      if (method === "DELETE") { t.state = "canceled"; return {}; }
      if (m[2]) {
        if (plan.rejectCommit) { t.state = "rejected"; return { ...status(m[1]!), error: { code: "file_sha_mismatch", message: "whole-file SHA does not match" } }; }
        const whole = Buffer.concat([...t.blocks.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b));
        if (createHash("sha256").update(whole).digest("hex") !== t.sha) throw new CutexApiError(422, "file_sha_mismatch", "mismatch");
        t.state = plan.verifying ? "verifying" : "committed";
        return status(m[1]!);
      }
      if (t.state === "verifying" && ++verifyPolls >= (plan.verifying ?? 0)) t.state = "committed";
      return status(m[1]!);
    }
    throw new Error(`unexpected ${method} ${url}`);
  });
  const fetchRaw = vi.fn(async (url: string, init: RequestInit) => {
    const m = /\/v2\/file-transfers\/(tr-\d+)\/chunks\/(\d+)$/.exec(url)!;
    const n = putN++;
    if (plan.dropPut?.includes(n)) {
      if (plan.expireAfterDrop && !dropped) { dropped = true; transfers.get(m[1]!)!.state = "expired"; }
      throw new TypeError("fetch failed");
    }
    const body = Buffer.from(init.body as Uint8Array);
    const headers = init.headers as Record<string, string>;
    if (createHash("sha256").update(body).digest("hex") !== headers["X-Cutex-Chunk-SHA256"] || Number(headers["Content-Length"]) !== body.length) return new Response(JSON.stringify({ error: { code: "chunk_sha_mismatch", message: "x" } }), { status: 422 });
    const t = transfers.get(m[1]!);
    if (!t || t.state === "expired") return new Response(JSON.stringify({ error: { code: "file_transfer_expired", message: "x" } }), { status: 410 });
    t.blocks.set(Number(m[2]), body);
    puts.push(Number(m[2]));
    return new Response(null, { status: 204 });
  });
  const client = { request, fetchRaw, url: (p: string) => `http://private.invalid${p}`, headers: (extra: Record<string, string> = {}) => ({ Authorization: "Bearer synthetic-only", ...extra }) } as unknown as CutexClient;
  return { client, transfers, puts, creates };
}

let dir = "";
beforeEach(async () => { dir = await fs.mkdtemp(path.join(tmpdir(), "file-uploads-")); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

async function file(name: string, size: number) {
  const p = path.join(dir, name);
  const data = Buffer.alloc(size);
  for (let i = 0; i < size; i++) data[i] = (i * 13 + (i >> 8)) & 0xff;
  await fs.writeFile(p, data);
  return { p, data, sha: createHash("sha256").update(data).digest("hex") };
}
function manager(h: ReturnType<typeof host>, retryMs = 5, confirmRemove?: (file: { name: string; size: string }) => Promise<boolean>) {
  const emitted: FileUploadView[][] = [];
  const m = new FileUploadManager({ connect: async () => ({ client: h.client, hostIdentity: "host-a", check: () => {} }), emit: (v) => emitted.push(v), delays: { retryMs: () => retryMs, verifyPollMs: 5 }, ...(confirmRemove ? { confirmRemove } : {}) });
  return { m, emitted };
}
const settled = async (m: FileUploadManager, id: string) => {
  await vi.waitFor(() => expect(["ready", "failed"]).toContain(m.list().find((v) => v.id === id)?.state), { timeout: 5000 });
  return m.list().find((v) => v.id === id)!;
};

describe("plain file uploads (main)", () => {
  it("admits the last slot once across simultaneous adds and keeps outbox files available for retries", async () => {
    const h = host();
    const { m } = manager(h);
    const { p } = await file("small.txt", 16);
    const first = await m.add("local", "s1", Array(7).fill(p));
    await Promise.all(first.map(f => settled(m, f.id)));
    const last = (await Promise.all([m.add("local", "s1", [p]), m.add("local", "s1", [p])])).flat();
    expect(last.filter(f => f.errorCode === "tooMany")).toHaveLength(1);
    const admitted = last.find(f => !f.errorCode)!;
    expect((await settled(m, admitted.id)).state).toBe("ready");
    expect(m.list()).toHaveLength(8);
    expect(h.creates).toHaveLength(8);
    await m.discard(admitted.id);
    const pair = await m.add("local", "s1", [p, p]);
    expect(pair.map(f => f.errorCode)).toEqual([null, "tooMany"]);
    await settled(m, pair[0]!.id);
    const other = await m.add("local", "s2", [p]);
    expect((await settled(m, other[0]!.id)).state).toBe("ready");
    const ids = first.map(f => f.id);
    m.moveToOutbox("local", "s2", ids);
    expect(m.list().filter(v => v.sessionId === "s1")).toHaveLength(8);
    m.moveToOutbox("local", "s1", ids);
    expect(m.list().filter(v => v.sessionId === "s1")).toHaveLength(1);
    const next = await m.add("local", "s1", [p]);
    expect((await settled(m, next[0]!.id)).state).toBe("ready");
    expect(m.forSubmit("host-a", "s1", ids, () => "host-a")).toHaveLength(7);
  });

  it("main/daemon spells the capability names and the per-message limit as the client does", async () => {
    const daemon = await fs.readFile(path.join(__dirname, "../src/main/daemon.ts"), "utf8");
    for (const [name, value] of Object.entries({ FILE_TRANSFER_BINARY, SESSION_FILE_ATTACHMENTS, ARTIFACT_BINARY_DOWNLOAD, FILE_ATTACHMENTS_PER_MESSAGE })) {
      expect(daemon).toContain(`const ${name} = ${JSON.stringify(value)};`);
    }
  });

  it("hashes, puts every block with its SHA, commits and is ready to send", async () => {
    const h = host();
    const { m, emitted } = manager(h);
    const f = await file("report.pdf", 3 * MiB + 17);
    const [v] = await m.add("local", "s1", [f.p]);
    const done = await settled(m, v!.id);
    expect(done).toMatchObject({ state: "ready", fileId: "file-tr-1", confirmedBytes: f.data.length, mime: "application/pdf", name: "report.pdf" });
    expect(h.puts).toEqual([0, 1, 2, 3]);
    expect(h.transfers.get("tr-1")!.sha).toBe(f.sha);
    expect(emitted.some((list) => list.some((x) => x.state === "uploading" && x.confirmedBytes > 0 && x.confirmedBytes < f.data.length))).toBe(true);
    expect(m.forSubmit("host-a", "s1", [v!.id], () => "host-a")).toEqual([{ fileId: "file-tr-1" }]);
    expect(() => m.forSubmit("host-a", "other", [v!.id], () => "host-a")).toThrow("not_ready");
    m.sent([v!.id]);
    expect(m.list()).toEqual([]);
  });

  it("a drop resumes from what the host confirmed; no block is put twice", async () => {
    const h = host({ dropPut: [2] });
    const { m } = manager(h);
    const f = await file("data.zip", 5 * MiB);
    const [v] = await m.add("local", "s1", [f.p]);
    expect(await settled(m, v!.id)).toMatchObject({ state: "ready" });
    expect(h.creates).toHaveLength(1);
    expect(h.puts).toEqual([0, 1, 2, 3, 4]);
  });

  it("a transfer the host dropped starts again as a new transfer of the same bytes", async () => {
    const h = host({ dropPut: [1], expireAfterDrop: true });
    const { m } = manager(h);
    const f = await file("data.zip", 3 * MiB);
    const [v] = await m.add("local", "s1", [f.p]);
    expect(await settled(m, v!.id)).toMatchObject({ state: "ready", fileId: "file-tr-2" });
    expect(h.creates).toHaveLength(2);
    expect(new Set(h.creates).size).toBe(2);
    expect(h.transfers.get("tr-2")!.sha).toBe(f.sha);
  });

  it("waits through verifying; a rejected commit fails with the host's reason", async () => {
    const h = host({ verifying: 3 });
    const { m } = manager(h);
    const f = await file("a.bin", 10);
    const [v] = await m.add("local", "s1", [f.p]);
    expect(await settled(m, v!.id)).toMatchObject({ state: "ready" });
    const r = manager(host({ rejectCommit: true }));
    const [w] = await r.m.add("local", "s1", [f.p]);
    expect(await settled(r.m, w!.id)).toMatchObject({ state: "failed", errorCode: "file_sha_mismatch" });
  });

  it("zero bytes commit without blocks; over 1 GiB is refused before anything starts", async () => {
    const h = host();
    const { m } = manager(h);
    const empty = await file("empty.txt", 0);
    const [v] = await m.add("local", "s1", [empty.p]);
    expect(await settled(m, v!.id)).toMatchObject({ state: "ready" });
    expect(h.puts).toEqual([]);
    const big = path.join(dir, "big.iso");
    const handle = await fs.open(big, "w");
    await handle.truncate(1024 * MiB + 1); // sparse
    await handle.close();
    const [b] = await m.add("local", "s1", [big]);
    expect(b).toMatchObject({ state: "failed", errorCode: "tooLarge" });
    expect(h.creates).toHaveLength(1);
  });

  it("a file changed while sending fails as such; discard cancels the host transfer", async () => {
    const h = host({ dropPut: [0] });
    const { m } = manager(h, 300);
    const f = await file("live.log", 2 * MiB);
    const [v] = await m.add("local", "s1", [f.p]);
    // Changed while the upload waits to retry the dropped first block.
    await vi.waitFor(() => expect(m.list()[0]?.state).toBe("retrying"));
    await fs.appendFile(f.p, "more");
    expect(await settled(m, v!.id)).toMatchObject({ state: "failed", errorCode: "sourceChanged" });
    await m.discard(v!.id);
    expect(h.transfers.get("tr-1")!.state).toBe("canceled");
    expect(m.list()).toEqual([]);
  });

  it("removing asks natively about the host's record, then deletes that version with the confirmation", async () => {
    const sha = "c".repeat(64);
    let state = "available";
    const calls: { method: string; url: string; body?: unknown }[] = [];
    const client = { request: vi.fn(async (method: string, url: string, opts?: { body?: unknown }) => {
      calls.push({ method, url, ...(opts?.body ? { body: opts.body } : {}) });
      if (method === "DELETE") { state = "removed"; return {}; }
      return { fileId: "f-1", name: "plan.pdf", bytes: 2 * MiB, mime: "application/pdf", sha256: sha, createdAt: "2026-12-05T00:00:00Z", state };
    }) } as unknown as CutexClient;
    const asked: { name: string; size: string }[] = [];
    let answer = false;
    const m = new FileUploadManager({ connect: async () => ({ client, hostIdentity: "host-a", check: () => {} }), emit: () => {}, confirmRemove: async (f) => { asked.push(f); return answer; } });
    expect(await m.removeAttachment("local", "s1", "f-1")).toBe(false);
    expect(asked).toEqual([{ name: "plan.pdf", size: "2.1 MB" }]);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    answer = true;
    expect(await m.removeAttachment("local", "s1", "f-1")).toBe(true);
    const del = calls.find((c) => c.method === "DELETE")!;
    expect(del.url).toBe("/v2/sessions/s1/file-attachments/f-1");
    expect(del.body).toMatchObject({ sha256: sha, confirmation: "f-1", requestId: expect.any(String) });
    // Already removed: no second dialog, no second DELETE.
    expect(await m.removeAttachment("local", "s1", "f-1")).toBe(true);
    expect(asked).toHaveLength(2);
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
    // No dialog wired: never removes.
    state = "available";
    const silent = new FileUploadManager({ connect: async () => ({ client, hostIdentity: "host-a", check: () => {} }), emit: () => {} });
    expect(await silent.removeAttachment("local", "s1", "f-1")).toBe(false);
  });

  it("two uploads of one session at a time; the third waits", async () => {
    const h = host();
    const { m, emitted } = manager(h);
    const fs3 = await Promise.all(["a", "b", "c"].map((n) => file(`${n}.bin`, 2 * MiB)));
    const views = await m.add("local", "s1", fs3.map((f) => f.p));
    for (const v of views) await settled(m, v.id);
    const maxActive = Math.max(...emitted.map((list) => list.filter((x) => ["hashing", "uploading", "verifying", "retrying"].includes(x.state)).length));
    expect(maxActive).toBeLessThanOrEqual(2);
    expect(m.list().every((v) => v.state === "ready")).toBe(true);
  });
});
