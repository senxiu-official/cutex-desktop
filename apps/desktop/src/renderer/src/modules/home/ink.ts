// The colour of the text that sits on the desktop background without a card (.home-bare / .home-clock: 名片, 时钟,
// 用量, 世界时钟 …; owner 2026-12-02: white text on a light cover was nearly unreadable). Kept in the home document
// (`deskInk`, beside the cover it suits): 自动 (default) picks dark or light text per widget from the background
// under it, 浅色 / 深色 fix it, 自定义 is one colour; an optional accent colours big numbers and titles. Card widgets
// may drop their card (owner 2026-12-02 「我还挺喜欢这种没有底色的组件」): a desktop default, and each widget may
// override its look, text colour and accent.
// Pure parts here (unit-tested in test/homeInk.test.ts); the sampling hook is ./deskInk.
import type { HomeDoc } from "../../../../shared/home";

export type InkMode = "auto" | "light" | "dark" | "custom";
export type InkTone = "light" | "dark";
/** A card widget's look (owner 2026-12-02): its card (fill + edge) or none, like the clocks. */
export type WidgetLook = "card" | "bare";
export const WIDGET_LOOKS: readonly WidgetLook[] = ["card", "bare"];
/** One widget's own choices; a missing field follows the desktop's. */
export interface WidgetInkPref {
  look?: WidgetLook;
  mode?: InkMode;
  /** 自定义's colour when `mode` is custom. */
  color?: string;
  /** Its accent (big numbers and titles). */
  accent?: string;
}
export interface DeskInk {
  mode: InkMode;
  /** 自定义's colour (#rrggbb). */
  color: string | null;
  /** The accent of every widget's big numbers and titles (#rrggbb); null = the text colour. */
  accent: string | null;
  /** The card widgets' look by default. */
  look: WidgetLook;
  /**
   * Per widget (instance id), or per kind (`kind:<kind id>`, below an instance's own): its overrides. The first
   * version's 时钟强调色 (clocks only) reads as the two clock kinds' accent.
   */
  widgets: Record<string, WidgetInkPref>;
}
export const INK_MODES: readonly InkMode[] = ["auto", "light", "dark", "custom"];
export const DEFAULT_INK: DeskInk = { mode: "auto", color: null, accent: null, look: "card", widgets: {} };
const HEX = /^#[0-9a-f]{6}$/i;
export const inkHex = (v: unknown): string | null => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : null);
/** The clock kinds the first version's accent coloured (modules/home ClockWidget, modules/world-clock). */
export const CLOCK_KINDS = ["home.clock", "world-clock.clock"] as const;
export const kindKey = (kind: string) => `kind:${kind}`;
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function readPref(raw: unknown): WidgetInkPref | null {
  if (!isRecord(raw)) return null;
  const out: WidgetInkPref = {};
  if (WIDGET_LOOKS.includes(raw.look as WidgetLook)) out.look = raw.look as WidgetLook;
  const color = inkHex(raw.color);
  if (INK_MODES.includes(raw.mode as InkMode) && (raw.mode !== "custom" || color)) out.mode = raw.mode as InkMode;
  if (out.mode === "custom" && color) out.color = color;
  const accent = inkHex(raw.accent);
  if (accent) out.accent = accent;
  return Object.keys(out).length ? out : null;
}

/** The document's choice (anything malformed reads as the default). */
export function readInk(doc: HomeDoc | null | undefined): DeskInk {
  const raw = doc?.deskInk;
  if (!isRecord(raw)) return DEFAULT_INK;
  const mode = INK_MODES.includes(raw.mode as InkMode) ? (raw.mode as InkMode) : "auto";
  const color = inkHex(raw.color);
  const widgets: Record<string, WidgetInkPref> = {};
  if (isRecord(raw.widgets))
    for (const [id, p] of Object.entries(raw.widgets)) {
      const pref = readPref(p);
      if (pref && id) widgets[id] = pref;
    }
  let accent = inkHex(raw.accent);
  // Version 1 (no `v`): its accent was the clocks' only — it stays theirs.
  if (raw.v !== 2 && accent) {
    for (const kind of CLOCK_KINDS) widgets[kindKey(kind)] = { ...widgets[kindKey(kind)], accent };
    accent = null;
  }
  return { mode: mode === "custom" && !color ? "auto" : mode, color, accent, look: raw.look === "bare" ? "bare" : "card", widgets };
}
export function withInk(doc: HomeDoc, ink: DeskInk): HomeDoc {
  return { ...doc, deskInk: { v: 2, mode: ink.mode, color: ink.color, accent: ink.accent, look: ink.look, widgets: ink.widgets } };
}

/** One widget's own choices (its kind's below its own). */
export function prefOf(ink: DeskInk, id: string, kind: string): WidgetInkPref {
  return { ...ink.widgets[kindKey(kind)], ...ink.widgets[id] };
}
/**
 * The desktop with one widget's own choices replaced (`pref`: all of them, as prefOf shows them; empty: it follows
 * the desktop again). A kind's entry (the migrated clock accent) is first copied onto each of that kind's widgets
 * (`siblings`, this one included), so changing one widget leaves the others as they look.
 */
export function withPref(ink: DeskInk, id: string, kind: string, siblings: readonly string[], pref: WidgetInkPref): DeskInk {
  const widgets = { ...ink.widgets };
  const kindPref = widgets[kindKey(kind)];
  if (kindPref) {
    delete widgets[kindKey(kind)];
    for (const sib of siblings) if (sib !== id) widgets[sib] = { ...kindPref, ...widgets[sib] };
  }
  const clean = readPref(pref);
  if (clean) widgets[id] = clean;
  else delete widgets[id];
  return { ...ink, widgets };
}

/** What a widget shows: its look (cards only), text colour and accent. */
export interface WidgetInkEff {
  look: WidgetLook;
  mode: InkMode;
  color: string | null;
  accent: string | null;
}
export function effectiveInk(ink: DeskInk, id: string, kind: string, shape: string): WidgetInkEff {
  const pref = prefOf(ink, id, kind);
  const own = pref.mode && (pref.mode !== "custom" || pref.color);
  const mode = own ? pref.mode! : ink.mode;
  const color = own ? (pref.color ?? null) : ink.color;
  return { look: shape === "card" ? (pref.look ?? ink.look) : "card", mode: mode === "custom" && !color ? "auto" : mode, color, accent: pref.accent ?? ink.accent };
}

/** WCAG relative luminance of an sRGB colour (0–255 channels). */
export function luminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export const hexLuminance = (hex: string) => luminance(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));
export const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The dark text's colour (home.css `[data-ink="dark"]`) and white. */
export const DARK_INK = "#16171d";
const DARK_L = hexLuminance(DARK_INK);
const LIGHT_L = 1;

/** The background's luminance on a small grid (row-major, w × h). */
export interface LumaMap {
  w: number;
  h: number;
  data: Float32Array;
}

/**
 * RGBA pixels of the background drawn at w × h → luminance, with the desktop's veil over it (home.css --home-veil:
 * light theme white 0 → 18 % over the lower 45 %, dark theme black 10 → 32 % top to bottom).
 */
export function lumaFromRgba(rgba: ArrayLike<number>, w: number, h: number, theme: InkTone): LumaMap {
  const data = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const t = h > 1 ? y / (h - 1) : 0;
    const veil = theme === "light" ? { c: 255, a: t <= 0.55 ? 0 : ((t - 0.55) / 0.45) * 0.18 } : { c: 0, a: 0.1 + t * 0.22 };
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const mix = (v: number) => v * (1 - veil.a) + veil.c * veil.a;
      data[y * w + x] = luminance(mix(rgba[i]!), mix(rgba[i + 1]!), mix(rgba[i + 2]!));
    }
  }
  return { w, h, data };
}

/** The part of an image `object-fit: cover` shows in a box (source rectangle, image pixels). */
export function coverCrop(imgW: number, imgH: number, boxW: number, boxH: number): { sx: number; sy: number; sw: number; sh: number } {
  const scale = Math.max(boxW / imgW, boxH / imgH);
  const sw = boxW / scale;
  const sh = boxH / scale;
  return { sx: (imgW - sw) / 2, sy: (imgH - sh) / 2, sw, sh };
}

/** Luminance under a rectangle (fractions of the background box): its mean and the darkest / lightest tenth. */
export function regionStats(map: LumaMap, rect: { x: number; y: number; w: number; h: number }): { mean: number; lo: number; hi: number } | null {
  const x0 = Math.max(0, Math.floor(rect.x * map.w));
  const y0 = Math.max(0, Math.floor(rect.y * map.h));
  const x1 = Math.min(map.w, Math.ceil((rect.x + rect.w) * map.w));
  const y1 = Math.min(map.h, Math.ceil((rect.y + rect.h) * map.h));
  const values: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) values.push(map.data[y * map.w + x]!);
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const at = (q: number) => values[Math.min(values.length - 1, Math.floor(q * values.length))]!;
  return { mean: values.reduce((s, v) => s + v, 0) / values.length, lo: at(0.1), hi: at(0.9) };
}

/** Below this worst-case contrast (with the shadow helping) a widget also gets a soft translucent plate. */
export const PLATE_BELOW = 3;
/** A card widget shown without its card: small list text, so the plate comes sooner (WCAG AA for small text). */
export const LIST_PLATE_BELOW = 4.5;

/**
 * Dark or light text for a background region: the one whose worst case (dark text on the region's lightest tenth is
 * fine, on its darkest tenth is the risk; the reverse for light text) reads better. `plate`: neither is enough alone.
 */
export function pickInk(stats: { lo: number; hi: number }, plateBelow = PLATE_BELOW): { tone: InkTone; plate: boolean } {
  const darkWorst = contrast(DARK_L, stats.lo);
  const lightWorst = contrast(LIGHT_L, stats.hi);
  const tone: InkTone = darkWorst >= lightWorst ? "dark" : "light";
  return { tone, plate: Math.max(darkWorst, lightWorst) < plateBelow };
}

/** Whether text of one side (light / dark) needs the plate over a region. */
export function plateFor(side: InkTone, stats: { lo: number; hi: number }, plateBelow = PLATE_BELOW): boolean {
  return (side === "dark" ? contrast(DARK_L, stats.lo) : contrast(LIGHT_L, stats.hi)) < plateBelow;
}

/** Without a cover (the sky scene, a launch art): the scene follows the theme — pale by day, deep at night. */
export const themeTone = (theme: InkTone): InkTone => (theme === "light" ? "dark" : "light");

/** A custom colour's shadow side: a light colour gets the dark edge, a dark colour a light glow. */
export const customTone = (hex: string): InkTone => (hexLuminance(hex) > 0.35 ? "light" : "dark");
