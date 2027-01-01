// The 需要你 list (components/NeedsYou): a page of rows at most (owner 2026-11-05: past a maximum height it pages
// instead of growing).

/** Rows per page: six 44 px rows keep the panel under about 22 rem. */
export const NEEDS_PAGE_SIZE = 6;

/** The list's height while it pages: a full page of rows (`h-11` each) and its bottom padding (`pb-1.5`), so the last,
 *  shorter page leaves space instead of shrinking (owner 2026-12-26: the panel, anchored at its bottom, moved its top
 *  edge and pager on every page turn). It may still shrink in a short window (flex-shrink; the list scrolls then). */
export const NEEDS_PAGED_LIST_HEIGHT = `calc(${NEEDS_PAGE_SIZE} * 2.75rem + 0.375rem)`;

/** One page of `items`; `requested` is clamped when the list shrinks under it. */
export function needsPage<T>(items: readonly T[], requested: number) {
  const pages = Math.max(1, Math.ceil(items.length / NEEDS_PAGE_SIZE));
  const page = Math.max(0, Math.min(requested, pages - 1));
  return { page, pages, rows: items.slice(page * NEEDS_PAGE_SIZE, (page + 1) * NEEDS_PAGE_SIZE) };
}
