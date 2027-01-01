import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync, existsSync, readFileSync, cpSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ARCHIVE_MIN_AGE_MS,
  archiveName,
  archiveOldReleases,
  formatBytes,
  isDirectChild,
  launcherReleaseDir,
  MAC_ARCHIVED_BUNDLE,
  macLauncherFile,
  MOVED_AT_FILE,
  NO_INDEX_MARKER,
  nodeReleaseOps,
  oldReleasesToDelete,
  parseMovedAt,
  releasesToArchive,
  safeChildName,
  staleLauncherTemps,
  syncMacLauncher,
  syncMacLauncherAsync,
  LAUNCHER_INSTALL_FILE,
  launcherSidecarRelease,
  sidecarReleaseDir,
  type DirEntryInfo,
  type LauncherOps,
  type PathStyle,
} from "../src/shared/releases";

const NOW = Date.parse("2026-10-15T12:00:00Z");
const HOUR = 3_600_000;
const dir = (name: string, ageMs = 48 * HOUR): DirEntryInfo => ({ name, kind: "dir", mtimeMs: NOW - ageMs });

describe("path guards", () => {
  it("accepts plain names only", () => {
    expect(safeChildName("4eec8be")).toBe(true);
    expect(safeChildName("4eec8be-2.noindex")).toBe(true);
    for (const bad of ["", ".", "..", "a/b", "a\\b", "a\0b"]) expect(safeChildName(bad)).toBe(false);
  });

  it("isDirectChild: one level below, case-insensitive on Windows", () => {
    expect(isDirectChild("/b/releases", "/b/releases/abc", false)).toBe(true);
    expect(isDirectChild("/b/releases", "/b/releases/abc/def", false)).toBe(false);
    expect(isDirectChild("/b/releases", "/b/releases", false)).toBe(false);
    expect(isDirectChild("/b/releases", "/b/other/abc", false)).toBe(false);
    expect(isDirectChild("/b/releases", "/b/releasesX/abc", false)).toBe(false);
    expect(isDirectChild("C:\\B\\releases", "c:\\b\\Releases\\abc", true)).toBe(true);
    expect(isDirectChild("C:\\B\\releases", "c:\\b\\Releases\\abc", false)).toBe(false);
  });
});

describe("releasesToArchive", () => {
  it("keeps current, running and the named previous; moves the rest", () => {
    const entries = [dir("a"), dir("b"), dir("c"), dir("d"), dir("e")];
    expect(releasesToArchive(entries, { current: "e", running: "c", previous: "a" }, NOW, false)).toEqual({ archive: ["b", "d"], keep: ["a", "c", "e"] });
  });

  it("without a named previous keeps the newest other release", () => {
    const entries = [dir("a", 90 * HOUR), dir("b", 30 * HOUR), dir("c", 60 * HOUR), dir("cur", 2 * HOUR)];
    expect(releasesToArchive(entries, { current: "cur", running: "cur" }, NOW, false).archive).toEqual(["a", "c"]);
    // A previous that no longer exists falls back the same way.
    expect(releasesToArchive(entries, { current: "cur", running: null, previous: "gone" }, NOW, false).archive).toEqual(["a", "c"]);
  });

  it("never touches links, files, dot entries or young dirs", () => {
    const entries: DirEntryInfo[] = [
      dir("cur"),
      dir("prev", 3 * HOUR),
      { name: "link", kind: "link", mtimeMs: 0 },
      { name: "file", kind: "file", mtimeMs: 0 },
      dir(".hidden"),
      dir("packaging", ARCHIVE_MIN_AGE_MS / 2),
      dir("old"),
    ];
    expect(releasesToArchive(entries, { current: "cur", running: null, previous: "prev" }, NOW, false).archive).toEqual(["old"]);
  });

  it("moves nothing when current is unknown or not among the releases", () => {
    const entries = [dir("a"), dir("b"), dir("c")];
    expect(releasesToArchive(entries, { current: null, running: null }, NOW, false).archive).toEqual([]);
    expect(releasesToArchive(entries, { current: "zzz", running: null }, NOW, false).archive).toEqual([]);
  });

  it("compares names case-insensitively on Windows", () => {
    const entries = [dir("ABC"), dir("def"), dir("old")];
    expect(releasesToArchive(entries, { current: "abc", running: "ABC", previous: "DEF" }, NOW, true).archive).toEqual(["old"]);
  });
});

describe("old-releases deletion plan", () => {
  it("deletes what was moved more than 30 days ago, and interrupted deletes", () => {
    const day = 86_400_000;
    const entries = [
      { ...dir("fresh"), movedAtMs: NOW - 2 * day },
      { ...dir("expired"), movedAtMs: NOW - 31 * day },
      { ...dir("no-record", 40 * day), movedAtMs: null },
      { ...dir("x.deleting", 0), movedAtMs: NOW },
      { name: "link", kind: "link" as const, mtimeMs: 0, movedAtMs: null },
      { name: NO_INDEX_MARKER, kind: "file" as const, mtimeMs: 0, movedAtMs: null },
    ];
    expect(oldReleasesToDelete(entries, NOW)).toEqual(["expired", "no-record", "x.deleting"]);
    expect(oldReleasesToDelete(entries, NOW, { all: true })).toEqual(["fresh", "expired", "no-record", "x.deleting"]);
  });

  it("parses .moved-at and names collisions", () => {
    expect(parseMovedAt("2026-10-15T12:00:00.000Z\n")).toBe(NOW);
    expect(parseMovedAt("junk")).toBeNull();
    expect(parseMovedAt(null)).toBeNull();
    const taken = new Set(["a", "a-2"]);
    expect(archiveName("a", (n) => taken.has(n))).toBe("a-3");
    expect(archiveName("b", (n) => taken.has(n))).toBe("b");
  });

  it("formats sizes", () => {
    expect(formatBytes(44e9)).toBe("44 GB");
    expect(formatBytes(6.9e9)).toBe("6.9 GB");
    expect(formatBytes(350e6)).toBe("350 MB");
    expect(formatBytes(0)).toBe("0 B");
  });
});

// Real files: the host's own path style and directory links (as main/releaseMaintenance and main/updater make them —
// a junction on Windows, which needs no symlink privilege; the type is ignored elsewhere).
const HOST: PathStyle = process.platform === "win32" ? { sep: "\\", win: true } : { sep: "/", win: false };

describe("archiveOldReleases (real files)", () => {
  let root: string;
  let base: string;
  const style = HOST;
  const ops = () => nodeReleaseOps(fs, style);
  const release = (name: string, ageHours = 48, bundle = false) => {
    const d = join(base, "releases", name);
    mkdirSync(bundle ? join(d, "Cutex.app", "Contents") : d, { recursive: true });
    writeFileSync(join(d, "cutex"), "x");
    const t = (NOW - ageHours * HOUR) / 1000;
    utimesSync(d, t, t);
    return d;
  };
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cutex-releases-test-"));
    base = join(root, "base");
    mkdirSync(join(base, "releases"), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("moves all but current + previous, records the move, never follows links", () => {
    release("a", 100);
    release("b", 90);
    const prev = release("c", 80);
    const cur = release("d", 1);
    symlinkSync(cur, join(base, "current"), "junction");
    // A link inside releases/ to something outside must stay, and its target untouched.
    const outside = join(root, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "keep"), "1");
    symlinkSync(outside, join(base, "releases", "evil"), "junction");
    const r = archiveOldReleases(base, ops(), { ...style, mac: false, running: cur, previous: prev, now: NOW });
    expect(r.reason).toBeUndefined();
    expect(r.moved.map((m) => m.name).sort()).toEqual(["a", "b"]);
    expect(readdirSync(join(base, "releases")).sort()).toEqual(["c", "d", "evil"]);
    expect(readdirSync(join(base, "old-releases")).sort()).toEqual(["a", "b"]);
    expect(parseMovedAt(readFileSync(join(base, "old-releases", "a", MOVED_AT_FILE), "utf8"))).toBe(NOW);
    expect(existsSync(join(outside, "keep"))).toBe(true);
    // Idempotent.
    expect(archiveOldReleases(base, ops(), { ...style, mac: false, running: cur, previous: prev, now: NOW }).moved).toEqual([]);
  });

  it("does nothing without current, or with current outside releases/", () => {
    release("a");
    release("b");
    release("c");
    expect(archiveOldReleases(base, ops(), { ...style, mac: false, running: null, now: NOW }).reason).toBe("no current link");
    const elsewhere = join(root, "elsewhere");
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, join(base, "current"), "junction");
    expect(archiveOldReleases(base, ops(), { ...style, mac: false, running: null, now: NOW }).reason).toMatch(/outside/);
    expect(readdirSync(join(base, "releases")).sort()).toEqual(["a", "b", "c"]);
  });

  it("refuses an old-releases that is a link out of the base", () => {
    release("a", 100);
    release("b", 90);
    const cur = release("c", 80);
    symlinkSync(cur, join(base, "current"), "junction");
    const trap = join(root, "trap");
    mkdirSync(trap);
    symlinkSync(trap, join(base, "old-releases"), "junction");
    const r = archiveOldReleases(base, ops(), { ...style, mac: false, running: null, now: NOW });
    expect(r.reason).toMatch(/not a directory inside/);
    expect(readdirSync(trap)).toEqual([]);
    expect(readdirSync(join(base, "releases")).sort()).toEqual(["a", "b", "c"]);
  });

  it("skips a release whose move fails (a locked dir on Windows) and goes on", () => {
    release("a", 100);
    release("b", 90);
    release("c", 85);
    const cur = release("d", 80);
    symlinkSync(cur, join(base, "current"), "junction");
    const real = ops();
    const flaky: LauncherOps = { ...real, rename: (from, to) => (from.endsWith(`${style.sep}a`) ? (() => { throw new Error("EBUSY: resource busy or locked"); })() : real.rename(from, to)) };
    const r = archiveOldReleases(base, flaky, { ...style, mac: false, running: null, previous: "c", now: NOW });
    expect(r.moved.map((m) => m.name)).toEqual(["b"]);
    expect(r.skipped).toEqual([{ name: "a", error: "EBUSY: resource busy or locked" }]);
    expect(readdirSync(join(base, "releases")).sort()).toEqual(["a", "c", "d"]);
  });

  it("macOS: unregisters and renames the bundle, marks both dirs not-indexed", () => {
    release("a", 100, true);
    const prev = release("b", 90, true);
    const cur = release("c", 80, true);
    symlinkSync(cur, join(base, "current"), "junction");
    const unregistered: string[] = [];
    const r = archiveOldReleases(base, { ...ops(), unregisterApp: (b) => unregistered.push(b) }, { ...style, mac: true, running: null, previous: prev, now: NOW });
    expect(r.moved.map((m) => m.name)).toEqual(["a"]);
    expect(unregistered).toEqual([join(base, "releases", "a", "Cutex.app")]);
    expect(readdirSync(join(base, "old-releases", "a")).sort()).toEqual([MOVED_AT_FILE, MAC_ARCHIVED_BUNDLE, "cutex"].sort());
    expect(existsSync(join(base, "releases", NO_INDEX_MARKER))).toBe(true);
    expect(existsSync(join(base, "old-releases", NO_INDEX_MARKER))).toBe(true);
  });
});

const launcherCopy = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async original => ({ ...await original<object>(), execFile: launcherCopy }));

describe("syncMacLauncher (real files, cp stands in for clonefile)", () => {
  let root: string;
  let base: string;
  let apps: string;
  const ops = (): LauncherOps => ({ ...nodeReleaseOps(fs, HOST), clone: (from, to) => cpSync(from, to, { recursive: true, verbatimSymlinks: true }) });
  const release = (name: string, recorded: string | null) => {
    const d = join(base, "releases", name);
    mkdirSync(join(d, "Cutex.app", "Contents", "Resources", "app"), { recursive: true });
    writeFileSync(join(d, "Cutex.app", "Contents", "Resources", "app", "package.json"), JSON.stringify({ name: "x", ...(recorded ? { releaseDir: recorded } : {}) }));
    return d;
  };
  const point = (target: string) => {
    rmSync(join(base, "current"), { force: true });
    symlinkSync(target, join(base, "current"), "junction");
  };
  const launcherRelease = () => launcherReleaseDir(readFileSync(join(apps, "Cutex.app", "Contents", "Resources", "app", "package.json"), "utf8"));
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cutex-launcher-test-"));
    base = join(root, "base");
    apps = join(root, "Applications");
    mkdirSync(join(base, "releases"), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("creates, keeps, then refreshes the clone as current moves", () => {
    const a = release("a.noindex", join(base, "releases", "a.noindex"));
    point(a);
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" }).action).toBe("created");
    expect(launcherRelease()).toBe(a);
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" }).action).toBe("current");
    const b = release("b.noindex", join(base, "releases", "b.noindex"));
    point(b);
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "2" }).action).toBe("refreshed");
    expect(launcherRelease()).toBe(b);
    expect(readdirSync(apps)).toEqual(["Cutex.app"]);
  });

  it.each(["sync", "async"] as const)("keeps the previous name available through a renamed bundle switch and interrupted sidecar commit (%s)", async mode => {
    const refresh = async (io: LauncherOps, options: Parameters<typeof syncMacLauncher>[1]) => {
      if (mode === "sync") return syncMacLauncher(io, options);
      return syncMacLauncherAsync(io, options, async (from, to) => io.clone(from, to), async path => io.removeTree(path));
    };
    const previous = release("0.3.0.noindex", join(base, "releases", "0.3.0.noindex"));
    point(previous);
    const options = { launcherDir: apps, baseDir: base, tag: "3" };
    expect((await refresh(ops(), options)).action).toBe("created");
    const bundle = "TethysUNE.app";
    const dest = join(base, "releases", "0.3.1.noindex");
    const dir = join(dest, bundle, "Contents", "Resources", "app");
    mkdirSync(dir, { recursive: true });
    const meta = JSON.stringify({ version: "0.3.1", commit: "a".repeat(40), releasePage: "https://example.org/release" });
    writeFileSync(join(dir, "package.json"), meta);
    point(dest);
    // The macOS launcher code writes POSIX paths (shared/releases.ts macLauncherStyle), also when this test runs on Windows.
    const sidecar = `${apps}/${macLauncherFile(bundle)}`;
    const io = ops();
    const crash = { ...io, rename(from: string, to: string) {
      if (to === sidecar) throw new Error("interrupted");
      io.rename(from, to);
    } };
    expect((await refresh(crash, { ...options, bundle })).action).toBe("failed");
    expect(launcherRelease()).toBe(previous);
    expect(await refresh(io, { ...options, bundle })).toMatchObject({ action: "current", launcher: apps + "/" + bundle });
    expect(readFileSync(join(apps, bundle, "Contents", "Resources", "app", "package.json"), "utf8")).toBe(meta);
    expect(JSON.parse(readFileSync(sidecar, "utf8"))).toEqual({ releaseDir: realpathSync(dest) });
    expect(existsSync(sidecar + ".pending")).toBe(false);
    point(previous);
    expect((await refresh(io, options)).action).toBe("current");
    expect(() => macLauncherFile("../another.app")).toThrow();
  });

  it("refuses mixed generations in one release", () => {
    const d = release("mixed", join(base, "releases", "mixed"));
    mkdirSync(join(d, "TethysUNE.app"));
    point(d);
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "3" }).action).toBe("failed");
    expect(existsSync(apps)).toBe(false);
  });

  it("keeps the old launcher live during async cloning and rechecks current before swapping", async () => {
    const a = release("a", join(base, "releases", "a"));
    const b = release("b", join(base, "releases", "b"));
    point(a);
    const opts = { launcherDir: apps, baseDir: base, tag: "async" };
    const io = ops();
    const remove = async (path: string) => io.removeTree(path);
    const clone = async (from: string, to: string) => io.clone(from, to);
    expect((await syncMacLauncherAsync(io, opts, clone, remove)).action).toBe("created");
    point(b);
    let finish!: () => void;
    const pending = syncMacLauncherAsync(io, opts, async (from, to) => {
      await new Promise<void>(resolve => { finish = resolve; });
      io.clone(from, to);
    }, remove);
    expect(launcherRelease()).toBe(a);
    point(a);
    finish();
    expect((await pending).action).toBe("current");
    expect(launcherRelease()).toBe(a);
    point(b);
    expect((await syncMacLauncherAsync(io, opts, clone, remove)).action).toBe("refreshed");
    expect(launcherRelease()).toBe(b);
    expect(readdirSync(apps)).toEqual(["Cutex.app"]);
  });

  it("terminates only the running copy and waits for its close before removing the incomplete bundle", async () => {
    const { ReleaseMaintenance } = await import("../src/main/releaseMaintenance");
    const a = release("a", join(base, "releases", "a"));
    const b = release("b", join(base, "releases", "b"));
    point(a);
    syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" });
    point(b);
    const maintenance = new ReleaseMaintenance({
      baseDir: base, releaseDir: b, releasesDir: join(base, "releases"), currentLink: join(base, "current"),
      launcher: ["Cutex.app", "Contents", "MacOS", "Cutex"],
    }, () => {});
    vi.spyOn(maintenance, "launcherDir").mockReturnValue(apps);
    const userPath = join(apps, ".Cutex.app.new-user");
    writeFileSync(userPath, "personal");
    const kill = vi.fn();
    let closed!: () => void, copied!: () => void, temporary!: string;
    const started = new Promise<void>(resolve => { copied = resolve; });
    launcherCopy.mockImplementationOnce((_cmd, args, _options, callback) => {
      temporary = args[2];
      mkdirSync(temporary);
      closed = () => callback(null);
      copied();
      return { kill };
    });
    const task = maintenance.syncLauncherAtStartup();
    await started;
    const stopped = maintenance.stopLauncherAtQuit();
    expect(kill).toHaveBeenCalledOnce();
    expect(existsSync(temporary)).toBe(true);
    closed(); // Even a successful close racing quit must not publish.
    await stopped;
    expect(existsSync(temporary)).toBe(false);
    expect(launcherRelease()).toBe(a);
    expect(readFileSync(userPath, "utf8")).toBe("personal");
    await task;
    await maintenance.syncLauncherAtStartup();
    expect(launcherCopy).toHaveBeenCalledOnce();
  });

  it("bounds the quit wait and reclaims an interrupted startup copy on the next start", async () => {
    const { ReleaseMaintenance } = await import("../src/main/releaseMaintenance");
    const current = release("a", join(base, "releases", "a"));
    point(current);
    const start = () => {
      const service = new ReleaseMaintenance({
        baseDir: base, releaseDir: current, releasesDir: join(base, "releases"), currentLink: join(base, "current"),
        launcher: ["Cutex.app", "Contents", "MacOS", "Cutex"],
      }, () => {});
      vi.spyOn(service, "launcherDir").mockReturnValue(apps);
      return service;
    };
    let copied!: () => void, closed!: () => void, temporary!: string;
    const started = new Promise<void>(resolve => { copied = resolve; });
    launcherCopy.mockImplementationOnce((_cmd, args, _options, callback) => {
      temporary = args[2];
      mkdirSync(temporary);
      closed = () => callback(Error("interrupted"));
      copied();
      return { kill: vi.fn() };
    });
    const first = start();
    const task = first.syncLauncherAtStartup();
    await started;
    vi.useFakeTimers();
    try {
      let done = false;
      const stopping = first.stopLauncherAtQuit()!.then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(2499);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      await stopping;
      expect(existsSync(temporary)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    // The prior process exited before its close callback. The next one already has a current launcher.
    ops().clone(join(current, "Cutex.app"), join(apps, "Cutex.app"));
    await start().syncLauncherAtStartup();
    expect(existsSync(temporary)).toBe(false);
    expect(launcherRelease()).toBe(current);
    closed();
    await task;
    expect(launcherRelease()).toBe(current);
  });

  it("does not replace a foreign launcher installed while the startup copy was running", async () => {
    point(release("a", join(base, "releases", "a")));
    const io = ops();
    const result = await syncMacLauncherAsync(io, { launcherDir: apps, baseDir: base, tag: "async" }, async (from, to) => {
      io.clone(from, to);
      mkdirSync(join(apps, "Cutex.app", "Contents"), { recursive: true });
    }, async path => io.removeTree(path));
    expect(result.action).toBe("foreign");
    expect(readdirSync(join(apps, "Cutex.app", "Contents"))).toEqual([]);
    expect(readdirSync(apps)).toEqual(["Cutex.app"]);
  });

  it("leaves another install's Cutex.app alone", () => {
    point(release("a", join(base, "releases", "a")));
    mkdirSync(join(apps, "Cutex.app", "Contents"), { recursive: true });
    writeFileSync(join(apps, "Cutex.app", "Contents", "Info.plist"), "theirs");
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" }).action).toBe("foreign");
    expect(readFileSync(join(apps, "Cutex.app", "Contents", "Info.plist"), "utf8")).toBe("theirs");
    // A clone recorded for another base is foreign too.
    rmSync(join(apps, "Cutex.app"), { recursive: true });
    mkdirSync(join(apps, "Cutex.app", "Contents", "Resources", "app"), { recursive: true });
    writeFileSync(join(apps, "Cutex.app", "Contents", "Resources", "app", "package.json"), JSON.stringify({ releaseDir: "/elsewhere/releases/a" }));
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" }).action).toBe("foreign");
  });

  it("does not clone a release that recorded no releaseDir", () => {
    point(release("old", null));
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" }).action).toBe("noReleaseDir");
    expect(existsSync(apps)).toBe(false);
  });

  it("release packages (no releaseDir in the sealed bundle): clones and records the release in the sidecar", () => {
    const pkg = (version: string) => ({ name: "x", version, commit: "c".repeat(40), releasePage: "https://github.com/example-org/cutex-desktop/releases", releaseDir: null });
    const rel = (name: string, version: string) => {
      const d = join(base, "releases", name);
      mkdirSync(join(d, "Cutex.app", "Contents", "Resources", "app"), { recursive: true });
      writeFileSync(join(d, "Cutex.app", "Contents", "Resources", "app", "package.json"), JSON.stringify(pkg(version)));
      return realpathSync(d);
    };
    const sidecar = () => readFileSync(join(apps, LAUNCHER_INSTALL_FILE), "utf8");
    const a = rel("0.1.0.noindex", "0.1.0");
    point(a);
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" }).action).toBe("created");
    expect(JSON.parse(sidecar())).toEqual({ releaseDir: a });
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" }).action).toBe("current");
    const b = rel("0.1.1.noindex", "0.1.1");
    point(b);
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "2" }).action).toBe("refreshed");
    expect(JSON.parse(sidecar())).toEqual({ releaseDir: b });
    expect(readdirSync(apps).sort()).toEqual([LAUNCHER_INSTALL_FILE, "Cutex.app"]);
    // The clone finds its release through the sidecar while both are the same build.
    const launcherPkg = readFileSync(join(apps, "Cutex.app", "Contents", "Resources", "app", "package.json"), "utf8");
    const readRelease = (dir: string) => { try { return readFileSync(join(dir, "Cutex.app", "Contents", "Resources", "app", "package.json"), "utf8"); } catch { return null; } };
    expect(launcherSidecarRelease(sidecar(), launcherPkg, readRelease)).toBe(b);
    expect(launcherSidecarRelease(JSON.stringify({ releaseDir: a }), launcherPkg, readRelease)).toBeNull();
    expect(launcherSidecarRelease(null, launcherPkg, readRelease)).toBeNull();
    expect(launcherSidecarRelease(sidecar(), JSON.stringify({ commit: "c".repeat(40), version: "0.1.1" }), readRelease)).toBeNull();
  });

  it("leaves a release-package Cutex.app copied in by hand alone (no sidecar of ours)", () => {
    const d = join(base, "releases", "0.1.0.noindex");
    mkdirSync(join(d, "Cutex.app", "Contents", "Resources", "app"), { recursive: true });
    const body = JSON.stringify({ version: "0.1.0", commit: "c".repeat(40), releasePage: "https://github.com/example-org/cutex-desktop/releases", releaseDir: null });
    writeFileSync(join(d, "Cutex.app", "Contents", "Resources", "app", "package.json"), body);
    point(d);
    mkdirSync(join(apps, "Cutex.app", "Contents", "Resources", "app"), { recursive: true });
    writeFileSync(join(apps, "Cutex.app", "Contents", "Resources", "app", "package.json"), body);
    expect(syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" }).action).toBe("foreign");
    expect(existsSync(join(apps, LAUNCHER_INSTALL_FILE))).toBe(false);
  });

  it("restores the old launcher when the swap fails", () => {
    const a = release("a", join(base, "releases", "a"));
    point(a);
    syncMacLauncher(ops(), { launcherDir: apps, baseDir: base, tag: "1" });
    point(release("b", join(base, "releases", "b")));
    const real = ops();
    const failing: LauncherOps = { ...real, rename: (from, to) => (from.includes(".Cutex.app.new-") ? (() => { throw new Error("EPERM"); })() : real.rename(from, to)) };
    expect(syncMacLauncher(failing, { launcherDir: apps, baseDir: base, tag: "2" })).toMatchObject({ action: "failed", error: "EPERM" });
    expect(launcherRelease()).toBe(a);
    expect(readdirSync(apps)).toEqual(["Cutex.app"]);
  });

  it("finds leftover temporaries", () => {
    const staging = [".Cutex.app.new-12", ".Cutex.app.old-9", ".TethysUNE.app.new-12-" + "a".repeat(32)];
    expect(staleLauncherTemps([...staging, ".Cutex.app.new-user", "Cutex.app", "Other.app", ".DS_Store"])).toEqual(staging);
  });

  it("does not overwrite a foreign receipt or a temporary left by another installation", () => {
    point(release("a", join(base, "releases", "a")));
    const opts = { launcherDir: apps, baseDir: base, tag: "22" };
    const tmp = join(apps, ".Cutex.app.new-22");
    mkdirSync(tmp, { recursive: true });
    writeFileSync(join(tmp, "mine"), "keep");
    expect(syncMacLauncher(ops(), opts).action).toBe("failed");
    expect(readFileSync(join(tmp, "mine"), "utf8")).toBe("keep");
    const receipt = join(apps, LAUNCHER_INSTALL_FILE);
    const foreign = JSON.stringify({ releaseDir: "/another/releases/a" });
    writeFileSync(receipt, foreign);
    expect(syncMacLauncher(ops(), { ...opts, tag: "23" }).action).toBe("foreign");
    expect(readFileSync(receipt, "utf8")).toBe(foreign);
  });
});

describe("ReleaseMaintenance (main process, real files)", () => {
  let root: string;
  let base: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cutex-maint-test-"));
    base = join(root, "base");
    mkdirSync(join(base, "releases"), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const layoutFor = (release: string) => ({ baseDir: base, releaseDir: release, releasesDir: join(base, "releases"), currentLink: join(base, "current"), launcher: ["cutex"] });
  const old = (name: string, movedDaysAgo: number, bytes = 1000) => {
    const d = join(base, "old-releases", name);
    mkdirSync(join(d, "sub"), { recursive: true });
    writeFileSync(join(d, "sub", "blob"), Buffer.alloc(bytes));
    writeFileSync(join(d, MOVED_AT_FILE), new Date(Date.now() - movedDaysAgo * 86_400_000).toISOString());
  };

  it("distinguishes a missing archive from a failed read", async () => {
    const { ReleaseMaintenance } = await import("../src/main/releaseMaintenance");
    const maintenance = new ReleaseMaintenance(layoutFor(join(base, "releases", "cur")), () => {});
    expect(await maintenance.measure()).toEqual({ count: 0, bytes: 0 });
    writeFileSync(maintenance.oldReleasesDir, "occupied");
    await expect(maintenance.measure()).rejects.toThrow();
  });

  it("deletes only releases moved more than 30 days ago, all on request, and measures the rest", async () => {
    const { ReleaseMaintenance } = await import("../src/main/releaseMaintenance");
    const cur = join(base, "releases", "cur");
    mkdirSync(cur);
    symlinkSync(cur, join(base, "current"), "junction");
    old("fresh", 2, 2000);
    old("expired", 31);
    const outside = join(root, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "keep"), "1");
    symlinkSync(outside, join(base, "old-releases", "link"), "junction");
    const logs: string[] = [];
    const m = new ReleaseMaintenance(layoutFor(cur), (t) => logs.push(t));
    expect(await m.deleteOld(false)).toEqual({ deleted: ["expired"], failed: [] });
    expect(readdirSync(join(base, "old-releases")).sort()).toEqual(["fresh", "link"]);
    expect(await m.measure()).toEqual({ count: 1, bytes: 2000 + Buffer.byteLength(readFileSync(join(base, "old-releases", "fresh", MOVED_AT_FILE))) });
    expect(await m.deleteOld(true)).toEqual({ deleted: ["fresh"], failed: [] });
    expect(readdirSync(join(base, "old-releases"))).toEqual(["link"]);
    expect(existsSync(join(outside, "keep"))).toBe(true);
    expect(await m.measure()).toEqual({ count: 0, bytes: 0 });
  });
});

describe("sidecarReleaseDir", () => {
  it("reads back the absolute release path syncMacLauncher wrote — POSIX or Windows — and nothing relative", () => {
    const read = (releaseDir: unknown) => sidecarReleaseDir(JSON.stringify({ releaseDir }));
    expect(read("/Users/me/cutex/releases/a")).toBe("/Users/me/cutex/releases/a");
    expect(read("C:\\Users\\me\\cutex\\releases\\a")).toBe("C:\\Users\\me\\cutex\\releases\\a");
    expect(read("D:/cutex/releases/a")).toBe("D:/cutex/releases/a");
    expect(read("\\\\host\\share\\releases\\a")).toBe("\\\\host\\share\\releases\\a");
    for (const bad of ["releases/a", "C:releases", "\\releases", "", 7, null]) expect(read(bad)).toBeNull();
    expect(sidecarReleaseDir("not json")).toBeNull();
    expect(sidecarReleaseDir(null)).toBeNull();
  });
});
