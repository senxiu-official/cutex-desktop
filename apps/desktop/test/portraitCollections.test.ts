import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { readTar } from "../src/main/modulePacks";
import { PortraitCollectionStore, portraitCollectionSource } from "../src/main/portraitCollections";
import { nodeTransport } from "../src/main/updateTransport";
import { legacyAppRoots } from "../src/main/releaseMaintenance";
import { MAC_ARCHIVED_BUNDLE } from "../src/shared/releases";
import { parsePortraitCollectionIndex } from "../src/shared/portraitCollections";
import { signMinisig } from "../scripts/module-packs/minisign.mjs";
import { writeTarGz } from "../scripts/module-packs/tar.mjs";
import { starterManifest, portraitManifest } from "../scripts/portraitCollectionsBuild";

const root = join(import.meta.dirname, "../src/renderer");
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const describe = (path: string, data: Buffer) => ({ path, size: data.length, sha256: hash(data) });

it.runIf(process.env.CUTEX_TEST_PREVIOUS_RENDERER)("preserves every prior starter WebP across an offline upgrade and restart", async () => {
  const previous = join(process.env.CUTEX_TEST_PREVIOUS_RENDERER!, "avatars/portraits/kit-20261029");
  const proof = join(import.meta.dirname, "../out/renderer/portrait-legacy.json");
  const saved = await mkdtemp(join(tmpdir(), "cutex-starter-upgrade-"));
  try {
    const paths = (await readdir(previous, { recursive: true })).filter(path => path.endsWith(".webp")).sort();
    expect(paths).toHaveLength(248);
    const snapshot = async (dir: string) => {
      const hashes = [];
      let bytes = 0;
      for (const path of paths) {
        const data = await readFile(join(dir, path));
        hashes.push(`${path.replaceAll("\\", "/")} ${hash(data)}`);
        bytes += data.length;
      }
      return { files: hashes.length, bytes, digest: hash(Buffer.from(hashes.join("\n"))) };
    };
    const before = await snapshot(previous);
    const base = { root: saved, source: portraitCollectionSource(null, true), transport: nodeTransport(), legacyProof: proof };
    const upgrading = new PortraitCollectionStore({ ...base, legacyRoots: () => [{ dir: previous, label: "previous" }] });
    await upgrading.beforeMaintenance();
    const offline = new PortraitCollectionStore(base);
    await offline.beforeMaintenance();
    expect(offline.view().themes).toEqual([]);
    expect(offline.packs()[0]?.themes.flatMap(theme => theme.entries)).toHaveLength(124);
    const after = await snapshot(join(saved, "legacy-starter"));
    expect(after).toEqual(before);
    console.info("Offline portrait upgrade", JSON.stringify({ before, after }));
  } finally {
    await rm(saved, { recursive: true, force: true });
  }
}, 60_000);

it("retains 124 starter pictures, all default families, all onboarding covers and hard-coded mock refs", async () => {
  const manifest = portraitManifest(root);
  const starter = starterManifest(manifest, await readFile(join(root, "src/dev/mockBridge.ts"), "utf8"));
  expect(starter.total).toBe(124);
  const snapshot = await Promise.all(starter.entries.map(async entry => {
    const source = join(root, "public/avatars/portraits/kit-20261029");
    return [entry.id, entry.avatarPath, hash(await readFile(join(source, entry.avatarPath))), entry.previewPath, hash(await readFile(join(source, entry.previewPath)))];
  }));
  expect(hash(Buffer.from(JSON.stringify(snapshot))), "Keep the released starter IDs and bytes verifiable before adding another revision")
    .toBe("4a0bf8fac1223a43c1e3e487998fe166650a99561046999443dbbed8011a7e00");
  expect(starter.themes).toHaveLength(20);
  expect(starterManifest(manifest, "")).toEqual(starter);
  expect(() => starterManifest(manifest, '"portrait:kit-20261029/great-ming/gpt/06"')).toThrow(/new mock/);
});

it("keeps pinned portrait repositories and ignores development fixtures in packaged builds", () => {
  const fixture = "http://127.0.0.1:9/portraits.json";
  const official = portraitCollectionSource(null, true, fixture);
  expect(official.url).toBe("https://github.com/senxiu-official/tethys-une/releases/download/portrait-collections/portraits.json");
  expect(official.extraOrigins).toEqual([]);
  for (const repo of ["senxiu-official/cutex-desktop", "example/private"]) {
    const base = `https://github.com/${repo}/releases`;
    expect(portraitCollectionSource(base, true, fixture).url).toBe(`${base}/download/portrait-collections/portraits.json`);
  }
});

it("verifies loopback downloads, retains two revisions, and reopens the last verified copy offline", async () => {
  const path = await mkdtemp(join(tmpdir(), "cutex-portrait-fixture-"));
  const assets = new Map<string, Buffer>();
  const server = createServer((req, res) => {
    const bytes = assets.get(req.url ?? "");
    if (!bytes) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "Content-Length": bytes.length }).end(bytes);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    const origin = `http://127.0.0.1:${port}`;
    const theme = "great-ming";
    const entry = portraitManifest(root).entries.find(e => e.id === "great-ming/gpt/02")!;
    const image = await readFile(join(root, "public/avatars/portraits/kit-20261029", entry.avatarPath));
    const files = [{ path: "manifest.json", data: Buffer.from(JSON.stringify({ schemaVersion: 1, entries: [{ ...entry, previewPath: null }] })) }, { path: entry.avatarPath, data: image }];
    const archive = writeTarGz(files) as Buffer;
    const publish = (sequence: number, version: number) => {
      const filename = `${theme}-${version}.tar.gz`;
      assets.set(`/${filename}`, archive);
      const index = { schema: 1, sequence, collections: [{ theme, version, archive: { ...describe(filename, archive), url: `${origin}/${filename}` }, files: files.map(f => describe(f.path, f.data)) }] };
      const bytes = Buffer.from(JSON.stringify(index));
      assets.set("/portraits.json", bytes);
      assets.set("/portraits.json.minisig", Buffer.from(signMinisig(bytes, "portraits.json")));
      return index;
    };
    const index = publish(2, 1);
    const options = { root: path, source: portraitCollectionSource(null, false, `${origin}/portraits.json`), transport: nodeTransport() };
    const store = new PortraitCollectionStore(options);
    expect(parsePortraitCollectionIndex(index, () => true).collections).toHaveLength(1);
    expect((await store.request({ op: "install", theme })).themes[0]?.installed).toBe(1);
    expect((await store.image("kit-20261029", theme, "gpt/02", "full"))?.startsWith("data:image/webp;")).toBe(true);
    // A different index on the same origin must not inherit download links, even from a valid signature.
    const moved = new PortraitCollectionStore({ ...options, source: portraitCollectionSource(null, false, `${origin}/other/portraits.json`) });
    expect(await moved.request({ op: "state" })).toMatchObject({ checked: false, themes: [{ installed: 1, available: null }] });
    publish(2, 2);
    for (const suffix of ["", ".minisig"]) assets.set(`/other/portraits.json${suffix}`, assets.get(`/portraits.json${suffix}`)!);
    expect((await moved.request({ op: "check" })).error?.code).toBe("index_rollback");
    publish(3, 2);
    await store.request({ op: "check" });
    assets.set(`/${theme}-2.tar.gz`, Buffer.alloc(archive.length));
    expect((await store.request({ op: "install", theme })).error?.code).toBe("verify_failed");
    publish(1, 1);
    expect((await store.request({ op: "check" })).error?.code).toBe("index_rollback");
    assets.clear();
    const reopened = new PortraitCollectionStore(options);
    expect(await reopened.request({ op: "state" })).toMatchObject({ checked: true, themes: [{ installed: 1, available: 2 }] });
    expect(reopened.packs()[0]?.themes[0]?.entries[0]?.stem).toBe("gpt/02");
    const themeDir = join(path, theme);
    await mkdir(join(themeDir, "unrelated"));
    for (const version of [2, 3]) {
      publish(version + 2, version);
      await reopened.request({ op: "check" });
      expect((await reopened.request({ op: "install", theme })).themes[0]?.installed).toBe(version);
    }
    expect((await readdir(themeDir)).sort()).toEqual(["2", "3", "unrelated"]);
    await writeFile(join(themeDir, "3", entry.avatarPath), Buffer.alloc(image.length));
    assets.clear();
    const afterDamage = new PortraitCollectionStore(options);
    expect((await afterDamage.request({ op: "state" })).themes[0]?.installed).toBe(2);
  } finally {
    await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
    await rm(path, { recursive: true, force: true });
  }
});

it("rejects Windows device names and trailing dots or spaces in index paths", () => {
  const data = Buffer.from("file");
  const index = (theme: string, name: string) => ({
    schema: 1, sequence: 1, collections: [{
      theme, version: 1,
      archive: { ...describe(`${theme}-1.tar.gz`, data), url: "https://example.invalid/theme" },
      files: [describe("manifest.json", data), describe(`avatars/${theme}/${name}`, data)],
    }],
  });
  expect(parsePortraitCollectionIndex(index("great-ming", "com10/file.webp"), () => true).collections).toHaveLength(1);
  for (const name of ["CON.webp", "PrN.extra.webp", "aux/file.webp", "nul/file.webp", "COM1.webp", "com9/x.webp",
    "Lpt1.webp", "LPT9/01.webp", "folder./01.webp", "folder /01.webp", "01.webp.", "01.webp "]) {
    expect(() => parsePortraitCollectionIndex(index("great-ming", name), () => true), name).toThrow(/invalid portrait collection file/);
  }
  expect(() => parsePortraitCollectionIndex(index("con", "01.webp"), () => true)).toThrow(/invalid portrait collection/);
});

it("keeps a verified legacy copy offline, then quarantines and replaces a damaged copy", async () => {
  const temp = await mkdtemp(join(tmpdir(), "cutex-portrait-legacy-"));
  try {
    const legacy = join(temp, "previous");
    const installed = join(temp, "installed");
    const proof = join(temp, "proof.json");
    const entry = portraitManifest(root).entries.find(e => e.id === "great-ming/gpt/02")!;
    const image = await readFile(join(root, "public/avatars/portraits/kit-20261029", entry.avatarPath));
    await mkdir(join(legacy, "avatars/great-ming/gpt"), { recursive: true });
    await writeFile(join(legacy, entry.avatarPath), image);
    await writeFile(proof, JSON.stringify({ manifest: { schemaVersion: 1, entries: [{ ...entry, previewPath: null }] }, files: [describe(entry.avatarPath, image)] }));
    const logs: string[] = [];
    const options = {
      root: installed, source: portraitCollectionSource(null, false), transport: nodeTransport(), legacyProof: proof,
      legacyRoots: () => [{ dir: legacy, label: "old-releases/previous" }], log: (message: string) => logs.push(message),
    };
    const first = new PortraitCollectionStore(options);
    expect((await first.request({ op: "state" })).themes[0]?.installed).toBe(0);
    await rm(legacy, { recursive: true });
    const second = new PortraitCollectionStore(options);
    expect((await second.image("kit-20261029", "great-ming", "gpt/02", "preview"))?.startsWith("data:image/webp;")).toBe(true);
    const relative = entry.avatarPath.split("/");
    const corrupted = Buffer.alloc(image.length);
    await writeFile(join(installed, "legacy", ...relative), corrupted);
    await mkdir(join(legacy, ...relative.slice(0, -1)), { recursive: true });
    await writeFile(join(legacy, ...relative), corrupted);
    const damaged = new PortraitCollectionStore(options);
    expect((await damaged.request({ op: "state" })).themes).toEqual([]);
    await expect(damaged.beforeMaintenance()).rejects.toThrow(/retained/);
    expect(logs).toEqual(['skipped legacy release root "old-releases/previous": digest mismatch']);
    const [quarantine] = await readdir(installed);
    expect(quarantine).toMatch(/^\.legacy-invalid-/);
    expect(await readFile(join(installed, quarantine!, ...relative))).toEqual(corrupted);
    await writeFile(join(legacy, ...relative), image);
    const recovered = new PortraitCollectionStore(options);
    expect((await recovered.request({ op: "state" })).themes[0]?.installed).toBe(0);
    expect(await readdir(installed)).toEqual(["legacy"]);
    expect(await readFile(join(installed, "legacy", ...relative))).toEqual(image);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

it("keeps exactly the trusted starter subset offline and only releases old data after verification", async () => {
  const temp = await mkdtemp(join(tmpdir(), "cutex-portrait-starter-"));
  try {
    const pack = "kit-20261029";
    const original = join(temp, "old-release");
    const saved = join(temp, "profile");
    const proof = join(temp, "proof.json");
    const entries = portraitManifest(root).entries.filter(entry => ["great-ming/gpt/02", "great-ming/gpt/03"].includes(entry.id));
    expect(entries).toHaveLength(2);
    const starter = entries[0]!;
    const source = join(root, "public/avatars/portraits", pack);
    const files = await Promise.all(entries.flatMap(entry => [entry.avatarPath, entry.previewPath]).map(async path => describe(path, await readFile(join(source, path)))));
    await writeFile(proof, JSON.stringify({ manifest: { schemaVersion: 1, entries }, files, starterIds: [starter.id] }));
    const roots: { dir: string; label: string }[] = [];
    const open = () => new PortraitCollectionStore({
      root: saved, source: portraitCollectionSource(null, false), transport: nodeTransport(), legacyProof: proof,
      legacyRoots: async () => roots,
    });
    const fresh = open();
    await fresh.beforeMaintenance();
    expect(fresh.packs()).toEqual([]);
    expect(await readdir(saved)).toEqual([]);
    roots.push({ dir: original, label: "previous" });
    const copy = async (path: string) => {
      await mkdir(join(original, ...path.split("/").slice(0, -1)), { recursive: true });
      await writeFile(join(original, path), await readFile(join(source, path)));
    };
    await copy(starter.avatarPath);
    await expect(open().beforeMaintenance()).rejects.toThrow(/retained/);
    await copy(starter.previewPath);
    await expect(fresh.beforeMaintenance()).rejects.toThrow(/retained/);
    const abandoned = ".legacy-a29f172e-61a4-4373-a49b-898d34981da4";
    await mkdir(join(saved, abandoned));
    await mkdir(join(saved, ".legacy-interrupted"));
    const upgraded = open();
    await upgraded.beforeMaintenance();
    expect(await readdir(saved)).not.toContain(abandoned);
    expect(await readdir(saved)).toContain(".legacy-interrupted");
    expect(upgraded.view().themes).toEqual([]);
    expect(upgraded.packs()[0]?.themes[0]?.entries.map(entry => entry.stem)).toEqual(["gpt/02"]);
    const stored = join(saved, "legacy-starter");
    for (const path of [starter.avatarPath, starter.previewPath]) {
      expect(await readFile(join(stored, path))).toEqual(await readFile(join(original, path)));
    }
    await rm(join(stored, "receipt"));
    await expect(upgraded.beforeMaintenance()).rejects.toThrow(/receipt/);
    const recovered = open();
    await recovered.beforeMaintenance();
    await writeFile(join(stored, starter.avatarPath), Buffer.from("damaged"));
    await expect(recovered.beforeMaintenance()).rejects.toThrow(/invalid installed/);
    await open().beforeMaintenance();
    roots.length = 0;
    await rm(original, { recursive: true });
    const offline = open();
    await offline.beforeMaintenance();
    expect(await offline.image(pack, "great-ming", "gpt/02", "full")).toBe(`data:image/webp;base64,${(await readFile(join(source, starter.avatarPath))).toString("base64")}`);
    expect(await offline.image(pack, "great-ming", "gpt/03", "full")).toBeNull();
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

it.each([
  { name: "allows cleanup after an interrupted delete when all recognized pictures are saved", extra: false },
  { name: "blocks cleanup when a partial source still holds an unsaved recognized picture", extra: true },
])("$name", async ({ extra }) => {
  const temp = await mkdtemp(join(tmpdir(), "cutex-old-portraits-"));
  try {
    const current = join(temp, "releases", "running");
    const resources = process.platform === "darwin" ? [MAC_ARCHIVED_BUNDLE, "Contents", "Resources"] : ["resources"];
    const previous = join(temp, "old-releases", "previous", ...resources, "app", "pictures");
    const deleting = join(temp, "old-releases", "older.deleting", ...resources, "app", "pictures");
    const entries = portraitManifest(root).entries.filter(entry => ["great-ming/gpt/02", "great-ming/gpt/03"].includes(entry.id));
    const [starter, other] = entries;
    const read = (path: string) => readFile(join(root, "public/avatars/portraits/kit-20261029", path));
    const files = await Promise.all(entries.flatMap(entry => [entry.avatarPath, entry.previewPath]).map(async path => describe(path, await read(path))));
    const proof = join(temp, "proof.json");
    await writeFile(proof, JSON.stringify({ manifest: { schemaVersion: 1, entries }, files, starterIds: [starter!.id] }));
    const copy = async (dir: string, path: string) => {
      await mkdir(join(dir, ...path.split("/").slice(0, -1)), { recursive: true });
      await writeFile(join(dir, path), await read(path));
    };
    const roots = () => legacyAppRoots(current, "pictures");
    const open = () => new PortraitCollectionStore({
      root: join(temp, "profile"), source: portraitCollectionSource(null, true), transport: nodeTransport(),
      legacyProof: proof, legacyRoots: roots,
    });
    await copy(previous, starter!.avatarPath);
    await copy(previous, starter!.previewPath);
    await writeFile(join(previous, "unrelated.txt"), "ignore");
    await open().beforeMaintenance();
    await copy(deleting, other!.avatarPath);
    await rm(join(previous, starter!.previewPath));
    if (extra) await copy(previous, other!.avatarPath);
    expect((await roots()).map(item => item.dir)).toEqual([previous]);
    const restarted = open();
    if (extra) await expect(restarted.beforeMaintenance()).rejects.toThrow(/retained/);
    else await expect(restarted.beforeMaintenance()).resolves.toBeUndefined();
    expect(restarted.packs()[0]?.themes[0]?.entries.map(entry => entry.stem)).toEqual(["gpt/02"]);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
