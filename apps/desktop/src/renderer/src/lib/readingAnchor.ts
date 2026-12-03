// Older history above what the owner is reading (owner 2026-11-29): when earlier turns are put above the rows on screen
// — a host page landing (Conversation) or the render window widening (Timeline's 「显示更早的回合」) — the row being
// read stays exactly where it is on screen. The anchor is the first row fully in view (else the first one in view) and
// its offset from the scroller's top; after the prepend the scroller moves by however far that row moved, and keeps
// doing so while the new rows settle (images, folds, measured heights) until the owner scrolls or it times out.
import { createContext, useContext } from "react";

export interface ReadingAnchor { row: HTMLElement; offset: number }

/** The timeline rows (`data-tl-row`) of `col`, top to bottom. */
function rows(col: HTMLElement): HTMLElement[] {
  return [...col.querySelectorAll<HTMLElement>("[data-tl-row]")];
}

/** The row the owner is reading in `scroller` (its column `col`): the first fully in view, else the first in view. */
export function captureReadingRow(scroller: HTMLElement, col: HTMLElement): ReadingAnchor | null {
  const box = scroller.getBoundingClientRect();
  let partial: ReadingAnchor | null = null;
  for (const row of rows(col)) {
    const r = row.getBoundingClientRect();
    if (!r.height || r.bottom <= box.top) continue;
    if (r.top >= box.bottom) break;
    if (r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5) return { row, offset: r.top - box.top };
    partial ??= { row, offset: r.top - box.top };
  }
  return partial;
}

/** Moves `scroller` so the anchored row is back at its offset; false once the row left the document. */
export function restoreReadingRow(scroller: HTMLElement, anchor: ReadingAnchor): boolean {
  if (!anchor.row.isConnected) return false;
  const delta = anchor.row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - anchor.offset;
  if (Math.abs(delta) >= 0.5) scroller.scrollTop += delta;
  return true;
}

/** How long a restored anchor keeps following the rows above it as they settle. */
export const SETTLE_MS = 1500;

/**
 * Keeps `anchor` in place while `col` changes size (rows above settling) for `ms`, until `stop()`, `cancelled()` (stuck to the
 * bottom again) or new input that scrolls (wheel, touch, a press or a key after it started: the owner moved on).
 * `observe`: a ResizeObserver factory (the owner window's).
 */
export function settleReadingRow(scroller: HTMLElement, col: HTMLElement, anchor: ReadingAnchor, observe: (cb: () => void) => { observe(el: Element): void; disconnect(): void },
  cancelled: () => boolean, ms = SETTLE_MS, now: () => number = () => performance.now()): () => void {
  const until = now() + ms;
  let done = false;
  const ro = observe(() => {
    if (done) return;
    if (cancelled() || now() > until || !restoreReadingRow(scroller, anchor)) stop();
  });
  // The column grows or shrinks with any row above settling.
  ro.observe(col);
  const win = scroller.ownerDocument.defaultView;
  const opts = { capture: true, passive: true } as const;
  const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  for (const type of inputs) win?.addEventListener(type, stop, opts);
  function stop() {
    if (done) return;
    done = true;
    ro.disconnect();
    for (const type of inputs) win?.removeEventListener(type, stop, opts);
  }
  return stop;
}

/** What Timeline asks of its scroller (Conversation) around a prepend of its own (the render window widening). */
export interface PrependAnchor {
  /** Note the row being read, just before older rows go above it. */
  before(): void;
  /** After the commit: put that row back (and follow it while the new rows settle). */
  after(): void;
}
export const PrependAnchorContext = createContext<PrependAnchor | null>(null);
export const usePrependAnchor = (): PrependAnchor | null => useContext(PrependAnchorContext);
