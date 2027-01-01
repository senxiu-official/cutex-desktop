// A user's desktop data can be shared by two portable installs. A previous
// filename or the absence of a directory alone cannot establish ownership.
import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize, posix, win32 } from "node:path";
import { launcherSegments, parseVersion, usesRenamedLauncher } from "../shared/binaryUpdate";

function identity(base: string) {
  const info = lstatSync(base, { bigint: true });
  if (!info.isDirectory() || info.dev <= 0n || info.ino <= 0n || info.birthtimeNs <= 0n) return null;
  return { dev: String(info.dev), ino: String(info.ino), created: String(info.birthtimeNs) };
}

function stableBase(target: string): string | null {
  const base = dirname(dirname(target));
  if (!isAbsolute(target) || normalize(target) !== target || target.startsWith("\\\\")
    || !/^(?:cutex|tethys-une)(?:\.exe)?$/.test(basename(target))
    || join(base, "current", basename(target)) !== target) return null;
  return base;
}

/** Only called after a successful write or verification of an existing item.
 * No user arguments, command text or new install ID are persisted. */
export function rememberLoginTarget(file: string, target: string): void {
  const base = stableBase(target);
  const id = base && identity(base);
  if (!id) return;
  const text = JSON.stringify({ target, ...id }) + "\n";
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || existing.size > 65536 || readFileSync(file, "utf8") === text)) return;
  const tmp = file + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, text, { flag: "wx", mode: 0o600 });
  renameSync(tmp, file);
}

/** Same directory after a move, with the previous pathname still unoccupied.
 * A copied app, remounted drive or reused pathname must not pass. */
export function previousLoginTarget(file: string, current: string): string | null {
  try {
    const info = lstatSync(file);
    if (!info.isFile() || info.size > 65536) return null;
    const record = JSON.parse(readFileSync(file, "utf8"));
    const previous = record?.target;
    if (typeof previous !== "string" || previous.endsWith(".exe") !== current.endsWith(".exe")) return null;
    const priorBase = stableBase(previous);
    const base = stableBase(current);
    if (!priorBase || !base || priorBase === base || lstatSync(priorBase, { throwIfNoEntry: false })) return null;
    const actual = identity(base);
    return actual && record.dev === actual.dev && record.ino === actual.ino && record.created === actual.created ? previous : null;
  } catch {
    return null;
  }
}

/** Only local, canonical stable launchers can supply a display path. Filter
 * controls, direction overrides, malformed strings and command fragments
 * before looking up any files, including when the registry used a legacy encoding. */
export function otherLoginBase(target: string, own: string, win: boolean): string | null {
  const path = win ? win32 : posix;
  if (target.length > 1024 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\uFFFD"<>]/u.test(target)
      || !path.isAbsolute(target) || path.normalize(target) !== target) return null;
  if (win && (!/^[a-z]:\\/i.test(target) || /[:*?|]/.test(target.slice(2)))) return null;
  const exe = path.basename(target);
  const root = path.dirname(path.dirname(target));
  if (root === path.parse(root).root || path.join(root, "current", exe) !== target
      || (win ? root.toLowerCase() === own.toLowerCase() : root === own)) return null;
  if (!(win ? /^(cutex|tethys-une)\.exe$/ : /^(cutex|tethys-une)$/).test(exe)) return null;
  return root;
}

/** Read-only evidence for the conflict message. No path from this check is
 * ever used to start an executable, modify an entry or migrate an install. */
export function verifyOtherInstall(base: string, target: string, own: string): boolean {
  try {
    const a = identity(base);
    const b = identity(own);
    if (!a || !b || (a.dev === b.dev && a.ino === b.ino) || realpathSync(base) !== base) return false;
    const current = join(base, "current");
    if (!lstatSync(current).isSymbolicLink()) return false;
    const release = realpathSync(current);
    if (dirname(release) !== join(base, "releases") || !lstatSync(release).isDirectory()) return false;
    const executable = join(release, basename(target));
    if (realpathSync(target) !== executable || !lstatSync(executable).isFile()) return false;
    const app = join(release, "resources", "app");
    const manifest = join(app, "package.json");
    const info = lstatSync(manifest);
    if (!info.isFile() || info.size > 262144 || realpathSync(manifest) !== manifest) return false;
    const pkg = JSON.parse(readFileSync(manifest, "utf8"));
    if (!["@cutex-desktop/app", "cutex-desktop"].includes(pkg.name) || pkg.productName !== "Cutex"
        || !parseVersion(pkg.version) || !["out/main/index.js", "out/main/index.cjs"].includes(pkg.main)) return false;
    // Only Windows and XDG entries use a non-bundle stable launcher.
    const platform = target.endsWith(".exe") ? "win32" : "linux";
    if (launcherSegments(platform, usesRenamedLauncher(pkg.version))[0] !== basename(target)) return false;
    const main = join(app, pkg.main);
    return realpathSync(main) === main && lstatSync(main).isFile();
  } catch {
    return false;
  }
}
