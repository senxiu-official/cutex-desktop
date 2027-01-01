import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findMacLauncherRelease } from "../src/main/updateMacLauncher";
import { readPendingUpdate, UPDATE_PENDING_FILE, writePendingUpdate, type PendingUpdate } from "../src/main/updateSwitch";
import { launcherSegments } from "../src/shared/binaryUpdate";
import { macLauncherFile, nodeReleaseOps, syncMacLauncher } from "../src/shared/releases";
import type { InstallLayout } from "../src/shared/update";

const electron = vi.hoisted(() => ({ appPath: "", userData: "" }));
vi.mock("electron", () => ({
  app: { isPackaged: true, getAppPath: () => electron.appPath, getPath: () => electron.userData },
}));
vi.mock("node:child_process", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:child_process")>(),
  execFileSync(command: string, args: string[]) {
    if (command === "/usr/bin/codesign" && args[0] === "--verify") return "";
    if (command !== "/usr/bin/plutil") throw new Error("unexpected system command");
    return args[1] === "CFBundleIdentifier" ? "dev.cutex.desktop" : "TethysUNE";
  },
}));

const style = { sep: "/" as const, win: false };
const ref = "d303b201-7899-4cdd-8405-940a5e0ac001";
const info = { commit: "a".repeat(40), version: "0.3.1", releasePage: "https://github.com/example-org/tethys-une/releases", sourceDir: null, nodeDir: null };
let root: string;
let apps: string;
let layout: InstallLayout;
let operation: PendingUpdate;
let execPath: string;
let staged: string;
let committed: string;
const verify = vi.fn((_layout: InstallLayout, _receipt: "pending" | "committed") => true);

function writeRelease(dir: string, launcher: string[], pkg: unknown): void {
  const bundle = join(dir, launcher[0]!, "Contents");
  fs.mkdirSync(join(bundle, "Resources", "app"), { recursive: true });
  fs.mkdirSync(join(bundle, "MacOS"), { recursive: true });
  fs.mkdirSync(join(bundle, "_CodeSignature"), { recursive: true });
  fs.writeFileSync(join(dir, ...launcher), "test executable", { mode: 0o755 });
  fs.writeFileSync(join(bundle, "Resources", "app", "package.json"), JSON.stringify(pkg));
  fs.writeFileSync(join(bundle, "_CodeSignature", "CodeResources"), JSON.stringify(pkg));
}

function pointAt(dir: string): void {
  fs.rmSync(layout.currentLink, { force: true });
  fs.symlinkSync(dir, layout.currentLink, "dir");
}

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "desktop-mac-recovery-")));
  apps = join(root, "Applications");
  const baseDir = join(root, "迁移 with space");
  const releasesDir = join(baseDir, "releases");
  const from = { dir: join(releasesDir, "0.3.0.noindex"), launcher: launcherSegments("darwin", false), version: "0.3.0" };
  const to = { dir: join(releasesDir, "0.3.1.noindex"), launcher: launcherSegments("darwin", true), version: info.version };
  const launcherBundle = join(apps, to.launcher[0]!);
  layout = { baseDir, releaseDir: to.dir, releasesDir, currentLink: join(baseDir, "current"), launcher: to.launcher, launcherBundle };
  operation = {
    id: ref, from, to, phase: "switching",
    entries: {
      schema: 1, base: baseDir, previous: from.dir, next: to.dir, beforeName: from.launcher.join("/"), afterName: to.launcher.join("/"),
      config: null, data: apps, desktop: join(apps, "Desktop"),
      entries: { kind: "darwin", mac: { directory: apps, hadPrevious: true, hadNext: false, loginEnabled: false } },
    },
  };
  writeRelease(from.dir, from.launcher, { ...info, version: from.version });
  writeRelease(to.dir, to.launcher, info);
  pointAt(to.dir);
  writePendingUpdate(layout, operation, true);
  writeRelease(apps, to.launcher, info);
  execPath = join(apps, ...to.launcher);
  committed = join(apps, macLauncherFile(to.launcher[0]!));
  staged = committed + ".pending";
  fs.writeFileSync(staged, JSON.stringify({ releaseDir: to.dir }));
  verify.mockReset().mockReturnValue(true);
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it.runIf(process.platform !== "win32")("finds the same installation journal on cold start and resumes the sidecar commit", () => {
  const cold = findMacLauncherRelease(execPath, info, verify);
  expect(cold).toEqual({ layout, pendingId: ref });
  expect(verify).toHaveBeenCalledWith(layout, "pending");
  expect(fs.existsSync(committed)).toBe(false);
  expect(readPendingUpdate(layout, "darwin")).toMatchObject({ id: ref, phase: "switching" });

  const replay = syncMacLauncher(nodeReleaseOps(fs, style), {
    launcherDir: apps, baseDir: layout.baseDir, bundle: operation.to.launcher[0], tag: ref,
  });
  expect(replay.action).toBe("current");
  expect(fs.existsSync(staged)).toBe(false);
  expect(findMacLauncherRelease(execPath, info, verify)).toEqual({ layout });
});

it.runIf(process.platform !== "win32")("starts the updater from the staged macOS clone and resumes the original operation", async () => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  const exec = Object.getOwnPropertyDescriptor(process, "execPath")!;
  Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  Object.defineProperty(process, "execPath", { ...exec, value: execPath });
  vi.stubEnv("TETHYS_UNE_DESKTOP_SHORTCUT_ROOT", apps);
  electron.appPath = join(layout.launcherBundle!, "Contents", "Resources", "app");
  electron.userData = join(root, "userData");
  fs.mkdirSync(electron.userData);
  try {
    vi.resetModules();
    const { Updater } = await import("../src/main/updater");
    const transport = vi.fn(async () => { throw new Error("cold recovery must not make a network request"); });
    const updater = new Updater(() => {}, null, { transport });
    expect(updater.releaseDir()).toBe(operation.to.dir);
    expect(updater.recoverLaunch()).toBe(true);
    expect(readPendingUpdate(layout, "darwin")).toMatchObject({ id: ref, phase: "starting" });
    expect(fs.existsSync(staged)).toBe(false);
    expect(fs.readFileSync(committed, "utf8")).toContain(operation.to.dir);
    expect(fs.realpathSync(layout.currentLink)).toBe(operation.to.dir);
    expect(transport).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(process, "platform", platform);
    Object.defineProperty(process, "execPath", exec);
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

it.runIf(process.platform !== "win32")("locates a rollback journal even after current has been restored", () => {
  pointAt(operation.from.dir);
  writePendingUpdate(layout, { ...operation, phase: "rollback" });
  expect(findMacLauncherRelease(execPath, info, verify)).toEqual({ layout, pendingId: ref });
  expect(fs.existsSync(staged)).toBe(true);
});

it.runIf(process.platform !== "win32")("refuses forged, linked or conflicting receipts and a journal for another target or launcher scope", () => {
  const reject = () => {
    expect(findMacLauncherRelease(execPath, info, verify)).toMatchObject({ reason: expect.stringContaining("previous working launcher") });
    expect(verify).not.toHaveBeenCalled();
    expect(fs.existsSync(committed)).toBe(false);
  };
  const foreign = join(root, "other", "releases", "0.3.1.noindex");
  writeRelease(foreign, operation.to.launcher, info);
  fs.writeFileSync(staged, JSON.stringify({ releaseDir: foreign }));
  reject();
  const alias = join(layout.releasesDir, "linked.noindex");
  fs.symlinkSync(operation.to.dir, alias, "dir");
  fs.writeFileSync(staged, JSON.stringify({ releaseDir: alias }));
  reject();
  fs.rmSync(staged);
  const unrelated = join(apps, ".foreign");
  fs.writeFileSync(unrelated, JSON.stringify({ releaseDir: operation.to.dir }));
  fs.symlinkSync(unrelated, staged);
  reject();
  fs.rmSync(staged);
  fs.writeFileSync(staged, JSON.stringify({ releaseDir: operation.to.dir }));
  pointAt(operation.from.dir);
  reject();
  pointAt(operation.to.dir);
  const entries = operation.entries!;
  const mac = entries.entries;
  if (mac.kind !== "darwin") throw new Error("not a macOS test fixture");
  writePendingUpdate(layout, { ...operation, entries: { ...entries, entries: { ...mac, mac: { ...mac.mac, directory: join(root, "another-launcher-dir") } } } });
  reject();
  fs.rmSync(join(layout.baseDir, UPDATE_PENDING_FILE));
  reject();
  writePendingUpdate(layout, operation, true);
  fs.writeFileSync(committed, JSON.stringify({ releaseDir: foreign }));
  expect(findMacLauncherRelease(execPath, info, verify)).toHaveProperty("reason");
  expect(verify).not.toHaveBeenCalled();
  expect(fs.readFileSync(committed, "utf8")).toContain(foreign);
});

it.runIf(process.platform !== "win32")("keeps the journal and both launch paths when clone verification fails", () => {
  verify.mockReturnValue(false);
  expect(findMacLauncherRelease(execPath, info, verify)).toHaveProperty("reason");
  expect(verify).toHaveBeenCalledOnce();
  expect(fs.realpathSync(layout.currentLink)).toBe(operation.to.dir);
  expect(fs.existsSync(staged)).toBe(true);
  expect(fs.existsSync(committed)).toBe(false);
  expect(fs.existsSync(join(operation.from.dir, ...operation.from.launcher))).toBe(true);
  expect(readPendingUpdate(layout, "darwin")?.id).toBe(ref);
});
