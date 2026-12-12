// Route C phase 2: a native tab's page is main's own view over the card (BROWSER_NATIVE_CHANNEL). The card keeps its
// [data-browser-viewport] area empty and tells main where it is, once per frame at most; main decides what is shown.
// App overlays (menus, dialogs, toasts, confirmations) are found in the card's document as they are inserted: they stay
// invisible until main has hidden the native views of that window, so no page pixel or click is ever above them.
import { useEffect, useState } from "react";
import { bridge } from "../../bridge";
import { BROWSER_NATIVE_COMBO, BROWSER_NATIVE_LIMITS, type BrowserNativeRect } from "../../../../shared/browserNativeTabs";
import { bindingsOf, COMMANDS, subscribeKeybindings } from "../../lib/keybindings";

type Rect = BrowserNativeRect;
const area = (r: Rect | null) => r ? r.width * r.height : 0;
function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width), bottom = Math.min(a.y + a.height, b.y + b.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
}
const rectOf = (r: DOMRect | DOMRectReadOnly): Rect => ({ x: r.x, y: r.y, width: r.width, height: r.height });

/** The part of `element` not cut off by a clipping ancestor or its window; null when nothing of it is visible. */
export function visibleClip(element: Element): Rect | null {
  const view = element.ownerDocument.defaultView;
  if (!view) return null;
  let clip: Rect | null = rectOf(element.getBoundingClientRect());
  if (area(clip) === 0) return null;
  for (let node = element.parentElement; node && clip; node = node.parentElement) {
    const style = view.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || Number(style.opacity) === 0) return null;
    if ([style.overflow, style.overflowX, style.overflowY].some(value => !!value && value !== "visible")) clip = intersect(clip, rectOf(node.getBoundingClientRect()));
  }
  return clip && intersect(clip, { x: 0, y: 0, width: view.innerWidth, height: view.innerHeight });
}

// ---- App overlays (per document) ----------------------------------------------------------------------------------
// Dialogs anywhere (whole window). Portals straight under <body> (menus, popovers, tooltips, toasts) and inline dropdowns
// marked [data-native-occludes] (the address suggestions) count where they overlap a native page. Other in-flow content
// of the app (status lines, the card itself) never does. Overlap is checked when an overlay appears and again after it
// changes style, class or content, and whenever a page moves, so an overlay positioned in a later pass is still caught.
const MODAL = '[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog[open]';
/** Marks an inline dropdown drawn over a card's page area (not a portal, not a dialog): hidden pages first, as for menus. */
export const NATIVE_OCCLUDES = "data-native-occludes";
const MARKED = `[${NATIVE_OCCLUDES}]`;
const PENDING = "data-native-occlusion-pending";
/** Main has not answered: ask again (the overlay stays hidden). */
const ASK_MS = 1000;
/** Main said no (too many reasons in that window) or failed: ask again shortly (the overlay stays hidden). */
const RETRY_MS = 250;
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
type Overlay = { reason: string; shown: boolean; timer?: ReturnType<typeof setTimeout> };
type DocState = {
  stopKeys: () => void; observer: MutationObserver; cards: Set<() => Rect | null>;
  /** Overlays that hide the pages of this window (reason open in main). */
  overlays: Map<Element, Overlay>;
  /** Overlays seen that did not overlap a page yet: checked again when they or the pages move. */
  candidates: Set<Element>;
  frame: number; next: number; desk: string | null; style: HTMLStyleElement;
};
const docs = new WeakMap<Document, DocState>();
let occluding = 0;
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };

function overlayRoots(node: Element, root: Element | null): Element[] {
  if (node.matches(MODAL)) return [node];
  // Inside a portal straight under <body> (menus, popovers, tooltips, toasts) other than the app root: that portal.
  const body = node.ownerDocument.body;
  let top: Element = node;
  while (top.parentElement && top.parentElement !== body) top = top.parentElement;
  const found = new Set<Element>(node.querySelectorAll(`${MODAL},${MARKED}`));
  if (top.parentElement === body && top !== root && top.tagName !== "STYLE" && top.tagName !== "SCRIPT") found.add(top);
  const around = node.closest(MODAL) ?? node.closest(MARKED);
  if (around) found.add(around);
  return [...found];
}
/**
 * Where an overlay draws: its own box, or (a portal wrapper with no size of its own whose content is positioned) the
 * boxes of its content, a few levels down.
 */
function extent(node: Element, depth = 0, budget = { left: 64 }): Rect[] {
  const own = rectOf(node.getBoundingClientRect());
  if (area(own) > 0) return [own];
  if (depth >= 4) return [];
  const boxes: Rect[] = [];
  for (const child of node.children) {
    if (budget.left-- <= 0) break;
    boxes.push(...extent(child, depth + 1, budget));
  }
  return boxes;
}
function covers(state: DocState, node: Element): boolean {
  if (node.matches(MODAL) || node.querySelector(MODAL)) return true;
  const boxes = extent(node);
  for (const card of state.cards) { const c = card(); if (c && boxes.some(box => intersect(c, box))) return true; }
  return false;
}
function consider(state: DocState, node: Element): void {
  if (state.overlays.has(node)) return;
  if (!node.isConnected) { state.candidates.delete(node); return; }
  if (!covers(state, node)) { state.candidates.add(node); return; }
  state.candidates.delete(node);
  const overlay: Overlay = { reason: `ov:${state.next++}`, shown: false };
  state.overlays.set(node, overlay);
  occluding++; notify();
  node.setAttribute(PENDING, "");
  ask(state, node, overlay);
}
// Drawn only after main answered `true` (its native views in this window are hidden by then). No answer within ASK_MS,
// `false` (too many reasons in that window) or a failure: it stays hidden and asks again while it is open. Never drawn
// over a page that is still shown.
function ask(state: DocState, node: Element, overlay: Overlay): void {
  const api = bridge.browser;
  if (!api) { overlay.shown = true; node.removeAttribute(PENDING); return; }
  const again = (ms: number) => { clearTimeout(overlay.timer); overlay.timer = setTimeout(() => { if (state.overlays.get(node) === overlay && !overlay.shown) ask(state, node, overlay); }, ms); };
  again(ASK_MS);
  void api.native({ op: "occlusion", desk: state.desk, reason: overlay.reason, open: true }).then(answer => answer === true, () => false).then(ok => {
    if (state.overlays.get(node) !== overlay || overlay.shown) return;
    if (!ok) { again(RETRY_MS); return; }
    overlay.shown = true;
    clearTimeout(overlay.timer);
    node.removeAttribute(PENDING);
  });
}
function close(state: DocState, node: Element): void {
  const overlay = state.overlays.get(node);
  if (!overlay) return;
  clearTimeout(overlay.timer);
  state.overlays.delete(node);
  occluding--; notify();
  void bridge.browser?.native({ op: "occlusion", desk: state.desk, reason: overlay.reason, open: false }).catch(() => {});
}
function recheck(state: DocState): void {
  // Gone, or emptied (a portal container that stays in the document).
  for (const node of [...state.overlays.keys()]) if (!node.isConnected || extent(node).length === 0) close(state, node);
  for (const node of [...state.candidates]) consider(state, node);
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
      const answer = await api.native({ op: "hold-wait", desk }).catch(() => null) as { nonce?: unknown; idle?: unknown } | null;
      if (!live()) return;
      if (answer && Number.isSafeInteger(answer.nonce)) {
        await drawn();
        if (!live()) return;
        void api.native({ op: "settled", desk, nonce: answer.nonce as number }).catch(() => {});
      } else if (!answer || answer.idle !== true) {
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
    style.textContent = `[${PENDING}]{visibility:hidden!important}`;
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
        for (const added of record.addedNodes) {
          if (!(added instanceof view.Element)) continue;
          for (const overlay of overlayRoots(added, root)) consider(current, overlay);
        }
        if (record.type === "attributes" && record.target instanceof view.Element && record.attributeName !== "style" && record.attributeName !== "class") {
          const target = record.target;
          if (target.matches(MODAL) || target.matches(MARKED)) consider(current, target);
        }
      }
      // Moves, restyles and removals: checked before the next paint (no layout read per mutation batch).
      if (current.candidates.size || current.overlays.size) later(current);
    });
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role", "aria-modal", "open", NATIVE_OCCLUDES, "style", "class"] });
    const pushKeys = () => { void bridge.browser?.native({ op: "shortcuts", desk, combos: nativeAppShortcuts() }).catch(() => {}); };
    pushKeys();
    state = { stopKeys: subscribeKeybindings(pushKeys), observer, cards: new Set(), overlays: new Map(), candidates: new Set(), frame: 0, next: 1, desk, style };
    docs.set(doc, state);
    const mine = state;
    holdLoop(doc, desk, () => docs.get(doc) === mine);
    // Overlays already open when the first native card appears (checked against the page once it reports).
    for (const node of doc.body.querySelectorAll(`${MODAL},${MARKED}`)) consider(state, node);
  }
  state.cards.add(card);
  const own = state;
  return () => {
    own.cards.delete(card);
    if (own.cards.size > 0) return;
    own.observer.disconnect(); own.style.remove(); own.stopKeys();
    if (own.frame) doc.defaultView?.cancelAnimationFrame(own.frame);
    for (const node of [...own.overlays.keys()]) { node.removeAttribute(PENDING); close(own, node); }
    own.candidates.clear();
    docs.delete(doc);
  };
}
/** An app overlay (this app's whole UI) currently hides native pages. */
export function useNativeOccluded(): boolean {
  const [value, setValue] = useState(occluding > 0);
  useEffect(() => { const listener = () => setValue(occluding > 0); listeners.add(listener); listener(); return () => { listeners.delete(listener); }; }, []);
  return value;
}

// ---- The card's page area ---------------------------------------------------------------------------------------
export type NativeViewportState = "shown" | "parked" | "clipped";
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
      const rect = rectOf(element.getBoundingClientRect()), clip = visibleClip(element);
      const key = JSON.stringify([rect, clip]);
      if (key === last) return;
      last = key;
      seq++;
      const whole = !!clip && Math.abs(area(clip) - area(rect)) < 1;
      setState(whole ? "shown" : "clipped");
      void api.native({ op: "report", hostId, tabKey, generation, seq, rect, clip }).catch(() => {});
      // The page moved: an app overlay that did not overlap it before may now.
      recheckOverlays(doc);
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
