// Pure Windows launcher logic (no Electron): the AppUserModelID and the shortcuts that carry it.
// Windows groups a running window with a pinned / Start-menu shortcut only when both report the same
// System.AppUserModel.ID; without one it groups by the executable path, and a portable install runs
// <base>\releases\<release>\cutex.exe while launchers point at <base>\current\cutex.exe.
// src/main/winShortcuts.ts applies these specs with shell.writeShortcutLink.
import type { InstallLayout } from "./update";
import { APP_NAME } from "./brand";

/** AppUserModelID of the installed (packaged) app. */
export const APP_USER_MODEL_ID = "dev.cutex.desktop";

/** Dev runs get their own id so a dev window never merges with the installed app's taskbar entry. */
export function appUserModelId(packaged: boolean): string {
  return packaged ? APP_USER_MODEL_ID : `${APP_USER_MODEL_ID}.dev`;
}

/** The fields of Electron's ShortcutDetails we manage. */
export interface ShortcutSpec {
  target: string;
  cwd: string;
  icon: string;
  iconIndex: number;
  appUserModelId: string;
  description: string;
  args?: string;
}

/**
 * Launcher for a portable install: through the `current` link, so updates keep it valid. `icon`: the .ico of the
 * 外观 → 应用图标 style (main copies it under userData); absent = the default style (螺钿) shipped with every release.
 */
export function launcherSpec(layout: InstallLayout, icon?: string): ShortcutSpec {
  const current = layout.currentLink;
  const [exe] = layout.launcher;
  if (layout.launcher.length !== 1 || !exe || !/^(cutex|tethys-une)\.exe$/i.test(exe)) throw new Error("Unsupported Windows launcher");
  return {
    target: `${current}\\${exe}`,
    cwd: current,
    icon: icon ?? `${current}\\resources\\app\\resources\\icons\\icon.ico`,
    iconIndex: 0,
    appUserModelId: APP_USER_MODEL_ID,
    description: APP_NAME,
  };
}

export function startMenuShortcutPath(appData: string, legacy = false): string {
  return `${appData}\\Microsoft\\Windows\\Start Menu\\Programs\\${legacy ? "Cutex" : "TethysUNE"}.lnk`;
}

export function taskbarPinDir(appData: string): string {
  return `${appData}\\Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar`;
}

function norm(path: string): string {
  return path.trim().replace(/^"|"$/g, "").replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

/** Whether a shortcut target launches this install: <base>\current\cutex.exe or a release's cutex.exe. */
export function targetsInstall(target: string | undefined, layout: InstallLayout): boolean {
  if (!target) return false;
  const t = norm(target);
  if (["cutex.exe", "tethys-une.exe"].some(exe => t === norm(`${layout.currentLink}\\${exe}`))) return true;
  const releases = `${norm(layout.releasesDir)}\\`;
  if (!t.startsWith(releases)) return false;
  const rest = t.slice(releases.length).split("\\");
  return rest.length === 2 && !!rest[0] && !/[. ]$|[:*?"<>|]/.test(rest[0]) && /^(cutex|tethys-une)\.exe$/.test(rest[1]!);
}

/** A customised command or an unrelated AppUserModelID is not a managed shortcut. */
export function managedShortcut(link: Partial<ShortcutSpec>, layout: InstallLayout): boolean {
  if (!targetsInstall(link.target, layout) || link.args?.trim()) return false;
  if (link.appUserModelId && link.appUserModelId !== APP_USER_MODEL_ID) return false;
  if (link.description && !["Cutex", "Cutex Desktop", APP_NAME].includes(link.description)) return false;
  const cwd = norm(link.cwd ?? "");
  if (cwd && cwd !== norm(layout.currentLink) && cwd !== norm(link.target!).replace(/\\[^\\]+$/, "")) return false;
  const icon = norm(link.icon ?? "");
  return !icon || icon === norm(link.target!) || icon === norm(launcherSpec(layout).icon)
    || /\\app-icons\\[a-z0-9-]+\.ico$/.test(icon);
}

/** Whether an existing shortcut (null = missing) differs from the spec in a field we manage. */
export function shortcutNeedsUpdate(existing: Partial<ShortcutSpec> | null, spec: ShortcutSpec): boolean {
  if (!existing) return true;
  const same = (a: string | undefined, b: string) => norm(a ?? "") === norm(b);
  return !(
    same(existing.target, spec.target) &&
    same(existing.cwd, spec.cwd) &&
    same(existing.icon, spec.icon) &&
    (existing.iconIndex ?? 0) === spec.iconIndex &&
    existing.appUserModelId === spec.appUserModelId &&
    existing.description === spec.description
  );
}
