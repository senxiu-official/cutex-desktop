// P2-3: missing release assets must not trigger a silent switch to the old repository.
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MODULE_API_VERSION } from "@cutex-desktop/plugin-sdk";
import { FontPackStore } from "../src/main/fontPack";
import { KnownIssuesSource } from "../src/main/knownIssues";
import { ModulePackService, modulePackSource } from "../src/main/modulePacks";
import { PortraitCollectionStore, portraitCollectionSource } from "../src/main/portraitCollections";
import { PROJECT_RELEASE_PAGE } from "../src/shared/project";
import { BUNDLED_KNOWN_ISSUES, knownIssuesView } from "../src/renderer/src/modules/about/knownIssues";
import { signMinisig } from "../scripts/module-packs/minisign.mjs";
import { writeTarGz } from "../scripts/module-packs/tar.mjs";
import { missingAssetServer } from "./missingAssetServer";

vi.mock("../src/renderer/src/bridge", () => ({ bridge: {} }));

const download = "https://github.com/senxiu-official/tethys-une/releases/download";
const raw = "https://raw.githubusercontent.com/senxiu-official/tethys-une/release/docs/known-issues.json";
const fonts = `${download}/fonts-zh-1/cutex-fonts-zh-1.tar`;
const modules = `${download}/modules-release/modules.json`;
const portraits = `${download}/portrait-collections/portraits.json`;

let root: string;
let net: Awaited<ReturnType<typeof missingAssetServer>>;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "missing-desktop-assets-"));
  net = await missingAssetServer();
});
afterEach(async () => {
  await net?.close();
  rmSync(root, { recursive: true, force: true });
});

it("reports a missing font tar as a network failure and installs no faces", async () => {
  const store = new FontPackStore(join(root, "fonts"));
  const before = await store.state();
  expect(before.families.length).toBeGreaterThan(0);
  expect(net.calls).toEqual([]);
  const result = await store.downloadAndInstall({ transport: net.transport });
  expect(result.download).toMatchObject({ phase: "failed", error: "network", received: 0 });
  expect(result.families).toEqual(before.families);
  expect(net.calls).toEqual([fonts]);
  expect(net.statuses.get(fonts)).toBe(404);
});

it("keeps a manually imported font readable across a failed download and restart", async () => {
  const file = "fixture-400.woff2";
  const bytes = Buffer.from("synthetic-font-fixture");
  const open = () => new FontPackStore(join(root, "fonts"), [{
    id: "fixture", family: "Fixture", script: "cjk", delivery: "pack",
    faces: [{ weight: "400", style: "normal", file, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }],
  }]);
  writeFileSync(join(root, file), bytes);
  const store = open();
  expect((await store.importFrom(root)).imported).toEqual([file]);
  expect(await store.downloadAndInstall({ transport: net.transport })).toMatchObject({
    download: { error: "network", phase: "failed" }, families: [{ installed: 1 }],
  });
  expect(await open().read(`cutex-font://pack/${file}`)).toEqual(bytes);
  expect(net.calls).toEqual([fonts]);
});

it("uses built-in issues on a cold 404 and the last good same-source list on a warm 404", async () => {
  const make = () => new KnownIssuesSource({ transport: net.transport, cacheFile: join(root, "issues.json") });
  const cold = await make().get();
  expect(cold).toEqual({ source: "none", error: "HTTP 404" });
  expect(knownIssuesView(cold)).toEqual({ source: "builtin", issues: BUNDLED_KNOWN_ISSUES.issues });
  expect(BUNDLED_KNOWN_ISSUES.issues.length).toBeGreaterThan(0);
  const issues = [{ ...BUNDLED_KNOWN_ISSUES.issues[0]!, id: "verified-feed-copy" }];
  net.published.set(raw, JSON.stringify({ schema: 1, issues }));
  expect(await make().get()).toMatchObject({ source: "github", doc: { issues } });
  net.published.clear();
  const warm = await make().get(true);
  expect(warm).toMatchObject({ source: "github", stale: true, error: "HTTP 404" });
  expect(knownIssuesView(warm)).toMatchObject({ source: "github", stale: true, issues });
  expect(net.calls).toEqual([raw, raw, raw]);
});

it.each(["index", "signature"])("keeps the optional module catalogue unavailable when its %s is missing", async missing => {
  const source = modulePackSource({ releasePage: PROJECT_RELEASE_PAGE, packaged: true, env: {} });
  const service = new ModulePackService({ root, source, transport: net.transport, appModuleApi: MODULE_API_VERSION });
  const signature = modules + ".minisig";
  if (missing === "signature") net.published.set(modules, "{}");
  expect((await service.view()).installed).toEqual([]);
  expect(net.calls).toEqual([]);
  const check = await service.check();
  expect(check).toMatchObject({ index: null, check: { kind: "noRelease" }, checking: false });
  const install = await service.install({ id: "lab-notes" });
  expect(install).toMatchObject({ installed: [], lastError: { code: "no_index" }, operation: null });
  const expected = missing === "index" ? [modules] : [modules, signature];
  expect(net.calls).toEqual([...expected, ...expected]);
  expect(net.statuses.get(missing === "index" ? modules : signature)).toBe(404);
});

it.each(["index", "signature"])("does not download a portrait archive when the %s is missing", async missing => {
  const source = portraitCollectionSource(null, true);
  const store = new PortraitCollectionStore({ root, source, transport: net.transport });
  const signature = portraits + ".minisig";
  // The two reads are parallel. Return a body for just the companion of the missing file.
  net.published.set(missing === "index" ? signature : portraits, "fixture");
  expect(await store.request({ op: "state" })).toMatchObject({ checked: false, themes: [], error: null });
  expect(net.calls).toEqual([]);
  const view = await store.request({ op: "install", theme: "great-ming" });
  expect(view).toMatchObject({ checked: false, themes: [], operation: null, error: { theme: "great-ming", code: "index_unavailable" } });
  expect(net.calls).toEqual([portraits, signature]);
  expect(net.statuses.get(missing === "index" ? portraits : signature)).toBe(404);
});

// The index is always served from the new repo. Test both a historical signed archive URL and a
// new one. Only the unpackaged fixture path accepts the repository's public test key.
function signedArchive(repo: string, index: string, name: string, files: { path: string; data: Buffer }[], makeIndex: (
  archive: { url: string; size: number; sha256: string }, entries: { path: string; size: number; sha256: string }[],
) => unknown) {
  const metadata = (data: Buffer) => ({ size: data.length, sha256: createHash("sha256").update(data).digest("hex") });
  const archive = writeTarGz(files) as Buffer;
  const current = new URL(name, index).href;
  const legacy = current.replace("/tethys-une/", "/cutex-desktop/");
  const original = repo === "cutex-desktop" ? legacy : current;
  const mirror = original === legacy ? current : legacy;
  const body = JSON.stringify(makeIndex({ url: original, ...metadata(archive) }, files.map(({ path, data }) => ({ path, ...metadata(data) }))));
  net.published.set(index, body);
  net.published.set(index + ".minisig", signMinisig(Buffer.from(body), index.split("/").at(-1)!));
  // Even a byte-identical copy at the other path must not turn a 404 at the signed URL into success.
  net.published.set(mirror, archive);
  return { original, archive, rewriteUrl: () => net.published.set(index, body.replace(original, mirror)) };
}

it.each(["cutex-desktop", "tethys-une"])("uses only the signed module URL on %s, retains the installation and rejects a URL edit", async repo => {
  const id = "lab-notes", version = "1.0.0", name = `${id}-${version}.tar.gz`;
  const fixture = signedArchive(repo, modules, name, [{ path: "index.js", data: Buffer.from("export const moduleApi = '^1.16';") }],
    (archive, files) => ({
      schema: 1, serial: 1, generatedAt: "2026-12-29T00:00:00Z",
      packs: [{ id, version, moduleApi: "^1.16", entry: "index.js", styles: [], host: {}, files, archive: { name, ...archive } }],
    }));
  const service = (packaged = false) => new ModulePackService({
    root, source: modulePackSource({ releasePage: PROJECT_RELEASE_PAGE, packaged, env: {} }),
    transport: net.transport, appModuleApi: MODULE_API_VERSION,
  });
  const pair = [modules, modules + ".minisig"];
  expect((await service(true).check()).check?.kind).toBe("invalid");
  const store = service();
  const missing = await store.install({ id });
  expect(missing).toMatchObject({ installed: [], lastError: { code: "download_failed" } });
  expect(net.calls).toEqual([...pair, ...pair, fixture.original]);
  expect(net.statuses.get(fixture.original)).toBe(404);
  net.published.set(fixture.original, fixture.archive);
  expect((await store.install({ id })).installed).toMatchObject([{ id, version }]);
  fixture.rewriteUrl();
  expect((await service().check()).check).toMatchObject({ kind: "invalid", error: expect.stringMatching(/signature/) });
  net.published.clear();
  const cached = await store.check();
  expect(cached).toMatchObject({ check: { kind: "noRelease" }, index: { serial: 1 }, installed: [{ id, version }] });
  expect(await service().check()).toMatchObject({ check: { kind: "noRelease" }, index: null, installed: [{ id, version }] });
  expect(net.calls).toEqual([...pair, ...pair, fixture.original, fixture.original, ...pair, modules, modules]);
});

it.each(["cutex-desktop", "tethys-une"])("uses only the signed portrait URL on %s, retains the installation and rejects a URL edit", async repo => {
  const theme = "great-ming", version = 1, name = `${theme}-${version}.tar.gz`;
  const avatarPath = `avatars/${theme}/gpt.png`;
  const fixture = signedArchive(repo, portraits, name, [
    { path: "manifest.json", data: Buffer.from(JSON.stringify({ schemaVersion: 1, entries: [{ theme, avatarPath }] })) },
    { path: avatarPath, data: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64") },
  ], (archive, files) => ({
    schema: 1, sequence: 1, collections: [{ theme, version, files, archive: { path: name, ...archive } }],
  }));
  const service = (packaged = false) => new PortraitCollectionStore({
    root, source: portraitCollectionSource(PROJECT_RELEASE_PAGE, packaged), transport: net.transport,
  });
  const pair = [portraits, portraits + ".minisig"];
  expect((await service(true).request({ op: "check" })).error?.code).toBe("signature_invalid");
  const store = service();
  expect(await store.request({ op: "install", theme })).toMatchObject({
    error: { code: "download_failed" }, themes: [{ theme, available: version, installed: null }],
  });
  expect(net.calls).toEqual([...pair, ...pair, fixture.original]);
  expect(net.statuses.get(fixture.original)).toBe(404);
  net.published.set(fixture.original, fixture.archive);
  expect((await store.request({ op: "retry" })).themes).toMatchObject([{ theme, installed: version }]);
  fixture.rewriteUrl();
  expect((await store.request({ op: "check" })).error?.code).toBe("signature_invalid");
  net.published.clear();
  const restarted = service();
  expect(await restarted.request({ op: "check" })).toMatchObject({
    error: { code: "index_unavailable" }, checked: true, themes: [{ theme, available: version, installed: version }],
  });
  expect(restarted.packs()[0]?.themes[0]?.id).toBe(theme);
  expect(net.calls).toEqual([...pair, ...pair, fixture.original, fixture.original, ...pair, ...pair]);
});
