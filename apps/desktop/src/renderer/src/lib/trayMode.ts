// The tray mode this window draws (owner 2026-12-15, 仅竖屏显示): the stored 托盘方式 (lib/trayPrefs) with "portrait"
// resolved by this window's orientation — the same rule that hides the sidebar (lib/portrait usePortraitOn), so a window
// dragged between a landscape and a portrait monitor, or resized across the threshold, switches live.
import { portraitOn, usePortraitOn } from "./portrait";
import { currentWindow } from "./windowScope";
import { shownTrayMode, useTrayPrefs, type TrayShownMode } from "./trayPrefs";

export function useShownTrayMode(): TrayShownMode {
  const mode = useTrayPrefs((s) => s.mode);
  return shownTrayMode(mode, usePortraitOn());
}

export function trayShownNow(): boolean {
  return shownTrayMode(useTrayPrefs.getState().mode, portraitOn(currentWindow())) !== "off";
}
