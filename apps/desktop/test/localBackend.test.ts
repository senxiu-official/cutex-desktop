import { mkdtemp, mkdir, symlink, writeFile, rm, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { findLocalBackend } from "../src/main/localBackend";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "bridge-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });
const linux = it.skipIf(process.platform !== "linux");

linux.each(["cutex", "tethys-une-core"])("requires a unique managed %s and its exact selected pair", async name => {
  const bases = ["cutex", "tethys-une-core"].map(n => join(dir, n));
  const base = join(dir, name), other = bases.find(b => b !== base)!;
  const active = join(base, "releases", "0.3.0");
  await mkdir(active, { recursive: true });
  await writeFile(join(base, "install.json"), JSON.stringify({ schema: "cutex/install/v1", os: "linux", activeRelease: "0.3.0" }));
  await symlink("releases/0.3.0", join(base, "current"));
  await writeFile(join(active, "cutex"), "fixture");
  expect(await findLocalBackend(bases)).toBeUndefined();
  await writeFile(join(active, "cutex-mcp"), "fixture");
  expect(await findLocalBackend(bases)).toEqual({ base, exe: join(base, "current", "cutex") });
  await mkdir(other);
  expect(await findLocalBackend(bases)).toBeUndefined();
  await rename(other, join(dir, "gone"));
  await symlink("missing", other);
  expect(await findLocalBackend(bases)).toBeUndefined();
  await rm(other);
  await writeFile(join(base, "install.json"), JSON.stringify({ schema: "cutex/install/v1", os: "linux", activeRelease: "other" }));
  expect(await findLocalBackend(bases)).toBeUndefined();
});
