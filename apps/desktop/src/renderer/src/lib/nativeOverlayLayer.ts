import { APP_NAME } from "../../../shared/brand";
import { useLayoutEffect, useState, type RefObject } from "react";
import { nativeOverlayDesk, nativePageIntersects, NATIVE_LAYER_PENDING } from "./nativeOverlayRegions";
import { BROWSER_OVERLAY_RECTS, BROWSER_OVERLAY_TOKEN, type BrowserNativeDesk, type BrowserNativeRect, type BrowserOverlayInput } from "../../../shared/browserNativeTabs";
import { mirrorDocument } from "./deskDocument";

interface OverlayLayer {
  readonly win: Window;
  readonly root: HTMLElement;
  shape(rect: BrowserNativeRect | BrowserNativeRect[]): Promise<boolean>;
  close(): void;
}

const readRect = (node: Element): BrowserNativeRect => {
  const r = node.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
};

/** An about:blank child opened by the main renderer, even for a portal whose owner is a Desk. */
export async function openNativeOverlay(doc: Document, desk: BrowserNativeDesk, rect: BrowserNativeRect, input: BrowserOverlayInput): Promise<OverlayLayer | null> {
  if (!nativePageIntersects(doc, rect)) return null;
  // Shared overlays also render without a DOM. Only resolve the Electron bridge on the live-window path.
  const api = (await import("../bridge").catch(() => null))?.bridge.browser;
  if (!api) return null;
  const answer = await api.native({ op: "overlay-ticket", desk, rect, input }).catch(() => null);
  if (typeof answer !== "string" || !BROWSER_OVERLAY_TOKEN.test(answer)) return null;
  const token = answer;
  const close = () => api.native({ op: "overlay-close", desk, token }).catch(() => false);
  const win = window.open("about:blank", token);
  if (!win) { void close(); return null; }
  try {
    const child = win.document;
    child.title = doc.title || APP_NAME;
    const root = child.createElement("div");
    root.id = "root";
    const css = child.createElement("style");
    css.textContent = "html,body,#root{background:transparent!important;overflow:hidden!important}";
    child.head.append(css);
    child.body.append(root);
    const stopMirror = mirrorDocument(doc, child);
    let closed = false;
    return {
      win, root,
      shape: async next => !closed && !win.closed && await api.native({ op: "overlay-shape", desk, token, rects: Array.isArray(next) ? next : [next] }).catch(() => false) === true,
      close() {
        if (closed) return;
        closed = true;
        stopMirror();
        void close().then(result => { if (result !== true && !win.closed) win.close(); });
      },
    };
  } catch {
    void close();
    return null;
  }
}

/**
 * Measure in the owner DOM before moving an app panel to its native popup. The source only waits when it overlaps
 * a live page. A refused or unavailable popup reenters the existing DOM gate and its snapshot fallback.
 */
export function useNativeOverlay(open: boolean, panel: RefObject<HTMLElement | null>, input: BrowserOverlayInput, sourceRoot = panel) {
  const [portal, setPortal] = useState<{ layer: OverlayLayer; source: BrowserNativeRect; doc: Document } | null>(null);
  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    const element = panel.current;
    const doc = element.ownerDocument;
    const original = sourceRoot.current ?? element;
    const source = readRect(element);
    if (!nativePageIntersects(doc, source)) return;
    original.setAttribute(NATIVE_LAYER_PENDING, "");
    let alive = true, pending = true, layer: OverlayLayer | null = null;
    const timer = setTimeout(() => {
      pending = false;
      original.removeAttribute(NATIVE_LAYER_PENDING);
    }, 600);
    void openNativeOverlay(doc, nativeOverlayDesk(doc), source, input).then(answer => {
      if (!alive || !pending) { answer?.close(); return; }
      pending = false;
      clearTimeout(timer);
      if (!answer) { original.removeAttribute(NATIVE_LAYER_PENDING); return; }
      layer = answer;
      setPortal({ layer, source, doc });
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      original.removeAttribute(NATIVE_LAYER_PENDING);
      layer?.close();
      setPortal(previous => previous?.layer === layer ? null : previous);
    };
  }, [open, panel, input, sourceRoot]);

  useLayoutEffect(() => {
    if (!open || !portal || !panel.current) return;
    const { layer, doc } = portal;
    const element = panel.current;
    let live = true, last = "", frame = 0;
    const lose = () => {
      if (!live) return;
      layer.close();
      setPortal(previous => previous === portal ? null : previous);
    };
    const shape = () => {
      frame = 0;
      const extras = [...element.ownerDocument.querySelectorAll("[data-flyout],[data-menu-info-tip]")];
      const rects = [element, ...extras].map(readRect).filter(rect => rect.width > 0 && rect.height > 0);
      if (!rects.length) return;
      if (rects.length > BROWSER_OVERLAY_RECTS) { lose(); return; }
      const key = JSON.stringify(rects);
      if (key === last) return;
      last = key;
      void layer.shape(rects).then(ok => { if (!ok) lose(); });
    };
    const ownerWindow = doc.defaultView!;
    const elementWindow = element.ownerDocument.defaultView!;
    const schedule = () => { if (live && !frame) frame = ownerWindow.requestAnimationFrame(shape); };
    const observer = elementWindow.ResizeObserver ? new elementWindow.ResizeObserver(schedule) : null;
    const changes = new elementWindow.MutationObserver(schedule);
    observer?.observe(element);
    changes.observe(element.ownerDocument.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden"] });
    ownerWindow.addEventListener("resize", schedule);
    layer.win.addEventListener("pagehide", lose, { once: true });
    const closedCheck = ownerWindow.setInterval(() => { if (layer.win.closed) lose(); }, 250);
    shape();
    return () => {
      live = false;
      if (frame) ownerWindow.cancelAnimationFrame(frame);
      observer?.disconnect();
      changes.disconnect();
      ownerWindow.clearInterval(closedCheck);
      ownerWindow.removeEventListener("resize", schedule);
      layer.win.removeEventListener("pagehide", lose);
    };
  }, [open, portal, panel]);
  return open ? portal : null;
}
