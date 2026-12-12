// Where a message popout opens (在浮窗中打开, owner 2026-12-12; per device: DesktopPrefs.messagePopoutDisplay): 跟随当前窗口
// (default: the display of the Cutex window the owner is using), 主显示器, one display picked from the list, or 上次的位置
// (where the last popout was; on a display that is gone, it follows the current window). The display list and picking are
// the 置顶提醒窗's (shared/alertDisplay.ts), so the two pickers read and behave alike. Pure (no Electron).
import { parseAlertDisplay, pickAlertDisplay, type AlertDisplayPref, type DisplayLike } from "./alertDisplay";

export type PopoutDisplayPref = AlertDisplayPref | { mode: "last" };

export const DEFAULT_POPOUT_DISPLAY: PopoutDisplayPref = { mode: "follow" };

/** A stored / sent preference, checked (main refuses anything else; absent or broken = follow). */
export function parsePopoutDisplay(raw: unknown): PopoutDisplayPref | null {
  if (raw && typeof raw === "object" && (raw as { mode?: unknown }).mode === "last") return { mode: "last" };
  return parseAlertDisplay(raw);
}

/**
 * The display a popout opens on, or null for 上次的位置 (the caller then uses the last bounds when they are on a display,
 * else `follow`'s display). `ownerDisplayId`: the display of the window the owner is using (null: none visible).
 */
export function pickPopoutDisplay(pref: PopoutDisplayPref | null | undefined, displays: readonly DisplayLike[], primaryId: number, ownerDisplayId: number | null): { id: number; follow: number } | { id: null; follow: number } {
  const follow = pickAlertDisplay({ mode: "follow" }, displays, primaryId, ownerDisplayId).id;
  if (pref?.mode === "last") return { id: null, follow };
  return { id: pickAlertDisplay(pref ?? null, displays, primaryId, ownerDisplayId).id, follow };
}
