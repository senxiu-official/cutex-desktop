// The tray's place on this machine (owner 2026-10-21; lib/trayModel, components/ChipTray): 托盘方式 (owner
// 2026-12-14: fixed / auto-hidden / off; it replaced 托盘常驻) and the edge of the work area it is docked to (bottom by
// default; dragged by its grip, or 停靠在… in its menu), 「允许 3 列」 (design 039) and 「托盘两排」 (owner 2026-10-24,
// default off: a tray card that does not fit one row lays out in two before anything folds). Per machine, like 外观
// (localStorage; each screen keeps its own). Shell code: names no feature.
import { create } from "zustand";
import type { MessageKey } from "../i18n";
import { setAllowThreeColumns } from "./paneLayout";
import { TRAY_EDGES, type TrayEdge } from "./trayModel";

/**
 * 托盘方式 (owner 2026-12-14, preview layout-tray-rail v2): "fixed" a strip in its own band (the old 托盘常驻 on);
 * "auto" auto-hidden behind a small handle while panes cover the desktop (托盘常驻 off); "off" no tray — the sidebar's
 * foot (需要你, 后台操作) and, with the sidebar hidden, the corner orb take its place; Ctrl/⌘+J and the orb still
 * reveal it over the panes. "portrait" (仅竖屏显示, owner 2026-12-15): fixed in a window laid out portrait (where the
 * sidebar hides itself and the tray stands in for it), off otherwise — each window by its own orientation, live.
 */
export type TrayMode = "fixed" | "auto" | "portrait" | "off";
export const TRAY_MODES: readonly TrayMode[] = ["fixed", "auto", "portrait", "off"];
/** Each mode's words (a fixed table: no key built from a value). */
export const TRAY_MODE_LABEL: Record<TrayMode, MessageKey> = { fixed: "pane.tray.mode.fixed", auto: "pane.tray.mode.auto", portrait: "pane.tray.mode.portrait", off: "pane.tray.mode.off" };
/** What a window draws: "portrait" is fixed in a portrait window (lib/portrait usePortraitOn, the sidebar's own rule), else off. */
export type TrayShownMode = Exclude<TrayMode, "portrait">;
export function shownTrayMode(mode: TrayMode, portrait: boolean): TrayShownMode {
  return mode === "portrait" ? (portrait ? "fixed" : "off") : mode;
}

export interface TrayPrefs {
  mode: TrayMode;
  /** Derived from `mode` (=== "fixed"); kept for the readers of 托盘常驻. */
  persistent: boolean;
  /** The corner orb while the sidebar is hidden and the tray is not fixed (default on). */
  orb: boolean;
  edge: TrayEdge;
  /** 「允许 3 列」 (design 039): up to 3 conversation columns side by side instead of 2. */
  allowThreeColumns: boolean;
  /** 「托盘两排」: the tray card uses two rows when one does not hold its items (display only). */
  twoRows: boolean;
}

/**
 * A new install: no tray (the sidebar foot and the orb take its place). An install that ran before keeps its tray as
 * it was (migrateTrayMode: upgrading never changes the owner's layout).
 */
export const DEFAULT_TRAY_PREFS: TrayPrefs = { mode: "off", persistent: false, orb: true, edge: "bottom", allowThreeColumns: false, twoRows: false };

export const TRAY_PREFS_KEY = "cutex-desktop.tray";

/**
 * The mode as stored. Before 托盘方式 only 托盘常驻 was stored: on → "fixed", off → "auto". Nothing stored for the
 * tray but the app ran before (`installed`): it had the old default, 托盘常驻 on → "fixed". A new install: the new
 * default.
 */
export function migrateTrayMode(v: Record<string, unknown>, installed: boolean): TrayMode {
  if ((TRAY_MODES as readonly unknown[]).includes(v.mode)) return v.mode as TrayMode;
  if (typeof v.persistent === "boolean") return v.persistent ? "fixed" : "auto";
  return installed ? "fixed" : DEFAULT_TRAY_PREFS.mode;
}

/** Stored prefs as read back (unknown values: the defaults; `installed`: see migrateTrayMode). */
export function parseTrayPrefs(raw: unknown, installed = false): TrayPrefs {
  const v = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const mode = migrateTrayMode(v, installed);
  return {
    mode,
    persistent: mode === "fixed",
    orb: v.orb !== false,
    edge: (TRAY_EDGES as readonly unknown[]).includes(v.edge) ? (v.edge as TrayEdge) : DEFAULT_TRAY_PREFS.edge,
    allowThreeColumns: v.allowThreeColumns === true,
    twoRows: v.twoRows === true,
  };
}

/**
 * Settings only use writes (the sidebar's and 外观's), never startup: this app ran here before — an upgrade, not a new
 * install. Not "any cutex-desktop.* key": modules store their seeds and journals while the first window loads.
 */
const USED_BEFORE_KEYS = ["cutex-desktop.ui", "cutex-desktop.appearance"];
function installedBefore(): boolean {
  return USED_BEFORE_KEYS.some((k) => localStorage.getItem(k) !== null);
}

function load(): TrayPrefs {
  try {
    const raw = localStorage.getItem(TRAY_PREFS_KEY);
    if (raw !== null) return parseTrayPrefs(JSON.parse(raw));
    // Nothing stored: decide once (upgrade → the old fixed tray; new install → off) and keep it, so a later start
    // with more settings stored never changes it.
    const first = parseTrayPrefs({}, installedBefore());
    localStorage.setItem(TRAY_PREFS_KEY, JSON.stringify(first));
    return first;
  } catch {
    // Unreadable: as if nothing were stored (an install that ran before keeps a fixed tray).
    return parseTrayPrefs({}, installedBefore());
  }
}

export const useTrayPrefs = create<TrayPrefs>(() => (typeof localStorage === "undefined" ? { ...DEFAULT_TRAY_PREFS } : load()));
setAllowThreeColumns(useTrayPrefs.getState().allowThreeColumns);

export function setTrayPrefs(patch: Partial<TrayPrefs>): void {
  // 托盘常驻 (older callers) sets the mode; a mode given wins.
  const mode: TrayMode = patch.mode ?? (patch.persistent === undefined ? useTrayPrefs.getState().mode : patch.persistent ? "fixed" : "auto");
  const next = parseTrayPrefs({ ...useTrayPrefs.getState(), ...patch, mode });
  useTrayPrefs.setState(next);
  setAllowThreeColumns(next.allowThreeColumns);
  try {
    localStorage.setItem(TRAY_PREFS_KEY, JSON.stringify(next));
  } catch {
    /* storage full / unavailable: this session only */
  }
}

/** Reads the stored prefs again (tests; another window of this machine). */
export function reloadTrayPrefs(): void {
  const next = load();
  useTrayPrefs.setState(next);
  setAllowThreeColumns(next.allowThreeColumns);
}
