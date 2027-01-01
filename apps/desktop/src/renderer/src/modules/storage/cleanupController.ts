import type { StorageCleanupApi, StorageCleanupPreview, StorageCleanupPreviewRequest, StorageCleanupExecuteRequest, StorageCleanupRun } from "../../../../shared/storageCleanup";

import type { CleanupCategory } from "../../../../shared/storageCleanup";

export const CATEGORIES: readonly CleanupCategory[] = ["native-cache", "stock-tmp", "history-reverts"];
export function isCategory(action: string): action is CleanupCategory {
  return CATEGORIES.some((key) => key === action);
}
export type CategoryTotal = { bytes: number; partial: boolean; free: number; days?: number };
export interface CleanupState {
  totals?: Partial<Record<CleanupCategory, CategoryTotal>>;
  measuring?: boolean;
  preview: StorageCleanupPreview | null; selected: readonly string[]; loading: boolean; executing: boolean;
  run: StorageCleanupRun | null; history: readonly StorageCleanupRun[]; historyLoading: boolean;
  /** A history read has succeeded; only then can an empty list mean "no records". */
  historyLoaded?: boolean;
  error: string | null; historyError: string | null; pending: StorageCleanupExecuteRequest | null;
  /** What the shown preview was asked with (its action, its days): the card comes back to it (review 4157ce3b3 P2-1). */
  previewRequest?: StorageCleanupPreviewRequest | null;
  /** Which batch of a paged (stock-tmp) preview is shown: 1, then one more for each 继续检查. Each is its own preview. */
  previewPage?: number;
  /** A record's 详情 that could not be read: said where the records are, not as a cleanup's failure (P2-5). */
  runError?: { runId: string; text: string } | null;
}
export interface CleanupPendingStore { read(): StorageCleanupExecuteRequest | null; write(request: StorageCleanupExecuteRequest | null): void }
const emptyPending: CleanupPendingStore = { read: () => null, write: () => {} };
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
export function highRisk(preview: StorageCleanupPreview): boolean {
  return isCategory(preview.action) || preview.risk === "high" || ["orphan-homes", "retired-homes", "old-backups"].includes(preview.action);
}
export function selectedBytes(preview: StorageCleanupPreview, ids: readonly string[]): number {
  const selected = new Set(ids); return preview.items.filter((item) => item.eligible && selected.has(item.id)).reduce((bytes, item) => bytes + item.bytes, 0);
}
/** Host-bound, lifetime-fenced reads; explicit retries reuse the exact consent and request ID. */
export class CleanupController {
  private state: CleanupState;
  private active = false; private epoch = 0; private reads = 0; private previews = 0; private runReads = 0;
  private listeners = new Set<() => void>();
  constructor(private api: StorageCleanupApi, private canWrite: () => boolean = () => true, private pendingStore: CleanupPendingStore = emptyPending) {
    this.state = { preview: null, selected: [], loading: false, executing: false, run: null, history: [], historyLoading: false, historyLoaded: false, error: null, historyError: null, pending: pendingStore.read() };
  }
  getSnapshot = (): CleanupState => this.state;
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private patch(value: Partial<CleanupState>) { this.state = { ...this.state, ...value }; this.listeners.forEach((listener) => listener()); }
  private live(epoch: number) { return this.active && epoch === this.epoch; }
  start = () => { this.active = true; ++this.epoch; this.patch({ loading: false, measuring: false, executing: false, historyLoading: false }); };
  stop = () => { this.active = false; ++this.epoch; ++this.reads; ++this.previews; ++this.runReads; };
  clearPreview = () => { ++this.previews; this.patch({ preview: null, previewRequest: null, previewPage: 1, selected: [], loading: false, measuring: false, error: null }); };

  // A user-requested size scan never creates a selection. Each cursor names
  // a separate server preview; keep only the aggregate, never combine consent.
  async measure(days: number): Promise<void> {
    if (!this.active || !this.canWrite() || this.state.loading || this.state.measuring || this.state.executing || this.state.pending || this.state.history.some((run) => run.state === "running")) return;
    const epoch = this.epoch, read = ++this.previews;
    const live = () => this.live(epoch) && read === this.previews && this.canWrite();
    this.patch({ measuring: true, error: null, totals: {} });
    const totals: CleanupState["totals"] = {};
    try {
      for (const action of CATEGORIES) {
        let cursor: string | undefined;
        const seen = new Set<string>();
        let bytes = 0, free = 0, partial = false;
        const age = action === "history-reverts" ? days : undefined;
        do {
          if (!live()) return;
          const page = await this.api.storageCleanupPreview({ action, ...(age ? { olderThanDays: age } : {}), ...(cursor ? { cursor } : {}) });
          if (!live()) return;
          if (page.action !== action) throw new Error("storage.cleanup.mismatch");
          for (const item of page.items) {
            bytes += item.bytes;
            if (!item.mtime || item.code === "unreadable") partial = true;
          }
          free += page.freeableBytes;
          if (!page.nextCursor && (page.partialReason || (!cursor && page.complete === false))) partial = true;
          cursor = page.nextCursor;
          if (cursor && (seen.has(cursor) || seen.size >= 100)) { partial = true; break; }
          if (cursor) seen.add(cursor);
          totals[action] = { bytes, free, partial: partial || !!cursor, days: age };
          this.patch({ totals: { ...totals } });
        } while (cursor);
      }
    } catch (error) { if (live()) this.patch({ error: message(error) }); }
    finally { if (live()) this.patch({ measuring: false }); }
  }
  select = (id: string, selected: boolean) => {
    if (this.state.executing || this.state.pending || !this.state.preview?.items.some((item) => item.id === id && item.eligible)) return;
    this.patch({ selected: selected ? [...new Set([...this.state.selected, id])] : this.state.selected.filter((value) => value !== id) });
  };
  /** The next batch of the shown preview (its nextCursor): a preview of its own, its own ticks and its own deletion. */
  continuePreview = async (): Promise<void> => {
    const { preview, previewRequest } = this.state;
    if (!preview?.nextCursor || !previewRequest) return;
    await this.preview(previewRequest, { cursor: preview.nextCursor, page: (this.state.previewPage ?? 1) + 1 });
  };
  /** `next`: a later batch of the same listing; `request` stays what the form asked (the card comes back to it). */
  async preview(request: StorageCleanupPreviewRequest, next?: { cursor: string; page: number }): Promise<void> {
    if (!this.active || !this.canWrite() || this.state.pending || this.state.executing || this.state.history.some((run) => run.state === "running")) return;
    const epoch = this.epoch, read = ++this.previews;
    this.patch({ preview: null, previewRequest: null, selected: [], loading: true, measuring: false, error: null, run: null });
    try {
      const preview = await this.api.storageCleanupPreview(next ? { action: request.action, ...(request.olderThanDays === undefined ? {} : { olderThanDays: request.olderThanDays }), cursor: next.cursor } : request);
      if (!this.live(epoch) || read !== this.previews || !this.canWrite()) return;
      if (preview.action !== request.action || !Number.isFinite(Date.parse(preview.expiresAt)) || new Set(preview.items.map((item) => item.id)).size !== preview.items.length) throw new Error("storage.cleanup.mismatch");
      this.patch({ preview, previewRequest: { ...request }, previewPage: next?.page ?? 1, selected: isCategory(request.action) || request.action === "orphan-homes" ? [] : preview.items.filter((item) => item.eligible).map((item) => item.id), loading: false });
    } catch (error) { if (this.live(epoch) && read === this.previews) this.patch({ loading: false, error: message(error) }); }
  }
  /**
   * `shown`: the candidates on screen (长列表 B review d1124d583 P1). Only what is both ticked and shown is sent — a
   * page not shown yet or rows the filter hides are never part of the consent.
   */
  async execute(confirmText?: string, shown?: readonly string[]): Promise<void> {
    const { preview } = this.state;
    const visible = shown ? new Set(shown) : null;
    const selected = visible ? this.state.selected.filter((id) => visible.has(id)) : this.state.selected;
    if (!this.active || !this.canWrite() || this.state.executing || this.state.pending || !preview || !selected.length) return;
    if (Date.parse(preview.expiresAt) <= Date.now()) { this.patch({ error: "storage.cleanup.expired" }); return; }
    if (highRisk(preview) && confirmText !== "删除") return;
    const eligible = new Set(preview.items.filter((item) => item.eligible).map((item) => item.id));
    if (selected.some((id) => !eligible.has(id))) return;
    const request: StorageCleanupExecuteRequest = { requestId: crypto.randomUUID(), previewId: preview.previewId, items: [...selected], confirmed: true, ...(highRisk(preview) ? { confirmText: "删除" } : {}) };
    this.pendingStore.write(request); this.patch({ pending: request });
    await this.send(request);
  }
  retry = async () => { if (this.state.pending) await this.send(this.state.pending); };
  private async send(request: StorageCleanupExecuteRequest): Promise<void> {
    if (!this.active || !this.canWrite() || this.state.executing) return;
    const epoch = this.epoch;
    ++this.previews;
    this.patch({ executing: true, measuring: false, totals: {}, error: null });
    try {
      const run = await this.api.storageCleanupExecute(request);
      if (!this.live(epoch)) return;
      if (run.requestId && run.requestId !== request.requestId) throw new Error("storage.cleanup.mismatch");
      this.pendingStore.write(null);
      this.patch({ pending: null, executing: false, preview: null, selected: [], run });
      await this.loadHistory();
    } catch (error) {
      if (!this.live(epoch)) return;
      const text = message(error);
      if (/cleanup_preview_changed|storage_cleanup_desktop_only|invalid_request/.test(text)) {
        this.pendingStore.write(null);
        this.patch({ pending: null, preview: null, selected: [], executing: false, error: /cleanup_preview_changed/.test(text) ? "storage.cleanup.expired" : text });
      } else this.patch({ executing: false, error: text });
    }
  }
  async loadHistory(): Promise<void> {
    if (!this.active) return;
    const epoch = this.epoch, read = ++this.reads;
    this.patch({ historyLoading: true, historyError: null });
    try {
      const history = await this.api.storageCleanupHistory();
      if (!this.live(epoch) || read !== this.reads) return;
      const recovered = this.state.pending && history.items.find((run) => run.requestId === this.state.pending?.requestId);
      if (recovered) { this.pendingStore.write(null); this.patch({ pending: null, preview: null, selected: [], run: recovered, error: null }); }
      this.patch({ history: history.items, historyLoading: false, historyLoaded: true });
    } catch (error) { if (this.live(epoch) && read === this.reads) this.patch({ historyLoading: false, historyError: message(error) }); }
  }
  /** The record's 详情 failure was dismissed. */
  clearRunError(): void { if (this.state.runError) this.patch({ runError: null }); }
  async loadRun(id: string): Promise<void> {
    if (!this.active) return;
    const epoch = this.epoch, read = ++this.runReads;
    // Read again: its earlier failure goes, so a second one is a new line, measured where it lands (review c04570503 P2-3).
    if (this.state.runError?.runId === id) this.patch({ runError: null });
    try {
      const run = await this.api.storageCleanupRun(id);
      if (!this.live(epoch) || read !== this.runReads) return;
      if (run.runId !== id) throw new Error("storage.cleanup.mismatch");
      this.patch({ run, runError: null });
      if (run.state !== "running") void this.loadHistory();
    } catch (error) { if (this.live(epoch) && read === this.runReads) this.patch({ runError: { runId: id, text: message(error) } }); }
  }
}
