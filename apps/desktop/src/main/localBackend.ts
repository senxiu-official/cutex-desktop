import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, realpath } from "node:fs/promises";
import { posix, win32 } from "node:path";

async function digest(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

/**
 * Match a single managed Core installation, never a PATH hit or an Electron
 * launcher with the same name. Candidates come from the caller's scope (an
 * isolated run must not supply real default roots). No service or CLI probes.
 */
export async function findLocalBackend(candidates: readonly string[], platform: NodeJS.Platform = process.platform):
  Promise<{ base: string; exe: string } | undefined> {
  if (platform !== "win32" && platform !== "linux") return;
  const windows = platform === "win32";
  const path = windows ? win32 : posix;
  const key = (value: string) => windows ? path.normalize(value).toLowerCase() : value;
  const direct = async (file: string) => key(await realpath(file)) === key(file);
  const regular = async (file: string) => (await lstat(file)).isFile() && await direct(file);
  try {
    let base: string | undefined;
    for (const candidate of candidates) {
      if (!path.isAbsolute(candidate) || candidate.split(/[\\/]/).includes("..") ||
          (windows && !/^[a-z]:[\\/]/i.test(candidate))) return;
      const info = await lstat(candidate).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return null;
      });
      if (!info) continue;
      if (base || !info.isDirectory() || info.isSymbolicLink() || !await direct(candidate)) return;
      base = candidate;
    }
    if (!base) return;
    const manifest = path.join(base, "install.json");
    if (!await regular(manifest)) return;
    const record = JSON.parse(await readFile(manifest, "utf8"));
    const release = record?.activeRelease;
    if (record?.schema !== "cutex/install/v1" || record.os !== (windows ? "windows" : "linux") ||
        typeof release !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(release)) return;
    const active = path.join(base, "releases", release);
    const bin = path.join(base, windows ? "bin" : "current");
    if (!windows && key(await realpath(bin)) !== key(active)) return;
    for (const stem of ["cutex", "cutex-mcp"]) {
      const name = windows ? stem + ".exe" : stem;
      const original = path.join(active, name);
      const launcher = path.join(bin, name);
      if (!await regular(original)) return;
      if (windows) {
        // The Windows selector is a copied pair, not a directory symlink.
        if (!await regular(launcher) || await digest(launcher) !== await digest(original)) return;
      } else if (key(await realpath(launcher)) !== key(original)) return;
    }
    return { base, exe: path.join(bin, windows ? "cutex.exe" : "cutex") };
  } catch {
    return; // Missing or unreadable evidence must not select a different installation.
  }
}
