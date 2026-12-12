// 开机时自动打开 (owner 2026-12-11): the OS login item of a portable install. Pure helpers; main/loginItem.ts does the
// system calls. The item always targets the stable launcher — `<base>/current/cutex[.exe]` on Windows / Linux, the
// `~/Applications/Cutex.app` launcher clone on macOS — never a `releases/<hash>` dir an update would retire. What the
// settings show is read back from the system (Windows Run key + StartupApproved, macOS login items, the Linux
// XDG autostart file), not from a saved value.
import { installLayout, type InstallLayout } from "./update";

/** Argument the login item passes when the owner chose 启动后最小化到托盘 (Windows / Linux). */
export const LOGIN_HIDDEN_ARG = "--start-hidden";
/** Windows Run-key value name (stable across releases). */
export const LOGIN_ITEM_NAME = "Cutex";
/** Linux: `$XDG_CONFIG_HOME/autostart/<this>`. */
export const AUTOSTART_FILE = "cutex-desktop.desktop";

/** Why this run cannot change the login item (shown raw to the owner when unknown). */
export type LoginItemBlock = "devRun" | "sideInstance" | "notPortable" | "runFromRelease" | "unsupportedPlatform";

export interface LoginItemState {
  /** null: this run may change it; else why not. The state is still read where it can be. */
  blocked: LoginItemBlock | null;
  /** The system starts this install at login (as read back now). */
  enabled: boolean;
  /** It starts hidden to the tray. */
  startHidden: boolean;
  /** Windows: the Run entry exists but was turned off in Task Manager / Settings → 启动应用. */
  disabledBySystem?: boolean;
  /** An entry under our name points somewhere else (an older install): turning it on repoints it. */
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
  return env.CUTEX_DESKTOP_MULTI_INSTANCE === "1" || !!env.CUTEX_DESKTOP_USER_DATA;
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
  if ("reason" in layout) return { blocked: "notPortable" };
  return { kind: "path", path: [layout.currentLink, ...layout.launcher].join(sep), layout };
}

const samePath = (a: string, b: string, win: boolean) => (win ? a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase() : a === b);

/** Electron `getLoginItemSettings().launchItems` on Windows. */
export interface WinLaunchItem { name: string; path: string; args: string[]; enabled: boolean }

/** Windows read-back: our named Run entry, its target and whether the system still lets it run. */
export function winLoginState(items: readonly WinLaunchItem[], target: string): Omit<LoginItemState, "blocked"> {
  const mine = items.find((i) => i.name === LOGIN_ITEM_NAME);
  if (!mine) return { enabled: false, startHidden: false };
  if (!samePath(mine.path.replace(/^"|"$/g, ""), target, true)) return { enabled: false, startHidden: false, pointsElsewhere: true };
  const startHidden = mine.args.includes(LOGIN_HIDDEN_ARG);
  return mine.enabled ? { enabled: true, startHidden } : { enabled: false, startHidden, disabledBySystem: true };
}

const quoteExec = (p: string) => `"${p.replace(/(["`$\\])/g, "\\$1")}"`;

/** The Linux XDG autostart entry for `target`. */
export function autostartEntry(target: string, hidden: boolean): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Cutex",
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
