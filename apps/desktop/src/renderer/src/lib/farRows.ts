// Long conversations skip what is far off screen (#19, docs/research/perf-baseline-20261020.md §10). Each timeline row
// (`[data-tl-row]`, a direct child of `[data-timeline-root]`) more than FAR_MARGIN viewport heights above or
// below the visible part gets `data-tl-far`: styles.css then gives it `content-visibility: hidden`, so the
// browser skips its style, layout and paint and lays it out at its last real size (`contain-intrinsic-size:
// auto`, on every row so the size is remembered while it shows). Rows nearer than that render as before, so
// nothing comes into view half-drawn and nothing on screen changes height (no jumps).
// `hidden`, not `auto`: an `auto` row the browser decides to draw is still self-contained (its children's
// margins stop collapsing with the neighbours'), and its remembered size then counts them twice. What `auto`
// would have kept drawn is handled here: a row with the selection or the focus is never far, and a jump into a
// far row draws it first (drawRow). The app has no browser find-in-page.
import { useEffect, type RefObject } from "react";
import { intersectionObserverFor, isElement, isHTMLElement } from "./ownerWindow";
import { resizing } from "./columnGlide";

/** How far (in heights of the scrolling box) rows stay fully drawn, above and below what shows. */
export const FAR_MARGIN = 2;
export const ROW_ATTR = "data-tl-row";
export const FAR_ATTR = "data-tl-far";

/** The row `el` is in, drawn again now (a jump scrolls to something inside it: its real layout first). */
export function drawRow(el: Element): void {
  const row = el.closest(`[${FAR_ATTR}]`);
  if (isHTMLElement(row)) near(row);
}

/** Whether the row holds the selection (non-empty) or the focus: it stays drawn. */
function inUse(el: HTMLElement): boolean {
  const doc = el.ownerDocument;
  if (el.contains(doc.activeElement)) return true;
  const sel = doc.getSelection();
  return !!sel && !sel.isCollapsed && sel.rangeCount > 0 && sel.getRangeAt(0).intersectsNode(el);
}

// A jump, selection or scroll may draw a row still outside the observer margin. Such a row
// need not cross the margin again, so include it in its own list's next idle check.
const pendingByList = new WeakMap<HTMLElement, Set<HTMLElement>>();

function near(el: HTMLElement): void {
  if (!el.hasAttribute(FAR_ATTR)) return;
  if (el.parentElement) pendingByList.get(el.parentElement)?.add(el);
  el.removeAttribute(FAR_ATTR);
  el.style.marginTop = "";
  el.style.marginBottom = "";
  el.style.containIntrinsicBlockSize = "";
}

/**
 * The space above and below each row as laid out now. A skipped row contains its children's margins, which
 * otherwise collapse with the neighbour's (a message's `my-*`): the timeline would lose ~8 px per far row and
 * move whenever a row turns far or near. The far row takes those gaps as its own margins instead — they
 * collapse with the neighbour's exactly as before, so nothing moves.
 */
export function farGaps(list: HTMLElement, rows: readonly HTMLElement[]): [number, number][] {
  if (!rows.length) return [];
  let box: { top: number; bottom: number } | null = null;
  const inner = () => {
    if (!box) {
      const r = list.getBoundingClientRect();
      const cs = getComputedStyle(list);
      box = { top: r.top + parseFloat(cs.borderTopWidth) + parseFloat(cs.paddingTop), bottom: r.bottom - parseFloat(cs.borderBottomWidth) - parseFloat(cs.paddingBottom) };
    }
    return box;
  };
  // A sibling without a box (`display: none`, e.g. a turn's empty attachments list under `empty:hidden`) takes
  // no part in the margin collapsing and its rect is all zeros (top 0 = the viewport's top): measuring to it
  // gave a far row a margin the size of its distance to the window top, the height jumped on every far / near
  // switch, and the scroll that followed re-armed the switch (the timeline shook every ~350 ms while idle).
  const boxed = (sib: Element | null, step: (e: Element) => Element | null): Element | null => {
    while (sib && getComputedStyle(sib).display === "none") sib = step(sib);
    return sib;
  };
  return rows.map((el) => {
    const r = el.getBoundingClientRect();
    const prev = boxed(el.previousElementSibling, (e) => e.previousElementSibling);
    const next = boxed(el.nextElementSibling, (e) => e.nextElementSibling);
    const top = prev ? r.top - prev.getBoundingClientRect().bottom : r.top - inner().top;
    const bottom = next ? next.getBoundingClientRect().top - r.bottom : inner().bottom - r.bottom;
    return [Math.max(0, Math.round(top * 100) / 100), Math.max(0, Math.round(bottom * 100) / 100)];
  });
}

/** While scrolling, rows this many heights of the scrolling box above and below what shows are drawn. */
export const SCROLL_MARGIN = 1;
/** After a jump of more than a screen (a thumb drag, a programmatic jump): only what shows (in screens around it). Each
 * frame of such a drag lands on rows never drawn; 0.25 screen more cost the 41-step drag ~44 ms p95 frames, 0 ~19–31. */
export const JUMP_MARGIN = 0;

/** Whether `el` has a layout box (a `display: none` sibling reports an all-zero rect). */
const boxed = (el: Element) => (el.ownerDocument.defaultView ?? window).getComputedStyle(el).display !== "none";

/**
 * The far rows of `list` that overlap [top, bottom] (viewport coordinates), drawn now. Rows are in document order,
 * so a binary search finds the first; a far row keeps its real size, so drawing it moves nothing.
 */
export function drawRowsIn(list: HTMLElement, top: number, bottom: number): void {
  const rows = list.children;
  // The first boxed child at or after `i` (null: none left), so the search never measures a zero rect.
  const boxedFrom = (i: number): number | null => {
    for (; i < rows.length; i++) if (boxed(rows[i]!)) return i;
    return null;
  };
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const at = boxedFrom(mid);
    if (at === null || at >= hi) { hi = mid; continue; }
    if (rows[at]!.getBoundingClientRect().bottom < top) lo = at + 1;
    else hi = mid;
  }
  // All reads first (layout stays clean), then the writes.
  const draw: HTMLElement[] = [];
  for (let i = lo; i < rows.length; i++) {
    const el = rows[i]!;
    if (!boxed(el)) continue;
    if (el.getBoundingClientRect().top > bottom) break;
    if (isHTMLElement(el) && el.hasAttribute(FAR_ATTR)) draw.push(el);
  }
  for (const el of draw) near(el);
}

/**
 * The far rows within `ahead` px plus `screens` heights of the scrolling box `root` around what shows, drawn now.
 * Only those (perf 2026-12-01): drawing every far row of a 400-turn history on the first scroll event restyled and
 * laid out ~4,000 rows in one frame (~170 ms) and kept the whole timeline drawn for the gesture.
 */
export function drawNearRows(root: HTMLElement, list: HTMLElement, ahead: number, screens = SCROLL_MARGIN): void {
  const view = root.getBoundingClientRect();
  const margin = view.height * screens + Math.max(0, ahead);
  drawRowsIn(list, view.top - margin, view.bottom + margin);
}

/** How far a wheel event will scroll, in px (its default runs after the listener). */
function wheelReach(e: WheelEvent, height: number): number {
  const delta = Math.max(Math.abs(e.deltaY), Math.abs(e.deltaX));
  return e.deltaMode === 2 ? delta * height : e.deltaMode === 1 ? delta * 40 : delta;
}

/** Keep rows drawn throughout a scroll gesture: compositor scrolling can enter a hidden row
 * before IntersectionObserver gets a main-thread turn, even with its two-screen buffer. Each wheel, key and scroll
 * event draws the far rows within SCROLL_MARGIN heights (plus a wheel's reach) of what shows (drawNearRows); a scroll
 * that jumped more than a screen since the last one draws only JUMP_MARGIN around it (each frame of a fast thumb drag
 * lands on rows never drawn: their style, layout and paint are that frame's work). Home / End draw FAR_MARGIN screens
 * at that end. Drawn rows stay drawn until the gesture is over. Not for the scrolls of a
 * width drag (lib/columnGlide resizing): there the history only scrolls from Conversation's observer, to stay at
 * the bottom / keep its rows up, so no far row comes into view — yet drawing them all restyled and laid out the
 * whole timeline, and kept it drawn for every step of the drag (perf/shelf-divider-drag). */
export function watchFarRowsScroll(root: HTMLElement, list: HTMLElement, recheck: () => void): { active: () => boolean; stop: () => void } {
  const win = root.ownerDocument.defaultView!;
  let active = false;
  let timer: number | undefined;
  let lastTop = root.scrollTop;
  const onScroll = (draw: () => void) => {
    active = true;
    draw();
    win.clearTimeout(timer);
    timer = win.setTimeout(() => { active = false; recheck(); }, 250);
  };
  const toEnd = (end: "start" | "end") => () => {
    const box = list.getBoundingClientRect();
    const reach = root.clientHeight * FAR_MARGIN;
    if (end === "start") drawRowsIn(list, box.top, box.top + reach);
    else drawRowsIn(list, box.bottom - reach, box.bottom);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Home" || e.key === "End") onScroll(toEnd(e.key === "Home" ? "start" : "end"));
    else if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", " "].includes(e.key)) onScroll(() => drawNearRows(root, list, root.clientHeight));
  };
  const onWheel = (e: WheelEvent) => onScroll(() => drawNearRows(root, list, wheelReach(e, root.clientHeight)));
  const onTouch = () => onScroll(() => drawNearRows(root, list, root.clientHeight));
  root.addEventListener("wheel", onWheel, { capture: true, passive: true });
  root.addEventListener("touchmove", onTouch, { capture: true, passive: true });
  const onScrollEvent = () => {
    const top = root.scrollTop;
    const moved = Math.abs(top - lastTop);
    lastTop = top;
    if (!resizing()) onScroll(() => drawNearRows(root, list, 0, moved > root.clientHeight ? JUMP_MARGIN : SCROLL_MARGIN));
  };
  root.addEventListener("scroll", onScrollEvent, { passive: true });
  root.addEventListener("keydown", onKey, true);
  return {
    active: () => active,
    stop() {
      win.clearTimeout(timer);
      root.removeEventListener("wheel", onWheel, true);
      root.removeEventListener("touchmove", onTouch, true);
      root.removeEventListener("scroll", onScrollEvent);
      root.removeEventListener("keydown", onKey, true);
    },
  };
}

/** Marks far rows of `content` (inside the scrolling box `scroller`) while mounted. */
export function useFarRows(scroller: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = scroller.current;
    const list = content.current;
    if (!root || !list) return;
    // The scroller's own window (a desk window's, multi-window): its observer, its selection.
    const doc = root.ownerDocument;
    const pending = new Set<HTMLElement>();
    let scrolling: ReturnType<typeof watchFarRowsScroll> | undefined;
    const io = intersectionObserverFor(
      root,
      (entries) => {
        // All reads first (the layout is clean here), then the writes.
        const far: HTMLElement[] = [];
        for (const entry of entries) {
          const row = entry.target as HTMLElement;
          if (row.parentElement !== list || entry.isIntersecting || row.hasAttribute(FAR_ATTR)) continue;
          if (scrolling?.active() || inUse(row)) pending.add(row);
          else far.push(row);
        }
        const gaps = farGaps(list, far);
        // Plain visible rows do not have an auto-size cache yet. Keep their real height,
        // rather than the stylesheet's 120px fallback, on the first hide too.
        const heights = far.map((el) => el.getBoundingClientRect().height);
        for (const e of entries) if (e.isIntersecting && e.target.parentElement === list) {
          near(e.target as HTMLElement);
          pending.delete(e.target as HTMLElement);
        }
        far.forEach((el, i) => {
          pending.delete(el);
          el.style.containIntrinsicBlockSize = `${heights[i]}px`;
          el.style.marginTop = `${gaps[i]![0]}px`;
          el.style.marginBottom = `${gaps[i]![1]}px`;
          el.setAttribute(FAR_ATTR, "");
        });
      },
      { root, rootMargin: `${FAR_MARGIN * 100}% 0px` },
    );
    if (!io) return;
    pendingByList.set(list, pending);
    const recheck = () => {
      if (scrolling?.active()) return;
      for (const child of pending) {
        if (child.parentElement === list && inUse(child)) continue;
        pending.delete(child);
        if (child.parentElement !== list || !child.hasAttribute(ROW_ATTR)) continue;
        io.unobserve(child);
        io.observe(child);
      }
    };
    scrolling = watchFarRowsScroll(root, list, recheck);
    const watch = (node: Node) => isHTMLElement(node) && node.hasAttribute(ROW_ATTR) && io.observe(node);
    for (const child of list.children) watch(child);
    // Rows come and go (streaming, older turns, another agent in this column): only the list's own children.
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        r.addedNodes.forEach(watch);
        r.removedNodes.forEach((n) => {
          if (!isHTMLElement(n)) return;
          pending.delete(n);
          io.unobserve(n);
        });
      }
    });
    mo.observe(list, { childList: true });
    // A selection reaching into far rows (a long drag, Ctrl+A) draws them, so copying gets their text.
    const onSelection = () => {
      recheck();
      const sel = doc.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      if (!range.intersectsNode(list)) return;
      for (const el of list.querySelectorAll<HTMLElement>(`[${FAR_ATTR}]`)) if (range.intersectsNode(el)) near(el);
    };
    doc.addEventListener("selectionchange", onSelection);
    // Focus moving into a far row (Tab, a programmatic focus): draw it.
    const onFocus = (e: FocusEvent) => isElement(e.target) && drawRow(e.target);
    list.addEventListener("focusin", onFocus);
    list.addEventListener("focusout", recheck);
    return () => {
      pendingByList.delete(list);
      doc.removeEventListener("selectionchange", onSelection);
      list.removeEventListener("focusin", onFocus);
      list.removeEventListener("focusout", recheck);
      scrolling.stop();
      mo.disconnect();
      io.disconnect();
      for (const el of list.querySelectorAll<HTMLElement>(`[${FAR_ATTR}]`)) near(el);
    };
  }, [scroller, content]);
}
