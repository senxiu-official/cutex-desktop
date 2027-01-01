// Signed module packs, main side (docs/desktop-modules.md §23.4–§23.5): index signature, strict parsing,
// download + hash + tar checks, atomic store, start-up re-verification, downgrade refusal, the protocol.
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModulePackService, modulePackRequestAllowed, modulePackSource, readTar } from "../src/main/modulePacks";
import { PROJECT_REPO_URL } from "../src/shared/project";
import { parsePublicKey, RELEASE_PUBLIC_KEYS } from "../src/main/minisign";
import type { Transport } from "../src/main/updateTransport";
import { MODULE_PACK_TEST_PUBLIC_KEY, parseModulePacksRequest, type ModuleIndexPack, type ModulePacksView } from "../src/shared/modulePacks";
import { publicKeyLine, signMinisig, testKey, type SigningKey } from "../scripts/module-packs/minisign.mjs";
import { gzipFixed, writeTar, writeTarGz } from "../scripts/module-packs/tar.mjs";

vi.mock("node:fs", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, statfsSync: vi.fn(actual.statfsSync) };
});

const beforeDisk = vi.hoisted(() => vi.fn<(operation: string, path: string) => void | Promise<void>>());
vi.mock("node:fs/promises", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  const observe = (op: "readdir" | "lstat" | "readFile") => vi.fn(async (...args: unknown[]) => {
    await beforeDisk(op, String(args[0]));
    return Reflect.apply(actual[op], actual, args);
  });
  return { ...actual, readdir: observe("readdir"), readFile: observe("readFile"), lstat: observe("lstat"), rm: vi.fn(actual.rm) };
});

const BASE = "https://github.com/senxiu-official/cutex-desktop/releases/download/modules-release";
const sha = (d: Uint8Array) => createHash("sha256").update(d).digest("hex");

function otherKey(): SigningKey {
  return { privateKey: generateKeyPairSync("ed25519").privateKey, keyId: randomBytes(8) };
}

interface Built {
  entry: ModuleIndexPack;
  archive: Buffer;
}

function buildPack(id: string, version: string, opts: { moduleApi?: string; files?: Record<string, string>; archiveFiles?: Record<string, string> } = {}): Built {
  const files = opts.files ?? { "index.js": `export const moduleApi = "^1.16"; export const module = { id: "${id}", titleKey: "${id}.title" };`, "pack.json": JSON.stringify({ id, version }) };
  const archive = writeTarGz(Object.entries(opts.archiveFiles ?? files).map(([path, data]) => ({ path, data })));
  const entry: ModuleIndexPack = {
    id,
    version,
    moduleApi: opts.moduleApi ?? "^1.16",
    title: { en: "Pack", "zh-CN": "包" },
    entry: "index.js",
    styles: [],
    host: { react: ["useState"] },
    files: Object.entries(files).map(([path, data]) => ({ path, size: Buffer.byteLength(data), sha256: sha(Buffer.from(data)) })),
    archive: { name: `${id}-${version}.tar.gz`, url: `${BASE}/${id}-${version}.tar.gz`, size: archive.length, sha256: sha(archive) },
  };
  return { entry, archive };
}

function indexBytes(packs: Built[], serial = 100): Buffer {
  return Buffer.from(JSON.stringify({ schema: 1, serial, generatedAt: "2026-10-18T00:00:00Z", packs: packs.map((p) => p.entry) }, null, 2));
}

/** A fake GitHub: url → bytes (404 otherwise); counts requests. */
function fakeNet(files: Map<string, Buffer | string>): Transport & { hits: string[] } {
  const hits: string[] = [];
  const t = (async (url: string): ReturnType<Transport> => {
    hits.push(url);
    const body = files.get(url);
    if (body === undefined) return { status: 404, header: () => null, body: (async function* () {})(), cancel: () => {} };
    const bytes = Buffer.from(body);
    return {
      status: 200,
      header: (n: string) => (n === "content-length" ? String(bytes.length) : null),
      body: (async function* () {
        yield bytes;
      })(),
      cancel: () => {},
    };
  }) as unknown as Transport & { hits: string[] };
  t.hits = hits;
  return t;
}

let root: string;
const keys = [parsePublicKey(MODULE_PACK_TEST_PUBLIC_KEY)];
const source = { indexUrl: `${BASE}/modules.json`, signatureUrl: `${BASE}/modules.json.minisig`, extraOrigins: [], keys, testKey: true };

function publish(packs: Built[], opts: { serial?: number; key?: SigningKey; sigName?: string; tamperIndex?: boolean } = {}): Map<string, Buffer | string> {
  let bytes = indexBytes(packs, opts.serial);
  const sig = signMinisig(bytes, opts.sigName ?? "modules.json", opts.key ?? testKey());
  if (opts.tamperIndex) bytes = Buffer.from(bytes.toString().replace('"serial"', '"serial" '));
  const m = new Map<string, Buffer | string>([
    [`${BASE}/modules.json`, bytes],
    [`${BASE}/modules.json.minisig`, sig],
  ]);
  for (const p of packs) m.set(p.entry.archive.url, p.archive);
  return m;
}

function service(net: Transport, appModuleApi = "1.16") {
  return new ModulePackService({ root, source, transport: net, appModuleApi });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cutex-module-packs-"));
});
afterEach(() => {
  beforeDisk.mockReset();
  rmSync(root, { recursive: true, force: true });
});

describe("keys and source", () => {
  it("the embedded test key is the one derived from the public seed", () => {
    expect(publicKeyLine(testKey())).toBe(MODULE_PACK_TEST_PUBLIC_KEY);
    expect(RELEASE_PUBLIC_KEYS).not.toContain(MODULE_PACK_TEST_PUBLIC_KEY);
  });

  it("a packaged app trusts only the release keys and GitHub; an unpackaged one also the test key and a loopback index", () => {
    const env = { CUTEX_DESKTOP_MODULES_INDEX: "http://127.0.0.1:4567/x/modules.json" };
    const packaged = modulePackSource({ releasePage: "https://github.com/someone/fork/releases", packaged: true, env });
    expect(packaged.testKey).toBe(false);
    expect(packaged.keys.map((k) => k.id)).toEqual(["00A0BD016183F447", "D12869DA9D6F784E"]);
    expect(packaged.indexUrl).toBe("https://github.com/someone/fork/releases/download/modules-release/modules.json");
    expect(packaged.extraOrigins).toEqual([]);
    const dev = modulePackSource({ releasePage: null, packaged: false, env });
    expect(dev.testKey).toBe(true);
    expect(dev.keys.map((k) => k.id)).toContain(parsePublicKey(MODULE_PACK_TEST_PUBLIC_KEY).id);
    expect(dev.indexUrl).toBe("http://127.0.0.1:4567/x/modules.json");
    expect(dev.signatureUrl).toBe("http://127.0.0.1:4567/x/modules.json.minisig");
    expect(dev.extraOrigins).toEqual(["http://127.0.0.1:4567"]);
    expect(modulePackSource({ releasePage: null, packaged: false, env: { CUTEX_DESKTOP_MODULES_INDEX: "http://evil.example/modules.json" } }).indexUrl).toBe(`${PROJECT_REPO_URL}/releases/download/modules-release/modules.json`);
  });

  it("uses the shared default repo and preserves an explicit old source and the dev-only override", () => {
    const current = `${PROJECT_REPO_URL}/releases/download/modules-release/modules.json`;
    const legacy = "https://github.com/senxiu-official/cutex-desktop/releases";
    const env = {
      CUTEX_DESKTOP_MODULES_INDEX: "http://127.0.0.1:4567/x/modules.json",
      TETHYS_UNE_DESKTOP_MODULES_INDEX: "http://127.0.0.1:4568/x/modules.json",
    };
    expect(modulePackSource({ releasePage: null, packaged: true, env }).indexUrl).toBe(current);
    expect(modulePackSource({ releasePage: legacy, packaged: true, env }).indexUrl).toBe(`${BASE}/modules.json`);
    expect(modulePackSource({ releasePage: null, packaged: false, env }).indexUrl).toBe(env.TETHYS_UNE_DESKTOP_MODULES_INDEX);
    for (const value of ["", "https://example.test/modules.json"]) {
      const disabled = { ...env, TETHYS_UNE_DESKTOP_MODULES_INDEX: value };
      expect(modulePackSource({ releasePage: null, packaged: false, env: disabled }).indexUrl).toBe(current);
    }
  });
});

describe("offline first-party setup", () => {
  function fixture() {
    const dir = join(root, ".offline");
    mkdirSync(dir);
    const pack = buildPack("desk-pet", "1.2.3");
    const write = (options: Parameters<typeof publish>[1] = {}) => {
      for (const [url, bytes] of publish([pack], options)) writeFileSync(join(dir, url.slice(url.lastIndexOf("/") + 1)), bytes);
    };
    write();
    const net = fakeNet(new Map());
    const open = () => new ModulePackService({ root, source, transport: net, appModuleApi: "1.16", pickOffline: async () => dir });
    const request = { id: pack.entry.id, version: pack.entry.version, offline: true, serial: 100 };
    return { dir, pack, write, net, open, request };
  }

  it("imports only a missing item at the quoted serial and undoes only that installation after restart", async () => {
    const { dir, net, open, request, pack } = fixture();
    const store = open();
    const quote = await store.checkOffline();
    expect(quote.checking).toBe(false);
    expect(quote.index).toMatchObject({ offline: true, serial: 100, packs: [{ id: request.id, size: pack.archive.length }] });
    expect(JSON.stringify(quote)).not.toContain(".offline");
    expect(() => store.installMissing({ ...request, offline: false })).toThrow(/selection changed/);
    expect(() => store.installMissing({ ...request, serial: 90 })).toThrow(/selection changed/);
    mkdirSync(join(root, request.id));
    const installed = await store.installMissing(request);
    const installId = installed.installed[0]!.installId!;
    expect(installId).toMatch(/^[a-f0-9]{32}$/);
    expect(() => store.installMissing(request)).toThrow(/selection changed/);
    const reopened = open();
    expect((await reopened.view()).installed[0]?.installId).toBe(installId);
    await reopened.checkOffline();
    const replacement = (await reopened.install({ id: request.id })).installed[0]!;
    expect(replacement.installId).not.toBe(installId);
    expect(() => reopened.undoInstall({ id: request.id, installId })).toThrow(/selection changed/);
    expect((await reopened.undoInstall({ id: request.id, installId: replacement.installId! })).installed).toEqual([]);
    expect(existsSync(join(dir, pack.entry.archive.name))).toBe(true);
    expect(net.hits).toEqual([]);
  });

  it("does not treat a deferred ID as missing even if its folder has become invisible", async () => {
    const { open, request } = fixture();
    const original = open();
    await original.checkOffline();
    await original.installMissing(request);
    const dir = join(root, request.id);
    beforeDisk.mockImplementation((op, path) => {
      if (op === "lstat" && path === dir) throw Object.assign(Error("locked"), { code: "EPERM" });
    });
    const store = open();
    expect((await store.checkOffline()).installed).toEqual([]);
    rmSync(dir, { recursive: true });
    expect(() => store.installMissing(request)).toThrow(/selection changed/);
    await expect(store.install({ id: request.id })).rejects.toThrow(/busy/);
    expect(existsSync(dir)).toBe(false);
    store.dispose();
  });

  it("treats cancellation as a no-op and does not replace a nonempty directory", async () => {
    const { net, open, request } = fixture();
    const canceled = new ModulePackService({ root, source, transport: net, appModuleApi: "1.16", pickOffline: async () => null });
    expect(await canceled.checkOffline()).toMatchObject({ checking: false, check: null, index: null });
    const store = open();
    await store.checkOffline();
    mkdirSync(join(root, request.id));
    const marker = join(root, request.id, "existing");
    writeFileSync(marker, "keep");
    expect(() => store.installMissing(request)).toThrow(/selection changed/);
    expect(existsSync(marker)).toBe(true);
    expect(net.hits).toEqual([]);
  });

  it.each([false, true])("logs a failed space probe but still verifies and installs (offline=%s)", async offline => {
    const { dir, pack, request } = fixture();
    const net = fakeNet(offline ? new Map() : publish([pack]));
    const log = vi.fn();
    const store = new ModulePackService({ root, source, transport: net, appModuleApi: "1.16", pickOffline: async () => dir, log });
    if (offline) await store.checkOffline();
    else await store.check();
    vi.mocked(statfsSync).mockImplementationOnce(() => { throw Error("filesystem does not report space"); });
    const result = await store.installMissing({ ...request, offline });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("free space check skipped"));
    expect(result.installed[0]?.id).toBe(request.id);
    expect(result.lastError).toBeNull();
    if (offline) expect(net.hits).toEqual([]);
  });

  it("does not bypass a confirmed lack of disk space", async () => {
    const { open, request } = fixture();
    const store = open();
    await store.checkOffline();
    vi.mocked(statfsSync).mockReturnValueOnce({ ...statfsSync(root), bavail: 0 });
    const result = await store.installMissing(request);
    expect(result.lastError?.code).toBe("disk_full");
    expect(result.installed).toEqual([]);
  });

  it("explains an older online or offline catalog while keeping the last verified catalog usable", async () => {
    const { dir, pack, request, write } = fixture();
    write({ serial: 200 });
    const store = new ModulePackService({ root, source, transport: fakeNet(publish([pack])), appModuleApi: "1.16", pickOffline: async () => dir });
    await store.checkOffline();
    expect((await store.check()).check?.olderIndex).toEqual({ offered: 100, minimum: 200 });
    write({ serial: 199 });
    expect((await store.checkOffline()).check?.olderIndex).toEqual({ offered: 199, minimum: 200 });
    expect((await store.view()).index).toMatchObject({ offline: true, serial: 200 });
    expect((await store.installMissing({ ...request, serial: 200 })).installed[0]?.id).toBe(request.id);
  });

  it("does not trust paths from the renderer or a modified archive, wrong key, missing pack or rolled-back index", async () => {
    const { dir, net, open, request, pack, write } = fixture();
    expect(() => parseModulePacksRequest({ op: "checkOffline", dir })).toThrow();
    expect(() => parseModulePacksRequest({ op: "installMissing", ...request, path: dir })).toThrow();
    expect(() => parseModulePacksRequest({ op: "undoInstall", id: request.id, installId: "" })).toThrow();
    const store = open();
    await store.checkOffline();
    const file = join(dir, pack.entry.archive.name);
    writeFileSync(file, Buffer.alloc(pack.archive.length));
    expect((await store.installMissing(request)).lastError?.code).toBe("verify_failed");
    rmSync(file);
    expect((await open().checkOffline()).check?.kind).toBe("invalid");
    write({ key: otherKey() });
    expect((await open().checkOffline()).check?.kind).toBe("invalid");
    write({ serial: 99 });
    expect((await open().checkOffline()).check?.kind).toBe("invalid");
    expect((await open().view()).installed).toEqual([]);
    expect(net.hits).toEqual([]);
  });
});

describe("check, install, serve", () => {
  it("installs the newest compatible version, serves its files, and verifies again after a restart", async () => {
    const v1 = buildPack("lab-notes", "1.0.0");
    const v2 = buildPack("lab-notes", "1.1.0");
    const v3 = buildPack("lab-notes", "2.0.0", { moduleApi: "^2.0" });
    const net = fakeNet(publish([v1, v2, v3]));
    const s = service(net);
    const checked = await s.check();
    expect(checked.check).toBeNull();
    expect(checked.index?.packs.map((p) => [p.version, p.compat])).toEqual([["1.0.0", "ok"], ["1.1.0", "ok"], ["2.0.0", "needsNewerApp"]]);
    const view = await s.install({ id: "lab-notes" });
    expect(view.lastError).toBeNull();
    expect(view.installed).toMatchObject([{ id: "lab-notes", version: "1.1.0", compat: "ok", entry: "cutex-module://pack/lab-notes/1.1.0/index.js" }]);
    expect(readdirSync(root).sort()).toEqual(["lab-notes", "state.json"]);
    expect(readdirSync(join(root, "lab-notes", "1.1.0")).sort()).toEqual([".signed", "index.js", "pack.json"]);
    const res = s.respond(new Request("cutex-module://pack/lab-notes/1.1.0/index.js"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/javascript/);
    expect(await res.text()).toContain('id: "lab-notes"');

    const again = service(fakeNet(new Map()));
    expect((await again.view()).installed.map((p) => p.version)).toEqual(["1.1.0"]);
    expect(again.respond(new Request("cutex-module://pack/lab-notes/1.1.0/index.js")).status).toBe(200);
    // A newer app past the pack's range: still installed, reported as needing a newer module.
    expect((await service(fakeNet(new Map()), "2.0").view()).installed[0]?.compat).toBe("needsNewerModule");
  });

  it("serves nothing else", async () => {
    const s = service(fakeNet(publish([buildPack("lab-notes", "1.0.0")])));
    await s.install({ id: "lab-notes" });
    for (const url of [
      "cutex-module://pack/lab-notes/1.0.0/pack.json",
      "cutex-module://pack/lab-notes/1.0.0/.signed/modules.json",
      "cutex-module://pack/lab-notes/1.0.0/missing.js",
      "cutex-module://pack/lab-notes/0.9.0/index.js",
      "cutex-module://pack/other/1.0.0/index.js",
      "cutex-module://evil/lab-notes/1.0.0/index.js",
      "cutex-module://pack/lab-notes/1.0.0/index.js?x=1",
      "cutex-module://pack/lab-notes/1.0.0/../../state.json",
    ]) {
      expect(s.respond(new Request(url)).status, url).toBe(404);
    }
    expect(s.respond(new Request("cutex-module://pack/lab-notes/1.0.0/index.js", { method: "POST", body: "x" })).status).toBe(404);
  });

  it("refuses a tampered archive file, an extra file and a missing file, leaving nothing behind", async () => {
    const good = buildPack("lab-notes", "1.0.0");
    const tampered = { ...good, archive: writeTarGz([{ path: "index.js", data: "evil()" }, { path: "pack.json", data: JSON.stringify({ id: "lab-notes", version: "1.0.0" }) }]) };
    tampered.entry = { ...good.entry, archive: { ...good.entry.archive, size: tampered.archive.length, sha256: sha(tampered.archive) } };
    const s = service(fakeNet(publish([tampered])));
    const view = await s.install({ id: "lab-notes" });
    expect(view.lastError).toMatchObject({ id: "lab-notes", code: "verify_failed" });
    expect(view.lastError?.message).toContain("index.js does not match the signed sha256");
    expect(view.installed).toEqual([]);
    expect(readdirSync(root).filter((n) => n !== "state.json")).toEqual([]);

    const extra = buildPack("lab-notes", "1.0.0", { archiveFiles: { "index.js": "a", "pack.json": "b", "extra.js": "c" }, files: { "index.js": "a", "pack.json": "b" } });
    expect((await service(fakeNet(publish([extra]))).install({ id: "lab-notes" })).lastError?.message).toContain("unlisted file extra.js");
    const missing = buildPack("lab-notes", "1.0.0", { archiveFiles: { "index.js": "a" }, files: { "index.js": "a", "pack.json": "b" } });
    expect((await service(fakeNet(publish([missing]))).install({ id: "lab-notes" })).lastError?.message).toContain("lacks pack.json");
  });

  it("refuses an archive whose bytes differ from the signed sha256", async () => {
    const p = buildPack("lab-notes", "1.0.0");
    const net = publish([p]);
    const evil = Buffer.from(p.archive);
    evil[evil.length - 1] = evil[evil.length - 1]! ^ 1;
    net.set(p.entry.archive.url, evil);
    expect((await service(fakeNet(net)).install({ id: "lab-notes" })).lastError).toMatchObject({ code: "verify_failed" });
  });
});

describe("the index", () => {
  it("refuses a bad signature, a wrong key, a signature for another file and a rolled-back serial", async () => {
    const p = buildPack("lab-notes", "1.0.0");
    const bad = await service(fakeNet(publish([p], { tamperIndex: true }))).check();
    expect(bad.check).toMatchObject({ kind: "invalid" });
    expect(bad.check?.error).toContain("signature does not verify");
    const wrong = await service(fakeNet(publish([p], { key: otherKey() }))).check();
    expect(wrong.check?.error).toContain("unknown key");
    const other = await service(fakeNet(publish([p], { sigName: "SHA256SUMS" }))).check();
    expect(other.check?.error).toContain("not modules.json");
    expect(bad.index).toBeNull();

    expect((await service(fakeNet(publish([p], { serial: 200 }))).check()).check).toBeNull();
    const older = await service(fakeNet(publish([p], { serial: 150 }))).check();
    expect(older.check?.error).toContain("older (serial 150) than one already seen (200)");
    // Installing with only a refused index: nothing happens.
    expect((await service(fakeNet(publish([p], { serial: 150 }))).install({ id: "lab-notes" })).lastError?.code).toBe("no_index");
  });

  it("reports a missing release as not published yet, and refuses archives off GitHub", async () => {
    expect((await service(fakeNet(new Map())).check()).check).toMatchObject({ kind: "noRelease" });
    const p = buildPack("lab-notes", "1.0.0");
    p.entry.archive.url = "https://evil.example/lab-notes-1.0.0.tar.gz";
    const view = await service(fakeNet(publish([p]))).check();
    expect(view.check?.error).toContain("archive url not allowed");
  });

  it("parses strictly", async () => {
    const p = buildPack("lab-notes", "1.0.0");
    for (const mutate of [
      (e: Record<string, unknown>) => (e.id = "external-x"),
      (e: Record<string, unknown>) => (e.version = "1.0"),
      (e: Record<string, unknown>) => (e.moduleApi = "whatever"),
      (e: Record<string, unknown>) => (e.entry = "missing.js"),
      (e: Record<string, unknown>) => (e.files = [{ path: "../x.js", size: 1, sha256: "0".repeat(64) }]),
      (e: Record<string, unknown>) => (e.files = [{ path: ".signed/x.js", size: 1, sha256: "0".repeat(64) }]),
      (e: Record<string, unknown>) => (e.host = { fs: ["readFileSync"] }),
      (e: Record<string, unknown>) => (e.extra = true),
    ]) {
      const entry = structuredClone(p.entry) as unknown as Record<string, unknown>;
      mutate(entry);
      const bytes = Buffer.from(JSON.stringify({ schema: 1, serial: 5, generatedAt: "x", packs: [entry] }));
      const net = new Map<string, Buffer | string>([[`${BASE}/modules.json`, bytes], [`${BASE}/modules.json.minisig`, signMinisig(bytes, "modules.json")]]);
      const view = await service(fakeNet(net)).check();
      expect(view.check?.kind, JSON.stringify(entry)).toBe("invalid");
    }
  });
});

describe("isolated startup retries", () => {
  const blocked = "lab-atlas";
  const healthy = "lab-notes";
  const request = (id: string) => new Request(`cutex-module://pack/${id}/1.0.0/index.js`);
  const failure = (code: string) => Object.assign(Error("locked"), { code });
  const reads = (op: string, path: string) => beforeDisk.mock.calls.filter(([method, name]) => op === method && path === name).length;
  let now: number;
  const open = (transport = fakeNet(new Map())) => new ModulePackService({
    root, source, transport, appModuleApi: "1.16", now: () => now,
    local: { defaultAllowed: false, reservedIds: [], prompts: {
      pickFile: async () => null, confirmAllow: async () => false, confirmInstall: async () => false,
    } },
  });
  beforeEach(async () => {
    now = 100_000;
    const store = open(fakeNet(publish([buildPack(blocked, "1.0.0"), buildPack(healthy, "1.0.0")])));
    for (const id of [blocked, healthy]) await store.install({ id });
    beforeDisk.mockClear();
  });

  describe("automatic deferred verification", () => {
    const views: ModulePacksView[] = [];
    const log = vi.fn();
    let store: ModulePackService;
    let confirm: () => Promise<boolean>;
    const advance = async (ms: number) => {
      now += ms;
      await vi.advanceTimersByTimeAsync(ms);
    };
    const denied = (id: string) => join(root, id, "1.0.0", "index.js");
    const deny = (code = "EACCES") => beforeDisk.mockImplementation((op, file) => {
      if (op === "readFile" && file === denied(blocked)) throw Object.assign(Error(`private detail: ${file}`), { code });
    });
    // Actual file IO completes on the event loop. Only the service clock is fake.
    const waitForDisk = async (done: () => boolean) => {
      const deadline = Date.now() + 3000;
      while (!done()) {
        if (Date.now() >= deadline) throw new Error("no verification result after the timer fired");
        await new Promise<void>(resolve => setImmediate(resolve));
      }
    };
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      views.length = 0;
      log.mockClear();
      confirm = async () => false;
      store = new ModulePackService({
        root, source, transport: fakeNet(new Map()), appModuleApi: "1.16", now: () => now, log,
        onChange: view => { views.push(view); },
        local: { defaultAllowed: false, reservedIds: [], prompts: {
          pickFile: async () => null, confirmAllow: () => confirm(), confirmInstall: async () => false,
        } },
      });
    });
    afterEach(() => {
      store.dispose();
      vi.useRealTimers();
    });

    it("pushes the initial skip and a verified recovery with no further IPC or resource requests", async () => {
      deny();
      await store.ready();
      expect(views).toHaveLength(1);
      expect(views[0]?.deferred).toEqual([{ id: blocked, retryAt: now + 3000, code: "EACCES" }]);
      expect(views[0]?.installed.map(p => p.id)).toEqual([healthy]);
      expect(views[0]?.broken).toEqual([]);
      expect(JSON.stringify([views, log.mock.calls])).not.toContain(root);
      expect(vi.getTimerCount()).toBe(1);
      beforeDisk.mockImplementation(() => {});
      await advance(2999);
      expect(reads("readFile", denied(blocked))).toBe(1);
      await advance(1);
      await waitForDisk(() => views.length > 1);
      expect(views[1]?.installed.map(p => p.id)).toEqual([blocked, healthy]);
      expect(views[1]?.deferred).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);
      expect(reads("readFile", denied(healthy))).toBe(1);
      expect(reads("readdir", root)).toBe(1);
    });

    it("arms the earliest deadline, retries only due IDs, and clears the final timer on removal", async () => {
      const order: string[] = [];
      beforeDisk.mockImplementation((op, file) => {
        if (op !== "readFile") return;
        const id = [healthy, blocked].find(id => file === denied(id));
        if (!id) return;
        if (order.length) now += 500;
        order.push(id);
        throw failure("EBUSY");
      });
      await store.ready();
      const [first, second] = order as [string, string];
      expect(views[0]?.deferred?.map(row => row.retryAt)).toEqual([103_000, 103_500]);
      beforeDisk.mockImplementation(() => {});
      await advance(2500);
      await waitForDisk(() => views.length > 1);
      expect(views[1]?.installed.map(p => p.id)).toEqual([first]);
      expect(reads("readFile", denied(second))).toBe(1);
      expect(vi.getTimerCount()).toBe(1);
      await store.remove({ id: second });
      expect(vi.getTimerCount()).toBe(0);
      await advance(6000);
      expect(reads("readFile", denied(second))).toBe(1);
    });

    it("backs off without repeated logging, hides unknown error codes, and rechecks hashes", async () => {
      deny("EPRIVATEDETAIL");
      await store.ready();
      expect(views[0]?.deferred).toEqual([{ id: blocked, retryAt: now + 3000 }]);
      for (let i = 0; i < 2; i++) {
        await advance(3000);
        await waitForDisk(() => vi.getTimerCount() === 1);
        expect(reads("readFile", denied(blocked))).toBe(i + 2);
      }
      expect(log).toHaveBeenCalledTimes(1);
      expect(JSON.stringify([views, log.mock.calls])).not.toMatch(/EPRIVATEDETAIL|private detail/);
      beforeDisk.mockImplementation(() => {});
      writeFileSync(denied(blocked), "tampered");
      await advance(3000);
      await waitForDisk(() => !!views.at(-1)?.broken.length);
      expect(views.at(-1)?.broken[0]?.error).toMatch(/signed hash/);
      expect(views.at(-1)?.deferred).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("does not spin while a local prompt is open and rearms on cancellation", async () => {
      deny();
      await store.ready();
      beforeDisk.mockImplementation(() => {});
      let cancel!: (answer: boolean) => void;
      confirm = () => new Promise(resolve => { cancel = resolve; });
      const prompt = store.allowLocal(true);
      await advance(15_000);
      expect(vi.getTimerCount()).toBe(0);
      expect(reads("readFile", denied(blocked))).toBe(1);
      cancel(false);
      await prompt;
      await advance(0);
      await waitForDisk(() => views.at(-1)?.installed.length === 2);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("shares a slow timer retry and discards its result on disposal", async () => {
      deny();
      await store.ready();
      let release!: () => void;
      const paused = new Promise<void>(resolve => { release = resolve; });
      beforeDisk.mockImplementation((op, path) => {
        if (op === "readFile" && path === denied(blocked)) return paused;
      });
      await advance(3000);
      await waitForDisk(() => reads("readFile", denied(blocked)) === 2);
      const pending = store.ready(blocked);
      await advance(10_000);
      expect(reads("readFile", denied(blocked))).toBe(2);
      store.dispose();
      release();
      await pending;
      expect(store.installedIds()).toEqual([healthy]);
      expect(views).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("cancels a pending timeout on disposal", async () => {
      deny();
      await store.ready();
      expect(vi.getTimerCount()).toBe(1);
      store.dispose();
      expect(vi.getTimerCount()).toBe(0);
      await advance(6000);
      expect(reads("readFile", denied(blocked))).toBe(1);
      expect(views).toHaveLength(1);
    });

    it("clears a deferred ID on directory removal during verification", async () => {
      deny();
      await store.ready();
      beforeDisk.mockImplementation((op, file) => {
        if (op === "readFile" && file === denied(blocked)) {
          rmSync(join(root, blocked), { recursive: true, force: true });
        }
      });
      await advance(3000);
      await waitForDisk(() => views.length > 1);
      expect(views[1]?.deferred).toBeUndefined();
      expect(views[1]?.broken).toEqual([]);
      expect(views[1]?.installed.map(p => p.id)).toEqual([healthy]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each(["ENOENT", "ENOTDIR"])("drops vanished pack directories (%s) but rejects missing files inside a pack", async code => {
      beforeDisk.mockImplementation((op, path) => {
        if (op === "readdir" && path === join(root, blocked)) throw failure(code);
        if (op === "readFile" && path === denied(healthy)) throw failure("ENOENT");
      });
      const view = await store.view();
      expect(view.deferred).toBeUndefined();
      expect(view.broken.map(row => row.id)).toEqual([healthy]);
      expect(view.installed).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it.each([
    ["lstat", "", "EPERM"],
    ["readdir", "", "EBUSY"],
    ["lstat", "1.0.0", "EPERM"],
    ["readdir", "1.0.0", "EBUSY"],
    ["readFile", "1.0.0/index.js", "EPERM"],
    ["readFile", "1.0.0/.signed/modules.json", "EBUSY"],
  ])("isolates %s %s %s, then shares one retry without rescanning healthy packs", async (op, path, code) => {
    const older = join(root, blocked, "0.9.0");
    mkdirSync(older);
    const target = join(root, blocked, path);
    let locked = true;
    beforeDisk.mockImplementation((method, file) => {
      if (locked && method === op && file === target) throw failure(code);
    });
    const s = open();
    const first = await s.view();
    expect(first.installed.map(p => p.id)).toEqual([healthy]);
    expect(first.broken).toEqual([]);
    expect(s.respond(request(blocked)).status).toBe(404);
    expect(s.respond(request(healthy)).status).toBe(200);
    expect(s.dataFile(healthy, "index.js")?.length).toBeGreaterThan(0);
    expect(s.dataFile(blocked, "index.js")).toBeNull();
    expect(existsSync(older)).toBe(true);
    expect(existsSync(join(root, blocked, "1.0.0", "index.js"))).toBe(true);
    locked = false;
    const views = await Promise.all([s.view(), s.view(), s.view()]);
    for (const view of views) expect(view.installed.map(p => p.id)).toEqual([blocked, healthy]);
    expect(s.respond(request(blocked)).status).toBe(200);
    expect(reads("readdir", root)).toBe(1);
    expect(reads("readFile", join(root, healthy, "1.0.0", "index.js"))).toBe(1);
    if (op === "lstat" && path === "") {
      // The empty older version lacks a manifest. Only this missing-file
      // check may re-stat the parent after the one shared retry.
      const manifest = join(older, ".signed", "modules.json");
      expect(beforeDisk.mock.calls.filter(([method, file]) =>
        (file === target && (method === "lstat" || method === "readdir")) ||
        (file === manifest && method === "lstat")
      )).toEqual([
        ["lstat", target], ["lstat", target], ["readdir", target],
        ["lstat", manifest], ["lstat", target],
      ]);
    } else {
      expect(reads(op, target)).toBe(2);
    }
    expect(existsSync(older)).toBe(false);
  });

  it("backs off repeated per-pack failure and still checks hashes on recovery", async () => {
    const target = join(root, blocked, "1.0.0", "index.js");
    let locked = true;
    beforeDisk.mockImplementation((op, file) => {
      if (locked && op === "readFile" && file === target) throw failure("EBUSY");
    });
    const s = open();
    for (let n = 0; n < 20; n++) expect((await s.view()).installed.map(p => p.id)).toEqual([healthy]);
    expect(reads("readFile", target)).toBe(2);
    now += 1000;
    await s.ready();
    expect(reads("readFile", target)).toBe(2);
    now += 3000;
    locked = false;
    writeFileSync(target, "changed");
    const recovered = await s.view();
    expect(recovered.broken).toMatchObject([{ id: blocked, error: expect.stringMatching(/signed hash/) }]);
    expect(s.respond(request(blocked)).status).toBe(404);
    expect(s.respond(request(healthy)).status).toBe(200);
    expect(reads("readFile", target)).toBe(3);
    expect(reads("readdir", root)).toBe(1);
  });

  it.each(["", "state.json", "local.json"])("backs off persistent root/state failure at %s and retries after the deadline", async name => {
    const target = join(root, name);
    let locked = true;
    beforeDisk.mockImplementation((op, path) => {
      if (locked && path === target && op === (name ? "readFile" : "readdir")) throw failure("EPERM");
    });
    const s = open();
    for (let n = 0; n < 10; n++) await expect(s.ready()).rejects.toThrow("locked");
    expect(reads("readdir", root)).toBe(2);
    expect(s.installedIds()).toEqual([]);
    locked = false;
    now += 4000;
    await Promise.all([s.ready(), s.ready()]);
    expect(reads("readdir", root)).toBe(3);
    expect(s.installedIds().sort()).toEqual([blocked, healthy]);
  });

  it("serializes removal with a late retry and never resurrects the removed version after reinstall", async () => {
    const target = join(root, blocked, "1.0.0", "index.js");
    let resume!: () => void, notify!: () => void;
    const waiting = new Promise<void>(resolve => { notify = resolve; });
    const pause = new Promise<void>(resolve => { resume = resolve; });
    let first = true;
    beforeDisk.mockImplementation((op, path) => {
      if (path !== target || op !== "readFile") return;
      if (first) { first = false; throw failure("EBUSY"); }
      notify();
      return pause;
    });
    const s = open(fakeNet(publish([buildPack(blocked, "2.0.0")])));
    await s.view();
    const rescan = s.view();
    await waiting;
    await s.ready(healthy);
    expect(s.respond(request(healthy)).status).toBe(200);
    const removing = s.remove({ id: blocked });
    expect(existsSync(target)).toBe(true);
    resume();
    await Promise.all([rescan, removing]);
    expect(s.respond(request(blocked)).status).toBe(404);
    expect(existsSync(target)).toBe(false);
    await s.install({ id: blocked });
    now += 5000;
    expect((await s.view()).installed.find(p => p.id === blocked)?.version).toBe("2.0.0");
    expect(reads("readFile", target)).toBe(2);
    expect(s.respond(request(blocked)).status).toBe(404);
  });

  it("cancels deferred work on explicit removal before reinstalling the same ID", async () => {
    const target = join(root, blocked, "1.0.0", "index.js");
    beforeDisk.mockImplementation((op, path) => {
      if (path === target && op === "readFile") throw failure("EPERM");
    });
    const s = open(fakeNet(publish([buildPack(blocked, "2.0.0")])));
    expect((await s.view()).installed.map(p => p.id)).toEqual([healthy]);
    await s.remove({ id: blocked });
    await s.install({ id: blocked });
    now += 5000;
    expect((await s.view()).installed.find(p => p.id === blocked)?.version).toBe("2.0.0");
    expect(reads("readdir", join(root, blocked))).toBe(1);
    expect(reads("readFile", target)).toBe(1);
    expect(s.respond(request(blocked)).status).toBe(404);
  });
});

describe("downgrades, removal, interrupted installs, tampering at rest", () => {
  it("refuses a downgrade unless the owner picked the older version", async () => {
    const v1 = buildPack("lab-notes", "1.0.0");
    const v2 = buildPack("lab-notes", "1.1.0");
    const s = service(fakeNet(publish([v1, v2])));
    await s.install({ id: "lab-notes" });
    const refused = await s.install({ id: "lab-notes", version: "1.0.0" });
    expect(refused.lastError).toMatchObject({ code: "downgrade_refused", retry: { version: "1.0.0" } });
    expect(refused.installed[0]?.version).toBe("1.1.0");
    const older = await s.install({ id: "lab-notes", version: "1.0.0", allowOlder: true });
    expect(older.lastError).toBeNull();
    expect(older.installed[0]?.version).toBe("1.0.0");
    expect(readdirSync(join(root, "lab-notes"))).toEqual(["1.0.0"]);
    // The owner's choice survives a restart.
    expect((await service(fakeNet(new Map())).view()).installed[0]?.version).toBe("1.0.0");
    // A version needing a newer app is refused even when picked explicitly.
    const v3 = buildPack("lab-notes", "3.0.0", { moduleApi: "^3.0" });
    expect((await service(fakeNet(publish([v1, v3], { serial: 101 }))).install({ id: "lab-notes", version: "3.0.0" })).lastError?.code).toBe("incompatible");
  });

  it("removes a pack and everything of it", async () => {
    const s = service(fakeNet(publish([buildPack("lab-notes", "1.0.0")])));
    await s.install({ id: "lab-notes" });
    const view = await s.remove({ id: "lab-notes" });
    expect(view.installed).toEqual([]);
    expect(existsSync(join(root, "lab-notes"))).toBe(false);
    expect(JSON.parse(readFileSync(join(root, "state.json"), "utf8")).active).toEqual({});
  });

  // Owner 2026-12-04 「把claude science删了」: a removed module's pack (RETIRED_MODULE_IDS) goes at start with its seed marker
  // and its state entry, and the index never offers or installs it.
  it("deletes a retired module's installed pack at start; never offers or installs one", async () => {
    mkdirSync(join(root, "claude-science", "1.0.0"), { recursive: true });
    writeFileSync(join(root, "claude-science", "1.0.0", "index.js"), "old()");
    writeFileSync(join(root, ".claude-science-seeded"), "1");
    writeFileSync(join(root, "state.json"), JSON.stringify({ v: 1, serial: 0, active: { "claude-science": "1.0.0" } }));
    const s = service(fakeNet(publish([buildPack("claude-science", "1.1.0"), buildPack("lab-notes", "1.0.0")])));
    const view = await s.view();
    expect(view.installed).toEqual([]);
    expect(view.broken).toEqual([]);
    expect(existsSync(join(root, "claude-science"))).toBe(false);
    expect(existsSync(join(root, ".claude-science-seeded"))).toBe(false);
    expect(JSON.parse(readFileSync(join(root, "state.json"), "utf8")).active).toEqual({});
    expect((await s.check()).index?.packs.map((p) => p.id)).toEqual(["lab-notes"]);
    expect((await s.install({ id: "claude-science" })).lastError).toMatchObject({ id: "claude-science", code: "not_in_index" });
    expect(existsSync(join(root, "claude-science"))).toBe(false);
  });

  it("shares the first scan with mutations, never serves a partial result and tolerates locked trash", async () => {
    await service(fakeNet(publish([buildPack("lab-notes", "1.0.0")]))).install({ id: "lab-notes" });
    mkdirSync(join(root, ".trash-old"));
    const s = service(fakeNet(new Map()));
    let unlock!: () => void;
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const block = new Promise<void>(resolve => { unlock = resolve; });
    vi.mocked(rm).mockImplementationOnce(async () => {
      entered();
      await block;
      throw Object.assign(new Error("locked"), { code: "EBUSY" });
    });
    vi.mocked(readdir).mockClear();
    const a = s.view(), b = s.view();
    const installing = s.seedBundled("nci");
    await started;
    expect(s.installedIds()).toEqual([]);
    expect(s.respond(new Request("cutex-module://pack/lab-notes/1.0.0/index.js")).status).toBe(404);
    expect(vi.mocked(readdir).mock.calls.filter(([path]) => path === root)).toHaveLength(1);
    unlock();
    for (const view of await Promise.all([a, b, installing])) expect(view.installed.map(p => p.id)).toEqual(["lab-notes"]);
    expect(s.respond(new Request("cutex-module://pack/lab-notes/1.0.0/index.js")).status).toBe(200);
    expect(s.installedIds()).toEqual(["lab-notes"]);
  });

  it("retries a failed initial read on the same instance without treating it as an empty install", async () => {
    await service(fakeNet(publish([buildPack("lab-notes", "1.0.0")]))).install({ id: "lab-notes" });
    const s = service(fakeNet(new Map()));
    vi.mocked(readdir).mockRejectedValueOnce(Object.assign(new Error("offline"), { code: "EACCES" }));
    const results = await Promise.allSettled([s.view(), s.remove({ id: "lab-notes" })]);
    expect(results.map(r => r.status)).toEqual(["rejected", "rejected"]);
    expect((await s.view()).installed.map(p => p.id)).toEqual(["lab-notes"]);
  });

  it("cleans up an interrupted install at start and keeps the installed version", async () => {
    await service(fakeNet(publish([buildPack("lab-notes", "1.0.0")]))).install({ id: "lab-notes" });
    // An install of 1.1.0 interrupted mid-unpack: its staging dir, a half download, and a version dir that never got its signed index.
    mkdirSync(join(root, ".staging-lab-notes-1.1.0-1-abcd"), { recursive: true });
    writeFileSync(join(root, ".staging-lab-notes-1.1.0-1-abcd", "index.js"), "half");
    writeFileSync(join(root, ".download-lab-notes-1.1.0-1-abcd"), "half");
    mkdirSync(join(root, "lab-notes", "1.1.0"));
    writeFileSync(join(root, "lab-notes", "1.1.0", "index.js"), "half");
    const s = service(fakeNet(new Map()));
    expect((await s.view()).installed.map((p) => p.version)).toEqual(["1.0.0"]);
    expect(readdirSync(root).sort()).toEqual(["lab-notes", "state.json"]);
    expect(readdirSync(join(root, "lab-notes"))).toEqual(["1.0.0"]);
  });

  it("reports a pack changed at rest as broken, and one changed while running as gone", async () => {
    await service(fakeNet(publish([buildPack("lab-notes", "1.0.0")]))).install({ id: "lab-notes" });
    const running = service(fakeNet(new Map()));
    expect((await running.view()).installed).toHaveLength(1);
    writeFileSync(join(root, "lab-notes", "1.0.0", "index.js"), "evil()");
    expect(running.respond(new Request("cutex-module://pack/lab-notes/1.0.0/index.js")).status).toBe(404);
    expect((await running.view()).installed).toEqual([]);
    expect((await running.view()).broken[0]?.error).toContain("changed after it was verified");

    const restarted = service(fakeNet(new Map()));
    expect((await restarted.view()).installed).toEqual([]);
    expect((await restarted.view()).broken[0]).toMatchObject({ id: "lab-notes", version: "1.0.0" });
    expect((await restarted.view()).broken[0]?.error).toContain("does not match its signed hash");
    // A swapped signed index (another key) is refused too.
    writeFileSync(join(root, "lab-notes", "1.0.0", ".signed", "modules.json.minisig"), signMinisig(readFileSync(join(root, "lab-notes", "1.0.0", ".signed", "modules.json")), "modules.json", otherKey()));
    expect((await service(fakeNet(new Map())).view()).broken[0]?.error).toContain("unknown key");
  });

  it("refuses a second operation while one runs", async () => {
    const s = service(fakeNet(publish([buildPack("lab-notes", "1.0.0")])));
    const first = s.install({ id: "lab-notes" });
    await expect(s.install({ id: "lab-notes" })).rejects.toThrow(/busy/);
    await expect(s.remove({ id: "lab-notes" })).rejects.toThrow(/busy/);
    expect((await first).installed).toHaveLength(1);
  });
});

describe("tar reader", () => {
  const entry = (path: string, data = "x") => writeTar([{ path, data }]);
  it("reads what the pack builder writes", () => {
    const files = readTar(writeTar([{ path: "b.js", data: "2" }, { path: "a/x.css", data: "1" }]));
    expect([...files.keys()]).toEqual(["a/x.css", "b.js"]);
  });
  it("refuses links, traversal, dot files, bad checksums, trailing data and truncation", () => {
    const link = entry("a.js");
    link[156] = 0x32; // symlink
    let sum = 0;
    link.fill(0x20, 148, 156);
    for (let i = 0; i < 512; i++) sum += link[i]!;
    link.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "latin1");
    expect(() => readTar(link)).toThrow(/regular files only/);
    expect(() => writeTar([{ path: "../x.js", data: "" }]) && readTar(writeTar([{ path: "../x.js", data: "" }]))).toThrow(/unsafe/);
    expect(() => readTar(entry(".hidden.js"))).toThrow(/unsafe/);
    const bad = entry("a.js");
    bad[0] = 0x62;
    expect(() => readTar(bad)).toThrow(/checksum/);
    expect(() => readTar(Buffer.concat([entry("a.js"), Buffer.from("junk")]))).toThrow(/after the end/);
    expect(() => readTar(entry("a.js").subarray(0, 600))).toThrow(/truncated/);
    expect(() => readTar(writeTar([{ path: "A.js", data: "" }, { path: "a.js", data: "" }]))).toThrow(/duplicate/);
  });
  it("gzip output is deterministic", () => {
    const files = [{ path: "index.js", data: "x" }];
    expect(gzipFixed(writeTar(files)).equals(writeTarGz(files))).toBe(true);
    expect(writeTarGz(files)[9]).toBe(0xff);
  });
});

describe("request guard (main's onBeforeRequest)", () => {
  it("lets only the app window's main frame load pack scripts and styles", () => {
    const mainFrame = { name: "main" };
    const main = { id: 7, mainFrame };
    const ok = { webContentsId: 7, frame: mainFrame, resourceType: "script" };
    expect(modulePackRequestAllowed(ok, main)).toBe(true);
    expect(modulePackRequestAllowed({ ...ok, resourceType: "stylesheet" }, main)).toBe(true);
    expect(modulePackRequestAllowed({ ...ok, frame: { name: "plugin subframe" } }, main)).toBe(false);
    expect(modulePackRequestAllowed({ ...ok, frame: undefined }, main)).toBe(false);
    expect(modulePackRequestAllowed({ ...ok, webContentsId: 8 }, main)).toBe(false);
    for (const resourceType of ["xhr", "subFrame", "mainFrame", "image", "other", "media"]) expect(modulePackRequestAllowed({ ...ok, resourceType }, main)).toBe(false);
    expect(modulePackRequestAllowed(ok, null)).toBe(false);
  });

  it("is installed in the one onBeforeRequest listener of the default session (a second call would replace the first)", () => {
    const src = readFileSync(join(__dirname, "../src/main/index.ts"), "utf8");
    expect(src.match(/defaultSession\.webRequest\.onBeforeRequest\(/g)).toHaveLength(1);
    expect(src).toContain('onBeforeRequest({ urls: [`${MODULE_PACK_SCHEME}://*/*`, `${FRAME_SCHEME}://*/*`, "file://*/*", "ws://*/*", "wss://*/*"] }');
  });
});

describe("IPC requests", () => {
  it("accepts exactly the four ops", () => {
    expect(parseModulePacksRequest({ op: "state" })).toEqual({ op: "state" });
    expect(parseModulePacksRequest({ op: "install", id: "lab-notes", version: "1.0.0", allowOlder: true })).toEqual({ op: "install", id: "lab-notes", version: "1.0.0", allowOlder: true });
    expect(parseModulePacksRequest({ op: "remove", id: "nci" })).toEqual({ op: "remove", id: "nci" });
    for (const bad of [null, [], { op: "state", x: 1 }, { op: "install", id: "../x" }, { op: "install", id: "external-x" }, { op: "install", id: "nci", version: "1" }, { op: "install", id: "nci", url: "https://x" }, { op: "remove", id: "nci", path: "/" }, { op: "read" }]) {
      expect(() => parseModulePacksRequest(bad), JSON.stringify(bad)).toThrow();
    }
  });
});
