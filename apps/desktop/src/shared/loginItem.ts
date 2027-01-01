// 开机时自动打开 (owner 2026-12-11): the OS login item of a portable install. Pure helpers; main/loginItem.ts does the
// system calls. The item always targets the stable launcher — `<base>/current/cutex[.exe]` on Windows / Linux, the
// `~/Applications/Cutex.app` launcher clone on macOS — never a `releases/<hash>` dir an update would retire. What the
// settings show is read back from the system (Windows Run key + StartupApproved, macOS login items, the Linux
// XDG autostart file), not from a saved value.
import { APP_NAME } from "./brand";
import { desktopEnv } from "./productEnv";
import { installLayout, type InstallLayout } from "./update";

/** Argument the login item passes when the owner chose 启动后最小化到托盘 (Windows / Linux). */
export const LOGIN_HIDDEN_ARG = "--start-hidden";
/** Windows Run-key value name (stable across releases). */
export const LOGIN_ITEM_NAME = "TethysUNE";
export const LEGACY_LOGIN_ITEM_NAME = "Cutex";
/** Linux: `$XDG_CONFIG_HOME/autostart/<this>`. */
export const AUTOSTART_FILE = "tethys-une.desktop";
export const LEGACY_AUTOSTART_FILE = "cutex-desktop.desktop";

/** Why this run cannot change the login item (shown raw to the owner when unknown). */
export type LoginItemBlock = "devRun" | "sideInstance" | "notPortable" | "runFromRelease" | "unsupportedPlatform"
  | "unmanagedEntry" | "staleLauncher" | "otherInstallation";

export interface LoginItemState {
  /** null: this run may change it; else why not. The state is still read where it can be. */
  blocked: LoginItemBlock | null;
  /** Only the verified install root, never the raw Run value, Exec or its arguments. */
  otherInstallationPath?: string;
  /** The system starts this install at login (as read back now). */
  enabled: boolean;
  /** It starts hidden to the tray. */
  startHidden: boolean;
  /** Windows: the Run entry exists but was turned off in Task Manager / Settings → 启动应用. */
  disabledBySystem?: boolean;
  /** An older path of this same install can be repaired by explicitly enabling it. */
  pointsElsewhere?: boolean;
}

export interface LoginEnv {
  platform: NodeJS.Platform;
  packaged: boolean;
  /** realpath of the running executable. */
  execPath: string;
  env: Record<string, string | undefined>;
}

/** A side instance (multi-instance or a private userData) never changes the system's login items. */
export function isSideInstance(env: Record<string, string | undefined>): boolean {
  return desktopEnv(env, "MULTI_INSTANCE") === "1" || !!desktopEnv(env, "USER_DATA");
}

export type LoginTarget = { kind: "path"; path: string; layout: InstallLayout } | { kind: "macBundle" };

/** What the login item should start, or why this run has none. */
export function loginTarget(e: LoginEnv): LoginTarget | { blocked: LoginItemBlock } {
  if (e.platform !== "win32" && e.platform !== "darwin" && e.platform !== "linux") return { blocked: "unsupportedPlatform" };
  if (!e.packaged) return { blocked: "devRun" };
  const sep = e.platform === "win32" ? "\\" : "/";
  const layout = installLayout(e.execPath, sep);
  if (e.platform === "darwin") {
    // macOS registers the running bundle: only the launcher clone outside `<base>` survives updates.
    return "reason" in layout ? { kind: "macBundle" } : { blocked: "runFromRelease" };
  }
  const allowed = e.platform === "win32" ? ["cutex.exe", "tethys-une.exe"] : ["cutex", "tethys-une"];
  if ("reason" in layout || layout.launcher.length !== 1 || !allowed.includes(layout.launcher[0]!)) return { blocked: "notPortable" };
  return { kind: "path", path: [layout.currentLink, ...layout.launcher].join(sep), layout };
}

const samePath = (a: string, b: string, win: boolean) => (win ? a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase() : a === b);

/** Electron `getLoginItemSettings().launchItems` on Windows. */
export interface WinLaunchItem { name: string; path: string; args: string[]; enabled: boolean; scope?: string }

/** Windows read-back: our named Run entry, its target and whether the system still lets it run. */
export function winLoginState(items: readonly WinLaunchItem[], target: string): Omit<LoginItemState, "blocked"> {
  const mine = items.find((i) => i.name === LOGIN_ITEM_NAME) ?? items.find((i) => i.name === LEGACY_LOGIN_ITEM_NAME);
  if (!mine) return { enabled: false, startHidden: false };
  if (!samePath(mine.path.replace(/^"|"$/g, ""), target, true)) return { enabled: false, startHidden: false, pointsElsewhere: true };
  const startHidden = mine.args.includes(LOGIN_HIDDEN_ARG);
  return mine.enabled ? { enabled: true, startHidden } : { enabled: false, startHidden, disabledBySystem: true };
}

export const quoteExec = (p: string) => `"${p.replace(/(["`$\\])/g, "\\$1")}"`;

/** The Linux XDG autostart entry for `target`. */
export function autostartEntry(target: string, hidden: boolean): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${APP_NAME}`,
    `Exec=${quoteExec(target)}${hidden ? ` ${LOGIN_HIDDEN_ARG}` : ""}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

/** Linux read-back of an autostart file (null = no file). Hidden=true / GNOME disabled count as off. */
export function autostartState(text: string | null, target: string): Omit<LoginItemState, "blocked"> {
  if (text === null) return { enabled: false, startHidden: false };
  const value = (key: string) => text.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]?.trim() ?? null;
  const exec = value("Exec") ?? "";
  const m = exec.match(/^"((?:[^"\\]|\\.)*)"(.*)$/) ?? exec.match(/^(\S+)(.*)$/);
  const path = m ? m[1]!.replace(/\\(.)/g, "$1") : "";
  if (path !== target) return { enabled: false, startHidden: false, pointsElsewhere: true };
  const startHidden = (m?.[2] ?? "").split(/\s+/).includes(LOGIN_HIDDEN_ARG);
  const off = value("Hidden")?.toLowerCase() === "true" || value("X-GNOME-Autostart-enabled")?.toLowerCase() === "false";
  return off ? { enabled: false, startHidden, disabledBySystem: true } : { enabled: true, startHidden };
}

/** Only migrate entries generated by our installers. Do not reinterpret field
 * codes, commands with extra flags, duplicate groups, or a foreign TryExec. */
export function retargetEntry(text: string, from: string, to: string, role: "menu" | "login" | "uninstall"): string | null {
  if (/[\r\n\0]/.test(from + to)) return null;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(eol);
  let group = "";
  const seen = new Set<string>();
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[")) {
      if (line === "[Desktop Entry]" && !group) group = line;
      else return null;
      continue;
    }
    const key = line.split("=", 1)[0]!.trim();
    const value = line.slice(line.indexOf("=") + 1).trim();
    if (!group || seen.has(key) || !line.includes("=")) return null;
    seen.add(key);
    if (role === "login") {
      if (!["Type", "Name", "Exec", "TryExec", "Terminal", "Hidden", "X-GNOME-Autostart-enabled"].includes(key)) return null;
      if (key === "Terminal" && value !== "false") return null;
      if ((key === "Hidden" || key === "X-GNOME-Autostart-enabled") && !/^(true|false)$/i.test(value)) return null;
    }
    if (key === "Type" && value !== "Application") return null;
    if (key === "Name") {
      const names = role === "uninstall" ? ["Uninstall Cutex", "Uninstall " + APP_NAME] : ["Cutex", APP_NAME];
      if (!names.includes(value)) return null;
      lines[i] = "Name=" + names[1];
    }
    if (key === "TryExec") {
      if (value !== from && value !== quoteExec(from)) return null;
      lines[i] = "TryExec=" + (value === from ? to : quoteExec(to));
    }
    if (key === "Exec") {
      const args = role === "login" ? ["", " " + LOGIN_HIDDEN_ARG] : role === "uninstall" ? [" --uninstall"] : ["", " %U", " %u"];
      const suffix = args.find(a => value === quoteExec(from) + a || (!/\s/.test(from) && value === from + a));
      if (suffix === undefined) return null;
      lines[i] = "Exec=" + quoteExec(to) + suffix;
    }
    if (key === "Icon" && value === from) lines[i] = "Icon=" + to;
    if (key === "DBusActivatable" && value !== "false") return null;
  }
  return seen.has("Type") && seen.has("Exec") && seen.has("Name") ? lines.join(eol) : null;
}
