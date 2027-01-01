import { foldHeld } from "./foldHysteresis";

/** The Shelf Rail's width (page buttons; outer or inner edge of its Shelf): narrow, icons only. */
export const RAIL_NARROW = 40;
/** 「Rail 显示文字」 (owner 2026-12-14, preview layout-tray-rail ④): icon + page name, ellipsis when it does not fit. */
export const RAIL_WIDE = 104;
/**
 * The Shelf Rail's width now (a live binding: lib/railLabels sets it from 外观 and the window's width before the
 * row renders). An empty Shelf's rail and the workspace rail stay narrow (NARROW_RAIL_BOX).
 */
export let RAIL_WIDTH = RAIL_NARROW;

export const CARD_HEADER = 36;
export const CARD_GAP = 8;
/**
 * Between two panes of a Shelf page: the standard gap (Rail look A, owner 2026-10-23: each pane its own rounded card
 * on the Rail; components/side/shelfCard.css). Was a 1 px line inside one card (design 009) — the lower pane then
 * read as laid over the upper one.
 */
export const SHELF_PANE_GAP = CARD_GAP;
export const MIN_CARD_HEIGHT = 120;
/** Below MIN_CONVERSATION + MIN_SIDE of work area the right side becomes a drawer over the conversation. */
export const MIN_CONVERSATION = 360;
export const MIN_SIDE = 260;
export const DRAWER_MARGIN = 48;

// ── Heights (§18.4) ───────────────────────────────────────────────────────────────────────────

export interface CardBox {
  /** Header only (collapsed by the user or folded for lack of room). */
  folded: boolean;
  height: number;
}

/**
 * Pixel heights of a page's visible cards in `total` px (gaps of CARD_GAP between them). One card
 * takes everything (no collapse). Collapsed cards get the header; the expanded ones share the rest
 * by their sizes, each at least its min height (a card whose share is under its min gets its min, the
 * room taken from the others by their sizes). A card folds for lack of room only when the expanded
 * cards' minimums do not fit; then the bottom ones fold first (owner 2026-10-27, fix/shelf-collapse-again:
 * a share under the min used to fold the card although the page had room — a gap dragged to its limit
 * folded the pane at once, a shorter window folded a pane that had 200 px).
 */
export function cardHeights(cards: readonly { size: number; collapsed: boolean; minHeight?: number }[], total: number, gap = CARD_GAP): CardBox[] {
  const n = cards.length;
  if (!n) return [];
  if (n === 1) return [{ folded: false, height: Math.max(0, total) }];
  const room = Math.max(0, total - gap * (n - 1));
  const folded = cards.map((c) => c.collapsed);
  if (folded.every(Boolean)) folded[0] = false; // keep one open: the page would be all headers
  const minOf = (k: number) => cards[k]!.minHeight ?? MIN_CARD_HEIGHT;
  for (;;) {
    const open = cards.map((_, k) => k).filter((k) => !folded[k]);
    const left = room - CARD_HEADER * (n - open.length);
    // Half a pixel of slack: shares stored at a min (a gap dragged to its limit) come back a hair under it.
    if (open.length > 1 && open.reduce((a, k) => a + minOf(k), 0) > left + 0.5) {
      folded[open[open.length - 1]!] = true; // the bottom expanded card folds first
      continue;
    }
    const heights = new Map<number, number>();
    if (open.length <= 1) for (const k of open) heights.set(k, Math.max(CARD_HEADER, left));
    else {
      // Shares of what is left; a card under its min is held at its min and the others share the rest, until none is under.
      const held = new Set<number>();
      for (;;) {
        const free = open.filter((k) => !held.has(k));
        const rest = left - [...held].reduce((a, k) => a + minOf(k), 0);
        const sum = free.reduce((a, k) => a + Math.max(cards[k]!.size, 0.0001), 0);
        const under = free.filter((k) => (rest * Math.max(cards[k]!.size, 0.0001)) / sum < minOf(k));
        if (!under.length || under.length === free.length) {
          for (const k of held) heights.set(k, minOf(k));
          for (const k of free) heights.set(k, (Math.max(0, rest) * Math.max(cards[k]!.size, 0.0001)) / sum);
          break;
        }
        for (const k of under) held.add(k);
      }
    }
    return cards.map((_, k) => (folded[k] ? { folded: true, height: CARD_HEADER } : { folded: false, height: heights.get(k)! }));
  }
}

/** Shares after dragging the gap between cards a and b (indices into `sizes`) by `dy` px of `room` px. */
export function dragGap(sizes: readonly number[], a: number, b: number, dy: number, room: number, minShare: number): number[] {
  const out = [...sizes];
  const total = out[a]! + out[b]!;
  const delta = room > 0 ? dy / room : 0;
  const na = Math.min(total - minShare, Math.max(minShare, out[a]! + delta));
  out[a] = na;
  out[b] = total - na;
  return out;
}

/**
 * Stored sizes that open folded card `f` (collapsed, or folded for lack of room by cardHeights) at `want` px, the
 * room taken from the open card `donor`; the other open cards keep their heights. `want` is clamped to [f's min,
 * what the donor can give down to its min]; null when that is not even f's min (the page is too short) or nothing
 * is measured yet. Pass f's and every open card's result to setCardSizes (and clear f's collapsed).
 */
export function unfoldSizes(cards: readonly { size: number }[], boxes: readonly CardBox[], f: number, donor: number, want: number, mins: { f: number; donor: number }): number[] | null {
  const open = boxes.map((_, k) => k).filter((k) => !boxes[k]!.folded);
  if (!boxes[f]?.folded || !open.includes(donor)) return null;
  const sum = open.reduce((a, k) => a + Math.max(cards[k]!.size, 0.0001), 0);
  const px = open.reduce((a, k) => a + boxes[k]!.height, 0);
  if (px <= 0 || sum <= 0) return null;
  // +1 px: cardHeights compares against the min with floats; a share exactly at the min could fold again.
  const room = boxes[donor]!.height + boxes[f]!.height - (mins.donor + 1);
  const h = Math.min(Math.max(want, mins.f + 1), room);
  if (h < mins.f + 1) return null;
  const unit = sum / px;
  // The open cards' shares as drawn (one held at its min by cardHeights is drawn taller than its share).
  const out = cards.map((c, k) => (open.includes(k) ? boxes[k]!.height * unit : c.size));
  out[f] = h * unit;
  out[donor] = (boxes[donor]!.height + boxes[f]!.height - h) * unit;
  return out;
}

// ── Geometry (§18.3 widths, narrow windows) ─────────────────────────────────────────────────────

/** What the conversations and the tool area each need at least (step 4 minSize: every column ≥ its minimum width). */
export interface FrameMins {
  conversation: number;
  side: number;
}

const DEFAULT_MINS: FrameMins = { conversation: MIN_CONVERSATION, side: MIN_SIDE };

/** The work area (conversation card + right side) cannot hold both minimums: the side becomes a drawer. */
export function isNarrow(workAreaWidth: number, mins: FrameMins = DEFAULT_MINS): boolean {
  return workAreaWidth < mins.conversation + mins.side;
}

/** Width of the open right side (its 8 px seam included) for the stored width in a work area of `room` px. */
export function sideWidth(stored: number, room: number, narrow: boolean, mins: FrameMins = DEFAULT_MINS): number {
  if (narrow) return Math.max(0, Math.min(stored, room - DRAWER_MARGIN));
  return Math.round(Math.max(mins.side, Math.min(stored, room - mins.conversation - CARD_GAP)));
}


/** A collapsed Shelf's box in the row (§24.12, owner 2026-10-21): its rail and the 8 px seam to the conversations. */
export let COLLAPSED_SHELF_WIDTH = RAIL_WIDTH + CARD_GAP;
/** An empty Shelf's rail (avatar and ＋) or a workspace rail with its seam: never names, always narrow. */
export const NARROW_RAIL_BOX = RAIL_NARROW + CARD_GAP;

/** lib/railLabels: the Shelf Rail's width (RAIL_NARROW / RAIL_WIDE). */
export function setRailWidth(px: number): void {
  RAIL_WIDTH = px;
  COLLAPSED_SHELF_WIDTH = px + CARD_GAP;
}

export interface ShelfRowInput {
  /** The work area's width (0 = not measured yet). */
  areaWidth: number;
  /** The left Shelf: expanded (`width`: its width with its rail), collapsed, or none. */
  left: { collapsed: false; width: number } | { collapsed: true } | null;
  /** The right Shelf: expanded (it goes through lib/sideFrame), collapsed, or none. */
  right: "expanded" | "collapsed" | null;
  /** The conversations' minimum width together. */
  conversationMin: number;
  /** A tool page / pane is maximised or full screen (the left Shelf is not in the row then). */
  layered: boolean;
  /** The expanded left Shelf was off the row for lack of room: it comes back with lib/foldHysteresis's slack. */
  leftWasOut?: boolean;
}

export interface ShelfRow {
  /** The expanded left Shelf stays in the row (else it leaves the screen until the window is wide enough). */
  leftFits: boolean;
  /** Width the left Shelf takes from the row (expanded: width + seam; collapsed: COLLAPSED_SHELF_WIDTH). */
  leftTaken: number;
  /** Width a collapsed right Shelf takes from the row. */
  rightRail: number;
  /** What the conversations and the expanded right Shelf share (lib/sideFrame's areaWidth). */
  rightRoom: number;
}

/**
 * The work area's row (§24.12): [left Shelf][conversations][right Shelf]. A collapsed Shelf is its rail only,
 * the conversations get the rest; an expanded left Shelf stays while the conversations keep their minimum
 * beside it (and beside the right Shelf's). Pure; tested.
 */
export function shelfRow(i: ShelfRowInput): ShelfRow {
  const rightRail = i.right === "collapsed" ? COLLAPSED_SHELF_WIDTH : 0;
  const left = i.left;
  const need = i.conversationMin + (i.right === "expanded" ? MIN_SIDE : 0);
  const short = (slack: number) => !!left && !left.collapsed && i.areaWidth - left.width - CARD_GAP - rightRail < need + slack;
  const leftFits = !!left && !left.collapsed && !i.layered && (i.areaWidth === 0 || !foldHeld(short, !!i.leftWasOut));
  const leftTaken = left && !left.collapsed ? (leftFits ? left.width + CARD_GAP : 0) : left && !i.layered ? COLLAPSED_SHELF_WIDTH : 0;
  return { leftFits, leftTaken, rightRail, rightRoom: Math.max(0, i.areaWidth - leftTaken - rightRail) };
}
/**
 * The minimums of `conversations` conversation columns (`conversationW` px each) and `tools` tool columns
 * (`toolW` px each) — step 4 minSize: two conversations beside two tool columns no longer squeeze each other
 * below them; the tool area becomes the drawer first. One of each: today's MIN_CONVERSATION / MIN_SIDE.
 */
export function frameMins(conversations: number, tools: number, conversationW: number, toolW: number): FrameMins {
  return {
    conversation: conversations <= 1 ? MIN_CONVERSATION : conversations * conversationW,
    side: tools <= 1 ? MIN_SIDE : tools * toolW + (tools - 1) * CARD_GAP + CARD_GAP,
  };
}
