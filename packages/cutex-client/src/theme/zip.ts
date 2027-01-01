// Reading a theme pack (DESIGN.md §4): a zip (`.cutextheme` / `.zip`) or a folder's files → path → bytes, with the
// limits that keep a hostile archive from filling memory or reaching outside the pack. Pure TS on web standards
// (DataView, DecompressionStream "deflate-raw"), so the phone, the desktop and tests share it.
import { LIMITS, ThemeError } from "./manifest";

export const ZIP_LIMITS = { entries: LIMITS.files + 50, fileBytes: LIMITS.fontBytes, totalBytes: LIMITS.totalBytes, ratio: 200 } as const;

const SAFE = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[^\\:*?"<>|\u0000-\u001f]{1,240}$/;

async function inflate(data: Uint8Array, expected: number): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const out = new Uint8Array(expected);
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > expected) { await reader.cancel(); throw new ThemeError("too_big", "entry larger than declared"); }
    out.set(value, at);
    at += value.length;
  }
  if (at !== expected) throw new ThemeError("bad_file", "entry shorter than declared");
  return out;
}

/**
 * Unzip `bytes`. Refused: encrypted entries, zip64, links, absolute / parent paths, more than ZIP_LIMITS entries, an
 * entry over the file cap, a total over the pack cap, a compression ratio over limits.ratio. A pack whose files
 * all sit in one top folder (zipped from outside the folder) is opened from inside it.
 */
export async function readThemeZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  return unwrapFolder(await readBoundedZip(bytes, ZIP_LIMITS));
}

/** A second consumer (device-local icons) needs stricter size, checksum and directory checks. */
export async function readBoundedZip(bytes: Uint8Array, limits: { entries: number; fileBytes: number; totalBytes: number; ratio: number },
  verify?: (name: string, bytes: Uint8Array, crc: number) => void): Promise<Map<string, Uint8Array>> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ThemeError("bad_file", "not a zip");
  const count = dv.getUint16(eocd + 10, true);
  const dirSize = dv.getUint32(eocd + 12, true);
  const dirAt = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || dirAt === 0xffffffff) throw new ThemeError("bad_file", "zip64");
  if (count > limits.entries) throw new ThemeError("too_big", "entries");
  if (dirAt + dirSize > bytes.length) throw new ThemeError("bad_file", "directory");
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (let i = 0, p = dirAt; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new ThemeError("bad_file", "directory entry");
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const packed = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), noteLen = dv.getUint16(p + 32, true);
    const unixMode = dv.getUint32(p + 38, true) >>> 16;
    const local = dv.getUint32(p + 42, true);
    const checksum = dv.getUint32(p + 16, true);
    const name = new TextDecoder("utf-8", { fatal: !!verify }).decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + noteLen;
    if (!verify && name.endsWith("/")) continue; // a folder
    if (flags & 1) throw new ThemeError("bad_file", `${name}: encrypted`);
    if ((unixMode & 0o170000) === 0o120000) throw new ThemeError("bad_path", `${name}: link`);
    if (!SAFE.test(name)) throw new ThemeError("bad_path", name);
    if (name.endsWith("/")) {
      if (size) throw new ThemeError("bad_file", name);
      verify?.(name, new Uint8Array(), checksum);
      continue;
    }
    if (method !== 0 && method !== 8) throw new ThemeError("bad_file", `${name}: method ${method}`);
    if (size > limits.fileBytes) throw new ThemeError("too_big", name);
    if (packed > 0 && size / packed > limits.ratio) throw new ThemeError("too_big", `${name}: ratio`);
    total += size;
    if (total > limits.totalBytes) throw new ThemeError("too_big", "pack");
    if (dv.getUint32(local, true) !== 0x04034b50) throw new ThemeError("bad_file", `${name}: local header`);
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + packed);
    if (data.length !== packed) throw new ThemeError("bad_file", `${name}: truncated`);
    if (out.has(name)) throw new ThemeError("bad_path", `${name}: twice`);
    out.set(name, method === 0 ? (size === packed ? data.slice() : (() => { throw new ThemeError("bad_file", name); })()) : await inflate(data, size));
    verify?.(name, out.get(name)!, checksum);
  }
  return out;
}

/** Files all under one top folder (`dusk/theme.json`, …) → relative to it. */
export function unwrapFolder(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  if (files.has("theme.json")) return files;
  const tops = new Set([...files.keys()].map((k) => k.split("/")[0]));
  if (tops.size !== 1) return files;
  const top = [...tops][0]!;
  if (!files.has(`${top}/theme.json`)) return files;
  return new Map([...files].map(([k, v]) => [k.slice(top.length + 1), v]));
}

/** sha256 (hex) of a pack's files: paths sorted, each `path NUL length NUL bytes` — the same for a zip and a folder. */
export async function packDigest(files: ReadonlyMap<string, Uint8Array>): Promise<string> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const path of [...files.keys()].sort()) {
    const b = files.get(path)!;
    parts.push(enc.encode(`${path}\u0000${b.length}\u0000`), b);
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", all));
  return [...hash].map((x) => x.toString(16).padStart(2, "0")).join("");
}
