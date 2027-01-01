import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { APPEARANCE_PROOF, OPTIONAL_FONT_ID, appearanceFiles, type AppearanceProof } from "../src/shared/appearanceAssets";
import { writeTarGz } from "./module-packs/tar.mjs";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export function buildAppearanceAssets(app: string) {
  const archives = new Map<string, Buffer>();
  const proof: AppearanceProof = { schema: 1, assets: [] };
  for (const [id, names] of appearanceFiles) {
    const base = id === OPTIONAL_FONT_ID ? join(app, "src/renderer/src/assets/fonts/latin") : join(app, "resources/app-icons", id);
    const files = names.map(path => ({ path, data: readFileSync(join(base, path)) }));
    const compressed = writeTarGz(files);
    const sha256 = digest(compressed);
    const path = `${id}-${sha256}.tar.gz`;
    archives.set(path, compressed);
    proof.assets.push({
      id,
      files: files.map(file => ({ path: file.path, size: file.data.length, sha256: digest(file.data) })),
      archive: { path, size: compressed.length, sha256 },
    });
  }
  const bytes = Buffer.from(JSON.stringify(proof) + "\n");
  return { archives, bytes, name: `appearance-${digest(bytes)}.json` };
}

export function appearanceProof(app: string): Plugin {
  return {
    name: "cutex-appearance-proof",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: APPEARANCE_PROOF, source: buildAppearanceAssets(app).bytes });
    },
  };
}
