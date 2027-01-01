import { strict as assert } from "node:assert";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const original = fileURLToPath(new URL("../../", import.meta.url));
const trial = resolve(process.argv[2], "apps/desktop");
const renderer = join(trial, "src/renderer");
assert.equal(JSON.parse(readFileSync(join(renderer, "src/modules/alarms/pack.json"), "utf8")).packOnly, true);
assert.match(readFileSync(join(renderer, "src/dev/mockModulePacks.ts"), "utf8"), /import probe from "\.\/slimProbe\.json"/);
const { buildPack } = await import(pathToFileURL(join(trial, "scripts/module-packs/build.mjs")).href);
const { entry, files } = await buildPack("alarms", join(trial, "out/slim-pack"), { logLevel: "warn" });
const { id, version, moduleApi, title, description, archive, host, styles } = entry;
const offer = { id, version, moduleApi, title, description, size: archive.size };
const installed = { id, version, moduleApi, title, host, entry: `/slim-pack/${entry.entry}`, styles: styles.map(style => `/slim-pack/${style}`) };
const preview = join(renderer, "slim-pack");
mkdirSync(preview, { recursive: true });
for (const file of files) {
  if (file.path === entry.entry || styles.includes(file.path)) writeFileSync(join(preview, file.path), file.data);
}
writeFileSync(join(renderer, "src/dev/slimProbe.json"), JSON.stringify({ offer, installed }, null, 2));
if (process.argv.includes("--pack-only")) {
  console.log(archive);
  process.exit(0);
}

function measure(app, bundled) {
  const root = join(app, "out/renderer");
  let raw = 0;
  let gzip = 0;
  let hasAlarmSync = false;
  for (const path of readdirSync(root, { recursive: true })) {
    if (!/\.(js|css)$/.test(path)) continue;
    const bytes = readFileSync(join(root, path));
    raw += bytes.length;
    gzip += gzipSync(bytes, { level: 9 }).length;
    hasAlarmSync ||= bytes.includes("cutex/alarms/changed");
  }
  assert.equal(hasAlarmSync, bundled, `Alarm listener in ${root}`);
  return { raw, gzip };
}

assert(files.find(file => file.path === entry.entry).data.includes("cutex/alarms/changed"));
const before = measure(original, true);
const after = measure(trial, false);
const saved = { raw: before.raw - after.raw, gzip: before.gzip - after.gzip };
console.log(JSON.stringify({ before, after, saved, archive, files: entry.files }, null, 2));
