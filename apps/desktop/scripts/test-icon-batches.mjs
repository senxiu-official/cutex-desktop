// From apps/desktop: node scripts/test-icon-batches.mjs [path-to-electron]
// A real, hidden Electron process exercises GC and the native codecs unavailable in jsdom.
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createRequire, builtinModules } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = mkdtempSync(join(tmpdir(), "cutex-icon-batch-"));
const entry = fileURLToPath(new URL("../test/iconBatch.electron.ts", import.meta.url));
console.log("Private test directory", root);
await build({
  configFile: false, publicDir: false, logLevel: "warn",
  build: {
    outDir: root, emptyOutDir: false, minify: false, target: "node22",
    lib: { entry, formats: ["cjs"], fileName: () => "probe.cjs" },
    rollupOptions: { external: id => id === "electron" || id.startsWith("node:") || builtinModules.includes(id) },
  },
});
const exe = process.argv[2] || createRequire(import.meta.url)("electron");
const env = { ...process.env, CUTEX_DESKTOP_USER_DATA: root, CUTEX_DESKTOP_MULTI_INSTANCE: "1" };
delete env.ELECTRON_RUN_AS_NODE;
const result = spawnSync(exe, [join(root, "probe.cjs")], {
  windowsHide: true, timeout: 120000, env, stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
