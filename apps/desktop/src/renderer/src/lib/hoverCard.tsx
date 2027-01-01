// The hover card (owner 2026-12-02; content: components/HoverCard): a row's details — who, state, title, the first lines of a long text — in the app's
// own float face after the tooltip's delay, instead of an OS tooltip with the whole text in it. Hover or keyboard focus
// on the anchor opens it (lib/tips TIP_DELAY); the pointer may move into the card (its buttons work); leaving both,
// a press elsewhere, Esc, or a scroll that moves the anchor closes it (a live timeline scrolls all the time; the card
// stays while its row stays put). Off while `disabled` (e.g. the row is expanded and shows it all); `shouldOpen(anchor)`
// is asked at each hover (e.g. only when the line is cut off and there is more to see).
// The card is a float (z 160, the popover band: test/layerOrder), placed below the anchor or above it (lib/anchoredPanel):
// on its `prefer` side when it fits, and never over another open hover card (owner 2026-12-28: hovering an agent tag
// in a tool row floats the agent's card and the row's card side by side; the agent's prefers above, the row's below).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { placePanel, type PanelSide } from "./anchoredPanel";
import { useOwnerWindow } from "./ownerContext";
import { TIP_DELAY } from "./tips";

/** How long the card stays while the pointer crosses the gap between anchor and card. */
const LEAVE_GRACE = 160;
const GAP = 6;
const MARGIN = 16;

/** The hover cards open now (their elements), so a card opening next to one goes where it does not cover it. */
const openCards = new Set<HTMLElement>();

type Rect = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Where a card of `box` goes by `anchor`: the `prefer` side when it fits there, else the other one that fits, and on
 * each side the first spot that covers none of `others` (as placed, then beside the card it would cover). Exported
 * for tests.
 */
export function placeHoverCard(anchor: Rect, box: { width: number; height: number }, view: { width: number; height: number }, prefer: "above" | "below", others: readonly Rect[]): { left: number; top: number; side: PanelSide } {
  const fits = (side: "above" | "below") => side === "below" ? anchor.bottom + GAP + box.height <= view.height - MARGIN : anchor.top - GAP - box.height >= MARGIN;
  const order: ("above" | "below")[] = prefer === "below" ? ["below", "above"] : ["above", "below"];
  const sides = order.filter(fits);
  const rect = (p: { left: number; top: number }): Rect => ({ left: p.left, top: p.top, right: p.left + box.width, bottom: p.top + box.height });
  const free = (p: { left: number; top: number }) => !others.some((o) => overlaps(rect(p), o));
  for (const side of sides.length ? sides : [prefer === "below" && anchor.bottom + box.height > view.height - MARGIN && anchor.top > view.height - anchor.bottom ? "above" as const : prefer]) {
    const p = placePanel(anchor, box, side, view);
    if (free(p)) return { ...p, side };
    // Beside the card it would cover (right of it, else left), at the same height.
    for (const o of others) {
      for (const left of [o.right + GAP, o.left - GAP - box.width]) {
        const q = { left, top: p.top };
        if (left >= MARGIN && left + box.width <= view.width - MARGIN && free(q)) return { ...q, side };
      }
    }
  }
  // Too narrow to sit beside it (a window under ~810 px holds no two cards in a row): stacked on it, above then below,
  // at the left its preferred spot would have (review 2026-12-28 P2: the two cards overlapped at 760×640).
  const side = sides[0] ?? prefer;
  const at = placePanel(anchor, box, side, view);
  for (const o of others) {
    for (const top of [o.top - GAP - box.height, o.bottom + GAP]) {
      const q = { left: at.left, top };
      if (top >= MARGIN && top + box.height <= view.height - MARGIN && free(q)) return { ...q, side: top + box.height <= anchor.top ? "above" : "below" };
    }
  }
  return { ...at, side };
}

export interface HoverCardAnchor {
  onPointerEnter(): void;
  onPointerLeave(): void;
  onFocus(): void;
  onBlur(): void;
  ref(el: HTMLElement | null): void;
}

/**
 * `const [anchor, card] = useHoverCard(render, { disabled })`: spread `anchor` on the element that opens it (its `ref`
 * too) and render `card` anywhere (it portals into the owner window's body). `render(close)` draws the card's content.
 */
export function useHoverCard(render: (close: () => void) => ReactNode, { disabled = false, label, shouldOpen, prefer = "below" }: { disabled?: boolean; label?: string; shouldOpen?(anchor: HTMLElement): boolean; /** The side it opens on when it fits there. */ prefer?: "above" | "below" } = {}): [HoverCardAnchor, ReactNode] {
  const win = useOwnerWindow();
  const [open, setOpen] = useState(false);
  const anchorEl = useRef<HTMLElement | null>(null);
  const cardEl = useRef<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number; side: PanelSide } | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const close = useCallback(() => {
    clear();
    setOpen(false);
    setPlace(null);
  }, []);
  const later = (fn: () => void, ms: number) => {
    clear();
    timer.current = setTimeout(fn, ms);
  };
  useEffect(() => clear, []);
  useEffect(() => {
    if (disabled) close();
  }, [disabled, close]);
  // Esc, a press outside the card, or a scroll anywhere closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onDown = (e: PointerEvent) => {
      if (!cardEl.current?.contains(e.target as Node)) close();
    };
    const at = anchorEl.current?.getBoundingClientRect().top ?? 0;
    const onScroll = (e: Event) => {
      if (cardEl.current?.contains(e.target as Node)) return;
      const now = anchorEl.current?.getBoundingClientRect().top ?? at;
      if (Math.abs(now - at) > 2) close();
    };
    win.addEventListener("keydown", onKey, true);
    win.addEventListener("pointerdown", onDown, true);
    win.addEventListener("scroll", onScroll, true);
    return () => {
      win.removeEventListener("keydown", onKey, true);
      win.removeEventListener("pointerdown", onDown, true);
      win.removeEventListener("scroll", onScroll, true);
    };
  }, [open, win, close]);
  useLayoutEffect(() => {
    const a = anchorEl.current, c = cardEl.current;
    if (!open || !a || !c) return;
    const r = a.getBoundingClientRect();
    const box = { width: c.offsetWidth, height: c.offsetHeight };
    const view = { width: win.innerWidth, height: win.innerHeight };
    const others = [...openCards].filter((el) => el !== c && el.isConnected).map((el) => el.getBoundingClientRect());
    setPlace(placeHoverCard(r, box, view, prefer, others));
    openCards.add(c);
    return () => void openCards.delete(c);
  }, [open, win, prefer]);
  const may = () => !disabled && (!shouldOpen || (!!anchorEl.current && shouldOpen(anchorEl.current)));
  const anchor: HoverCardAnchor = {
    ref: (el) => void (anchorEl.current = el),
    onPointerEnter: () => may() && later(() => setOpen(true), open ? 0 : TIP_DELAY),
    onPointerLeave: () => later(close, open ? LEAVE_GRACE : 0),
    onFocus: () => may() && later(() => setOpen(true), TIP_DELAY),
    onBlur: () => later(close, LEAVE_GRACE),
  };
  const card = open && !disabled
    ? createPortal(
        <div
          ref={cardEl}
          role="dialog"
          aria-label={label}
          data-popover=""
          data-hover-card=""
          data-side={place?.side}
          onPointerEnter={clear}
          onPointerLeave={() => later(close, LEAVE_GRACE)}
          // A portal still bubbles React events up its tree: a click or right-click in the card is not one on the row.
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          className="float fixed z-[162] w-[min(24rem,calc(100vw-32px))] p-3 text-xs"
          style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: "hidden" }}
        >
          {render(close)}
        </div>,
        win.document.body,
      )
    : null;
  return [anchor, card];
}
