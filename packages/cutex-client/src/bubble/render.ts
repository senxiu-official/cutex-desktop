// How a bubble pack draws (plan §2.1): the message element keeps its box and text; two absolutely placed layers draw
// the skin — the body (`z-index: -1`, under the text) and, for an animated pack, the frame overlay (above the text, or
// under it for `layer: "under"`), both from the same nine slices. Mirroring flips the layers and swaps the left /
// right padding, never the text.
//
// Hosts with a 2D canvas paint each layer into a canvas sized in device pixels (ninePlan / paintNine): every one of
// the nine pieces lands on whole device pixels and a mirrored layer is drawn flipped. CSS `border-image` draws the
// nine pieces separately, so at fractional device-pixel edges (any fractional DPR — phones are 2.625×, 2.75×… — or a
// fractional width under `scaleX(-1)`) both neighbours half-cover the edge pixel and a translucent body (especially in
// dark mode) shows thin lines across it. The `border-image` styles (`body` / `over`) stay as the fallback for a
// host without a canvas. The styles are React-style objects
// (camelCase keys), so the phone and the desktop renderer apply them as they are. Pure.
import { contrastRatio } from "../theme/css";
import { normalizeBubbleColor, type BubbleColorMode } from "./colors";
import type { BubbleManifest, BubbleMode, BubblePack, BubbleSide, BubbleSides, BubbleVariant } from "./manifest";

export type StyleObject = Record<string, string | number>;

/** Below this the pack's text colour gives way to the theme's (WCAG AA for body text). */
export const BUBBLE_MIN_CONTRAST = 4.5;
/** Narrow screens (< 360 px) drop the part of an outset over this (plan §2.3). */
export const BUBBLE_NARROW_OUTSET = 12;

const px = (x: number) => `${Math.round(x * 100) / 100}px`;
const swap = (s: BubbleSides): BubbleSides => ({ top: s.top, right: s.left, bottom: s.bottom, left: s.right });

/** The CSS of one nine-slice layer: slices in source px, drawn at slice ÷ density CSS px. */
export function nineLayerStyle(url: string, nine: BubbleSides, density: number): StyleObject {
  return {
    borderStyle: "solid",
    borderWidth: `${px(nine.top / density)} ${px(nine.right / density)} ${px(nine.bottom / density)} ${px(nine.left / density)}`,
    borderImage: `url("${url}") ${nine.top} ${nine.right} ${nine.bottom} ${nine.left} fill stretch`,
  };
}

/** `#rgb[a]` / `#rrggbb[aa]` → [r, g, b, a] (0–255, a 0–1); null for anything else. */
export function parseHex(c: string): [number, number, number, number] | null {
  const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length <= 4) h = [...h].map((x) => x + x).join("");
  const n = (i: number) => Number.parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
}

/** `fg` (alpha allowed) composited over the opaque `bg`, as #rrggbb; null when either is not a #hex. */
export function compositeOver(fg: string, bg: string): string | null {
  const f = parseHex(fg), b = parseHex(bg);
  if (!f || !b) return null;
  const mix = (i: number) => Math.round(f[i]! * f[3] + b[i]! * (1 - f[3])).toString(16).padStart(2, "0");
  return `#${mix(0)}${mix(1)}${mix(2)}`;
}

/**
 * The text colour to use: the pack's, unless it reads below BUBBLE_MIN_CONTRAST on the body's `surface` composited
 * over the page colour (a half-transparent white body turns grey on a dark page). No
 * `surface` → the pack's colour is trusted. `ratio` null = not measurable (non-hex page colour).
 */
export function bubbleTextColor(v: Pick<BubbleVariant, "text" | "surface">, pageBg: string, fallback: string): { color: string; link: string; ok: boolean; ratio: number | null } {
  if (!v.surface) return { color: v.text.color, link: v.text.link ?? v.text.color, ok: true, ratio: null };
  const under = compositeOver(v.surface, pageBg);
  const text = under ? compositeOver(v.text.color, under) : null;
  const ratio = under && text ? contrastRatio(text, under) : null;
  const ok = ratio === null || ratio >= BUBBLE_MIN_CONTRAST;
  return { color: ok ? v.text.color : fallback, link: ok ? v.text.link ?? v.text.color : fallback, ok, ratio };
}

export interface BubbleSkinOptions {
  mode: BubbleMode;
  /** The side this message sits on (owner = right, assistant = left). */
  side: BubbleSide;
  /** A picture's URL (blob: / cached) by its path in the pack; undefined while not ready (that layer is left out). */
  url: (path: string) => string | undefined;
  /** The page colour behind the bubble (#hex), for the contrast check. */
  pageBg: string;
  /** The theme's text colour, used when the pack's is not readable. */
  fallbackText: string;
  /** Viewport < 360 px: outsets past BUBBLE_NARROW_OUTSET are dropped. */
  narrow?: boolean;
  /**
   * Add the pack's `safe` sides to the padding. Defaults to false, so an overlay can cover text.
   */
  yieldSafe?: boolean;
  /** The current viewer's preference for this pack and mode. */
  colors?: Readonly<BubbleColorMode>;
}

export type BubbleColorFallback = "unmeasurable" | "pack_text" | "theme_text" | "high_contrast_text";

function skinColors(v: BubbleVariant, o: BubbleSkinOptions, insetFill: boolean) {
  const wantedText = normalizeBubbleColor(o.colors?.text, "text");
  const requestedFill = normalizeBubbleColor(o.colors?.fill, "fill");
  const wantedFill = insetFill ? requestedFill : null;
  const fillUnavailable = requestedFill !== null && !insetFill;
  const baseline = bubbleTextColor(v, o.pageBg, o.fallbackText);
  const original = { color: baseline.color, link: baseline.link, ok: baseline.ok, fill: null,
    reason: null, linkFallback: false };
  if (!wantedText && !wantedFill) {
    return fillUnavailable ? { ...original, reason: "unmeasurable" as const } : original;
  }

  const page = parseHex(o.pageBg);
  const backing = wantedFill ? compositeOver(wantedFill, o.pageBg) : o.pageBg;
  const surface = page?.[3] === 1 && v.surface && backing ? compositeOver(v.surface, backing) : null;
  if (!surface) return { ...original, reason: "unmeasurable" as const };

  const readable = (color: string) => {
    const painted = compositeOver(color, surface);
    return painted !== null && (contrastRatio(painted, surface) ?? 0) >= BUBBLE_MIN_CONTRAST;
  };
  let color = wantedText ?? v.text.color;
  let reason: BubbleColorFallback | null = null;
  if (!readable(color)) {
    if (readable(v.text.color)) {
      color = v.text.color;
      reason = "pack_text";
    } else if (readable(o.fallbackText)) {
      color = o.fallbackText;
      reason = "theme_text";
    } else {
      const black = contrastRatio("#000000", surface) ?? 0;
      const white = contrastRatio("#FFFFFF", surface) ?? 0;
      color = black >= white ? "#000000" : "#FFFFFF";
      reason = "high_contrast_text";
    }
  }
  const link = v.text.link;
  const linkFallback = link !== undefined && !readable(link);
  return { color, link: link && !linkFallback ? link : color, ok: reason === null, fill: wantedFill,
    reason: fillUnavailable ? "unmeasurable" as const : reason, linkFallback };
}

/** One layer drawn into a canvas: where it sits (no border, no transform) and its picture; see paintNine. */
export interface BubbleCanvasLayer {
  style: StyleObject;
  /** The picture's URL; for the overlay, the cover frame (the frame clock swaps it). */
  url: string;
}

export interface BubbleSkin {
  key: string;
  mirror: boolean;
  /** The nine slices (source px) and the pack's density, for paintNine. */
  nine: BubbleSides;
  density: number;
  /** Canvas layers (preferred): seam-free at any DPR. Same readiness as `body` / `over`. */
  canvas: { body: BubbleCanvasLayer | null; over: BubbleCanvasLayer | null };
  /** On the message element: position, padding, minimum size, text colour, outset margins. */
  box: StyleObject;
  /** The body layer (under the text). Null while its picture has no URL. */
  body: StyleObject | null;
  /** The overlay layer at the cover frame; null for a static pack. Change its `borderImageSource` per frame. */
  over: StyleObject | null;
  /** Overlay frame URLs in order (empty for a static pack or while not ready). */
  frames: string[];
  anim: { frameMs: number; loops: number; cover: number; count: number } | null;
  textOk: boolean;
  colorFallbackReason: BubbleColorFallback | null;
  linkColorFallback: boolean;
  /** Corner radius for a host-drawn failure / focus outline. */
  outlineRadius: number;
}

/** Everything a host needs to draw `pack` for one message. */
export function bubbleSkin(pack: BubblePack, key: string, o: BubbleSkinOptions): BubbleSkin {
  const m: BubbleManifest = pack.manifest;
  const v = o.mode === "dark" ? m.dark : m.light;
  const k = m.density;
  const mirror = m.mirror === "flip" && o.side !== m.side;
  const flip = (s: BubbleSides) => (mirror ? swap(s) : s);
  const pad = flip(v.padding);
  const safe = o.yieldSafe ? flip(v.safe) : { top: 0, right: 0, bottom: 0, left: 0 };
  const padding = [pad.top + safe.top, pad.right + safe.right, pad.bottom + safe.bottom, pad.left + safe.left] as const;
  const cut = (x: number) => (o.narrow ? Math.min(x, BUBBLE_NARROW_OUTSET) : x);
  const out = flip(v.outset);
  const outset = { top: cut(out.top), right: cut(out.right), bottom: cut(out.bottom), left: cut(out.left) };
  // Pack authors set the text padding around the message interior. Keep its
  // backing inside that area even when the centre stretch slice is very thin.
  const text = skinColors(v, o, padding.every((side) => side > 0));
  const box: StyleObject = {
    position: "relative",
    isolation: "isolate",
    background: text.fill ?? "none",
    padding: padding.map(px).join(" "),
    minWidth: px(v.size[0] / k),
    minHeight: px(v.size[1] / k),
    boxSizing: "border-box",
    color: text.color,
    "--bubble-link": text.link,
    ...(v.text.codeBg ? { "--bubble-code-bg": v.text.codeBg } : {}),
    margin: `${px(outset.top)} ${px(outset.right)} ${px(outset.bottom)} ${px(outset.left)}`,
    ...(v.align === "center" ? { textAlign: "center" } : {}),
  };
  const outlineRadius = v.outlineRadius ?? 12;
  if (text.fill) {
    const [top, right, bottom, left] = padding;
    // CSS subtracts each edge's padding from its outer corner radius when
    // clipping the background to the content box.
    box.backgroundClip = "content-box";
    box.borderRadius = outlineRadius === 0 ? "0" :
      `${[left, right, right, left].map((x) => px(x + outlineRadius)).join(" ")} / ${[top, top, bottom, bottom].map((y) => px(y + outlineRadius)).join(" ")}`;
  }
  const place = (z: number): StyleObject => ({
    position: "absolute",
    inset: `${px(-outset.top)} ${px(-outset.right)} ${px(-outset.bottom)} ${px(-outset.left)}`,
    zIndex: z,
    pointerEvents: "none",
    boxSizing: "border-box",
  });
  const layer = (z: number): StyleObject => ({ ...place(z), ...(mirror ? { transform: "scaleX(-1)" } : {}) });
  const overZ = v.anim?.layer === "under" ? 0 : 1;
  const bodyUrl = o.url(v.body.image);
  const frames = v.anim ? v.anim.frames.map((p) => o.url(p)) : [];
  const ready = frames.length > 0 && frames.every((u): u is string => !!u) ? (frames as string[]) : [];
  return {
    key: `${key}:${o.mode}:${o.side}`,
    mirror,
    nine: v.body.nine,
    density: k,
    canvas: {
      body: bodyUrl ? { style: place(-1), url: bodyUrl } : null,
      over: v.anim && ready.length ? { style: place(overZ), url: ready[v.anim.cover - 1]! } : null,
    },
    box,
    body: bodyUrl ? { ...layer(-1), ...nineLayerStyle(bodyUrl, v.body.nine, k) } : null,
    over: v.anim && ready.length ? { ...layer(overZ), ...nineLayerStyle(ready[v.anim.cover - 1]!, v.body.nine, k) } : null,
    frames: ready,
    anim: v.anim ? { frameMs: v.anim.frameMs, loops: v.anim.loops, cover: v.anim.cover, count: v.anim.frames.length } : null,
    textOk: text.ok,
    colorFallbackReason: text.reason,
    linkColorFallback: text.linkFallback,
    outlineRadius,
  };
}

/** Default page colours for a check without a theme (the converter's): light / dark. */
export const BUBBLE_CHECK_PAGES = { light: "#F2F2F5", dark: "#1B1B1F" } as const;

/** `low_contrast: …` warnings per mode (the library's 「对比度不足」; renderers fall back to the theme's text colour). */
export function contrastWarnings(pack: BubblePack, pages: { light: string; dark: string } = BUBBLE_CHECK_PAGES): string[] {
  const out: string[] = [];
  for (const mode of ["light", "dark"] as const) {
    const v = pack.manifest[mode];
    const r = bubbleTextColor(v, pages[mode], "#000000");
    if (!r.ok) out.push(`low_contrast: ${mode} ${v.text.color} = ${r.ratio?.toFixed(2)}:1`);
  }
  return out;
}

/** The `border-image-source` for overlay frame `index` (0-based). */
export const frameSource = (skin: Pick<BubbleSkin, "frames">, index: number): string => `url("${skin.frames[Math.max(0, Math.min(skin.frames.length - 1, index))]}")`;

/** Every picture path of a pack's variant in `mode` (body, then frames): what a host loads before drawing. */
export function bubblePaths(pack: BubblePack, mode: BubbleMode): string[] {
  const v = mode === "dark" ? pack.manifest.dark : pack.manifest.light;
  return [v.body.image, ...(v.anim?.frames ?? [])];
}

// ---------------------------------------------------------------- canvas layers

/** One piece of a nine-slice: source rect → destination rect, all in whole pixels. */
export interface NinePiece { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number }

/**
 * The nine pieces of `nine` for a picture of `image` size drawn into a canvas of `width` × `height` device pixels,
 * where one CSS px is `scale` device pixels (the canvas's device-pixel width ÷ its CSS width; not
 * `devicePixelRatio`, which can disagree under zoom or emulation). Corners draw at slice ÷ density CSS px rounded to
 * whole device pixels, so neighbouring pieces share their edges exactly; like CSS `border-image`, corners that do not
 * fit shrink together. Pieces with no area are left out.
 */
export function ninePlan(image: { width: number; height: number }, nine: BubbleSides, density: number, width: number, height: number, scale: number): NinePiece[] {
  const W = Math.max(0, Math.round(width)), H = Math.max(0, Math.round(height));
  const at = (n: number) => Math.max(0, Math.round((n / density) * scale));
  let l = at(nine.left), r = at(nine.right), t = at(nine.top), b = at(nine.bottom);
  if (l + r > W && l + r > 0) { const f = W / (l + r); l = Math.floor(l * f); r = Math.floor(r * f); }
  if (t + b > H && t + b > 0) { const f = H / (t + b); t = Math.floor(t * f); b = Math.floor(b * f); }
  const iw = image.width, ih = image.height;
  const sx = [0, Math.min(nine.left, iw), Math.max(nine.left, iw - nine.right), iw];
  const sy = [0, Math.min(nine.top, ih), Math.max(nine.top, ih - nine.bottom), ih];
  const dx = [0, l, W - r, W], dy = [0, t, H - b, H];
  const out: NinePiece[] = [];
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      const piece = { sx: sx[i]!, sy: sy[j]!, sw: sx[i + 1]! - sx[i]!, sh: sy[j + 1]! - sy[j]!, dx: dx[i]!, dy: dy[j]!, dw: dx[i + 1]! - dx[i]!, dh: dy[j + 1]! - dy[j]! };
      if (piece.sw > 0 && piece.sh > 0 && piece.dw > 0 && piece.dh > 0) out.push(piece);
    }
  }
  return out;
}

/** What paintNine needs of a 2D canvas context (CanvasRenderingContext2D fits). */
export interface NineContext {
  clearRect(x: number, y: number, w: number, h: number): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  drawImage(image: never, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
}

/**
 * Clear a `width` × `height` (device px) canvas and draw `image` into it by `pieces`; `mirror` draws it flipped
 * left-to-right about the canvas's centre (whole pixels, so the pieces still meet exactly).
 */
export function paintNine<I>(ctx: NineContext, image: I, pieces: readonly NinePiece[], width: number, height: number, mirror: boolean): void {
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  if (mirror) { ctx.translate(width, 0); ctx.scale(-1, 1); }
  for (const p of pieces) ctx.drawImage(image as never, p.sx, p.sy, p.sw, p.sh, p.dx, p.dy, p.dw, p.dh);
  ctx.restore();
}
