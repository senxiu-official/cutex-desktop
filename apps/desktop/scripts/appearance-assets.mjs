import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";
import { signMinisig } from "./module-packs/minisign.mjs";

const [out, option, ...rest] = process.argv.slice(2);
if (!out || (option && option !== "--test-sign") || rest.length) throw Error("usage: node scripts/appearance-assets.mjs OUT [--test-sign]");
const scripts = dirname(fileURLToPath(import.meta.url));
const app = resolve(scripts, "..");
const { module: build } = await runnerImport(join(scripts, "appearanceAssetsBuild.ts"));
const { bytes, name, archives } = build.buildAppearanceAssets(app);
if (!bytes.equals(await readFile(join(app, "out/main/appearance-proof.json")))) throw Error("rebuild the desktop from these assets first");
await mkdir(out, { recursive: true });
for (const [file, data] of archives) await writeFile(join(out, file), data, { flag: "wx" });
await writeFile(join(out, name), bytes, { flag: "wx" });
if (option) await writeFile(join(out, `${name}.minisig`), signMinisig(bytes, name), { flag: "wx" });
console.log(name);
