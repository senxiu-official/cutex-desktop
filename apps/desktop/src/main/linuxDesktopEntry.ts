// Linux: keep the app-menu entry of a portable install showing the 外观 → 应用图标 style (owner 2026-12-09, Remote:
// the menu kept the old picture). The deployed ~/.local/share/applications/cutex-desktop.desktop named a PNG inside
// `current` by absolute path; KDE Plasma caches icons by path, so a new file there (or another style) never showed.
// Instead each style is installed under its own icon-theme name, $XDG_DATA_HOME/icons/hicolor/<s>x<s>/apps/
// cutex-desktop-<style>.png, and only the Icon= line of that entry is changed, only when its Exec launches this
// install's <base>/current/cutex. No entry is created, no other line or file is touched. The menu caches are then
// refreshed with update-desktop-database and kbuildsycoca6/5 when the host has them. Never throws: failures go to the
// error log. Takes over an entry already hand-edited to a theme name (Remote 2026-12-09: cutex-desktop-luodian).
import { execFile } from "node:child_process";
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, lstatSync, realpathSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { app } from "electron";
import { desktopEnv } from "../shared/productEnv";
import { isSideInstance, retargetEntry } from "../shared/loginItem";
import { APP_ICON_BUILD_SIZES, DEFAULT_APP_ICON, appIconDir, isAppIconId } from "../shared/appIcons";
import { iconResources } from "./iconResources";
import { installLayout, type InstallLayout } from "../shared/update";
import { errorFields, logError } from "./errorLog";
import { realExecPath } from "./updater";

/** The entry the install guide writes (docs/install/AGENT-INSTALL.md). */
export const DESKTOP_ENTRY_FILE = "cutex-desktop.desktop";
const REFRESH_TIMEOUT_MS = 15_000;

/** The icon-theme name of a style: one name per style, so a cache keyed by name never shows another style's picture. */
export function desktopIconName(style: string): string {
  return `cutex-desktop-${isAppIconId(style) ? style : DEFAULT_APP_ICON}`;
}

/** The program an Exec= value starts: its first argument, unquoted (desktop entry spec quoting). Null when empty. */
export function execProgram(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (v.startsWith('"')) {
    let out = "";
    for (let i = 1; i < v.length; i++) {
      const c = v[i]!;
      if (c === "\\" && i + 1 < v.length) out += v[++i];
      else if (c === '"') return out;
      else out += c;
    }
    return null;
  }
  return v.split(/\s+/)[0]!;
}

interface EntryLine { index: number; key: string; value: string }

/** The [Desktop Entry] group's lines (key=value; localised keys keep their [locale]). */
function mainGroup(lines: readonly string[]): { start: number; end: number; keys: EntryLine[] } | null {
  const start = lines.findIndex((l) => l.trim() === "[Desktop Entry]");
  if (start < 0) return null;
  let end = lines.length;
  const keys: EntryLine[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (line.startsWith("[")) {
      end = i;
      break;
    }
    const eq = line.indexOf("=");
    if (eq > 0 && !line.startsWith("#")) keys.push({ index: i, key: line.slice(0, eq).trim(), value: line.slice(eq + 1).trim() });
  }
  return { start, end, keys };
}

/** Whether the entry's Exec launches this install (`<base>/current/cutex`). */
export function entryLaunchesInstall(text: string, layout: InstallLayout): boolean {
  const target = [layout.currentLink, ...layout.launcher].join("/");
  return retargetEntry(text, target, target, "menu") !== null;
}

/**
 * The entry with its (unlocalised) Icon= set to `icon`; every other line, and the line endings, unchanged. Without
 * an Icon= line one is added at the end of the [Desktop Entry] group. Null when there is no such group.
 */
export function withIcon(text: string, icon: string): string | null {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const group = mainGroup(lines);
  if (!group) return null;
  const line = group.keys.find((k) => k.key === "Icon");
  if (line) lines[line.index] = `Icon=${icon}`;
  else {
    // After the group's last non-empty line, so a blank separator before the next group stays where it is.
    let at = group.end;
    while (at > group.start + 1 && lines[at - 1]!.trim() === "") at--;
    lines.splice(at, 0, `Icon=${icon}`);
  }
  return lines.join(eol);
}

/** What syncDesktopEntryIn reads and writes (node fs + execFile in the app; fakes in tests). */
export interface DesktopEntryIo {
  readText(path: string): string | null;
  writeText(path: string, text: string): void;
  /** Whether `a` and `b` both exist with the same bytes. */
  same(a: string, b: string): boolean;
  copy(from: string, to: string): void;
  exists(path: string): boolean;
  /** Whether `command` is an executable on PATH. */
  has(command: string): boolean;
  /** Runs `command` (execFile, bounded); resolves either way, failures logged by the caller's io. */
  run(command: string, args: string[]): Promise<void>;
  log(entry: Record<string, unknown>): void;
}

export interface DesktopEntryPlaces {
  /** $XDG_DATA_HOME (~/.local/share). */
  dataHome: string;
  /** The folder holding icons/ and app-icons/<style>/ (the release's resources). */
  iconResources: string;
}

/**
 * Install the style's PNGs under its theme name and point this install's entry at it. Returns how many entries now
 * show the style (0 or 1) and the menu refresh it started (resolved at once when nothing changed).
 */
export function syncDesktopEntryIn(io: DesktopEntryIo, where: DesktopEntryPlaces, layout: InstallLayout, style: string): { count: number; refreshed: Promise<void> } {
  const entry = join(where.dataHome, "applications", DESKTOP_ENTRY_FILE);
  const text = io.readText(entry);
  if (text === null || !entryLaunchesInstall(text, layout)) return { count: 0, refreshed: Promise.resolve() };
  const previousIcon = mainGroup(text.split(/\r?\n/))?.keys.find(k => k.key === "Icon")?.value;
  const prefix = layout.currentLink + "/resources/app/resources/icons/";
  if (previousIcon && !/^cutex-desktop-[a-z0-9-]+$/.test(previousIcon)
    && !(previousIcon.startsWith(prefix) && /^icon(-\d+)?\.png$/.test(previousIcon.slice(prefix.length)))) {
    return { count: 0, refreshed: Promise.resolve() };
  }
  const name = desktopIconName(style);
  const id = isAppIconId(style) ? style : DEFAULT_APP_ICON;
  let changed = false;
  let installed = 0;
  for (const size of APP_ICON_BUILD_SIZES) {
    const from = join(where.iconResources, appIconDir(id), `icon-${size}.png`);
    if (!io.exists(from)) continue;
    const to = join(where.dataHome, "icons", "hicolor", `${size}x${size}`, "apps", `${name}.png`);
    try {
      if (!io.same(from, to)) {
        io.copy(from, to);
        changed = true;
      }
      installed++;
    } catch (error) {
      io.log({ source: "desktopEntry", method: "icon", size, ...errorFields(error) });
    }
  }
  let count = 0;
  // Only an entry that launches this install, and only once the theme has the picture to show.
  if (installed > 0 && io.readText(entry) === text) {
    const target = [layout.currentLink, ...layout.launcher].join("/");
    const next = withIcon(retargetEntry(text, target, target, "menu")!, name);
    if (next !== null && next === text) count = 1;
    else if (next !== null) {
      try {
        io.writeText(entry, next);
        changed = true;
        count = 1;
      } catch (error) {
        io.log({ source: "desktopEntry", method: "write", path: entry, ...errorFields(error) });
      }
    }
  }
  return { count, refreshed: changed ? refreshMenus(io, where.dataHome) : Promise.resolve() };
}

/** Let the menus read the entry and icons again (each tool only when the host has it). */
async function refreshMenus(io: DesktopEntryIo, dataHome: string): Promise<void> {
  if (io.has("update-desktop-database")) await io.run("update-desktop-database", [join(dataHome, "applications")]);
  const sycoca = ["kbuildsycoca6", "kbuildsycoca5"].find((c) => io.has(c));
  if (sycoca) await io.run(sycoca, []);
}

function onPath(command: string): boolean {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    try {
      accessSync(join(dir, command), constants.X_OK);
      return true;
    } catch {
      // next
    }
  }
  return false;
}

const nodeIo: DesktopEntryIo = {
  readText(path) {
    try {
      return lstatSync(path).isFile() ? readFileSync(path, "utf8") : null;
    } catch {
      return null;
    }
  },
  writeText(path, text) {
    const tmp = path + "." + process.pid + ".tmp";
    writeFileSync(tmp, text, { flag: "wx", mode: lstatSync(path).mode });
    renameSync(tmp, path);
  },
  same(a, b) {
    try {
      return existsSync(b) && readFileSync(a).equals(readFileSync(b));
    } catch {
      return false;
    }
  },
  copy(from, to) {
    mkdirSync(join(to, ".."), { recursive: true });
    const dest = lstatSync(to, { throwIfNoEntry: false });
    if (dest && !dest.isFile()) throw new Error("Not a regular icon file");
    copyFileSync(from, to);
  },
  exists: existsSync,
  has: onPath,
  run: (command, args) =>
    new Promise((resolve) => {
      execFile(command, args, { timeout: REFRESH_TIMEOUT_MS, windowsHide: true }, (error) => {
        if (error) logError({ source: "desktopEntry", method: "refresh", command, ...errorFields(error) });
        resolve();
      });
    }),
  log: (entry) => logError(entry as Parameters<typeof logError>[0]),
};

/**
 * Bring this install's app-menu entry in line with `style`. Returns how many entries show it (0 or 1), or null when
 * this run manages none: not a packaged portable install on Linux, or a side instance (CUTEX_DESKTOP_USER_DATA) —
 * unless CUTEX_DESKTOP_SHORTCUT_ROOT points it at a scratch directory, which then stands in for $XDG_DATA_HOME.
 */
export function syncLinuxDesktopEntry(style: string): number | null {
  if (process.platform !== "linux" || !app.isPackaged) return null;
  const layout = installLayout(realExecPath(), "/");
  if ("reason" in layout) return null;
  const scratch = desktopEnv(process.env, "SHORTCUT_ROOT");
  const dataHome = scratch || (isSideInstance(process.env) ? "" : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"));
  if (!dataHome) return null;
  try {
    if (!["cutex", "tethys-une"].includes(layout.launcher.join("/")) || realpathSync(join(layout.currentLink, ...layout.launcher)) !== realExecPath()) return null;
    const root = iconResources(style);
    return syncDesktopEntryIn(nodeIo, { dataHome, iconResources: root ?? join(app.getAppPath(), "resources") }, layout, root ? style : DEFAULT_APP_ICON).count;
  } catch (error) {
    logError({ source: "desktopEntry", method: "sync", ...errorFields(error) });
    return 0;
  }
}
