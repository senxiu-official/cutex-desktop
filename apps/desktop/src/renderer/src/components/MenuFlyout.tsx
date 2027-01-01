import { useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useOwnerWindow } from "../lib/ownerContext";
import { mutationObserverFor, resizeObserverFor } from "../lib/ownerWindow";
import { placeFlyout, samePlace, type FlyoutPlace } from "../lib/flyoutPlacement";
import { FloatMore, useRowsBelow } from "./FloatMore";
import { MenuLayersContext, useMenuLayer } from "../lib/menuLayers";

const MARGIN = 4;

/**
 * Portalled to its own window so pane and parent-menu scrolling cannot clip a submenu. `beside`: a selector for the
 * float the row sits in (e.g. `[data-popover]`): the flyout opens against that float's sides, level with the row,
 * instead of the row's own sides — for a row inset in a padded panel (the quota popover's 「谁在用」). That float can
 * move or scroll under it, so a `beside` flyout re-measures on scroll, after a window resize and when the float's style
 * changes (its owner placing it anew: a move alone is no resize), and calls `onLost`
 * when its row has scrolled out of the float or neither side has room any more (the owner closes it).
 * `label`: the menu's accessible name.
 */
export function MenuFlyout({ children, className = "min-w-40", align = "top", beside, onLost, label }: {
  children: ReactNode; className?: string; align?: "top" | "bottom"; beside?: string; onLost?(): void; label?: string;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const below = useRowsBelow(list);
  const win = useOwnerWindow();
  const group = useContext(MenuLayersContext);
  const lost = useRef(onLost);
  lost.current = onLost;
  useMenuLayer(panel, group);
  useLayoutEffect(() => {
    const el = panel.current, row = marker.current?.parentElement;
    if (!el || !row) return;
    let current: FlyoutPlace | undefined;
    const edges = beside ? row.parentElement?.closest<HTMLElement>(beside) ?? null : null;
    const update = () => {
      const r = row.getBoundingClientRect();
      const e = edges?.getBoundingClientRect();
      const anchor = e ? { left: e.left, right: e.right, top: r.top, bottom: r.bottom } : r;
      if (e) {
        const width = el.offsetWidth;
        const roomy = e.right + width <= win.innerWidth - MARGIN || e.left - width >= MARGIN;
        if (!roomy || r.bottom < e.top || r.top > e.bottom) { lost.current?.(); return; }
      }
      const next = placeFlyout(anchor, { width: el.offsetWidth, height: el.offsetHeight }, { width: win.innerWidth, height: win.innerHeight }, current, align);
      if (current && samePlace(current, next)) return;
      current = next;
      el.style.left = `${next.left}px`; el.style.top = `${next.top}px`;
      el.style.paddingLeft = next.side === "right" ? "4px" : "";
      el.style.paddingRight = next.side === "left" ? "4px" : "";
    };
    update();
    const observer = resizeObserverFor(el, update);
    observer?.observe(el); observer?.observe(row);
    if (edges) observer?.observe(edges);
    // Inner scrolling changes visible rows, not placement; outside wheel/touch dismisses the menu. A `beside` float
    // is placed by its own owner after a resize (next frame) and its rows scroll under the flyout: measure again.
    let frame = 0;
    const later = () => { win.cancelAnimationFrame(frame); frame = win.requestAnimationFrame(update); };
    const onScroll = (event: Event) => { if (!el.contains(event.target as Node)) update(); };
    win.addEventListener("resize", update);
    const moved = edges ? mutationObserverFor(edges, update) : null;
    if (edges) moved?.observe(edges, { attributes: true, attributeFilter: ["style", "class"] });
    if (edges) {
      win.addEventListener("resize", later);
      win.document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    }
    return () => {
      observer?.disconnect();
      moved?.disconnect();
      win.cancelAnimationFrame(frame);
      win.removeEventListener("resize", update);
      win.removeEventListener("resize", later);
      win.document.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [win, align, beside]);
  return <><span ref={marker} hidden />{createPortal(<div ref={panel} data-flyout="" data-popover="" className="fixed z-[162]" style={{ paddingLeft: 4, maxWidth: "calc(100vw - 8px)", maxHeight: "calc(100dvh - 8px)" }}>
    <div ref={list} role="menu" aria-label={label} className={`float float-scroll max-h-[calc(100dvh-8px)] max-w-[calc(100vw-12px)] overflow-y-auto p-1 text-ui ${className}`} style={{ minWidth: "min(10rem, calc(100vw - 12px))", overflowWrap: "anywhere" }}>{children}<FloatMore n={below} list={list} /></div>
  </div>, win.document.body)}</>;
}
