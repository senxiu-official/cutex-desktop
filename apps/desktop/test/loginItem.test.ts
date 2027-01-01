import { join, win32 } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: true, getLoginItemSettings: () => { throw new Error("real system touched"); }, setLoginItemSettings: () => { throw new Error("real system touched"); } } }));
vi.mock("../src/main/updater", () => ({ realExecPath: () => { throw new Error("real exec path read"); } }));

import { autostartEntry, autostartState, isSideInstance, LOGIN_HIDDEN_ARG, LOGIN_ITEM_NAME, loginTarget, winLoginState } from "../src/shared/loginItem";
import { migrateLoginItem, readLoginItem, readLoginItemForSettings, runTargetFromQuery, startedHiddenAtLogin, writeLoginItem, type LoginIo } from "../src/main/loginItem";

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
    expect([...files.keys()][0]!.replace(/\\/g, "/")).toBe("/home/o/.config/autostart/tethys-une.desktop");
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

describe("migration at startup", () => {
  it("moves only the previous Run value, verifying disabled and hidden before de-duplication", () => {
    const { io, calls, run } = fakeIo("win32", WIN_EXE);
    const original = { path: WIN_TARGET, args: [LOGIN_HIDDEN_ARG], enabled: false };
    run.set("Cutex", original);
    expect(readLoginItem(io)).toMatchObject({ disabledBySystem: true, startHidden: true });
    migrateLoginItem(io);
    migrateLoginItem(io);
    expect(run).toEqual(new Map([["TethysUNE", original]]));
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ name: "TethysUNE", enabled: false });
    expect(calls[1]).toMatchObject({ name: "Cutex", openAtLogin: false });
  });

  it("never switches a foreign login, writes from a side instance or re-enables an absent entry", () => {
    for (const env of [{ TETHYS_UNE_DESKTOP_MULTI_INSTANCE: "1" }, { TETHYS_UNE_DESKTOP_USER_DATA: "D:\\private" }]) {
      const { io, calls, run } = fakeIo("win32", WIN_EXE, env);
      run.set("Cutex", { path: WIN_TARGET, args: [], enabled: true });
      migrateLoginItem(io);
      expect(calls).toEqual([]);
    }
    const { io, calls, run } = fakeIo("win32", WIN_EXE);
    migrateLoginItem(io);
    run.set("Cutex", { path: "E:\\foreign\\current\\cutex.exe", args: [], enabled: true });
    expect(() => writeLoginItem(io, { enabled: false, startHidden: false })).toThrow();
    expect(calls).toEqual([]);
  });

  it("retains a verified new disabled XDG item and removes only the old entry of the same root", () => {
    const { io, files } = fakeIo("linux", LINUX_EXE);
    const old = join(io.autostartDir(), "cutex-desktop.desktop");
    const current = join(io.autostartDir(), "tethys-une.desktop");
    const off = autostartEntry(LINUX_TARGET, true).replace("enabled=true", "enabled=false");
    files.set(old, autostartEntry(LINUX_TARGET, false).replace("TethysUNE", "Cutex"));
    files.set(current, off);
    migrateLoginItem(io);
    expect(files).toEqual(new Map([[current, off]]));
    expect(readLoginItem(io)).toMatchObject({ disabledBySystem: true, startHidden: true });
  });
});

describe("explicit login retargeting", () => {
  it("returns only a verified foreign root for the old Windows name, including when Electron filters it", () => {
    const { io, run, calls } = fakeIo("win32", WIN_EXE);
    const root = "E:\\Apps\\另一 安装";
    const path = root + "\\current\\cutex.exe";
    run.set("Cutex", { path, enabled: true, args: [LOGIN_HIDDEN_ARG] });
    io.verifyOtherInstall = (base, target, own) => base === root && target === path && own === win32.dirname(win32.dirname(WIN_TARGET));
    const expected = { blocked: "otherInstallation", enabled: false, startHidden: false, otherInstallationPath: root };
    expect(readLoginItem(io)).toEqual(expected);
    expect(() => writeLoginItem(io, { enabled: true, startHidden: false })).toThrow("otherInstallation");
    expect(calls).toEqual([]);
    run.set("Cutex", { path, enabled: true, args: ["--private=never-render"] });
    expect(readLoginItem(io)).toEqual({ blocked: "unmanagedEntry", enabled: false, startHidden: false });
    run.clear();
    io.runNameExists = name => name === "Cutex";
    const raw = '\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    Cutex    REG_SZ    "' + path + '" --start-hidden';
    io.readRunTarget = name => runTargetFromQuery(raw + "\r\n", name);
    expect(readLoginItem(io)).toEqual(expected);
    for (const text of [raw + " --secret=test", raw.replace("REG_SZ", "REG_EXPAND_SZ"), raw + "\r\n    extra", raw + "\n--another", raw.replace("Cutex", "Other")]) {
      io.readRunTarget = name => runTargetFromQuery(text, name);
      expect(readLoginItem(io)).toEqual({ blocked: "unmanagedEntry", enabled: false, startHidden: false });
    }
  });

  it("requires both a generated XDG entry and a second real install before returning any path", () => {
    const { io, files } = fakeIo("linux", LINUX_EXE);
    const other = "/home/o/Other 安装";
    const path = other + "/current/tethys-une";
    const file = join(io.autostartDir(), "tethys-une.desktop");
    const text = autostartEntry(path, true);
    const unknown = { blocked: "unmanagedEntry", enabled: false, startHidden: false };
    files.set(file, text);
    io.verifyOtherInstall = () => false;
    expect(readLoginItem(io)).toEqual(unknown);
    io.verifyOtherInstall = (base, launcher) => base === other && launcher === path;
    expect(readLoginItem(io)).toEqual({ blocked: "otherInstallation", enabled: false, startHidden: false, otherInstallationPath: other });
    expect(() => writeLoginItem(io, { enabled: false, startHidden: false })).toThrow("otherInstallation");
    expect(files.get(file)).toBe(text);
    for (const edited of [text + "X-User=custom\n", text.replace("--start-hidden", "--secret=test"), text.replace("Terminal=false", "Terminal=true")]) {
      files.set(file, edited);
      expect(readLoginItem(io)).toEqual(unknown);
    }
    files.set(file, text);
    files.set(join(io.autostartDir(), "cutex-desktop.desktop"), autostartEntry(LINUX_TARGET, false));
    expect(readLoginItem(io)).toEqual(unknown);
  });

  it("offers repair of a Cutex Run item in this same installation only after opt-in", () => {
    const { io, run, calls } = fakeIo("win32", WIN_EXE.replace("cutex.exe", "tethys-une.exe"));
    const previous = { path: WIN_TARGET, args: [LOGIN_HIDDEN_ARG], enabled: false };
    run.set("Cutex", previous);
    // Simulate Electron's executable filter, including matching a now missing binary.
    io.getLogin = options => ({ openAtLogin: false, launchItems: [...run].filter(([, v]) => v.path === options?.path)
      .map(([name, v]) => ({ name, ...v })) });
    io.runNameExists = name => run.has(name);
    const remember = vi.fn();
    io.rememberTarget = remember;
    migrateLoginItem(io);
    expect(calls).toEqual([]);
    expect(remember).not.toHaveBeenCalled();
    io.launcherExists = () => true;
    expect(readLoginItem(io).blocked).toBe("unmanagedEntry");
    io.launcherExists = () => false;
    expect(readLoginItem(io)).toEqual({ blocked: null, enabled: false, startHidden: true, pointsElsewhere: true });
    const target = WIN_TARGET.replace("cutex.exe", "tethys-une.exe");
    expect(writeLoginItem(io, { enabled: true, startHidden: true })).toEqual({ blocked: null, enabled: true, startHidden: true });
    expect([...run]).toEqual([["TethysUNE", { ...previous, path: target, enabled: true }]]);
    expect(remember).toHaveBeenCalledWith(target);
  });

  it("only trusts a moved Run item if ownership was established for this target", () => {
    const { io, run, calls } = fakeIo("win32", WIN_EXE);
    const old = "D:\\先前 folder\\current\\cutex.exe";
    run.set("Cutex", { path: old, enabled: true, args: [] });
    expect(readLoginItem(io).blocked).toBe("unmanagedEntry");
    expect(() => writeLoginItem(io, { enabled: true, startHidden: true })).toThrow(/unmanagedEntry/);
    expect(calls).toEqual([]);
    io.previousTarget = path => path === WIN_TARGET ? old : null;
    expect(readLoginItem(io).pointsElsewhere).toBe(true);
    writeLoginItem(io, { enabled: true, startHidden: false });
    expect([...run]).toEqual([["TethysUNE", { path: WIN_TARGET, enabled: true, args: [] }]]);
  });

  it("exposes a blocked state before any write for a filtered Run collision, a manual command or stale current", () => {
    const { io, run, calls } = fakeIo("win32", WIN_EXE);
    for (const hidden of ["Cutex", "TethysUNE"]) {
      io.runNameExists = name => name === hidden;
      expect(readLoginItem(io).blocked).toBe("unmanagedEntry");
      expect(() => writeLoginItem(io, { enabled: true, startHidden: true })).toThrow(/unmanagedEntry/);
    }
    io.runNameExists = () => false;
    run.set("Cutex", { path: WIN_TARGET, enabled: true, args: ["--custom"] });
    expect(readLoginItem(io).blocked).toBe("unmanagedEntry");
    io.verifyTarget = () => false;
    expect(readLoginItem(io).blocked).toBe("staleLauncher");
    expect(() => writeLoginItem(io, { enabled: true, startHidden: true })).toThrow(/staleLauncher/);
    expect(calls).toEqual([]);
  });

  it("restores the original Run after failure retiring a verified moved entry", () => {
    const { io, run } = fakeIo("win32", WIN_EXE);
    const old = { path: "D:\\Old folder\\current\\cutex.exe", args: [], enabled: false };
    io.previousTarget = () => old.path;
    run.set("Cutex", old);
    const write = io.setLogin;
    io.setLogin = s => {
      write(s);
      if (s.name === "Cutex" && !s.openAtLogin) throw new Error("interrupted");
    };
    expect(() => writeLoginItem(io, { enabled: true, startHidden: true })).toThrow(/interrupted/);
    expect([...run]).toEqual([["Cutex", old]]);
  });

  it("keeps manual and unproven XDG files, then repairs only the proven old path", () => {
    const { io, files } = fakeIo("linux", LINUX_EXE);
    const oldFile = join(io.autostartDir(), "cutex-desktop.desktop");
    const previous = "/home/o/Old 安装/current/cutex";
    const legacy = autostartEntry(previous, true).replace("TethysUNE", "Cutex");
    files.set(oldFile, legacy);
    expect(readLoginItem(io).blocked).toBe("unmanagedEntry");
    io.previousTarget = () => previous;
    for (const edited of [legacy.replace("Cutex", "Custom"), legacy.replace("--start-hidden", "--args"),
      legacy + "OnlyShowIn=KDE;\n", legacy.replace("Terminal=false", "Terminal=true")]) {
      files.set(oldFile, edited);
      expect(readLoginItem(io).blocked).toBe("unmanagedEntry");
      expect(() => writeLoginItem(io, { enabled: true, startHidden: false })).toThrow(/unmanagedEntry/);
      expect([...files]).toEqual([[oldFile, edited]]);
    }
    files.set(oldFile, legacy);
    expect(readLoginItem(io)).toEqual({ enabled: false, blocked: null, startHidden: true, pointsElsewhere: true });
    const remove = io.remove;
    io.remove = p => { if (p === oldFile) throw new Error("denied"); remove(p); };
    expect(() => writeLoginItem(io, { enabled: true, startHidden: true })).toThrow(/denied/);
    expect([...files]).toEqual([[oldFile, legacy]]);
    io.remove = remove;
    writeLoginItem(io, { enabled: true, startHidden: true });
    expect([...files]).toEqual([[join(io.autostartDir(), "tethys-une.desktop"), autostartEntry(LINUX_TARGET, true)]]);
  });
});

it("queries both Windows Run names asynchronously and rechecks before writing", async () => {
  const { io } = fakeIo("win32", WIN_EXE);
  const sync = vi.fn(() => true);
  io.runNameExists = sync;
  const query = vi.fn(async (_name: string): Promise<string | null> => null);
  io.queryRun = query;
  const pending = readLoginItemForSettings(io);
  expect(query).toHaveBeenCalledTimes(2);
  expect(await pending).toEqual({ blocked: null, enabled: false, startHidden: false });
  expect(sync).not.toHaveBeenCalled();
  expect(() => writeLoginItem(io, { enabled: true, startHidden: false })).toThrow();
  expect(sync).toHaveBeenCalled();
});

it("blocks settings on failed or unrecognized Run queries without a synchronous retry", async () => {
  const { io } = fakeIo("win32", WIN_EXE);
  const sync = vi.fn(() => false);
  io.runNameExists = sync;
  io.queryRun = async () => { throw new Error("timeout"); };
  expect((await readLoginItemForSettings(io)).blocked).toBe("unmanagedEntry");
  io.queryRun = async name => name === "Cutex" ? "unknown" : null;
  expect((await readLoginItemForSettings(io)).blocked).toBe("unmanagedEntry");
  expect(sync).not.toHaveBeenCalled();
});
