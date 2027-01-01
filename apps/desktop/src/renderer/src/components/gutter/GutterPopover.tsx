import { isImeComposing } from "../../lib/ime";
// A gutter item's list as a popover (docs/desktop-modules.md §19.3): by its trigger, card look, not
// modal. Closes on a click outside, Esc (it is an overlay of the Esc chain's row 1 — useTrackOverlay)
// or when the Body calls close(); focus goes back to the trigger. Its free edges and corner resize it (owner
// 2026-12-14), kept per window and per item (lib/gutterPopoverSize).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n";
import { overlayInDom } from "../../lib/escInterrupt";
import type { GutterEntry } from "../../lib/gutterItems";
import { gutterPopoverPosition } from "../../lib/gutterLayout";
import { clampPopoverHeight, clampPopoverWidth, draggedSize, POPOVER_RESIZE_STEP, setPopoverSize, usePopoverSize, type PopoverSize } from "../../lib/gutterPopoverSize";
import { useTrackOverlay } from "../../lib/openOverlays";
import { useWindowKey } from "../../lib/windowScope";
import { ItemBoundary } from "../../modules/Outlet";
import { isElement, ownerWindowOf, resizeObserverFor } from "../../lib/ownerWindow";

interface Props {
  entry: GutterEntry;
  hostId: string;
  sessionId: string;
  side: "left" | "right";
  /** The trigger it opened from (position, focus return). */
  anchor: HTMLElement;
  /** In the gutter: the card's edge to align with (px from the viewport's left / right); composer: the trigger's. */
  edge: number;
  /** The highest the popover may reach (viewport px). */
  top: number;
  width: number;
  direction?: "up" | "down";
  close(): void;
}

export function GutterPopover({ entry, hostId, sessionId, side, anchor, edge, top, width, direction = "up", close }: Props) {
  const win = ownerWindowOf(anchor);
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const measure = useCallback(() => {
    const r = anchor.getBoundingClientRect();
    return { anchorTop: r.top, anchorBottom: r.bottom, viewportWidth: win.innerWidth, viewportHeight: win.innerHeight };
  }, [anchor, win]);
  const [position, setPosition] = useState(measure);
  const place = useCallback(() => {
    const next = measure();
    setPosition((old) => old.anchorTop === next.anchorTop && old.anchorBottom === next.anchorBottom && old.viewportWidth === next.viewportWidth && old.viewportHeight === next.viewportHeight ? old : next);
  }, [measure]);
  useTrackOverlay(true);
  // A container resize can move a trigger without resizing the trigger or the window.
  useLayoutEffect(place);
  useLayoutEffect(() => {
    const observer = resizeObserverFor(anchor, place);
    observer?.observe(anchor);
    win.addEventListener("resize", place);
    return () => { observer?.disconnect(); win.removeEventListener("resize", place); };
  }, [anchor, place, win]);
  // Closing from inside (Esc, the Body picked a row) puts focus back on the trigger.
  // A trigger in the folded quick bar's list goes with the list: focus then returns to the folded button that stays
  // (review 2026-12-18 P3, it fell to the page).
  const done = useCallback(() => {
    const menu = anchor.closest("[data-gutter-top-menu]");
    const folded = menu?.parentElement?.querySelector<HTMLElement>("[data-gutter-top-compact]") ?? null;
    close();
    if (folded) folded.focus();
    else if (anchor.isConnected) anchor.querySelector<HTMLElement>("button")?.focus();
  }, [anchor, close]);
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (box.current?.contains(target) || anchor.contains(target)) return;
      // A menu / dialog opened from the list (right-click) is not "outside".
      // Nor the app toast (撤销 of something done in the popover, e.g. 备忘 完成: the popover stays so the row comes back in it).
      if (isElement(target) && target.closest('[role="menu"],[role="dialog"],[role="alertdialog"],[data-shelf-toast]')) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isImeComposing(e)) return;
      // A menu opened from the list closes first.
      if (overlayInDom(win.document)) return;
      e.preventDefault();
      done();
    };
    win.addEventListener("pointerdown", onPointer, true);
    win.addEventListener("keydown", onKey);
    return () => {
      win.removeEventListener("pointerdown", onPointer, true);
      win.removeEventListener("keydown", onKey);
    };
  }, [anchor, close, done, win]);
  // The owner's size (lib/gutterPopoverSize): this window's, this item's; `live` while an edge is dragged.
  const windowKey = useWindowKey();
  const saved = usePopoverSize(windowKey, entry.item.id);
  const [live, setLive] = useState<PopoverSize | null>(null);
  const size = live ?? saved;
  const Body = entry.item.Body;
  if (!Body) return null;
  const style = gutterPopoverPosition({ side, direction, edge, minTop: top, ...position, width: size?.width ?? width, height: size?.height ?? null });
  // The whole room to the viewport's edge (a resized height may use it, past the default cap).
  const room = gutterPopoverPosition({ side, direction, edge, minTop: top, ...position, width, height: Number.MAX_SAFE_INTEGER }).maxHeight;
  const resize: ResizeProps = {
    place: { side, direction },
    savedHeight: size?.height ?? null,
    viewportWidth: position.viewportWidth,
    room,
    current: () => ({ width: style.width, height: box.current?.getBoundingClientRect().height ?? style.maxHeight }),
    setLive,
    commit: (next) => { setPopoverSize(windowKey, entry.item.id, next); setLive(null); },
    reset: () => { setPopoverSize(windowKey, entry.item.id, null); setLive(null); },
  };
  return createPortal(
    <div
      ref={box}
      data-gutter-root
      data-gutter-popover={entry.item.id}
      data-resized={saved ? "" : undefined}
      role="group"
      aria-label={t(entry.item.titleKey)}
      className="float fixed z-[160] flex flex-col overflow-hidden text-sm"
      style={style}
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        <ItemBoundary moduleId={entry.moduleId} resetKey={sessionId}>
          <Body hostId={hostId} sessionId={sessionId} width={style.width} docked={false} close={done} />
        </ItemBoundary>
      </div>
      <ResizeEdge axis="x" {...resize} />
      <ResizeEdge axis="y" {...resize} />
      <ResizeEdge axis="xy" {...resize} />
    </div>,
    win.document.body,
  );
}

interface ResizeProps {
  place: { side: "left" | "right"; direction: "up" | "down" };
  viewportWidth: number;
  /** The height the popover may take (anchor to the viewport's edge). */
  room: number;
  /** The owner's height, kept by a width-only drag. */
  savedHeight: number | null;
  current(): { width: number; height: number };
  setLive(size: PopoverSize | null): void;
  commit(size: PopoverSize): void;
  reset(): void;
}

/**
 * One free edge (or the free corner) of the popover: the side away from its anchored edge (x) and away from its trigger
 * (y). Drag live, kept on release; double-click = the default size; the two edges take arrow keys when focused. Pointer
 * capture keeps the drag on the handle, so nothing listens on the window (it works the same in a desk).
 */
function ResizeEdge({ axis, place, viewportWidth, room, savedHeight, current, setLive, commit, reset }: ResizeProps & { axis: "x" | "y" | "xy" }) {
  const { t } = useI18n();
  const drag = useRef<{ x: number; y: number; width: number; height: number; last: PopoverSize } | null>(null);
  const sized = (w: number, h: number, start: { width: number; height: number }): PopoverSize => ({
    width: axis === "y" ? start.width : clampPopoverWidth(w, viewportWidth),
    height: axis === "x" ? savedHeight : clampPopoverHeight(h, room),
  });
  const end = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    e.currentTarget.removeAttribute("data-dragging");
    commit(d.last);
  };
  const farX = place.side === "left" ? "right-0" : "left-0";
  const farY = place.direction === "down" ? "bottom-0" : "top-0";
  const corner = (place.side === "left") === (place.direction === "down") ? "cursor-nwse-resize" : "cursor-nesw-resize";
  const cls =
    axis === "x" ? `side-handle-v absolute top-2 bottom-2 z-10 w-[7px] cursor-ew-resize outline-none ${farX}`
    : axis === "y" ? `side-handle-h absolute left-2 right-2 z-10 h-[7px] cursor-ns-resize outline-none ${farY}`
    : `absolute z-20 size-3 outline-none ${farX} ${farY} ${corner}`;
  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    const grow = axis === "x" ? (place.side === "left" ? "ArrowRight" : "ArrowLeft") : place.direction === "down" ? "ArrowDown" : "ArrowUp";
    const shrink = axis === "x" ? (place.side === "left" ? "ArrowLeft" : "ArrowRight") : place.direction === "down" ? "ArrowUp" : "ArrowDown";
    if (e.key !== grow && e.key !== shrink) return;
    e.preventDefault();
    const step = e.key === grow ? POPOVER_RESIZE_STEP : -POPOVER_RESIZE_STEP;
    const now = current();
    commit(axis === "x" ? { width: clampPopoverWidth(now.width + step, viewportWidth), height: savedHeight } : { width: now.width, height: clampPopoverHeight(now.height + step, room) });
  };
  const label = t(axis === "x" ? "gutter.popoverResizeWidth" : "gutter.popoverResizeHeight");
  return (
    <div
      role={axis === "xy" ? undefined : "separator"}
      aria-orientation={axis === "x" ? "vertical" : axis === "y" ? "horizontal" : undefined}
      aria-label={axis === "xy" ? undefined : label}
      aria-hidden={axis === "xy" ? true : undefined}
      tabIndex={axis === "xy" ? undefined : 0}
      title={t("gutter.popoverResizeHint")}
      data-gutter-popover-resize={axis}
      className={cls}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.setAttribute("data-dragging", "");
        const start = current();
        drag.current = { x: e.clientX, y: e.clientY, ...start, last: { width: start.width, height: axis === "x" ? savedHeight : start.height } };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const next = draggedSize(d, { dx: e.clientX - d.x, dy: e.clientY - d.y }, place);
        d.last = sized(next.width, next.height, d);
        setLive(d.last);
      }}
      onPointerUp={end}
      onLostPointerCapture={end}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    />
  );
}
