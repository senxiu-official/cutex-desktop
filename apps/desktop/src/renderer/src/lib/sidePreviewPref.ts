// Settings → 两侧 → 打开文件 (UI pref `sidePreview`, docs/desktop-modules.md §18.12). The default moved
// from "links-new-tab" to "replace" (lead 2026-10-12; Ctrl/⌘ / middle click keeps a file, §18.8).
// Prefs store the whole object, so a stored old default cannot be told from a choice: it is kept (public-release
// defaults audit, 2026-12-21; until then it moved to "replace" once).

export type SidePreview = "replace" | "links-new-tab" | "new-tab";
export const SIDE_PREVIEWS: readonly SidePreview[] = ["replace", "links-new-tab", "new-tab"];
export const DEFAULT_SIDE_PREVIEW: SidePreview = "replace";
export const SIDE_PREVIEW_REV = 1;

/** Stored value → setting: missing or unknown is the default; any stored value is kept, with or without the rev. */
export function migrateSidePreview(v: unknown, _rev: unknown): SidePreview {
  if (!(SIDE_PREVIEWS as readonly unknown[]).includes(v)) return DEFAULT_SIDE_PREVIEW;
  return v as SidePreview;
}
