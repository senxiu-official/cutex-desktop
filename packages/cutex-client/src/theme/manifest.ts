// Theme pack v1 (DESIGN.md §1, §4): `theme.json` + files, read from a folder or a zip by the shell. This file only
// validates — the manifest and the file bytes in, a checked pack (or a ThemeError) out. Rules that keep a pack inert:
// no scripts, no remote URLs (every reference is a relative path to a file in the pack), only picture / font types
// checked by their bytes, size caps. Pure TS: no DOM, so the importer, tests and a future desktop editor share it.
import { slotDef, type SlotKind, type SlotOption } from "./slots";

export const THEME_FORMAT = "cutex-theme";
export const THEME_FORMAT_VERSION = 1;

export type ThemeMode = "light" | "dark";

/**
 * Semantic colour tokens a theme may set. They name a role, not a variable: each platform maps them onto its own CSS
 * variables (css.ts ThemePlatform; cutex-mobile theme/platform.ts, the desktop later).
 * - background: behind everything (page); surface: lists and rows; surface-raised: header bands, pinned rows;
 *   card: cards and groups; field: inputs; control / control-pressed: chips and pressed rows; chat: chat background;
 *   bar: tab bar and composer; separator; text / text-muted / text-subtle; accent; link; danger; warning; online;
 *   bubble-own / bubble-own-text, bubble-peer / bubble-peer-text.
 */
export const THEME_TOKENS = [
  "accent", "background", "surface", "surface-raised", "card", "field", "control", "control-pressed", "chat", "bar",
  "separator", "text", "text-muted", "text-subtle", "link", "danger", "warning", "online",
  "bubble-own", "bubble-own-text", "bubble-peer", "bubble-peer-text",
] as const;
export type ThemeToken = (typeof THEME_TOKENS)[number];

export interface NineSlice { top: number; right: number; bottom: number; left: number }

/** One slot's value. Which fields count depends on the slot's kind (paint / icon / image); the rest are ignored. */
export interface SlotValue {
  /** A file in the pack (png / webp / jpg / gif / svg). */
  image?: string;
  /** paint: a colour under (or instead of) the picture. */
  color?: string;
  /** paint / text: the colour of the text on it (a bubble's words, a pill's, a name, a time). */
  textColor?: string;
  /** paint: how the picture fills the box. `nine` = 9-slice by `nine`. */
  fit?: "cover" | "contain" | "tile" | "stretch" | "nine";
  /** paint, cover / contain: the point (0–1, 0–1) kept in view. */
  focus?: [number, number];
  /** paint: black over the picture, 0–0.9 (text stays readable). */
  dim?: number;
  /** paint: blur in px, 0–24. */
  blur?: number;
  nine?: NineSlice;
  /**
   * paint, `fit: "nine"`: how many source pixels make one CSS px, 1–4 (a 3x picture: 3). The slice stays `nine`
   * (source px); the drawn border is `nine / scale`, so high-density art stays sharp instead of being drawn 3× wide.
   */
  scale?: number;
  /**
   * paint: how far the picture reaches outside the element, px 0–64 per side (a character peeking over a bubble). Only
   * the picture grows: the element's box, padding and text stay where they were.
   */
  outset?: NineSlice;
  /** paint: fade the picture in over this many ms when it appears, 0–1000 (none under reduced motion). */
  fadeIn?: number;
  /** Slots with option `iconSize` (the tab bar): the icons' size in CSS px, 20–72. */
  iconSize?: number;
  /** Slots with option `labels` (the tab bar): false = icons only, no words under them. */
  labels?: boolean;
  /** page backgrounds: how opaque the lists / rows / header on that page are, 0.2–1 (1 = as built in). */
  listOpacity?: number;
  /** icon: `auto` — an SVG is tinted like text (selected = accent), a bitmap drawn as is; `mask` tints any; `none`. */
  tint?: "auto" | "mask" | "none";
}

export interface ThemeFont {
  /** Installed families to try (`"Noto Serif SC", serif`): no file needed. */
  family?: string;
  /** A font file in the pack (woff2 / woff / ttf / otf), tried before `family`. */
  file?: string;
}

export interface ThemeManifest {
  format: typeof THEME_FORMAT;
  formatVersion: number;
  id: string;
  name: string | Record<string, string>;
  author?: string;
  version?: string;
  /** The app version it was made for; older apps show what they know and warn. */
  app?: { min?: string };
  /** Modes it supports. One only: while on, the app uses that mode. */
  modes: ThemeMode[];
  tokens?: Partial<Record<ThemeMode, Partial<Record<ThemeToken, string>>>>;
  font?: ThemeFont;
  /** Slot id → value, or a value per mode. */
  slots?: Record<string, SlotValue | Partial<Record<ThemeMode, SlotValue>>>;
  /** A picture for the theme list. */
  preview?: string;
  /** Kept on this device only: never synced or shared (a converted QQ theme). */
  private?: boolean;
}

/** A checked pack: the manifest with only known, valid parts, and the files it uses. */
export interface ThemePack {
  manifest: ThemeManifest;
  /** Resolved per mode: slot id → value (mode-specific values merged over shared ones). */
  slots: Record<ThemeMode, Record<string, SlotValue>>;
  files: ReadonlyMap<string, ThemeFile>;
  warnings: string[];
}

export interface ThemeFile { path: string; type: string; bytes: Uint8Array }

export class ThemeError extends Error {
  constructor(readonly code: ThemeErrorCode, readonly detail = "") { super(`${code}${detail ? `: ${detail}` : ""}`); }
}
export type ThemeErrorCode = "not_json" | "bad_format" | "too_new" | "bad_field" | "remote_url" | "bad_path" | "missing_file" | "bad_file" | "too_big" | "script";

export const LIMITS = { fileBytes: 4 << 20, fontBytes: 8 << 20, totalBytes: 40 << 20, files: 400, pixels: 4096 } as const;

const ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._\-/]{1,160}$/;
const COLOR = /^(#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(?:rgb|rgba|hsl|hsla)\(\s*[\d.%\s,/+-]+\))$/i;
/** Font families: names separated by commas, no quotes (css.ts quotes each name itself). */
const FAMILY = /^[\p{L}\p{N} ,._-]{1,200}$/u;
/** A remote or inline reference anywhere in a string (`https://…`, `//host`, `data:`, `javascript:`, `blob:`, `file:`). */
const URLISH = /(?:^|[\s("'])(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|(?:data|javascript|blob|file|content|cid|filesystem):)/i;

/** Every string in the manifest, with where it is (for the remote-URL rule). */
function* strings(value: unknown, at = ""): Generator<[string, string]> {
  if (typeof value === "string") yield [at, value];
  else if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* strings(v, `${at}[${i}]`);
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) yield* strings(v, at ? `${at}.${k}` : k);
}

const IMAGE_TYPES = ["image/png", "image/webp", "image/jpeg", "image/gif", "image/svg+xml"];
const FONT_TYPES = ["font/woff2", "font/woff", "font/ttf", "font/otf"];

/** The type by the file's own bytes (the extension must agree); null = not one we take. */
export function sniffType(path: string, b: Uint8Array): string | null {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const head = (n: number) => String.fromCharCode(...b.subarray(0, n));
  const is = (type: string, exts: string[], ok: boolean) => (ok && exts.includes(ext) ? type : null);
  return is("image/png", ["png"], b[0] === 0x89 && head(4).slice(1) === "PNG")
    ?? is("image/jpeg", ["jpg", "jpeg"], b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    ?? is("image/gif", ["gif"], head(4) === "GIF8")
    ?? is("image/webp", ["webp"], head(4) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP")
    ?? is("image/svg+xml", ["svg"], /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 2048))))
    ?? is("font/woff2", ["woff2"], head(4) === "wOF2")
    ?? is("font/woff", ["woff"], head(4) === "wOFF")
    ?? is("font/ttf", ["ttf"], b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0)
    ?? is("font/otf", ["otf"], head(4) === "OTTO");
}

/** An SVG that could do anything but draw: scripts, event handlers, embedded HTML, links / pictures outside itself. */
export function svgProblem(text: string): string | null {
  if (/<script[\s>/]/i.test(text)) return "script";
  if (/[\s"'/]on[a-z]+\s*=/i.test(text)) return "event handler";
  if (/<foreignObject[\s>/]/i.test(text)) return "foreignObject";
  // href / xlink:href / src: only a fragment of this file (#id), quoted or not; anything else (data:, http, a path) is out.
  if (/(?:^|[\s"'/])(?:[a-z-]+:)?(?:href|src)\s*=\s*(?:"\s*(?!#)|'\s*(?!#)|(?!["'#]))/i.test(text)) return "outside reference";
  if (/url\(\s*["']?\s*(?!#)/i.test(text)) return "outside url()";
  if (/@import/i.test(text)) return "@import";
  // CSS escapes could spell url( / @import past the checks above.
  if (/\\[0-9a-f]/i.test(text)) return "css escape";
  if (/<!ENTITY|<!DOCTYPE/i.test(text)) return "entity";
  return null;
}

/**
 * Pixel size from the file's header: PNG, GIF, WebP (VP8 / VP8L / VP8X), JPEG (the first SOF marker), SVG (the root's
 * width / height, else its viewBox). null = a picture whose size cannot be read (refused); undefined = an SVG with no
 * size at all (drawn at the slot's size).
 */
export function pixelSize(type: string, b: Uint8Array): [number, number] | null | undefined {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (type === "image/png") return b.length >= 24 ? [dv.getUint32(16), dv.getUint32(20)] : null;
  if (type === "image/gif") return b.length >= 10 ? [dv.getUint16(6, true), dv.getUint16(8, true)] : null;
  if (type === "image/webp") {
    if (b.length < 30) return null;
    const chunk = String.fromCharCode(...b.subarray(12, 16));
    if (chunk === "VP8 ") return b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a ? [dv.getUint16(26, true) & 0x3fff, dv.getUint16(28, true) & 0x3fff] : null;
    if (chunk === "VP8L") {
      if (b[20] !== 0x2f) return null;
      const bits = dv.getUint32(21, true);
      return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    }
    if (chunk === "VP8X") return [1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16))];
    return null;
  }
  if (type === "image/jpeg") {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      if (marker === 0xff) { i++; continue; }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue; }
      const len = dv.getUint16(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return [dv.getUint16(i + 7), dv.getUint16(i + 5)];
      if (marker === 0xda || len < 2) return null;
      i += 2 + len;
    }
    return null;
  }
  if (type === "image/svg+xml") {
    const root = /<svg\b[^>]*>/i.exec(new TextDecoder().decode(b.subarray(0, 8192)))?.[0] ?? "";
    const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(root)?.[1];
    const len = (v: string | undefined) => { const m = v ? /^\s*([\d.]+)\s*(px)?\s*$/i.exec(v) : null; return m ? Number(m[1]) : undefined; };
    const box = attr("viewBox")?.trim().split(/[\s,]+/).map(Number);
    const w = len(attr("width")) ?? (box?.length === 4 ? box[2] : undefined);
    const h = len(attr("height")) ?? (box?.length === 4 ? box[3] : undefined);
    return w !== undefined || h !== undefined ? [w ?? 0, h ?? 0] : undefined;
  }
  return undefined;
}

const num = (v: unknown, min: number, max: number): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : undefined);

/**
 * Check a manifest and its files. `files`: every file of the pack by its relative path (the manifest itself not
 * needed). `appVersion`: this app's, for `app.min`. Errors throw ThemeError; things this app does not know (a slot a
 * module will register later, a field from a newer format minor) become warnings and are left out.
 */
export function parseThemePack(json: unknown, files: ReadonlyMap<string, Uint8Array>, appVersion = "0"): ThemePack {
  const raw = typeof json === "string" ? (() => { try { return JSON.parse(json) as unknown; } catch { throw new ThemeError("not_json"); } })() : json;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ThemeError("not_json");
  const m = raw as Record<string, unknown>;
  if (m.format !== THEME_FORMAT || typeof m.formatVersion !== "number") throw new ThemeError("bad_format");
  if (Math.floor(m.formatVersion) > THEME_FORMAT_VERSION) throw new ThemeError("too_new", String(m.formatVersion));
  for (const [at, s] of strings(m)) if (URLISH.test(s.trim())) throw new ThemeError("remote_url", at);
  if (typeof m.id !== "string" || !ID.test(m.id)) throw new ThemeError("bad_field", "id");
  const name = typeof m.name === "string" ? m.name : m.name && typeof m.name === "object" ? Object.fromEntries(Object.entries(m.name).filter(([, v]) => typeof v === "string")) as Record<string, string> : null;
  if (!name || (typeof name === "object" && !Object.keys(name).length)) throw new ThemeError("bad_field", "name");
  const modes = Array.isArray(m.modes) ? [...new Set(m.modes.filter((x): x is ThemeMode => x === "light" || x === "dark"))] : [];
  if (!modes.length) throw new ThemeError("bad_field", "modes");
  const warnings: string[] = [];
  for (const k of Object.keys(m)) if (!["format", "formatVersion", "id", "name", "author", "version", "app", "modes", "tokens", "font", "slots", "preview", "private"].includes(k)) warnings.push(`unknown field ${k}`);

  // files: only those referenced, each checked once
  const used = new Map<string, ThemeFile>();
  let total = 0;
  const file = (path: unknown, at: string, kinds: readonly string[]): string => {
    if (typeof path !== "string" || !PATH.test(path)) throw new ThemeError("bad_path", at);
    if (used.has(path)) {
      if (!kinds.includes(used.get(path)!.type)) throw new ThemeError("bad_file", at);
      return path;
    }
    const bytes = files.get(path);
    if (!bytes) throw new ThemeError("missing_file", path);
    const type = sniffType(path, bytes);
    if (!type || !kinds.includes(type)) throw new ThemeError("bad_file", path);
    if (bytes.length > (type.startsWith("font/") ? LIMITS.fontBytes : LIMITS.fileBytes)) throw new ThemeError("too_big", path);
    if (type === "image/svg+xml") {
      const problem = svgProblem(new TextDecoder().decode(bytes));
      if (problem) throw new ThemeError("script", `${path}: ${problem}`);
    }
    const px = type.startsWith("image/") ? pixelSize(type, bytes) : undefined;
    if (px === null) throw new ThemeError("bad_file", `${path}: size unreadable`);
    if (px && (px[0] > LIMITS.pixels || px[1] > LIMITS.pixels)) throw new ThemeError("too_big", `${path}: ${px[0]}×${px[1]}`);
    total += bytes.length;
    if (total > LIMITS.totalBytes) throw new ThemeError("too_big", "pack");
    if (used.size >= LIMITS.files) throw new ThemeError("too_big", "files");
    used.set(path, { path, type, bytes });
    return path;
  };

  // tokens
  const tokens: ThemeManifest["tokens"] = {};
  const rawTokens = m.tokens && typeof m.tokens === "object" ? m.tokens as Record<string, unknown> : {};
  for (const mode of ["light", "dark"] as const) {
    const set = rawTokens[mode];
    if (!set || typeof set !== "object") continue;
    const out: Partial<Record<ThemeToken, string>> = {};
    for (const [k, v] of Object.entries(set)) {
      if (!(THEME_TOKENS as readonly string[]).includes(k)) { warnings.push(`unknown token ${k}`); continue; }
      if (typeof v !== "string" || !COLOR.test(v.trim())) throw new ThemeError("bad_field", `tokens.${mode}.${k}`);
      out[k as ThemeToken] = v.trim();
    }
    tokens[mode] = out;
  }

  // font
  let font: ThemeFont | undefined;
  if (m.font && typeof m.font === "object") {
    const f = m.font as Record<string, unknown>;
    font = {};
    if (f.family !== undefined) {
      if (typeof f.family !== "string" || !FAMILY.test(f.family)) throw new ThemeError("bad_field", "font.family");
      font.family = f.family;
    }
    if (f.file !== undefined) font.file = file(f.file, "font.file", FONT_TYPES);
  }

  // slots
  const slots: ThemePack["slots"] = { light: {}, dark: {} };
  const rawSlots = m.slots && typeof m.slots === "object" ? m.slots as Record<string, unknown> : {};
  for (const [id, value] of Object.entries(rawSlots)) {
    const def = slotDef(id);
    if (!def) { warnings.push(`unknown slot ${id}`); }
    if (!value || typeof value !== "object") throw new ThemeError("bad_field", `slots.${id}`);
    const perMode = "light" in value || "dark" in value;
    for (const mode of ["light", "dark"] as const) {
      const v = (perMode ? (value as Record<string, unknown>)[mode] : value) as Record<string, unknown> | undefined;
      if (!v) continue;
      const checked = slotValue(v, def?.kind ?? null, `slots.${id}`, file, def?.options ?? [], warnings);
      if (checked) slots[mode][id] = checked;
    }
  }

  const preview = m.preview !== undefined ? file(m.preview, "preview", IMAGE_TYPES) : undefined;
  const app = m.app && typeof m.app === "object" && typeof (m.app as { min?: unknown }).min === "string" ? { min: (m.app as { min: string }).min } : undefined;
  if (app?.min && compareVersions(app.min, appVersion) > 0) warnings.push(`made for app ${app.min}`);
  const manifest: ThemeManifest = {
    format: THEME_FORMAT, formatVersion: m.formatVersion, id: m.id, name,
    ...(typeof m.author === "string" ? { author: m.author.slice(0, 80) } : {}),
    ...(typeof m.version === "string" ? { version: m.version.slice(0, 32) } : {}),
    ...(app ? { app } : {}), modes, tokens, ...(font ? { font } : {}), ...(preview ? { preview } : {}),
    ...(m.private === true ? { private: true } : {}),
  };
  return { manifest, slots, files: used, warnings };
}

/** Four per-side numbers in [min, max]; a single number means all four. An array, `{}` or unknown keys: invalid. */
function sides(raw: unknown, min: number, max: number): NineSlice | undefined {
  if (typeof raw === "number") { const x = num(raw, min, max); return x === undefined ? undefined : { top: x, right: x, bottom: x, left: x }; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const n = raw as Record<string, unknown>;
  const keys = Object.keys(n);
  if (!keys.length || keys.some((k) => !["top", "right", "bottom", "left"].includes(k))) return undefined;
  const s = ["top", "right", "bottom", "left"].map((k) => (n[k] === undefined ? min : num(n[k], min, max)));
  return s.every((x) => x !== undefined) ? { top: s[0]!, right: s[1]!, bottom: s[2]!, left: s[3]! } : undefined;
}

/** A value shared by both modes is checked once per mode: say each thing once. */
const warnOnce = (warnings: string[], text: string): void => { if (!warnings.includes(text)) warnings.push(text); };

function slotValue(v: Record<string, unknown>, kind: SlotKind | null, at: string, file: (p: unknown, at: string, kinds: readonly string[]) => string, options: readonly SlotOption[] = [], warnings: string[] = []): SlotValue | null {
  const out: SlotValue = {};
  // slot options (layout, not paint): only where the slot declares them
  const opts: Partial<SlotValue> = {};
  if (v.iconSize !== undefined) {
    const s = num(v.iconSize, 20, 72);
    if (!options.includes("iconSize")) warnOnce(warnings, `${at}.iconSize not used by this slot`);
    else if (s === undefined) throw new ThemeError("bad_field", `${at}.iconSize`);
    else opts.iconSize = s;
  }
  if (v.labels !== undefined) {
    if (!options.includes("labels")) warnOnce(warnings, `${at}.labels not used by this slot`);
    else if (typeof v.labels !== "boolean") throw new ThemeError("bad_field", `${at}.labels`);
    else opts.labels = v.labels;
  }
  if (v.image !== undefined) out.image = file(v.image, `${at}.image`, IMAGE_TYPES);
  const colour = (key: "color" | "textColor") => {
    if (v[key] === undefined) return;
    const c = v[key];
    if (typeof c !== "string" || !COLOR.test(c.trim())) throw new ThemeError("bad_field", `${at}.${key}`);
    out[key] = c.trim();
  };
  if (kind === "icon" || kind === "image") {
    if (!out.image) throw new ThemeError("bad_field", `${at}.image`);
    if (kind === "icon" && (v.tint === "auto" || v.tint === "mask" || v.tint === "none")) out.tint = v.tint;
    return out;
  }
  colour("textColor");
  if (kind === "text") return out.textColor ? { textColor: out.textColor } : null;
  // paint (or a slot not registered yet: kept as paint fields)
  colour("color");
  if (v.fit === "cover" || v.fit === "contain" || v.fit === "tile" || v.fit === "stretch" || v.fit === "nine") out.fit = v.fit;
  if (Array.isArray(v.focus) && v.focus.length === 2) {
    const x = num(v.focus[0], 0, 1), y = num(v.focus[1], 0, 1);
    if (x !== undefined && y !== undefined) out.focus = [x, y];
  }
  const dim = num(v.dim, 0, 0.9); if (dim !== undefined) out.dim = dim;
  const blur = num(v.blur, 0, 24); if (blur !== undefined) out.blur = blur;
  const op = num(v.listOpacity, 0.2, 1); if (op !== undefined) out.listOpacity = op;
  if (v.nine && typeof v.nine === "object") {
    const n = v.nine as Record<string, unknown>;
    const s = ["top", "right", "bottom", "left"].map((k) => num(n[k], 0, 512));
    if (s.every((x) => x !== undefined)) out.nine = { top: s[0]!, right: s[1]!, bottom: s[2]!, left: s[3]! };
  }
  if (out.fit === "nine" && !out.nine) throw new ThemeError("bad_field", `${at}.nine`);
  if (v.scale !== undefined) {
    const s = num(v.scale, 1, 4);
    if (s === undefined) throw new ThemeError("bad_field", `${at}.scale`);
    if (s !== 1) out.scale = s;
  }
  if (v.outset !== undefined) {
    const o = sides(v.outset, 0, 64);
    if (!o) throw new ThemeError("bad_field", `${at}.outset`);
    if (o.top || o.right || o.bottom || o.left) out.outset = o;
  }
  if (v.fadeIn !== undefined) {
    const f = num(v.fadeIn, 0, 1000);
    if (f === undefined) throw new ThemeError("bad_field", `${at}.fadeIn`);
    if (f) out.fadeIn = Math.round(f);
  }
  Object.assign(out, opts);
  return out.image || out.color || out.textColor || opts.iconSize !== undefined || opts.labels !== undefined ? out : null;
}

/** Dotted numeric versions (`0.1.0-r308` → 0.1.0.308). */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split(/[.\-r]+/).map((x) => Number.parseInt(x, 10)).filter((x) => Number.isFinite(x));
  const pa = parts(a), pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}
