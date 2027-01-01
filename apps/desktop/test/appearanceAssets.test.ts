import { createServer } from "node:http";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildAppearanceAssets } from "../scripts/appearanceAssetsBuild";
import { signMinisig } from "../scripts/module-packs/minisign.mjs";
import { AppearanceAssetStore, appearanceSource } from "../src/main/appearanceAssets";
import { parsePublicKey } from "../src/main/minisign";
import { nodeTransport } from "../src/main/updateTransport";
import { appearanceFiles, OPTIONAL_FONT_FILES, OPTIONAL_FONT_ID, type AppearanceProof } from "../src/shared/appearanceAssets";
import { appIconDir } from "../src/shared/appIcons";
import { MODULE_PACK_TEST_PUBLIC_KEY } from "../src/shared/modulePacks";

it("uses the new appearance release by default and keeps explicit GitHub repositories", () => {
  expect(appearanceSource(null).base).toBe("https://github.com/senxiu-official/tethys-une/releases/download/desktop-appearance-v1");
  for (const repo of ["senxiu-official/cutex-desktop", "example/private"]) {
    const base = `https://github.com/${repo}/releases`;
    expect(appearanceSource(`${base}/tag/v0.2.9`).base).toBe(`${base}/download/desktop-appearance-v1`);
  }
});

const app = join(import.meta.dirname, "..");
const { bytes, name, archives } = buildAppearanceAssets(app);
const proof = JSON.parse(bytes.toString()) as AppearanceProof;
const requests: string[] = [];
const responses = new Map(archives);
const signature = Buffer.from(signMinisig(bytes, name));
const server = createServer((request, response) => {
  const path = request.url!.slice(1);
  requests.push(path);
  const data = responses.get(path);
  if (!data) response.writeHead(404).end();
  else response.writeHead(200, { "Content-Length": data.length }).end(data);
});
let temp: string;
let base: string;
beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), "cutex-appearance-"));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.close();
  await rm(temp, { recursive: true, force: true });
});

function create(folder: string, apps: string[] = [], production = false) {
  return new AppearanceAssetStore({
    root: join(temp, folder), proof: bytes, transport: nodeTransport(), legacyApps: async () => apps,
    source: { base, keys: production ? appearanceSource(null).keys : [parsePublicKey(MODULE_PACK_TEST_PUBLIC_KEY)], extraOrigins: [base] },
  });
}

it("does not fetch on startup, verifies the exact catalogue before downloading, and reopens offline", async () => {
  requests.length = 0;
  const store = create("choice");
  await store.preserve();
  expect(requests).toEqual([]);
  expect(store.resources("ink")).toBeUndefined();
  await expect(store.ensure("luodian")).rejects.toThrow();
  await expect(store.ensure("unknown")).rejects.toThrow();
  expect(requests).toEqual([]);
  const sigName = `${name}.minisig`;
  responses.set(sigName, Buffer.from("bad signature"));
  await expect(store.ensure("ink")).rejects.toThrow();
  expect(requests).toEqual([sigName]);
  responses.set(sigName, signature);
  await expect(create("production", [], true).ensure("ink")).rejects.toThrow();
  expect(requests).toEqual([sigName, sigName]);
  const archive = proof.assets.find(asset => asset.id === "ink")!.archive.path;
  responses.set(archive, Buffer.from("incomplete"));
  await expect(store.ensure("ink")).rejects.toThrow();
  expect(store.resources("ink")).toBeUndefined();
  responses.set(archive, archives.get(archive)!);
  requests.length = 0;
  await Promise.all([store.ensure("ink"), store.ensure("ink")]);
  expect(requests).toEqual([archive]);
  const icon = join(store.resources("ink")!, "app-icons/ink/icon.ico");
  expect(await readFile(icon)).toEqual(await readFile(join(app, "resources/app-icons/ink/icon.ico")));
  await store.ensure(OPTIONAL_FONT_ID);
  const url = `cutex-font://appearance/${OPTIONAL_FONT_FILES[0]}`;
  const font = await store.font(new Request(url));
  expect(font.status).toBe(200);
  expect(font.headers.get("Content-Type")).toBe("font/woff2");
  expect((await store.font(new Request("cutex-font://appearance/unknown.woff2"))).status).toBe(404);
  requests.length = 0;
  const offline = create("choice");
  await offline.preserve();
  await offline.ensure("ink");
  expect(offline.resources(OPTIONAL_FONT_ID)).toBeTruthy();
  expect(requests).toEqual([]);
  await writeFile(icon, "damaged");
  const damaged = create("choice");
  await damaged.preserve();
  expect(damaged.resources("ink")).toBeUndefined();
  expect(damaged.resources(OPTIONAL_FONT_ID)).toBeTruthy();
}, 30_000);

it("prepares only the chosen icon, restores fonts on first use and still checks every group before cleanup", async () => {
  requests.length = 0;
  const previous = join(temp, "start-previous");
  const fonts = join(previous, "out/renderer/assets");
  await mkdir(fonts, { recursive: true });
  for (const id of ["ink", "qinghua"]) {
    await cp(join(app, "resources/app-icons", id), join(previous, "resources/app-icons", id), { recursive: true });
  }
  for (const file of OPTIONAL_FONT_FILES) {
    await cp(join(app, "src/renderer/src/assets/fonts/latin", file), join(fonts, file.replace(".woff2", "-test.woff2")));
  }
  let scans = 0;
  const store = () => new AppearanceAssetStore({
    root: join(temp, "start"), proof: bytes, transport: nodeTransport(),
    source: { ...appearanceSource(null), base }, legacyApps: async () => { scans++; return [previous]; },
  });
  const first = store();
  await first.prepareLocal("luodian");
  expect(scans).toBe(0);
  await first.prepareLocal("ink");
  expect(first.resources("ink")).toBeTruthy();
  expect(first.resources("qinghua")).toBeUndefined();
  expect(first.resources(OPTIONAL_FONT_ID)).toBeUndefined();
  const next = store();
  await next.prepareLocal("ink");
  expect(scans).toBe(1);
  expect(next.resources("ink")).toBe(first.resources("ink"));
  const font = await next.font(new Request(`cutex-font://appearance/${OPTIONAL_FONT_FILES[0]}`));
  expect(font.status).toBe(200);
  expect(next.resources("qinghua")).toBeUndefined();
  await next.ensure("qinghua");
  expect(next.resources("qinghua")).toBeTruthy();
  await writeFile(join(previous, "resources/app-icons/ink/icon.ico"), "incomplete");
  await writeFile(join(next.resources("ink")!, "app-icons/ink/icon.ico"), "damaged");
  await expect(next.preserve()).rejects.toThrow(/old releases retained/);
  expect(next.resources("ink")).toBeUndefined();
  expect(requests).toEqual([]);
}, 30_000);

const fontRequest = (file = OPTIONAL_FONT_FILES[0]!) => new Request(`cutex-font://appearance/${file}`);

it("remembers a definite local font miss across queued faces only for this store, and still honors an explicit install", async () => {
  requests.length = 0;
  let scans = 0;
  const open = () => new AppearanceAssetStore({
    root: join(temp, "absent"), proof: bytes, transport: nodeTransport(),
    source: { base, keys: [parsePublicKey(MODULE_PACK_TEST_PUBLIC_KEY)], extraOrigins: [base] },
    legacyApps: async () => { scans++; return []; },
  });
  const store = open();
  const faces = await Promise.all(OPTIONAL_FONT_FILES.map(file => store.font(fontRequest(file))));
  expect(faces.map(face => face.status)).toEqual([404, 404]);
  await store.prepareLocal(OPTIONAL_FONT_ID);
  expect((await store.font(fontRequest())).status).toBe(404);
  expect(scans).toBe(1);
  expect((await open().font(fontRequest())).status).toBe(404);
  expect(scans).toBe(2);
  expect(requests).toEqual([]);
  responses.set(`${name}.minisig`, signature);
  await store.ensure(OPTIONAL_FONT_ID);
  expect(scans).toBe(3);
  expect((await store.font(fontRequest())).status).toBe(200);
}, 30_000);

it("retries failed legacy scans and incomplete sources, and preserves newly available fonts after a miss", async () => {
  requests.length = 0;
  const previous = join(temp, "later-previous");
  const fonts = join(previous, "out/renderer/assets");
  let scans = 0;
  const apps = [previous];
  const store = new AppearanceAssetStore({
    root: join(temp, "later"), proof: bytes, transport: nodeTransport(), source: { ...appearanceSource(null), base },
    legacyApps: async () => {
      if (++scans === 1) throw Error("temporary read failure");
      return apps;
    },
  });
  expect((await store.font(fontRequest())).status).toBe(404);
  await mkdir(fonts, { recursive: true });
  const copy = (file: string) => cp(join(app, "src/renderer/src/assets/fonts/latin", file), join(fonts, file.replace(".woff2", "-later.woff2")));
  await copy(OPTIONAL_FONT_FILES[0]!);
  expect((await store.font(fontRequest())).status).toBe(404);
  expect(scans).toBe(2);
  apps.pop();
  expect((await store.font(fontRequest())).status).toBe(404);
  expect(scans).toBe(3);
  await copy(OPTIONAL_FONT_FILES[1]!);
  apps.push(previous);
  await store.preserve();
  expect((await store.font(fontRequest())).status).toBe(200);
  expect(requests).toEqual([]);
}, 30_000);

it("does not remember an unreadable or incomplete local font group as absent", async () => {
  const root = join(temp, "incomplete");
  const dest = join(root, proof.assets.find(asset => asset.id === OPTIONAL_FONT_ID)!.archive.sha256, "fonts");
  await mkdir(dest, { recursive: true });
  const store = create("incomplete");
  expect((await store.font(fontRequest())).status).toBe(404);
  for (const file of OPTIONAL_FONT_FILES) await cp(join(app, "src/renderer/src/assets/fonts/latin", file), join(dest, file));
  expect((await store.font(fontRequest())).status).toBe(200);
});

it("copies legacy icons and hashed Latin faces without networking, retaining old releases on a partial write", async () => {
  requests.length = 0;
  const previous = join(temp, "previous");
  const fonts = join(previous, "out/renderer/assets");
  await mkdir(fonts, { recursive: true });
  await cp(join(app, "resources/app-icons/ink"), join(previous, "resources/app-icons/ink"), { recursive: true });
  const copyFace = async (name: string) => cp(join(app, "src/renderer/src/assets/fonts/latin", name), join(fonts, name.replace(".woff2", "-test.woff2")));
  await copyFace(OPTIONAL_FONT_FILES[0]!);
  const store = create("upgrade", [previous]);
  await expect(store.preserve()).rejects.toThrow(/old releases retained/);
  expect(await readdir(fonts)).toHaveLength(1);
  expect(store.resources("ink")).toBeTruthy();
  await copyFace(OPTIONAL_FONT_FILES[1]!);
  await store.preserve();
  const saved = store.resources(OPTIONAL_FONT_ID)!;
  expect(saved).toBeTruthy();
  await rm(previous, { recursive: true });
  const restarted = create("upgrade");
  await restarted.preserve();
  expect(restarted.resources(OPTIONAL_FONT_ID)).toBe(saved);
  expect(restarted.resources("ink")).toBe(store.resources("ink"));
  expect(requests).toEqual([]);
}, 30_000);

it.runIf(process.env.CUTEX_TEST_PREVIOUS_RENDERER)("keeps every packaged icon and font byte offline after a restart", async () => {
  requests.length = 0;
  const renderer = process.env.CUTEX_TEST_PREVIOUS_RENDERER!;
  const previous = join(renderer, "../..");
  const upgrading = create("packaged", [previous]);
  await Promise.all([upgrading.preserve(), upgrading.ensure("ink")]);
  const restarted = create("packaged");
  await restarted.preserve();
  const fonts = await readdir(join(renderer, "assets"));
  let count = 0;
  let size = 0;
  for (const asset of proof.assets) {
    const root = restarted.resources(asset.id);
    expect(root).toBeTruthy();
    const font = asset.id === OPTIONAL_FONT_ID;
    for (const file of asset.files) {
      const input = font
        ? join(renderer, "assets", fonts.find(name => name.startsWith(file.path.slice(0, -6) + "-") && name.endsWith(".woff2"))!)
        : join(previous, "resources", appIconDir(asset.id), file.path);
      const output = join(root!, font ? "fonts" : appIconDir(asset.id), file.path);
      const bytes = await readFile(input);
      expect(bytes.equals(await readFile(output)), input).toBe(true);
      size += bytes.length;
      count++;
    }
  }
  expect(requests).toEqual([]);
  console.info("Offline appearance upgrade", JSON.stringify({ groups: proof.assets.length, count, size, requests }));
}, 60_000);

it("only describes fixed image and font packages, never an executable module", () => {
  expect(proof.assets).toHaveLength(17);
  for (const asset of proof.assets) {
    expect(asset.files.map(file => file.path)).toEqual(appearanceFiles.get(asset.id));
    expect(asset.files.every(file => /\.(png|ico|woff2)$/.test(file.path))).toBe(true);
  }
});

it("removes only generated staging directories after an interrupted appearance install", async () => {
  const root = join(temp, "interrupted");
  const id = "e5d05eea-76da-477b-bc65-1b0da0187caf";
  for (const name of [`.install-${id}`, `.prior-${id}`, `.legacy-${id}`, ".install-mine"]) {
    await mkdir(join(root, name), { recursive: true });
    await writeFile(join(root, name, "partial"), "data");
  }
  await create("interrupted").preserve();
  expect((await readdir(root)).sort()).toEqual([".install-mine", `.legacy-${id}`]);
});
