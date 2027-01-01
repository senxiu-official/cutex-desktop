// Public package check, profile half (public-release defaults audit, item 5; scripts/check-public-package.mjs runs it
// against a real package): the public metadata, the update channel, optional / local modules on a clean profile, and
// on a kept profile the owner's local-module switch, trust records, active pack versions (pins) and channel read back
// unchanged, also across a second start (the next version reading what this one wrote).
//
// Without the environment below it runs on a synthetic public package.json and a synthetic kept profile, so the
// rules stay checked in the normal suite. With them it reads the real ones (never written: the kept profile is
// copied into a private temporary directory first).
// TETHYS_UNE_* takes precedence over the legacy CUTEX_* spelling.
//   TETHYS_UNE_PUBLIC_PACKAGE_JSON  <release>/resources/app/package.json of the public package
//   TETHYS_UNE_KEPT_USERDATA        a copy of an older install's userData (never the live one)
//   TETHYS_UNE_KEPT_BASE_CHANNEL    content of that install's <base>/channel file, if it had one
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { localPacksDefault, ModulePackService, modulePackSource } from "../src/main/modulePacks";
import { parseReleaseInfo, resolveChannel } from "../src/shared/update";
import { parseVersion } from "../src/shared/binaryUpdate";
import { coreEnv } from "../src/shared/productEnv";
import { PROJECT_RELEASE_PAGE } from "../src/shared/project";
import { RETIRED_MODULE_IDS } from "../src/shared/modulePacks";

vi.mock("electron", () => ({ dialog: {} }));

const OLD_RELEASES = "https://github.com/senxiu-official/cutex-desktop/releases";
const NEW_RELEASES = "https://github.com/senxiu-official/tethys-une/releases";

/** Match package-portable's bare version syntax. Only pre-bridge packages may point at old tags. */
function expectedReleases(version: unknown, page: unknown): string | null {
  if (typeof version !== "string" || version.trim() !== version || version.startsWith("v") || typeof page !== "string") return null;
  const parsed = parseVersion(version);
  if (!parsed) return null;
  if (parsed.major === 0 && (parsed.minor === 1 || parsed.minor === 2)) {
    return page === OLD_RELEASES || page.startsWith(`${OLD_RELEASES}/`) ? OLD_RELEASES : null;
  }
  return page === NEW_RELEASES ? NEW_RELEASES : null;
}

const packageFile = coreEnv(process.env, "PUBLIC_PACKAGE_JSON");
const keptUserData = coreEnv(process.env, "KEPT_USERDATA");
const scratch = mkdtempSync(join(tmpdir(), "cutex-public-check-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const SYNTHETIC_PACKAGE = {
  name: "cutex-desktop", productName: "Cutex", version: "0.3.0", private: true, main: "out/main/index.js",
  commit: "0123456789abcdef0123456789abcdef01234567", committedAt: "2026-12-21T00:00:00Z", dirty: false,
  sourceDir: null, nodeDir: null, releaseDir: null, channel: "release",
  releasePage: PROJECT_RELEASE_PAGE,
};
const packageJson: Record<string, unknown> = packageFile ? JSON.parse(readFileSync(packageFile, "utf8")) : SYNTHETIC_PACKAGE;

/** A kept profile: the owner allowed local modules, trusts one, keeps a signed pack's version active. */
function syntheticKept(dir: string): void {
  const modules = join(dir, "modules");
  mkdirSync(modules, { recursive: true });
  const pack = { id: "owner-tool", version: "1.2.0", moduleApi: "^1.16", entry: "index.js", styles: [], host: {}, files: [], archive: { name: "owner-tool-1.2.0.tar.gz", url: "local:owner-tool-1.2.0.tar.gz", size: 1, sha256: "a".repeat(64) } };
  writeFileSync(join(modules, "local.json"), JSON.stringify({ v: 1, allowed: true, failedStarts: 0, trust: { "owner-tool": { version: "1.2.0", sha256: "a".repeat(64), installedAt: "2026-11-01T00:00:00.000Z", pack } } }));
  writeFileSync(join(modules, "state.json"), JSON.stringify({ v: 1, serial: 7, active: { nci: "0.4.1" } }));
}

function keptCopy(name: string): string {
  const dir = join(scratch, name);
  if (keptUserData) {
    // Only what this check reads; credentials and the rest of the profile are never copied.
    if (existsSync(join(keptUserData, "modules"))) cpSync(join(keptUserData, "modules"), join(dir, "modules"), { recursive: true });
    else mkdirSync(join(dir, "modules"), { recursive: true });
  } else syntheticKept(dir);
  return dir;
}

const readJson = (path: string): Record<string, any> | null => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; } };

function service(userData: string): ModulePackService {
  const releasePage = (parseReleaseInfo(packageJson) as { releasePage?: string | null }).releasePage ?? null;
  const devBuild = localPacksDefault({ packaged: true, packageJson });
  return new ModulePackService({
    root: join(userData, "modules"),
    source: modulePackSource({ releasePage, packaged: true, env: {} }),
    transport: (async () => { throw new Error("no network in the package check"); }) as never,
    appModuleApi: "1.41.0",
    local: { defaultAllowed: devBuild, internal: devBuild, reservedIds: [], prompts: { pickFile: async () => null, confirmInstall: async () => false, confirmAllow: async () => false } as never },
  });
}

describe("public package metadata", () => {
  const info = parseReleaseInfo(packageJson);
  const releases = expectedReleases(packageJson.version, packageJson.releasePage);
  it("keeps old package checks without accepting an old or tagged feed from 0.3.0 onwards", () => {
    for (const version of ["0.1.1", "0.2.11", "0.2.12-rc.1+test"]) {
      expect(expectedReleases(version, OLD_RELEASES)).toBe(OLD_RELEASES);
      expect(expectedReleases(version, `${OLD_RELEASES}/tag/v${version}`)).toBe(OLD_RELEASES);
      expect(expectedReleases(version, NEW_RELEASES)).toBeNull();
      expect(expectedReleases(version, `${OLD_RELEASES}-other`)).toBeNull();
    }
    for (const version of ["0.3.0-rc.1", "0.3.0", "0.3.1", "0.20.0", "1.0.0"]) {
      expect(expectedReleases(version, NEW_RELEASES)).toBe(NEW_RELEASES);
      expect(expectedReleases(version, OLD_RELEASES)).toBeNull();
      expect(expectedReleases(version, `${NEW_RELEASES}/tag/v${version}`)).toBeNull();
    }
    for (const version of [null, "v0.2.9", "0.2.009", "0.2.x", "0.2.1 "]) expect(expectedReleases(version, OLD_RELEASES)).toBeNull();
  });
  it("is a no-source release package of the public repository", () => {
    expect("reason" in info ? info.reason : null).toBeNull();
    if ("reason" in info) return;
    expect(info.channel).toBe("release");
    expect(releases, `unexpected releasePage for ${info.version}: ${info.releasePage}`).not.toBeNull();
    expect(info.sourceDir).toBeNull();
    expect(info.nodeDir).toBeNull();
    expect(info.updateTestHooks).toBe(false);
    expect(info.codesignIdentity ?? null).toBeNull();
    expect(packageJson.dirty).toBe(false);
  });
  it("updates and module packs come from the public repository, signed with the release keys only", () => {
    if ("reason" in info) return;
    const source = modulePackSource({ releasePage: info.releasePage, packaged: true, env: {
      CUTEX_DESKTOP_MODULES_INDEX: "http://127.0.0.1:9/x/modules.json",
      TETHYS_UNE_DESKTOP_MODULES_INDEX: "http://127.0.0.1:9/y/modules.json",
    } });
    expect(source.indexUrl).toBe(`${releases}/download/modules-release/modules.json`);
    expect(source.signatureUrl).toBe(`${source.indexUrl}.minisig`);
    expect(source.testKey).toBe(false);
    expect(source.extraOrigins).toEqual([]);
  });
  it("local modules start off in the public package (the owner turns them on)", () => {
    expect(localPacksDefault({ packaged: true, packageJson })).toBe(false);
  });
});

describe("update channel", () => {
  it("a clean install follows the packaged channel; an existing install keeps its own", () => {
    if ("reason" in parseReleaseInfo(packageJson)) return;
    const packaged = (parseReleaseInfo(packageJson) as { channel: string | null }).channel;
    expect(resolveChannel(null, packaged)).toBe("release");
    expect(resolveChannel("main\n", packaged)).toBe("main");
    const kept = coreEnv(process.env, "KEPT_BASE_CHANNEL");
    if (kept !== undefined) expect(resolveChannel(kept, packaged)).toBe(resolveChannel(kept, null));
  });
});

describe("clean profile", () => {
  it("no local modules allowed, nothing trusted, nothing installed, nothing written", async () => {
    const dir = join(scratch, "clean");
    mkdirSync(dir, { recursive: true });
    const view = await service(dir).view();
    expect(view.local?.allowed).toBe(false);
    expect(view.local?.internal).toBe(false);
    expect(existsSync(join(dir, "modules", "local.json"))).toBe(false);
    expect(existsSync(join(dir, "modules", "state.json"))).toBe(false);
  });
});

describe("kept profile", () => {
  it("the owner's switch, trust records and active versions read back unchanged, also on the next start", async () => {
    const dir = keptCopy("kept");
    const before = { local: readJson(join(dir, "modules", "local.json")), state: readJson(join(dir, "modules", "state.json")) };
    for (let start = 0; start < 2; start++) {
      const view = await service(dir).view();
      const local = readJson(join(dir, "modules", "local.json"));
      const state = readJson(join(dir, "modules", "state.json"));
      // The switch: an explicit choice stays; unset follows the public default (off).
      if (typeof before.local?.allowed === "boolean") {
        expect(local?.allowed).toBe(before.local.allowed);
        expect(view.local?.allowed).toBe(before.local.allowed);
      } else expect(view.local?.allowed).toBe(false);
      // Trust records: none dropped or changed (failedStarts counts starts; it is not a setting).
      expect(Object.keys(local?.trust ?? {}).sort()).toEqual(Object.keys(before.local?.trust ?? {}).sort());
      for (const [id, t] of Object.entries<Record<string, unknown>>(before.local?.trust ?? {})) {
        expect(local!.trust[id].version).toBe(t.version);
        expect(local!.trust[id].sha256).toBe(t.sha256);
      }
      // Active versions (pins): kept; a module removed from the app may go (its pack is removed when present).
      const live = (active: Record<string, string> | undefined) => Object.fromEntries(Object.entries(active ?? {}).filter(([id]) => !(RETIRED_MODULE_IDS as readonly string[]).includes(id)));
      expect(live(state?.active)).toEqual(live(before.state?.active));
    }
  });
});
