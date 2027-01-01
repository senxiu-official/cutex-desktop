import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { launcherSegments } from "../shared/binaryUpdate";
import { bundlePackageJson, launcherSidecarRelease, macLauncherFile, sidecarReleaseDir } from "../shared/releases";
import { parseReleaseInfo, resolveInstallLayout, type InstallLayout } from "../shared/update";
import { verifyMacLauncherClone } from "./macLauncherEntries";
import { currentTarget, readPendingUpdate, releaseLayout } from "./updateSwitch";

const style = { sep: "/" as const, win: false };
const recoveryHint = "The macOS launcher update could not be verified. Open the previous working launcher for this installation to recover the update.";

function readReceipt(path: string): string | null {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 4096) throw new Error("invalid launcher receipt");
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}

function layoutFromReceipt(exec: string, receipt: string | null): InstallLayout | null {
  const dir = sidecarReleaseDir(receipt);
  if (!dir || !isAbsolute(dir) || realpathSync(dir) !== dir) return null;
  const layout = resolveInstallLayout(exec, "/", dir);
  if ("reason" in layout || !layout.launcherBundle || layout.releaseDir !== dir ||
      layout.releasesDir !== join(layout.baseDir, "releases")) return null;
  return layout;
}

function matchesBuild(layout: InstallLayout, receipt: string | null, ownPackageJson: string): boolean {
  const path = bundlePackageJson(style, join(layout.releaseDir, layout.launcher[0]!));
  return realpathSync(path) === path &&
    launcherSidecarRelease(receipt, ownPackageJson, () => readFileSync(path, "utf8")) === layout.releaseDir;
}

/** A staged receipt is a discovery hint. Only the matching installation transaction can authorize replay. */
export function findMacLauncherRelease(
  exec: string,
  ownPackage: unknown,
  verify = verifyMacLauncherClone,
): { layout: InstallLayout; pendingId?: string } | { reason: string } | null {
  const parts = exec.split("/");
  const segments = parts.slice(-4);
  if (!isAbsolute(exec) || ![false, true].some((renamed) => launcherSegments("darwin", renamed).every((part, i) => part === segments[i]))) return null;
  const directory = parts.slice(0, -4).join("/") || "/";
  const committedPath = join(directory, macLauncherFile(segments[0]!));
  const ownPackageJson = JSON.stringify(ownPackage ?? null);

  try {
    const staged = readReceipt(committedPath + ".pending");
    const committed = readReceipt(committedPath);
    if (staged === null) {
      const layout = layoutFromReceipt(exec, committed);
      return layout && matchesBuild(layout, committed, ownPackageJson) ? { layout } : null;
    }

    const target = layoutFromReceipt(exec, staged);
    if (!target) return { reason: recoveryHint };
    const pending = readPendingUpdate(target, "darwin");
    const active = currentTarget(target);
    const rollingBack = pending?.phase === "rollback" || pending?.phase === "rolledBack";
    const info = parseReleaseInfo(ownPackage);
    if (!pending || "reason" in info || target.releaseDir !== pending.to.dir ||
        target.launcher.join("/") !== pending.to.launcher.join("/") ||
        (active !== pending.to.dir && !(rollingBack && active === pending.from.dir))) {
      return { reason: recoveryHint };
    }

    const snapshot = pending.entries;
    if (snapshot && (snapshot.schema !== 1 || snapshot.base !== target.baseDir ||
        snapshot.previous !== pending.from.dir || snapshot.next !== pending.to.dir ||
        snapshot.beforeName !== pending.from.launcher.join("/") || snapshot.afterName !== pending.to.launcher.join("/") ||
        snapshot.entries?.kind !== "darwin" || snapshot.entries.mac?.directory !== dirname(target.launcherBundle!))) {
      return { reason: recoveryHint };
    }

    // During same-name updates the former clone and its receipt may still be in place.
    // A conflicting receipt from a third release cannot establish this clone's owner.
    const committedDir = sidecarReleaseDir(committed);
    const isPredecessor = committedDir === pending.from.dir && snapshot === null;
    if (committed !== null && committedDir !== target.releaseDir && !isPredecessor) return { reason: recoveryHint };
    if (info.version === pending.to.version && matchesBuild(target, staged, ownPackageJson)) {
      releaseLayout(target, pending.to, true, "darwin");
      if (verify(target, "pending")) return { layout: target, pendingId: pending.id };
    }
    if (isPredecessor && info.version === pending.from.version) {
      const previous = layoutFromReceipt(exec, committed);
      if (previous && matchesBuild(previous, committed, ownPackageJson)) {
        releaseLayout(previous, pending.from, true, "darwin");
        if (verify(previous, "committed")) return { layout: previous, pendingId: pending.id };
      }
    }
    return { reason: recoveryHint };
  } catch {
    return { reason: recoveryHint };
  }
}
