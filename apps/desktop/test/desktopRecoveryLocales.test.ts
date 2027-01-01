import { expect, it } from "vitest";
import { APP_LOCALES } from "../src/shared/locales";
import { loadedCatalog, loadLocale } from "../src/renderer/src/i18n";
import { en } from "../src/renderer/src/i18n/en";

it.each(APP_LOCALES)("%s explains local conflicts and uses the service menu label in help", async locale => {
  await loadLocale(locale);
  const catalog = loadedCatalog(locale)!;
  for (const key of [
    "firstChat.backendRootConflict", "uninstall.issue.backendRootConflict", "uninstall.retainedData",
    "shell.openAtLogin.block.unmanagedEntry", "shell.openAtLogin.block.staleLauncher",
    "shell.openAtLogin.block.otherInstallation", "shell.openAtLogin.pointsElsewhere",
    "browser.copyServiceLink", "storage.dirs.pathPlaceholder",
  ] as const) {
    expect(catalog[key]?.trim(), key).toBeTruthy();
    if (locale !== "en" && locale !== "en-AU") expect(catalog[key], key).not.toBe(en[key]);
  }
  expect(catalog["shell.openAtLogin.block.otherInstallation"]?.match(/\{path\}/g)).toHaveLength(1);
  expect(catalog["shell.openAtLogin.pointsElsewhere"]).not.toContain("{path}");
  expect(catalog["storage.dirs.pathPlaceholder"]).toContain("D:\\Work\\chats");
  expect(catalog["remote-copies.changeFolderHint"]).toContain("Cutex Downloads");
  const copy = catalog["browser.copyServiceLink"]!;
  expect(copy).not.toContain("{{app}}");
  for (const suffix of ["serviceNote", "serviceRemote", "serviceNoPort"] as const) {
    expect(catalog[`browser.external.${suffix}`]).toContain(copy);
  }
  expect(catalog["browser.invalidUrl"]).toContain("cutex:service/");
});
