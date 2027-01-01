// Opening a `.cutexbubble` (a zip with the theme pack's rules: theme/zip readThemeZip) and its identity: the sha256 of
// the file's bytes (plan §5 #8; the host stores packs by it). Pure TS on web standards.
import { ThemeError } from "../theme/manifest";
import { readThemeZip } from "../theme/zip";
import { BUBBLE_LIMITS, BubbleError, validateBubblePack, type BubblePack } from "./manifest";

export const BUBBLE_MANIFEST_FILE = "bubble.json";

/** sha256 (lower-case hex) of `bytes`. */
export async function bubbleSha256(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return [...hash].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Files all under one top folder (`pixel/bubble.json`, …) → relative to it. */
export function unwrapBubbleFolder(files: ReadonlyMap<string, Uint8Array>): Map<string, Uint8Array> {
  if (files.has(BUBBLE_MANIFEST_FILE)) return new Map(files);
  const tops = new Set([...files.keys()].map((k) => k.split("/")[0]));
  if (tops.size !== 1) return new Map(files);
  const top = [...tops][0]!;
  if (!files.has(`${top}/${BUBBLE_MANIFEST_FILE}`)) return new Map(files);
  return new Map([...files].map(([k, v]) => [k.slice(top.length + 1), v]));
}

/** Check a pack given as files (a folder, or an unzipped pack). */
export function openBubbleFiles(files: ReadonlyMap<string, Uint8Array>): BubblePack {
  const all = unwrapBubbleFolder(files);
  const raw = all.get(BUBBLE_MANIFEST_FILE);
  if (!raw) throw new BubbleError("missing_file", BUBBLE_MANIFEST_FILE);
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    throw new BubbleError("bad_json");
  }
  return validateBubblePack(json, all);
}

export interface OpenedBubble { pack: BubblePack; sha256: string; bytes: number }

/** Unzip and check a `.cutexbubble`; its sha256 is of the file as given. */
export async function openBubbleZip(bytes: Uint8Array): Promise<OpenedBubble> {
  if (bytes.length > BUBBLE_LIMITS.packBytes) throw new BubbleError("too_big", `${bytes.length} bytes`);
  let files: Map<string, Uint8Array>;
  try {
    files = await readThemeZip(bytes);
  } catch (e) {
    if (e instanceof ThemeError) throw new BubbleError(e.code === "bad_path" ? "bad_path" : e.code === "too_big" ? "too_big" : "bad_zip", e.detail);
    throw new BubbleError("bad_zip", String(e));
  }
  if (files.size > BUBBLE_LIMITS.files) throw new BubbleError("too_many_files", String(files.size));
  return { pack: openBubbleFiles(files), sha256: await bubbleSha256(bytes), bytes: bytes.length };
}
