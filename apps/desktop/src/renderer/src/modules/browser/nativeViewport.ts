// Route C phase 2: a native tab's page is main's own view over the card (BROWSER_NATIVE_CHANNEL). The card keeps its
// [data-browser-viewport] area empty and tells main where it is, once per frame at most; main decides what is shown.
// App overlays (menus, dialogs, toasts, confirmations) are found in the card's document as they are inserted: they stay
// invisible until main has hidden the intersecting native views, so no page pixel or click is above them.
import { useEffect, useState } from "react";
import { bridge } from "../../bridge";
import { BROWSER_NATIVE_COMBO, BROWSER_NATIVE_LIMITS, type BrowserNativeFrozenFrame, type BrowserNativeHoldWait, type BrowserNativeRect } from "../../../../shared/browserNativeTabs";
import { MAX_BROWSER_THUMBNAIL_URL_LENGTH } from "../../../../shared/browser";
import { bindingsOf, COMMANDS, subscribeKeybindings } from "../../lib/keybindings";
import { NATIVE_LAYER_PENDING, registerNativeOverlayRegions } from "../../lib/nativeOverlayRegions";

type Rect = BrowserNativeRect;
const area = (r: Rect | null) => r ? r.width * r.height : 0;
function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width), bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}
const rectOf = (r: DOMRect | DOMRectReadOnly): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height });

/** The part of `element` not cut off by a clipping ancestor or its window; null when nothing of it is visible. */
export function visibleClip(element: Element, measured?: Rect): Rect | null {
  const view = element.ownerDocument.defaultView;
  if (!view) return null;
  let clip: Rect | null = measured ?? rectOf(element.getBoundingClientRect());
  if (area(clip) === 0) return null;
  for (let node = element.parentElement; node && clip; node = node.parentElement) {
    const style = view.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || Number(style.opacity) === 0) return null;
    if ([style.overflow, style.overflowX, style.overflowY].some(value => !!value && value !== "visible")) clip = intersect(clip, rectOf(node.getBoundingClientRect()));
  }
  return clip && intersect(clip, { x: 0, y: 0, width: view.innerWidth, height: view.innerHeight });
}

// ---- App overlays (per document) ----------------------------------------------------------------------------------
// Dialog panels and scrims, portals straight under <body> (menus, popovers, tooltips, toasts) and inline dropdowns
// marked [data-native-occludes] (the address suggestions) count where they overlap a native page. Other in-flow content
// of the app (status lines, the card itself) never does. Overlap is checked when an overlay appears and again after it
// changes style, class or content, and whenever a page moves, so an overlay positioned in a later pass is still caught.
const MODAL = '[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog[open]';
const TOOLTIP = '[role="tooltip"]';
/** Marks an inline dropdown drawn over a card's page area (not a portal, not a dialog): hidden pages first, as for menus. */
export const NATIVE_OCCLUDES = "data-native-occludes";
const MARKED = `[${NATIVE_OCCLUDES}],[data-dialog-scrim],[data-quick-switch-backdrop]`;
const PENDING = "data-native-occlusion-pending";
/** Main has not answered: ask again (the overlay stays hidden). */
const ASK_MS = 1000;
/** Main said no (too many reasons in that window) or failed: ask again shortly (the overlay stays hidden). */
const RETRY_MS = 250;
/** How often open overlay registrations are checked again without any event (a stale one is dropped within this). */
const SWEEP_MS = 500;
/** The app's own window / pane / global shortcuts with a modifier (key scheme), for main to pass from a focused native page. */
export function nativeAppShortcuts(): string[] {
  const combos = new Set<string>();
  for (const command of COMMANDS) {
    if (command.context !== "global" && command.context !== "window" && command.context !== "pane") continue;
    for (const combo of bindingsOf(command.id))
      if (/(^|\+)(Mod|Ctrl|Meta|Alt)\+/.test(combo) && combo.length <= BROWSER_NATIVE_LIMITS.comboLength && BROWSER_NATIVE_COMBO.test(combo)) combos.add(combo);
  }
  return [...combos].slice(0, BROWSER_NATIVE_LIMITS.combos);
}
type Overlay = { reason: string; rects: Rect[]; confirmed?: Rect[]; timer?: ReturnType<typeof setTimeout> };
type DocState = {
  stopKeys: () => void; stopRegions: () => void; observer: MutationObserver; cards: Set<() => Rect | null>;
  /** Overlays that intersect a page in this window (reason open in main). */
  overlays: Map<Element, Overlay>;
  /** Overlays seen that did not overlap a page yet: checked again when they or the pages move. */
  candidates: Set<Element>;
  opener: Element | null;
  /** Overlays the owner chose to put behind the page (「关闭它」 did not close them): no longer counted until they change. */
  dismissed: Set<Element>;
  frame: number; next: number; desk: string | null; style: HTMLStyleElement;
};
const docs = new WeakMap<Document, DocState>();
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };

/**
 * The app's own scrollbar layer (lib/overlayScrollbarManager.ts): a transparent, full-window fixed layer straight under
 * <body> from the app's start, drawing thumbs for app scrollers. Never an overlay: counted, it hid every native page
 * behind nothing (2026-12-28: a blank card under 「关闭浮层后继续浏览」 as soon as the card appeared or a thumb showed).
 */
const APP_CHROME = "[data-overlay-scrollbars]";
function overlayRoots(node: Element, root: Element | null): Element[] {
  if (node.closest(`[${NATIVE_LAYER_PENDING}],${TOOLTIP},${APP_CHROME}`)) return [];
  // Inside a portal straight under <body> (menus, popovers, tooltips, toasts) other than the app root: that portal.
  const body = node.ownerDocument.body;
  let top: Element = node;
  while (top.parentElement && top.parentElement !== body) top = top.parentElement;
  if (top.parentElement === body && top !== root && top.tagName !== "STYLE" && top.tagName !== "SCRIPT") return [top];
  const found = new Set<Element>();
  for (const child of node.querySelectorAll(`${MODAL},${MARKED}`)) found.add(child.closest(MARKED) ?? child);
  const around = node.closest(MARKED) ?? node.closest(MODAL);
  if (around) found.add(around);
  return [...found];
}
/** The gate's own suppression of a pending overlay (opacity 0 until main answers) is not the overlay being invisible. */
const SUPPRESSED = `[${PENDING}],[${NATIVE_LAYER_PENDING}]`;
const TRANSPARENT = /^(transparent|rgba\([^)]*,\s*0(\.0+)?\))$/;
const REPLACED = new Set(["IMG", "VIDEO", "CANVAS", "svg", "SVG", "IFRAME", "INPUT", "TEXTAREA", "SELECT", "BUTTON", "OBJECT", "EMBED", "PICTURE"]);
/** Does this element paint anything of its own (background, border, shadow, text, a replaced element)? */
function paintsItself(node: Element, style: CSSStyleDeclaration): boolean {
  if (style.visibility === "hidden" || style.visibility === "collapse") return false;
  if (REPLACED.has(node.tagName)) return true;
  // jsdom and old engines leave unset properties empty: only an explicit "none" / transparent / 0 counts as nothing.
  if (style.backgroundColor && !TRANSPARENT.test(style.backgroundColor.trim())) return true;
  if (style.backgroundColor === "" && style.backgroundImage === "" && style.borderTopWidth === "") return true;
  if (style.backgroundImage && style.backgroundImage !== "none") return true;
  if (style.boxShadow && style.boxShadow !== "none") return true;
  if (style.backdropFilter && style.backdropFilter !== "none") return true;
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    const width = parseFloat(style[`border${side}Width`] || "0"), color = style[`border${side}Color`] || "";
    if (width > 0 && style[`border${side}Style`] !== "none" && !TRANSPARENT.test(color.trim())) return true;
  }
  for (const child of node.childNodes) if (child.nodeType === 3 && child.textContent?.trim()) return true;
  // A scrim or card drawn by a pseudo-element.
  const view = node.ownerDocument.defaultView;
  for (const pseudo of ["::before", "::after"]) {
    const part = view?.getComputedStyle(node, pseudo);
    if (part && part.content && part.content !== "none" && part.content !== "normal") return true;
  }
  return false;
}
/**
 * Nothing of this subtree is on screen: not displayed, fully transparent (not mid-animation, not the gate's own
 * pending suppression) or clipped down to nothing (the screen-reader-only pattern).
 */
function unpainted(node: Element, style: CSSStyleDeclaration, own: Rect): boolean {
  if (style.display === "none") return true;
  if (style.opacity !== "" && Number(style.opacity) === 0 && !node.matches(SUPPRESSED) && !(typeof node.getAnimations === "function" && node.getAnimations().length > 0)) return true;
  const clips = [style.overflow, style.overflowX, style.overflowY].some(value => !!value && value !== "visible");
  return own.width <= 1 && own.height <= 1 && (clips || /rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(style.clip || ""));
}
/**
 * Where an overlay actually draws, so nothing invisible ever hides a page (2026-12-28: a blank page under 「关闭浮层后继续
 * 浏览」 with nothing on screen): its own box when it paints; otherwise (a portal wrapper with no size or no paint of its
 * own, e.g. a full-width transparent toast row) the boxes of its painted content, a few levels down. When that search
 * runs out of budget, its own box (never under-report a real overlay).
 */
function extent(node: Element, depth = 0, budget = { left: 64 }): Rect[] {
  if (node.matches(TOOLTIP)) return [];
  const view = node.ownerDocument.defaultView;
  // A native modal's ::backdrop belongs to the top layer and has no separate DOM node.
  if (node.tagName === "DIALOG" && node.hasAttribute("open") && node.matches(":modal")) {
    if (view) return [{ x: 0, y: 0, width: view.innerWidth, height: view.innerHeight }];
  }
  const own = rectOf(node.getBoundingClientRect());
  const style = view?.getComputedStyle(node);
  if (style && unpainted(node, style, own)) return [];
  // Marked overlays (scrims, the quick switcher's backdrop, inline dropdowns) count as a whole, painted or not.
  if (area(own) > 0 && (!style || node.matches(MARKED) || paintsItself(node, style))) return [own];
  if (depth >= 4) return area(own) > 0 && node.children.length ? [own] : [];
  const boxes: Rect[] = [];
  for (const child of node.children) {
    if (budget.left-- <= 0) return area(own) > 0 ? [own] : boxes;
    boxes.push(...extent(child, depth + 1, budget));
  }
  return boxes;
}
function overlaps(clip: Rect, rects: Rect[] | undefined): boolean {
  return rects?.some(rect => !!intersect(clip, rect)) ?? false;
}
function consider(state: DocState, node: Element): void {
  const prior = state.overlays.get(node);
  if (!node.isConnected) state.dismissed.delete(node);
  const rects = node.isConnected && !(state.dismissed.has(node) && coverKind(node) !== "dialog") ? extent(node) : [];
  const covered: Rect[] = [];
  if (rects.length) for (const card of state.cards) {
    const clip = card();
    if (clip && overlaps(clip, rects)) covered.push(clip);
  }
  if (covered.length === 0) {
    if (prior) close(state, node);
    if (node.isConnected) state.candidates.add(node);
    else state.candidates.delete(node);
    return;
  }
  state.candidates.delete(node);
  if (state.overlays.size === 0) state.opener = node.ownerDocument.activeElement;
  if (prior && JSON.stringify(prior.rects) === JSON.stringify(rects)) return;
  clearTimeout(prior?.timer);
  const overlay: Overlay = { reason: prior?.reason ?? `ov:${state.next++}`, rects, confirmed: prior?.confirmed };
  state.overlays.set(node, overlay);
  // An acknowledged overlay can resize while the same cards remain covered. While a gating request is in
  // flight, keep the gate up: an older request may already have changed coverage in main.
  if (!node.hasAttribute(PENDING) && covered.some(clip => !overlaps(clip, prior?.confirmed) || !overlaps(clip, prior?.rects)))
    node.setAttribute(PENDING, "");
  ask(state, node, overlay);
}
// Drawn only after main confirms its intersecting views are hidden. No answer within ASK_MS,
// `false` (too many reasons in that window) or a failure: it stays hidden and asks again while it is open. Never drawn
// over a page that is still shown.
function ask(state: DocState, node: Element, overlay: Overlay): void {
  const api = bridge.browser;
  if (!api) { overlay.confirmed = overlay.rects; node.removeAttribute(PENDING); return; }
  const awaiting = () => state.overlays.get(node) === overlay && overlay.confirmed !== overlay.rects;
  const again = (ms: number) => { clearTimeout(overlay.timer); overlay.timer = setTimeout(() => { if (awaiting()) ask(state, node, overlay); }, ms); };
  again(ASK_MS);
  void api.native({ op: "occlusion", desk: state.desk, reason: overlay.reason, open: true, rects: overlay.rects }).catch(() => false).then(answer => {
    if (!awaiting()) return;
    if (answer !== true) { again(RETRY_MS); return; }
    overlay.confirmed = overlay.rects;
    clearTimeout(overlay.timer);
    notify();
    node.removeAttribute(PENDING);
  });
}
function close(state: DocState, node: Element, restoreFocus = true): void {
  const overlay = state.overlays.get(node);
  if (!overlay) return;
  clearTimeout(overlay.timer);
  state.overlays.delete(node);
  const doc = node.ownerDocument;
  const focused = doc.activeElement;
  const last = state.overlays.size === 0;
  const restore = restoreFocus && last && (!focused || focused === doc.body || focused === state.opener || node.contains(focused));
  if (last) state.opener = null;
  node.removeAttribute(PENDING);
  void bridge.browser?.native({ op: "occlusion", desk: state.desk, reason: overlay.reason, open: false, ...(restore ? { restore: true } : {}) }).catch(() => {}).finally(() => {
    notify();
  });
}
function recheck(state: DocState): void {
  // Open newly intersecting overlays first so a move between overlays doesn't briefly restore the native view.
  for (const node of [...state.candidates]) consider(state, node);
  for (const node of [...state.overlays.keys()]) consider(state, node);
  if (state.overlays.size) notify();
}
/**
 * Main holds the owner's press on a native page that comes right after app input in this window (nativeInputHold.ts)
 * and asks here, through a long poll, whether the app has drawn its reaction. The answer goes after the next frame of
 * this document (the gate's own overlay checks of that frame run first), or after 100 ms when frames are throttled.
 */
function holdLoop(doc: Document, desk: string | null, live: () => boolean): void {
  const api = bridge.browser;
  if (!api) return;
  const view = doc.defaultView!;
  const drawn = () => new Promise<void>(resolve => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    view.requestAnimationFrame(() => view.setTimeout(finish, 0));
    view.setTimeout(finish, 100);
  });
  void (async () => {
    while (live()) {
      const reply = await api.native({ op: "hold-wait", desk }).catch(() => null);
      const answer = reply && typeof reply === "object" ? reply as BrowserNativeHoldWait : null;
      if (!live()) return;
      if (answer && "nonce" in answer && Number.isSafeInteger(answer.nonce)) {
        await drawn();
        if (!live()) return;
        void api.native({ op: "settled", desk, nonce: answer.nonce }).catch(() => {});
      } else if (answer && "outsidePress" in answer) {
        // Notify document/window outside-press handlers. Do not send a click or target any app control.
        const button = answer.outsidePress;
        doc.body.dispatchEvent(new view.PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", button }));
        doc.body.dispatchEvent(new view.MouseEvent("mousedown", { bubbles: true, button }));
      } else if (!answer || !("idle" in answer)) {
        // Not supported here (an older main, no such window): main replays held presses after its cap anyway.
        await new Promise(resolve => view.setTimeout(resolve, 5000));
      }
    }
  })();
}
/** A native page in `doc` moved: overlays that did not overlap it before may now. */
function recheckOverlays(doc: Document): void {
  const state = docs.get(doc);
  if (state) recheck(state);
}
function watch(doc: Document, desk: string | null, card: () => Rect | null): () => void {
  let state = docs.get(doc);
  if (!state) {
    const view = doc.defaultView!;
    const style = doc.createElement("style");
    // Keep focused controls mounted and focusable while suppressing paint and pointer input for a pending overlay.
    style.textContent = `[${PENDING}],[${NATIVE_LAYER_PENDING}]{opacity:0!important;pointer-events:none!important}dialog[${PENDING}]::backdrop{opacity:0!important;pointer-events:none!important}`;
    doc.head.appendChild(style);
    const root = doc.body.firstElementChild;
    // After layout (positions set in an effect or a later frame), once per frame at most.
    const later = (current: DocState) => {
      if (current.frame) return;
      current.frame = view.requestAnimationFrame(() => { current.frame = 0; if (docs.get(doc) === current) recheck(current); });
    };
    const observer = new view.MutationObserver(records => {
      const current = docs.get(doc);
      if (!current) return;
      for (const record of records) {
        if (record.type === "childList" && current.dismissed.size)
          for (const node of current.dismissed) if (node.contains(record.target)) current.dismissed.delete(node);
        for (const added of record.addedNodes) {
          if (!(added instanceof view.Element)) continue;
          for (const overlay of overlayRoots(added, root)) consider(current, overlay);
        }
        if (record.type === "attributes" && record.target instanceof view.Element && record.attributeName !== "style" && record.attributeName !== "class") {
          const target = record.target;
          if (target.matches(MODAL) || target.matches(MARKED) || record.attributeName === NATIVE_LAYER_PENDING)
            for (const overlay of overlayRoots(target, root)) consider(current, overlay);
        }
      }
      // Moves, restyles and removals: checked before the next paint (no layout read per mutation batch).
      if (current.candidates.size || current.overlays.size) later(current);
    });
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role", "aria-modal", "open", NATIVE_OCCLUDES, NATIVE_LAYER_PENDING, "data-dialog-scrim", "style", "class"] });
    const pushKeys = () => { void bridge.browser?.native({ op: "shortcuts", desk, combos: nativeAppShortcuts() }).catch(() => {}); };
    pushKeys();
    const stopKeys = subscribeKeybindings(pushKeys);
    const cards = new Set<() => Rect | null>();
    const stopRegions = registerNativeOverlayRegions(doc, desk, cards);
    // A registration never outlives its overlay: one that went away or became invisible without a mutation the observer
    // sees (a CSS animation or transition ending, a class on an ancestor) is checked again here.
    const sweep = view.setInterval(() => {
      const current = docs.get(doc);
      if (current && (current.overlays.size || current.candidates.size)) recheck(current);
    }, SWEEP_MS);
    const settle = () => { const current = docs.get(doc); if (current && (current.overlays.size || current.candidates.size)) later(current); };
    doc.addEventListener("animationend", settle, true);
    doc.addEventListener("transitionend", settle, true);
    const stopTimers = () => { view.clearInterval(sweep); doc.removeEventListener("animationend", settle, true); doc.removeEventListener("transitionend", settle, true); };
    state = { stopKeys: () => { stopTimers(); stopKeys(); }, stopRegions, observer, cards, overlays: new Map(), candidates: new Set(), opener: null, dismissed: new Set(), frame: 0, next: 1, desk, style };
    docs.set(doc, state);
    const mine = state;
    holdLoop(doc, desk, () => docs.get(doc) === mine);
    // Overlays already open when the first native card appears (checked against the page once it reports).
    for (const node of doc.body.querySelectorAll(`${MODAL},${MARKED}`))
      for (const overlay of overlayRoots(node, root)) consider(state, overlay);
    for (const node of doc.body.children) if (node !== root)
      for (const overlay of overlayRoots(node, root)) consider(state, overlay);
  }
  state.cards.add(card);
  recheck(state);
  const own = state;
  return () => {
    own.cards.delete(card);
    if (own.cards.size > 0) { recheck(own); return; }
    own.observer.disconnect(); own.style.remove(); own.stopKeys(); own.stopRegions();
    if (own.frame) doc.defaultView?.cancelAnimationFrame(own.frame);
    for (const node of [...own.overlays.keys()]) close(own, node, false);
    own.candidates.clear();
    docs.delete(doc);
  };
}
/** What kind of app overlay is over a page, for the card's 「…正挡住网页」 line. */
export type NativeCoverKind = "menu" | "popover" | "dialog" | "notice" | "panel";
export type NativeCover = { kind: NativeCoverKind; node: Element };
const KINDS: Array<[NativeCoverKind, string]> = [
  ["popover", "[data-hover-card],[data-popover]"],
  ["menu", '[role="menu"],[role="menubar"],[role="listbox"],[data-flyout]'],
  ["dialog", `${MODAL},[data-dialog-scrim],[data-quick-switch-backdrop],[data-quick-switch]`],
  ["notice", '[role="status"],[role="alert"],[data-shelf-toast]'],
];
function coverKind(node: Element): NativeCoverKind {
  // What the overlay itself is first (a hover card is a popover though it is a dialog), then what it holds, the
  // outermost kind first (a dialog with a list in it is a dialog).
  for (const [kind, selector] of KINDS) if (node.matches(selector)) return kind;
  for (const kind of ["dialog", "menu", "popover", "notice"] as const)
    if (node.querySelector(KINDS.find(([k]) => k === kind)![1])) return kind;
  return "panel";
}
/** Overlay state belongs to the card's own document, including when it is drawn in a desk. */
export function useNativeCover(host: { current: HTMLElement | null }): NativeCover | null {
  const [value, setValue] = useState<NativeCover | null>(null);
  useEffect(() => {
    const listener = () => {
      const element = host.current, doc = element?.ownerDocument;
      const state = doc && docs.get(doc);
      const clip = element && state?.overlays.size ? visibleClip(element) : null;
      let cover: NativeCover | null = null;
      if (state && clip) for (const [node, overlay] of state.overlays) if (overlaps(clip, overlay.confirmed)) { cover = { kind: coverKind(node), node }; break; }
      setValue(old => old?.node === cover?.node && old?.kind === cover?.kind ? old : cover);
    };
    listeners.add(listener); listener();
    return () => { listeners.delete(listener); };
  }, [host]);
  return value;
}
export function useNativeOccluded(host: { current: HTMLElement | null }): boolean {
  return useNativeCover(host) !== null;
}
/**
 * 「关闭它」: what the owner would do to close it — Escape in it, and a press outside it when it is the only overlay open
 * (an outside press would fold the others too: review P3 2026-12-28). One that stays open anyway is put behind the page
 * (no longer counted) until its content changes, so the owner is never left in front of a covered page.
 * A dialog is never put behind the page: it may still hold the focus and wait for an answer (review P2 2026-12-28). Its
 * button takes the owner to it instead (focusNativeCover).
 */
export function closeNativeCover(cover: NativeCover): void {
  const { node } = cover, doc = node.ownerDocument, view = doc.defaultView;
  if (!view || !node.isConnected) return;
  if (cover.kind === "dialog") { focusNativeCover(cover); return; }
  const active = doc.activeElement;
  const target = active && node.contains(active) ? active : node;
  target.dispatchEvent(new view.KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
  const known = docs.get(doc);
  // Any other app overlay open (over the page or elsewhere, painted): no outside press.
  const others = known ? [...known.overlays.keys(), ...known.candidates].some(other => other !== node && other.isConnected && extent(other).length > 0) : false;
  if (!others) {
    doc.body.dispatchEvent(new view.PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", button: 0 }));
    doc.body.dispatchEvent(new view.MouseEvent("mousedown", { bubbles: true, button: 0 }));
  }
  view.setTimeout(() => {
    const state = docs.get(doc);
    if (!state || !node.isConnected || !state.overlays.has(node) || coverKind(node) === "dialog") return;
    state.dismissed.add(node);
    recheck(state);
    notify();
  }, CLOSE_GRACE_MS);
}
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** A control that would destroy something if the owner's next Enter landed on it (删除, 移除, a danger-styled button). */
function destructive(el: Element): boolean {
  if (el.matches('[data-destructive], [data-danger], [data-tone="danger"], [data-variant="danger"], [data-variant="destructive"]')) return true;
  if (/(^|\s|:)(text|bg|border)-danger\b/.test(el.getAttribute("class") ?? "")) return true;
  const words = `${el.getAttribute("aria-label") ?? ""} ${el.textContent ?? ""}`;
  return /删除|刪除|移除|清空|丢弃|丟棄|永久|delete|remove|discard|erase|destroy|wipe/i.test(words);
}
/**
 * 「转到对话框」: the focus into the dialog — its focused control; else what it marks to take the focus ([autofocus],
 * [data-autofocus]); else its first control that destroys nothing; else the dialog itself (review P3 2026-12-28: never a
 * 「删除」 that the owner's next Enter would press).
 */
export function focusNativeCover(cover: NativeCover): void {
  const { node } = cover;
  if (!node.isConnected) return;
  const doc = node.ownerDocument;
  if (doc.activeElement && node.contains(doc.activeElement) && doc.activeElement !== doc.body) return;
  const marked = node.querySelector<HTMLElement>("[autofocus], [data-autofocus]");
  const safe = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].find(el => !destructive(el));
  const target = marked ?? safe ?? (node as HTMLElement);
  if (target === node && !node.hasAttribute("tabindex")) node.setAttribute("tabindex", "-1");
  target.focus?.({ preventScroll: true });
}
/** How long 「关闭它」 waits for the overlay to close itself before putting it behind the page. */
export const CLOSE_GRACE_MS = 300;

/** Install a decoded backing image while the live view covers it. Opening an overlay never waits on capture or decode. */
export function useNativeOverlayFrame(host: { current: HTMLElement | null }, hostId: string | undefined, tabKey: string,
  desk: string | null, active: boolean, guestId?: string, pageGeneration?: number, covered = false): string | undefined {
  const [frame, setFrame] = useState<BrowserNativeFrozenFrame>();
  useEffect(() => {
    const element = host.current, api = bridge.browser;
    if (!active || !element || !api || !hostId || !guestId || pageGeneration === undefined) { setFrame(undefined); return; }
    const doc = element.ownerDocument, win = doc.defaultView!;
    let live = true, capturing = false, timer: number | undefined, last = 0;
    const read = async () => {
      timer = undefined;
      if (!live || capturing || !visibleClip(element)) return;
      capturing = true;
      last = Date.now();
      try {
        const next = await api.native({ op: "overlay-frame", desk, hostId, tabKey }) as BrowserNativeFrozenFrame | null;
        if (!live || next?.guestId !== guestId || next.pageGeneration !== pageGeneration
          || !next.image.startsWith("data:image/jpeg;base64,") || next.image.length > MAX_BROWSER_THUMBNAIL_URL_LENGTH) return;
        const image = new win.Image();
        image.src = next.image;
        await image.decode();
        if (live) setFrame(next);
      } catch { /* The live page does not depend on its backing image. */ }
      finally { capturing = false; }
    };
    const schedule = () => {
      if (capturing || timer !== undefined || Date.now() - last < 450) return;
      timer = win.setTimeout(() => void read(), 0);
    };
    // Wait for the initial native surface. After that, refresh on app activity or layout, with no idle capture loop.
    // Covered with no frame yet (an overlay was already open when the tab came up): main captures the hidden page's last
    // picture (measured, Electron 44.5.1), so the card shows the page frozen instead of a blank placeholder.
    timer = win.setTimeout(() => void read(), covered ? 0 : 220);
    const events = ["pointerover", "pointerdown", "keydown", "scroll"] as const;
    for (const event of events) doc.addEventListener(event, schedule, { capture: true, passive: true });
    const resize = win.ResizeObserver ? new win.ResizeObserver(schedule) : null;
    resize?.observe(element);
    return () => {
      live = false;
      win.clearTimeout(timer);
      resize?.disconnect();
      for (const event of events) doc.removeEventListener(event, schedule, true);
    };
  }, [active, host, hostId, tabKey, desk, guestId, pageGeneration, covered]);
  return active && frame?.guestId === guestId && frame?.pageGeneration === pageGeneration ? frame?.image : undefined;
}

// ---- The card's page area ---------------------------------------------------------------------------------------
export type NativeViewportState = "shown" | "parked";
/**
 * While `active`, presents the tab in this card's window and reports its page area once per frame at most (layout
 * changes, ancestor scrolls, window resize / app zoom, and a light poll for animations, Shelf and desk moves). Parks
 * the page when inactive or unmounted.
 */
export function useNativeViewport(host: { current: HTMLElement | null }, hostId: string | undefined, tabKey: string, desk: string | null, active: boolean): NativeViewportState {
  const [state, setState] = useState<NativeViewportState>("parked");
  useEffect(() => {
    const element = host.current, api = bridge.browser;
    if (!active || !element || !hostId || !api) { setState("parked"); return; }
    const doc = element.ownerDocument, view = doc.defaultView!;
    let generation = 0, seq = 0, frame = 0, poll: ReturnType<typeof setInterval> | undefined, disposed = false;
    let last = "";
    const send = () => {
      frame = 0;
      if (disposed || !generation) return;
      // Report and clip the same sample. Ancestors can move independently, even during an idle poll.
      const rect = rectOf(element.getBoundingClientRect()), clip = visibleClip(element, rect);
      const key = JSON.stringify([rect, clip]);
      if (key === last) return;
      last = key;
      seq++;
      setState(clip ? "shown" : "parked");
      // The page moved: an app overlay that did not overlap it before may now.
      recheckOverlays(doc);
      void api.native({ op: "report", hostId, tabKey, generation, seq, rect, clip }).catch(() => {});
    };
    const schedule = () => { if (!frame && !disposed) frame = view.requestAnimationFrame(send); };
    const stopWatch = watch(doc, desk, () => visibleClip(element));
    // The card's own window's observer (a desk is another realm).
    const resize = new view.ResizeObserver(schedule);
    resize.observe(element);
    view.addEventListener("resize", schedule);
    doc.addEventListener("scroll", schedule, { capture: true, passive: true });
    doc.addEventListener("transitionend", schedule, true);
    doc.addEventListener("animationend", schedule, true);
    void api.native({ op: "present", hostId, tabKey, desk }).then(result => {
      const value = result as { generation?: unknown } | null;
      if (!value || !Number.isSafeInteger(value.generation)) return;
      generation = value.generation as number;
      if (disposed) {
        void api.native({ op: "park", hostId, tabKey, generation, seq: 1 }).catch(() => {});
        return;
      }
      schedule();
      // Shelf / desk / CSS-animation moves without a resize or scroll event: a light check every 200 ms.
      poll = setInterval(schedule, 200);
    }).catch(() => {});
    return () => {
      disposed = true;
      if (frame) view.cancelAnimationFrame(frame);
      if (poll) clearInterval(poll);
      resize.disconnect();
      view.removeEventListener("resize", schedule);
      doc.removeEventListener("scroll", schedule, { capture: true });
      doc.removeEventListener("transitionend", schedule, true);
      doc.removeEventListener("animationend", schedule, true);
      stopWatch();
      if (generation) void api.native({ op: "park", hostId, tabKey, generation, seq: seq + 1 }).catch(() => {});
      setState("parked");
    };
  }, [active, hostId, tabKey, desk, host]);
  return state;
}
