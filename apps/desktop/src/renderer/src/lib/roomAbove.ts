// How tall a panel that opens upward may grow (owner 2026-12-18: the composer's + menu was cut at 24rem and scrolled
// while the window had plenty of room above it). A panel grows into the room between its bottom edge and the window's
// top (less a 16 px margin) and scrolls only when even that is not enough; it never gets less than its old cap (the
// `floor`, itself held inside the window), so a trigger near the top of the window keeps today's behaviour.
import { useLayoutEffect, useState, type RefObject } from "react";
import { useOwnerWindow } from "./ownerContext";

const MARGIN = 16;

/** The max height (px) for an upward panel whose bottom edge is at `bottom` in a window `viewport` px tall. */
export function roomAboveCap(bottom: number, viewport: number, floor: number): number {
  const inside = viewport - 2 * MARGIN;
  return Math.round(Math.min(inside, Math.max(Math.min(floor, inside), bottom - MARGIN)));
}

/** `rem` in CSS px for the window (a floor given in rem, like Tailwind's max-h-96 = 24rem). */
export function remPx(win: Window): number {
  return parseFloat(win.getComputedStyle(win.document.documentElement).fontSize) || 16;
}

/**
 * The max height for an absolutely placed upward panel (`bottom-full` of its anchor) while `open`: measured from the
 * panel's own bottom edge, again on window resize. `floor(win)`: the old cap in px. Null until measured (use the old
 * class value meanwhile).
 */
export function useRoomAbove(panel: RefObject<HTMLElement | null>, open: boolean, floor: (win: Window) => number): number | null {
  const win = useOwnerWindow();
  const [room, setRoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const fit = () => {
      const el = panel.current;
      if (!el) return;
      const next = roomAboveCap(el.getBoundingClientRect().bottom, win.innerHeight, floor(win));
      setRoom((old) => (old === next ? old : next));
    };
    fit();
    win.addEventListener("resize", fit);
    return () => win.removeEventListener("resize", fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, win]);
  return open ? room : null;
}
