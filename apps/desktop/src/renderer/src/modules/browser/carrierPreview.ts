import type { BrowserNativeRequest } from "../../../../shared/browserNativeTabs";
import { safeBrowserThumbnail } from "./browserState";

type Pull = Extract<BrowserNativeRequest, { op: "carrier-preview" }>;
/** A card consumes its own response. No broadcast, hidden cache or next request until another rendering opportunity. */
export function watchCarrierPreview(node: HTMLElement, tab: Omit<Pull, "op" | "edge" | "refresh">,
  request: (value: BrowserNativeRequest) => Promise<unknown>, show: (frame?: string) => void) {
  const doc = node.ownerDocument, win = doc.defaultView!;
  let inView = false, active = false, disposed = false, generation = 0, timer = 0, raf = 0;
  const pull = async (turn: number, refresh: boolean) => {
    if (turn !== generation || !active) return;
    const rect = node.getBoundingClientRect();
    const edge = Math.min(4096, Math.max(1, Math.ceil(Math.max(rect.width, rect.height) * win.devicePixelRatio)));
    const reply = await request({ op: "carrier-preview", ...tab, edge, refresh }).catch(() => null);
    if (turn !== generation || !active) return;
    const image = safeBrowserThumbnail(reply);
    if (image) {
      show(image);
      raf = win.requestAnimationFrame(() => { void pull(turn, false); });
    } else {
      // The renderer can become visible just before its BrowserWindow does. Retry the first repaint
      // until it succeeds. Once displayed, leave a static page alone on ordinary long-poll timeouts.
      timer = win.setTimeout(() => { void pull(turn, refresh); }, 250);
    }
  };
  const update = () => {
    const visible = !disposed && inView && doc.visibilityState === "visible";
    if (visible === active) return;
    active = visible;
    generation++;
    if (active) void pull(generation, true);
    else {
      win.clearTimeout(timer);
      win.cancelAnimationFrame(raf);
      show(undefined);
      void request({ op: "carrier-preview", ...tab, edge: 0, refresh: false }).catch(() => {});
    }
  };
  const observer = new win.IntersectionObserver(entries => {
    const entry = entries.at(-1);
    inView = !!entry && entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0;
    update();
  });
  observer.observe(node);
  doc.addEventListener("visibilitychange", update);
  return () => {
    disposed = true;
    observer.disconnect();
    doc.removeEventListener("visibilitychange", update);
    update();
  };
}
