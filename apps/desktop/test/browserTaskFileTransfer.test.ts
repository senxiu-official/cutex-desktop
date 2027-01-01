import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CutexApiError, type CutexClient } from "@cutex-desktop/cutex-client";
import { BrowserRelayError } from "../src/main/browser/relayTypes";
import { preflightTaskFiles, privateDirectory, stageTaskFiles, storeTaskDownload, type BrowserTaskSource, type TaskTransferContext } from "../src/main/browser/taskFileTransfer";

const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const artifact = `af-${"a".repeat(32)}`;
const downloadId = "d".repeat(32);
const binding = { requestId: "req-1", leaseId: "lease-1", guestId: "guest-1" };
const readHeaders = { "X-Cutex-Browser-Request-Id": "req-1", "X-Cutex-Browser-Lease-Id": "lease-1" };
function context(request = vi.fn(), fetchRaw = vi.fn()): TaskTransferContext {
  const client = { request, fetchRaw, url: (p: string) => p, headers: (h: object) => h } as unknown as CutexClient;
  return { ...binding, client, sessionId: "s1", signal: new AbortController().signal, check: vi.fn() };
}

let root: string;
beforeEach(async () => { root = await fs.mkdtemp(join(tmpdir(), "browser-task-")); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true, maxRetries: 5 }); });

async function expectPrivate(dir: string) {
  if (process.platform === "win32") {
    const exe = join(process.env.SystemRoot!, "System32", "icacls.exe");
    const { stdout } = await promisify(execFile)(exe, [dir], { windowsHide: true });
    expect(stdout).not.toContain("(I)");
    expect(stdout).toContain("(OI)(CI)(F)");
  } else {
    expect((await fs.stat(dir)).mode & 0o777).toBe(0o700);
  }
}

it("creates a private download directory once and preserves existing files on collision", async () => {
  const dir = join(root, "downloads");
  await privateDirectory(dir);
  await expectPrivate(dir);
  await fs.writeFile(join(dir, "existing.part"), "keep");
  await expect(privateDirectory(dir)).rejects.toMatchObject({ code: "service_unavailable" });
  expect(await fs.readFile(join(dir, "existing.part"), "utf8")).toBe("keep");
});

it("creates a private directory and checks availability even for empty artifact versions", async () => {
  const sha256 = digest(Buffer.alloc(0));
  const request = vi.fn().mockResolvedValue({ version: 2, offset: 0, totalBytes: 0, truncated: false, encoding: "utf8", content: "", sha256 });
  const [file] = await stageTaskFiles(context(request), root, [{ fileRef: `cutex:artifact/${artifact}@2`, name: "test.bin", bytes: 0, sha256 }]);
  await expectPrivate(dirname(file!));
  if (process.platform !== "win32") expect((await fs.stat(file!)).mode & 0o777).toBe(0o600);
  expect(request).toHaveBeenCalledWith("GET", pagePath, expect.objectContaining({ retryable: false, query: { offset: 0, maxBytes: 1 } }));
  expect((await fs.stat(file!)).size).toBe(0);
});

const MiB = 1024 * 1024;
const maxBytes = 1024 * MiB;
const pagePath = `/v2/artifact-store/${artifact}/versions/2/content`;
const filePath = "/v2/sessions/s1/file-attachments/f-1";
const data = Buffer.from("public bytes");
const source = (buf = data, fileRef = "cutex:file/f-1"): BrowserTaskSource => ({
  fileRef, name: "材料.bin", bytes: buf.length, sha256: digest(buf),
});
const version = source(data, `cutex:artifact/${artifact}@2`);
const page = { version: 2, offset: 0, totalBytes: data.length, truncated: false, encoding: "utf8", content: data.toString(), sha256: digest(data) };
const metadata = (buf = data) => ({ fileId: "f-1", name: "材料.bin", bytes: buf.length, sha256: digest(buf), state: "available" });
const lease = (buf = data) => ({ downloadId: "dl-1", bytes: buf.length, sha256: digest(buf), blockBytes: MiB, revision: "r1" });
function block(buf: Buffer, headers: Record<string, string> = {}) {
  return new Response(new Uint8Array(buf), { headers: {
    "content-length": String(buf.length), "x-cutex-chunk-sha256": digest(buf), ...headers,
  } });
}

describe("authorized task materials", () => {
  it.each([source(), version])("rejects duplicate references regardless of metadata before reading $fileRef", async first => {
    const ctx = context();
    for (const second of [{ ...first }, { ...first, name: "other.bin", bytes: 0, sha256: digest(Buffer.alloc(0)) }]) {
      const files = [first, second];
      await expect(preflightTaskFiles(ctx, files)).rejects.toMatchObject({ code: "invalid_request" });
      await expect(stageTaskFiles(ctx, root, files)).rejects.toMatchObject({ code: "invalid_request" });
    }
    expect(ctx.client.request).not.toHaveBeenCalled();
    expect(ctx.client.fetchRaw).not.toHaveBeenCalled();
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("keeps distinct versions of the same artifact selectable", async () => {
    await preflightTaskFiles(context(), [version, { ...version, fileRef: `cutex:artifact/${artifact}@3` }]);
  });

  it("preflights only the session metadata, with no lease, artifact probe or local file", async () => {
    const request = vi.fn().mockResolvedValue(metadata());
    const ctx = context(request);
    await preflightTaskFiles(ctx, [source(), version]);
    expect(request).toHaveBeenCalledExactlyOnceWith("GET", filePath, { headers: readHeaders, retryable: false, signal: expect.any(AbortSignal) });
    expect(ctx.client.fetchRaw).not.toHaveBeenCalled();
    expect(await fs.readdir(root)).toEqual([]);
    request.mockResolvedValue({ ...metadata(), state: "removed" });
    await expect(preflightTaskFiles(ctx, [source()])).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(preflightTaskFiles(ctx, [{ ...version, fileRef: `cutex:artifact/${artifact}@latest` }])).rejects.toMatchObject({ code: "invalid_request" });
  });

  it.each([{ leaseId: ".." }, { sessionId: "" }, { requestId: "r\r\nheader" }, { guestId: "../g" }])("checks all task identifiers (%j)", async patch => {
    const ctx = { ...context(), ...patch };
    await expect(preflightTaskFiles(ctx, [version])).rejects.toMatchObject({ code: "invalid_request" });
    await expect(stageTaskFiles(ctx, root, [source()])).rejects.toMatchObject({ code: "invalid_request" });
    await expect(storeTaskDownload(ctx, join(root, "dl"), source().name, "", downloadId)).rejects.toMatchObject({ code: "invalid_request" });
    expect(ctx.client.request).not.toHaveBeenCalled();
  });

  it("preserves order, names and a pre-existing sibling, with a session lease and pinned artifact pages only", async () => {
    const big = Buffer.alloc(MiB + 7, 42);
    const sibling = join(root, source().name);
    await fs.writeFile(sibling, "unrelated");
    const request = vi.fn().mockResolvedValueOnce(metadata(big)).mockResolvedValueOnce(lease(big))
      .mockResolvedValueOnce({ ...page, content: "public ", truncated: true })
      .mockResolvedValueOnce({ ...page, offset: 7, encoding: "base64", content: data.subarray(7).toString("base64") })
      .mockResolvedValueOnce(metadata(big));
    const fetchRaw = vi.fn().mockResolvedValueOnce(block(big.subarray(0, MiB), { etag: `"${digest(big)}"` }))
      .mockResolvedValueOnce(block(big.subarray(MiB)));
    const ctx = context(request, fetchRaw);
    const files = [source(big), { ...version }];
    const pending = stageTaskFiles(ctx, root, files);
    // Caller mutations cannot retarget already approved work.
    files[1]!.name = "../changed";
    ctx.sessionId = "s2";
    ctx.leaseId = "l2";
    ctx.requestId = "r2";
    const [first, second] = await pending;
    expect(first).not.toBe(second);
    for (const path of [first!, second!]) {
      expect(isAbsolute(path)).toBe(true);
      expect(basename(path)).toBe(version.name);
      expect(dirname(dirname(path))).toBe(root);
    }
    expect((await fs.readFile(first!)).equals(big)).toBe(true);
    expect(await fs.readFile(second!)).toEqual(data);
    expect(await fs.readFile(sibling, "utf8")).toBe("unrelated");
    expect(request.mock.calls.map(([method, path]) => [method, path])).toEqual([
      ["GET", filePath], ["POST", "/v2/file-downloads"], ["GET", pagePath], ["GET", pagePath], ["GET", filePath],
    ]);
    expect(request.mock.calls[1]![2].body.target).toEqual({ kind: "session-attachment", sessionId: "s1", fileId: "f-1" });
    for (const [, , options] of request.mock.calls) expect(options.headers).toEqual(readHeaders);
    for (const [, init] of fetchRaw.mock.calls) expect(init.headers).toEqual({ ...readHeaders, Accept: "application/octet-stream" });
    expect(request.mock.calls[3]![2].query).toEqual({ offset: 7, maxBytes: 5 });
    expect(fetchRaw.mock.calls.map(([url]) => url)).toEqual(["/v2/file-downloads/dl-1/chunks/0", "/v2/file-downloads/dl-1/chunks/1"]);
    expect(JSON.stringify(request.mock.calls)).not.toContain(root);
  });

  it("allows an empty session file only with a matching lease and no block GET", async () => {
    const empty = Buffer.alloc(0);
    const request = vi.fn().mockResolvedValueOnce(metadata(empty)).mockResolvedValueOnce(lease(empty)).mockResolvedValueOnce(metadata(empty));
    const ctx = context(request);
    const [file] = await stageTaskFiles(ctx, root, [source(empty)]);
    expect((await fs.stat(file!)).size).toBe(0);
    expect(ctx.client.fetchRaw).not.toHaveBeenCalled();
  });

  it.each([
    "../x", "C:\\file.bin", "https://example.test/", "cutex:file/../x", "cutex:file/x%2fy", "cutex:file/s2:f1",
    " cutex:file/f-1", "cutex:file/f-1\n", "cutex:file/.hidden", "cutex:file/f1?a=1", "cutex:artifact/af-abc@1",
    ...["", "@latest", "@0", "@01", "@-1", "@1.2", "@9007199254740992", "@2#x"].map(s => `cutex:artifact/${artifact}${s}`),
  ])("rejects an invalid reference before any I/O (%s)", async fileRef => {
    const ctx = context();
    await expect(stageTaskFiles(ctx, root, [source(), { ...version, fileRef }])).rejects.toMatchObject({ code: "invalid_request" });
    expect(ctx.client.request).not.toHaveBeenCalled();
    expect(await fs.readdir(root)).toEqual([]);
  });

  it.each(["", ".", "..", "..\\a", "a/b", "x\x00", "foo.", "a ", "NUL.pdf", "con .pdf", "COM¹", "conout$", "a:b", "f|x", "x*",
    "x".repeat(201), "汉".repeat(86), "📘".repeat(64), "\udc00"])("refuses unsafe names for both directions (%s)", async name => {
    const ctx = context();
    await expect(preflightTaskFiles(ctx, [{ ...version, name }])).rejects.toMatchObject({ code: "invalid_request" });
    await expect(stageTaskFiles(ctx, root, [{ ...version, name }])).rejects.toMatchObject({ code: "invalid_request" });
    await expect(storeTaskDownload(ctx, join(root, "a"), name, "", downloadId)).rejects.toMatchObject({ code: "invalid_request" });
    expect(ctx.client.request).not.toHaveBeenCalled();
  });

  it("preflights count, total size, integers, exact lower-case digests, root and session", async () => {
    const ctx = context();
    for (const files of [[], Array(9).fill(version),
      [{ ...version, bytes: NaN }], [{ ...version, bytes: -1 }], [{ ...version, bytes: 1.5 }],
      [{ ...version, sha256: "a".repeat(63) }], [{ ...version, sha256: version.sha256.toUpperCase() }]]) {
      await expect(stageTaskFiles(ctx, root, files)).rejects.toMatchObject({ code: "invalid_request" });
    }
    for (const files of [[{ ...version, bytes: maxBytes }, source()], [{ ...version, bytes: maxBytes + 1 }]]) {
      await expect(stageTaskFiles(ctx, root, files)).rejects.toMatchObject({ code: "message_too_large" });
    }
    await expect(stageTaskFiles(ctx, "relative", [version])).rejects.toMatchObject({ code: "invalid_request" });
    await expect(stageTaskFiles({ ...ctx, sessionId: ".." }, root, [source()])).rejects.toMatchObject({ code: "invalid_request" });
    expect(ctx.client.request).not.toHaveBeenCalled();
    expect(await fs.readdir(root)).toEqual([]);
  });

  it.each([
    { version: 3 }, { offset: 1 }, { sha256: "d".repeat(64) }, { totalBytes: 100 }, { externalChanged: true },
    { truncated: true }, { content: "", truncated: true }, { content: "changed data" }, { content: "extra content" }, { encoding: "unknown" },
    { encoding: "base64", content: data.toString("base64") + "!" },
  ])("rejects drift, no progress and corrupt artifact pages (%j)", async patch => {
    const ctx = context(vi.fn().mockResolvedValue({ ...page, ...patch }));
    await expect(stageTaskFiles(ctx, root, [version])).rejects.toBeInstanceOf(BrowserRelayError);
    expect(ctx.client.request).toHaveBeenCalledTimes(1);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it.each([
    [{ fileId: "f-2" }, {}], [{ state: "removed" }, {}], [{ state: "unavailable" }, {}], [{ bytes: 0 }, {}],
    [{ sessionId: "other" }, {}], [{ state: "pending" }, {}],
    [{ sha256: "a".repeat(64) }, {}], [{}, { bytes: 0 }], [{}, { sha256: "a".repeat(64) }], [{}, { blockBytes: 100 * MiB }],
  ])("rejects an unavailable or mismatched attachment or lease (%j %j)", async (meta, dl) => {
    const ctx = context(vi.fn().mockResolvedValueOnce({ ...metadata(), ...meta }).mockResolvedValueOnce({ ...lease(), ...dl }));
    await expect(stageTaskFiles(ctx, root, [source()])).rejects.toBeInstanceOf(BrowserRelayError);
    expect(ctx.client.fetchRaw).not.toHaveBeenCalled();
    expect(await fs.readdir(root)).toEqual([]);
  });

  it.each(["length", "sha", "etag", "substring", "short", "over", "whole", "removed"])("refuses a bad block or changed file (%s)", async fault => {
    const body = fault === "short" ? data.subarray(1) : fault === "over" ? Buffer.concat([data, data]) : fault === "whole" ? Buffer.alloc(data.length) : data;
    const response = block(body, {
      "content-length": String(fault === "length" ? 1 : data.length),
      "x-cutex-chunk-sha256": fault === "sha" ? "0".repeat(64) : digest(body),
      etag: fault === "etag" ? '"other"' : fault === "substring" ? '"r10"' : `"${digest(data)}"`,
    });
    const request = vi.fn().mockResolvedValueOnce(metadata()).mockResolvedValueOnce(lease())
      .mockResolvedValueOnce({ ...metadata(), state: fault === "removed" ? "removed" : "available" });
    const ctx = context(request, vi.fn().mockResolvedValueOnce(response));
    await expect(stageTaskFiles(ctx, root, [source()])).rejects.toBeInstanceOf(BrowserRelayError);
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("detects changes to a staged file while awaiting the final metadata recheck", async () => {
    const request = vi.fn().mockResolvedValueOnce(metadata()).mockResolvedValueOnce(lease()).mockImplementationOnce(async () => {
      const [dir] = await fs.readdir(root);
      await fs.writeFile(join(root, dir!, version.name), "different");
      return metadata();
    });
    const ctx = context(request, vi.fn(async () => block(data)));
    await expect(stageTaskFiles(ctx, root, [source()])).rejects.toMatchObject({ code: "invalid_result" });
    expect(await fs.readdir(root)).toEqual([]);
  });

  it("drops only our created files on a later failure and never forwards an exception", async () => {
    const sibling = join(root, "owner.txt");
    await fs.writeFile(sibling, "unrelated");
    let extra = "";
    const request = vi.fn().mockResolvedValueOnce(page).mockImplementationOnce(async () => {
      const dir = (await fs.readdir(root, { withFileTypes: true })).find(x => x.isDirectory())!;
      extra = join(root, dir.name, "extra");
      await fs.writeFile(extra, "preserve");
      throw new Error("secret bytes or path");
    });
    const error = await stageTaskFiles(context(request), root, [version, source()]).catch(e => e);
    expect(error).toMatchObject({ code: "service_unavailable", detail: { reason: "task_file_unavailable" } });
    expect(String(error) + JSON.stringify(error)).not.toContain("secret");
    expect(await fs.readFile(sibling, "utf8")).toBe("unrelated");
    expect(await fs.readFile(extra, "utf8")).toBe("preserve");
    expect(await fs.readdir(dirname(extra))).toEqual(["extra"]);
    expect(await fs.readdir(root)).toHaveLength(2);
  });

  it.each(["abort", "revoke"])("checks authorization after the response and cleans the staged batch (%s)", async mode => {
    const ac = new AbortController();
    let revoked = false;
    const ctx = context(vi.fn().mockResolvedValueOnce(metadata()).mockResolvedValueOnce(lease()), vi.fn(async () => {
      if (mode === "abort") ac.abort(new Error("sensitive")); else revoked = true;
      return block(data);
    }));
    ctx.signal = ac.signal;
    ctx.check = () => { if (revoked) throw new BrowserRelayError("identity_not_allowed", "sensitive"); };
    const error = await stageTaskFiles(ctx, root, [source()]).catch(e => e);
    expect(error.code).toBe(mode === "abort" ? "cancelled" : "identity_not_allowed");
    expect(error.message + JSON.stringify(error)).not.toContain("sensitive");
    expect(await fs.readdir(root)).toEqual([]);
  });
});

const transferPath = "/v2/file-transfers/t-1";
const receiving = (buf = data) => ({ transferId: "t-1", state: "receiving", bytes: buf.length, blockBytes: MiB, confirmedBytes: 0 });
const committed = (buf = data) => ({ ...receiving(buf), state: "committed", confirmedBytes: buf.length, attachment: metadata(buf) });
const put = () => new Response(null, { status: 204 });
async function download(buf = data) {
  const path = join(root, "private.part");
  await fs.writeFile(path, buf);
  return path;
}
function store(ctx: TaskTransferContext, path: string, id = downloadId) {
  return storeTaskDownload(ctx, path, version.name, "application/pdf", id);
}

describe("private Chromium download import", () => {
  it("hashes and sends bounded blocks, commits once and polls a pending result with the same client", async () => {
    const buf = Buffer.alloc(4 * MiB + 17, 47);
    buf[MiB] = 10;
    const path = await download(buf);
    const request = vi.fn().mockResolvedValueOnce(receiving(buf))
      .mockResolvedValueOnce({ ...receiving(buf), state: "verifying" }).mockResolvedValueOnce(committed(buf));
    const blocks: Buffer[] = [];
    const fetchRaw = vi.fn(async (_url: string, init: RequestInit) => {
      blocks.push(Buffer.from(init.body as Uint8Array));
      return put();
    });
    const ctx = context(request, fetchRaw);
    const pending = store(ctx, path);
    ctx.client = context().client;
    ctx.sessionId = "other";
    ctx.requestId = "different";
    const result = await pending;
    expect(result).toEqual(source(buf));
    expect(Buffer.concat(blocks).equals(buf)).toBe(true);
    expect(blocks.map(b => b.length)).toEqual([MiB, MiB, MiB, MiB, 17]);
    expect(request.mock.calls.map(([method, url]) => [method, url])).toEqual([
      ["POST", "/v2/file-transfers"], ["POST", transferPath + "/commit"], ["GET", transferPath],
    ]);
    const created = request.mock.calls[0]![2];
    expect(created.retryable).toBe(false);
    expect(created.body).toEqual({
      requestId: expect.stringMatching(/^[a-f\d-]{36}$/), target: { kind: "session-attachment", sessionId: "s1" },
      name: version.name, sha256: digest(buf), bytes: buf.length, mediaType: "application/pdf",
      browserImport: { ...binding, downloadId },
    });
    expect(created.body.requestId).not.toBe(binding.requestId);
    expect(JSON.stringify(request.mock.calls)).not.toContain("private.part");
    expect(request.mock.calls[1]![2]).toMatchObject({ body: {}, retryable: false });
    for (const [i, bytes] of blocks.entries()) {
      const [url, init] = fetchRaw.mock.calls[i]!;
      expect(url).toBe(transferPath + "/chunks/" + i);
      expect(init.headers).toEqual({ "Content-Type": "application/octet-stream", "Content-Length": String(bytes.length), "X-Cutex-Chunk-SHA256": digest(bytes) });
      expect(init.method).toBe("PUT");
    }
    expect((await fs.readFile(path)).equals(buf)).toBe(true);
  });

  it("commits an empty file with the empty digest, without a PUT or untrusted MIME", async () => {
    const empty = Buffer.alloc(0);
    const request = vi.fn().mockResolvedValueOnce(receiving(empty)).mockResolvedValueOnce(committed(empty));
    const ctx = context(request);
    await expect(storeTaskDownload(ctx, await download(empty), version.name, "text/plain\r\nsecret", downloadId)).resolves.toEqual(source(empty));
    expect(request.mock.calls[0]![2].body).toMatchObject({ sha256: digest(empty), mediaType: "application/octet-stream" });
    expect(ctx.client.fetchRaw).not.toHaveBeenCalled();
  });

  it("refuses an unknown commit without repeating or deleting it or leaking the source", async () => {
    const path = await download();
    const request = vi.fn().mockResolvedValueOnce(receiving()).mockRejectedValueOnce(new Error(path + " private failure"));
    const ctx = context(request, vi.fn(async () => put()));
    const error = await store(ctx, path).catch(e => e);
    expect(error).toMatchObject({ code: "outcome_unknown", detail: { reason: "task_commit_unknown" } });
    expect(String(error) + JSON.stringify(error)).not.toContain("private");
    expect(request).toHaveBeenCalledTimes(2);
    expect(ctx.client.fetchRaw).toHaveBeenCalledTimes(1);
    expect(await fs.readFile(path)).toEqual(data);
  });

  it.each([
    { fileId: "../x" }, { fileId: "s2:f1" }, { bytes: 1 }, { name: "../unsafe.pdf" }, { state: "removed" },
    { state: "unavailable" }, { sha256: "f".repeat(64) }, { sha256: "" },
  ])("validates the committed session attachment (%j)", async patch => {
    const request = vi.fn().mockResolvedValueOnce(receiving()).mockResolvedValueOnce({ ...committed(), attachment: { ...metadata(), ...patch } });
    await expect(store(context(request, vi.fn(async () => put())), await download())).rejects.toBeInstanceOf(BrowserRelayError);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([{ transferId: "other" }, { bytes: 1 }, { state: "rejected" }, { missing: [0] }, { attachment: null }])("refuses incomplete or wrong commit receipts (%j)", async patch => {
    const request = vi.fn().mockResolvedValueOnce(receiving()).mockResolvedValueOnce({ ...committed(), ...patch });
    await expect(store(context(request, vi.fn(async () => put())), await download())).rejects.toBeInstanceOf(BrowserRelayError);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("validates the source and download id before creating an upload", async () => {
    const ctx = context();
    const path = await download();
    for (const id of ["", "../bad", "a".repeat(31), "B".repeat(32)]) {
      await expect(store(ctx, path, id)).rejects.toMatchObject({ code: "invalid_request" });
    }
    for (const bad of [root, "relative"]) await expect(store(ctx, bad)).rejects.toMatchObject({ code: "invalid_request" });
    const link = join(root, "link");
    await fs.link(path, link);
    await expect(store(ctx, link)).rejects.toMatchObject({ code: "invalid_request" });
    expect(ctx.client.request).not.toHaveBeenCalled();
  });

  it("rejects an oversized sparse download before any transfer", async () => {
    const path = await download();
    await fs.truncate(path, maxBytes + 1);
    const ctx = context();
    await expect(store(ctx, path)).rejects.toMatchObject({ code: "message_too_large" });
    expect(ctx.client.request).not.toHaveBeenCalled();
    expect((await fs.stat(path)).size).toBe(maxBytes + 1);
  });

  it("rejects a source changed during PUT and cancels only the pending transfer", async () => {
    const path = await download();
    const request = vi.fn().mockResolvedValueOnce(receiving()).mockResolvedValueOnce({});
    const ctx = context(request, vi.fn(async () => {
      await fs.appendFile(path, "external write");
      return put();
    }));
    await expect(store(ctx, path)).rejects.toMatchObject({ code: "invalid_result" });
    expect(request.mock.calls.map(([method, url]) => [method, url])).toEqual([["POST", "/v2/file-transfers"], ["DELETE", transferPath]]);
    expect(await fs.readFile(path, "utf8")).toBe("public bytesexternal write");
  });

  it.each(["abort", "revoke", "after-commit"])("does not expose results after cancellation or revocation (%s)", async mode => {
    const path = await download();
    const ac = new AbortController();
    let revoked = false;
    const request = vi.fn().mockResolvedValueOnce(receiving()).mockImplementationOnce(async () => {
      revoked = true;
      return committed();
    });
    const ctx = context(request, vi.fn(async () => {
      if (mode === "abort") ac.abort(new Error("sensitive"));
      if (mode === "revoke") revoked = true;
      return put();
    }));
    ctx.check = () => { if (revoked) throw new Error("sensitive"); };
    ctx.signal = ac.signal;
    const error = await store(ctx, path).catch(e => e);
    expect(error.code).toBe(mode === "abort" ? "cancelled" : "lease_revoked");
    expect(String(error) + JSON.stringify(error)).not.toContain("sensitive");
    expect(request).toHaveBeenCalledTimes(mode === "after-commit" ? 2 : 1);
    expect(await fs.readFile(path)).toEqual(data);
  });

  it("bounds uploads across clients in one session, admits another session and removes an aborted waiter", async () => {
    const path = await download();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const held = vi.fn(async () => { await gate; return put(); });
    const task = (sessionId = "s1", fetch = vi.fn(async () => put())) => {
      const ctx = context(vi.fn().mockResolvedValueOnce(receiving()).mockResolvedValueOnce(committed()), fetch);
      return { ...ctx, sessionId };
    };
    const active = [store(task("s1", held), path), store(task("s1", held), path)];
    const ac = new AbortController();
    const cancelled = { ...task(), signal: ac.signal };
    const waiting = task();
    const abortable = store(cancelled, path);
    const next = store(waiting, path);
    try {
      await vi.waitFor(() => expect(held).toHaveBeenCalledTimes(2));
      ac.abort();
      await expect(abortable).rejects.toMatchObject({ code: "cancelled" });
      await expect(store(task("s2"), path)).resolves.toEqual(source());
      expect(cancelled.client.request).not.toHaveBeenCalled();
      expect(waiting.client.request).not.toHaveBeenCalled();
    } finally {
      release();
      await Promise.all([...active, next]);
    }
    expect(waiting.client.request).toHaveBeenCalledTimes(2);
  });

  it("retains only the fixed busy reason for a host upload limit", async () => {
    const request = vi.fn().mockRejectedValue(new CutexApiError(429, "server", "sensitive"));
    const error = await store(context(request), await download()).catch(e => e);
    expect(error).toMatchObject({ code: "busy", detail: { reason: "task_transfer_busy" } });
    expect(String(error) + JSON.stringify(error)).not.toContain("sensitive");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
