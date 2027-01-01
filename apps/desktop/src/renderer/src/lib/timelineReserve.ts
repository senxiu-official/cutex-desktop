// What the timeline keeps clear for things that stay floating over it (UI review 2026-10-15 #1): the
// boxes a reserving `conversation.overlay` item draws (the status capsule as it is now) and the
// gutter's top entries (书签 / 批注) — only where they cross the reading column. The conversation pads
// the column's top / bottom by the band they take, so the first and the last message (and a card's
// buttons, e.g. 「知道了」) are never under them. Pure; the conversation measures (components/Conversation).

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Bands {
  /** px from the scroller's top edge that floating boxes cover over the column (0 = none). */
  top: number;
  /** px from the scroller's bottom edge. */
  bottom: number;
  /** px from the timeline frame's top the gutter's top entries take over the column: the scroller starts below (leadBand). */
  lead?: number;
}

/**
 * The bands `boxes` take over the column (`column`: the text column's box; `scroller`: the
 * timeline's viewport). A box belongs to the edge its centre is nearer to; boxes beside the column
 * (wide window, gutter) reserve nothing.
 */
export function reservedBands(scroller: Box, column: Box, boxes: readonly Box[]): Bands {
  const out: Bands = { top: 0, bottom: 0 };
  const middle = (scroller.top + scroller.bottom) / 2;
  for (const b of boxes) {
    if (b.right <= column.left || b.left >= column.right || b.bottom <= b.top) continue;
    if (b.bottom <= scroller.top || b.top >= scroller.bottom) continue;
    if ((b.top + b.bottom) / 2 <= middle) out.top = Math.max(out.top, Math.ceil(b.bottom - scroller.top));
    else out.bottom = Math.max(out.bottom, Math.ceil(scroller.bottom - b.top));
  }
  return out;
}

/** Column padding for the bands: the defaults (16 / 32 px) or the band plus a gap. */
export function bandPadding(bands: Bands): { top: number; bottom: number } {
  return { top: bands.top > 0 ? Math.max(16, bands.top + 8) : 16, bottom: bands.bottom > 0 ? Math.max(32, bands.bottom + 12) : 32 };
}

/** The least history (px of the timeline frame) a strip low in the frame leaves (leadBand). */
export const MIN_HISTORY = 96;
/** Room kept under a top card for the quick bar placed below it (its strip and gaps). */
export const STRIP_ROOM = 48;
/** The least a top card is cut to (it scrolls inside). */
export const CARD_MIN = 96;

/**
 * The tallest a card floating at the history's top may be (review 2026-12-18 P2: a tall card and the quick bar under it
 * left the last messages unreadable in a short pane): the frame less where the card starts, the quick bar's room and
 * MIN_HISTORY; never under CARD_MIN (it scrolls inside).
 */
export function topCardMaxHeight(frameHeight: number, top: number): number {
  return Math.max(CARD_MIN, Math.floor(frameHeight - top - STRIP_ROOM - MIN_HISTORY));
}

/**
 * The gutter's top entries over the column (no gutter beside it, lib/gutterLayout topStripMode `row` /
 * `compact`): the timeline starts below them instead of scrolling under them (owner 2026-10-21). px from the
 * timeline frame's top (`frame`) that the strip boxes crossing the column take; 0 = none (they sit beside it).
 * A strip placed lower down — under a floating card at the history's top (start.tryNext), in a narrow pane — counts
 * too: the history then starts below it instead of under it (UI audit 2026-12-17, 04-narrow-gutter-overlap). A strip
 * at the history's bottom is the caller's to leave out (Conversation: data-gutter-top-place="bottom"). At least `keep` px
 * of the frame stay for the history (the conversation adds its 6 px gap within that).
 */
export function leadBand(frame: Box, column: Box, strips: readonly Box[], keep = MIN_HISTORY): number {
  let lead = 0;
  // What the upper half alone takes (the rule before 2026-12-17): never less than that, so a short frame keeps its
  // strip at the top clear as before.
  let upper = 0;
  for (const b of strips) {
    if (b.right <= column.left || b.left >= column.right || b.bottom <= b.top) continue;
    if (b.bottom <= frame.top || b.top >= frame.bottom) continue;
    const take = Math.ceil(b.bottom - frame.top);
    lead = Math.max(lead, take);
    if (b.top < (frame.top + frame.bottom) / 2) upper = Math.max(upper, take);
  }
  // The history never goes under `keep` px for a strip lower down (review 2026-12-18 P2: one low under a tall card left
  // it 0 px tall): that strip overlaps its first lines instead.
  return Math.max(upper, Math.min(lead, frame.bottom - frame.top - keep));
}
