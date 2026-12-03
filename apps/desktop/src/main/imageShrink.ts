// Main-side image fitting for files main reads itself (the composer's 选择图片 dialog, 启动页立绘 import): the same
// rule as the renderer's lib/imageFit.ts (owner 2026-12-02: shrink instead of refusing) with Electron's nativeImage.
// Longest edge first, then JPEG quality steps (PNG for a picture with transparency, or when the destination needs PNG),
// then smaller again. `decode` is nativeImage.createFromBuffer, injected so this stays testable.
import type { NativeImage } from "electron";

/** Sources above this are refused, as in the renderer (decoding them would hold hundreds of MB). */
export const IMAGE_SOURCE_MAX_BYTES = 50 * 1024 * 1024;

export type DecodeImage = (bytes: Buffer) => NativeImage;
export interface ShrinkOptions {
  maxEdge: number;
  maxBytes: number;
  /** The destination accepts only PNG. */
  png?: boolean;
}
export interface ShrunkImage {
  bytes: Buffer;
  type: "image/jpeg" | "image/png";
  width: number;
  height: number;
}

const QUALITIES = [90, 82, 74, 65, 55, 45];
const MIN_EDGE = 64;

/** Any pixel not fully opaque (BGRA / RGBA: alpha is the 4th byte either way), on a small copy. */
function hasAlpha(image: NativeImage): boolean {
  const { width, height } = image.getSize();
  const scale = Math.min(1, 256 / Math.max(width, height));
  const small = scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }) : image;
  const data = small.toBitmap();
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true;
  return false;
}

/** The fitted bytes; null when they do not decode or are over IMAGE_SOURCE_MAX_BYTES. */
export function shrinkImage(decode: DecodeImage, bytes: Buffer, options: ShrinkOptions): ShrunkImage | null {
  if (bytes.length > IMAGE_SOURCE_MAX_BYTES) return null;
  const image = decode(bytes);
  if (image.isEmpty()) return null;
  const { width, height } = image.getSize();
  if (width < 1 || height < 1) return null;
  const png = options.png || hasAlpha(image);
  let edge = Math.min(options.maxEdge, Math.max(width, height));
  for (;;) {
    const scale = Math.min(1, edge / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const sized = scale < 1 ? image.resize({ width: w, height: h, quality: "best" }) : image;
    if (png) {
      const out = sized.toPNG();
      if (out.length <= options.maxBytes) return { bytes: out, type: "image/png", width: w, height: h };
    } else {
      for (const q of QUALITIES) {
        const out = sized.toJPEG(q);
        if (out.length <= options.maxBytes) return { bytes: out, type: "image/jpeg", width: w, height: h };
      }
    }
    if (edge <= MIN_EDGE) return null;
    edge = Math.max(MIN_EDGE, Math.floor(edge * 0.75));
  }
}
