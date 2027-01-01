import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { installLayout, type InstallLayout } from "../src/shared/update";
import { AUTOSTART_FILE, LEGACY_AUTOSTART_FILE, LEGACY_LOGIN_ITEM_NAME, LOGIN_HIDDEN_ARG, LOGIN_ITEM_NAME, autostartEntry, type WinLaunchItem } from "../src/shared/loginItem";
import { launcherSpec, startMenuShortcutPath, taskbarPinDir, type ShortcutSpec } from "../src/shared/winShortcuts";
import { captureLauncherEntries, repairLauncherEntries, captureEntriesIn, repairEntriesIn, type LauncherIo } from "../src/main/launcherEntries";
import { uninstallRegistryValues } from "../src/main/uninstall";

vi.mock("electron", () => ({ app: { isPackaged: true }, shell: {} }));
vi.mock("../src/main/updater", () => ({ realExecPath() { return "/fake-only"; } }));

function fixture(platform: "linux" | "win32") {
  const win = platform === "win32";
  const base = win ? "D:\\用户 Files\\Client" : "/home/使用者 Apps/Client";
  const sep = win ? "\\" : "/";
  const make = (release: string, name: string): InstallLayout => {
    const layout = installLayout([base, "releases", release, name + (win ? ".exe" : "")].join(sep), sep);
    if ("reason" in layout) throw new Error(layout.reason);
    return layout;
  };
  const from = make("0.3.0", "cutex");
  const to = make("0.3.1", "tethys-une");
  const data = win ? "D:\\Profile" : "/profile/share";
  const config = "/isolated/config/autostart";
  const desktop = "D:\\桌面";
  const links = new Map<string, ShortcutSpec>();
  const files = new Map<string, string>();
  const login = new Map<string, WinLaunchItem>();
  const registration = win ? uninstallRegistryValues(from, "0.3.0") : {};
  const io: LauncherIo = {
    platform, desktop, data,
    registration: () => Object.entries(registration).map(([k, v]) => "    " + k + "    REG_SZ    " + v).join("\r\n"),
    setValue(key, value) { Object.assign(registration, { [key]: value }); },
    links: {
      exists: p => links.has(p),
      read: p => links.get(p) ?? null,
      write(p, _, value) { links.set(p, value); return true; },
      links: d => [...links.keys()].filter(p => win32.dirname(p) === d).map(p => win32.basename(p)),
      remove: p => { links.delete(p); },
      log: () => {},
    },
    login: {
      env: { packaged: true, platform, execPath: join(from.releaseDir, ...from.launcher), env: {} },
      getLogin: () => ({ openAtLogin: false, launchItems: [...login.values()] }),
      setLogin(s) {
        if (!s.openAtLogin) login.delete(s.name!);
        else login.set(s.name!, { path: s.path!, name: s.name!, args: s.args!, enabled: s.enabled! });
      },
      macHidden: () => false, setMacHidden: () => {},
      autostartDir: () => config, readText: p => files.get(p) ?? null,
      writeText: (p, text) => { files.set(p, text); },
      remove: p => { files.delete(p); },
    },
  };
  return { from, to, io, files, links, login, registration, data, config };
}

describe("reversible managed launchers", () => {
  it("does not replace a foreign Run value hidden by Electron's executable filter", () => {
    const { from, to, io, login } = fixture("win32");
    io.login!.runNameExists = name => name === LOGIN_ITEM_NAME;
    login.set(LEGACY_LOGIN_ITEM_NAME, { name: LEGACY_LOGIN_ITEM_NAME, path: launcherSpec(from).target, enabled: true, args: [] });
    const snapshot = captureEntriesIn(io, from);
    expect(() => repairEntriesIn(io, from, to, "0.3.1", snapshot)).toThrow(/already in use/);
    expect([...login.keys()]).toEqual([LEGACY_LOGIN_ITEM_NAME]);
  });

  it("moves only this root's links, disabled login and uninstall registration; replay and rollback are idempotent", () => {
    const { from, to, io, links, login, registration, data } = fixture("win32");
    const old = launcherSpec(from, "D:\\Profile\\app-icons\\ink.ico");
    const start = startMenuShortcutPath(data);
    const pin = win32.join(taskbarPinDir(data), "Cutex (2).lnk");
    const foreign = win32.join(io.desktop, "other.lnk");
    const custom = win32.join(io.desktop, "custom.lnk");
    links.set(start, old);
    links.set(pin, old);
    links.set(custom, { ...old, args: "--different-profile" });
    links.set(foreign, { ...old, target: "E:\\Other\\current\\cutex.exe" });
    const run = { name: LEGACY_LOGIN_ITEM_NAME, path: old.target, enabled: false, args: [LOGIN_HIDDEN_ARG] };
    login.set(run.name, run);
    const before = structuredClone({ links, login, registration });
    const snapshot = JSON.parse(JSON.stringify(captureEntriesIn(io, from)));
    const repair = (reverse = false) => repairEntriesIn(io, from, to, "0.3.1", snapshot, reverse);
    repair();
    repair();
    expect(links.get(pin)).toEqual(launcherSpec(to, old.icon));
    expect(links.get(start)).toEqual(launcherSpec(to, old.icon));
    expect(links.get(custom)).toEqual(before.links.get(custom));
    expect(links.get(foreign)).toEqual(before.links.get(foreign));
    expect(login.size).toBe(1);
    expect(login.get(LOGIN_ITEM_NAME)).toEqual({ ...run, name: LOGIN_ITEM_NAME, path: launcherSpec(to).target });
    expect(registration).toEqual(uninstallRegistryValues(to, "0.3.1"));
    repair(true);
    repair(true);
    expect({ links, login, registration }).toEqual(before);
  });

  it("can resume or undo a partial registry update without creating a new login", () => {
    const { from, to, io, login, registration } = fixture("win32");
    const snapshot = captureEntriesIn(io, from);
    const write = io.setValue;
    io.setValue = (key, value) => {
      if (key === "UninstallString") throw new Error("registry unavailable");
      write(key, value);
    };
    const repair = (reverse = false) => repairEntriesIn(io, from, to, "0.3.1", snapshot, reverse);
    expect(repair).toThrow("registry unavailable");
    io.setValue = write;
    repair(true);
    expect(registration).toEqual(uninstallRegistryValues(from, "0.3.0"));
    repair();
    expect(registration).toEqual(uninstallRegistryValues(to, "0.3.1"));
    expect(login.size).toBe(0);
  });

  it("isolates XDG config from applications, preserving Hidden, arguments, TryExec, icon and line endings", () => {
    const { from, to, io, data, config, files } = fixture("linux");
    const old = from.currentLink + "/cutex";
    const next = to.currentLink + "/tethys-une";
    const menu = join(data, "applications", LEGACY_AUTOSTART_FILE);
    const previous = join(config, LEGACY_AUTOSTART_FILE);
    const current = join(config, AUTOSTART_FILE);
    const uninstall = join(data, "applications", "cutex-desktop-uninstall.desktop");
    const menuText = ['[Desktop Entry]', 'Type=Application', 'Name=Cutex', 'Exec="' + old + '" %U', 'TryExec=' + old, 'Icon=cutex-desktop-ink', ''].join("\r\n");
    files.set(menu, menuText);
    files.set(previous, autostartEntry(old, true).replace("TethysUNE", "Cutex") + "Hidden=true\n");
    files.set(uninstall, menuText.replace("Name=Cutex", "Name=Uninstall Cutex").replace("%U", "--uninstall"));
    const before = new Map(files);
    const snapshot = JSON.parse(JSON.stringify(captureEntriesIn(io, from)));
    const repair = (reverse = false) => repairEntriesIn(io, from, to, "0.3.1", snapshot, reverse);
    repair();
    repair();
    expect(files.get(menu)).toBe(menuText.replaceAll(old, next).replace("Name=Cutex", "Name=TethysUNE"));
    expect(files.get(current)).toBe(autostartEntry(next, true) + "Hidden=true\n");
    expect(files.has(previous)).toBe(false);
    expect(files.get(uninstall)).toContain('Exec="' + next + '" --uninstall');
    repair(true);
    repair(true);
    expect(files).toEqual(before);
  });

  it("never deletes the only working login on failed verification, or restores over a subsequent user edit", () => {
    const { from, to, io, config, files } = fixture("linux");
    const legacy = join(config, LEGACY_AUTOSTART_FILE);
    const current = join(config, AUTOSTART_FILE);
    files.set(legacy, autostartEntry(from.currentLink + "/cutex", false));
    const snapshot = captureEntriesIn(io, from);
    const write = io.login!.writeText;
    io.login!.writeText = () => {};
    const repair = (reverse = false) => repairEntriesIn(io, from, to, "0.3.1", snapshot, reverse);
    expect(repair).toThrow(/verification/);
    expect(files.has(legacy)).toBe(true);
    io.login!.writeText = write;
    repair();
    files.set(current, "my new login");
    expect(() => repair(true)).toThrow();
    expect(files.get(current)).toBe("my new login");
    expect(files.has(legacy)).toBe(false);
  });
});

it.runIf(process.platform === "linux")("restores the old menu after the newly selected executable was lost; rejects another journal", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "launcher-使用者 ")));
  const scratch = join(root, "scratch");
  vi.stubEnv("TETHYS_UNE_DESKTOP_SHORTCUT_ROOT", scratch);
  try {
    const make = (version: string, name: string) => {
      const dir = join(root, "releases", version);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), "fixture");
      return installLayout(join(dir, name), "/") as InstallLayout;
    };
    const from = make("0.3.0", "cutex");
    const to = make("0.3.1", "tethys-une");
    symlinkSync(from.releaseDir, from.currentLink);
    const menu = join(scratch, "applications", "cutex-desktop.desktop");
    mkdirSync(join(scratch, "applications"), { recursive: true });
    const original = '[Desktop Entry]\nName=Cutex\nType=Application\nExec="' + from.currentLink + '/cutex"\n';
    writeFileSync(menu, original);
    const before = captureLauncherEntries(from, to);
    const repair = (rollback = false) => repairLauncherEntries(from, to, "0.3.1", before, rollback);
    expect(repair).toThrow(/current/);
    unlinkSync(from.currentLink);
    symlinkSync(to.releaseDir, from.currentLink);
    expect(() => repairLauncherEntries(from, to, "0.3.1", { ...before, previous: "/foreign" })).toThrow(/journal/);
    repair();
    expect(readFileSync(menu, "utf8")).toContain('/current/tethys-une"');
    unlinkSync(join(to.releaseDir, "tethys-une"));
    unlinkSync(from.currentLink);
    symlinkSync(from.releaseDir, from.currentLink);
    repair(true);
    expect(readFileSync(menu, "utf8")).toBe(original);
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});
