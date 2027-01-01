// A gutter item's popover size as the owner left it (owner 2026-12-14: 「备忘的快速 UI 不能调整大小」): dragged on the
// popover's free edges / corner, kept per app window (lib/windowScope key: the main window, each desk) and per item id,
// device-local (localStorage). No entry = the default (lib/gutterLayout popoverWidth, content height up to 470).
// A desk's entry stays when the desk closes: desks are remembered and reopen under the same key. At most MAX_ENTRIES,
// the least recently changed go first.
import { create } from "zustand";
import type { WindowKey } from "./windowScope";

export interface PopoverSize {
  width: number;
  /** null: the width was set, the height still follows the content. */
  height: number | null;
}

export const POPOVER_RESIZE_MIN_WIDTH = 280;
export const POPOVER_RESIZE_MAX_WIDTH = 760;
export const POPOVER_RESIZE_MIN_HEIGHT = 160;
/** Arrow keys on a focused edge. */
export const POPOVER_RESIZE_STEP = 16;

const STORAGE_KEY = "cutex.gutterPopoverSize.v1";
const MAX_ENTRIES = 48;

export const popoverSizeKey = (windowKey: WindowKey, itemId: string): string => `${windowKey}\n${itemId}`;

/** A dragged width within the limits and the viewport (8 px each side). */
export function clampPopoverWidth(width: number, viewportWidth: number): number {
  const max = Math.max(POPOVER_RESIZE_MIN_WIDTH, Math.min(POPOVER_RESIZE_MAX_WIDTH, viewportWidth - 16));
  return Math.round(Math.max(POPOVER_RESIZE_MIN_WIDTH, Math.min(width, max)));
}

/** A dragged height within the limits and the room the popover has (`room`: from its anchor to the viewport's edge). */
export function clampPopoverHeight(height: number, room: number): number {
  const max = Math.max(POPOVER_RESIZE_MIN_HEIGHT, room);
  return Math.round(Math.max(POPOVER_RESIZE_MIN_HEIGHT, Math.min(height, max)));
}

/** The new size from a drag: `dx` / `dy` in screen px, grown on the popover's free sides (away from its anchor). */
export function draggedSize(start: { width: number; height: number }, d: { dx: number; dy: number }, place: { side: "left" | "right"; direction: "up" | "down" }): { width: number; height: number } {
  return {
    width: start.width + (place.side === "left" ? d.dx : -d.dx),
    height: start.height + (place.direction === "down" ? d.dy : -d.dy),
  };
}

function valid(v: unknown): v is PopoverSize {
  if (!v || typeof v !== "object") return false;
  const { width, height } = v as Record<string, unknown>;
  return typeof width === "number" && Number.isFinite(width) && width > 0 && (height === null || (typeof height === "number" && Number.isFinite(height) && height > 0));
}

function load(): Record<string, PopoverSize> {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((e): e is [string, PopoverSize] => valid(e[1])));
  } catch {
    return {};
  }
}

function save(sizes: Record<string, PopoverSize>): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // Storage full or unavailable: the size lasts this session only.
  }
}

export const usePopoverSizes = create<{ sizes: Record<string, PopoverSize> }>(() => ({ sizes: load() }));

/** Remembers (or with null forgets) one popover's size; the newest entry goes last, the oldest beyond MAX_ENTRIES go. */
export function setPopoverSize(windowKey: WindowKey, itemId: string, size: PopoverSize | null): void {
  const key = popoverSizeKey(windowKey, itemId);
  const { [key]: _old, ...rest } = usePopoverSizes.getState().sizes;
  const entries = Object.entries(size ? { ...rest, [key]: size } : rest);
  const sizes = Object.fromEntries(entries.slice(Math.max(0, entries.length - MAX_ENTRIES)));
  usePopoverSizes.setState({ sizes });
  save(sizes);
}

export function usePopoverSize(windowKey: WindowKey, itemId: string): PopoverSize | null {
  return usePopoverSizes((s) => s.sizes[popoverSizeKey(windowKey, itemId)] ?? null);
}
