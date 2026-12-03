// 浏览器身份 pictures (owner 2026-12-02 「浏览器身份不能选择图标或者上传图片吗？」): the owner picks a file in main's native
// dialog; main reads it (a regular file, no symlink, at most BROWSER_IDENTITY_IMAGE_FILE_MAX_BYTES), decodes it, crops the
// centre square and re-encodes a small PNG (Electron nativeImage in ../install.ts, injected so this stays testable). The
// picture waits under a one-use token until 保存 (create / update) and then lives in `<userData>/browser-identity-images/
// <id>.png`. Views carry it as a data URL: the renderer never names or reads a file. Pictures are never synced.
import { constants } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import {
  BROWSER_IDENTITY_IMAGE_FILE_MAX_BYTES, BROWSER_IDENTITY_IMAGE_MAX_BYTES, isBrowserIdentityId, LEGACY_AGENT_IDENTITY_ID,
  type BrowserIdentityPickedImage,
} from "../../../shared/browserIdentity";

/** Decoded bytes → a centre-cropped square PNG of BROWSER_IDENTITY_IMAGE_PX; null when they do not decode. */
export type SquareIdentityImage = (bytes: Buffer) => Buffer | null;

export const BROWSER_IDENTITY_IMAGE_DIR = "browser-identity-images";
const NOFOLLOW = (constants as { O_NOFOLLOW?: number }).O_NOFOLLOW ?? 0;
const PENDING_MAX = 4;
const PENDING_MS = 30 * 60_000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = (b: Buffer) => b.length > PNG.length && b.subarray(0, PNG.length).equals(PNG);
const hashOf = (png: Buffer) => createHash("sha256").update(png).digest("hex").slice(0, 16);
const fileId = (id: string) => (isBrowserIdentityId(id) || id === LEGACY_AGENT_IDENTITY_ID ? id : null);

export class BrowserIdentityImages {
  private readonly pending = new Map<string, { png: Buffer; at: number }>();
  private readonly cache = new Map<string, { hash: string; src: string }>();
  private readonly dir: string;

  constructor(userData: string, private readonly square: SquareIdentityImage, private readonly now: () => number = Date.now) {
    this.dir = join(userData, BROWSER_IDENTITY_IMAGE_DIR);
  }

  /** Reads and squares the picked file; the answer's token stands for it at the next create / update. */
  async read(path: string): Promise<BrowserIdentityPickedImage> {
    const info = await lstat(path).catch(() => null);
    if (!info || info.isSymbolicLink() || !info.isFile()) throw Error("browser_identity_image_unreadable");
    if (info.size > BROWSER_IDENTITY_IMAGE_FILE_MAX_BYTES) throw Error("browser_identity_image_too_large");
    const handle = await open(path, constants.O_RDONLY | NOFOLLOW).catch(() => null);
    if (!handle) throw Error("browser_identity_image_unreadable");
    let bytes: Buffer;
    try {
      const buffer = Buffer.alloc(BROWSER_IDENTITY_IMAGE_FILE_MAX_BYTES + 1);
      let length = 0;
      for (;;) {
        const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
        if (length > BROWSER_IDENTITY_IMAGE_FILE_MAX_BYTES) throw Error("browser_identity_image_too_large");
      }
      bytes = buffer.subarray(0, length);
    } finally { await handle.close(); }
    const png = this.square(bytes);
    if (!png || !isPng(png)) throw Error("browser_identity_image_unsupported");
    if (png.length > BROWSER_IDENTITY_IMAGE_MAX_BYTES) throw Error("browser_identity_image_too_large");
    const now = this.now();
    for (const [token, item] of this.pending) if (now - item.at > PENDING_MS) this.pending.delete(token);
    while (this.pending.size >= PENDING_MAX) this.pending.delete(this.pending.keys().next().value!);
    const token = randomBytes(16).toString("hex");
    this.pending.set(token, { png, at: now });
    return { token, src: dataUrl(png) };
  }

  /** The picture behind a token (used once); `browser_identity_image_expired` when it is gone. */
  take(token: string): Buffer {
    const item = this.pending.get(token);
    this.pending.delete(token);
    if (!item || this.now() - item.at > PENDING_MS) throw Error("browser_identity_image_expired");
    return item.png;
  }

  /** Stores an identity's picture; its hash names this version (the identity file keeps it). */
  save(id: string, png: Buffer): string {
    const name = fileId(id);
    if (!name || !isPng(png) || png.length > BROWSER_IDENTITY_IMAGE_MAX_BYTES) throw Error("browser_identity_image_unsupported");
    mkdirSync(this.dir, { recursive: true });
    const file = join(this.dir, `${name}.png`), temp = `${file}.${process.pid}-${this.now().toString(36)}.tmp`;
    writeFileSync(temp, png, { flag: "wx" });
    try { renameSync(temp, file); } catch (error) { rmSync(temp, { force: true }); throw error; }
    const hash = hashOf(png);
    this.cache.set(name, { hash, src: dataUrl(png) });
    return hash;
  }

  /** The stored picture as a data URL when it is still the version `hash` names; else undefined (drawn as the initial). */
  src(id: string, hash: string): string | undefined {
    const name = fileId(id);
    if (!name) return undefined;
    const cached = this.cache.get(name);
    if (cached?.hash === hash) return cached.src;
    try {
      const file = join(this.dir, `${name}.png`);
      const info = lstatSync(file);
      if (!info.isFile() || info.size > BROWSER_IDENTITY_IMAGE_MAX_BYTES) return undefined;
      const png = readFileSync(file);
      if (!isPng(png) || hashOf(png) !== hash) return undefined;
      const src = dataUrl(png);
      this.cache.set(name, { hash, src });
      return src;
    } catch { return undefined; }
  }

  /** Forgets an identity's picture (another look, or the identity is gone). */
  drop(id: string): void {
    const name = fileId(id);
    if (!name) return;
    this.cache.delete(name);
    try { rmSync(join(this.dir, `${name}.png`), { force: true }); } catch { /* a leftover file is never shown: its hash is gone */ }
  }
}

/** The native picker's title and filter name in the app's language. */
export function identityImageDialogWords(locale: string | undefined): { title: string; images: string } {
  if (locale?.startsWith("zh-Hant")) return { title: "選擇瀏覽器身份的圖片", images: "圖片" };
  if (locale?.startsWith("zh")) return { title: "选择浏览器身份的图片", images: "图片" };
  return { title: "Choose a picture for this browser identity", images: "Pictures" };
}

const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
