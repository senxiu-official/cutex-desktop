import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, linkSync, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { assertReleaseExecutable } from "./binaryUpdate";
import type { LauncherEntriesSnapshot } from "./launcherEntries";
import { launcherSegments } from "../shared/binaryUpdate";
import { isDirectChild, samePath } from "../shared/releases";
import type { InstallLayout } from "../shared/update";

export const UPDATE_PENDING_FILE = "update-pending.json";
const phases = ["switching", "launching", "starting", "confirmed", "rollback", "rolledBack"] as const;

interface ReleaseLauncher {
  dir: string;
  launcher: string[];
  version: string;
}

export interface PendingUpdate {
  id: string;
  from: ReleaseLauncher;
  to: ReleaseLauncher;
  phase: typeof phases[number];
  entries: LauncherEntriesSnapshot | null;
  legacy?: true;
  error?: string;
}

const win = process.platform === "win32";

/** Windows codes of a file or link another process holds for a moment (virus scanner, indexer). */
const BUSY_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
/**
 * Windows: replacing update-pending.json right after its first record was published (hard link, then the temporary
 * name unlinked) failed with EPERM for about 1.3 s in 2–4 % of tries on EVA (owner 2026-12-30, 6cae1fb → beeda97).
 * The switch is synchronous: retry with a short backoff, up to this long in total.
 */
export const BUSY_RETRY_MS = 3000;
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Run a filesystem step; on Windows retry it while it fails as busy, then throw the last error. */
export function retryWhileBusy<T>(step: () => T, opts: { platform?: string; budgetMs?: number; sleep?: (ms: number) => void; now?: () => number } = {}): T {
  if ((opts.platform ?? switchFs.platform) !== "win32") return step();
  const budget = opts.budgetMs ?? BUSY_RETRY_MS;
  const sleep = opts.sleep ?? switchFs.sleep;
  const now = opts.now ?? switchFs.now;
  const start = now();
  for (let wait = 10; ; wait = Math.min(wait * 2, 250)) {
    try {
      return step();
    } catch (error) {
      const left = budget - (now() - start);
      if (!BUSY_CODES.has((error as NodeJS.ErrnoException).code ?? "") || left <= 0) throw error;
      sleep(Math.min(wait, left));
    }
  }
}

/** The steps a scanner can hold up, and the clock of their retries (tests replace them). */
export const switchFs = { renameSync, linkSync, rmdirSync, symlinkSync, platform: process.platform as string, sleep: pause, now: () => Date.now() };

function lstatIfPresent(path: string) {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export function releaseLayout(layout: InstallLayout, release: ReleaseLauncher, requireExecutable = false, platform = process.platform): InstallLayout {
  const windows = platform === "win32";
  const root = realpathSync(layout.baseDir);
  const releaseRoot = realpathSync(layout.releasesDir);
  const dir = release.dir;
  const goodLauncher = [false, true].some((renamed) => {
    const segments = launcherSegments(platform, renamed);
    return Array.isArray(release.launcher) && release.launcher.length === segments.length &&
      segments.every((part, i) => typeof release.launcher[i] === "string" && samePath(release.launcher[i]!, part, windows));
  });
  if (!goodLauncher || typeof dir !== "string" || !samePath(join(root, "releases"), releaseRoot, windows) ||
      !samePath(resolve(dir), dir, windows) || !isDirectChild(releaseRoot, dir, windows)) {
    throw new Error(`invalid release in update for ${layout.baseDir}: ${release.dir}`);
  }
  if (requireExecutable) {
    if (!samePath(realpathSync(dir), dir, windows)) throw new Error(`release is not a directory of this install: ${dir}`);
    assertReleaseExecutable(dir, release.launcher, windows);
  }
  const launcherBundle = layout.launcherBundle && join(dirname(layout.launcherBundle), release.launcher[0]!);
  return { ...layout, releaseDir: dir, launcher: release.launcher, ...(launcherBundle ? { launcherBundle } : {}) };
}

export function currentTarget(layout: InstallLayout): string | null {
  const st = lstatIfPresent(layout.currentLink);
  if (!st) return null;
  if (!st.isSymbolicLink()) throw new Error(`${layout.currentLink} is not an install link`);
  try {
    return realpathSync(layout.currentLink);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return resolve(dirname(layout.currentLink), readlinkSync(layout.currentLink));
  }
}

export function readPendingUpdate(layout: InstallLayout, platform = process.platform): PendingUpdate | null {
  const windows = platform === "win32";
  const path = join(layout.baseDir, UPDATE_PENDING_FILE);
  const st = lstatIfPresent(path);
  if (!st) return null;
  if (!st.isFile()) throw new Error(`invalid update record at ${path}`);
  const pending = JSON.parse(readFileSync(path, "utf8")) as PendingUpdate;
  if (!pending || typeof pending.id !== "string" || !/^[a-f0-9-]{36}$/.test(pending.id) ||
      !phases.includes(pending.phase) || !pending.from || !pending.to ||
      typeof pending.from.version !== "string" || typeof pending.to.version !== "string" ||
      (pending.entries !== null && (typeof pending.entries !== "object" || Array.isArray(pending.entries)))) {
    throw new Error(`invalid update record at ${path}`);
  }
  const from = releaseLayout(layout, pending.from, false, platform);
  const to = releaseLayout(layout, pending.to, false, platform);
  if (samePath(from.releaseDir, to.releaseDir, windows) ||
      (!!pending.entries !== !samePath(from.launcher.join("/"), to.launcher.join("/"), windows))) {
    throw new Error(`invalid release pair in update record at ${path}`);
  }
  return pending;
}

function flushInstallDir(dir: string): void {
  if (win) return;
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

export function writePendingUpdate(layout: InstallLayout, pending: PendingUpdate, initial = false): void {
  const path = join(layout.baseDir, UPDATE_PENDING_FILE);
  const temp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(pending), { flag: "wx", mode: 0o600, flush: true });
  try {
    if (initial) {
      // Publish the first record only if another process has not already started a switch.
      retryWhileBusy(() => switchFs.linkSync(temp, path));
    } else {
      retryWhileBusy(() => switchFs.renameSync(temp, path));
    }
  } finally {
    // Best effort: a leftover temporary file must not hide whether the record was published.
    try {
      if (lstatIfPresent(temp)) unlinkSync(temp);
    } catch {
      // ignored
    }
  }
  flushInstallDir(layout.baseDir);
}

/** Temporary files of journal writes that did not finish (or could not be removed); call only with no record. */
export function cleanPendingTemps(baseDir: string): void {
  let names: string[];
  try {
    names = readdirSync(baseDir);
  } catch {
    return;
  }
  const temp = /^update-pending\.json\.[0-9a-f-]{36}\.tmp$/;
  for (const name of names) {
    if (!temp.test(name)) continue;
    try {
      if (lstatSync(join(baseDir, name)).isFile()) unlinkSync(join(baseDir, name));
    } catch {
      // A file another process holds stays until the next start.
    }
  }
}

export function clearPendingUpdate(layout: InstallLayout): void {
  unlinkSync(join(layout.baseDir, UPDATE_PENDING_FILE));
  flushInstallDir(layout.baseDir);
}

/** Switch only the recorded installation. Windows can resume the junction remove/create gap. */
export function pointCurrent(layout: InstallLayout, pending: PendingUpdate, rollback: boolean): void {
  const target = releaseLayout(layout, rollback ? pending.from : pending.to, true).releaseDir;
  const current = currentTarget(layout);
  if (current && samePath(current, target, win)) return;
  const previous = (rollback ? pending.to : pending.from).dir;
  if (current ? !samePath(current, previous, win) : !win) {
    throw new Error(`the install link ${layout.currentLink} no longer points to this update's releases`);
  }
  if (win) {
    if (current) retryWhileBusy(() => switchFs.rmdirSync(layout.currentLink));
    retryWhileBusy(() => switchFs.symlinkSync(target, layout.currentLink, "junction"));
  } else {
    const temp = `${layout.currentLink}.new-${pending.id}`;
    const st = lstatIfPresent(temp);
    if (st) {
      if (!st.isSymbolicLink() || ![pending.from.dir, pending.to.dir].includes(realpathSync(temp))) {
        throw new Error(`unrecognised temporary install link ${temp}`);
      }
      unlinkSync(temp);
    }
    symlinkSync(target, temp);
    renameSync(temp, layout.currentLink);
  }
  flushInstallDir(layout.baseDir);
}
