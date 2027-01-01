import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { isPlainDir } from "./portraitPacks";

type TempKind = "legacy" | "stage" | "legacy-invalid" | "install" | "prior";
const tempName = /^\.(legacy|stage|legacy-invalid|install|prior)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function removeResourceTemps(root: string, kinds: readonly TempKind[]) {
  if (!await isPlainDir(root)) return;
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const kind = tempName.exec(entry.name)?.[1];
    if (!kind || !kinds.some(allowed => allowed === kind)) continue;
    const path = join(root, entry.name);
    if (await isPlainDir(path)) await rm(path, { recursive: true, force: true }).catch(() => {});
  }
}
