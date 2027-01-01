// A pinned launcher and the login service use the same bundle identifier
// across the rename. Register the verified replacement with LaunchServices
// before retiring its predecessor. Never edit the Dock database or a bundle.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, rmSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { app } from "electron";
import { isSideInstance } from "../shared/loginItem";
import { desktopEnv } from "../shared/productEnv";
import { LSREGISTER, launcherReleaseDir, macLauncherFile, sidecarReleaseDir } from "../shared/releases";
import type { InstallLayout } from "../shared/update";
import { APP_USER_MODEL_ID } from "../shared/winShortcuts";

export type MacEntries = { directory: string; hadPrevious: boolean; hadNext: boolean; loginEnabled: boolean };
const directory = () => desktopEnv(process.env, "SHORTCUT_ROOT") || join(homedir(), "Applications");
const scratch = () => !!desktopEnv(process.env, "SHORTCUT_ROOT");
const folder = (layout: InstallLayout) => join(directory(), layout.launcher[0]!);
const sidecar = (layout: InstallLayout) => join(directory(), macLauncherFile(layout.launcher[0]!));
const run = (exe: string, args: string[]) => execFileSync(exe, args, { encoding: "utf8", timeout: 30_000, windowsHide: true });
const stat = (file: string) => lstatSync(file, { throwIfNoEntry: false });
const digest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");

function checkClone(layout: InstallLayout, selected?: "pending" | "committed"): boolean {
  const path = folder(layout);
  const item = stat(path);
  if (!item) return false;
  const source = join(layout.releaseDir, layout.launcher[0]!);
  if (!item.isDirectory() || realpathSync(path) !== path) throw new Error("Foreign launcher path");
  const pkg = "Contents/Resources/app/package.json";
  const meta = readFileSync(join(path, pkg), "utf8");
  const committed = sidecar(layout);
  const receipt = selected === "pending" || (!selected && !stat(committed)) ? committed + ".pending" : committed;
  const release = (selected ? null : launcherReleaseDir(meta)) ?? (stat(receipt)?.isFile() ? sidecarReleaseDir(readFileSync(receipt, "utf8")) : null);
  if (release !== layout.releaseDir || meta !== readFileSync(join(source, pkg), "utf8")) throw new Error("Launcher ownership mismatch");
  const executable = layout.launcher[3]!;
  const plist = join(path, "Contents", "Info.plist");
  const field = (key: string) => run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plist]).trim();
  if (field("CFBundleIdentifier") !== APP_USER_MODEL_ID || field("CFBundleExecutable") !== executable) throw new Error("Wrong macOS app");
  run("/usr/bin/codesign", ["--verify", "--deep", "--strict", path]);
  for (const part of ["Contents/_CodeSignature/CodeResources", "Contents/MacOS/" + executable]) {
    if (digest(join(path, part)) !== digest(join(source, part))) throw new Error("Launcher is not a clone of this release");
  }
  return true;
}

/** Verify the clone in this process's launcher scope against the exact receipt selected by the updater. */
export function verifyMacLauncherClone(layout: InstallLayout, receipt: "pending" | "committed"): boolean {
  if ((!scratch() && isSideInstance(process.env)) || layout.launcherBundle !== folder(layout)) return false;
  return checkClone(layout, receipt);
}

export function captureMacEntries(from: InstallLayout, to: InstallLayout): MacEntries {
  const hadPrevious = checkClone(from);
  const hadNext = folder(from) === folder(to) ? hadPrevious : checkClone(to);
  if (!hadNext && stat(sidecar(to))) throw new Error("Existing launcher receipt has no matching clone");
  const login = hadPrevious && !scratch() && process.execPath === join(directory(), ...from.launcher) ? app.getLoginItemSettings() : null;
  return { directory: directory(), hadPrevious, hadNext, loginEnabled: login?.status === "enabled" && login.openAtLogin };
}

export function repairMacEntries(from: InstallLayout, to: InstallLayout, before: MacEntries, rollback: boolean): void {
  if (before.directory !== directory()) throw new Error("Launcher directory changed");
  const active = rollback ? from : to;
  // The updater has just synchronized the active clone, in either direction.
  if (!checkClone(active)) throw new Error("Cannot verify macOS launcher");
  if (scratch()) return;
  run(LSREGISTER, ["-f", folder(active)]);
  // Electron's login API acts on the calling app. Only the replacement
  // itself may repair a previously enabled service whose path disappeared.
  if (before.loginEnabled && process.execPath === join(directory(), ...active.launcher)
      && app.getLoginItemSettings().status === "not-found") {
    app.setLoginItemSettings({ openAtLogin: true });
    if (app.getLoginItemSettings().status !== "enabled") throw new Error("Login service not restored");
  }
}

export function finalizeMacEntries(from: InstallLayout, to: InstallLayout, before: MacEntries, rollback: boolean): void {
  if (folder(from) === folder(to) || (rollback ? before.hadNext : !before.hadPrevious)) return;
  if (before.directory !== directory() || !checkClone(rollback ? from : to)) throw new Error("Active launcher not verified");
  const retired = rollback ? to : from;
  if (checkClone(retired)) {
    if (!scratch()) run(LSREGISTER, ["-u", folder(retired)]);
    rmSync(folder(retired), { recursive: true });
  }
  for (const record of [sidecar(retired), sidecar(retired) + ".pending"]) {
    if (stat(record)?.isFile() && sidecarReleaseDir(readFileSync(record, "utf8")) === retired.releaseDir) unlinkSync(record);
  }
}
