// Scroll positions of a view's scrollable boxes (lib/shelfHistory ScrollMarks): read before a Shelf moves on, put back
// when 返回上一页 shows that view again (its tab may have unmounted meanwhile, so its boxes are new and fill in late).
// The boxes are the ones the app's styles make scrollable (overflow-*-auto / scroll classes, the settings shell's
// scroller), in document order; only their vertical offset is kept.

const SCROLLERS = '[class*="overflow-y-auto"], [class*="overflow-auto"], [class*="overflow-y-scroll"], [data-settings-shell-scroll]';

function scrollersOf(root: Element): HTMLElement[] {
  const all = root.matches(SCROLLERS) ? [root, ...root.querySelectorAll(SCROLLERS)] : [...root.querySelectorAll(SCROLLERS)];
  return all.filter((el): el is HTMLElement => "scrollTop" in el);
}

/** The offsets of `root`'s scrollable boxes; null when none is scrolled (nothing to put back). */
export function scrollMarksOf(root: Element | null): number[] | null {
  if (!root) return null;
  const marks = scrollersOf(root).map((el) => Math.round(el.scrollTop));
  return marks.some((m) => m > 0) ? marks : null;
}

export type ScrollMarksCancel = () => void;

/** How long a restore waits for the view's content to be tall enough (ms). */
export const RESTORE_WAIT_MS = 1500;

/**
 * Puts `marks` back on the boxes of the element `find` returns, each frame until every scrolled box reached its offset
 * or RESTORE_WAIT_MS passed (content arriving late: a list read from the host). Stops early when the owner scrolls
 * one of them themselves. Returns a cancel.
 */
export function restoreScrollMarks(find: () => Element | null, marks: readonly number[], win: Window = window): ScrollMarksCancel {
  const until = performance.now() + RESTORE_WAIT_MS;
  let frame = 0;
  let stopped = false;
  const set = new WeakMap<HTMLElement, number>();
  const step = () => {
    if (stopped) return;
    const root = find();
    let done = false;
    if (root) {
      const boxes = scrollersOf(root);
      if (boxes.length >= marks.length) {
        done = true;
        marks.forEach((mark, i) => {
          const el = boxes[i]!;
          const last = set.get(el);
          // Moved since we set it: the owner is scrolling; leave it.
          if (last !== undefined && Math.abs(el.scrollTop - last) > 2) return;
          if (Math.abs(el.scrollTop - mark) <= 1) return;
          el.scrollTop = mark;
          set.set(el, el.scrollTop);
          if (Math.abs(el.scrollTop - mark) > 1) done = false;
        });
      }
    }
    if (!done && performance.now() < until) frame = win.requestAnimationFrame(step);
  };
  frame = win.requestAnimationFrame(step);
  return () => {
    stopped = true;
    win.cancelAnimationFrame(frame);
  };
}
