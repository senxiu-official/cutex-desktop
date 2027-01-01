import { EventEmitter } from "node:events";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { DownloadItem } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserTaskDownload, BrowserTaskFileOperation } from "@cutex-desktop/browser-protocol";
import { BrowserTaskFiles, type TaskFileBinding } from "../src/main/browser/taskFiles";
import { BrowserRelayLedger } from "../src/main/browser/ledger";
import { BrowserRelayError, parseRelayMessage, validateRelayResult, type RelayCommand } from "../src/main/browser/relayTypes";
import type { storeTaskDownload } from "../src/main/browser/taskFileTransfer";

const source = { fileRef: "cutex:file/item", name: "report.csv", bytes: 6, sha256: "a".repeat(64) };
const list = { kind: "tab.files", mode: "downloads" } as const;
const cancel = (downloadId: string) => ({ kind: "tab.files", mode: "cancelDownload", downloadId } as const);
const generation = "aaaa1111-bbbb-4bbb-8ccc-000000000000";
const device = { deviceId: "device", providerId: "browser", connectionGeneration: generation } as const;
const relay = { ...device, hostId: "host", executor: "inApp" as const };
const command = (operation: BrowserTaskFileOperation): RelayCommand => ({
  ...device, version: 1, kind: "command", requestId: "request", dispatchSeq: 1, remainingMs: 1000, cutexSessionId: "session",
  turnId: "turn", target: { hostId: "host", deviceId: "device", guestId: "guest" }, leaseId: "lease", title: "Files", purpose: "agent", operation,
});

describe("task file command and response binding", () => {
  const set = { kind: "tab.files", mode: "set", ref: "ref", files: [source] } satisfies BrowserTaskFileOperation;
  const success = { kind: "tab.files", mode: "set", multiple: true, count: 1, selected: true } as const;
  const downloadId = "1".repeat(32);
  const completed = { downloadId, state: "completed", name: source.name, receivedBytes: source.bytes, file: source } as const;
  it("allows 225 seconds only for a real file selection and never extends a replay", () => {
    let now = 0;
    const ledger = new BrowserRelayLedger(generation, () => now);
    const request = { ...command(set), remainingMs: 225_000 };
    expect(parseRelayMessage(request, relay)).toEqual(request);
    const { entry } = ledger.accept(request);
    now = 60_000;
    expect(ledger.accept(request)).toMatchObject({ duplicate: true });
    expect(ledger.remaining(entry)).toBe(165_000);
    for (const invalid of [
      { ...request, remainingMs: 225_001 }, { ...request, remainingMs: 30_001.5 },
      ...[list, cancel(downloadId), { ...set, checkOnly: true }].map(op => ({ ...command(op), remainingMs: 30_001 })),
      { ...request, operation: { kind: "tab.snapshot" as const }, remainingMs: 30_001 },
    ]) {
      expect(() => parseRelayMessage(invalid, relay)).toThrow();
      expect(() => ledger.accept(invalid)).toThrowError(expect.objectContaining({ code: "invalid_request" }));
    }
  });
  it("rejects duplicate references with different metadata and excessive totals", () => {
    const input = command(set);
    expect(parseRelayMessage(input, relay)).toEqual(input);
    for (const extra of [{ ...source, name: "other.bin" }, { ...source, fileRef: "cutex:file/big", bytes: 2 ** 30 }]) {
      expect(() => parseRelayMessage(command({ ...set, files: [source, extra] }), relay)).toThrow();
    }
    expect(() => parseRelayMessage({ ...input, purpose: "owner-turn-shot" }, relay)).toThrow();
    expect(() => parseRelayMessage({ ...input, leaseId: undefined }, relay)).toThrow();
  });
  it("checks portable selection names after validating the command envelope", () => {
    for (const name of ["résumé.pdf", "项目 计划.txt", "COM10.txt", ".gitignore", "a".repeat(200), "界".repeat(85)]) {
      const frame = command({ ...set, files: [{ ...source, name }] });
      expect(parseRelayMessage(frame, relay)).toEqual(frame);
    }
    for (const name of ["\u3000report.txt", "report.txt\u00a0", "\ufeffreport.txt", "report.", "report?.txt",
      "report\u202e.txt", "NUL .txt", "conout$.txt", "LPT².txt", "a".repeat(201), "界".repeat(85) + "a"]) {
      const frame = command({ ...set, files: [{ ...source, name }] });
      expect(parseRelayMessage(frame, relay)).toMatchObject({ kind: "rejected-command", command: frame,
        error: { code: "invalid_request" } });
      expect(() => parseRelayMessage({ ...frame, target: { ...frame.target, hostId: "another" } }, relay)).toThrow();
      expect(() => parseRelayMessage({ ...frame, leaseId: undefined }, relay)).toThrow();
    }
  });
  it("requires the exact mode, selection count and check-only status", () => {
    expect(validateRelayResult(success, command(set))).toEqual(success);
    expect(() => validateRelayResult({ ...success, count: 2 }, command(set))).toThrow();
    expect(() => validateRelayResult(success, command({ ...set, checkOnly: true }))).toThrow();
    expect(() => validateRelayResult(success, command(list))).toThrow();
  });
  it("verifies completion metadata and terminal cancellation", () => {
    const result = { ...cancel(downloadId), downloads: [completed] };
    const valid = { kind: result.kind, mode: result.mode, downloads: result.downloads };
    expect(validateRelayResult(valid, command(cancel(downloadId)))).toEqual(valid);
    for (const rows of [[], [completed, completed], [{ ...completed, receivedBytes: 3 }], [{ ...completed, name: "other" }],
      [{ ...completed, downloadId: "2".repeat(32) }], [{ downloadId, name: "pending", receivedBytes: 0, state: "pending" as const }],
    ]) expect(() => validateRelayResult({ ...valid, downloads: rows }, command(cancel(downloadId)))).toThrow();
  });
});

const makeItem = (total = 6) => Object.assign(new EventEmitter(), {
  getMimeType: () => "text/csv", getReceivedBytes: vi.fn(() => 3), getTotalBytes: () => total,
  setSavePath: vi.fn<(path: string) => void>(), cancel: vi.fn(),
});
const binding = (): TaskFileBinding => ({ leaseId: "lease", requestId: "request", guestId: "guest", sessionId: "session",
  client: {} as TaskFileBinding["client"], check: vi.fn() });

describe("file selection staging capacity", () => {
  let parent: string;
  const scopes: BrowserTaskFiles[] = [];
  const limits = { lease: 10, desktop: 14, batchMinimum: 2 };
  const signal = new AbortController().signal;
  const full = { code: "busy", detail: { reason: "task_staging_capacity" } };
  const retain = async (folder: string, _signal: AbortSignal, dispatch: () => void) => {
    await writeFile(join(folder, "report.csv"), "report");
    dispatch();
    return folder;
  };
  function lease() {
    const scope = new BrowserTaskFiles(parent, undefined, limits);
    scopes.push(scope);
    return scope;
  }
  beforeEach(async () => { parent = await mkdtemp(join(tmpdir(), "browser-selection-")); });
  afterEach(async () => {
    for (const scope of scopes.splice(0)) scope.revoke();
    await rm(parent, { recursive: true, force: true, maxRetries: 4 });
  });

  it("charges completed and empty selections to the lease and retains dispatched files", async () => {
    const scope = lease();
    const folder = await scope.select(signal, 8, retain);
    await scope.select(signal, 0, async (_folder, _signal, dispatch) => dispatch());
    const refused = vi.fn();
    await expect(scope.select(signal, 1, refused)).rejects.toMatchObject(full);
    expect(refused).not.toHaveBeenCalled();
    expect(await readdir(folder)).toEqual(["report.csv"]);
  });

  it("shares the desktop limit and releases it once the revoked lease is cleaned", async () => {
    const first = lease(), second = lease();
    await first.select(signal, 8, retain);
    await second.select(signal, 6, retain);
    const refused = vi.fn();
    await expect(second.select(signal, 2, refused)).rejects.toMatchObject(full);
    expect(refused).not.toHaveBeenCalled();
    first.revoke();
    await vi.waitFor(() => expect(second.select(signal, 4, async () => {})).resolves.toBeUndefined());
  });

  it("returns a reservation after a selection fails before dispatch", async () => {
    const scope = lease();
    let folder = "";
    await expect(scope.select(signal, 10, async path => {
      folder = path;
      await writeFile(join(path, "report.csv"), "report");
      throw new BrowserRelayError("cancelled");
    })).rejects.toMatchObject({ code: "cancelled" });
    await expect(readdir(folder)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(scope.select(signal, 10, retain)).resolves.toEqual(expect.any(String));
  });

  it("keeps a revoked writer charged until it exits and its directory is removed", async () => {
    const first = lease(), second = lease();
    let finish!: () => void, ready!: (folder: string) => void;
    const entered = new Promise<string>(resolve => { ready = resolve; });
    const writing = new Promise<void>(resolve => { finish = resolve; });
    const selection = first.select(signal, 10, async folder => {
      ready(folder);
      await writing;
    });
    const folder = await entered;
    try {
      first.revoke();
      await expect(second.select(signal, 6, retain)).rejects.toMatchObject(full);
      expect(await readdir(folder)).toEqual([]);
    } finally { finish(); }
    await selection;
    await expect(readdir(folder)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(second.select(signal, 6, retain)).resolves.toEqual(expect.any(String));
  });
});

describe("download lifetime and ownership", () => {
  let parent: string, files: BrowserTaskFiles;
  const store = vi.fn<typeof storeTaskDownload>();
  beforeEach(async () => {
    store.mockReset().mockResolvedValue(source);
    parent = await mkdtemp(join(tmpdir(), "browser-download-"));
    files = new BrowserTaskFiles(parent, store);
  });
  afterEach(async () => {
    files.revoke();
    await rm(parent, { recursive: true, force: true, maxRetries: 4 });
  });
  function rows(scope = files): BrowserTaskDownload[] {
    const result = scope.downloads(list);
    if (result.mode !== "downloads") throw Error("expected list");
    return result.downloads;
  }
  const accept = (item: ReturnType<typeof makeItem>, name = "report.csv") => files.accept(item as unknown as DownloadItem, name);
  it("admits one file per dispatched command and never exposes a path or a different lease's record", async () => {
    const ctx = binding();
    const onInput = await files.prepareDownload(ctx);
    const a = makeItem(), b = makeItem();
    expect(accept(a)).toBe(false);
    onInput();
    expect(accept(a)).toBe(true);
    onInput();
    expect(accept(b)).toBe(false);
    (await files.prepareDownload(binding()))();
    expect(accept(b)).toBe(true);
    const paths = [a, b].map(item => item.setSavePath.mock.calls[0]![0]);
    expect(paths[0]).not.toBe(paths[1]);
    const [first, second] = rows();
    expect(first!.downloadId).not.toBe(second!.downloadId);
    expect(basename(paths[0]!)).toBe(first!.downloadId + ".part");
    const other = new BrowserTaskFiles(parent, store);
    expect(rows(other)).toEqual([]);
    expect(() => other.downloads(cancel(first!.downloadId))).toThrow("invalid_request");
    other.revoke();
    await writeFile(paths[0]!, "report");
    a.emit("updated");
    expect(rows()[0]).toMatchObject({ receivedBytes: 3, state: "pending" });
    a.emit("done", {}, "completed");
    await vi.waitFor(() => expect(rows()[0]).toMatchObject({ file: source, name: source.name, receivedBytes: 6 }));
    expect(store).toHaveBeenCalledOnce();
    expect(store.mock.calls[0]![0].requestId).toBe(ctx.requestId);
    expect(JSON.stringify(rows())).not.toContain(".part");
    files.downloads(cancel(first!.downloadId));
    expect(rows()[0]!.state).toBe("completed");
    files.downloads(cancel(second!.downloadId));
    expect(rows()[1]!.state).toBe("cancelled");
    expect(b.cancel).toHaveBeenCalledOnce();
    b.emit("done", {}, "completed");
    expect(store).toHaveBeenCalledOnce();
  });
  it("expires the input and checks access again even when the download arrives late", async () => {
    const ctx = binding();
    (await files.prepareDownload(ctx))();
    vi.useFakeTimers();
    try { files.finishInput(ctx); vi.advanceTimersByTime(151); }
    finally { vi.useRealTimers(); }
    expect(accept(makeItem())).toBe(false);
    (await files.prepareDownload(ctx))();
    ctx.check = () => { throw new BrowserRelayError("permission_denied"); };
    expect(accept(makeItem())).toBe(false);
    expect(rows()).toEqual([]);
  });
  it("binds delayed headers to a single observed request and consumes the grant", async () => {
    const ctx = binding();
    const url = "https://example.test/report";
    const item = Object.assign(makeItem(), { getURL: () => url });
    (await files.prepareDownload(ctx))();
    files.observeRequest("web-1", url, "start", true);
    vi.useFakeTimers();
    try {
      files.finishInput(ctx);
      vi.advanceTimersByTime(550);
      expect(accept(makeItem())).toBe(false);
      files.observeRequest("web-2", url, "response", false);
      expect(files.responseFor(url)).toBeUndefined();
      files.observeRequest("web-1", url, "response", false);
      expect(files.responseFor(url + "?another")).toBeUndefined();
      expect(files.responseFor(url)).toBe(ctx);
      expect(files.accept(item as unknown as DownloadItem, "report.csv", ctx)).toBe(true);
      expect(files.responseFor(url)).toBeUndefined();
      expect(files.accept(item as unknown as DownloadItem, "report.csv", ctx)).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it.each(["owner", "ambiguous", "expired", "revoked"])("drops the delayed download grant for %s", async mode => {
    const ctx = binding();
    const url = "https://example.test/report";
    (await files.prepareDownload(ctx))();
    vi.useFakeTimers();
    try {
      files.observeRequest("r1", url, "start", mode !== "owner");
      if (mode === "ambiguous") files.observeRequest("r2", url, "start", false);
      if (mode === "expired") vi.advanceTimersByTime(30_001);
      if (mode === "revoked") files.revoke();
      files.observeRequest("r1", url, "response", false);
      expect(files.responseFor(url)).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
  it("keeps a URL ambiguous across early owner starts, completed requests and a later input", async () => {
    const url = "https://example.test/report";
    const first = await files.prepareDownload(binding());
    const later = binding();
    const next = await files.prepareDownload(later);
    vi.useFakeTimers();
    try {
      files.observeRequest("owner", url, "start", false);
      first();
      files.observeRequest("first-click", url, "start", true);
      files.endRequest("owner");
      files.endRequest("first-click");
      next();
      files.observeRequest("later-click", url, "start", true);
      files.observeRequest("later-click", url, "response", false);
      expect(files.responseFor(url)).toBeUndefined();
      const unrelated = url + "?other";
      files.observeRequest("other", unrelated, "start", true);
      files.observeRequest("other", unrelated, "response", false);
      expect(files.responseFor(unrelated)).toBe(later);
      vi.advanceTimersByTime(30_001);
      files.observeRequest("new-window", url, "start", true);
      files.observeRequest("new-window", url, "response", false);
      expect(files.responseFor(url)).toBe(later);
    } finally { vi.useRealTimers(); }
  });
  it("does not assign an owner request to a later input when it redirects", async () => {
    const url = "https://example.test/report";
    files.observeRequest("owner", url, "start", false);
    (await files.prepareDownload(binding()))();
    files.observeRequest("owner", url + "/download", "start", true);
    files.observeRequest("owner", url + "/download", "response", false);
    expect(files.responseFor(url + "/download")).toBeUndefined();
  });
  it("does not match a private download when observation capacity is exhausted", async () => {
    const ctx = binding(), url = "https://example.test/report";
    const start = await files.prepareDownload(ctx);
    vi.useFakeTimers();
    try {
      start();
      files.observeRequest("click", url, "start", true);
      for (let i = 0; i < 32; i++) files.observeRequest(`owner-${i}`, `${url}/${i}`, "start", false);
      files.observeRequest("click", url, "response", false);
      expect(files.responseFor(url)).toBeUndefined();
      vi.advanceTimersByTime(30_001);
      files.observeRequest("later", url, "start", true);
      files.observeRequest("later", url, "response", false);
      expect(files.responseFor(url)).toBe(ctx);
    } finally { vi.useRealTimers(); }
  });
  it("strictly bounds active and recent entries and never replaces a live one", async () => {
    for (let i = 0; i < 32; i++) { (await files.prepareDownload(binding()))(); expect(accept(makeItem())).toBe(true); }
    const [a, b] = rows();
    (await files.prepareDownload(binding()))();
    expect(accept(makeItem())).toBe(false);
    files.downloads(cancel(b!.downloadId));
    (await files.prepareDownload(binding()))();
    expect(accept(makeItem())).toBe(true);
    expect(rows()).toHaveLength(32);
    expect(rows()[0]).toEqual(a);
    expect(rows()).not.toContainEqual(expect.objectContaining({ downloadId: b!.downloadId }));
  });
  it.each(["oversize", "growing", "revoked", "interrupted", "storage"])("stops %s before publishing a reference", async mode => {
    const ctx = binding();
    (await files.prepareDownload(ctx))();
    const item = makeItem(mode === "oversize" ? 2 ** 30 + 1 : 0);
    if (mode === "storage") item.setSavePath.mockImplementation(() => { throw Error("private path"); });
    expect(accept(item, "NUL.txt")).toBe(!["oversize", "storage"].includes(mode));
    if (mode === "growing") item.getReceivedBytes.mockReturnValue(2 ** 30 + 5);
    if (mode === "revoked") ctx.check = () => { throw new BrowserRelayError("lease_revoked"); };
    item.emit("updated");
    item.emit("done", {}, "interrupted");
    const view = rows()[0]!;
    expect(view).toMatchObject({ name: "_NUL.txt", state: "failed",
      reason: mode === "storage" ? "storage_unavailable" : mode === "revoked" ? "lease_revoked" : mode === "interrupted" ? "interrupted" : "too_large" });
    expect(view).not.toHaveProperty("file");
    expect(store).not.toHaveBeenCalled();
  });
  it.each(["cancel", "revoke", "failure", "commit"])("handles %s while the host is storing bytes", async mode => {
    const item = makeItem();
    (await files.prepareDownload(binding()))();
    expect(accept(item, "unconfirmed.csv")).toBe(true);
    let finish!: () => void;
    store.mockImplementationOnce(() => new Promise((resolve, reject) => {
      finish = () => mode === "failure" ? reject(Error("private reason")) : resolve(source);
    }));
    item.emit("done", {}, "completed");
    const [ctx] = store.mock.calls[0]!;
    const view = rows()[0]!;
    expect(view.state).toBe("transferring");
    if (mode === "cancel") files.downloads(cancel(view.downloadId));
    if (mode === "revoke") files.revoke();
    expect(ctx.signal.aborted).toBe(mode === "cancel" || mode === "revoke");
    finish();
    await new Promise(resolve => setTimeout(resolve, 0));
    if (mode === "revoke") {
      expect(() => files.downloads(list)).toThrow("lease_revoked");
      await vi.waitFor(async () => expect(await readdir(parent)).toEqual([]));
    } else if (mode === "commit") expect(rows()[0]).toMatchObject({ name: source.name, state: "completed", file: source });
    else {
      expect(rows()[0]!.state).toBe(mode === "cancel" ? "cancelled" : "failed");
      expect(rows()[0]).not.toHaveProperty("file");
      expect(JSON.stringify(rows())).not.toContain("private reason");
    }
  });
});
