// 开机时自动打开 (shared/loginItem.ts): read the OS login item back and change it. All system access goes through
// LoginIo, so tests use a stand-in and never write a real startup entry. A side instance
// (CUTEX_DESKTOP_MULTI_INSTANCE / CUTEX_DESKTOP_USER_DATA) and a dev run only read.
import { execFile, execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, realpathSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { app } from "electron";
import { restoreEntry } from "../shared/launcherRepair";
import { desktopEnv } from "../shared/productEnv";
import { AUTOSTART_FILE, LEGACY_AUTOSTART_FILE, LEGACY_LOGIN_ITEM_NAME, retargetEntry, autostartEntry, autostartState, isSideInstance, LOGIN_HIDDEN_ARG, LOGIN_ITEM_NAME, loginTarget, winLoginState, type LoginEnv, type LoginItemState, type WinLaunchItem } from "../shared/loginItem";
import { otherLoginBase, previousLoginTarget, rememberLoginTarget, verifyOtherInstall } from "./loginOwnership";
import { realExecPath } from "./updater";

export interface LoginIo {
  env: LoginEnv;
  /** Electron app.getLoginItemSettings / setLoginItemSettings (Windows, macOS). */
  verifyTarget?(target: string): boolean;
  launcherExists?(target: string): boolean;
  previousTarget?(target: string): string | null;
  rememberTarget?(target: string): void;
  /** Electron can omit a Run value when it launches a different executable. */
  queryRun?(name: string): Promise<string | null>;
  runNameExists?(name: string): boolean;
  readRunTarget?(name: string): string | null;
  verifyOtherInstall?(base: string, target: string, own: string): boolean;
  getLogin(options?: { path?: string; args?: string[] }): { openAtLogin: boolean; launchItems?: WinLaunchItem[] };
  setLogin(settings: { openAtLogin: boolean; path?: string; args?: string[]; name?: string; enabled?: boolean }): void;
  /** Linux autostart dir ($XDG_CONFIG_HOME/autostart). */
  autostartDir(): string;
  readText(path: string): string | null;
  writeText(path: string, text: string): void;
  remove(path: string): void;
  /** macOS keeps 启动后最小化到托盘 in desktop prefs (no launch arguments there). */
  macHidden(): boolean;
  setMacHidden(value: boolean): void;
}

export class LoginItemError extends Error {}

// Only the settings read uses this snapshot. Mutations must recheck live ownership.
export async function readLoginItemForSettings(io: LoginIo): Promise<LoginItemState> {
  const { queryRun } = io;
  if (io.env.platform !== "win32" || !queryRun || "blocked" in loginTarget(io.env)
    || isSideInstance(io.env.env) || desktopEnv(io.env.env, "SHORTCUT_ROOT")) return readLoginItem(io);
  const names = [LOGIN_ITEM_NAME, LEGACY_LOGIN_ITEM_NAME];
  const rows = new Map(await Promise.all(names.map(async name => {
    try { return [name, await queryRun(name)] as const; }
    catch { return [name, undefined] as const; }
  })));
  return readLoginItem({
    ...io,
    runNameExists(name) {
      const row = rows.get(name);
      if (row === undefined) throw new LoginItemError("Run query failed");
      return row !== null;
    },
    readRunTarget: name => runTargetFromQuery(rows.get(name) ?? "", name),
  });
}

export function readLoginItem(io: LoginIo): LoginItemState {
  const target = loginTarget(io.env);
  const side = isSideInstance(io.env.env) || !!desktopEnv(io.env.env, "SHORTCUT_ROOT");
  if ("blocked" in target) return { blocked: target.blocked, enabled: false, startHidden: false };
  const blocked = side ? "sideInstance" as const : null;
  if (target.kind === "macBundle") {
    const s = io.getLogin();
    return { blocked, enabled: s.openAtLogin, startHidden: s.openAtLogin && io.macHidden() };
  }
  if (blocked) {
    const state = io.env.platform === "win32" ? winLoginState(windowsEntries(io, target.path), target.path)
      : autostartState(io.readText(join(io.autostartDir(), AUTOSTART_FILE)) ?? io.readText(join(io.autostartDir(), LEGACY_AUTOSTART_FILE)), target.path);
    return { blocked, enabled: state.enabled, startHidden: state.startHidden };
  }
  if (io.verifyTarget && !io.verifyTarget(target.path)) return { blocked: "staleLauncher", enabled: false, startHidden: false };
  try {
    const paths = settingsPaths(io, target.path);
    const before = captureForPaths(io, paths);
    if (before.platform === "win32") {
      const item = before.current ?? before.legacy;
      if (!item) return { blocked, enabled: false, startHidden: false };
      if (item.path !== target.path) return { blocked, enabled: false, startHidden: item.hidden, pointsElsewhere: true };
      return { blocked, enabled: item.enabled, startHidden: item.hidden, ...(!item.enabled ? { disabledBySystem: true } : {}) };
    }
    const text = before.current ?? before.legacy;
    const path = text && paths.find(p => retargetEntry(text, p, p, "login"));
    const state = autostartState(text, path || target.path);
    if (path && path !== target.path) return { blocked, enabled: false, startHidden: state.startHidden, pointsElsewhere: true };
    return { blocked, ...state };
  } catch {
    const other = otherInstallation(io, target.layout.baseDir, target.path);
    if (other) return { blocked: "otherInstallation", otherInstallationPath: other, enabled: false, startHidden: false };
    return { blocked: "unmanagedEntry", enabled: false, startHidden: false };
  }
}

// A conflicting entry can be described more precisely only if we can
// account for every managed name and there is a single distinct install.
function otherInstallation(io: LoginIo, own: string, current: string): string | null {
  if (!io.verifyOtherInstall) return null;
  try {
    const win = io.env.platform === "win32";
    const targets = new Set<string>();
    if (win) {
      const entries = windowsEntries(io, current);
      for (const name of [LEGACY_LOGIN_ITEM_NAME, LOGIN_ITEM_NAME]) {
        const matches = entries.filter(i => i.name.toLowerCase() === name.toLowerCase());
        if (matches.length > 1) return null;
        const item = matches[0];
        if (item) {
          if (item.scope === "machine" || item.name !== name
            || (item.args.length && (item.args.length !== 1 || item.args[0] !== LOGIN_HIDDEN_ARG))) return null;
          targets.add(item.path.replace(/^"([^"]+)"$/, "$1"));
        } else if (io.runNameExists?.(name)) {
          // Electron may filter out entries for a different executable.
          const path = io.readRunTarget?.(name);
          if (!path) return null;
          targets.add(path);
        }
      }
    } else {
      for (const file of [LEGACY_AUTOSTART_FILE, AUTOSTART_FILE]) {
        const text = io.readText(join(io.autostartDir(), file));
        if (text === null) continue;
        const match = /^Exec="((?:[^"\\]|\\.)*)"( --start-hidden)?$/m.exec(text);
        if (!match) return null;
        const path = match[1]!.replace(/\\(.)/g, "$1");
        const expected = autostartEntry(path, !!match[2]);
        const canonical = text.replaceAll("\r\n", "\n").replace(/^Name=Cutex$/m, "Name=TethysUNE")
          .replace(/^Hidden=(?:true|false)\n/m, "").replace(/^X-GNOME-Autostart-enabled=false$/m, "X-GNOME-Autostart-enabled=true");
        if (canonical !== expected) return null;
        targets.add(path);
      }
    }
    const [path] = targets;
    if (targets.size !== 1 || !path) return null;
    const base = otherLoginBase(path, own, win);
    return base && io.verifyOtherInstall(base, path, own) ? base : null;
  } catch {
    return null;
  }
}

/** Parse a single user Run value. Unsupported arguments, shell wrappers,
 * environment expansion and ambiguous registry output are never displayed. */
export function runTargetFromQuery(output: string, name: string): string | null {
  const lines = output.split(/\r?\n/).filter(line => line.length > 0);
  if (lines[0] === "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run") lines.shift();
  const match = lines.length === 1 && /^\s+(\S+)\s+REG_SZ\s+(?:"([^"]+)"|([^\s"]+))(?: --start-hidden)?$/.exec(lines[0]!);
  return match && match[1] === name ? (match[2] ?? match[3] ?? null) : null;
}

// The settings action may repair a renamed executable under current or a
// verified move. The updater's journal remains bound to its exact original path.
function settingsPaths(io: LoginIo, target: string): string[] {
  const previous = io.previousTarget?.(target);
  const sibling = target.replace(/(?:cutex|tethys-une)(?=(?:\.exe)?$)/, name => name === "cutex" ? "tethys-une" : "cutex");
  const paths = [target];
  // A valid switched release contains only one executable. An existing
  // sibling could be somebody else's command even in this same directory.
  if (!io.launcherExists?.(sibling)) paths.push(sibling);
  if (previous) paths.push(previous);
  return paths;
}

function remember(io: LoginIo, target: string) {
  try { io.rememberTarget?.(target); }
  catch { console.warn("Cannot record login launcher ownership"); }
}

/** Change it, then answer what the system says now. */
export function writeLoginItem(io: LoginIo, want: { enabled: boolean; startHidden: boolean }): LoginItemState {
  const now = readLoginItem(io);
  if (now.blocked) throw new LoginItemError("login_item_blocked: " + now.blocked);
  const target = loginTarget(io.env);
  if ("blocked" in target) throw new LoginItemError("login_item_blocked: " + target.blocked);
  if (target.kind === "macBundle") {
    io.setMacHidden(want.enabled && want.startHidden);
    io.setLogin({ openAtLogin: want.enabled });
  } else {
    const paths = settingsPaths(io, target.path);
    const before = captureForPaths(io, paths);
    if (now.pointsElsewhere && !want.enabled) throw new LoginItemError("login_item_blocked: unmanagedEntry");
    const apply = (rollback: boolean) => {
      if (before.platform === "linux") {
        applyFiles(io, before, want.enabled ? autostartEntry(target.path, want.startHidden) : null, rollback);
      } else {
        applyRuns(io, before, want.enabled ? { hidden: want.startHidden, enabled: true, path: target.path } : null, paths, rollback);
      }
    };
    try { apply(false); }
    catch (error) {
      try { apply(true); }
      catch (undo) { throw new AggregateError([error, undo], "Could not restore the original login item"); }
      throw error;
    }
    if (want.enabled) remember(io, target.path);
  }
  return readLoginItem(io);
}

/** This start came from the login item with 启动后最小化到托盘: the window stays hidden (when a tray exists). */
export function startedHiddenAtLogin(io: Pick<LoginIo, "env" | "macHidden">, argv: readonly string[], macOpenedAtLogin: () => boolean): boolean {
  if (io.env.platform === "darwin") return io.macHidden() && macOpenedAtLogin();
  return argv.includes(LOGIN_HIDDEN_ARG);
}

export function systemLoginIo(prefs: { macHidden(): boolean; setMacHidden(v: boolean): void }): LoginIo {
  return {
    env: { platform: process.platform, packaged: app.isPackaged, execPath: realExecPath(), env: process.env },
    verifyTarget(target) {
      try { return realpathSync(target) === realExecPath(); } catch { return false; }
    },
    launcherExists: target => !!lstatSync(target, { throwIfNoEntry: false }),
    previousTarget: target => previousLoginTarget(join(app.getPath("userData"), "login-item-install.json"), target),
    rememberTarget: target => rememberLoginTarget(join(app.getPath("userData"), "login-item-install.json"), target),
    verifyOtherInstall,
    getLogin: (options) => app.getLoginItemSettings(options),
    queryRun(name) {
      const exe = join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
      return new Promise<string | null>((resolve, reject) => {
        execFile(exe, ["QUERY", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", name],
          { encoding: "utf8", timeout: 10_000, maxBuffer: 65536, windowsHide: true }, (error, stdout) => {
            if (!error) resolve(stdout);
            else if (error.code === 1) resolve(null);
            else reject(error);
          });
      });
    },
    runNameExists(name) {
      const exe = join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
      try {
        execFileSync(exe, ["QUERY", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", name],
          { stdio: "ignore", timeout: 10_000, windowsHide: true });
        return true;
      } catch (error) {
        if ((error as { status?: number }).status === 1) return false;
        throw error;
      }
    },
    readRunTarget(name) {
      const exe = join(process.env.SystemRoot || "C:\\Windows", "System32", "reg.exe");
      const output = execFileSync(exe, ["QUERY", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", name],
        { stdio: ["ignore", "pipe", "ignore"], encoding: "utf8", timeout: 10_000, maxBuffer: 65536, windowsHide: true });
      return runTargetFromQuery(output, name);
    },
    setLogin: (settings) => app.setLoginItemSettings(settings),
    autostartDir: () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "autostart"),
    readText(path) {
      try {
        if (!lstatSync(path).isFile()) throw new LoginItemError("Refusing linked desktop entry");
        return readFileSync(path, "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    writeText: (path, text) => {
      mkdirSync(dirname(path), { recursive: true });
      const tmp = `${path}.${process.pid}.tmp`;
      writeFileSync(tmp, text, { mode: 0o644, flag: "wx" });
      renameSync(tmp, path);
    },
    remove: (path) => rmSync(path, { force: true }),
    macHidden: prefs.macHidden,
    setMacHidden: prefs.setMacHidden,
  };
}

type Run = { hidden: boolean; enabled: boolean; path: string };
export type LoginSnapshot =
  | { platform: "linux"; legacy: string | null; current: string | null }
  | { platform: "win32"; legacy: Run | null; current: Run | null };

function windowsEntries(io: LoginIo, path: string): WinLaunchItem[] {
  return io.getLogin({ path }).launchItems ?? [];
}

function ensureUnused(io: LoginIo, name: string) {
  if (io.runNameExists?.(name)) throw new LoginItemError("login_item_blocked: Run name already in use");
}

function runValue(io: LoginIo, name: string, paths: string[]): Run | null {
  const candidates = paths.flatMap(path => windowsEntries(io, path))
    .filter(item => item.name.toLowerCase() === name.toLowerCase());
  if (!candidates.length) return null;
  const first = candidates[0]!;
  if (candidates.some(i => i.scope === "machine" || JSON.stringify(i) !== JSON.stringify(first))
    || (first.args.length && (first.args.length !== 1 || first.args[0] !== LOGIN_HIDDEN_ARG))) {
    throw new LoginItemError("Conflicting Windows login item");
  }
  const path = paths.find(p => p.toLowerCase() === first.path.replace(/^"|"$/g, "").replaceAll("/", "\\").toLowerCase());
  if (!path) throw new LoginItemError("Login item belongs to another installation");
  return { hidden: first.args.length === 1, enabled: first.enabled, path };
}

export function captureLogin(io: LoginIo, from: string): LoginSnapshot {
  return captureForPaths(io, [from], false);
}

function captureForPaths(io: LoginIo, paths: string[], checkHiddenNames = true): LoginSnapshot {
  if (io.env.platform === "win32") {
    const legacy = runValue(io, LEGACY_LOGIN_ITEM_NAME, paths);
    const current = runValue(io, LOGIN_ITEM_NAME, paths);
    if (checkHiddenNames) {
      if (!current) ensureUnused(io, LOGIN_ITEM_NAME);
      if (!legacy) ensureUnused(io, LEGACY_LOGIN_ITEM_NAME);
    }
    return { platform: "win32", legacy, current };
  }
  if (io.env.platform !== "linux") throw new LoginItemError("Unsupported login item");
  const get = (name: string) => {
    const text = io.readText(join(io.autostartDir(), name));
    if (text !== null && !paths.some(path => retargetEntry(text, path, path, "login"))) throw new LoginItemError("Unmanaged autostart file");
    return text;
  };
  return { platform: "linux", legacy: get(LEGACY_AUTOSTART_FILE), current: get(AUTOSTART_FILE) };
}

/** Existing opt-ins only. Preserve a disabled item, including StartupApproved.
 * A verified new entry must exist before removing the old one (and vice versa). */
export function repairLogin(io: LoginIo, from: string, to: string, before: LoginSnapshot, rollback: boolean): void {
  if (before.platform !== io.env.platform) throw new LoginItemError("Different login platform");
  if (before.current === null && before.legacy === null) return;
  if (before.platform === "linux") {
    for (const text of [before.current, before.legacy]) {
      if (text !== null && (typeof text !== "string" || !retargetEntry(text, from, from, "login"))) throw new LoginItemError("Unexpected autostart entry");
    }
    const next = retargetEntry((before.current ?? before.legacy)!, from, to, "login");
    if (!next) throw new LoginItemError("Cannot retarget autostart entry");
    applyFiles(io, before, next, rollback);
    return;
  }
  for (const run of [before.legacy, before.current]) {
    if (run && (run.path !== from || typeof run.hidden !== "boolean" || typeof run.enabled !== "boolean")) throw new LoginItemError("Unexpected Run item");
  }
  const next = { ...(before.current ?? before.legacy)!, path: to };
  const paths = from === to ? [from] : [from, to];
  applyRuns(io, before, next, paths, rollback);
}

function order(rollback: boolean, current: () => void, legacy: () => void) {
  if (rollback) { legacy(); current(); } else { current(); legacy(); }
}

function applyFiles(io: LoginIo, before: Extract<LoginSnapshot, { platform: "linux" }>, next: string | null, rollback: boolean) {
  const current = io.readText(join(io.autostartDir(), AUTOSTART_FILE));
  const legacy = io.readText(join(io.autostartDir(), LEGACY_AUTOSTART_FILE));
  if ((current !== before.current && current !== next) || (legacy !== before.legacy && legacy !== null)) {
    throw new LoginItemError("Autostart changed since capture");
  }
  const change = (name: string, old: string | null, updated: string | null) => {
    const path = join(io.autostartDir(), name);
    restoreEntry(() => io.readText(path), text => text === null ? io.remove(path) : io.writeText(path, text), old, updated, rollback);
  };
  order(rollback, () => change(AUTOSTART_FILE, before.current, next), () => change(LEGACY_AUTOSTART_FILE, before.legacy, null));
}

function applyRuns(io: LoginIo, before: Extract<LoginSnapshot, { platform: "win32" }>, next: Run | null, paths: string[], rollback: boolean) {
  const current = runValue(io, LOGIN_ITEM_NAME, paths);
  const legacy = runValue(io, LEGACY_LOGIN_ITEM_NAME, paths);
  const same = (a: Run | null, b: Run | null) => JSON.stringify(a) === JSON.stringify(b);
  if ((!same(current, before.current) && !same(current, next)) || (!same(legacy, before.legacy) && legacy !== null)) {
    throw new LoginItemError("Run item changed since capture");
  }
  const change = (name: string, old: Run | null, updated: Run | null) => {
    const read = () => runValue(io, name, paths);
    restoreEntry(read, value => {
      if (value && !(rollback ? updated : old)) ensureUnused(io, name);
      const item = (value ?? (rollback ? updated : old))!;
      io.setLogin({ name, path: item.path, args: item.hidden ? [LOGIN_HIDDEN_ARG] : [], openAtLogin: !!value,
        ...(value ? { enabled: value.enabled } : {}) });
    }, old, updated, rollback);
  };
  order(rollback, () => change(LOGIN_ITEM_NAME, before.current, next), () => change(LEGACY_LOGIN_ITEM_NAME, before.legacy, null));
}

export function migrateLoginItem(io: LoginIo): void {
  if (isSideInstance(io.env.env) || desktopEnv(io.env.env, "SHORTCUT_ROOT")) return;
  const target = loginTarget(io.env);
  if ("blocked" in target || target.kind !== "path") return;
  try {
    if (io.verifyTarget && !io.verifyTarget(target.path)) return;
    const before = captureLogin(io, target.path);
    repairLogin(io, target.path, target.path, before, false);
    if (before.current || before.legacy) remember(io, target.path);
  } catch (error) {
    console.warn("Skipping login item migration", error instanceof Error ? error.message : "system error");
  }
}
