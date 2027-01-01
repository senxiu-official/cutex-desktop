import { expect, it, vi } from "vitest";
import { installLayout } from "../src/shared/update";
import { cleanupEnvironment, ownedUninstallRegistration, uninstallCandidates, blockedByRetainedPath, changedUninstallRegistryValues, parseUninstallSelection,
  uninstallLoginItems, uninstallRegistryValues, windowsUninstallKey, unavailableBackendIssue, backendUninstallNotices } from "../src/main/uninstall";
import { resolve } from "node:path";

vi.mock("electron", () => ({ app: {}, shell: {} }));
vi.mock("../src/main/updater", () => ({ realExecPath: () => "" }));

const uninstallSelection = { previewId: "id", removeBackend: true, removeDesktopData: false, removeBackendData: false };

it("reads physical paths and retention guidance from both preview and apply without adding removal targets", () => {
  const path = "D:\\Shared data\\原目录";
  const retainedData = { path, reason: "outsideRemovalScope", detail: "Verify the path before any manual cleanup." };
  const issue = { code: "protectedPathOverlap", area: "backend", blocking: false, detail: "Linked data is protected.", path } as const;
  expect(backendUninstallNotices({ issues: [issue], retainedData })).toEqual({ issues: [issue], retainedData });
  expect(backendUninstallNotices({ retainedData: { ...retainedData, option: "removeBackendData" } }).retainedData).toEqual(retainedData);
  expect(backendUninstallNotices({ issues: [{ ...issue, blocking: true }] }).issues?.[0]).toMatchObject({ path, blocking: true });
});

it("preserves the old path in detail and ignores malformed optional retention metadata", () => {
  const legacy = { code: "protectedPathOverlap", area: "backend", blocking: false, detail: "/fixture/kept" } as const;
  for (const retainedData of [undefined, null, "/fixture", { path: [] }, { path: " " }]) {
    const parsed = backendUninstallNotices({ issues: [legacy], retainedData });
    expect(parsed.issues?.[0]).toMatchObject(legacy);
    expect(parsed.retainedData).toBeUndefined();
  }
});

it("keeps removal disabled and distinguishes conflicting install or data roots from an unverifiable install", () => {
  const install = { kind: "backendInstall", disposition: "keep", path: "private-install", bytes: null } as const;
  const data = { ...install, kind: "backendData", path: "private-data" } as const;
  expect(unavailableBackendIssue([install, data]).reason).toBeUndefined();
  for (const duplicate of [install, data]) {
    const issue = unavailableBackendIssue([install, data, { ...duplicate, path: "other-private" }]);
    expect(issue).toMatchObject({ code: "backendUnavailable", area: "backend", blocking: false, reason: "backendRootConflict" });
    expect(JSON.stringify(issue)).not.toContain("private");
  }
});

it("only accepts boolean selections paired with an owned preview", () => {
  expect(parseUninstallSelection(uninstallSelection)).toEqual(uninstallSelection);
  expect(parseUninstallSelection({ ...uninstallSelection, removeDesktopData: "yes" })).toBeUndefined();
  expect(parseUninstallSelection({ ...uninstallSelection, path: "C:/somewhere" })).toBeUndefined();
  expect(parseUninstallSelection({ ...uninstallSelection, removeBackend: false, removeBackendData: true })).toBeUndefined();
});

it("registers the stable, quoted launcher with the running package version", () => {
  const layout = installLayout("D:\\Cutex App\\releases\\r555\\cutex.exe", "\\");
  if ("reason" in layout) throw new Error(layout.reason);
  expect(uninstallRegistryValues(layout, "0.2.11-r555")).toEqual({
    DisplayName: "TethysUNE", DisplayVersion: "0.2.11-r555", Publisher: "TethysUNE", InstallLocation: "D:\\Cutex App",
    DisplayIcon: "D:\\Cutex App\\current\\cutex.exe,0",
    UninstallString: '"D:\\Cutex App\\current\\cutex.exe" --uninstall',
  });
});

it("leaves an unchanged registry registration alone and only updates changed values", () => {
  const query = "HKEY_CURRENT_USER\\fake\r\n    DisplayName    REG_SZ    Cutex\r\n    displayversion    REG_SZ    1.0.0\r\n";
  expect(changedUninstallRegistryValues({ DisplayName: "Cutex", DisplayVersion: "1.0.0" }, query)).toEqual([]);
  expect(changedUninstallRegistryValues({ DisplayName: "Cutex", DisplayVersion: "1.1.0" }, query))
    .toEqual([["DisplayVersion", "1.1.0"]]);
});

it("skips the real registry for every isolated desktop launch", () => {
  for (const override of [{ CUTEX_DESKTOP_SHORTCUT_ROOT: "scratch" }, { CUTEX_DESKTOP_USER_DATA: "private" },
    { CUTEX_DESKTOP_MULTI_INSTANCE: "1" }]) {
    expect(windowsUninstallKey(resolve("install"), { APPDATA: "app-data", ...override })).toBeUndefined();
  }
  if (process.platform === "win32") expect(windowsUninstallKey(resolve("install"), { APPDATA: "app-data" })).toMatch(/\\Cutex\.[a-f0-9]{20}$/);
});

it("protects paths under the removal target without blocking a retained ancestor", () => {
  const target = resolve("programs", "Cutex", "releases");
  const nested = resolve(target, "project");
  expect(blockedByRetainedPath(target, [resolve("programs")])).toBeUndefined();
  expect(blockedByRetainedPath(target, [resolve("programs"), nested])).toBe(nested);
});

it("derives the new stable executable without changing the uninstall identity", () => {
  const layout = installLayout("D:\\Cutex App\\releases\\r2\\tethys-une.exe", "\\");
  if ("reason" in layout) throw new Error(layout.reason);
  const values = uninstallRegistryValues(layout, "0.3.1");
  expect(values).toMatchObject({ DisplayIcon: "D:\\Cutex App\\current\\tethys-une.exe,0",
    UninstallString: '"D:\\Cutex App\\current\\tethys-une.exe" --uninstall' });
  const query = Object.entries(values).map(([key, value]) => "    " + key + "    REG_SZ    " + value).join("\n");
  expect(ownedUninstallRegistration(layout, query)).toBe(true);
  expect(ownedUninstallRegistration(layout, query.replace("D:\\Cutex", "E:\\Other"))).toBe(false);
  expect(ownedUninstallRegistration(layout, query.replace("--uninstall", "--other"))).toBe(false);
});

it("includes only user Run values of this launcher in the removal preview", () => {
  const layout = installLayout("D:\\Cutex App\\releases\\r2\\tethys-une.exe", "\\");
  if ("reason" in layout) throw new Error(layout.reason);
  const own = { path: "D:\\Cutex App\\current\\tethys-une.exe", enabled: false, args: ["--start-hidden"], name: "Cutex", scope: "user" };
  expect(uninstallLoginItems(layout, [own, { ...own, name: "TethysUNE", args: [] }, { ...own, scope: "machine" },
    { ...own, path: "D:\\Other\\current\\tethys-une.exe" }, { ...own, args: ["--different"] }, { ...own, name: "Other" }]))
    .toEqual([{ name: "Cutex", target: own.path, hidden: true }, { name: "TethysUNE", target: own.path, hidden: false }]);
});

it("keeps old and new backend roots separate, without forwarding product secrets to workers", () => {
  const home = resolve("test-home");
  const data = resolve("test-data");
  const env = { HOME: home, XDG_DATA_HOME: data, TETHYS_UNE_TEST_FORBID_REAL_HOME: "1",
    CUTEX_TOKEN: "fake", TETHYS_UNE_TOKEN: "fake", TETHYS_UNE_DESKTOP_TOKEN: "fake", TEST_API_KEY: "fake" };
  expect(uninstallCandidates(env, "linux", home)).toEqual({
    programs: [resolve(data, "cutex"), resolve(data, "tethys-une-core")],
    data: [resolve(home, ".cutex"), resolve(home, ".tethys-une")], allow: true,
  });
  expect(uninstallCandidates({ ...env, TETHYS_UNE_DESKTOP_MULTI_INSTANCE: "1" }, "linux", home))
    .toEqual({ programs: [], data: [], allow: false });
  expect(uninstallCandidates({ ...env, CUTEX_HOME: "private" }, "linux", home).allow).toBe(false);
  expect(cleanupEnvironment(env)).toEqual({ HOME: home, XDG_DATA_HOME: data, TETHYS_UNE_TEST_FORBID_REAL_HOME: "1" });
});
