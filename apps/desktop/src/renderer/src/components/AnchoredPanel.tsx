// A floating panel opened from a small button (design 040 浮层: rounded-inner, shadow-e2): the tray's 通知中心 and 后台操作
// lists and the status-row bell's list. Placed beside its button (lib/anchoredPanel), re-placed when it or the window
// changes size. Not modal: an outside press closes it, Esc closes it and gives focus back to the button; ↑ / ↓ move
// between its `[data-panel-row]` buttons.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { clearSide, placePanel, type PanelSide } from "../lib/anchoredPanel";
import { isImeComposing } from "../lib/ime";
import { MenuLayersContext, menuLayerContains, useMenuLayers } from "../lib/menuLayers";
import { useTrackOverlay } from "../lib/openOverlays";
import { useOwnerWindow } from "../lib/ownerContext";
import { resizeObserverFor } from "../lib/ownerWindow";
import { OWNED_POPOVER, ownPopover } from "../lib/ownedPopover";

export function AnchoredPanel({
  anchor,
  side,
  label,
  onClose,
  className = "w-80",
  clear = false,
  children,
  ...data
}: {
  anchor: RefObject<HTMLElement | null>;
  side: PanelSide;
  label: string;
  /** `refocus`: give focus back to the button (Esc), not for an outside press or a row that moved on. */
  onClose(refocus: boolean): void;
  /** Width classes. */
  className?: string;
  /** Above / below: never over its button (a panel whose content grows); it flips side or scrolls (lib/anchoredPanel clearSide). */
  clear?: boolean;
  children: ReactNode;
} & { [attr: `data-${string}`]: string | undefined }) {
  const win = useOwnerWindow();
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; side: PanelSide } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useTrackOverlay(true);
  // Pick lists portalled out of the panel (Popover, EntitySelect) register here and count as inside it.
  const layers = useMenuLayers();

  useLayoutEffect(() => {
    const fit = () => {
      const a = anchor.current?.getBoundingClientRect(), box = panel.current?.getBoundingClientRect();
      if (!a || !box || !panel.current) return;
      const view = { width: win.innerWidth, height: win.innerHeight };
      let at: PanelSide = side;
      let height = box.height;
      if (clear && (side === "above" || side === "below") && content.current && scroller.current) {
        // The content's own height (the scroller may be capped) plus the panel's chrome around the scroller.
        const natural = content.current.offsetHeight + panel.current.offsetHeight - scroller.current.clientHeight;
        const clearAt = clearSide(a, natural, side, view);
        at = clearAt.side;
        height = Math.min(natural, clearAt.room);
        panel.current.style.maxHeight = `${clearAt.room}px`;
      }
      const next = { ...placePanel(a, { width: box.width, height }, at, view), side: at };
      // Placed in this frame too: the observer runs before paint, but a state update lands a frame or two later, and a
      // panel opened above its button showed its new height at the old top first (owner 2026-12-26, 需要你 paging).
      // React's style below takes the same values.
      if (panel.current) {
        panel.current.style.left = `${next.left}px`;
        panel.current.style.top = `${next.top}px`;
      }
      setPos((old) => (old && old.left === next.left && old.top === next.top && old.side === next.side ? old : next));
    };
    fit();
    win.addEventListener("resize", fit);
    const observer = resizeObserverFor(panel.current, fit);
    if (panel.current) observer?.observe(panel.current);
    // A capped scroller keeps the panel's size while its content grows: watch the content too.
    if (content.current) observer?.observe(content.current);
    return () => {
      win.removeEventListener("resize", fit);
      observer?.disconnect();
    };
  }, [anchor, side, win, clear]);

  // Owned by its anchor: a container closing on focus-out / an outside press keeps it as its own (lib/ownedPopover).
  useEffect(() => (panel.current && anchor.current ? ownPopover(panel.current, anchor.current) : undefined), [anchor]);

  useEffect(() => {
    const doc = win.document;
    (panel.current?.querySelector<HTMLElement>("[data-panel-row]") ?? panel.current)?.focus();
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      // Menus or dialogs opened from inside the panel do not close it.
      if ((target as Element).closest?.("[role=menu],dialog[open]")) return;
      if (menuLayerContains(layers, target)) return;
      close.current(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close.current(true);
        // A wrapper anchor (a span around the button, e.g. 运行时's 清理…) is not focusable: its button takes the focus.
        const a = anchor.current;
        (a && !a.matches("button, a[href], input, select, textarea, [tabindex]") ? a.querySelector<HTMLElement>("button:not([disabled])") ?? a : a)?.focus();
      } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && panel.current?.contains(doc.activeElement)) {
        const rows = [...panel.current.querySelectorAll<HTMLElement>("[data-panel-row]")];
        const i = rows.indexOf(doc.activeElement as HTMLElement);
        const next = rows[e.key === "ArrowDown" ? Math.min(rows.length - 1, i + 1) : Math.max(0, i - 1)];
        if (next) {
          e.preventDefault();
          next.focus();
        }
      }
    };
    doc.addEventListener("mousedown", onDown);
    doc.addEventListener("keydown", onKey, true);
    return () => {
      doc.removeEventListener("mousedown", onDown);
      doc.removeEventListener("keydown", onKey, true);
    };
  }, [win, anchor, layers]);

  return createPortal(
    <div
      {...data}
      ref={panel}
      role="dialog"
      aria-label={label}
      {...{ [OWNED_POPOVER]: "" }}
      tabIndex={-1}
      data-side={pos?.side ?? side}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, ...(!clear && { maxHeight: "calc(100dvh - 32px)" }) }}
      className={`float fixed z-[160] flex max-w-[calc(100vw-32px)] flex-col overflow-hidden text-ui outline-none ${className}`}
    >
      <MenuLayersContext.Provider value={layers}>{clear ? <div ref={scroller} className="min-h-0 overflow-y-auto" data-panel-scroll=""><div ref={content}>{children}</div></div> : children}</MenuLayersContext.Provider>
    </div>,
    win.document.body,
  );
}
