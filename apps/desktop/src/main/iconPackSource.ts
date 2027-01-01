// Owner-chosen files only. Nothing in a pack supplies a filesystem path for a subsequent read.
import { createHash } from "node:crypto";
import { lstat, opendir, realpath } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { crc32 } from "node:zlib";
import { pixelSize, readBoundedZip, sniffType, ThemeError } from "@cutex-desktop/cutex-client/theme";
import type { IconLabel, IconVariant, PackFailure, PackIcon } from "../shared/iconPacks";
import { readFileSafe } from "./portraitPacks";

export class PackError extends Error {
  constructor(readonly code: PackFailure) { super(code); }
}
const limits = { entries: 450, fileBytes: 2 << 20, totalBytes: 32 << 20, ratio: 100 };
const IMAGE = /\.(?:png|webp|svg)$/i;
const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const checkId = (value: unknown) => {
  if (typeof value !== "string" || !ID.test(value)) throw new PackError("invalid");
  return value;
};
export const digest = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const normalized = (s: string) => s.normalize("NFC").toLowerCase();

function checkPath(name: string, seen: Set<string>): void {
  const parts = name.replace(/\/$/, "").split("/");
  if (name.length > 240 || parts.length > 5 || parts.some(p => !p || /[. ]$|[\\:*?"<>|\x00-\x1f]|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p))) throw new PackError("unsafe");
  const key = normalized(parts.join("/"));
  if (seen.has(key) || /\.zip$/i.test(name)) throw new PackError("unsafe");
  seen.add(key);
  if (seen.size > limits.entries) throw new PackError("limit");
}

export async function packFiles(path: string): Promise<Map<string, Uint8Array>> {
  const stat = await lstat(path);
  const seen = new Set<string>();
  if (stat.isSymbolicLink()) throw new PackError("unsafe");
  if (stat.isFile() && /\.zip$/i.test(path)) {
    if (stat.size > limits.totalBytes) throw new PackError("limit");
    const zip = await readFileSafe(path, limits.totalBytes);
    if (!zip) throw new PackError("invalid");
    try {
      const files = await readBoundedZip(zip.bytes, limits, (name, bytes, crc) => {
        checkPath(name, seen);
        if (crc32(bytes) !== crc) throw new PackError("invalid");
      });
      const top = [...files.keys()][0]?.split("/")[0] + "/";
      if (files.size && [...files.keys()].every(k => k.startsWith(top))) {
        return new Map([...files].map(([k, v]) => [k.slice(top.length), v]));
      }
      return files;
    } catch (e) {
      if (e instanceof PackError) throw e;
      throw new PackError(e instanceof ThemeError && e.code === "too_big" ? "limit" : "invalid");
    }
  }
  if (!stat.isDirectory()) throw new PackError("invalid");
  const root = await realpath(path);
  const out = new Map<string, Uint8Array>();
  let total = 0;
  const walk = async (dir: string, prefix: string) => {
    for await (const item of await opendir(dir)) {
      const name = prefix + item.name;
      checkPath(name, seen);
      const file = join(dir, item.name);
      const info = await lstat(file);
      if (info.isSymbolicLink() || relative(root, await realpath(file)) !== relative(root, resolve(file))) throw new PackError("unsafe");
      if (info.isDirectory()) { await walk(file, name + "/"); continue; }
      if (!info.isFile() || info.nlink !== 1) throw new PackError("unsafe");
      if (info.size > limits.fileBytes || (total += info.size) > limits.totalBytes) throw new PackError("limit");
      if (!IMAGE.test(name) && name !== "manifest.json") { out.set(name, new Uint8Array()); continue; }
      const read = await readFileSafe(file, info.size);
      if (!read || read.bytes.length !== info.size || relative(root, await realpath(file)) !== relative(root, file)) throw new PackError("unsafe");
      out.set(name, read.bytes);
    }
  };
  await walk(root, "");
  return out;
}

const line = (s: unknown) => {
  if (typeof s !== "string" || !s.trim() || s.length > 128 || /[\x00-\x1f]/.test(s)) throw new PackError("invalid");
  return s.trim();
};
function label(s: unknown): IconLabel {
  if (s && typeof s === "object" && "zh-CN" in s && "en" in s) return { "zh-CN": line(s["zh-CN"]), en: line(s.en) };
  return line(s);
}
type Input = Pick<PackIcon, "name" | "group" | "tags" | "id"> & {
  mode?: PackIcon["mode"]; sources: { image: string } & Partial<Record<IconVariant, string>>;
};

export function describePack(name: string, files: Map<string, Uint8Array>): { name: IconLabel; entries: Input[]; skipped: number } {
  const manifest = files.get("manifest.json");
  const pictures = [...files.keys()].filter(p => IMAGE.test(p));
  if (pictures.length > 400 || (manifest?.length ?? 0) > 256 * 1024) throw new PackError("limit");
  let title: IconLabel = line(name);
  let raw: Record<string, unknown>[];
  if (manifest) {
    let m;
    try { m = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifest)); } catch { throw new PackError("invalid"); }
    if (m?.schemaVersion !== 1 || !Array.isArray(m.entries)) throw new PackError("invalid");
    checkId(m.id);
    title = label(m.name);
    raw = m.entries;
  } else {
    raw = pictures.sort().map(src => ({ id: digest(normalized(src)).slice(0, 32), src, group: src.includes("/") ? src.split("/")[0] : undefined }));
  }
  if (!raw.length) throw new PackError("empty");
  if (raw.length > 256) throw new PackError("limit");
  const ids = new Set<string>(), used = new Set<string>();
  function source(s: unknown): string {
    if (typeof s !== "string" || !IMAGE.test(s) || !files.has(s)) throw new PackError("invalid");
    used.add(s);
    return s;
  }
  const entries = raw.map((e): Input => {
    const id = checkId(e?.id);
    if (ids.has(id)) throw new PackError("invalid");
    ids.add(id);
    const mode = e.mode;
    if (mode !== undefined && mode !== "original" && mode !== "mask") throw new PackError("invalid");
    const tags = e.tags ?? [];
    if (!Array.isArray(tags) || tags.length > 24) throw new PackError("invalid");
    const src = source(e.src);
    const sources: Input["sources"] = { image: src };
    for (const k of ["light", "dark", "small"] as const) if (e[k + "Src"] !== undefined) sources[k] = source(e[k + "Src"]);
    return { id, name: label(e.name ?? basename(src, extname(src))), group: e.group === undefined ? undefined : label(e.group), tags: tags.map(line), mode, sources };
  });
  return { name: title, entries, skipped: files.size - used.size - Number(!!manifest) };
}

/** Reject animations and oversized bitmaps before invoking a decoder, including WebP extended headers. */
export function sourceType(path: string, b: Uint8Array): { mime: string; pixels: number } {
  const mime = sniffType(path, b);
  if (mime === "image/svg+xml") return { mime, pixels: 128 * 128 };
  if (mime !== "image/png" && mime !== "image/webp") throw new PackError("invalid");
  const png = mime === "image/png";
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const dims = pixelSize(mime, b);
  if (!dims || dims.some(n => n < 16 || n > 2048)) throw new PackError("limit");
  if (!png && (dv.getUint32(4, true) + 8 !== b.length || (dv.getUint32(12) === 0x56503858 && (b[20]! & 2)))) throw new PackError("invalid");
  let p = png ? 8 : 12;
  let image = false;
  while (p < b.length) {
    if (p + 8 > b.length) throw new PackError("invalid");
    const size = dv.getUint32(p + (png ? 0 : 4), !png);
    const type = dv.getUint32(p + (png ? 4 : 0));
    if (type === 0x6163544c || type === 0x414e494d || type === 0x414e4d46) throw new PackError("invalid");
    if (!png && (type === 0x56503820 || type === 0x5650384c)) {
      const inner = pixelSize(mime, b.subarray(p - 12));
      if (image || !inner || inner[0] !== dims[0] || inner[1] !== dims[1]) throw new PackError("invalid");
      image = true;
    }
    p += size + (png ? 12 : 8 + (size & 1));
  }
  if (p !== b.length || (!png && !image)) throw new PackError("invalid");
  return { mime, pixels: dims[0] * dims[1] };
}
