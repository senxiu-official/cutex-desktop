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
