// 中文字体包 in this window (shared/fontCatalog.ts, main/fontPack.ts): which pack families are imported, shared by the
// font picker and Settings → 外观 → 中文字体包, with main's download progress (下载并安装). Importing, downloading or
// removing a family loads the fonts again.
import { useSyncExternalStore } from "react";
import { bridge } from "../bridge";
import { reloadFonts, setAppearance } from "./appearance";
import { PACK_FONTS, type FontPackImportResult, type FontPackState } from "../../../shared/fontCatalog";

let state: FontPackState | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const installedCount = (s: FontPackState | null) => s?.families.reduce((n, f) => n + f.installed, 0) ?? 0;

function set(next: FontPackState): void {
  const grew = installedCount(next) > installedCount(state);
  state = next;
  for (const l of listeners) l();
  // A download that finished (state pushes from main) makes new faces servable.
  if (grew && state) reloadFonts();
}

let subscribed = false;
function subscribe(): void {
  if (subscribed || !bridge.fontPack?.onState) return;
  subscribed = true;
  bridge.fontPack.onState(set);
}

function load(): void {
  if (loading || !bridge.fontPack) return;
  loading = bridge.fontPack.state().then(set, () => {}).finally(() => { loading = null; });
}

/** The pack state; null until read (or in a window without the bridge). */
export function useFontPack(): FontPackState | null {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    subscribe();
    if (!state) load();
    return () => { listeners.delete(l); };
  }, () => state, () => state);
}

/** Whether every face of a pack family is imported. */
export function packInstalled(pack: FontPackState | null, id: string): boolean {
  const family = pack?.families.find((f) => f.id === id);
  return !!family && family.installed === family.total;
}

export async function importFontPack(): Promise<FontPackImportResult | null> {
  if (!bridge.fontPack) return null;
  const result = await bridge.fontPack.import();
  set(result.state);
  return result;
}

export async function removeFontPack(id: string): Promise<void> {
  if (!bridge.fontPack) return;
  set(await bridge.fontPack.remove(id));
  reloadFonts();
}

/** 下载并安装: main downloads and installs the pack; progress arrives through onState. */
export async function downloadFontPack(): Promise<void> {
  if (!bridge.fontPack) return;
  set(await bridge.fontPack.download());
}

export function cancelFontPackDownload(): void {
  void bridge.fontPack?.cancelDownload().catch(() => {});
}

export function openFontPackFolder(): Promise<unknown> | undefined {
  return bridge.fontPack?.openFolder();
}

// ---- Picking a 中文字体包 font that is not downloaded yet (owner 2026-11-28) ----
// The pick starts the download at once; the font in use stays until the pack is installed, then the row switches to
// the picked one by itself (also when Settings was left meanwhile). A failed download keeps the pick, so its row can
// show why and 重试; 取消 drops it.

/** The 外观 font settings a pack family can be picked in. */
export type PackFontField = "cjkFont" | "uiFont" | "chatCjkFont" | "chatFont" | "monoCjkFont" | "monoFont";

const pending = new Map<PackFontField, string>();
const pendingListeners = new Set<() => void>();
let pendingVersion = 0;
function pendingChanged(): void {
  pendingVersion++;
  for (const l of pendingListeners) l();
}

/** Apply the picks whose family is installed now; drop them all when the download was cancelled. */
function settlePending(): void {
  if (!pending.size || !state) return;
  if (state.download?.phase === "failed" && state.download.error === "cancelled") {
    pending.clear();
    return pendingChanged();
  }
  let changed = false;
  for (const [field, family] of pending) {
    const entry = PACK_FONTS.find((e) => e.family === family);
    if (entry && packInstalled(state, entry.id)) {
      pending.delete(field);
      setAppearance({ [field]: family });
      changed = true;
    }
  }
  if (changed) pendingChanged();
}
listeners.add(settlePending);

/**
 * Pick `family` for `field`: at once when it is not a pack font or is installed (true), else remember it, start the
 * download and keep the current font (false).
 */
export function pickPackFont(field: PackFontField, family: string): boolean {
  const entry = PACK_FONTS.find((e) => e.family === family);
  if (!entry || !bridge.fontPack || packInstalled(state, entry.id)) {
    if (pending.delete(field)) pendingChanged();
    return true;
  }
  pending.set(field, family);
  pendingChanged();
  const running = state?.download && state.download.phase !== "failed";
  if (!running) void downloadFontPack().catch(() => {});
  return false;
}

/** Another font was picked in the row (or 取消): forget its waiting pick; cancel the download when no row waits. */
export function dropPackFontPick(field: PackFontField, cancel = false): void {
  if (!pending.delete(field)) return;
  pendingChanged();
  if (cancel && !pending.size) cancelFontPackDownload();
}

/** The family a row waits for (null: none). */
export function usePendingPackFont(field: PackFontField): string | null {
  useSyncExternalStore((l) => {
    pendingListeners.add(l);
    return () => { pendingListeners.delete(l); };
  }, () => pendingVersion, () => pendingVersion);
  return pending.get(field) ?? null;
}

/** How many rows wait for the pack (the pack row then leaves the progress to them). */
export function usePackFontPickCount(): number {
  useSyncExternalStore((l) => {
    pendingListeners.add(l);
    return () => { pendingListeners.delete(l); };
  }, () => pendingVersion, () => pendingVersion);
  return pending.size;
}

export function resetPackFontPicksForTest(): void {
  pending.clear();
  state = null;
  pendingChanged();
}
