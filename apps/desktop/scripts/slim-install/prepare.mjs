import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../../../../", import.meta.url));
const root = mkdtempSync(join(resolve(process.argv[2] ?? tmpdir()), "slim-probe-"));
const paths = ["apps", "packages", "services", "scripts", "package.json", "pnpm-*.yaml", "tsconfig.base.json", "NOTICE", "LICENSE"];
const files = execFileSync("git", ["ls-files", "-z", "--", ...paths], { cwd: source, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
for (const file of files.split("\0").filter(Boolean)) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  copyFileSync(join(source, file), join(root, file));
}

const renderer = join(root, "apps/desktop/src/renderer/src");
const modules = join(renderer, "modules");
function replaceOnce(file, before, after) {
  const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  if (text.split(before).length !== 2) throw new Error(`Expected exactly one ${before} in ${file}`);
  writeFileSync(file, text.replace(before, after));
}

const registry = join(modules, "registry.ts");
replaceOnce(registry, 'import alarms from "./alarms";\n', "");
replaceOnce(registry, "\n  alarms,\n", "\n");
for (const file of ["i18nCatalog.ts", "i18nCatalogEn.ts"]) {
  replaceOnce(join(modules, file), '"!./desk-pet/**"', '"!./alarms/**", "!./desk-pet/**"');
}

const envelope = { version: "1.0.0", moduleApi: "^1.41", packOnly: true, styles: true };
writeFileSync(join(modules, "alarms/pack.json"), JSON.stringify(envelope, null, 2) + "\n", { flag: "wx" });
const exportsByPath = {
  "components/StatusChip": "StatusChip, StatusMore",
  "lib/altOverlayCounts": "lendOverlayCounts",
  "lib/armedConfirm": "ARMED_BUTTON, useArmed",
  "lib/capsuleRows": "CAPSULE_LINE, CAPSULE_ROW_ACTION, CAPSULE_ROW_MAIN, capsuleRowActions",
  "lib/conversationScope": "useConvViewHost",
  "lib/delegationsView": "useAgentNames",
  "lib/directorTarget": "DIRECTOR_ALARM_PLACEHOLDER, directorRefOf, directorSessionOf, resolvedTarget, type DirectorTarget",
  "lib/focusRequest": "flashElement",
  "lib/hiddenIds": "createHiddenIds",
  "lib/listFilter": "FILTER_FROM, matchesFilter",
  "lib/searchField": "SEARCH_FIELD",
  "lib/shelves": "SHELF_TOAST_MS",
  "lib/statusListLimit": "limitRows, MoreRows, useStatusListLimit",
  "lib/undoToast": "deferWithUndo",
  "lib/viewKey": "viewKey",
  "modules/app": "services",
};
const facade = Object.entries(exportsByPath).map(([path, names]) => `export { ${names} } from "../${path}";`);
writeFileSync(join(modules, "alarmSurface.ts"), facade.join("\n") + "\n", { flag: "wx" });
const host = join(modules, "packHost.ts");
replaceOnce(host, 'import * as react from "react";', 'import * as alarmSurface from "./alarmSurface";\nimport * as react from "react";');
replaceOnce(host, "  ...MODULE_API_HOST,", '  "@cutex-desktop/app/modules/alarmSurface": alarmSurface,\n  ...MODULE_API_HOST,');
for (const file of ["AlarmsStatus.tsx", "model.ts", "openMessage.ts", "store.ts", "useAlarmsStatus.tsx"]) {
  const path = join(modules, "alarms", file);
  const text = readFileSync(path, "utf8").replace(/from "(\.\.\/app|\.\.\/\.\.\/[^"]+)";/g, (original, spec) => {
    const key = spec === "../app" ? "modules/app" : spec.slice(6);
    return Object.hasOwn(exportsByPath, key) ? 'from "../alarmSurface";' : original;
  });
  writeFileSync(path, text);
}

const mock = join(renderer, "dev/mockModulePacks.ts");
const index = 'const INDEX_PACKS: NonNullable<ModulePacksView["index"]>["packs"] = [';
replaceOnce(mock, index, `import probe from "./slimProbe.json";\n${index}\n  { ...probe.offer, compat: "ok" },`);
const entry = "const entry = (id: string, version: string): InstalledPackView => (";
replaceOnce(mock, entry, `${entry}id === probe.offer.id ? { ...probe.installed, compat: "ok" } : `);
console.log(root);
