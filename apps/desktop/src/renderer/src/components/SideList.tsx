// A row in the quota popover whose list opens beside the popover like a submenu (owner 2026-12-18:
// 「把这个谁在用的展开变成宽度够弹出是不是就能避免 UI 跳动」「右侧弹出，像菜单一样」; then the reset credits' detail:
// 「要展开明细」). The popover keeps its size and place; only when neither side has room does the list open in place.
// Used by 「谁在用」 (QuotaInsight WhoUses) and 重置券 (ResetCredits ResetCreditsLine).
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";

/** The list's width (w-64) and the 4 px bridge MenuFlyout pads its side with. */
export const SIDE_LIST_WIDTH = 256 + 4;
const VIEW_MARGIN = 4;
/** Sent on the popover when one of its rows opens its list (the others close theirs). */
const SIDE_LIST_OPENED = "cutex-side-list-opened";

/**
 * Whether the list fits beside the popover the row sits in (right first, then left, as MenuFlyout places it). When
 * neither side has room (a narrow window) the list opens in place instead.
 */
export function sideListFits(row: HTMLElement | null): boolean {
  const box = row?.closest<HTMLElement>("[data-popover]")?.getBoundingClientRect();
  const win = row?.ownerDocument.defaultView;
  if (!box || !win) return true;
  return box.right + SIDE_LIST_WIDTH <= win.innerWidth - VIEW_MARGIN || box.left - SIDE_LIST_WIDTH >= VIEW_MARGIN;
}

/**
 * The row's state and handlers. Spread `wrap` on the row's wrapper, `summary` on its button, `inline` / `fold` on the
 * in-place list and its fold button, `flyout` on MenuFlyout and `panel` on SideListPanel. `enabled`: the row is showing
 * (its data is in), so whether a menu fits is worked out the first frame after it appears.
 *
 * - "hover": a submenu's preview while the pointer rests on the row (leaving closes it); "pinned": opened on purpose
 *   (a click or a key), so a click after the preview keeps it and only a second click closes it.
 * - Focus goes by request once the next render is in: the list (its first item, else the list itself), the in-place
 *   fold button, or back to the summary row. A list that closed by itself (its row scrolled away, no room) returns
 *   focus without scrolling the popover back.
 * - ← / Esc go back to the row without closing the popover; leaving never closes the list the keyboard is in.
 */
export function useSideList(enabled: boolean) {
  const [fly, setFly] = useState<null | "hover" | "pinned">(null);
  const [open, setOpen] = useState(false);
  const [focusTo, setFocusTo] = useState<{ at: "list" | "fold" | "summary"; n: number; still?: boolean } | null>(null);
  // The summary row only says it has a menu when one fits beside.
  const [canFly, setCanFly] = useState(true);
  const wrap = useRef<HTMLDivElement>(null);
  const summaryButton = useRef<HTMLButtonElement>(null);
  const foldButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (leave.current) clearTimeout(leave.current); }, []);
  useEffect(() => {
    if (focusTo?.at === "summary") summaryButton.current?.focus(focusTo.still ? { preventScroll: true } : undefined);
    else if (focusTo?.at === "fold") foldButton.current?.focus();
  }, [focusTo]);
  const shown = enabled && !open;
  useEffect(() => {
    if (!shown) return;
    const win = wrap.current?.ownerDocument.defaultView;
    if (!win) return;
    const frame = win.requestAnimationFrame(() => setCanFly(sideListFits(wrap.current)));
    return () => win.cancelAnimationFrame(frame);
  }, [shown]);
  const holdsFocus = () => !!list.current?.contains(list.current.ownerDocument.activeElement);
  // One list beside the popover at a time, as with submenus: a row opening its list closes its siblings' (谁在用 /
  // 重置券). While the keyboard is in a list, another row's hover preview is refused (review 31faeac72: the pointer
  // passing over 重置券 took 谁在用 and its focus away, and Esc then closed the popover); a click or key there switches.
  const me = useRef({});
  useEffect(() => {
    const pop = enabled ? wrap.current?.closest<HTMLElement>("[data-popover]") : null;
    if (!pop) return;
    const other = (e: Event) => {
      const asked = (e as CustomEvent<{ who: object; hover: boolean }>).detail;
      if (asked.who === me.current) return;
      if (asked.hover && holdsFocus()) { e.preventDefault(); return; }
      setFly(null);
    };
    pop.addEventListener(SIDE_LIST_OPENED, other);
    return () => pop.removeEventListener(SIDE_LIST_OPENED, other);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, open]);
  /** Tells the sibling rows this one opens; false when one of them keeps its list (a hover only). */
  const announce = (hover: boolean) =>
    wrap.current?.closest<HTMLElement>("[data-popover]")?.dispatchEvent(new CustomEvent(SIDE_LIST_OPENED, { detail: { who: me.current, hover }, cancelable: true })) ?? true;

  const ask = (at: "list" | "fold" | "summary", still = false) => setFocusTo((f) => ({ at, n: (f?.n ?? 0) + 1, still }));
  const stay = () => { if (leave.current) { clearTimeout(leave.current); leave.current = null; } };
  const fits = () => { const yes = sideListFits(wrap.current); setCanFly(yes); return yes; };
  /**
   * Opened on purpose: beside the popover, or in place when neither side has room (focus goes to its fold button).
   * In place and beside are one or the other (review 31faeac72: widening the window and opening it again showed both).
   */
  const openList = (keys: boolean) => {
    stay();
    announce(false);
    if (!fits()) { setFly(null); setOpen(true); ask("fold"); return; }
    setOpen(false);
    setFly("pinned");
    if (keys) ask("list");
  };
  const closeFly = (refocus: boolean, still = false) => {
    stay();
    setFly(null);
    if (refocus) ask("summary", still);
    else setFocusTo(null);
  };
  const fold = () => { setOpen(false); ask("summary"); };
  const back = (e: KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "Escape") return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  return {
    /** Showing beside the popover. */
    fly,
    /** Showing in place (no room beside). */
    open,
    wrap: {
      ref: wrap,
      // Hover previews it as a submenu row does; leaving closes a preview after a moment (long enough to cross the
      // popover's edge), never one opened on purpose or one the keyboard is in.
      onMouseEnter: () => { stay(); if (!fly && !open && fits() && announce(true)) { setFocusTo(null); setFly("hover"); } },
      onMouseLeave: () => { stay(); leave.current = setTimeout(() => { if (!holdsFocus()) setFly((f) => (f === "hover" ? null : f)); }, 250); },
    },
    summary: {
      ref: summaryButton,
      "aria-haspopup": canFly ? ("menu" as const) : undefined,
      // Open beside or in place (the row stays when its list opens in place, as 重置券's does).
      "aria-expanded": fly !== null || open,
      onFocus: () => void fits(),
      onClick: () => (open ? fold() : fly === "pinned" ? closeFly(false) : openList(false)),
      onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
        if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") { e.preventDefault(); openList(true); }
        else if (fly && back(e)) closeFly(true);
        else if (open && back(e)) fold();
      },
    },
    inline: { onKeyDown: (e: KeyboardEvent<HTMLElement>) => { if (back(e)) fold(); } },
    fold: { ref: foldButton, onClick: fold },
    flyout: { beside: "[data-popover]", onLost: () => closeFly(holdsFocus(), true) },
    panel: { list, focusKey: focusTo?.at === "list" ? focusTo.n : 0, back: () => closeFly(true) },
  };
}

/**
 * The list beside the popover, with a submenu's keys: ↑ / ↓ move between its items, ← / Esc go back to the summary
 * row (Esc does not close the popover). Each keyboard request (`focusKey` > 0, also when the list is already showing as
 * a hover preview) puts focus on its first item, or on the list itself when no item can be picked.
 */
export function SideListPanel({ head, children, focusKey, back, list: ref, ...rest }: { head: ReactNode; children: ReactNode; focusKey: number; back(): void; list: RefObject<HTMLDivElement | null> } & Record<`data-${string}`, string>) {
  const items = () => [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled):not([aria-disabled=true])") ?? [])];
  useEffect(() => {
    if (focusKey > 0) (items()[0] ?? ref.current)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft" || e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      back();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const all = items();
      if (!all.length) return;
      const at = all.indexOf(ref.current!.ownerDocument.activeElement as HTMLElement);
      all[e.key === "ArrowDown" ? (at + 1) % all.length : (at - 1 + all.length) % all.length]!.focus();
    }
  };
  return <div ref={ref} tabIndex={-1} className="outline-none" onKeyDown={onKeyDown} {...rest}>{head}{children}</div>;
}
