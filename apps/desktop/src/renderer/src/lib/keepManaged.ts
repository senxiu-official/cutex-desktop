// Shelf instances whose page a module's own view cache keeps or lets go (the browser's, modules/browser/viewCache:
// 后台页面保留 for web pages). The Shelf instance layer's off-screen places skip them (lib/sideKeep mountPlan), so a page
// that cache let go is not kept loaded by the layer's own count instead. Non-component file.
import { create } from "zustand";
import type { KeepClass } from "./keepAlivePolicy";

const managed = new Map<string, number>();

/** Instance `id` is managed while the returned release has not run (counted: a remount may register before release). */
export function manageInstance(id: string): () => void {
  managed.set(id, (managed.get(id) ?? 0) + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const n = (managed.get(id) ?? 1) - 1;
    if (n > 0) managed.set(id, n); else managed.delete(id);
  };
}

export function cacheManaged(id: string): boolean {
  return managed.has(id);
}

// ── What is kept now (后台页面保留 → 自定义 shows it next to each line) ─────────────────────────────────────────────

export type KeepResidentLine = { pages: number; memoryMB: number };
export type KeepResident = Partial<Record<KeepClass, KeepResidentLine>>;
/** Per reporter (the browser's view cache, each window's Shelf layer): hidden pages kept now, per class. */
const useResidentBy = create<Record<string, KeepResident>>(() => ({}));

export function reportResident(source: string, resident: KeepResident): void {
  const was = useResidentBy.getState()[source];
  if (JSON.stringify(was ?? {}) === JSON.stringify(resident)) return;
  useResidentBy.setState({ [source]: resident });
}

/** Hidden pages kept now, per class, summed over reporters (memory as known: a shared process counted once per reporter). */
export function useKeepResident(): KeepResident {
  const by = useResidentBy();
  const out: KeepResident = {};
  for (const r of Object.values(by)) for (const [cls, line] of Object.entries(r) as [KeepClass, KeepResidentLine][]) {
    const o = (out[cls] ??= { pages: 0, memoryMB: 0 });
    o.pages += line.pages;
    o.memoryMB += line.memoryMB;
  }
  return out;
}
