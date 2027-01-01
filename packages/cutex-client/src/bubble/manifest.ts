// A `cutex-bubble` v1 pack contains one nine-slice body and can include a frame sequence of the same size.
// Declarative JSON describes the layers. The image checks reuse theme/manifest's sniffType and pixelSize.
// The host checks the same fixtures in docs/design/bubble-format/cases.json.
// Pure: no DOM, no React.
import { pixelSize, sniffType } from "../theme/manifest";

export const BUBBLE_FORMAT = "cutex-bubble";
export const BUBBLE_FORMAT_VERSION = 1;

/** `packBytes` limits the archive; `imagePixels` limits either axis of an image. */
export const BUBBLE_LIMITS = { imageBytes: 512 << 10, imagePixels: 1024, previewPixels: 256, frames: 120, packBytes: 4 << 20, files: 300, frameMsMin: 40, frameMsMax: 1000 } as const;

/** Default text padding in CSS pixels. */
export const BUBBLE_DEFAULT_PADDING: BubbleSides = { top: 17, right: 22, bottom: 17, left: 22 };

/**
 * Shared validation errors. See docs/design/bubble-format.md §5 and bubble-format/cases.json.
 */
export const BUBBLE_ERROR_CODES = [
  "bad_zip", "bad_path", "too_big", "too_many_files", "missing_file", "bad_json", "bad_format", "format_too_new",
  "missing_field", "bad_field", "remote_url", "unknown_type", "refused_type", "animated_png", "animated_webp",
  "size_not_density_multiple", "nine_too_big", "nine_not_density_multiple", "too_many_frames", "frame_size_mismatch",
] as const;
export type BubbleErrorCode = (typeof BUBBLE_ERROR_CODES)[number];
/** Warning codes (a warning is `<code>: <detail>`; the pack is still used). */
export const BUBBLE_WARNING_CODES = ["unknown_field", "unused_file", "low_contrast"] as const;

export class BubbleError extends Error {
  constructor(readonly code: BubbleErrorCode, readonly detail = "") { super(`${code}${detail ? `: ${detail}` : ""}`); }
}

export interface BubbleSides { top: number; right: number; bottom: number; left: number }
export type BubbleMode = "light" | "dark";
export type BubbleSide = "left" | "right";

export interface BubbleAnim {
  /** Frame paths in play order (`<dir>/0001.png` …), each the body's size. */
  frames: string[];
  frameMs: number;
  /** 0 = forever; else plays this many times and stays on the last frame. */
  loops: number;
  /** 1-based frame shown while not playing (desktop, reduced motion). */
  cover: number;
  /** over = above the text; under = between the body and the text. */
  layer: "over" | "under";
}

/** One mode's look, `dark` already merged over `light`. Sides as drawn for `side`; nine in source px, the rest CSS px. */
export interface BubbleVariant {
  body: { image: string; nine: BubbleSides };
  /** Body picture size in source px (the minimum bubble = size ÷ density). */
  size: [number, number];
  padding: BubbleSides;
  safe: BubbleSides;
  outset: BubbleSides;
  align: "start" | "center";
  text: { color: string; link?: string; codeBg?: string };
  surface?: string;
  outlineRadius?: number;
  anim?: BubbleAnim;
}

export interface BubbleManifest {
  format: typeof BUBBLE_FORMAT;
  formatVersion: number;
  id: string;
  name: string | Readonly<Record<string, string>>;
  version: string;
  author?: string;
  private: boolean;
  source?: { kind: string; id?: string | number };
  preview?: string;
  density: number;
  side: BubbleSide;
  mirror: "flip" | "none";
  light: BubbleVariant;
  dark: BubbleVariant;
}

export interface BubbleFile { path: string; type: string; bytes: Uint8Array }

export interface BubblePack {
  manifest: BubbleManifest;
  /** The pictures the manifest uses, by path. */
  files: ReadonlyMap<string, BubbleFile>;
  /** `<code>: <detail>` for unknown fields / unused files (left out). Contrast is the renderer's (render.ts). */
  warnings: string[];
}

const ID = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:[-+][0-9A-Za-z.-]{1,40})?$/;
const PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._\-/]{1,160}$/;
const DIR = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._\-/]{1,120}$/;
const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
const URLISH = /(?:^|[\s("'])(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|(?:data|javascript|blob|file|content|cid|filesystem):)/i;
const TOP_KEYS = new Set(["format", "formatVersion", "id", "name", "version", "author", "private", "source", "preview", "density", "side", "mirror", "light", "dark", "$schema"]);
const VARIANT_KEYS = new Set(["body", "padding", "safe", "outset", "align", "text", "surface", "outlineRadius", "anim"]);
/** Still PNG and WebP only (the host's rule; JPEG, GIF, SVG are refused). */
const ALLOWED_TYPES = new Set(["image/png", "image/webp"]);
const SIDE_MAX = 64;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const bad = (at: string, why = "") => new BubbleError("bad_field", why ? `${at}: ${why}` : at);
const int = (v: unknown, min: number, max: number, at: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw bad(at);
  return v;
};

function* strings(value: unknown, at = ""): Generator<[string, string]> {
  if (typeof value === "string") yield [at, value];
  else if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* strings(v, `${at}[${i}]`);
  else if (isObj(value)) for (const [k, v] of Object.entries(value)) yield* strings(v, at ? `${at}.${k}` : k);
}

function sides(raw: unknown, at: string, max: number, fallback: BubbleSides): BubbleSides {
  if (raw === undefined) return fallback;
  if (!isObj(raw)) throw bad(at);
  const out = { ...fallback };
  for (const k of ["top", "right", "bottom", "left"] as const) {
    const v = raw[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max) throw bad(`${at}.${k}`);
    out[k] = v;
  }
  return out;
}

/** "png" for an APNG (an `acTL` chunk before the first `IDAT`), "webp" for an animated WebP (VP8X flag / `ANIM`). */
export function animatedImage(type: string, b: Uint8Array): "png" | "webp" | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (at: number) => String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);
  if (type === "image/png") {
    for (let p = 8; p + 8 <= b.length;) {
      const len = dv.getUint32(p);
      const name = tag(p + 4);
      if (name === "acTL") return "png";
      if (name === "IDAT" || name === "IEND") return null;
      p += 12 + len;
    }
    return null;
  }
  if (type === "image/webp") {
    if (b.length >= 21 && tag(12) === "VP8X" && (b[20]! & 0x02) !== 0) return "webp";
    for (let p = 12; p + 8 <= b.length;) {
      if (tag(p) === "ANIM" || tag(p) === "ANMF") return "webp";
      p += 8 + dv.getUint32(p + 4, true) + (dv.getUint32(p + 4, true) & 1);
    }
  }
  return null;
}

/** A picture type by its bytes alone (the extension is checked against it after). */
function typeOfBytes(b: Uint8Array): string | null {
  for (const ext of ["png", "webp", "jpg", "gif", "svg"]) { const t = sniffType(`x.${ext}`, b); if (t) return t; }
  return null;
}

/** Check one picture of the pack: a still PNG / WebP by its bytes, within the limits. */
function picture(path: string, files: ReadonlyMap<string, Uint8Array>, maxSide: number, at: string): BubbleFile & { size: [number, number] } {
  if (!PATH.test(path)) throw new BubbleError("bad_path", `${at}: ${path}`);
  const bytes = files.get(path);
  if (!bytes) throw new BubbleError("missing_file", path);
  if (bytes.length > BUBBLE_LIMITS.imageBytes) throw new BubbleError("too_big", path);
  const type = typeOfBytes(bytes);
  if (!type) throw new BubbleError("unknown_type", path);
  if (!ALLOWED_TYPES.has(type)) throw new BubbleError("refused_type", `${path}: ${type}`);
  if (path.slice(path.lastIndexOf(".") + 1).toLowerCase() !== (type === "image/png" ? "png" : "webp")) throw new BubbleError("unknown_type", `${path}: the extension does not match ${type}`);
  const moving = animatedImage(type, bytes);
  if (moving) throw new BubbleError(moving === "png" ? "animated_png" : "animated_webp", path);
  const size = pixelSize(type, bytes);
  if (!size || !(size[0] > 0) || !(size[1] > 0)) throw new BubbleError("unknown_type", `${path}: no readable size`);
  if (size[0] > maxSide || size[1] > maxSide) throw new BubbleError("too_big", `${path}: ${size[0]}x${size[1]}`);
  return { path, type, bytes, size: [size[0], size[1]] };
}

const color = (v: unknown, at: string): string => {
  if (typeof v !== "string" || !HEX.test(v)) throw bad(at, "a #hex colour");
  return v;
};

/** One variant (`light`, or `dark` over the resolved light). */
function variant(raw: unknown, at: string, base: BubbleVariant | null, density: number, files: ReadonlyMap<string, Uint8Array>, used: Map<string, BubbleFile>, warnings: string[]): BubbleVariant {
  if (!isObj(raw)) throw raw === undefined ? new BubbleError("missing_field", at) : bad(at);
  for (const k of Object.keys(raw)) if (!VARIANT_KEYS.has(k)) warnings.push(`unknown_field: ${at}.${k}`);
  let body = base?.body, size = base?.size;
  if (raw.body !== undefined || !base) {
    if (raw.body === undefined) throw new BubbleError("missing_field", `${at}.body`);
    if (!isObj(raw.body) || typeof raw.body.image !== "string" || !isObj(raw.body.nine)) throw bad(`${at}.body`);
    const pic = picture(raw.body.image, files, BUBBLE_LIMITS.imagePixels, `${at}.body.image`);
    used.set(pic.path, pic);
    const [w, h] = pic.size;
    if (w % density || h % density) throw new BubbleError("size_not_density_multiple", `${pic.path}: ${w}x${h} is not a multiple of density ${density}`);
    const n = raw.body.nine;
    const nine = { top: int(n.top, 0, h, `${at}.body.nine.top`), right: int(n.right, 0, w, `${at}.body.nine.right`), bottom: int(n.bottom, 0, h, `${at}.body.nine.bottom`), left: int(n.left, 0, w, `${at}.body.nine.left`) };
    if (nine.top + nine.bottom >= h || nine.left + nine.right >= w) throw new BubbleError("nine_too_big", `${at}.body.nine leaves no stretch area`);
    // A slice that is not whole CSS px leaves a half-pixel seam once mirrored or on a 1.5x screen (prototype).
    for (const k of ["top", "right", "bottom", "left"] as const) if (nine[k] % density) throw new BubbleError("nine_not_density_multiple", `${at}.body.nine.${k} ${nine[k]} is not a multiple of density ${density}`);
    body = { image: pic.path, nine };
    size = pic.size;
  }
  // dark inherits light field by field (a dark `text` replaces light's whole `text`).
  const text = raw.text === undefined && base ? base.text : (() => {
    if (raw.text === undefined || (isObj(raw.text) && raw.text.color === undefined)) throw new BubbleError("missing_field", `${at}.text.color`);
    if (!isObj(raw.text)) throw bad(`${at}.text`);
    const t: BubbleVariant["text"] = { color: color(raw.text.color, `${at}.text.color`) };
    if (raw.text.link !== undefined) t.link = color(raw.text.link, `${at}.text.link`);
    if (raw.text.codeBg !== undefined) t.codeBg = color(raw.text.codeBg, `${at}.text.codeBg`);
    return t;
  })();
  const align = raw.align === undefined ? base?.align ?? "start" : raw.align === "start" || raw.align === "center" ? raw.align : (() => { throw bad(`${at}.align`); })();
  let anim = base?.anim;
  if (raw.anim !== undefined) {
    if (raw.anim === null) anim = undefined;
    else {
      const a = raw.anim;
      if (!isObj(a) || !isObj(a.frames)) throw bad(`${at}.anim`);
      const dir = a.frames.dir;
      if (typeof dir !== "string" || !DIR.test(dir)) throw new BubbleError("bad_path", `${at}.anim.frames.dir`);
      if (typeof a.frames.count !== "number" || !Number.isInteger(a.frames.count) || a.frames.count < 1) throw bad(`${at}.anim.frames`);
      if (a.frames.count > BUBBLE_LIMITS.frames) throw new BubbleError("too_many_frames", `${a.frames.count} > ${BUBBLE_LIMITS.frames}`);
      const count = a.frames.count;
      const frames: string[] = [];
      for (let i = 1; i <= count; i++) {
        const pic = picture(`${dir}/${String(i).padStart(4, "0")}.${pickExt(files, dir, i)}`, files, BUBBLE_LIMITS.imagePixels, `${at}.anim.frames`);
        if (pic.size[0] !== size![0] || pic.size[1] !== size![1]) throw new BubbleError("frame_size_mismatch", `${pic.path}: ${pic.size.join("x")} vs body ${size!.join("x")}`);
        used.set(pic.path, pic);
        frames.push(pic.path);
      }
      const layer = a.layer === undefined ? "over" : a.layer === "over" || a.layer === "under" ? a.layer : (() => { throw bad(`${at}.anim.layer`); })();
      anim = { frames, frameMs: int(a.frameMs, BUBBLE_LIMITS.frameMsMin, BUBBLE_LIMITS.frameMsMax, `${at}.anim.frameMs`), loops: int(a.loops, 0, 1_000_000, `${at}.anim.loops`), cover: int(a.cover, 1, count, `${at}.anim.cover`), layer };
      for (const k of Object.keys(a)) if (!["frames", "frameMs", "loops", "cover", "layer"].includes(k)) warnings.push(`unknown_field: ${at}.anim.${k}`);
    }
  } else if (anim && raw.body !== undefined && base && (size![0] !== base.size[0] || size![1] !== base.size[1])) {
    throw new BubbleError("frame_size_mismatch", `${at}.body is ${size!.join("x")}; the inherited frames are ${base.size.join("x")}`);
  }
  const out: BubbleVariant = {
    body: body!, size: size!,
    padding: raw.padding === undefined && !base ? (() => { throw new BubbleError("missing_field", `${at}.padding`); })() : sides(raw.padding, `${at}.padding`, SIDE_MAX, base?.padding ?? BUBBLE_DEFAULT_PADDING),
    safe: sides(raw.safe, `${at}.safe`, SIDE_MAX, base?.safe ?? { top: 0, right: 0, bottom: 0, left: 0 }),
    outset: sides(raw.outset, `${at}.outset`, SIDE_MAX, base?.outset ?? { top: 0, right: 0, bottom: 0, left: 0 }),
    align, text,
  };
  const surface = raw.surface === undefined ? base?.surface : color(raw.surface, `${at}.surface`);
  if (surface !== undefined) out.surface = surface;
  const radius = raw.outlineRadius === undefined ? base?.outlineRadius : int(raw.outlineRadius, 0, SIDE_MAX, `${at}.outlineRadius`);
  if (radius !== undefined) out.outlineRadius = radius;
  if (anim) out.anim = anim;
  return out;
}

/** A frame's extension: whichever of png / webp / jpg the pack has for that number (png when none). */
function pickExt(files: ReadonlyMap<string, Uint8Array>, dir: string, i: number): string {
  const stem = `${dir}/${String(i).padStart(4, "0")}.`;
  return ["png", "webp"].find((e) => files.has(stem + e)) ?? "png";
}

/**
 * Check a parsed `bubble.json` and the pack's files (relative path → bytes; `bubble.json` itself not needed). Errors
 * throw BubbleError with a stable code (the same codes as the host's check); unknown fields and files warn.
 */
export function validateBubblePack(json: unknown, files: ReadonlyMap<string, Uint8Array>): BubblePack {
  if (!isObj(json)) throw new BubbleError("bad_json", "not an object");
  if (json.format !== BUBBLE_FORMAT) throw new BubbleError("bad_format", String(json.format));
  if (typeof json.formatVersion !== "number" || !Number.isInteger(json.formatVersion) || json.formatVersion < 1) throw bad("formatVersion");
  if (json.formatVersion > BUBBLE_FORMAT_VERSION) throw new BubbleError("format_too_new", String(json.formatVersion));
  for (const [at, s] of strings(json)) if (URLISH.test(s)) throw new BubbleError("remote_url", at);
  const warnings: string[] = [];
  for (const k of Object.keys(json)) if (!TOP_KEYS.has(k)) warnings.push(`unknown_field: ${k}`);
  for (const k of ["id", "name", "version", "density", "light"]) if (json[k] === undefined) throw new BubbleError("missing_field", k);
  if (typeof json.id !== "string" || !ID.test(json.id)) throw bad("id");
  const name = json.name;
  if (!(typeof name === "string" && name.trim() && name.length <= 80) && !(isObj(name) && Object.keys(name).length > 0 && Object.values(name).every((v) => typeof v === "string" && v.trim() && v.length <= 80))) throw bad("name");
  if (typeof json.version !== "string" || !VERSION.test(json.version)) throw bad("version");
  if (json.author !== undefined && (typeof json.author !== "string" || json.author.length > 120)) throw bad("author");
  if (json.private !== undefined && typeof json.private !== "boolean") throw bad("private");
  const density = int(json.density, 1, 4, "density");
  const side = json.side ?? "right";
  if (side !== "left" && side !== "right") throw bad("side");
  const mirror = json.mirror ?? "flip";
  if (mirror !== "flip" && mirror !== "none") throw bad("mirror");
  const used = new Map<string, BubbleFile>();
  const light = variant(json.light, "light", null, density, files, used, warnings);
  const dark = json.dark === undefined ? light : variant(json.dark, "dark", light, density, files, used, warnings);
  const manifest: BubbleManifest = { format: BUBBLE_FORMAT, formatVersion: json.formatVersion, id: json.id, name: name as BubbleManifest["name"], version: json.version, private: json.private === true, density, side, mirror, light, dark };
  if (typeof json.author === "string") manifest.author = json.author;
  if (isObj(json.source) && typeof json.source.kind === "string") manifest.source = { kind: json.source.kind, ...(typeof json.source.id === "string" || typeof json.source.id === "number" ? { id: json.source.id } : {}) };
  if (json.preview !== undefined) {
    if (typeof json.preview !== "string") throw bad("preview");
    const pic = picture(json.preview, files, BUBBLE_LIMITS.previewPixels, "preview");
    used.set(pic.path, pic);
    manifest.preview = pic.path;
  }
  if (files.size > BUBBLE_LIMITS.files) throw new BubbleError("too_many_files", String(files.size));
  for (const path of files.keys()) if (path !== "bubble.json" && !used.has(path)) warnings.push(`unused_file: ${path}`);
  return { manifest, files: used, warnings };
}

/** The pack's display name in `locale` (an exact tag, then its language, then the first given). */
export function bubbleName(manifest: Pick<BubbleManifest, "name">, locale: string): string {
  const n = manifest.name;
  if (typeof n === "string") return n;
  return n[locale] ?? n[locale.split("-")[0]!] ?? Object.entries(n).find(([k]) => k.split("-")[0] === locale.split("-")[0])?.[1] ?? Object.values(n)[0] ?? "";
}

export const bubbleAnimated = (m: Pick<BubbleManifest, "light" | "dark">): boolean => !!(m.light.anim || m.dark.anim);
