import { afterEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BrowserOperation } from "@cutex-desktop/browser-protocol";
import type { FileInputTarget } from "@cutex-desktop/browser-cdp";
import { InAppProvider } from "../src/main/browser/provider";
import * as errorLog from "../src/main/errorLog";
import { TASK_FILES_CAPABILITY } from "../src/main/browser/taskFiles";
import { TASK_FILE_DEADLINE_CAPABILITY } from "../src/main/browser/relayTypes";
import { command, context, fixture, pendingOwnerGrant, registerRelayHooks, until } from "./browserInstall/relayFixture";

const transfers = vi.hoisted(() => ({ stage: vi.fn(), store: vi.fn(), preflight: vi.fn() }));
vi.mock("../src/main/browser/taskFileTransfer", async importActual => ({
  ...await importActual<typeof import("../src/main/browser/taskFileTransfer")>(),
  stageTaskFiles: transfers.stage, storeTaskDownload: transfers.store, preflightTaskFiles: transfers.preflight,
}));

registerRelayHooks();
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); });
const caps = ["browser-relay-v1", "browser-identities-v1", "file-transfer-binary-v1", TASK_FILES_CAPABILITY];
const file = { fileRef: "cutex:file/f-1", name: "plans.txt", bytes: 6, sha256: "a".repeat(64) };
const set = { kind: "tab.files", mode: "set", ref: "file-ref", files: [file] } satisfies BrowserOperation;
const input: FileInputTarget = { backendNodeId: 42, tag: "input", type: "file", name: "document", multiple: false,
  editable: false, formOwner: true, formHasSubmit: null, formTextFields: null, role: null };

async function granted(features = caps) {
  const f = fixture();
  f.connections.get("local")!.daemon.capabilities.mockResolvedValue({ featureList: features });
  await f.enable();
  const { guest, reserved } = await f.mount("owner-one", "http://localhost:26180/");
  const pending = await pendingOwnerGrant(f);
  await f.ipc({ op: "holdReady", tabKey: "owner-one", leaseId: pending.leaseId, held: true });
  await pending.grant;
  const pageGeneration = (await f.list())[0]!.pageGeneration;
  vi.spyOn(InAppProvider.prototype, "snapshot").mockResolvedValue({ pageGeneration, snapshotId: 1,
    url: "http://localhost:26180/", nodes: [{ ref: "file-ref", role: "button", name: "Choose files" }], truncated: false } as any);
  const deliver = vi.fn();
  const describe = vi.spyOn(InAppProvider.prototype, "fileInput").mockImplementation(async (_id, _ref, selection) => {
    if (selection) {
      if (!selection.verify(input)) throw Error("mismatched input");
      deliver(selection.paths);
    }
    return input;
  });
  transfers.stage.mockImplementation(async (_context, dir: string) => {
    await writeFile(join(dir, file.name), "report");
    return [join(dir, file.name)];
  });
  let seq = 0;
  const run = (operation: BrowserOperation, remainingMs = 30_000) => f.peer().options.execute(command(f.peer(), operation, {
    requestId: "task-" + ++seq, leaseId: pending.leaseId, remainingMs,
    target: { hostId: "local", deviceId: f.peer().options.deviceId, guestId: reserved.guestId },
  }), { ...context().value, deadline: Date.now() + remainingMs, remainingMs: () => remainingMs });
  await run({ kind: "tab.snapshot" });
  return { ...f, run, describe, deliver, guest, pending, pageGeneration };
}

describe("negotiated browser task files at the installed relay", () => {
  it.each(caps.slice(2))("does not advertise or select files without %s", async missing => {
    const f = await granted([...caps.filter(cap => cap !== missing), TASK_FILE_DEADLINE_CAPABILITY]);
    expect(f.peer().options.capabilities!()).not.toContain(TASK_FILES_CAPABILITY);
    expect(f.peer().options.capabilities!()).not.toContain(TASK_FILE_DEADLINE_CAPABILITY);
    await expect(f.run(set)).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(f.describe).not.toHaveBeenCalled();
    expect(transfers.stage).not.toHaveBeenCalled();
  });
  it("does not hold a file target or accept a long transfer on an older host", async () => {
    const f = await granted();
    expect(f.peer().options.capabilities!()).not.toContain(TASK_FILE_DEADLINE_CAPABILITY);
    await expect(f.run(set, 30_001)).rejects.toMatchObject({ code: "unsupported_operation" });
    expect(f.describe).not.toHaveBeenCalled();
    await f.run({ ...set, checkOnly: true });
    expect(f.describe.mock.calls[0]![3]?.fileReservation).toBeUndefined();
  });
  it.each([true, false])("binds exactly one reservation across owner consent and upload (allow=%s)", async allow => {
    const f = await granted([...caps, TASK_FILE_DEADLINE_CAPABILITY]);
    expect(f.peer().options.capabilities!()).toContain(TASK_FILE_DEADLINE_CAPABILITY);
    await expect(f.run({ ...set, checkOnly: true }, 30_001)).rejects.toMatchObject({ code: "invalid_request" });
    const pending = f.run(set, 225_000);
    void pending.catch(() => {});
    await vi.waitFor(() => expect(f.events.some(e => e.kind === "send-confirm")).toBe(true));
    const [card] = await f.ipc({ op: "sendConfirms" });
    const first = f.describe.mock.calls[0]![3];
    if (!first) throw Error("Missing file inspection options");
    expect(first.fileReservation).toBeDefined();
    expect(first.signal?.aborted).toBe(false);
    expect(first.deadline! - Date.now()).toBeGreaterThan(200_000);
    expect(transfers.stage).not.toHaveBeenCalled();
    if (allow) f.owner.emit("before-mouse-event", {}, { type: "mouseUp", button: "left" });
    await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow });
    if (allow) await expect(pending).resolves.toMatchObject({ selected: true });
    else await expect(pending).rejects.toMatchObject({ code: "approval_denied" });
    expect(f.deliver).toHaveBeenCalledTimes(allow ? 1 : 0);
    expect(first.signal?.aborted).toBe(true);
    for (const [, , , options] of f.describe.mock.calls) {
      if (!options) throw Error("File command lost its lifetime");
      expect(options.signal).toBe(first.signal);
      expect(options.deadline).toBe(first.deadline);
      expect(options.fileReservation).toBe(first.fileReservation);
    }
  });
  it("preflights without staging, rejects too many files and never exposes an unreturned ref", async () => {
    const f = await granted();
    expect(f.peer().options.capabilities!()).toContain(TASK_FILES_CAPABILITY);
    await expect(f.run({ ...set, files: [file], checkOnly: true })).resolves.toEqual({
      kind: "tab.files", mode: "set", count: 1, multiple: false, selected: false,
    });
    await expect(f.run({ ...set, ref: "foreign", files: [file] })).rejects.toMatchObject({ code: "stale_ref" });
    await expect(f.run({ ...set, files: [file, { ...file, fileRef: "cutex:file/f-2" }] })).rejects.toMatchObject({
      code: "invalid_request", detail: { reason: "single_file_only" },
    });
    expect(transfers.preflight).toHaveBeenCalledOnce();
    expect(transfers.stage).not.toHaveBeenCalled();
    expect(f.deliver).not.toHaveBeenCalled();
    expect(await f.ipc({ op: "sendConfirms" })).toEqual([]);
  });
  it.each([true, false])("requires a native owner decision before selection (allow=%s)", async allow => {
    const f = await granted();
    const selecting = f.run(set);
    void selecting.catch(() => {});
    await vi.waitFor(() => expect(f.events.some(event => event.kind === "send-confirm")).toBe(true));
    const [card] = await f.ipc({ op: "sendConfirms" });
    expect(card).toMatchObject({ action: "setFiles", files: ["plans.txt"], site: "http://localhost:26180" });
    expect(JSON.stringify(card)).not.toContain(file.sha256);
    expect(transfers.stage).not.toHaveBeenCalled();
    expect(f.deliver).not.toHaveBeenCalled();
    await expect(f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true })).rejects.toMatchObject({ code: "permission_denied" });
    if (allow) f.owner.emit("before-mouse-event", {}, { type: "mouseUp", button: "left" });
    await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow });
    if (allow) {
      await expect(selecting).resolves.toMatchObject({ selected: true, count: 1 });
      expect(f.deliver).toHaveBeenCalledOnce();
      expect(transfers.stage.mock.calls[0]![0]).toMatchObject({ sessionId: "session-one", leaseId: f.pending.leaseId, requestId: "task-2" });
    } else {
      await expect(selecting).rejects.toMatchObject({ code: "approval_denied" });
      expect(f.deliver).not.toHaveBeenCalled();
      expect(transfers.stage).not.toHaveBeenCalled();
    }
  });
  it("rejects changing the main document while an approved file is being staged", async () => {
    const f = await granted();
    transfers.stage.mockImplementationOnce(async (_context, dir: string) => {
      f.guest.emit("did-start-navigation", { url: "http://localhost:26180/other", isSameDocument: false, isMainFrame: true });
      return [join(dir, file.name)];
    });
    const selecting = f.run(set);
    void selecting.catch(() => {});
    await vi.waitFor(() => expect(f.events.some(event => event.kind === "send-confirm")).toBe(true));
    const [card] = await f.ipc({ op: "sendConfirms" });
    f.owner.emit("before-mouse-event", {}, { type: "mouseUp", button: "left" });
    await f.ipc({ op: "sendConfirmAnswer", confirmId: card.confirmId, allow: true });
    await expect(selecting).rejects.toMatchObject({ code: "stale_ref" });
    expect(transfers.stage).toHaveBeenCalledOnce();
    expect(f.deliver).not.toHaveBeenCalled();
  });
  it("records an unmatched agent download without logging the page or file", async () => {
    const f = await granted();
    const log = vi.spyOn(errorLog, "logError").mockImplementation(() => {});
    vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
    const item = { getURL: () => "http://localhost:26180/private?id=123", getFilename: () => "secret.txt",
      setSaveDialogOptions: vi.fn(), setSavePath: vi.fn(), cancel: vi.fn() };
    const event = { preventDefault: vi.fn() };
    f.guest.session.emit("will-download", event, item, f.guest);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(item.cancel).toHaveBeenCalledOnce();
    expect(item.setSavePath).not.toHaveBeenCalled();
    expect(item.setSaveDialogOptions).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith({ source: "browser-download", method: "will-download", code: "unmatched_download",
      message: "Agent download cancelled because no matching response was observed" });
  });
  it("does not privately save a download overlapping an owner request started before the task input", async () => {
    const f = await granted();
    const session = f.guest.session;
    const request = session.webRequest.onBeforeRequest.mock.calls.at(-1)![1] as (d: unknown, done: (value: unknown) => void) => void;
    const url = "http://localhost:26180/report";
    const details = { webContentsId: f.guest.id, url, resourceType: "other", method: "GET" };
    const agent = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(false);
    request({ ...details, id: 40 }, () => {});
    const item = { getURL: () => url, getFilename: () => "report.txt", getMimeType: () => "text/plain",
      setSavePath: vi.fn(), setSaveDialogOptions: vi.fn(), cancel: vi.fn() };
    const event = { preventDefault: vi.fn() };
    vi.spyOn(InAppProvider.prototype, "describeCommit").mockResolvedValue(input);
    vi.spyOn(InAppProvider.prototype, "action").mockImplementation(async (_guest, _action, options) => {
      options?.onInput?.();
      agent.mockReturnValue(true);
      request({ ...details, id: 41 }, () => {});
      session.headers?.({ ...details, id: 41, statusCode: 200 }, () => {});
      session.emit("will-download", event, item, f.guest);
      return { pageGeneration: f.pageGeneration, status: "dispatched" };
    });
    await f.run({ kind: "tab.act", action: { kind: "click", ref: "file-ref" } });
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(item.setSavePath).not.toHaveBeenCalled();
    expect(transfers.store).not.toHaveBeenCalled();
  });
  it.each(["click", "navigate"])("uses a private path after %s and leaves the owner's dialog unchanged", async trigger => {
    const f = await granted();
    const item = Object.assign(new EventEmitter(), { getURL: () => "http://localhost:26180/report", getFilename: () => "report.txt",
      getMimeType: () => "text/plain", getReceivedBytes: () => 6, getTotalBytes: () => 6, setSaveDialogOptions: vi.fn(),
      setSavePath: vi.fn(), cancel: vi.fn() });
    const event = { preventDefault: vi.fn() };
    const requested = () => {
      const session = f.guest.session;
      const before = session.webRequest.onBeforeRequest.mock.calls.at(-1)![1] as (d: unknown, done: (value: unknown) => void) => void;
      const details = { id: 42, webContentsId: f.guest.id, url: item.getURL(), resourceType: "other",
        initiatorOrigin: "http://localhost:26180", method: "GET" };
      const done = vi.fn();
      before(details, done);
      expect(done).toHaveBeenCalledWith({ cancel: false });
      session.headers?.({ ...details, statusCode: 200 }, () => {});
    };
    const agent = vi.spyOn(InAppProvider.prototype, "agentInput").mockReturnValue(true);
    transfers.store.mockResolvedValue({ ...file, name: "report.txt" });
    vi.spyOn(InAppProvider.prototype, "describeCommit").mockResolvedValue(input);
    vi.spyOn(InAppProvider.prototype, "action").mockImplementation(async (_guest, _action, options) => {
      options?.onInput?.();
      requested();
      f.guest.session.emit("will-download", event, item, f.guest);
      return { pageGeneration: f.pageGeneration, status: "dispatched" };
    });
    if (trigger === "click") await f.run({ kind: "tab.act", action: { kind: "click", ref: "file-ref" } });
    else {
      const navigate = vi.spyOn(InAppProvider.prototype, "navigate").mockImplementation(async (_guest, url, options) => {
        options?.onInput?.();
        f.guest.emit("did-start-navigation", { url, isSameDocument: false, isMainFrame: true });
        requested();
        f.guest.session.emit("will-download", event, item, f.guest);
        throw Object.assign(new Error("ERR_ABORTED"), { code: "outcome_unknown" });
      });
      await expect(f.run({ kind: "tab.navigate", url: "https://downloads.example/report.txt" }))
        .rejects.toMatchObject({ code: "outcome_unknown" });
      expect(navigate).toHaveBeenCalledOnce();
    }
    expect(item.setSavePath).toHaveBeenCalledOnce();
    expect(item.setSaveDialogOptions).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    item.emit("done", {}, "completed");
    await until(() => !!transfers.store.mock.calls.length);
    const rows = await f.run({ kind: "tab.files", mode: "downloads" });
    expect(rows).toMatchObject({ downloads: [{ state: "completed", receivedBytes: 6, file: { fileRef: file.fileRef } }] });
    expect(JSON.stringify(rows)).not.toContain(".part");
    agent.mockReturnValue(false);
    f.guest.emit("before-mouse-event", {}, { type: "mouseDown" });
    f.guest.session.emit("will-download", event, item, f.guest);
    expect(item.setSavePath).toHaveBeenCalledOnce();
    expect(item.setSaveDialogOptions).toHaveBeenCalledOnce();
  });
});
