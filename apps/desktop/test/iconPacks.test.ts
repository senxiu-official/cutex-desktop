import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateRawSync, deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describePack, digest, packFiles, sourceType } from "../src/main/iconPackSource";
import { IconPackStore } from "../src/main/iconPacks";
import { acceptCatalog, bindIcon, groupBinding, iconBindings, matchingIcons, pageBinding, projectBinding } from "../src/renderer/src/lib/iconPacks";

let root = "";
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), "cutex-icon-pack-")); });
afterEach(async () => { await rm(root, { force: true, recursive: true }); });

function chunk(name: string, bytes: Buffer) {
  const buf = Buffer.alloc(12 + bytes.length);
  buf.writeUInt32BE(bytes.length); buf.write(name, 4); bytes.copy(buf, 8);
  buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4);
  return buf;
}
function png(n = 128, colour = 44) {
  const info = Buffer.alloc(13);
  info.writeUInt32BE(n); info.writeUInt32BE(n, 4); info[8] = 8; info[9] = 6;
  const row = Buffer.alloc(513, colour); row[0] = 0;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", info),
    chunk("IDAT", deflateSync(Buffer.concat(Array<Buffer>(128).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}

function zip(file: string, bytes: Buffer, crc = crc32(bytes)) {
  const name = Buffer.from(file), data = deflateRawSync(bytes);
  const header = Buffer.alloc(30), cd = Buffer.alloc(46), end = Buffer.alloc(22);
  header.writeUInt32LE(0x04034b50); header.writeUInt16LE(8, 8); header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(data.length, 18); header.writeUInt32LE(bytes.length, 22); header.writeUInt16LE(name.length, 26);
  cd.writeUInt32LE(0x02014b50); header.copy(cd, 6, 4);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(cd.length + name.length, 12); end.writeUInt32LE(header.length + name.length + data.length, 16);
  return Buffer.concat([header, name, data, cd, name, end]);
}

const decoder = () => Promise.resolve({
  decode: async (_: string, bytes: Uint8Array) => ({ result: "data:image/png;base64," + Buffer.from(bytes).toString("base64"), mono: true, canMask: true }),
  close: vi.fn(),
});

async function install(store: IconPackStore, path: string, replace?: string) {
  const result = await store.prepare(async () => path, replace);
  return result && "preview" in result ? store.finish(result.preview.token, true) : result;
}

describe("private icon pack import", () => {
  it("loads a manifest and all variants by relative path, in any locale, without trusting its pack ID", async () => {
    const from = join(root, "user"), dest = join(root, "dest");
    await mkdir(from);
    const files = { "star.png": png(), "night.png": png(128, 33) };
    for (const [name, bytes] of Object.entries(files)) await writeFile(join(from, name), bytes);
    await writeFile(join(from, "manifest.json"), JSON.stringify({ schemaVersion: 1, id: "app", name: { "zh-CN": "夜航", en: "Night" }, entries: [
      { id: "star", name: "Star", group: "Shape", tags: ["星"], src: "star.png", mode: "original", darkSrc: "night.png", lightSrc: "star.png", smallSrc: "star.png" },
    ] }));
    const store = new IconPackStore(dest, decoder);
    const r = await install(store, from);
    if (!r || "error" in r) throw Error(JSON.stringify(r));
    const pack = r.packs[0]!, entry = pack.entries[0]!;
    expect(pack.id).not.toBe("app");
    expect(entry.mode).toBe("original");
    expect(entry.images).toEqual({ image: digest(png()), dark: digest(png(128, 33)), light: digest(png()), small: digest(png()) });
    const item = { ...entry, key: pack.id + "/star", pack };
    for (const q of ["星", "夜航", "Star", "Night", "shape"]) expect(matchingIcons([item], q)).toEqual([item]);
    expect(await store.image("../../bad")).toBeNull();
    expect(await store.image("a".repeat(64))).toBeNull();
    expect(await new IconPackStore(dest, decoder).image(entry.images.image)).toMatch(/^data:image\/png;base64,/);
    // A rejected replacement must not modify the current catalog or its files.
    await writeFile(join(from, "star.png"), png(4096));
    expect(await install(store, from, pack.id)).toEqual({ error: "limit" });
    expect(await store.list()).toEqual({ packs: [pack] });
    expect(await store.image(entry.images.image)).not.toBeNull();
    await writeFile(join(from, "star.png"), png(128, 12));
    const review = await store.prepare(async () => from, pack.id);
    if (!review || "error" in review) throw Error(JSON.stringify(review));
    expect(review.preview).toMatchObject({ added: 0, updated: 1, removed: 0, skipped: 0 });
    expect(await store.list()).toEqual({ packs: [pack] });
    expect(await store.finish(review.preview.token, false)).toBeNull();
    expect(await store.finish(review.preview.token, true)).toEqual({ error: "missing" });
    expect(await store.list()).toEqual({ packs: [pack] });
    const next = await store.prepare(async () => from, pack.id);
    if (!next || "error" in next) throw Error(JSON.stringify(next));
    await writeFile(join(from, "star.png"), png(128, 20)); // no second read
    const replaced = await store.finish(next.preview.token, true);
    expect(await store.finish(next.preview.token, true)).toEqual({ error: "missing" });
    expect(replaced).toMatchObject({ packs: [{ id: pack.id, entries: [{ id: "star", images: { image: digest(png(128, 12)) } }] }] });
    expect(await store.image(entry.images.image)).toBeNull();
    expect(await store.group(pack.id, entry.id, "\n")).toEqual({ error: "invalid" });
    expect(await store.group(pack.id, entry.id, " Shapes ")).toMatchObject({ packs: [{ entries: [{ id: "star", group: "Shapes" }] }] });
    expect(await new IconPackStore(dest, decoder).list()).toMatchObject({ packs: [{ entries: [{ id: "star", group: "Shapes" }] }] });
    expect(await store.remove(pack.id, entry.id)).toEqual({ packs: [] });
    expect((await packFiles(from)).size).toBe(3);
  });

  it("accepts bounded ZIPs, checks CRC, refuses traversal, links and nested archives", async () => {
    const path = join(root, "images.zip");
    await writeFile(path, zip("sample/wing.png", png()));
    const store = new IconPackStore(join(root, "dest"), decoder);
    expect(await install(store, path)).toMatchObject({ packs: [{ name: "images", entries: [{ name: "wing", mode: "mask" }] }] });
    const link = zip("link.png", png());
    link.writeUInt16LE(0o120777, link.indexOf(Buffer.from("504b0102", "hex")) + 40);
    for (const data of [zip("../outside.png", png()), zip("C:/outside.png", png()), link, zip("a.zip", png()), zip("bad.png", png(), 0), zip("bomb.png", Buffer.alloc(1 << 20))]) {
      await writeFile(path, data);
      await expect(packFiles(path)).rejects.toThrow();
    }
  });

  it("enforces strict ID, source, bitmap and count limits", () => {
    const manifest = (entry: Record<string, unknown>) => new Map([["a.png", png()], ["manifest.json", Buffer.from(JSON.stringify({ schemaVersion: 1, id: "foo", name: "Pack", entries: [entry] }))]]);
    expect(() => describePack("d", manifest({ id: "bad.id", src: "a.png" }))).toThrow();
    expect(() => describePack("d", manifest({ id: "good", src: "https://invalid.test/remote.png" }))).toThrow();
    expect(() => describePack("d", new Map(Array.from({ length: 257 }, (_, i) => [i + ".png", png()])))).toThrow("limit");
    expect(() => sourceType("a.webp", png())).toThrow();
    expect(() => sourceType("small.png", png(5))).toThrow();
    expect(() => sourceType("a.png", Buffer.concat([png(), chunk("acTL", Buffer.alloc(8))]))).toThrow();
    const same = describePack("d", new Map([["folder/Example.png", png()]]));
    expect(same.entries[0]).toMatchObject({ group: "folder", name: "Example" });
  });

  it("removes only matching private bindings and never aliases host, page or group ids", () => {
    const keys = [projectBinding("A", "p1"), projectBinding("B", "p1"), pageBinding("A", "p1"), groupBinding("p1")];
    keys.forEach((key, i) => bindIcon(key, i % 2 ? "pack/b" : "pack/a"));
    acceptCatalog({ packs: [] }, { pack: "pack", entry: "a" });
    expect(keys.map(key => iconBindings()[key])).toEqual([undefined, "pack/b", undefined, "pack/b"]);
    acceptCatalog({ packs: [] }, { pack: "pack" });
    expect(keys.every(key => !iconBindings()[key])).toBe(true);
  });
});
