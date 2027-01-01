import { randomUUID } from "node:crypto";
import { lstat, mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import type { IconImages, IconPack, IconPackResult, IconVariant, PackIcon, PackReview, PackFailure } from "../shared/iconPacks";
import { describePack, digest, PackError, packFiles, sourceType } from "./iconPackSource";
import type { IconDecoder } from "./iconSandbox";
import { readFileSafe } from "./portraitPacks";

const SHA = /^[a-f0-9]{64}$/;
const MAX_INDEX = 16 << 20;
const MAX_BITMAP = 64 << 10;
type Catalog = { packs: IconPack[]; sizes: Record<string, number> };

function versions(packs: IconPack[]) {
  return new Set(packs.flatMap(pack => pack.entries.flatMap(icon => Object.values(icon.images))));
}

/** A single atomic catalog commit. Blobs are content-addressed, never named after user files. */
export class IconPackStore {
  private catalog?: Promise<Catalog>;
  private busy = false;
  private review?: {
    token: string; state: Catalog; packs: IconPack[]; data: Map<string, Buffer>;
    skipped: number; timeout: ReturnType<typeof setTimeout>;
  };

  private discard() {
    if (this.review) clearTimeout(this.review.timeout);
    this.review = undefined;
  }

  constructor(private root: string, private decoder: () => Promise<IconDecoder>) {}

  private async read(): Promise<Catalog> {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    if (!(await lstat(this.root)).isDirectory()) throw new PackError("unsafe");
    const file = join(this.root, "catalog.json");
    try { await lstat(file); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { packs: [], sizes: {} };
      throw e;
    }
    const data = await readFileSafe(file, MAX_INDEX);
    if (!data) throw new PackError("storage");
    const catalog = JSON.parse(data.bytes.toString("utf8")) as Catalog;
    if (!Array.isArray(catalog.packs) || catalog.packs.length > 32) throw new PackError("storage");
    // A damaged index must not turn into invalid React children or dangling reads outside this catalog.
    const validLabel = (v: unknown) => typeof v === "string" || (v && typeof v === "object" &&
      "zh-CN" in v && typeof v["zh-CN"] === "string" && "en" in v && typeof v.en === "string");
    for (const p of catalog.packs) {
      if (!/^[a-f0-9-]{36}$/.test(p.id) || !validLabel(p.name) || !Array.isArray(p.entries) || p.entries.length > 256) throw new PackError("storage");
      for (const item of p.entries) {
        if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(item.id) || !validLabel(item.name) || (item.group !== undefined && !validLabel(item.group))
          || !Array.isArray(item.tags) || item.tags.some(tag => typeof tag !== "string")
          || !["mask", "original"].includes(item.mode) || !item.images?.image) throw new PackError("storage");
      }
    }
    const keys = versions(catalog.packs);
    if (keys.size !== Object.keys(catalog.sizes).length) throw new PackError("storage");
    for (const key of keys) {
      if (typeof key !== "string" || !SHA.test(key) || !Number.isSafeInteger(catalog.sizes[key]) || catalog.sizes[key]! <= 0 || catalog.sizes[key]! > MAX_BITMAP) throw new PackError("storage");
    }
    return catalog;
  }

  private state() { return this.catalog ??= this.read(); }

  async image(key: string): Promise<string | null> {
    if (typeof key !== "string" || !SHA.test(key) || !(await this.state()).sizes[key]) return null;
    const read = await readFileSafe(join(this.root, key), MAX_BITMAP);
    if (!read || digest(read.bytes) !== key) return null;
    const mime = sourceType(read.bytes[0] === 137 ? "x.png" : "x.webp", read.bytes).mime;
    return `data:${mime};base64,${read.bytes.toString("base64")}`;
  }

  private async commit(old: Catalog, packs: IconPack[], data = new Map<string, Buffer>()) {
    const sizes: Record<string, number> = {};
    let total = 0;
    for (const key of versions(packs)) {
      const n = data.get(key)?.length ?? old.sizes[key];
      if (!SHA.test(key) || !n || n > MAX_BITMAP || (total += n) > 256 << 20) throw new PackError("limit");
      sizes[key] = n;
    }
    const catalog = { packs, sizes };
    const json = JSON.stringify(catalog);
    if (Buffer.byteLength(json) > MAX_INDEX) throw new PackError("limit");
    const write = async (name: string, body: string | Buffer) => {
      const tmp = join(this.root, randomUUID() + ".tmp");
      try {
        await writeFile(tmp, body, { flag: "wx", mode: 0o600 });
        await rename(tmp, join(this.root, name));
      } finally { await unlink(tmp).catch(() => {}); }
    };
    const created: string[] = [];
    try {
      for (const [key, bytes] of data) {
        await write(key, bytes);
        if (!old.sizes[key]) created.push(key);
      }
      await write("catalog.json", json);
    } catch (e) {
      for (const key of created) await unlink(join(this.root, key)).catch(() => {});
      throw e;
    }
    this.catalog = Promise.resolve(catalog);
    for (const key of versions(old.packs)) if (!sizes[key]) await unlink(join(this.root, key)).catch(() => {});
  }

  private async change<T extends IconPackResult | PackReview = IconPackResult>(work: (state: Catalog) => Promise<T>): Promise<T | { error: PackFailure }> {
    if (this.busy) return { error: "busy" };
    this.busy = true;
    try { return await work(await this.state()); }
    catch (e) { return { error: e instanceof PackError ? e.code : "storage" }; }
    finally { this.busy = false; }
  }

  async list(): Promise<IconPackResult> {
    try { return { packs: (await this.state()).packs }; }
    catch { this.catalog = undefined; return { error: "storage" }; }
  }

  group(id: string, entry: string, group: string) {
    return this.change(async state => {
      const old = state.packs.find(p => p.id === id);
      if (!old?.entries.some(e => e.id === entry)) throw new PackError("missing");
      if (typeof group !== "string" || group.length > 128 || /[\x00-\x1f]/.test(group)) throw new PackError("invalid");
      const entries = old.entries.map(e => e.id !== entry ? e : { ...e, group: group.trim() || undefined });
      const packs = state.packs.map(p => p === old ? { ...p, entries } : p);
      this.discard();
      await this.commit(state, packs);
      return { packs };
    });
  }

  remove(id: string, entry?: string) {
    return this.change(async state => {
      const old = state.packs.find(p => p.id === id);
      if (!old || (entry !== undefined && !old.entries.some(e => e.id === entry))) throw new PackError("missing");
      const entries = entry ? old.entries.filter(e => e.id !== entry) : [];
      const packs = state.packs.flatMap(p => p !== old ? [p] : entries.length ? [{ ...p, entries }] : []);
      this.discard();
      await this.commit(state, packs);
      return { packs };
    });
  }

  /** Keep at most one bounded, already rasterized proposal. No re-reading the source on approval. */
  prepare(pick: () => Promise<string | undefined>, replace?: string) {
    return this.change<PackReview>(async state => {
      this.discard();
      if (replace !== undefined && !state.packs.some(p => p.id === replace)) throw new PackError("missing");
      if (!replace && state.packs.length >= 32) throw new PackError("limit");
      const path = await pick();
      if (path === undefined) return null;
      if (typeof path !== "string" || !isAbsolute(path)) throw new PackError("invalid");
      const files = await packFiles(path);
      const desc = describePack(basename(path).replace(/\.zip$/i, ""), files);
      const decoder = await this.decoder();
      const data = new Map<string, Buffer>();
      const done = new Map<string, { key: string; mono: boolean; canMask: boolean }>();
      let pixels = 0;
      const load = async (src: string) => {
        const cached = done.get(src);
        if (cached) return cached;
        const source = files.get(src)!;
        const info = sourceType(src, source);
        if ((pixels += info.pixels) > 64 * 1024 * 1024) throw new PackError("limit");
        const out = await decoder.decode(info.mime, source);
        const match = /^data:image\/(png|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(out.result);
        if (!match || out.result.length > 88000) throw new PackError("decode");
        const bytes = Buffer.from(match[2]!, "base64");
        if (bytes.length > MAX_BITMAP || sourceType("icon." + match[1], bytes).pixels !== 128 * 128) throw new PackError("decode");
        const key = digest(bytes);
        data.set(key, bytes);
        const result = { key, mono: out.mono, canMask: out.canMask };
        done.set(src, result);
        return result;
      };
      const entries: PackIcon[] = [];
      try {
        for (const { sources, mode, ...fields } of desc.entries) {
          const images = {} as IconImages;
          let mask = mode !== "original";
          for (const [kind, src] of Object.entries(sources)) {
            const image = await load(src);
            images[kind as IconVariant] = image.key;
            mask &&= image.canMask && (mode === "mask" || image.mono);
          }
          entries.push({ ...fields, images, mode: mask ? "mask" : "original" });
        }
      } finally { decoder.close(); }
      const pack = { id: replace ?? randomUUID(), name: desc.name, entries };
      const packs = replace ? state.packs.map(p => p.id === replace ? pack : p) : [...state.packs, pack];
      const old = state.packs.find(p => p.id === replace);
      const kept = old?.entries.filter(e => entries.some(next => next.id === e.id)).length ?? 0;
      const token = randomUUID();
      this.review = { token, state, packs, data, skipped: desc.skipped,
        timeout: setTimeout(() => this.discard(), 5 * 60_000).unref() };
      return { preview: { token, replace, name: pack.name, skipped: desc.skipped,
        added: entries.length - kept, updated: kept, removed: (old?.entries.length ?? 0) - kept } };
    });
  }

  finish(token: string, apply: boolean) {
    return this.change(async state => {
      const pending = this.review;
      if (!pending || pending.token !== token || pending.state !== state) throw new PackError("missing");
      this.discard();
      if (apply !== true) return null;
      await this.commit(state, pending.packs, pending.data);
      return { packs: pending.packs, skipped: pending.skipped };
    });
  }
}
