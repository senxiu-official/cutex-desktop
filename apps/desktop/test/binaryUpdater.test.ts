// The Updater on a release-package install (Linux layout) against a local fake GitHub: check → offer by
// version → download → verify (minisign + signed SHA256SUMS) → unpack → switch `current`; and every
// refusal leaves `current`, releases/ and <base> as they were. Packages are real tar.gz files; signatures
// are made here with a throwaway Ed25519 key in minisign's format (test/minisign.test.ts checks that
// format against the minisign CLI).
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { createServer, request as httpRequest, type Server } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "../src/shared/ipc";
import { packageNames, usesRenamedLauncher } from "../src/shared/binaryUpdate";
import { PROJECT_RELEASE_PAGE } from "../src/shared/project";
import { requireRenamedLauncherPolicy } from "../src/main/updateAppArmor";

const env = vi.hoisted(() => ({ appPath: "", userData: "", relaunched: [] as string[] }));
vi.mock("electron", () => ({
  app: { isPackaged: true, getAppPath: () => env.appPath, getPath: () => env.userData, relaunch: (o: { execPath: string }) => env.relaunched.push(o.execPath), exit: () => {} },
}));

const { Updater } = await import("../src/main/updater");
const { download, LatestReleaseClient } = await import("../src/main/binaryUpdate");
const { nodeTransport } = await import("../src/main/updateTransport");
const { switchFs } = await import("../src/main/updateSwitch");

// Real tar runs, a local HTTP server and real file IO per test: under a loaded gate machine one test can pass the
// default 5 s while it is fine alone (review 2026-12-31: two merge gates). The waits that are only timers are faked.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** apply() relaunches 2.5 s after `ready` (updater.ts restartUpdate): run it on a fake setTimeout and step the wait
 * with `relaunch()` instead of sleeping. A test that never relaunches drops the timer, so it cannot fire in the next. */
async function applyNow(updater: InstanceType<typeof Updater>): Promise<{ status: UpdateStatus; relaunch(): Promise<void> }> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const status = await updater.apply();
    return { status, relaunch: async () => { await vi.advanceTimersByTimeAsync(2500); vi.useRealTimers(); } };
  } catch (error) {
    vi.useRealTimers();
    throw error;
  }
}

/** The transport under test: Node, direct or through `proxyOf()` (the app uses Chromium's, updateNet.ts). */
let proxyOf: () => { host: string; port: number } | null = () => null;
const makeUpdater = (emit: (s: UpdateStatus) => void) => {
  const p = proxyOf();
  return new Updater(emit, null, { transport: nodeTransport(p ? { scheme: "http", ...p } : null) });
};

const OWNER = "example-org";
const REPO = "cutex-desktop";
const PAGE = `https://github.com/${OWNER}/${REPO}/releases`;
const LEGACY_PAGE = "https://github.com/senxiu-official/cutex-desktop/releases";
const linux = process.platform === "linux" && process.arch === "x64";

// ---- minisign signing (test side) ----
function keypair(): { privateKey: KeyObject; keyId: Buffer; pub: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = randomBytes(8);
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url");
  return { privateKey, keyId, pub: Buffer.concat([Buffer.from("Ed"), keyId, raw]).toString("base64") };
}
function minisig(data: Buffer, file: string, k: { privateKey: KeyObject; keyId: Buffer }): string {
  const sig = sign(null, createHash("blake2b512").update(data).digest(), k.privateKey);
  const trusted = `timestamp:1792000000\tfile:${file}\thashed`;
  const global = sign(null, Buffer.concat([sig, Buffer.from(trusted)]), k.privateKey);
  return `untrusted comment: signature from minisign secret key\n${Buffer.concat([Buffer.from("ED"), k.keyId, sig]).toString("base64")}\ntrusted comment: ${trusted}\n${global.toString("base64")}\n`;
}

// ---- fake GitHub ----
interface Release {
  status?: number;
  etag?: string | null;
  location?: string;
  tag: string;
  files: Record<string, Buffer>;
}
let server: Server;
let origin = "";
let release: Release | null = null;
let redirectTo: string | null = null;
let repoPath = `${OWNER}/${REPO}`;
const hits: string[] = [];
const latestValidators: (string | undefined)[] = [];

let root: string;
const key = keypair();
const otherKey = keypair();

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "cutex-binary-update-"));
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    hits.push(url.pathname);
    if (url.pathname === `/repos/${repoPath}/releases/latest`) {
      latestValidators.push(req.headers["if-none-match"]);
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (release?.etag !== null && release) headers.etag = release.etag ?? `"${release.tag}"`;
      if (release?.location) headers.location = release.location;
      if (!release || release.status) {
        res.writeHead(release?.status ?? 404, headers).end("{}");
        return;
      }
      const assets = Object.entries(release.files).map(([name, data]) => ({ name, size: data.length }));
      res.writeHead(200, headers).end(JSON.stringify({ tag_name: release.tag, name: `Cutex ${release.tag}`, draft: false, prerelease: false, published_at: "2026-10-20T00:00:00Z", assets }));
      return;
    }
    const chain = /^\/redirect-chain\/(\d)\/(\d)$/.exec(url.pathname);
    if (chain) {
      const total = Number(chain[1]);
      const index = Number(chain[2]);
      if (index < total) res.writeHead(302, { location: `/redirect-chain/${total}/${index + 1}` }).end();
      else res.writeHead(200, { "content-length": "3" }).end("end");
      return;
    }
    const dl = new RegExp(`^/${repoPath}/releases/download/([^/]+)/([^/]+)$`).exec(url.pathname);
    if (dl && release && decodeURIComponent(dl[1]!) === release.tag) {
      // Like GitHub: a redirect to the asset store (here: the same origin, or `redirectTo`).
      res.writeHead(302, { location: `${redirectTo ?? origin}/assets/${dl[2]}` }).end();
      return;
    }
    const asset = /^\/assets\/([^/]+)$/.exec(url.pathname);
    const data = asset && release?.files[decodeURIComponent(asset[1]!)];
    if (data) {
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": data.length }).end(data);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  origin = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  process.env.CUTEX_DESKTOP_UPDATE_TEST_API = origin;
  process.env.CUTEX_DESKTOP_UPDATE_TEST_PUBKEY = key.pub;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  delete process.env.CUTEX_DESKTOP_UPDATE_TEST_API;
  delete process.env.CUTEX_DESKTOP_UPDATE_TEST_PUBKEY;
  rmSync(root, { recursive: true, force: true });
});

const realExecPath = process.execPath;
afterEach(() => {
  Object.defineProperty(process, "execPath", { value: realExecPath, configurable: true });
  release = null;
  redirectTo = null;
  hits.length = 0;
  latestValidators.length = 0;
  env.relaunched.length = 0;
  repoPath = `${OWNER}/${REPO}`;
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function packageJson(version: string, patch: Record<string, unknown> = {}) {
  return { name: "@cutex-desktop/app", productName: "Cutex", version, main: "out/main/index.cjs", commit: createHash("sha1").update(version).digest("hex"), committedAt: null, sourceDir: null, nodeDir: null, releaseDir: null, channel: "release", releasePage: PAGE, updateTestHooks: true, ...patch };
}

/** A release dir's content: the launcher and resources/app/package.json. */
function writeRelease(dir: string, version: string, patch: Record<string, unknown> = {}, launcher = usesRenamedLauncher(version) ? "tethys-une" : "cutex", machine = 62) {
  mkdirSync(join(dir, "resources", "app"), { recursive: true });
  const elf = Buffer.alloc(64);
  elf.writeUInt32BE(0x7f454c46);
  elf[4] = 2;
  elf[5] = 1;
  elf.writeUInt16LE(machine, 18);
  if (launcher) writeFileSync(join(dir, launcher), elf, { mode: 0o755 });
  writeFileSync(join(dir, "resources", "app", "package.json"), JSON.stringify(packageJson(version, patch)));
}

/** A signed release on the fake GitHub, built like package-desktop.sh + sign-and-upload.sh. */
function publish(version: string, opts: { pkg?: Record<string, unknown>; signer?: typeof key; sumsOverride?: string; topDir?: string; launcher?: string; machine?: number; bothLaunchers?: boolean } = {}): Release {
  const name = packageNames(version, "linux-x64").topDir;
  const work = mkdtempSync(join(root, "pkg-"));
  const dir = join(work, opts.topDir ?? name);
  writeRelease(dir, version, opts.pkg, opts.launcher, opts.machine);
  if (opts.bothLaunchers) writeFileSync(join(dir, "cutex"), "", { mode: 0o755 });
  execFileSync("tar", ["-C", work, "-czf", join(work, `${name}.tar.gz`), opts.topDir ?? name]);
  const archive = readFileSync(join(work, `${name}.tar.gz`));
  const sums = Buffer.from(opts.sumsOverride ?? `${createHash("sha256").update(archive).digest("hex")}  ${name}.tar.gz\n`);
  const signer = opts.signer ?? key;
  const files = {
    [`${name}.tar.gz`]: archive,
    [`${name}.tar.gz.minisig`]: Buffer.from(minisig(archive, `${name}.tar.gz`, signer)),
    SHA256SUMS: sums,
    "SHA256SUMS.minisig": Buffer.from(minisig(sums, "SHA256SUMS", signer)),
  };
  return { tag: `v${version}`, files };
}

/** A binary install at <base>/releases/<version> with <base>/current → it, running through current. */
function install(name: string, version = "0.1.0", patch: Record<string, unknown> = {}): string {
  const base = join(root, name);
  const rel = join(base, "releases", version);
  writeRelease(rel, version, patch);
  symlinkSync(rel, join(base, "current"));
  const userData = join(base, "userData");
  mkdirSync(userData, { recursive: true });
  env.userData = userData;
  runRelease(base, version);
  return base;
}

function runRelease(base: string, version: string) {
  const dir = join(base, "releases", version);
  env.appPath = join(dir, "resources", "app");
  Object.defineProperty(process, "execPath", { value: join(dir, usesRenamedLauncher(version) ? "tethys-une" : "cutex"), configurable: true });
}

/** Everything under <base> but userData (leftover check). */
const tree = (base: string) => readdirSync(base).filter((n) => n !== "userData").sort();

function latestClient(owner = OWNER, repo = REPO) {
  return new LatestReleaseClient({
    repo: { owner, repo }, platform: "linux-x64", apiBase: origin, downloadBase: origin,
    extraOrigins: [origin], keys: [], testProxy: null,
  }, nodeTransport(null));
}

it("requires the current repository's ETag for a 304 cache hit", async () => {
  release = { tag: "v0.3.0", files: {}, etag: 'W/"bridge"' };
  const old = latestClient();
  const bridge = await old.latest();
  release = { tag: "v0.3.0", files: {}, etag: '"bridge"', status: 304 };
  expect(await old.latest()).toEqual(bridge);
  expect(latestValidators).toEqual([undefined, 'W/"bridge"']);

  release.etag = '"different"';
  await expect(old.latest()).rejects.toMatchObject({ kind: "invalid", message: expect.stringContaining("matching cached ETag") });
  repoPath = `${OWNER}/other-repository`;
  const next = latestClient(OWNER, "other-repository");
  release.etag = 'W/"bridge"';
  await expect(next.latest()).rejects.toMatchObject({ kind: "invalid" });
  expect(latestValidators.at(-1)).toBeUndefined();
  release = { tag: "v0.3.1", files: {}, etag: null };
  expect((await next.latest()).tag).toBe("v0.3.1");
  release.status = 304;
  await expect(next.latest()).rejects.toMatchObject({ kind: "invalid" });
  expect(latestValidators.at(-1)).toBeUndefined();
  release = { tag: "v0.3.2", files: {}, etag: "*" };
  expect((await next.latest()).tag).toBe("v0.3.2");
  release.status = 304;
  await expect(next.latest()).rejects.toMatchObject({ kind: "invalid" });
  expect(latestValidators.at(-1)).toBeUndefined();
});

it("rejects API 301 without visiting its Location", async () => {
  release = { tag: "v0.3.0", files: {}, status: 301, location: "/redirect-chain/0/0" };
  await expect(latestClient().latest()).rejects.toMatchObject({ kind: "unreachable", message: expect.stringContaining("301 (unexpected redirect)") });
  expect(hits).toEqual([`/repos/${OWNER}/${REPO}/releases/latest`]);
});

it("follows five allowed asset redirects and refuses to request the sixth hop", async () => {
  const request = nodeTransport(null);
  const opts = { max: 3, size: 3, extraOrigins: [origin] };
  const ok = join(root, "five-hops");
  await download(request, origin + "/redirect-chain/5/0", ok, opts);
  expect(readFileSync(ok, "utf8")).toBe("end");
  expect(hits).toEqual(Array.from({ length: 6 }, (_, i) => `/redirect-chain/5/${i}`));
  hits.length = 0;
  const rejected = join(root, "six-hops");
  await expect(download(request, origin + "/redirect-chain/6/0", rejected, opts)).rejects.toThrow(/bad redirect/);
  expect(hits).toEqual(Array.from({ length: 6 }, (_, i) => `/redirect-chain/6/${i}`));
  expect(existsSync(rejected)).toBe(false);
});

describe.runIf(linux)("binary self-update (Linux release package)", () => {
  it("offers a newer release by version, installs it into releases/<version> and switches current", async () => {
    const base = install("happy");
    const updater = makeUpdater(() => {});
    expect(updater.state()).toMatchObject({ state: "idle", binary: true, channel: "release", source: `github.com/${OWNER}/${REPO}`, releasePage: PAGE, current: { version: "0.1.0" } });
    release = publish("0.2.0");
    const s = await updater.check();
    expect(s).toMatchObject({ state: "available", latest: { version: "0.2.0", count: 0, subject: "Cutex v0.2.0" } });
    const steps: (string | undefined)[] = [];
    const tracked = makeUpdater((st) => steps.push(st.step));
    let reportSent = false;
    tracked.beforeExit = async () => { reportSent = true; };
    const cleanBeforeRelaunch = vi.fn(() => [reportSent, env.relaunched.length]);
    tracked.beforeRelaunch = cleanBeforeRelaunch;
    await tracked.check();
    const { status: done, relaunch } = await applyNow(tracked);
    expect(done.state).toBe("ready");
    expect(steps).toEqual(expect.arrayContaining(["download", "verify", "unpack", "switch"]));
    expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.2.0"));
    expect(JSON.parse(readFileSync(join(base, "releases", "0.2.0", "resources", "app", "package.json"), "utf8")).version).toBe("0.2.0");
    expect(readdirSync(join(base, "releases")).sort()).toEqual(["0.1.0", "0.2.0"]);
    expect(tree(base)).toEqual(["current", "releases", "update-pending.json"]);
    expect(JSON.parse(readFileSync(join(base, "update-pending.json"), "utf8"))).toMatchObject({
      phase: "launching",
      from: { dir: join(base, "releases", "0.1.0"), launcher: ["cutex"] },
      to: { dir: join(base, "releases", "0.2.0"), launcher: ["cutex"] },
    });
    expect(readFileSync(join(base, "userData", "update.log"), "utf8")).toMatch(/verified cutex-desktop-0\.2\.0-linux-x64\.tar\.gz: signature by key [0-9A-F]{16}/);
    // Downloads started at the release download path and were redirected to the asset store.
    expect(hits.filter((h) => h.startsWith("/assets/"))).toHaveLength(4);
    expect(cleanBeforeRelaunch).not.toHaveBeenCalled();
    expect(env.relaunched).toEqual([]);
    await relaunch();
    await vi.waitFor(() => expect(env.relaunched).toHaveLength(1));
    expect(cleanBeforeRelaunch).toHaveBeenCalledOnce();
    expect(cleanBeforeRelaunch).toHaveReturnedWith([true, 0]);
  });

  // Owner 2026-12-30 (EVA): replacing update-pending.json right after its first record failed with EPERM. The journal
  // writes behave as on Windows here (switchFs.platform); `current` keeps the Linux link.
  describe("a journal another process holds for a moment", () => {
    const real = { ...switchFs };
    const journalRefusals = (count: number) => {
      let left = count;
      let t = 0;
      Object.assign(switchFs, {
        platform: "win32", now: () => t, sleep: (ms: number) => { t += ms; },
        renameSync: ((from: string, to: string) => {
          if (to.endsWith("update-pending.json") && left-- > 0) throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: "EPERM" });
          real.renameSync(from, to);
        }) as typeof switchFs.renameSync,
      });
    };
    afterEach(() => { Object.assign(switchFs, real); });

    it("a replace refused for a moment is retried and the switch completes", async () => {
      const base = install("busy-journal");
      release = publish("0.2.0");
      const updater = makeUpdater(() => {});
      await updater.check();
      journalRefusals(3);
      const { status, relaunch } = await applyNow(updater);
      expect(status.state).toBe("ready");
      expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.2.0"));
      expect(JSON.parse(readFileSync(join(base, "update-pending.json"), "utf8")).phase).toBe("launching");
      await relaunch();
      await vi.waitFor(() => expect(env.relaunched).toHaveLength(1));
    });

    it("a replace that stays refused keeps the recovery path: the app says to restart, and the restart finishes the update", async () => {
      const base = install("stuck-journal");
      release = publish("0.2.0");
      const updater = makeUpdater(() => {});
      await updater.check();
      journalRefusals(Infinity);
      const failed = await updater.apply();
      expect(failed).toMatchObject({ state: "error", step: "switch", restartToRecover: true, error: expect.stringContaining("EPERM") });
      expect(readFileSync(join(base, "userData", "update.log"), "utf8")).toMatch(/restoring .*EPERM[\s\S]*update recovery needs attention: EPERM/);
      // As on the owner's machine: current already moved, the record still says switching, and nothing relaunched.
      expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.2.0"));
      expect(JSON.parse(readFileSync(join(base, "update-pending.json"), "utf8")).phase).toBe("switching");
      expect((await updater.apply()).state).toBe("error");
      expect(env.relaunched).toEqual([]);
      // 退出并重开: this process exits and the release current points to starts.
      await updater.restartToRecover();
      expect(env.relaunched).toEqual([join(base, "current", "cutex")]);
      env.relaunched.length = 0;
      // Reopened through current (the new release), once the file is free again.
      Object.assign(switchFs, real);
      runRelease(base, "0.2.0");
      const reopened = makeUpdater(() => {});
      expect(reopened.recoverLaunch()).toBe(true);
      expect(reopened.state().restartToRecover).toBeUndefined();
      expect(JSON.parse(readFileSync(join(base, "update-pending.json"), "utf8")).phase).toBe("starting");
      reopened.confirmReady();
      expect(existsSync(join(base, "update-pending.json"))).toBe(false);
      expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.2.0"));
      // A temporary file a refused write left behind goes at the next start without a record.
      const stray = join(base, "update-pending.json.68ebc3d3-46c2-49dc-907b-d16e9b211802.tmp");
      writeFileSync(stray, "{}");
      expect(makeUpdater(() => {}).recoverLaunch()).toBe(true);
      expect(existsSync(stray)).toBe(false);
    });

    it("a start whose own recovery fails needs manual handling, and 退出并重开 is not offered", async () => {
      const base = install("stuck-at-start");
      release = publish("0.2.0");
      const updater = makeUpdater(() => {});
      await updater.check();
      journalRefusals(Infinity);
      expect(await updater.apply()).toMatchObject({ restartToRecover: true });
      // Reopened while the journal is still refused: the start cannot resume or restore the switch.
      runRelease(base, "0.2.0");
      const reopened = makeUpdater(() => {});
      expect(reopened.recoverLaunch()).toBe(true);
      expect(reopened.state()).toMatchObject({ state: "error", step: "switch", manualRecovery: true, error: expect.stringContaining("EPERM") });
      expect(reopened.state().restartToRecover).toBeUndefined();
      await reopened.restartToRecover();
      expect(env.relaunched).toEqual([]);
      // A stray temporary file stays while the record is unresolved.
      const stray = join(base, "update-pending.json.4d0014d8-ec3f-4100-8893-58958fe9c31a.tmp");
      writeFileSync(stray, "{}");
      Object.assign(switchFs, real);
      runRelease(base, "0.2.0");
      expect(makeUpdater(() => {}).recoverLaunch()).toBe(true);
      expect(existsSync(stray)).toBe(true);
      expect(JSON.parse(readFileSync(join(base, "update-pending.json"), "utf8")).phase).toBe("starting");
    });
  });

  it("stays idle for the same or an older release (never a downgrade)", async () => {
    install("same", "0.2.0");
    release = publish("0.2.0");
    expect((await makeUpdater(() => {}).check()).state).toBe("idle");
    release = publish("0.1.5");
    expect((await makeUpdater(() => {}).check()).state).toBe("idle");
  });

  it("a release without this platform's files is not offered", async () => {
    install("no-asset");
    release = publish("0.2.0");
    delete release.files["SHA256SUMS.minisig"];
    expect((await makeUpdater(() => {}).check()).state).toBe("idle");
  });

  const refuse = async (name: string, rel: Release, error: RegExp, step = "verify") => {
    const base = install(name);
    release = rel;
    const updater = makeUpdater(() => {});
    expect((await updater.check()).state).toBe("available");
    const s = await updater.apply();
    expect(s).toMatchObject({ state: "error", step });
    expect(s.error).toMatch(error);
    expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.1.0"));
    expect(readdirSync(join(base, "releases"))).toEqual(["0.1.0"]);
    expect(tree(base)).toEqual(["current", "releases"]);
    expect(existsSync(join(base, "userData", "update-pending.json"))).toBe(false);
    // Still offered: the button turns into 重试更新.
    expect(s.latest?.version).toBe("0.2.0");
  };

  it("refuses a package signed with an untrusted key", async () => {
    await refuse("untrusted", publish("0.2.0", { signer: otherKey }), /unknown key/);
  });

  it("refuses a package whose signature does not match it", async () => {
    const rel = publish("0.2.0");
    const other = publish("0.2.0", { pkg: { extra: 1 } });
    rel.files["cutex-desktop-0.2.0-linux-x64.tar.gz.minisig"] = other.files["cutex-desktop-0.2.0-linux-x64.tar.gz.minisig"]!;
    await refuse("bad-sig", rel, /signature does not verify/);
  });

  it("refuses a package whose sha256 differs from the signed SHA256SUMS", async () => {
    await refuse("sha-mismatch", publish("0.2.0", { sumsOverride: `${"0".repeat(64)}  cutex-desktop-0.2.0-linux-x64.tar.gz\n` }), /does not match SHA256SUMS/);
  });

  it("refuses a SHA256SUMS that does not list the package", async () => {
    await refuse("sha-missing", publish("0.2.0", { sumsOverride: `${"0".repeat(64)}  something-else.tar.gz\n` }), /does not list/);
  });

  it("refuses a package that says another version, or has entries outside its top directory", async () => {
    await refuse("wrong-version", publish("0.2.0", { pkg: { version: "0.1.9" } }), /says version 0\.1\.9/, "unpack");
    await refuse("wrong-top", publish("0.2.0", { topDir: "cutex-desktop-0.2.0-linux-x64-x" }), /outside cutex-desktop-0\.2\.0-linux-x64\//, "unpack");
  });

  it("refuses a different architecture or release repository even with valid signatures", async () => {
    await refuse("wrong-arch", publish("0.2.0", { machine: 183 }), /does not support linux-x64/, "unpack");
    await refuse("wrong-source", publish("0.2.0", { pkg: { releasePage: PROJECT_RELEASE_PAGE } }), /different release repository/, "unpack");
  });

  it("accepts an official mirrored bridge, then reads 0.3.2 from the package's new source", async () => {
    const base = install("two-sources", "0.2.9", { releasePage: LEGACY_PAGE });
    repoPath = "senxiu-official/cutex-desktop";
    release = publish("0.3.1", { pkg: { releasePage: PROJECT_RELEASE_PAGE } });
    const old = makeUpdater(() => {});
    expect((await old.check()).latest?.version).toBe("0.3.1");
    const applied = await applyNow(old);
    expect(applied.status.state).toBe("ready");
    await applied.relaunch();
    await vi.waitFor(() => expect(env.relaunched).toContain(join(base, "current", "cutex")));
    runRelease(base, "0.3.1");
    repoPath = "senxiu-official/tethys-une";
    release = publish("0.3.2", { pkg: { releasePage: PROJECT_RELEASE_PAGE } });
    const bridge = makeUpdater(() => {});
    expect(bridge.recoverLaunch()).toBe(true);
    bridge.confirmReady();
    expect((await bridge.check()).latest?.version).toBe("0.3.2");
    expect(hits).toContain("/repos/senxiu-official/cutex-desktop/releases/latest");
    expect(hits).toContain("/repos/senxiu-official/tethys-une/releases/latest");
  });

  it("adopts the previous updater's userData marker when its exact target starts", () => {
    const base = install("old-record", "0.3.1");
    const prior = join(base, "releases", "0.2.9");
    writeRelease(prior, "0.2.9");
    const legacy = join(env.userData, "update-pending.json");
    const journal = join(base, "update-pending.json");
    writeFileSync(legacy, JSON.stringify({ from: prior, to: join(base, "releases", "0.3.1"), at: new Date().toISOString() }));
    const updater = makeUpdater(() => {});
    expect(updater.recoverLaunch()).toBe(true);
    expect(JSON.parse(readFileSync(journal, "utf8"))).toMatchObject({ phase: "starting", legacy: true });
    updater.confirmReady();
    expect(existsSync(legacy)).toBe(false);
    expect(existsSync(journal)).toBe(false);
  });

  it("restores 0.2.x after startup failure and leaves the original marker for that updater", async () => {
    const base = install("old-record-rollback", "0.3.1");
    const prior = join(base, "releases", "0.2.9");
    writeRelease(prior, "0.2.9");
    const legacy = join(env.userData, "update-pending.json");
    const journal = join(base, "update-pending.json");
    const previous = join(base, "current", "cutex");
    const marker = JSON.stringify({ from: prior, to: join(base, "releases", "0.3.1"), at: new Date().toISOString() });
    writeFileSync(legacy, marker);
    const updater = makeUpdater(() => {});
    expect(updater.recoverLaunch()).toBe(true);
    expect(JSON.parse(readFileSync(journal, "utf8"))).toMatchObject({ phase: "starting", legacy: true });
    let rendererGone: () => void = () => {};
    updater.watchLaunch((listener) => { rendererGone = listener; });
    rendererGone();
    await vi.waitFor(() => expect(env.relaunched).toEqual([previous]));
    expect(readlinkSync(join(base, "current"))).toBe(prior);
    expect(readFileSync(legacy, "utf8")).toBe(marker);
    expect(existsSync(journal)).toBe(false);
  });

  it("rejects a signed 0.3.2 archive with a missing or second launcher", async () => {
    const base = install("bad-launcher", "0.3.1");
    const updater = new Updater(() => {}, null, { transport: nodeTransport(null), appArmorPolicy: () => {} });
    for (const [spec, error] of [[{ launcher: "" }, /no executable tethys-une/], [{ bothLaunchers: true }, /unexpected cutex/]] as const) {
      release = publish("0.3.2", spec);
      expect((await updater.check()).state).toBe("available");
      expect(await updater.apply()).toMatchObject({ state: "error", step: "unpack", error: expect.stringMatching(error) });
      expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.3.1"));
      expect(tree(base)).toEqual(["current", "releases"]);
    }
  });

  it("blocks the renamed launcher until preflight passes, resumes a partial switch, and rolls back its entries", async () => {
    const base = install("旧装 with space", "0.3.1");
    const data = join(base, "entries");
    vi.stubEnv("TETHYS_UNE_DESKTOP_SHORTCUT_ROOT", data);
    const menu = join(data, "applications", "cutex-desktop.desktop");
    const login = join(data, "autostart", "cutex-desktop.desktop");
    const migratedLogin = join(data, "autostart", "tethys-une.desktop");
    const previous = join(base, "current", "cutex");
    const next = join(base, "current", "tethys-une");
    const entry = (suffix: string) => `[Desktop Entry]\nType=Application\nName=Cutex\nExec="${previous}"${suffix}\nTryExec=${previous}\n`;
    mkdirSync(join(data, "applications"), { recursive: true });
    mkdirSync(join(data, "autostart"), { recursive: true });
    writeFileSync(menu, entry(""));
    writeFileSync(login, entry(" --start-hidden") + "Hidden=true\n");
    release = publish("0.3.2");
    const policy = vi.fn((installBase: string) => requireRenamedLauncherPolicy(installBase, {
      readText: () => { throw Object.assign(new Error("permission denied"), { code: "EACCES" }); },
      names: () => [],
    }));
    const launchGuard = vi.fn(async () => {});
    const create = () => new Updater(() => {}, null, { transport: nodeTransport(null), appArmorPolicy: policy, launchGuard });
    const updater = create();
    await updater.check();
    expect(await updater.apply()).toMatchObject({
      state: "error", step: "switch", appArmorBlocked: true, error: expect.stringContaining("(EACCES)"),
      latest: { version: "0.3.2" },
    });
    expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.3.1"));
    expect(hits.filter((path) => path.includes("/download/"))).toHaveLength(0);
    policy.mockImplementation(() => {});
    const applied = await applyNow(updater);
    expect(applied.status.state).toBe("ready");
    await applied.relaunch();
    await vi.waitFor(() => expect(launchGuard).toHaveBeenCalledOnce());
    expect(launchGuard).toHaveBeenCalledWith(expect.objectContaining({ target: next, previous: join(base, "releases", "0.3.1", "cutex") }));
    const journal = join(base, "update-pending.json");
    const recorded = JSON.parse(readFileSync(journal, "utf8"));
    expect(recorded.phase).toBe("launching");
    expect(readFileSync(menu, "utf8")).toContain(next);
    expect(readFileSync(migratedLogin, "utf8")).toContain(`"${next}" --start-hidden`);
    expect(readFileSync(migratedLogin, "utf8")).toContain("Hidden=true");
    // Simulate an interruption after moving current and writing one entry.
    writeFileSync(journal, JSON.stringify({ ...recorded, phase: "switching" }));
    rmSync(migratedLogin);
    writeFileSync(login, entry(" --start-hidden") + "Hidden=true\n");
    runRelease(base, "0.3.2");
    const target = create();
    expect(target.recoverLaunch()).toBe(true);
    expect(readFileSync(migratedLogin, "utf8")).toContain(next);
    expect(existsSync(login)).toBe(false);
    let rendererGone: () => void = () => {};
    target.watchLaunch((cb) => { rendererGone = cb; });
    rendererGone();
    await vi.waitFor(() => expect(env.relaunched).toContain(previous));
    expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.3.1"));
    expect(readFileSync(menu, "utf8")).toBe(entry(""));
    expect(readFileSync(login, "utf8")).toBe(entry(" --start-hidden") + "Hidden=true\n");
    expect(existsSync(migratedLogin)).toBe(false);
    expect(JSON.parse(readFileSync(journal, "utf8")).phase).toBe("rolledBack");
    runRelease(base, "0.3.1");
    const restored = create();
    expect(restored.recoverLaunch()).toBe(true);
    expect(restored.state()).toMatchObject({ state: "error", step: "switch", error: expect.stringContaining("renderer process gone") });
    expect(existsSync(journal)).toBe(true);
    restored.confirmReady();
    expect(existsSync(journal)).toBe(false);
  });

  it("refuses a redirect off the allowed hosts", async () => {
    redirectTo = "http://127.0.0.2:9";
    await refuse("redirect", publish("0.2.0"), /refusing to download from http:\/\/127\.0\.0\.2:9/, "download");
  });

  it("no release yet → quiet noRelease; GitHub unreachable → retryable remoteUnreachable", async () => {
    install("no-release");
    const updater = makeUpdater(() => {});
    expect(await updater.check()).toMatchObject({ state: "unsupported", code: "noRelease", retryable: true });
    release = { status: 503, tag: "", files: {} };
    expect(await updater.check()).toMatchObject({ state: "unsupported", code: "remoteUnreachable", retryable: true });
    release = publish("0.2.0");
    expect(await updater.check()).toMatchObject({ state: "available", latest: { version: "0.2.0" } });
  });

  it("through an HTTP proxy: every request goes via the proxy and the update completes", async () => {
    const seen: string[] = [];
    const proxy = createServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      // A plain forward proxy for http:// targets (absolute-form request lines).
      const target = new URL(req.url ?? "");
      const up = httpRequest({ host: target.hostname, port: target.port, path: target.pathname + target.search, method: req.method, headers: req.headers }, (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      up.on("error", () => res.writeHead(502).end());
      req.pipe(up);
    });
    await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", () => r()));
    const port = (proxy.address() as { port: number }).port;
    proxyOf = () => ({ host: "127.0.0.1", port });
    try {
      const base = install("via-proxy");
      release = publish("0.2.0");
      const updater = makeUpdater(() => {});
      expect((await updater.check()).state).toBe("available");
      expect((await applyNow(updater)).status.state).toBe("ready");
      expect(readlinkSync(join(base, "current"))).toBe(join(base, "releases", "0.2.0"));
      expect(seen.some((l) => l.startsWith(`GET ${origin}/repos/${OWNER}/${REPO}/releases/latest`))).toBe(true);
      expect(seen.filter((l) => l.includes("/assets/"))).toHaveLength(4);
    } finally {
      proxyOf = () => null;
      await new Promise((r) => proxy.close(r));
    }
  });

  it("a proxy that wants credentials: quiet retryable remoteUnreachable naming proxy authentication", async () => {
    const proxy = createServer((_req, res) => res.writeHead(407, { "proxy-authenticate": 'Basic realm="corp"' }).end());
    await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", () => r()));
    const port = (proxy.address() as { port: number }).port;
    proxyOf = () => ({ host: "127.0.0.1", port });
    try {
      install("proxy-auth");
      release = publish("0.2.0");
      const s = await makeUpdater(() => {}).check();
      expect(s).toMatchObject({ state: "unsupported", code: "remoteUnreachable", retryable: true });
      expect(s.reason).toMatch(/proxy requires authentication/);
    } finally {
      proxyOf = () => null;
      await new Promise((r) => proxy.close(r));
    }
  });

  it("other release packages keep the Releases-page link: main channel, no version, a non-GitHub page", async () => {
    for (const [name, patch] of [
      ["main-channel", { channel: "main" }],
      ["no-version", { version: undefined }],
      ["not-github", { releasePage: "https://example.org/cutex/releases" }],
    ] as const) {
      install(name, "0.1.0", patch);
      const s: UpdateStatus = makeUpdater(() => {}).state();
      expect(s).toMatchObject({ state: "unsupported", code: "releasePackage" });
      expect(s.binary).toBeUndefined();
    }
  });
});
