// A Shelf's 返回上一页 (owner 2026-12-16: 「给 shelf 加个返回上页按钮」): what each Shelf showed before, so a jump into it (⌘K
// 打开成果, a 直达 button, a 「查看跨机协作」 link) can be undone. Pure: lib/shelfHistoryStore records and replays.
//
// A stop is what a Shelf showed: its page in view and the tab each pane of that page showed, plus the scroll positions
// of those tabs and a name for the button's tooltip. It is recorded when the Shelf moves on to something else:
// - another page comes into view (a Rail click, a component opening on a new page, Alt+1…9), the old page still there;
// - a pane of the page in view switches tabs, the old tab still in that pane (a tab click, a component opening as a
//   new tab). A tab closed or dragged away is not a move: what it showed is gone.
// Back shows the stop again, skipping stops whose page or tabs no longer exist. No 前进 (owner brief: not by default).
// The Settings Shelf has stops of its own: its page params and host, or 「closed」 when a jump opened it.
import type { PageParams } from "../modules/types";
import { activateTab, findPage, findShelf, switchPage, type SideLayout } from "./sideLayout";

/** Stops kept per Shelf; the oldest go first. */
export const SHELF_HISTORY_LIMIT = 30;

/** What a Shelf shows: its page in view and each of its panes' active tab (card id → instance id). */
export interface ShelfView {
  page: string;
  tabs: Readonly<Record<string, string | null>>;
}

/** Scroll offsets of a tab's scrollable boxes, in document order (lib/shelfHistoryStore captures and restores them). */
export type ScrollMarks = readonly number[];

export interface ShelfStop extends ShelfView {
  /** Shown in the back button's tooltip (the tab's or page's name then). */
  label: string;
  /** By instance id; absent = nothing scrolled. */
  scroll?: Readonly<Record<string, ScrollMarks>>;
  /** When the Shelf moved on from it (ms): Alt+← weighs it against a timeline jump (lib/shelfBackInput). */
  at: number;
}

export function viewOfShelf(layout: SideLayout, shelfId: string): ShelfView | null {
  const shelf = findShelf(layout, shelfId);
  const page = shelf ? findPage(layout, shelf.active) : null;
  if (!page) return null;
  return { page: page.id, tabs: Object.fromEntries(page.cards.map((c) => [c.id, c.active])) };
}

/** Whether `shelfId` moved on from `prev` to `next` (see the head): its old view is then a stop. */
export function navigated(prev: SideLayout, next: SideLayout, shelfId: string): boolean {
  const before = findShelf(prev, shelfId);
  const after = findShelf(next, shelfId);
  if (!before?.active || !after?.active) return false;
  if (before.active !== after.active) return !!findPage(next, before.active) && !!findPage(prev, before.active);
  const was = findPage(prev, before.active);
  const now = findPage(next, after.active);
  if (!was || !now) return false;
  return was.cards.some((card) => {
    const then = now.cards.find((c) => c.id === card.id);
    return !!card.active && !!then?.active && then.active !== card.active && then.tabs.includes(card.active);
  });
}

export function sameView(a: ShelfView, b: ShelfView): boolean {
  if (a.page !== b.page) return false;
  const keys = Object.keys(a.tabs);
  return keys.length === Object.keys(b.tabs).length && keys.every((k) => a.tabs[k] === b.tabs[k]);
}

/** `stack` with `stop` on top: the same view as the top replaces it; at most `limit`, the oldest dropped. */
export function pushStop<S>(stack: readonly S[], stop: S, same: (a: S, b: S) => boolean, limit = SHELF_HISTORY_LIMIT): S[] {
  const top = stack[stack.length - 1];
  const kept = top !== undefined && same(top, stop) ? stack.slice(0, -1) : stack;
  return [...kept, stop].slice(-limit);
}

/** A stop can be shown again: its page is still this Shelf's and every tab it showed still exists. */
export function stopValid(layout: SideLayout, shelfId: string, stop: ShelfView): boolean {
  const page = findPage(layout, stop.page);
  if (!page || (page.shelf !== undefined && page.shelf !== shelfId && findShelf(layout, page.shelf))) return false;
  return Object.values(stop.tabs).every((id) => id === null || !!layout.instances[id]);
}

/** The stop back goes to (the newest valid one) and the stack after it; null = nothing to go back to. */
export function backTarget<S>(stack: readonly S[], valid: (stop: S) => boolean): { stop: S; rest: S[] } | null {
  for (let i = stack.length - 1; i >= 0; i--) if (valid(stack[i]!)) return { stop: stack[i]!, rest: stack.slice(0, i) };
  return null;
}

/** `layout` showing `stop` again: its page in view, each pane that still holds the tab it showed back on that tab. */
export function restoreStop(layout: SideLayout, stop: ShelfView, now: number): SideLayout {
  let next = switchPage(layout, stop.page);
  const page = findPage(next, stop.page);
  for (const card of page?.cards ?? []) {
    const id = stop.tabs[card.id];
    if (id && card.active !== id && card.tabs.includes(id)) next = activateTab(next, id, now);
  }
  return next;
}

// ── Settings Shelf ────────────────────────────────────────────────────────────────────────────────

export interface SettingsStop {
  /** The Settings Shelf was closed: back closes it (a jump opened it). */
  closed: boolean;
  params: PageParams;
  /** The host Settings edited (lib/settingsHost; null = the focus host). */
  host: string | null;
  label: string;
  scroll?: ScrollMarks;
  at: number;
}

export interface SettingsView {
  open: boolean;
  params: PageParams;
  host: string | null;
}

const paramsKey = (p: PageParams): string => JSON.stringify(Object.keys(p).sort().map((k) => [k, (p as Record<string, unknown>)[k]]));

export function sameSettings(a: SettingsView, b: SettingsView): boolean {
  if (!a.open || !b.open) return a.open === b.open;
  return a.host === b.host && paramsKey(a.params) === paramsKey(b.params);
}

/**
 * Whether Settings moved on from `prev` to `next`: opened, or another page / sub-page while open. Closing is not, nor
 * is the host alone changing (Settings follows the title bar's host: that is not the owner moving in Settings); a stop
 * keeps the host it showed.
 */
export function settingsNavigated(prev: SettingsView, next: SettingsView): boolean {
  return next.open && (!prev.open || paramsKey(prev.params) !== paramsKey(next.params));
}

export const sameSettingsStop = (a: SettingsStop, b: SettingsStop): boolean =>
  sameSettings({ open: !a.closed, params: a.params, host: a.host }, { open: !b.closed, params: b.params, host: b.host });
