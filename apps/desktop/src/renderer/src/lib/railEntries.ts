// 正在播放 when the tray is off (owner 2026-12-16): a `tray.entry` item with `shelfRail` (§29.1, v1.40) is drawn in one
// place only — the tray while 托盘显示 is not 关闭; at the bottom of one Shelf Rail of this window while it is 关闭 and
// a rail is on screen. No rail (the Shelf closed): the tray keeps it (Ctrl/⌘+J reveals it) and nothing else pops up.
// Every rail drawn offers a spot; the window's focused-workspace rail mounted first takes it (a second workspace's
// rail only when no focused one is there), so two rails never both draw it.
import { useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import { useShownTrayMode } from "./trayMode";
import { useInWindow, windowStore } from "./windowScope";

/** A rail offering the spot. `rank` 0: the focused workspace's; 1: another workspace's. `seq`: mount order. */
export interface RailSpot {
  id: number;
  rank: number;
  seq: number;
}

/** The rail that draws the entries: the lowest rank, then the first mounted. Pure. */
export function railSpotWinner(spots: readonly RailSpot[]): number | null {
  let best: RailSpot | null = null;
  for (const s of spots) if (!best || s.rank < best.rank || (s.rank === best.rank && s.seq < best.seq)) best = s;
  return best?.id ?? null;
}

/** Where `shelfRail` entries go. Pure. */
export function trayEntryPlace(mode: string, railsOnScreen: boolean): "tray" | "rail" {
  return mode === "off" && railsOnScreen ? "rail" : "tray";
}

export const useRailSpots = windowStore(() => create<{ spots: readonly RailSpot[] }>(() => ({ spots: [] })));

let nextId = 1;

/** This rail draws the `shelfRail` entries (the tray is off and the spot is this rail's). */
export function useRailEntrySpot(rank: number): boolean {
  const here = useInWindow();
  const id = useRef(0);
  if (!id.current) id.current = nextId++;
  useLayoutEffect(() => {
    const mine = id.current;
    here(() => useRailSpots.setState((s) => ({ spots: [...s.spots.filter((x) => x.id !== mine), { id: mine, rank, seq: mine }] })));
    return () => here(() => useRailSpots.setState((s) => ({ spots: s.spots.filter((x) => x.id !== mine) })));
  }, [here, rank]);
  const mode = useShownTrayMode();
  const winner = useRailSpots((s) => railSpotWinner(s.spots));
  return mode === "off" && winner === id.current;
}

/** The tray leaves `shelfRail` entries out: they are at a rail of this window. */
export function useTrayEntriesAtRail(): boolean {
  const mode = useShownTrayMode();
  const rails = useRailSpots((s) => s.spots.length > 0);
  return trayEntryPlace(mode, rails) === "rail";
}
