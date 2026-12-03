// One image fitter for every place the owner picks, drops or pastes a picture (owner 2026-12-02 「XX 图片不能超过
// 2MB——你不能内置一个小的算法直接压缩吗」): instead of refusing a large file, scale the longest edge down to what the
// use needs, then re-encode with a stepping quality until it fits the byte cap; a picture with transparency stays
// WebP / PNG. Only an extreme source (over IMAGE_SOURCE_MAX_BYTES) or one that does not decode is refused.
// Decoding (createImageBitmap) and encoding (OffscreenCanvas.convertToBlob) run off the UI thread in Chromium; the
// only synchronous step is drawing the already-scaled bitmap. Main-side pickers use main/imageShrink.ts.

/** Larger sources are refused outright (decoding them would hold hundreds of MB). */
export const IMAGE_SOURCE_MAX_BYTES = 50 * 1024 * 1024;

export type FitType = "image/webp" | "image/jpeg" | "image/png";

export class ImageFitError extends Error {
  constructor(readonly code: "tooLarge" | "unreadable") {
    super(`image-fit: ${code}`);
  }
}

export interface FitOptions {
  /** Longest edge of the result, px. */
  maxEdge: number;
  /** Encoded size cap of the result, bytes. */
  maxBytes: number;
  /** Output types the destination accepts (default all three). */
  types?: readonly FitType[];
  /** Return the file untouched when it already fits (default true). */
  keepOriginal?: boolean;
}

export interface FittedImage {
  blob: Blob;
  type: string;
  width: number;
  height: number;
  /** false = the original file, untouched. */
  changed: boolean;
}

const QUALITIES = [0.9, 0.82, 0.74, 0.65, 0.55, 0.45];
const SHRINK = 0.75;
const MIN_EDGE = 64;

type Canvas2D = { width: number; height: number; getContext(kind: "2d"): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null };

function canvasOf(width: number, height: number): Canvas2D {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function encode(canvas: Canvas2D, type: FitType, quality?: number): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) return canvas.convertToBlob({ type, quality }).catch(() => null);
  return new Promise((resolve) => (canvas as HTMLCanvasElement).toBlob((b) => resolve(b), type, quality));
}

/** Any pixel not fully opaque (sampled on a small copy: a fully transparent border shows up there too). */
function hasAlpha(bitmap: ImageBitmap): boolean {
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvasOf(w, h).getContext("2d");
  if (!ctx) return true;
  ctx.drawImage(bitmap, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true;
  return false;
}

/** The longest edge ≤ `edge`, scaled by the decoder when it can (no full-size canvas), else by the draw. */
async function drawAt(bitmap: ImageBitmap, edge: number): Promise<Canvas2D> {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
  let source: ImageBitmap = bitmap;
  let resized: ImageBitmap | null = null;
  if (scale < 1) {
    try {
      resized = await createImageBitmap(bitmap, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
      source = resized;
    } catch {
      // Engine without decoder resize: the draw below scales.
    }
  }
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageFitError("unreadable");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  resized?.close();
  return canvas;
}

/** `file` scaled and re-encoded to fit; throws ImageFitError("tooLarge" | "unreadable"). */
export async function fitImage(file: Blob, options: FitOptions): Promise<FittedImage> {
  if (file.size > IMAGE_SOURCE_MAX_BYTES) throw new ImageFitError("tooLarge");
  const types = options.types ?? ["image/webp", "image/jpeg", "image/png"];
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageFitError("unreadable");
  }
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    if (options.keepOriginal !== false && types.includes(file.type as FitType) && file.size <= options.maxBytes && longest <= options.maxEdge) {
      return { blob: file, type: file.type, width: bitmap.width, height: bitmap.height, changed: false };
    }
    const alpha = file.type !== "image/jpeg" && hasAlpha(bitmap);
    // Transparency: WebP (lossy, keeps alpha), else PNG. Opaque: JPEG, else WebP, else PNG.
    const order: FitType[] = alpha ? ["image/webp", "image/png"] : ["image/jpeg", "image/webp", "image/png"];
    const type: FitType = order.find((x) => types.includes(x)) ?? types[0] ?? "image/png";
    let edge = Math.min(options.maxEdge, longest);
    for (;;) {
      const canvas = await drawAt(bitmap, edge);
      for (const quality of type === "image/png" ? [undefined] : QUALITIES) {
        const blob = await encode(canvas, type, quality);
        if (blob && blob.size <= options.maxBytes) return { blob, type, width: canvas.width, height: canvas.height, changed: true };
      }
      if (edge <= MIN_EDGE) throw new ImageFitError("tooLarge");
      edge = Math.max(MIN_EDGE, Math.floor(edge * SHRINK));
    }
  } finally {
    bitmap.close();
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

/** Encoded bytes a data URL of at most `chars` characters can hold. */
export const dataUrlCapBytes = (chars: number, prefix = 32): number => Math.floor(((chars - prefix) * 3) / 4);
