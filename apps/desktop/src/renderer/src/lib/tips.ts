// The one tooltip (design 040 §2.1, level T): any element with `data-tip="…"` gets a small inverted label after
// 500 ms of hover or on keyboard focus, instead of the OS tooltip of a native `title`. One delegated listener per app
// window (installed by components/Tip for this window and every desk window), so it works in desk windows too.
// Rules: a tip never covers the panel its own button opened (the anchor, or a button inside it, is
// `aria-expanded="true"` → no tip); an anchor marked `data-tip-overflow` (a label that repeats its own text) gets one
// only while that text is cut off; an anchor inside an open float, or in the sidebar (`data-tip-beside`), gets its
// tip outside that edge; a press, Esc, a scroll or leaving the window hides it at once. Reduced motion: no fade
// (`--motion-short` is 0).
// A native `title` gets the same tip (owner 2026-12-23: the OS tooltip's white box did not match): while the pointer or
// keyboard focus is on such an element its `title` is borrowed — moved to `data-tip-title`, so the OS draws nothing —
// and given back when both leave. A title that was the element's only name stays its name meanwhile (a temporary
// `aria-label`); a title that repeats the element's own text shows only while that text is cut off, like
// `data-tip-overflow`. Not taken over: an empty title, SVG, frames (`iframe` / `webview` / `object`), and the document's
// `<title>`; an opaque frame's own document has no listener here.
import { placePanel, type PanelSide } from "./anchoredPanel";
import { isElement } from "./ownerWindow";
import { openNativeOverlay } from "./nativeOverlayLayer";
import { nativeOverlayDesk, nativePageIntersects, NATIVE_LAYER_PENDING } from "./nativeOverlayRegions";

export const TIP_DELAY = 500;
/** Moving from one tip to the next within this long shows the next one at once (no second wait). */
const WARM = 400;
const GAP = 6;
const MARGIN = 16;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a tip goes. In a float (`float`: its box): beside the float, on the side with room, level with the anchor —
 * never over the float's rows. Else on `side` (`data-tip-side`) or below the anchor, above when there is no room.
 */
export function placeTip(
  anchor: Box,
  box: { width: number; height: number },
  view: { width: number; height: number },
  { float = null, side }: { float?: Box | null; side?: PanelSide } = {},
): { left: number; top: number; side: PanelSide } {
  if (float) {
    const s: PanelSide = float.right + GAP + box.width <= view.width - MARGIN || float.left - GAP - box.width < MARGIN ? "right" : "left";
    return { ...placePanel({ left: float.left, right: float.right, top: anchor.top, bottom: anchor.bottom }, box, s, view), side: s };
  }
  let s: PanelSide = side ?? (anchor.bottom + GAP + box.height <= view.height - MARGIN ? "below" : "above");
  // A side with no room flips (a left-docked sidebar's tips go right; docked right, they go left).
  if (s === "right" && anchor.right + GAP + box.width > view.width - MARGIN && anchor.left - GAP - box.width >= MARGIN) s = "left";
  else if (s === "left" && anchor.left - GAP - box.width < MARGIN && anchor.right + GAP + box.width <= view.width - MARGIN) s = "right";
  return { ...placePanel(anchor, box, s, view), side: s };
}

/** What counts as an open floating panel (a menu, popover, picker, tray panel). */
const OPEN_FLOAT = '.float, [role="menu"], [data-popover]';

/**
 * No tip while the anchor's own panel is open (it would cover it): the anchor (or a button in it) is expanded and a
 * float is open. An expanded toggle that opened no float (the sidebar button: the sidebar is shown) keeps its tip.
 */
export function tipSuppressed(anchor: Element): boolean {
  const expanded = anchor.getAttribute("aria-expanded") === "true" || !!anchor.querySelector('[aria-expanded="true"]');
  return expanded && !!anchor.ownerDocument.querySelector(OPEN_FLOAT);
}

/**
 * A `data-tip-overflow` anchor repeats its own text in the tip: worth showing only when the text is cut off (the
 * anchor or an element in it is truncated / line-clamped). Any other anchor: always.
 */
export function tipWanted(anchor: Element): boolean {
  if (!anchor.hasAttribute("data-tip-overflow") && !titleRepeatsText(anchor)) return true;
  return [anchor, ...anchor.querySelectorAll("*")].some((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
}

/** Elements whose `title` stays native: frames name their content for assistive technology; SVG is not HTML. */
const KEEP_TITLE = new Set(["IFRAME", "WEBVIEW", "OBJECT", "EMBED", "FRAME"]);
const HTML_NS = "http://www.w3.org/1999/xhtml";

/** The nearest tip anchor at `target`: a `data-tip`, or an element with a non-empty native `title` the app takes over. */
export function tipAnchorOf(target: EventTarget | null): HTMLElement | null {
  if (!isElement(target)) return null;
  const el = target.closest<HTMLElement>("[data-tip], [title], [data-tip-title]");
  if (!el || el.namespaceURI !== HTML_NS) return null;
  if (el.hasAttribute("data-tip") || el.hasAttribute("data-tip-title")) return el;
  return KEEP_TITLE.has(el.tagName) || !el.getAttribute("title")?.trim() ? null : el;
}

/**
 * Whether the element has a name besides its title: its own aria-label(ledby), its text, a `<label>` (for / around a
 * form control: `labels`), an image's `alt`. Only an element with none gets the borrowed title lent as its name.
 */
export function hasName(el: HTMLElement): boolean {
  if (el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby") || el.textContent?.trim()) return true;
  if ((el as HTMLElement & { labels?: ArrayLike<HTMLElement> | null }).labels?.length) return true;
  const image = el.tagName === "IMG" || el.tagName === "AREA" || (el.tagName === "INPUT" && el.getAttribute("type")?.toLowerCase() === "image");
  return image && !!el.getAttribute("alt")?.trim();
}

/** A borrowed title that repeats the element's own text: a tip only while that text is cut off. */
export function titleRepeatsText(el: Element): boolean {
  const title = el.getAttribute("data-tip-title")?.trim();
  return !!title && !el.hasAttribute("data-tip") && title === el.textContent?.replace(/\s+/g, " ").trim();
}

/** The float the anchor sits in (not the anchor itself), for placing its tip outside. */
export function floatAround(anchor: Element): Element | null {
  return anchor.parentElement?.closest(".float") ?? null;
}

/** Hook up tips in one window; returns the detach. */
export function installTips(win: Window): () => void {
  const doc = win.document;
  let anchor: HTMLElement | null = null;
  let tip: HTMLElement | null = null;
  let nativeTip: { element: HTMLElement; close(): void; update(): void } | null = null;
  let timer = 0;
  let watch = 0;
  let hiddenAt = 0;
  /** An anchor that was pressed shows no tip again until the pointer leaves it. */
  let pressed: HTMLElement | null = null;
  let describedBy: string | null = null;
  /** Whether the shown tip was linked as its anchor's description. */
  let described = false;

  const text = (el: HTMLElement) => (el.getAttribute("data-tip") ?? el.getAttribute("data-tip-title"))?.trim() ?? "";

  /**
   * The titles borrowed now: the anchor's and every titled element around it (the OS would otherwise fall back to an
   * outer title), each with what we lent it meanwhile: the title as its `aria-label` (it was its only name) or as its
   * `aria-description` (it described a named element). One anchor at a time; a re-render that sets a title again while
   * borrowed (watched) is borrowed too.
   */
  type Lent = {
    el: HTMLElement;
    lent: "aria-label" | "aria-description" | null;
    /** The value lent: it follows the title while borrowed and is the one taken back (never someone else's value). */
    lentValue: string | null;
    /** The element's own `removeAttribute`, while ours watches for the owner (React) removing the title. */
    unwatch: () => void;
  };
  let borrowed: { anchor: HTMLElement; items: Lent[] } | null = null;
  let titleWatch: MutationObserver | null = null;
  /** Set while borrowing takes a title off itself (not its owner removing it). */
  let taking = false;
  const takeLent = (item: Lent) => {
    if (item.lent && item.lentValue !== null && item.el.getAttribute(item.lent) === item.lentValue) item.el.removeAttribute(item.lent);
    item.lentValue = null;
  };
  const restore = (item: Lent) => {
    const { el } = item;
    item.unwatch();
    const title = el.getAttribute("data-tip-title");
    el.removeAttribute("data-tip-title");
    // A title set again meanwhile (a re-render) is newer: it stays.
    if (title !== null && !el.hasAttribute("title")) el.setAttribute("title", title);
    takeLent(item);
  };
  /**
   * While borrowed the element has no `title`, so its owner removing it (React: `title={busy ? … : undefined}`) would
   * change nothing and the old text would come back on leave, for good. Its `removeAttribute("title")` therefore drops
   * the borrowed title and what was lent with it.
   */
  const watchRemoval = (item: Lent) => {
    const el = item.el as HTMLElement & { removeAttribute: (name: string) => void };
    const own = Object.prototype.hasOwnProperty.call(el, "removeAttribute") ? el.removeAttribute : null;
    const proto = Object.getPrototypeOf(el) as { removeAttribute: (name: string) => void };
    const original = own ?? proto.removeAttribute;
    Object.defineProperty(el, "removeAttribute", {
      configurable: true,
      writable: true,
      value: function (this: Element, name: string) {
        if (!taking && String(name).toLowerCase() === "title" && el.hasAttribute("data-tip-title")) {
          original.call(this, "data-tip-title");
          takeLent(item);
        }
        return original.call(this, name);
      },
    });
    return () => {
      if (own) Object.defineProperty(el, "removeAttribute", { configurable: true, writable: true, value: own });
      else delete (el as { removeAttribute?: unknown }).removeAttribute;
    };
  };
  /** Take the native titles off (the OS draws no tooltip); a title set again meanwhile is taken too. */
  const borrow = (anchor: HTMLElement) => {
    const chain: HTMLElement[] = [];
    for (let el: HTMLElement | null = anchor; el; el = el.parentElement) {
      if (el.hasAttribute("data-tip-title") || (el.getAttribute("title")?.trim() && el.namespaceURI === HTML_NS && !KEEP_TITLE.has(el.tagName))) chain.push(el);
    }
    const before = borrowed?.items ?? [];
    for (const item of before) if (!chain.includes(item.el)) restore(item);
    const items = chain.map((el) => {
      const kept = before.find((item) => item.el === el);
      const title = el.getAttribute("title");
      if (title !== null) {
        taking = true;
        try { el.removeAttribute("title"); } finally { taking = false; }
        if (title.trim()) el.setAttribute("data-tip-title", title);
        else {
          // Emptied while borrowed: as good as removed.
          el.removeAttribute("data-tip-title");
          if (kept) takeLent(kept);
        }
      }
      const value = el.getAttribute("data-tip-title") ?? "";
      if (kept) {
        // A re-render changed the title while borrowed: what was lent follows it (unless its owner set its own since).
        if (title !== null && kept.lent && el.getAttribute(kept.lent) === kept.lentValue && kept.lentValue !== value) {
          el.setAttribute(kept.lent, value);
          kept.lentValue = value;
        } else if (title !== null && kept.lent && kept.lentValue === null && !el.hasAttribute(kept.lent)) {
          // Lent again after its owner removed the title and then set one.
          el.setAttribute(kept.lent, value);
          kept.lentValue = value;
        }
        return kept;
      }
      // What the title gave assistive technology stays while it is away: the name of an element with no other name
      // (an icon button), else the description.
      const lent: Lent["lent"] = !hasName(el) ? "aria-label" : el.hasAttribute("aria-description") || el.hasAttribute("aria-describedby") ? null : "aria-description";
      if (lent) el.setAttribute(lent, value);
      const item: Lent = { el, lent, lentValue: lent ? value : null, unwatch: () => {} };
      item.unwatch = watchRemoval(item);
      return item;
    });
    borrowed = items.length ? { anchor, items } : null;
    titleWatch?.disconnect();
    titleWatch = null;
    const Observer = (win as Window & { MutationObserver?: typeof MutationObserver }).MutationObserver;
    if (borrowed && Observer) {
      titleWatch = new Observer(reborrow);
      for (const { el } of items) titleWatch.observe(el, { attributes: true, attributeFilter: ["title"] });
    }
  };
  /** Give every borrowed title back. */
  const giveBack = () => {
    titleWatch?.disconnect();
    titleWatch = null;
    const items = borrowed?.items ?? [];
    borrowed = null;
    for (const item of items) restore(item);
  };
  /** Borrow again when a re-render put a native title back while the pointer / focus is still there. */
  const reborrow = () => {
    if (borrowed?.items.some((item) => item.el.hasAttribute("title"))) borrow(borrowed.anchor);
  };

  /** The tip goes; the anchor stays armed (a `data-tip-overflow` label whose text fits again). */
  const dropTip = () => {
    nativeTip?.close();
    nativeTip = null;
    if (watch) win.clearInterval(watch);
    watch = 0;
    if (tip) {
      tip.remove();
      tip = null;
      hiddenAt = Date.now();
      if (anchor && described) {
        described = false;
        if (describedBy === null) anchor.removeAttribute("aria-describedby");
        else anchor.setAttribute("aria-describedby", describedBy);
      }
    }
  };

  /**
   * While a `data-tip-overflow` anchor is hovered / focused its size can change (the window or its pane is
   * resized): the tip follows whether the text is cut off now — it appears once it is, goes once it fits.
   */
  let overflow: { el: HTMLElement; stop: () => void } | null = null;
  const stopOverflow = () => {
    overflow?.stop();
    overflow = null;
  };
  const watchOverflow = (el: HTMLElement) => {
    if (overflow?.el === el || !el.hasAttribute("data-tip-overflow")) return;
    stopOverflow();
    const check = () => {
      if (anchor !== el || timer) return;
      if (tip && !tipWanted(el)) dropTip();
      else if (!tip && tipWanted(el)) show(el);
    };
    const Observer = (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    const ro = Observer ? new Observer(check) : null;
    ro?.observe(el);
    win.addEventListener("resize", check);
    overflow = {
      el,
      stop: () => {
        ro?.disconnect();
        win.removeEventListener("resize", check);
      },
    };
  };

  const hide = () => {
    win.clearTimeout(timer);
    timer = 0;
    dropTip();
    stopOverflow();
    anchor = null;
  };

  const show = (el: HTMLElement) => {
    timer = 0;
    const label = text(el);
    if (el === anchor) watchOverflow(el);
    if (!el.isConnected || !label || tipSuppressed(el) || !tipWanted(el)) return;
    tip?.remove();
    const t = doc.createElement("div");
    t.className = "tip";
    t.id = "cutex-tip";
    t.setAttribute("role", "tooltip");
    t.setAttribute("data-tip-shown", "");
    t.textContent = label;
    Object.assign(t.style, { position: "fixed", zIndex: "180", left: "-9999px", top: "-9999px" });
    doc.body.append(t);
    const a = el.getBoundingClientRect();
    // In a float, or in an area marked `data-tip-beside` (the sidebar): outside its edge, level with the anchor —
    // never over the rows a project row or fold just opened.
    const f = (floatAround(el) ?? el.closest("[data-tip-beside]"))?.getBoundingClientRect() ?? null;
    const b = t.getBoundingClientRect();
    const side = (el.getAttribute("data-tip-side") as PanelSide | null) ?? undefined;
    const size = { width: b.width, height: b.height };
    const viewport = { width: win.innerWidth, height: win.innerHeight };
    const at = placeTip(a, size, viewport, { float: f, side });
    Object.assign(t.style, { left: `${at.left}px`, top: `${at.top}px` });
    t.setAttribute("data-side", at.side);
    tip = t;
    // A tip that only repeats what the element already says (its name or description, often the lent title) is not
    // linked as its description too: a screen reader would read it twice.
    const flat = (v: string | null | undefined) => v?.replace(/\s+/g, " ").trim();
    described = ![el.getAttribute("aria-label"), el.getAttribute("aria-description"), el.textContent].map(flat).includes(flat(label));
    if (described) {
      describedBy = el.getAttribute("aria-describedby");
      el.setAttribute("aria-describedby", describedBy ? `${describedBy} cutex-tip` : "cutex-tip");
    }
    const rect = { x: at.left, y: at.top, width: b.width, height: b.height };
    if (nativePageIntersects(doc, rect)) {
      t.setAttribute(NATIVE_LAYER_PENDING, "");
      const fallback = () => {
        // Informational hover must not change the native page's keyboard focus, even when the popup is unavailable.
        for (const side of ["above", "below", "left", "right"] as const) {
          const spot = placeTip(a, size, viewport, { side });
          if (nativePageIntersects(doc, { x: spot.left, y: spot.top, ...size })) continue;
          Object.assign(t.style, { left: `${spot.left}px`, top: `${spot.top}px` });
          t.setAttribute("data-side", spot.side);
          break;
        }
        t.removeAttribute(NATIVE_LAYER_PENDING);
      };
      const timeout = win.setTimeout(fallback, 600);
      void openNativeOverlay(doc, nativeOverlayDesk(doc), rect, "none").then(layer => {
        win.clearTimeout(timeout);
        if (tip !== t || !layer || !t.hasAttribute(NATIVE_LAYER_PENDING)) {
          layer?.close(); if (tip === t) fallback(); return;
        }
        const visual = layer.root.ownerDocument.importNode(t, true);
        visual.removeAttribute("id");
        visual.removeAttribute(NATIVE_LAYER_PENDING);
        visual.setAttribute("aria-hidden", "true");
        layer.root.append(visual);
        const update = () => {
          const { x, y, width, height } = visual.getBoundingClientRect();
          void layer.shape({ x, y, width, height }).then(ok => {
            if (ok || tip !== t) return;
            layer.close();
            nativeTip = null;
            fallback();
          });
        };
        nativeTip = { element: visual, close: layer.close, update };
        update();
      });
    }
    // The anchor can go, open its panel or change its text while the tip is up.
    watch = win.setInterval(() => {
      reborrow();
      if (!tip || !anchor) return;
      if (!anchor.isConnected || tipSuppressed(anchor) || !text(anchor)) hide();
      else if (tip.textContent !== text(anchor)) {
        tip.textContent = text(anchor);
        if (nativeTip) {
          nativeTip.element.textContent = tip.textContent;
          nativeTip.update();
        }
      }
    }, 200);
  };

  const arm = (el: HTMLElement) => {
    borrow(el);
    if (el === anchor) return;
    hide();
    anchor = el;
    if (Date.now() - hiddenAt < WARM) show(el);
    else timer = win.setTimeout(() => anchor === el && show(el), TIP_DELAY);
  };

  const tipOf = tipAnchorOf;

  const onOver = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const el = tipOf(e.target);
    if (!el) return;
    // A pressed element keeps its title borrowed (no OS tooltip after a click) but shows no tip until left.
    if (el === pressed) borrow(el);
    else arm(el);
  };
  const onOut = (e: PointerEvent) => {
    const to = e.relatedTarget as Node | null;
    if (pressed && !(to && pressed.contains(to))) pressed = null;
    if (anchor && !(to && anchor.contains(to))) hide();
    const b = borrowed?.anchor;
    if (b && !(to && b.contains(to)) && b.ownerDocument.activeElement !== b) giveBack();
  };
  const onDown = (e: PointerEvent) => {
    pressed = tipOf(e.target);
    if (pressed) borrow(pressed);
    hide();
  };
  const onFocus = (e: FocusEvent) => {
    const el = tipOf(e.target);
    // Keyboard focus only: a click focuses too, and that is a press.
    if (el && el === e.target && el !== pressed && el.matches(":focus-visible")) arm(el);
  };
  const onBlur = (e: FocusEvent) => {
    if (pressed && e.target === pressed) pressed = null;
    if (anchor && e.target === anchor) hide();
    const b = borrowed?.anchor;
    if (b && e.target === b && !b.matches(":hover")) giveBack();
  };
  const onWindowBlur = () => {
    hide();
    giveBack();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && (tip || timer)) hide();
    // Enter / Space act on the focused anchor: like a press, its tip goes and stays away until focus moves.
    else if ((e.key === "Enter" || e.key === " ") && anchor && (tip || timer)) {
      pressed = anchor;
      hide();
    }
  };

  doc.addEventListener("pointerover", onOver);
  doc.addEventListener("pointerout", onOut);
  doc.addEventListener("pointerdown", onDown, true);
  doc.addEventListener("focusin", onFocus);
  doc.addEventListener("focusout", onBlur);
  doc.addEventListener("keydown", onKey, true);
  doc.addEventListener("scroll", hide, true);
  doc.addEventListener("wheel", hide, { capture: true, passive: true });
  win.addEventListener("blur", onWindowBlur);
  return () => {
    hide();
    giveBack();
    doc.removeEventListener("pointerover", onOver);
    doc.removeEventListener("pointerout", onOut);
    doc.removeEventListener("pointerdown", onDown, true);
    doc.removeEventListener("focusin", onFocus);
    doc.removeEventListener("focusout", onBlur);
    doc.removeEventListener("keydown", onKey, true);
    doc.removeEventListener("scroll", hide, true);
    doc.removeEventListener("wheel", hide, { capture: true });
    win.removeEventListener("blur", onWindowBlur);
  };
}
