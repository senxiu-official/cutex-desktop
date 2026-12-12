import { expect, it, vi } from "vitest";
import { installLayout } from "../src/shared/update";
import { blockedByRetainedPath, changedUninstallRegistryValues, parseUninstallSelection,
  uninstallRegistryValues, windowsUninstallKey } from "../src/main/uninstall";
import { resolve } from "node:path";

vi.mock("electron", () => ({ app: {}, shell: {} }));
vi.mock("../src/main/updater", () => ({ realExecPath: () => "" }));

const uninstallSelection = { previewId: "id", removeBackend: true, removeDesktopData: false, removeBackendData: false };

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
    DisplayName: "Cutex", DisplayVersion: "0.2.11-r555", Publisher: "Cutex", InstallLocation: "D:\\Cutex App",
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
