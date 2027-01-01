// Long lists by where they are (docs/ui/long-list.md §0, §3; owner 2026-12-19): a list that shares a page shows its first
// ON_PAGE rows and 「全部（M）›」 to a sub-page (components/ListPreview); a list that is the page is paged
// (components/ListPager): 每页 20 / 50 / 100 / 全部, remembered per list. Changing the filter or the scope goes back to
// page 1; a row a link opened is on screen (its page); a page left empty by a removal falls back to the last page.
import { useState } from "react";
import { matchesFilter } from "./listFilter";
import { ownerWindowOf } from "./ownerWindow";

/** Rows a list shows on a page it shares with other content (a settings card, an overview). */
export const ON_PAGE = 5;
/** The page sizes on offer; 0 = 全部. */
export const PAGE_SIZES = [20, 50, 100, 0] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const DEFAULT_PAGE_SIZE: PageSize = 20;
const SIZE_KEY = "cutex-desktop.listPageSize";

/** Pages for `total` rows (at least 1; 全部 = 1). */
export function pageCount(total: number, size: PageSize): number {
  return size === 0 ? 1 : Math.max(1, Math.ceil(total / size));
}

/** The rows of page `page` (1-based, clamped): [from, to) indices. */
export function pageRange(page: number, size: PageSize, total: number): { page: number; from: number; to: number } {
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pageCount(total, size));
  if (size === 0) return { page: 1, from: 0, to: total };
  const from = (at - 1) * size;
  return { page: at, from, to: Math.min(total, from + size) };
}

/** The page holding row `index` (0-based). */
export function pageOf(index: number, size: PageSize): number {
  return size === 0 || index < 0 ? 1 : Math.floor(index / size) + 1;
}

/** Page buttons: the first, the last, the current one and its neighbours; "gap" where pages are left out. */
export function pageNumbers(current: number, count: number): (number | "gap")[] {
  const out: (number | "gap")[] = [];
  for (let n = 1; n <= count; n++) {
    if (n === 1 || n === count || Math.abs(n - current) <= 1) out.push(n);
    else if (out[out.length - 1] !== "gap") out.push("gap");
  }
  return out;
}

const isPageSize = (v: unknown): v is PageSize => (PAGE_SIZES as readonly unknown[]).includes(v);

/** The page size the owner chose for this list (this device), else the default. */
export function readPageSize(listId: string): PageSize {
  try {
    const all = JSON.parse(globalThis.localStorage?.getItem(SIZE_KEY) ?? "{}") as Record<string, unknown>;
    const v = all[listId];
    return isPageSize(v) ? v : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

export function writePageSize(listId: string, size: PageSize): void {
  try {
    const all = JSON.parse(globalThis.localStorage?.getItem(SIZE_KEY) ?? "{}") as Record<string, unknown>;
    globalThis.localStorage?.setItem(SIZE_KEY, JSON.stringify({ ...all, [listId]: size }));
  } catch {
    // storage full / unavailable: the size is only not remembered
  }
}

export type PagedList<T> = {
  query: string;
  setQuery(query: string): void;
  /** Every row, before the filter. */
  total: number;
  /** The rows the filter keeps, in order. */
  matched: readonly T[];
  /** The rows of the current page. */
  rows: readonly T[];
  page: number;
  pages: number;
  setPage(page: number): void;
  size: PageSize;
  setSize(size: PageSize): void;
  /** Index (0-based, in `matched`) of the first row on the page. */
  from: number;
  /** What the rows are a view of (filter, range, order, size): when it changes, ListSubPage goes back to its first row. */
  view: string;
};

/**
 * A list that is its page: order, filter and pages. `id`: the list's name for its remembered page size (another id reads
 * its own). `text`: what the filter matches (the words a person sees). `scope`: the list's own range (「在用 / 已归档」);
 * `order`: a stable name of the order when it can change. Any change of filter, range, order or page size starts at page
 * 1 (review 3dd355ca4 P2-1: going back to an earlier filter or range does not bring its old page back). A page left past
 * the end is the last page from then on (41 → 40 → 41 rows stays on page 2). `reveal` + `revealKey`: when `revealKey`
 * changes, the page turns to the row `reveal` picks, clearing a filter that hides it.
 */
export function usePagedList<T>(items: readonly T[], { id, text, compare, scope = "", order = "", reveal, revealKey = null }: {
  id: string;
  text(item: T): readonly (string | null | undefined)[];
  compare?: (a: T, b: T) => number;
  scope?: string;
  order?: string;
  reveal?(item: T): boolean;
  revealKey?: string | null;
}): PagedList<T> {
  const [queryState, setQuery] = useState("");
  let query = queryState;
  const [sized, setSized] = useState(() => ({ id, size: readPageSize(id) }));
  const size = sized.id === id ? sized.size : readPageSize(id);
  if (sized.id !== id) setSized({ id, size });
  const [revealed, setRevealed] = useState<string | null>(null);
  const ordered = compare ? [...items].sort(compare) : items;
  let matched = query.trim() ? ordered.filter((item) => matchesFilter(query, ...text(item))) : ordered;
  // A row a link opened (once per link): a filter that hides it is cleared (a range that does not hold it is the caller's
  // to change), and its page is shown. Render-time state updates (React's "storing information from previous renders").
  let revealPage: number | null = null;
  if (reveal && revealKey !== null && revealKey !== revealed && ordered.some(reveal)) {
    if (!matched.some(reveal)) { query = ""; matched = ordered; setQuery(""); }
    revealPage = pageOf(matched.findIndex(reveal), size);
    setRevealed(revealKey);
  }
  // The page belongs to one view (list, filter, range, order, size). The page actually shown is what is kept.
  const view = JSON.stringify([id, query, scope, order, size]);
  const [at, setAt] = useState({ view, page: 1 });
  const range = pageRange(revealPage ?? (at.view === view ? at.page : 1), size, matched.length);
  if (at.view !== view || at.page !== range.page) setAt({ view, page: range.page });
  return {
    query, setQuery, total: items.length, matched,
    rows: matched.slice(range.from, range.to),
    page: range.page, pages: pageCount(matched.length, size),
    setPage: (page) => setAt({ view, page }),
    size,
    setSize: (next) => { setSized({ id, size: next }); writePageSize(id, next); },
    from: range.from,
    view: JSON.stringify([query, scope, order, size]),
  };
}

/** The start of a paged list: a ListSubPage, or the element a list on a card or page marks with `data-list-top` (its
 *  rows and pager inside; review e86a1cf04 P2-4). */
export const LIST_TOP = "[data-list-subpage],[data-list-top]";

/** After another page or view of a list (ListSubPage, or one marked `data-list-top`): back to its first row when it is
 *  scrolled past its top (under a ListSubPage's sticky bar, else above its scroller's top). Only that list's scroller
 *  moves; focus is not moved. */
export function scrollListTop(from: Element | null): void {
  const top = from?.closest(LIST_TOP);
  if (!top) return;
  const bar = top.querySelector("[data-list-subpage-bar]");
  const limit = bar ? bar.getBoundingClientRect().top : scrollerTop(top);
  if (top.getBoundingClientRect().top < limit - 1) top.scrollIntoView?.({ block: "start" });
}

/** A list opened in place (「全部」 on a card: the in-place list with its 返回) marks its start with this. */
export const IN_PLACE_LIST = "[data-in-place-list]";

/**
 * A list just opened in place starts at its first row (review adabe3fc2 P2/P3): the card's five rows became the whole
 * list, and the browser kept what was under the card where it was, so the view showed the list's end (or its seventh
 * row). When its start is above its scroller's top or below its bottom, the start goes to the top.
 */
export function revealListStart(start: Element): void {
  const top = start.getBoundingClientRect().top;
  const view = scrollerBox(start);
  if (top < view.top - 1 || top > view.bottom - 1) start.scrollIntoView?.({ block: "start" });
}

/** The top of the nearest scrolling ancestor (the window's top when none). */
function scrollerTop(el: Element): number {
  return scrollerBox(el).top;
}

function scrollerBox(el: Element): { top: number; bottom: number } {
  const win = ownerWindowOf(el);
  for (let at = el.parentElement; at; at = at.parentElement) {
    if (/(auto|scroll)/.test(win.getComputedStyle(at).overflowY)) {
      const box = at.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom };
    }
  }
  return { top: 0, bottom: win.innerHeight };
}

/**
 * Whether `el` is wholly readable where it is in its list (review 560029caf P2-3): inside its scroller, below the list's
 * sticky bar and any group title stuck under it, above the sticky pager. An element without a layout (zero height) counts
 * as readable: nothing to judge.
 */
export function readableInList(el: Element, bounds?: Map<Element | Document, { scroller: Element | null; top: number; bottom: number }>): boolean {
  const r = el.getBoundingClientRect();
  if (!r.height) return true;
  const win = ownerWindowOf(el);
  let top = 0, bottom = win.innerHeight;
  let scroller: Element | null = null;
  for (let at = el.parentElement; at; at = at.parentElement) {
    if (!/(auto|scroll)/.test(win.getComputedStyle(at).overflowY)) continue;
    scroller = at;
    break;
  }
  const list = el.closest(LIST_TOP);
  const key = list ?? scroller ?? el.ownerDocument;
  const saved = bounds?.get(key);
  if (saved && saved.scroller === scroller) return r.top >= saved.top - 0.5 && r.bottom <= saved.bottom + 0.5;
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom);
  }
  // A card's failure notes stuck at the top of the view cover the rows under them (review 1803b20c1 P2: a second
  // failure under an opened note was taken as readable).
  for (const note of (scroller ?? el.ownerDocument).querySelectorAll("[data-failed-away]")) {
    if (note.contains(el)) continue;
    const n = note.getBoundingClientRect();
    if (n.height && n.top <= top + 1 && n.bottom > top) top = n.bottom;
  }
  const bar = list?.querySelector("[data-list-subpage-bar]")?.getBoundingClientRect();
  if (bar) top = Math.max(top, bar.bottom);
  for (const head of list?.querySelectorAll("[data-list-group]") ?? []) {
    const h = head.getBoundingClientRect();
    if (h.top <= top + 1 && h.bottom > top) top = h.bottom;
  }
  const pager = list?.querySelector("[data-list-pager]")?.getBoundingClientRect();
  if (pager && pager.height) bottom = Math.min(bottom, pager.top);
  bounds?.set(key, { scroller, top, bottom });
  return r.top >= top - 0.5 && r.bottom <= bottom + 0.5;
}
