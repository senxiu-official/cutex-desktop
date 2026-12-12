import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: true, getLoginItemSettings: () => { throw new Error("real system touched"); }, setLoginItemSettings: () => { throw new Error("real system touched"); } } }));
vi.mock("../src/main/updater", () => ({ realExecPath: () => { throw new Error("real exec path read"); } }));

import { autostartEntry, autostartState, isSideInstance, LOGIN_HIDDEN_ARG, LOGIN_ITEM_NAME, loginTarget, winLoginState } from "../src/shared/loginItem";
import { readLoginItem, startedHiddenAtLogin, writeLoginItem, type LoginIo } from "../src/main/loginItem";

const WIN_EXE = "D:\\Apps\\cutex-desktop-app\\releases\\a1b2c3d\\cutex.exe";
const WIN_TARGET = "D:\\Apps\\cutex-desktop-app\\current\\cutex.exe";
const LINUX_EXE = "/home/o/Applications/cutex-desktop/releases/a1b2c3d/cutex";
const LINUX_TARGET = "/home/o/Applications/cutex-desktop/current/cutex";

/** Stand-in system: a Windows Run key, a macOS login item and a Linux file system, all in memory. */
function fakeIo(platform: NodeJS.Platform, execPath: string, env: Record<string, string | undefined> = {}) {
  const run = new Map<string, { path: string; args: string[]; enabled: boolean }>();
  const files = new Map<string, string>();
  let mac = false;
  let macHidden = false;
  const calls: unknown[] = [];
  const io: LoginIo = {
    env: { platform, packaged: true, execPath, env },
    getLogin: () => ({ openAtLogin: mac, launchItems: [...run].map(([name, v]) => ({ name, ...v })) }),
    setLogin: (s) => {
      calls.push(s);
      if (platform === "darwin") mac = s.openAtLogin;
      else if (s.openAtLogin) run.set(s.name!, { path: s.path!, args: s.args ?? [], enabled: s.enabled ?? true });
      else run.delete(s.name!);
    },
    autostartDir: () => "/home/o/.config/autostart",
    readText: (p) => files.get(p) ?? null,
    writeText: (p, t) => void files.set(p, t),
    remove: (p) => void files.delete(p),
    macHidden: () => macHidden,
    setMacHidden: (v) => { macHidden = v; },
  };
  return { io, run, files, calls };
}

describe("loginTarget: always the stable launcher, never the release dir", () => {
  it("Windows / Linux portable: <base>/current/<exe>", () => {
    expect(loginTarget({ platform: "win32", packaged: true, execPath: WIN_EXE, env: {} })).toMatchObject({ kind: "path", path: WIN_TARGET });
    expect(loginTarget({ platform: "linux", packaged: true, execPath: LINUX_EXE, env: {} })).toMatchObject({ kind: "path", path: LINUX_TARGET });
  });
  it("macOS: the launcher clone only; a run from a release dir is refused", () => {
    expect(loginTarget({ platform: "darwin", packaged: true, execPath: "/Users/o/Applications/Cutex.app/Contents/MacOS/Cutex", env: {} })).toEqual({ kind: "macBundle" });
    expect(loginTarget({ platform: "darwin", packaged: true, execPath: "/Users/o/cutex/releases/abc.noindex/Cutex.app/Contents/MacOS/Cutex", env: {} })).toEqual({ blocked: "runFromRelease" });
  });
  it("dev runs and non-portable installs have none", () => {
    expect(loginTarget({ platform: "win32", packaged: false, execPath: WIN_EXE, env: {} })).toEqual({ blocked: "devRun" });
    expect(loginTarget({ platform: "win32", packaged: true, execPath: "C:\\Program Files\\Cutex\\cutex.exe", env: {} })).toEqual({ blocked: "notPortable" });
  });
  it("side instances", () => {
    expect(isSideInstance({ CUTEX_DESKTOP_MULTI_INSTANCE: "1" })).toBe(true);
    expect(isSideInstance({ CUTEX_DESKTOP_USER_DATA: "D:\\tmp\\ud" })).toBe(true);
    expect(isSideInstance({})).toBe(false);
  });
});

describe("Windows", () => {
  it("writes our named Run entry at current\\cutex.exe and reads it back", () => {
    const { io, calls } = fakeIo("win32", WIN_EXE);
    expect(readLoginItem(io)).toEqual({ blocked: null, enabled: false, startHidden: false });
    expect(writeLoginItem(io, { enabled: true, startHidden: true })).toEqual({ blocked: null, enabled: true, startHidden: true });
    expect(calls[0]).toEqual({ openAtLogin: true, path: WIN_TARGET, args: [LOGIN_HIDDEN_ARG], name: LOGIN_ITEM_NAME, enabled: true });
    expect(writeLoginItem(io, { enabled: false, startHidden: false })).toEqual({ blocked: null, enabled: false, startHidden: false });
  });
  it("reads the system, not a saved value: turned off in Task Manager, or pointing at another install", () => {
    expect(winLoginState([{ name: LOGIN_ITEM_NAME, path: `"${WIN_TARGET.toUpperCase()}"`, args: [], enabled: false }], WIN_TARGET)).toEqual({ enabled: false, startHidden: false, disabledBySystem: true });
    expect(winLoginState([{ name: LOGIN_ITEM_NAME, path: "E:\\old\\releases\\x\\cutex.exe", args: [], enabled: true }], WIN_TARGET)).toEqual({ enabled: false, startHidden: false, pointsElsewhere: true });
    expect(winLoginState([{ name: "Other", path: WIN_TARGET, args: [], enabled: true }], WIN_TARGET)).toEqual({ enabled: false, startHidden: false });
  });
  it("a side instance reads but never writes", () => {
    for (const env of [{ CUTEX_DESKTOP_MULTI_INSTANCE: "1" }, { CUTEX_DESKTOP_USER_DATA: "D:\\tmp\\ud" }]) {
      const { io, calls } = fakeIo("win32", WIN_EXE, env);
      expect(readLoginItem(io).blocked).toBe("sideInstance");
      expect(() => writeLoginItem(io, { enabled: true, startHidden: false })).toThrow(/login_item_blocked: sideInstance/);
      expect(calls).toEqual([]);
    }
  });
});

describe("Linux XDG autostart", () => {
  it("writes and removes the .desktop file at current/cutex", () => {
    const { io, files } = fakeIo("linux", LINUX_EXE);
    expect(writeLoginItem(io, { enabled: true, startHidden: false })).toEqual({ blocked: null, enabled: true, startHidden: false });
    expect([...files.keys()][0]!.replace(/\\/g, "/")).toBe("/home/o/.config/autostart/cutex-desktop.desktop");
    const text = [...files.values()][0]!;
    expect(text).toContain(`Exec="${LINUX_TARGET}"\n`);
    expect(writeLoginItem(io, { enabled: true, startHidden: true }).startHidden).toBe(true);
    expect(writeLoginItem(io, { enabled: false, startHidden: false }).enabled).toBe(false);
    expect(files.size).toBe(0);
  });
  it("parses quoting, Hidden=true and another install", () => {
    const odd = "/home/o/My \"Apps\"/current/cutex";
    expect(autostartState(autostartEntry(odd, true), odd)).toEqual({ enabled: true, startHidden: true });
    expect(autostartState(autostartEntry(LINUX_TARGET, false) + "Hidden=true\n", LINUX_TARGET)).toEqual({ enabled: false, startHidden: false, disabledBySystem: true });
    expect(autostartState(autostartEntry("/elsewhere/current/cutex", false), LINUX_TARGET)).toMatchObject({ enabled: false, pointsElsewhere: true });
    expect(autostartState(null, LINUX_TARGET)).toEqual({ enabled: false, startHidden: false });
  });
});

describe("macOS and hidden start", () => {
  it("registers the running launcher bundle; hidden is kept in prefs", () => {
    const { io, calls } = fakeIo("darwin", "/Users/o/Applications/Cutex.app/Contents/MacOS/Cutex");
    expect(writeLoginItem(io, { enabled: true, startHidden: true })).toEqual({ blocked: null, enabled: true, startHidden: true });
    expect(calls).toEqual([{ openAtLogin: true }]);
    expect(startedHiddenAtLogin(io, [], () => true)).toBe(true);
    expect(startedHiddenAtLogin(io, [], () => false)).toBe(false);
  });
  it("Windows / Linux: only the login item's argument hides the window", () => {
    const { io } = fakeIo("win32", WIN_EXE);
    expect(startedHiddenAtLogin(io, ["cutex.exe", LOGIN_HIDDEN_ARG], () => false)).toBe(true);
    expect(startedHiddenAtLogin(io, ["cutex.exe"], () => true)).toBe(false);
  });
});
