// The updater owns current and the durable transaction. Only record reversible
// changes to this installation's launchers, never absolute write destinations
// supplied by the journal. Re-derive those paths on every replay.
import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, posix, win32 } from "node:path";
import { app } from "electron";
import { restoreEntry } from "../shared/launcherRepair";
import { isSideInstance, retargetEntry } from "../shared/loginItem";
import { desktopEnv } from "../shared/productEnv";
import { MAC_BUNDLES, samePath, isDirectChild } from "../shared/releases";
import type { InstallLayout } from "../shared/update";
import { launcherSpec, managedShortcut, startMenuShortcutPath, taskbarPinDir, type ShortcutSpec } from "../shared/winShortcuts";
import { DESKTOP_ENTRY_FILE } from "./linuxDesktopEntry";
import { captureLogin, repairLogin, systemLoginIo, type LoginIo, type LoginSnapshot } from "./loginItem";
import { ownedUninstallRegistration, readUninstallValues, uninstallRegistryValues, windowsUninstallKey } from "./uninstall";
import { electronIo, type ShortcutIo } from "./winShortcuts";
import { captureMacEntries, repairMacEntries, finalizeMacEntries, type MacEntries } from "./macLauncherEntries";

type Link = { directory: "start" | "pin" | "desktop"; name: string; original: ShortcutSpec };
type Registration = ReturnType<typeof uninstallRegistryValues>;
type Entries =
  | { kind: "none" }
  | { kind: "linux"; menu: string | null; uninstall: string | null; login: LoginSnapshot | null }
  | { kind: "win32"; links: Link[]; login: LoginSnapshot | null; registration: Registration | null }
  | { kind: "darwin"; mac: MacEntries };

export interface LauncherEntriesSnapshot {
  schema: 1;
  base: string;
  previous: string;
  next: string;
  beforeName: string;
  afterName: string;
  data: string | null;
  config: string | null;
  desktop: string | null;
  entries: Entries;
}

export interface LauncherIo {
  platform: NodeJS.Platform;
  data: string;
  desktop: string;
  login: LoginIo | null;
  links: ShortcutIo;
  registration(): string;
  setValue(name: keyof Registration, value: string): void;
}

function nativeIo(layout: InstallLayout): LauncherIo | null {
  const scratch = desktopEnv(process.env, "SHORTCUT_ROOT");
  if (!app.isPackaged || (!scratch && isSideInstance(process.env))) return null;
  const win = process.platform === "win32";
  const data = scratch || (win ? process.env.APPDATA : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"));
  if (!data || !isAbsolute(data)) throw new Error("Missing launcher directory");
  const key = windowsUninstallKey(layout.baseDir);
  const exe = join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
  const reg = (args: string[]) => execFileSync(exe, args, { encoding: "utf8", timeout: 10_000, windowsHide: true });
  return {
    platform: process.platform, data,
    desktop: win && !scratch ? app.getPath("desktop") : join(data, "Desktop"),
    login: scratch && win ? null : fileIo(scratch),
    links: electronIo,
    registration() {
      if (!key) return "";
      try { return reg(["QUERY", key]); }
      catch (error) { if ((error as { status?: number }).status === 1) return ""; throw error; }
    },
    setValue(name, value) {
      if (!key) throw new Error("Uninstall key unavailable");
      reg(["ADD", key, "/v", name, "/t", "REG_SZ", "/d", value, "/f"]);
    },
  };
}

function fileIo(scratch?: string): LoginIo {
  const login = systemLoginIo({ macHidden: () => false, setMacHidden: () => {} });
  if (scratch) login.autostartDir = () => join(scratch, "autostart");
  return login;
}

function verify(from: InstallLayout, to: InstallLayout, active: InstallLayout, preparing = false): void {
  const win = process.platform === "win32";
  const base = realpathSync(from.baseDir);
  if (!samePath(base, from.baseDir, win) || !samePath(base, to.baseDir, win)) throw new Error("Different installation root");
  for (const layout of [from, to]) {
    const name = layout.launcher.join("/");
    const supported = process.platform === "darwin" ? MAC_BUNDLES.some(b => name === b + "/Contents/MacOS/" + b.slice(0, -4))
      : (win ? ["cutex.exe", "tethys-une.exe"] : ["cutex", "tethys-une"]).includes(name);
    if (!supported || layout.launcher.length !== (process.platform === "darwin" ? 4 : 1)
      || !samePath(join(base, "current"), layout.currentLink, win)
      || !samePath(join(base, "releases"), layout.releasesDir, win) || !isDirectChild(layout.releasesDir, layout.releaseDir, win)
      || !samePath(join(layout.releaseDir, ...layout.launcher), join(layout.releaseDir, name), win)) {
      throw new Error("Invalid release layout");
    }
    // A missing or damaged target is a reason to restore the predecessor.
    // Only its journal identity is needed when it is no longer current.
    if (!preparing && layout !== active) continue;
    const release = realpathSync(layout.releaseDir);
    const launcher = join(release, ...layout.launcher);
    if (!samePath(release, layout.releaseDir, win) || !samePath(launcher, realpathSync(launcher), win)
      || !lstatSync(launcher).isFile()) throw new Error("Unverified release launcher");
  }
  if (!samePath(realpathSync(active.currentLink), active.releaseDir, win)) throw new Error("Unexpected current release");
}

function linkDir(io: LauncherIo, dir: Link["directory"]): string {
  if (dir === "start") return win32.dirname(startMenuShortcutPath(io.data));
  if (dir === "pin") return taskbarPinDir(io.data);
  if (dir === "desktop") return io.desktop;
  throw new Error("Unexpected shortcut directory");
}

function readLink(io: LauncherIo, directory: Link["directory"], name: string, layout: InstallLayout): ShortcutSpec | null {
  if (!/^[^\\/:*?"<>|\0]+\.lnk$/i.test(name)) throw new Error("Invalid shortcut name");
  const path = win32.join(linkDir(io, directory), name);
  const value = io.links.read(path);
  if (!value || !managedShortcut(value, layout)) return null;
  return { target: value.target!, cwd: value.cwd ?? "", icon: value.icon ?? "", iconIndex: value.iconIndex ?? 0,
    appUserModelId: value.appUserModelId ?? "", description: value.description ?? "" };
}

const menuNames = ["TethysUNE.lnk", "Cutex.lnk"];
function captureLinks(io: LauncherIo, layout: InstallLayout) {
  const links: Link[] = [];
  for (const directory of ["start", "pin", "desktop"] as const) {
    const dir = linkDir(io, directory);
    const names = directory === "start" ? menuNames : io.links.links(dir);
    for (const name of names) {
      const original = readLink(io, directory, name, layout);
      if (original) links.push({ directory, name, original });
    }
  }
  return links;
}

function readRegistration(io: LauncherIo, layout: InstallLayout): Registration | null {
  const data = io.registration();
  if (!data || !ownedUninstallRegistration(layout, data)) return null;
  const values = readUninstallValues(data);
  const result = uninstallRegistryValues(layout, "");
  for (const name of Object.keys(result) as (keyof Registration)[]) {
    const value = values.get(name.toLowerCase());
    if (!value) throw new Error("Incomplete uninstall registration");
    result[name] = value;
  }
  return result;
}

function menuFile(io: LauncherIo, role: "menu" | "uninstall") {
  return join(io.data, "applications", role === "menu" ? DESKTOP_ENTRY_FILE : "cutex-desktop-uninstall.desktop");
}

export function captureEntriesIn(io: LauncherIo, from: InstallLayout): Entries {
  const win = io.platform === "win32";
  // Exec= is a Linux command even when testing the adapter on Windows.
  const path = win ? launcherSpec(from).target : posix.join(from.currentLink, ...from.launcher);
  const login = io.login ? captureLogin(io.login, path) : null;
  if (win) return { kind: "win32", links: captureLinks(io, from), registration: readRegistration(io, from), login };
  const capture = (role: "menu" | "uninstall") => {
    const text = io.login!.readText(menuFile(io, role));
    return text && retargetEntry(text, path, path, role) ? text : null;
  };
  return { kind: "linux", login, menu: capture("menu"), uninstall: capture("uninstall") };
}

export function captureLauncherEntries(from: InstallLayout, to: InstallLayout): LauncherEntriesSnapshot {
  verify(from, to, from, true);
  const io = nativeIo(from);
  const entries: Entries = !io ? { kind: "none" } : process.platform === "darwin"
    ? { kind: "darwin", mac: captureMacEntries(from, to) } : captureEntriesIn(io, from);
  return { schema: 1, base: from.baseDir, previous: from.releaseDir, next: to.releaseDir, entries,
    beforeName: from.launcher.join("/"), afterName: to.launcher.join("/"),
    data: io?.data ?? null, desktop: io?.desktop ?? null,
    config: io?.platform === "linux" ? io.login!.autostartDir() : null };
}

function repairRegistration(io: LauncherIo, from: InstallLayout, to: InstallLayout, version: string, previous: Registration, rollback: boolean) {
  const desired = uninstallRegistryValues(to, version);
  const expected = uninstallRegistryValues(from, previous.DisplayVersion);
  const read = () => readUninstallValues(io.registration());
  const changed: Array<keyof Registration> = [];
  for (const key of Object.keys(desired) as (keyof Registration)[]) {
    const value = previous[key];
    const brand = (key === "DisplayName" || key === "Publisher") && value === "Cutex";
    if (!brand && value !== expected[key]) throw new Error("Unexpected original uninstall value");
    if (desired[key] !== value) changed.push(key);
  }
  if (!/^[0-9A-Za-z.+-]+$/.test(previous.DisplayVersion) || !/^[0-9A-Za-z.+-]+$/.test(version)) throw new Error("Unexpected version");
  for (const key of rollback ? changed.reverse() : changed) {
    restoreEntry(() => {
      const current = read();
      if (current.get("installlocation") !== from.baseDir) throw new Error("Uninstall key changed");
      return current.get(key.toLowerCase()) ?? "";
    }, value => io.setValue(key, value), previous[key], desired[key], rollback);
  }
}

export function repairEntriesIn(io: LauncherIo, from: InstallLayout, to: InstallLayout, version: string, entries: Entries, rollback = false): void {
  if (entries.kind !== io.platform || (entries.kind !== "win32" && entries.kind !== "linux")) throw new Error("Unexpected launcher platform");
  const win = entries.kind === "win32";
  const oldPath = win ? launcherSpec(from).target : posix.join(from.currentLink, ...from.launcher);
  const newPath = win ? launcherSpec(to).target : posix.join(to.currentLink, ...to.launcher);
  const edits: Array<() => void> = [];
  if (entries.login) edits.push(() => {
    if (!io.login) throw new Error("Login item scope changed");
    repairLogin(io.login, oldPath, newPath, entries.login!, rollback);
  });
  if (entries.kind === "linux") {
    for (const role of ["menu", "uninstall"] as const) {
      const previous = entries[role];
      if (previous === null) continue;
      const next = retargetEntry(previous, oldPath, newPath, role);
      if (!next) throw new Error("Invalid desktop entry");
      const file = menuFile(io, role);
      edits.push(() => restoreEntry(() => io.login!.readText(file), text => io.login!.writeText(file, text!), previous, next, rollback));
    }
  } else {
    for (const { name, directory, original } of entries.links) {
      if ((directory === "start" && !menuNames.includes(name)) || !managedShortcut(original, from)) throw new Error("Invalid managed link");
      const updated = launcherSpec(to, /\\app-icons\\/i.test(original.icon) ? original.icon : undefined);
      edits.push(() => restoreEntry(
        () => readLink(io, directory, name, from),
        value => {
          if (!value || !io.links.write(win32.join(linkDir(io, directory), name), "update", value)) throw new Error("Cannot update launcher");
        }, original, updated, rollback,
      ));
    }
    if (entries.registration) edits.push(() => repairRegistration(io, from, to, version, entries.registration!, rollback));
  }
  if (!rollback) { for (const apply of edits) apply(); return; }
  const failures: unknown[] = [];
  for (const revert of edits.reverse()) {
    try { revert(); } catch (error) { failures.push(error); }
  }
  if (failures.length) throw new AggregateError(failures, "Some launcher entries could not be restored");
}

function checkSnapshot(from: InstallLayout, to: InstallLayout, snapshot: LauncherEntriesSnapshot, rollback: boolean): LauncherIo | null {
  verify(from, to, rollback ? from : to);
  if (snapshot.schema !== 1 || snapshot.base !== from.baseDir || snapshot.previous !== from.releaseDir || snapshot.next !== to.releaseDir
    || snapshot.beforeName !== from.launcher.join("/") || snapshot.afterName !== to.launcher.join("/")) {
    throw new Error("Launcher journal belongs to another update");
  }
  const io = nativeIo(from);
  if (snapshot.entries.kind !== (io?.platform ?? "none") || snapshot.data !== (io?.data ?? null)
      || snapshot.desktop !== (io?.desktop ?? null) || snapshot.config !== (io?.platform === "linux" ? io.login!.autostartDir() : null)) throw new Error("Launcher scope changed");
  return io;
}

export function repairLauncherEntries(from: InstallLayout, to: InstallLayout, targetVersion: string, snapshot: LauncherEntriesSnapshot, rollback = false): void {
  const io = checkSnapshot(from, to, snapshot, rollback);
  if (!io) return;
  if (snapshot.entries.kind === "darwin") repairMacEntries(from, to, snapshot.entries.mac, rollback);
  else repairEntriesIn(io, from, to, targetVersion, snapshot.entries, rollback);
}

export function finalizeLauncherEntries(from: InstallLayout, to: InstallLayout, snapshot: LauncherEntriesSnapshot, rollback = false): void {
  if (snapshot.entries.kind !== "darwin") return;
  if (checkSnapshot(from, to, snapshot, rollback)) finalizeMacEntries(from, to, snapshot.entries.mac, rollback);
}
