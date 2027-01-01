import { randomUUID } from "node:crypto";
import { open, stat, type FileHandle } from "node:fs/promises";
import { basename, extname } from "node:path";
import type { PickedImage } from "../shared/ipc";
import { IMAGE_SOURCE_MAX_BYTES } from "./imageShrink";

const CHUNK = 512 * 1024;
const IDLE_MS = 2 * 60_000;
const MAX_OPEN = 20;
const formats = new Map([["png", "image/png"], ["jpg", "image/jpeg"], ["jpeg", "image/jpeg"],
  ["gif", "image/gif"], ["webp", "image/webp"], ["bmp", "image/bmp"]]);

interface Choice {
  file: FileHandle;
  size: number;
  offset: number;
  busy: boolean;
  timer: NodeJS.Timeout;
}

/** One per daemon connection. Only the native chooser supplies paths. A ticket
 * permits a single sequential read of its open file, never a path or a seek. */
export class PickedImageReads {
  private choices = new Map<string, Choice>();
  private generation = 0;

  get epoch(): number { return this.generation; }

  async add(path: string, limit: number): Promise<PickedImage> {
    const generation = this.generation;
    const name = basename(path);
    const mime = formats.get(extname(path).slice(1).toLowerCase());
    const failed = { path, name, size: 0, preview: null, error: "unreadable" };
    let file: FileHandle | undefined;
    try {
      if (!mime || !(await stat(path)).isFile()) return failed;
      file = await open(path, "r");
      const info = await file.stat();
      if (!info.isFile() || !info.size || generation !== this.generation) return failed;
      const size = info.size;
      if (size > IMAGE_SOURCE_MAX_BYTES) return { ...failed, size, error: "tooLarge" };
      if (this.choices.size >= MAX_OPEN) return failed;
      const ticket = randomUUID();
      const timer = setTimeout(() => void this.release(ticket), IDLE_MS);
      timer.unref();
      this.choices.set(ticket, { file, size, offset: 0, busy: false, timer });
      file = undefined;
      return { path, name, size, preview: null, mime, ticket, ...(size > limit ? { shrunk: true } : {}) };
    } catch {
      return failed;
    } finally { await file?.close().catch(() => {}); }
  }

  async next(ticket: string): Promise<Uint8Array<ArrayBuffer>> {
    const item = this.choices.get(ticket);
    if (!item || item.busy) throw Error("image_unavailable");
    item.busy = true;
    item.timer.refresh();
    try {
      const bytes = new Uint8Array(Math.min(CHUNK, item.size - item.offset));
      let done = 0;
      while (done < bytes.length) {
        const read = await item.file.read(bytes, done, bytes.length - done, item.offset + done);
        if (!read.bytesRead || this.choices.get(ticket) !== item) throw Error("image_unavailable");
        done += read.bytesRead;
      }
      item.offset += done;
      if (item.offset === item.size) await this.release(ticket);
      return bytes;
    } catch {
      await this.release(ticket);
      throw Error("image_unavailable");
    } finally { item.busy = false; }
  }

  private async release(ticket: string) {
    const item = this.choices.get(ticket);
    if (!item) return;
    this.choices.delete(ticket);
    clearTimeout(item.timer);
    await item.file.close().catch(() => {});
  }

  async releaseMany(tickets: unknown): Promise<void> {
    // One chooser result at most. An expired or foreign ticket is a no-op.
    if (!Array.isArray(tickets) || tickets.length > 10 || !tickets.every(t => typeof t === "string" && t.length <= 64)) return;
    await Promise.all(tickets.map(ticket => this.release(ticket)));
  }

  async clear() {
    this.generation++;
    await Promise.all([...this.choices.keys()].map(ticket => this.release(ticket)));
  }
}
