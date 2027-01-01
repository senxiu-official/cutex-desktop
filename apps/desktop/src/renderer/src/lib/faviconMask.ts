// A favicon in a page's Rail colour (owner 2026-12-16: a page colour tints every Rail icon the same way, the fixed pages'
// marks and 自动's favicons included). A favicon is an image, so it is drawn as a mask: its shape, filled with the
// page's ink (lib/shelfIcons pageInkStyle: ≥ 4.5:1 on light and dark Rails). A favicon on a filled background (a square
// or a disk with the logo drawn in another colour) would mask to a plain block, and an empty one to nothing, so for those
// the page's line icon is drawn instead (`PageGlyph.fallback`), as it is until the favicon has been read. Only `data:`
// favicons reach here (no request); reading one's pixels from a data URL never taints the canvas.
import { useEffect, useState } from "react";

/** Share of the image's pixels that are mostly opaque: a logo's shape stays under it, a filled square or disk does not. */
const MAX_COVER = 0.6;
const MIN_COVER = 0.02;

/** Whether an image's alpha (one 0–255 value per pixel) gives a usable shape: some ink, not a filled background. */
export function hasShapeAlpha(alpha: ArrayLike<number>): boolean {
  if (!alpha.length) return false;
  let solid = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i]! > 128) solid++;
  const cover = solid / alpha.length;
  return cover >= MIN_COVER && cover < MAX_COVER;
}

const known = new Map<string, boolean>();
const SIZE = 32;

function remember(src: string, ok: boolean): void {
  if (known.size >= 200) known.clear();
  known.set(src, ok);
}

/** Reads a data-URL image once (cached by its URL); resolves true when it can be drawn as a mask. */
export function faviconMaskable(src: string, doc: Document = document): Promise<boolean> {
  const hit = known.get(src);
  if (hit !== undefined) return Promise.resolve(hit);
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      remember(src, ok);
      resolve(ok);
    };
    const img = doc.createElement("img");
    img.onload = () => {
      try {
        const canvas = doc.createElement("canvas");
        canvas.width = SIZE;
        canvas.height = SIZE;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return done(false);
        ctx.drawImage(img, 0, 0, SIZE, SIZE);
        const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
        const alpha = new Uint8Array(SIZE * SIZE);
        for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]!;
        done(hasShapeAlpha(alpha));
      } catch {
        done(false);
      }
    };
    img.onerror = () => done(false);
    img.src = src;
  });
}

/** Test seam: what a favicon was read as (no canvas in jsdom). */
export function rememberFaviconMaskable(src: string, ok: boolean): void {
  remember(src, ok);
}

/** `faviconMaskable` for a component: false (the line icon) until the favicon has been read. Null src: false. */
export function useFaviconMaskable(src: string | null): boolean {
  const [state, setState] = useState<{ src: string | null; ok: boolean }>(() => ({ src, ok: src ? (known.get(src) ?? false) : false }));
  useEffect(() => {
    if (!src) return;
    let live = true;
    void faviconMaskable(src).then((ok) => {
      if (live) setState({ src, ok });
    });
    return () => {
      live = false;
    };
  }, [src]);
  return state.src === src ? state.ok : src ? (known.get(src) ?? false) : false;
}
