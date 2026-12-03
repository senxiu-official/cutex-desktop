// The hover card (owner 2026-12-02; content: components/HoverCard): a row's details — who, state, title, the first lines of a long text — in the app's
// own float face after the tooltip's delay, instead of an OS tooltip with the whole text in it. Hover or keyboard focus
// on the anchor opens it (lib/tips TIP_DELAY); the pointer may move into the card (its buttons work); leaving both,
// a press elsewhere, Esc, or a scroll that moves the anchor closes it (a live timeline scrolls all the time; the card
// stays while its row stays put). Off while `disabled` (e.g. the row is expanded and shows it all); `shouldOpen(anchor)`
// is asked at each hover (e.g. only when the line is cut off and there is more to see).
// The card is a float (z 160, the popover band: test/layerOrder), placed below the anchor or above it (lib/anchoredPanel).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { placePanel, type PanelSide } from "./anchoredPanel";
import { useOwnerWindow } from "./ownerContext";
import { TIP_DELAY } from "./tips";

/** How long the card stays while the pointer crosses the gap between anchor and card. */
const LEAVE_GRACE = 160;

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
export function useHoverCard(render: (close: () => void) => ReactNode, { disabled = false, label, shouldOpen }: { disabled?: boolean; label?: string; shouldOpen?(anchor: HTMLElement): boolean } = {}): [HoverCardAnchor, ReactNode] {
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
    const side: PanelSide = r.bottom + 6 + box.height <= view.height - 16 ? "below" : "above";
    setPlace({ ...placePanel(r, box, side, view), side });
  }, [open, win]);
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
