// Old-release housekeeping of a portable install (the decisions and guards: src/shared/releases.ts):
// move all releases but current's target + the previous one to <base>/old-releases, delete archived
// ones 30 days after the move (or all of them from Settings → 更新与诊断), measure what is left, and on
// macOS keep the launcher clone ~/Applications/Cutex.app on current's bundle.
import { execFile, execFileSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { desktopEnv } from "../shared/productEnv";
import { isSideInstance } from "../shared/loginItem";
import type { InstallLayout } from "../shared/update";
import {
  archiveOldReleases,
  DELETING_SUFFIX,
  isDirectChild,
  MAC_BUNDLES,
  MOVED_AT_FILE,
  nodeReleaseOps,
  OLD_RELEASES_DIR,
  oldReleasesToDelete,
  parseMovedAt,
  syncMacLauncher,
  syncMacLauncherAsync,
  type ArchiveResult,
  type LauncherAction,
  type LauncherOps,
  type PathStyle,
} from "../shared/releases";

const WIN = process.platform === "win32";
const MAC = process.platform === "darwin";
const STYLE: PathStyle = WIN ? { sep: "\\", win: true } : { sep: "/", win: false };

export interface OldReleasesSummary {
  count: number;
  bytes: number;
  partialCode?: "EPERM" | "EACCES";
}

export async function legacyAppRoots(installed: string | null, ...parts: string[]) {
  const roots: { dir: string; label: string }[] = [];
  if (!installed) return roots;
  const parent = dirname(installed);
  const archived = join(dirname(parent), OLD_RELEASES_DIR);
  const resourcePaths = MAC
    ? MAC_BUNDLES.flatMap(bundle => [[bundle, "Contents", "Resources"], [bundle + ".old", "Contents", "Resources"]])
    : [["resources"]];
  for (const base of [parent, archived]) {
    const entries = await readdir(base, { withFileTypes: true }).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return [];
    });
    for (const entry of entries) {
      if (!entry.isDirectory() || join(base, entry.name) === installed) continue;
      if (base === archived && entry.name.endsWith(DELETING_SUFFIX)) continue;
      for (const resources of resourcePaths) {
        const path = join(base, entry.name, ...resources, "app", ...parts);
        const info = await lstat(path).catch(error => { if (error.code !== "ENOENT") throw error; return null; });
        if (info) roots.push({ dir: path, label: [base === parent ? "releases" : OLD_RELEASES_DIR, entry.name, ...resources].join("/") });
      }
    }
  }
  return roots;
}

export class ReleaseMaintenance {
  private readonly ops: LauncherOps;
  private launcherTask: Promise<void> | null = null;
  private copying: ChildProcess | null = null;
  private quitting = false;

  constructor(
    private readonly layout: InstallLayout,
    private readonly log: (text: string) => void,
  ) {
    this.ops = nodeReleaseOps(fs, STYLE, (command, args) => void execFileSync(command, args, { stdio: "ignore", timeout: 60_000 }));
  }

  get oldReleasesDir(): string {
    return join(this.layout.baseDir, OLD_RELEASES_DIR);
  }

  /** Move releases other than current's target, the running one and `previous` to old-releases/. */
  archive(previous: string | null): ArchiveResult {
    const result = archiveOldReleases(this.layout.baseDir, this.ops, { ...STYLE, mac: MAC, running: this.layout.releaseDir, previous, now: Date.now() });
    if (result.reason) this.log(`old releases: not archived (${result.reason})`);
    for (const m of result.moved) this.log(`old releases: moved ${m.name} to ${m.to}`);
    for (const s of result.skipped) this.log(`old releases: kept ${s.name} for now (${s.error})`);
    return result;
  }

  /**
   * Delete archived releases: those moved more than 30 days ago (`all`: every one). Each is renamed to
   * `<name>.deleting` first (on Windows a locked dir fails here, whole) and then removed; a failure
   * leaves it for the next run.
   */
  async deleteOld(all: boolean): Promise<{ deleted: string[]; failed: string[] }> {
    const out = { deleted: [] as string[], failed: [] as string[] };
    const oldDir = this.oldReleasesDir;
    const realBase = this.ops.realpath(this.layout.baseDir);
    const realOld = this.ops.realpath(oldDir);
    if (!realBase || !realOld) return out;
    if (!isDirectChild(realBase, realOld, STYLE.win)) {
      this.log(`old releases: ${oldDir} is not a directory inside ${this.layout.baseDir}; not deleting`);
      return out;
    }
    let entries;
    try {
      entries = this.ops.list(oldDir).map((e) => ({ ...e, movedAtMs: e.kind === "dir" ? parseMovedAt(this.ops.readFile(join(oldDir, e.name, MOVED_AT_FILE))) : null }));
    } catch {
      return out;
    }
    for (const name of oldReleasesToDelete(entries, Date.now(), { all })) {
      let path = join(oldDir, name);
      const real = this.ops.realpath(path);
      const st = await lstat(path).catch(() => null);
      if (!real || !st || st.isSymbolicLink() || !st.isDirectory() || !isDirectChild(realOld, real, STYLE.win)) continue;
      try {
        if (!name.endsWith(DELETING_SUFFIX)) {
          const target = this.ops.exists(path + DELETING_SUFFIX) ? `${path}-${Date.now()}${DELETING_SUFFIX}` : path + DELETING_SUFFIX;
          this.ops.rename(path, target);
          path = target;
        }
        await rm(path, { recursive: true, force: true, maxRetries: 2 });
        out.deleted.push(name);
      } catch (error) {
        out.failed.push(name);
        this.log(`old releases: could not delete ${name} now (${error instanceof Error ? error.message : String(error)}); retrying later`);
      }
    }
    if (out.deleted.length) this.log(`old releases: deleted ${out.deleted.join(", ")}${all ? " (on request)" : " (moved more than 30 days ago)"}`);
    return out;
  }

  /** Archived releases and their size on disk (files only; links are not followed). */
  async measure(): Promise<OldReleasesSummary> {
    const oldDir = this.oldReleasesDir;
    let names: fs.Dirent[];
    try {
      names = await readdir(oldDir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return { count: 0, bytes: 0 };
    }
    let bytes = 0;
    let partialCode: OldReleasesSummary["partialCode"];
    const skippedChild = (error: unknown) => {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return;
      if (code !== "EPERM" && code !== "EACCES") throw error;
      if (!partialCode) this.log(`old releases: incomplete size, inaccessible entries skipped (${code})`);
      partialCode ??= code;
    };
    const walk = async (dir: string): Promise<void> => {
      let entries: fs.Dirent[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        skippedChild(error);
        return;
      }
      for (const e of entries) {
        const path = join(dir, e.name);
        if (e.isDirectory()) await walk(path);
        else if (e.isFile()) bytes += (await lstat(path).catch(error => {
          skippedChild(error);
          return null;
        }))?.size ?? 0;
      }
    };
    const dirs = names.filter((e) => e.isDirectory() && !e.name.startsWith("."));
    for (const d of dirs) await walk(join(oldDir, d.name));
    return { count: dirs.length, bytes, ...(partialCode ? { partialCode } : {}) };
  }

  /**
   * macOS: where the launcher clone lives — `CUTEX_DESKTOP_SHORTCUT_ROOT` (stands in for ~/Applications),
   * else ~/Applications; side instances with their own userData leave it alone (null).
   */
  launcherDir(): string | null {
    if (!MAC) return null;
    const scratch = desktopEnv(process.env, "SHORTCUT_ROOT");
    if (scratch) return scratch;
    return isSideInstance(process.env) ? null : join(homedir(), "Applications");
  }

  syncLauncherAtStartup(): Promise<void> {
    if (this.launcherTask) return this.launcherTask;
    const dir = this.launcherDir();
    if (this.quitting || !dir) return Promise.resolve();
    this.launcherTask = this.refreshLauncher(dir).finally(() => { this.launcherTask = null; });
    return this.launcherTask;
  }

  /** Kill only our own cp. Its close callback precedes the staged bundle's removal in
   * syncMacLauncherAsync. Let quit proceed after a bounded wait if the filesystem hangs. */
  stopLauncherAtQuit(): Promise<void> | null {
    if (this.quitting) return null;
    this.quitting = true;
    const pending = this.launcherTask;
    if (!pending) return null;
    try { this.copying?.kill("SIGKILL"); } catch { /* Already gone. */ }
    return new Promise<void>(resolve => {
      const timer = setTimeout(() => resolve(), 2500);
      const done = () => { clearTimeout(timer); resolve(); };
      void pending.then(done, done);
    });
  }

  // A shared Applications directory may contain other installations' temporary
  // bundles. Only reclaim a private copy directory recorded by this install.
  private async reclaimCopy(dir: string, record: string): Promise<void> {
    try {
      const { name, identity } = JSON.parse(await readFile(record, "utf8"));
      if (typeof name !== "string" || !/^\.launcher-copy-[0-9a-f]{32}$/.test(name)) return;
      const stage = join(dir, name);
      const info = await lstat(stage, { bigint: true });
      if (info.isDirectory() && identity === `${info.dev}:${info.ino}:${info.birthtimeNs}`) {
        await rm(stage, { recursive: true, force: true });
      }
    } catch { /* Missing or unverified leftovers are left alone. */ }
  }

  private async refreshLauncher(dir: string): Promise<void> {
    const remove = (path: string) => rm(path, { recursive: true, force: true });
    const layout = this.layout;
    const bundle = layout.launcher[0];
    // A different install may own a similarly named temporary bundle.
    if (this.quitting || !MAC_BUNDLES.some(name => name === bundle)
      || layout.launcher.join("/") !== bundle + "/Contents/MacOS/" + bundle!.slice(0, -4)
      || this.ops.realpath(layout.currentLink) !== this.ops.realpath(layout.releaseDir)) return;
    const record = join(layout.baseDir, ".launcher-copy.json");
    await this.reclaimCopy(dir, record);
    if (this.quitting) return;
    const result = await syncMacLauncherAsync(this.ops, {
      launcherDir: dir, baseDir: this.layout.baseDir, bundle, tag: `${process.pid}-${randomBytes(16).toString("hex")}`,
    }, async (from, to) => {
      const name = ".launcher-copy-" + randomBytes(16).toString("hex");
      const stage = join(dir, name);
      const copy = join(stage, "bundle");
      await mkdir(stage, { mode: 0o700 });
      try {
        const info = await lstat(stage, { bigint: true });
        const identity = `${info.dev}:${info.ino}:${info.birthtimeNs}`;
        const draft = join(layout.baseDir, name);
        await writeFile(draft, JSON.stringify({ name, identity }), { flag: "wx", mode: 0o600 });
        await rename(draft, record);
        if (this.quitting) throw Error("launcher copy cancelled");
        await new Promise<void>((resolve, reject) => {
          this.copying = execFile("/bin/cp", ["-cR", from, copy], { timeout: 60_000 }, error => {
            this.copying = null;
            if (error) reject(error);
            else resolve();
          });
        });
        if (this.quitting) throw Error("launcher copy cancelled");
        await rename(copy, to);
      } finally {
        await remove(stage).catch(() => {});
        await rm(record, { force: true }).catch(() => {});
      }
      if (this.quitting) throw Error("launcher copy cancelled");
    }, remove);
    this.logLauncher(result);
  }

  /** macOS: make `<launcherDir>/Cutex.app` a clone of current's bundle; the launcher path when it is current. */
  syncLauncher(layout: InstallLayout = this.layout): { action: LauncherAction; launcher: string } | null {
    const dir = this.launcherDir();
    if (!dir) return null;
    const bundle = layout.launcher[0];
    if (layout.baseDir !== this.layout.baseDir || !MAC_BUNDLES.some(name => name === bundle)
      || layout.launcher.join("/") !== bundle + "/Contents/MacOS/" + bundle!.slice(0, -4)
      || this.ops.realpath(layout.currentLink) !== this.ops.realpath(layout.releaseDir)) return null;
    // Another installation can share ~/Applications. A temporary name alone
    // is insufficient proof of ownership, including after a crash or PID reuse.
    const result = syncMacLauncher(this.ops, { launcherDir: dir, baseDir: layout.baseDir, bundle, tag: process.pid + "-" + Date.now() });
    this.logLauncher(result);
    return result;
  }

  private logLauncher(result: ReturnType<typeof syncMacLauncher>): void {
    if (result.action === "created" || result.action === "refreshed") this.log(`launcher ${result.launcher} ${result.action} from current`);
    else if (result.action === "foreign") this.log(`launcher ${result.launcher} belongs to another install; left alone`);
    else if (result.action === "failed") this.log(`launcher ${result.launcher} not updated: ${result.error ?? "unknown"}`);
  }
}
