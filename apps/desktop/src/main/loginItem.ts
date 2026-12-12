// 开机时自动打开 (shared/loginItem.ts): read the OS login item back and change it. All system access goes through
// LoginIo, so tests use a stand-in and never write a real startup entry. A side instance
// (CUTEX_DESKTOP_MULTI_INSTANCE / CUTEX_DESKTOP_USER_DATA) and a dev run only read.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { app } from "electron";
import { AUTOSTART_FILE, autostartEntry, autostartState, isSideInstance, LOGIN_HIDDEN_ARG, LOGIN_ITEM_NAME, loginTarget, winLoginState, type LoginEnv, type LoginItemState, type WinLaunchItem } from "../shared/loginItem";
import { realExecPath } from "./updater";

export interface LoginIo {
  env: LoginEnv;
  /** Electron app.getLoginItemSettings / setLoginItemSettings (Windows, macOS). */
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

export function readLoginItem(io: LoginIo): LoginItemState {
  const target = loginTarget(io.env);
  const side = isSideInstance(io.env.env);
  if ("blocked" in target) return { blocked: target.blocked, enabled: false, startHidden: false };
  const blocked = side ? "sideInstance" as const : null;
  if (target.kind === "macBundle") {
    const s = io.getLogin();
    return { blocked, enabled: s.openAtLogin, startHidden: s.openAtLogin && io.macHidden() };
  }
  if (io.env.platform === "win32") return { blocked, ...winLoginState(io.getLogin({ path: target.path }).launchItems ?? [], target.path) };
  return { blocked, ...autostartState(io.readText(join(io.autostartDir(), AUTOSTART_FILE)), target.path) };
}

/** Change it, then answer what the system says now. Refused for side instances and runs without a stable target. */
export function writeLoginItem(io: LoginIo, want: { enabled: boolean; startHidden: boolean }): LoginItemState {
  const now = readLoginItem(io);
  if (now.blocked) throw new LoginItemError(`login_item_blocked: ${now.blocked}`);
  const target = loginTarget(io.env);
  if ("blocked" in target) throw new LoginItemError(`login_item_blocked: ${target.blocked}`);
  if (target.kind === "macBundle") {
    io.setMacHidden(want.enabled && want.startHidden);
    io.setLogin({ openAtLogin: want.enabled });
  } else if (io.env.platform === "win32") {
    const args = want.startHidden ? [LOGIN_HIDDEN_ARG] : [];
    io.setLogin({ openAtLogin: want.enabled, path: target.path, args, name: LOGIN_ITEM_NAME, ...(want.enabled ? { enabled: true } : {}) });
  } else {
    const file = join(io.autostartDir(), AUTOSTART_FILE);
    if (want.enabled) io.writeText(file, autostartEntry(target.path, want.startHidden));
    else io.remove(file);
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
    getLogin: (options) => app.getLoginItemSettings(options),
    setLogin: (settings) => app.setLoginItemSettings(settings),
    autostartDir: () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "autostart"),
    readText: (path) => (existsSync(path) ? readFileSync(path, "utf8") : null),
    writeText: (path, text) => {
      mkdirSync(dirname(path), { recursive: true });
      const tmp = `${path}.${process.pid}.tmp`;
      writeFileSync(tmp, text, { mode: 0o644 });
      renameSync(tmp, path);
    },
    remove: (path) => rmSync(path, { force: true }),
    macHidden: prefs.macHidden,
    setMacHidden: prefs.setMacHidden,
  };
}
