import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { DownloadItem } from "electron";
import { FILE_ATTACHMENT_MAX_BYTES } from "@cutex-desktop/cutex-client";
import type { BrowserTaskDownload, BrowserTaskFileOperation, BrowserTaskFileResult, TASK_DOWNLOAD_FAILURES } from "@cutex-desktop/browser-protocol";
import { BrowserRelayError } from "./relayTypes";
import { privateDirectory, storeTaskDownload, type TaskTransferContext } from "./taskFileTransfer";
import { beforeTaskFileAllocation, taskDownloadName } from "./taskFileStorage";

export const TASK_FILES_CAPABILITY = "browser-task-files-v1";
/** Defaults for negotiated agent operations only. Identity send consent always wins. */
export const TASK_FILE_DEFAULTS = Object.freeze({
  selectAuthorizedFiles: true,
  saveAgentDownloadsPrivately: true,
});

export type TaskFileBinding = Omit<TaskTransferContext, "signal">;
type Reason = typeof TASK_DOWNLOAD_FAILURES[number];
type Transfer = {
  view: BrowserTaskDownload;
  abort: AbortController;
  stop: (reason: Reason) => void;
};
const live = (row: Transfer) => row.view.state === "pending" || row.view.state === "transferring";
const requestKey = (url: string) => createHash("sha256").update(url.split("#", 1)[0]!).digest("hex");
const REQUEST_WINDOW_MS = 30_000;
const DOWNLOAD_RESPONSE_MS = 150;
const MAX_TRACKED_REQUESTS = 32;
const clean = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 4 }).then(() => true, () => false);
const STAGING_LIMITS = { lease: 2 * 1024 ** 3, desktop: 8 * 1024 ** 3, batchMinimum: 16 * 1024 ** 2 };
const desktopStaging = new Map<string, number>();
const failure = (e: unknown, fallback: Reason): Reason => {
  switch ((e as { code?: unknown })?.code) {
    case "identity_not_allowed": case "permission_denied": return "permission_denied";
    case "stale_connection": case "lease_revoked": case "owner_paused": case "stale_ref": return "lease_revoked";
    case "message_too_large": return "too_large";
    case "deadline_exceeded": return "deadline_exceeded";
    case "cancelled": return "cancelled";
    default: return fallback;
  }
};

/** One instance per active lease. The only paths it owns are its freshly created staging directories.
 * Completed downloads are session attachments on the originating host. No paths cross the relay. */
export class BrowserTaskFiles {
  private readonly rows = new Map<string, Transfer>();
  private readonly revoked = new AbortController();
  get revocationSignal(): AbortSignal { return this.revoked.signal; }
  private staging?: Promise<string>;
  private trigger?: TaskFileBinding;
  private readonly ambiguous = new Map<string, number>();
  private overflowUntil = -Infinity;
  // A request can start during the input but receive headers after its grace
  // period. Observe unrelated starts too, so overlapping URLs stay ambiguous.
  private readonly requests = new Map<string, {
    binding?: TaskFileBinding; key: string; deadline: number; response?: true;
  }>();
  private selecting = false;
  private reservedBytes = 0;
  private readonly parent: string;
  constructor(parent: string, private readonly store = storeTaskDownload, private readonly stagingLimits = STAGING_LIMITS) {
    this.parent = resolve(parent);
  }

  private releaseStaging(bytes: number): void {
    if (!bytes) return;
    this.reservedBytes -= bytes;
    const remaining = (desktopStaging.get(this.parent) ?? 0) - bytes;
    if (remaining > 0) desktopStaging.set(this.parent, remaining);
    else desktopStaging.delete(this.parent);
  }

  private async clearStaging(): Promise<void> {
    const root = await this.staging?.catch(() => undefined);
    if (root && await clean(root)) this.releaseStaging(this.reservedBytes);
  }

  private root(): Promise<string> {
    if (this.revoked.signal.aborted) throw new BrowserRelayError("lease_revoked");
    if (this.staging) return this.staging;
    const root = join(this.parent, "browser-task-" + randomBytes(16).toString("hex"));
    return this.staging = beforeTaskFileAllocation(this.parent).then(() => privateDirectory(root)).then(() => root).catch(() => {
      this.staging = undefined;
      throw new BrowserRelayError("browser_unavailable", undefined, undefined, { reason: "storage_unavailable" });
    });
  }
  /** No filesystem work in Electron's synchronous will-download handler. */
  async prepareDownload(binding: TaskFileBinding): Promise<() => void> {
    const root = await this.root();
    let used = false;
    return () => {
      if (this.revoked.signal.aborted || used) return;
      used = true;
      this.downloadRoot = root;
      this.trigger = binding;
    };
  }
  private downloadRoot?: string;
  observeRequest(id: string, url: string, phase: "start" | "response", acting: boolean): void {
    if (this.revoked.signal.aborted) return;
    const now = performance.now();
    for (const [requestId, request] of this.requests) if (now > request.deadline) this.requests.delete(requestId);
    const current = this.requests.get(id);
    const key = requestKey(url);
    if (phase === "response") {
      if (current?.key === key) {
        current.response = true;
        current.deadline = Math.min(current.deadline, now + DOWNLOAD_RESPONSE_MS);
      }
      return;
    }
    if (current?.key === key) return;
    const deadline = current?.deadline ?? now + REQUEST_WINDOW_MS;
    if (!current && this.requests.size >= MAX_TRACKED_REQUESTS) {
      this.overflowUntil = now + REQUEST_WINDOW_MS;
      return;
    }
    for (const [urlKey, until] of this.ambiguous) if (now > until) this.ambiguous.delete(urlKey);
    // Electron exposes the request ID on headers but only the URL on
    // will-download. Remember ambiguity even after the requests move or finish.
    let until = this.ambiguous.get(key) ?? -Infinity;
    for (const [otherId, other] of this.requests) {
      if (otherId !== id && other.key === key) until = Math.max(until, other.deadline);
    }
    if (until !== -Infinity) {
      if (this.ambiguous.has(key) || this.ambiguous.size < MAX_TRACKED_REQUESTS)
        this.ambiguous.set(key, Math.max(until, deadline));
      else this.overflowUntil = now + REQUEST_WINDOW_MS;
    }
    // A redirect keeps the original attribution, including an unattributed start.
    const binding = current ? current.binding : acting ? this.trigger : undefined;
    this.requests.set(id, { key, binding, deadline });
  }
  endRequest(id: string): void {
    // Completed 2xx responses still have a brief window for will-download.
    if (!this.requests.get(id)?.response) this.requests.delete(id);
  }
  responseFor(url: string): TaskFileBinding | undefined {
    if (!this.requests.size || this.revoked.signal.aborted) return;
    const now = performance.now();
    if (now <= this.overflowUntil) return;
    const key = requestKey(url);
    if (now <= (this.ambiguous.get(key) ?? -Infinity)) return;
    for (const request of this.requests.values()) {
      if (request.key === key && request.response && now <= request.deadline)
        return request.binding;
    }
  }
  /** An input can initiate one private download. Unrelated future requests cannot consume its grant. */
  finishInput(binding: TaskFileBinding): void {
    if (this.trigger !== binding) return;
    // Allow the same short post-dispatch window as the provider's input attribution.
    const expiry = setTimeout(() => { if (this.trigger === binding) this.trigger = undefined; }, 150);
    expiry.unref?.();
  }
  async select<T>(signal: AbortSignal, bytes: number, work: (directory: string, signal: AbortSignal, markDispatched: () => void) => Promise<T>): Promise<T> {
    if (this.revoked.signal.aborted) throw new BrowserRelayError("lease_revoked");
    if (signal.aborted) throw new BrowserRelayError("cancelled");
    if (this.selecting) throw new BrowserRelayError("busy", undefined, undefined, { reason: "file_selection_running" });
    // A minimum reservation also bounds the number of retained small batches.
    const charge = Math.max(bytes, this.stagingLimits.batchMinimum);
    const total = (desktopStaging.get(this.parent) ?? 0) + charge;
    if (this.reservedBytes + charge > this.stagingLimits.lease || total > this.stagingLimits.desktop)
      throw new BrowserRelayError("busy", undefined, undefined, { reason: "task_staging_capacity" });
    desktopStaging.set(this.parent, total);
    this.reservedBytes += charge;
    this.selecting = true;
    const scoped = AbortSignal.any([signal, this.revoked.signal]);
    let folder: string | undefined, dispatched = false;
    try {
      const root = await this.root();
      if (scoped.aborted) throw new BrowserRelayError("cancelled");
      folder = await mkdtemp(join(root, "input-"));
      if (scoped.aborted) throw new BrowserRelayError("cancelled");
      return await work(folder, scoped, () => { dispatched = true; });
    } finally {
      // The site can keep the File object until lease release. A lost acknowledgement
      // also leaves selection uncertain, so don't unlink its bytes at response time.
      if (!folder || !dispatched && await clean(folder)) this.releaseStaging(charge);
      this.selecting = false;
      // Revocation can arrive while a writer still owns its selection folder.
      if (this.revoked.signal.aborted) await this.clearStaging();
    }
  }

  accept(item: DownloadItem, name: string, response?: TaskFileBinding): boolean {
    const binding = response ?? this.trigger;
    const root = this.downloadRoot;
    if (!binding || !root || this.revoked.signal.aborted) return false;
    if (response && this.responseFor(item.getURL()) !== response) return false;
    if (binding === this.trigger) this.trigger = undefined;
    for (const request of this.requests.values()) if (request.binding === binding) request.binding = undefined;
    try { binding.check(); } catch { return false; }
    name = taskDownloadName(name);
    if (this.rows.size >= 32) {
      const finished = [...this.rows].find(([, row]) => !live(row));
      if (!finished) return false;
      this.rows.delete(finished[0]);
    }
    const downloadId = randomBytes(16).toString("hex");
    const path = join(root, downloadId + ".part");
    const abort = new AbortController();
    const mime = item.getMimeType() || "application/octet-stream";
    const row: Transfer = {
      view: { downloadId, name, receivedBytes: 0, state: "pending" },
      abort,
      stop(reason) {
        if (!live(row)) return;
        const writing = row.view.state === "pending";
        row.view = { ...row.view, state: reason === "cancelled" ? "cancelled" : "failed", reason };
        abort.abort();
        if (writing) try { item.cancel(); } catch { /* already finished */ }
      },
    };
    this.rows.set(downloadId, row);
    const check = () => {
      if (abort.signal.aborted || this.revoked.signal.aborted) throw new BrowserRelayError("cancelled");
      binding.check();
    };
    const progress = () => {
      if (!live(row)) return;
      try {
        check();
        const received = item.getReceivedBytes();
        if (Number.isSafeInteger(received) && received >= 0) row.view.receivedBytes = Math.min(received, FILE_ATTACHMENT_MAX_BYTES);
        if (item.getTotalBytes() > FILE_ATTACHMENT_MAX_BYTES || received > FILE_ATTACHMENT_MAX_BYTES) row.stop("too_large");
      } catch (error) { row.stop(failure(error, "interrupted")); }
    };
    const finish = async (state: string) => {
      try {
        if (!live(row)) return;
        if (state !== "completed") { row.stop(state === "cancelled" ? "cancelled" : "interrupted"); return; }
        check();
        row.view = { ...row.view, state: "transferring" };
        const file = await this.store({ ...binding, check, signal: abort.signal }, path, name, mime, downloadId);
        check();
        row.view = { downloadId, name: file.name, receivedBytes: file.bytes, state: "completed", file };
      } catch (error) { row.stop(failure(error, "transfer_failed")); }
      finally { await rm(path, { force: true }).catch(() => {}); }
    };
    try {
      if (item.getTotalBytes() > FILE_ATTACHMENT_MAX_BYTES) { row.stop("too_large"); return false; }
      item.setSavePath(path);
      item.on("updated", progress);
      item.once("done", (_event, state) => { void finish(state); });
      return true;
    } catch { row.stop("storage_unavailable"); return false; }
  }
  downloads(operation: Exclude<BrowserTaskFileOperation, { mode: "set" }>): BrowserTaskFileResult {
    if (this.revoked.signal.aborted) throw new BrowserRelayError("lease_revoked");
    if (operation.mode === "cancelDownload") {
      const row = this.rows.get(operation.downloadId);
      if (!row) throw new BrowserRelayError("invalid_request", undefined, undefined, { field: "downloadId", reason: "unknown_download" });
      row.stop("cancelled");
    }
    return { kind: "tab.files", mode: operation.mode, downloads: Array.from(this.rows.values(), row => structuredClone(row.view)) };
  }
  revoke(): void {
    if (this.revoked.signal.aborted) return;
    this.revoked.abort();
    this.trigger = undefined;
    this.requests.clear();
    this.ambiguous.clear();
    for (const row of this.rows.values()) row.stop("lease_revoked");
    this.rows.clear();
    if (!this.selecting) void this.clearStaging();
  }
}
