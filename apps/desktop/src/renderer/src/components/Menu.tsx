import { isImeComposing } from "../lib/ime";
import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTrackOverlay } from "../lib/openOverlays";
import { OwnerDocumentContext, useOwnerWindow } from "../lib/ownerContext";
import { resizeObserverFor } from "../lib/ownerWindow";
import { FloatMore, useRowsBelow } from "./FloatMore";
import { MenuLayersContext, menuLayerContains, useMenuLayer, useMenuLayers } from "../lib/menuLayers";
import { Icon } from "@cutex-desktop/ui-icons";
import { menuRow } from "../lib/menuRow";
import { MenuSection } from "./MenuParts";
import { remPx, roomAboveCap } from "../lib/roomAbove";
import { useNativeOverlay } from "../lib/nativeOverlayLayer";

/** The modal dialog the trigger sits in (null: none): outside it the page is unreachable, so the list goes into it. */
function modalDialogAround(el: Element | null): HTMLDialogElement | null {
  const d = el?.closest("dialog[open]") as HTMLDialogElement | null;
  if (!d) return null;
  let modal = d.getAttribute("aria-modal") === "true";
  try { modal ||= d.matches(":modal"); } catch { /* no :modal support */ }
  return modal ? d : null;
}

/** Upward-opening popover anchored to a small trigger button (composer settings row). Stacks above
 * the slash / @ palettes (z-50): it was opened on purpose. Popovers are over the foretell / drop previews (styles.css 「Layers」). */
export function Popover({
  trigger,
  children,
  align = "left",
  onOpen,
  onKey,
  triggerTitle,
  width = "min-w-56",
  height,
  fitViewport = true,
  openSignal = 0,
  disabled,
  triggerClassName,
  triggerLabel,
  focusContent = false,
  keepMounted = false,
  triggerProps,
  primaryAction,
  panelScrolls = false,
  fillAbove = false,
}: {
  trigger: ReactNode;
  /** `dismiss`: close and put focus back on the trigger (Escape inside the panel; a select's pick). */
  children: (close: () => void, dismiss: () => void) => ReactNode;
  align?: "left" | "right";
  onOpen?(): void;
  /** Extra key handling while open (e.g. number shortcuts); return true if handled. */
  onKey?(e: KeyboardEvent, close: () => void): boolean;
  triggerTitle?: string;
  width?: string;
  /** Stable extent for asynchronously loaded panels; other menus size to their content. */
  height?: string;
  fitViewport?: boolean;
  /** Opens the popover whenever this changes to a non-zero value (slash commands). */
  openSignal?: number;
  disabled?: boolean;
  triggerClassName?: string;
  triggerLabel?: string;
  /** Focus a row action panel, retaining keyboard access to its confirmation form. */
  focusContent?: boolean;
  /** Retain an action's confirmation/pending state when its panel is dismissed. */
  keepMounted?: boolean;
  /** More trigger attributes (aria-labelledby, a closed-trigger onKeyDown, data-*), e.g. components/EntitySelect. */
  triggerProps?: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick" | "disabled" | "className" | "children"> & { [data: `data-${string}`]: string | undefined };
  /**
   * The trigger is an action button (e.g. the composer's 输入优化 wand): a click runs this and closes the popover;
   * the popover opens on right-click, Shift+F10 or the context-menu key (all `contextmenu`) and on `openSignal`.
   */
  primaryAction?(): void;
  /**
   * The panel scrolls inside itself (its own capped list / body; e.g. the 规则 popover, SearchablePicker): the popover
   * does not scroll too. Two nested scroll boxes left the popover's bar showing for a few pixels the wheel could not
   * reach (the inner box contains its overscroll; owner 2026-12-15). The popover becomes a flex column held to the
   * viewport; the panel caps its own scrolling part (min-h-0).
   */
  panelScrolls?: boolean;
  /**
   * An information panel that may grow as tall as the room above its trigger (owner 2026-12-17, the composer's 账号 /
   * 额度 popover: 「这个可以点开的东西是不是完全没必要限高」): no 24rem cap; it scrolls only when the window has no
   * more room. Still one scroll box (the popover's own). Needs `fitViewport`.
   */
  fillAbove?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const below = useRowsBelow(panel);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  // The room between the trigger's top and the window's top edge, less the margins (px; null until measured): the panel
  // grows into it and scrolls only past it (lib/roomAbove). Never below the old cap: 24rem, or 9rem with fillAbove.
  const [room, setRoom] = useState<number | null>(null);
  const layers = useMenuLayers();
  const close = () => setOpen(false);
  const dismiss = () => { setOpen(false); ref.current?.querySelector<HTMLButtonElement>(":scope > button")?.focus(); };
  useTrackOverlay(open);
  const win = useOwnerWindow();
  const doc = win?.document;
  useLayoutEffect(() => {
    if (!open || !fitViewport) return;
    const fit = () => {
      if (!ref.current || !panel.current) return;
      const anchor = ref.current.getBoundingClientRect(), box = panel.current.getBoundingClientRect();
      const start = align === "right" ? anchor.right - box.width : anchor.left;
      const left = Math.max(16, Math.min(start, win.innerWidth - box.width - 16));
      const top = Math.max(16, Math.min(anchor.top - box.height - 6, win.innerHeight - box.height - 16));
      // Placed in this frame too: a size change seen by the ResizeObserver lands before paint, but React renders the new
      // position a frame later, so a popover that grew or shrank first stood off its trigger, then jumped (owner
      // 2026-12-26, the quota popover). The state below keeps React's style in step with what is written here.
      panel.current.style.left = `${left}px`;
      panel.current.style.top = `${top}px`;
      setPosition((old) => old.left === left && old.top === top ? old : { left, top });
      const next = roomAboveCap(anchor.top - 6, win.innerHeight, fillAbove ? 144 : 24 * remPx(win));
      setRoom((old) => (old === next ? old : next));
    };
    // Scroll events are also emitted by timeline follow-output and browser
    // anchoring. Only an ancestor can move this trigger; unrelated streams
    // must neither dismiss the panel nor cause repeated layout measurements.
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target === doc || target === event.currentTarget || (target && "nodeType" in target && (target as Node).contains(ref.current))) fit();
    };
    fit(); win.addEventListener("resize", fit);
    win.addEventListener("scroll", onScroll, true);
    const observer = resizeObserverFor(ref.current, fit);
    if (ref.current) observer?.observe(ref.current);
    if (panel.current) observer?.observe(panel.current);
    return () => { win.removeEventListener("resize", fit); win.removeEventListener("scroll", onScroll, true); observer?.disconnect(); };
  }, [open, fitViewport, width, align, win, doc, fillAbove]);
  useLayoutEffect(() => { if (!open) setRoom(null); }, [open]);
  const portal = useNativeOverlay(open && !!fitViewport && room !== null && !modalDialogAround(ref.current), panel, "keyboard");
  const contentDoc = portal?.layer.root.ownerDocument ?? doc;
  useMenuLayer(panel, layers, open, portal?.layer.root);
  useEffect(() => {
    if (!openSignal) return;
    onOpen?.();
    setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSignal]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (doc.querySelector("dialog[open]")) return;
      if (!ref.current?.contains(e.target as Node) && !menuLayerContains(layers, e.target)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (doc.querySelector("dialog[open]")) return;
      if (isImeComposing(e)) return;
      if (e.key === "Escape") {
        // A panel that takes the focus is the innermost thing open: its Escape closes it alone, not also what listens on
        // the window behind it (编辑主页 left its edit mode; review 2026-12-29).
        if (focusContent) e.stopPropagation();
        setOpen(false);
      }
      else if (onKey?.(e, close)) e.preventDefault();
    };
    // Dismiss on the user's outside scroll gesture, never on a programmatic
    // scroll (the same distinction as contextMenu.watchMenuDismiss).
    const onUserScroll = (event: Event) => {
      if (doc.querySelector("dialog[open]")) return;
      if (!menuLayerContains(layers, event.target)) setOpen(false);
    };
    const scrollOptions = { capture: true, passive: true } as const;
    const documents = new Set([doc, contentDoc]);
    for (const target of documents) {
      target.addEventListener("mousedown", onDown);
      target.addEventListener("keydown", onKeyDown);
      target.addEventListener("wheel", onUserScroll, scrollOptions);
      target.addEventListener("touchmove", onUserScroll, scrollOptions);
    }
    const onBlur = () => setOpen(false);
    portal?.layer.win.addEventListener("blur", onBlur);
    return () => {
      for (const target of documents) {
        target.removeEventListener("mousedown", onDown);
        target.removeEventListener("keydown", onKeyDown);
        target.removeEventListener("wheel", onUserScroll, scrollOptions);
        target.removeEventListener("touchmove", onUserScroll, scrollOptions);
      }
      portal?.layer.win.removeEventListener("blur", onBlur);
    };
  }, [open, onKey, doc, contentDoc, layers, portal, focusContent]);
  useEffect(() => {
    if (!open || !focusContent) return;
    const triggerButton = ref.current?.querySelector("button");
    const focusable = () => Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), summary, [tabindex="0"]') ?? []);
    focusable()[0]?.focus();
    const onPanelKey = (event: KeyboardEvent) => {
      if (isImeComposing(event) || event.key !== "Tab") return;
      const items = focusable();
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && contentDoc.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && contentDoc.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    const element = panel.current;
    element?.addEventListener("keydown", onPanelKey);
    return () => {
      element?.removeEventListener("keydown", onPanelKey);
      if (doc.activeElement === doc.body || element?.contains(doc.activeElement)) triggerButton?.focus();
    };
  }, [open, focusContent, doc, contentDoc]);
  const content = open || keepMounted ? <div
    ref={panel}
    hidden={!open}
    style={{ ...(height ? { height, maxHeight: "calc(100dvh - 9rem)" } : { maxHeight: fitViewport && room !== null && !panelScrolls ? `${room}px` : fillAbove && fitViewport ? "calc(100dvh - 32px)" : panelScrolls ? "calc(100dvh - 32px)" : "min(24rem, calc(100dvh - 32px))" }), ...(fitViewport ? { position: "fixed", ...position, right: "auto", bottom: "auto", maxWidth: "calc(100vw - 32px)", minWidth: "min(14rem, calc(100vw - 32px))" } : {}) }}
    data-popover={open ? "" : undefined}
    className={`float absolute bottom-full z-[161] mb-1.5 p-1 ${panelScrolls ? "flex flex-col overflow-hidden" : `float-scroll ${fitViewport ? "" : "max-h-96 "}overflow-y-auto`} ${width} ${align === "right" ? "right-0" : "left-0"}`}
  ><MenuLayersContext.Provider value={layers}>{children(close, dismiss)}</MenuLayersContext.Provider>{!panelScrolls && <FloatMore n={below} list={panel} />}</div> : null;
  return (
    <div ref={ref} className="relative">
      <button
        {...triggerProps}
        type="button"
        disabled={disabled}
        aria-label={triggerLabel ?? triggerProps?.["aria-label"]}
        aria-expanded={open}
        data-tip={triggerTitle}
        onClick={() => {
          if (primaryAction) { setOpen(false); primaryAction(); return; }
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        onContextMenu={primaryAction ? (e) => {
          e.preventDefault();
          if (disabled) return;
          if (!open) onOpen?.();
          setOpen(true);
        } : triggerProps?.onContextMenu}
        className={triggerClassName ?? `press flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted hover:bg-surface-2 hover:text-foreground ${open ? "bg-surface-2 text-foreground" : ""}`}
      >
        {trigger}
      </button>
      {/* Into the modal dialog it sits in when there is one: outside it a native modal makes the list unreachable. A
          non-modal dialog keeps it on the body (its own key handlers never see the list's keys). */}
      {portal ? createPortal(<OwnerDocumentContext.Provider value={contentDoc}>{content}</OwnerDocumentContext.Provider>, portal.layer.root)
        : fitViewport && content && doc ? createPortal(content, modalDialogAround(ref.current) ?? doc.body) : content}
    </div>
  );
}

export interface MenuItem<T> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
  icon?: ReactNode;
  /** Rendered instead of `label` (e.g. a `ref.action` item's live state); `label` stays the key text. */
  labelNode?: ReactNode;
  /** Row tooltip, e.g. why it is disabled. */
  title?: string;
}

/** Single-choice menu; items 1–9 are selectable by number key while open. */
export function Menu<T>({
  title,
  items,
  selected,
  onSelect,
  numbered = true,
  footer,
  ...popover
}: {
  trigger: ReactNode;
  title?: string;
  /** Extra content under the items, styled by the caller (a status note with its own action, what is in effect beyond the selected value). */
  footer?: ReactNode;
  items: MenuItem<T>[];
  selected: T | null;
  onSelect(value: T): void;
  numbered?: boolean;
  align?: "left" | "right";
  onOpen?(): void;
  triggerTitle?: string;
  openSignal?: number;
}) {
  const pick = (item: MenuItem<T> | undefined, close: () => void) => {
    if (!item || item.disabled) return false;
    onSelect(item.value);
    close();
    return true;
  };
  return (
    <Popover
      {...popover}
      onKey={(e, close) => numbered && /^[1-9]$/.test(e.key) && pick(items[Number(e.key) - 1], close)}
    >
      {(close) => (
        <>
          {title && <MenuSection>{title}</MenuSection>}
          {items.map((item, i) => (
            <button
              key={String(item.value)}
              disabled={item.disabled}
              data-tip={item.title}
              onClick={() => pick(item, close)}
              className={menuRow({ hover: true })}
            >
              {item.icon && <span className="w-4 text-center text-muted">{item.icon}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.labelNode ?? item.label}</span>
                {item.description && <span className="block text-xs text-subtle">{item.description}</span>}
              </span>
              <span className="flex w-3 justify-center text-accent">{item.value === selected && <Icon name="checked" size="xs" />}</span>
              {numbered && <span className="w-3 text-right text-xs text-subtle">{i < 9 ? i + 1 : ""}</span>}
            </button>
          ))}
          {footer}
        </>
      )}
    </Popover>
  );
}
