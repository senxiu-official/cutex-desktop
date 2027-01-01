// 会话中的表格 (owner 2026-12-15; components/MarkdownTableToggles): the DOM side of a chat table's own 展开 / 收起.
// streamdown caps a table's scroll box with an inline max-height (tableMaxHeight); `data-table-open` on its wrapper
// lifts it (styles.css). The toggle keeps its own button where it was, so the timeline does not jump.

export const TABLE_WRAPPER = '[data-streamdown="table-wrapper"]';
export const TABLE_OPEN_ATTR = "data-table-open";

/** The wrappers under a Markdown root (not streamdown's fullscreen copy, which is portalled elsewhere). */
export function tableWrappers(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABLE_WRAPPER));
}

/** The box that scrolls the table (the table's parent inside the wrapper). */
export function tableScroller(wrapper: HTMLElement): HTMLElement | null {
  return wrapper.querySelector<HTMLElement>(":scope > div > table")?.parentElement ?? null;
}

/** The scroll box cuts the table off vertically (more than a pixel of rounding). */
export function tableCut(scroller: HTMLElement): boolean {
  return scroller.scrollHeight - scroller.clientHeight > 1;
}

/** The nearest ancestor that scrolls vertically (the conversation's history), or null. */
export function verticalScrollParent(el: HTMLElement): HTMLElement | null {
  const view = el.ownerDocument.defaultView;
  for (let p = el.parentElement; p; p = p.parentElement) {
    const y = view?.getComputedStyle(p).overflowY;
    if ((y === "auto" || y === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * Run `change` (a layout change) and scroll the nearest scrolling ancestor back by however far `anchor` moved, so the
 * element under the pointer stays put. While the history follows its bottom this lands at the new bottom too.
 */
export function keepInPlace(anchor: HTMLElement, change: () => void): void {
  const scroller = verticalScrollParent(anchor);
  const before = anchor.getBoundingClientRect().top;
  change();
  const moved = anchor.getBoundingClientRect().top - before;
  if (scroller && Math.abs(moved) >= 0.5) scroller.scrollTop += moved;
}
