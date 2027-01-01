// {{shelf}} Rail 显示文字 (owner 2026-12-14, default off; preview layout-tray-rail ④): 外观's switch widens the Shelf
// Rail to RAIL_WIDE with each page's name beside its icon. A window narrower than RAIL_LABELS_MIN_WINDOW keeps the
// icons only (the names would take the room the panes need). Sets the row's rail width (lib/sideLayout setRailWidth)
// before the stores tell the rail and the row to draw again. Shell code: names no feature.
import { create } from "zustand";
import { getAppearance, subscribeAppearance } from "./appearance";
import { RAIL_NARROW, RAIL_WIDE, setRailWidth } from "./sideLayout";

/** Below this window width (px) the rail shows icons only, whatever the switch says. */
export const RAIL_LABELS_MIN_WINDOW = 1100;

/** The rail draws names now (the switch on and the window wide enough). */
export function railLabelsOn(labels: boolean, windowWidth: number): boolean {
  return labels && windowWidth >= RAIL_LABELS_MIN_WINDOW;
}

export const useRailLabels = create<{ on: boolean }>(() => ({ on: false }));

function sync(): void {
  const on = railLabelsOn(getAppearance().shelfRailLabels, typeof window === "undefined" ? 0 : window.innerWidth);
  setRailWidth(on ? RAIL_WIDE : RAIL_NARROW);
  if (useRailLabels.getState().on !== on) useRailLabels.setState({ on });
}

sync();
subscribeAppearance(sync);
if (typeof window !== "undefined") window.addEventListener("resize", sync);
