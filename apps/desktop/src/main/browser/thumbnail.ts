import type { NativeImage } from "electron";
import { MAX_BROWSER_THUMBNAIL_BYTES } from "../../shared/browser";

export const BROWSER_THUMBNAIL_INTERVAL_MS = 200;
export const BROWSER_THUMBNAIL_QUALITY = 88;
export const BROWSER_THUMBNAIL_FALLBACK_WIDTH = 1280;

/** Shared output budget for carrier paints and snapshots of live native tabs. */
export function browserThumbnail(image: NativeImage, maxEdge?: number): string | undefined {
  try {
    let size = image.getSize();
    if (size.width < 1 || size.height < 1) return;
    if (maxEdge && Math.max(size.width, size.height) > maxEdge) {
      image = image.resize(size.width >= size.height ? { width: maxEdge, quality: "good" } : { height: maxEdge, quality: "good" });
      size = image.getSize();
    }
    let bytes = image.toJPEG(BROWSER_THUMBNAIL_QUALITY);
    if (bytes.length > MAX_BROWSER_THUMBNAIL_BYTES) bytes = image.toJPEG(70);
    if (bytes.length > MAX_BROWSER_THUMBNAIL_BYTES && size.width > BROWSER_THUMBNAIL_FALLBACK_WIDTH)
      bytes = image.resize({ width: BROWSER_THUMBNAIL_FALLBACK_WIDTH, quality: "best" }).toJPEG(70);
    if (bytes.length <= MAX_BROWSER_THUMBNAIL_BYTES) return `data:image/jpeg;base64,${bytes.toString("base64")}`;
  } catch { /* An unavailable thumbnail must not affect the tab. */ }
}

/** Freeze fallback, drawn at the page's full CSS size. Preserve high-DPI detail within the same IPC budget. */
export function browserOverlayFrame(image: NativeImage): string | undefined {
  try {
    const size = image.getSize();
    const longest = Math.max(size.width, size.height);
    if (!size.width || !size.height) return;
    let previous = Infinity;
    for (const limit of [3072, 2560, 2048, 1536, 1024]) {
      const edge = Math.min(longest, limit);
      if (edge === previous) continue;
      previous = edge;
      const frame = longest <= limit ? image : image.resize(size.width >= size.height ? { width: limit, quality: "good" } : { height: limit, quality: "good" });
      for (const quality of [88, 74]) {
        const bytes = frame.toJPEG(quality);
        if (bytes.length > 0 && bytes.length <= MAX_BROWSER_THUMBNAIL_BYTES) return `data:image/jpeg;base64,${bytes.toString("base64")}`;
      }
    }
  } catch { /* A missing fallback image never prevents an overlay opening. */ }
}
