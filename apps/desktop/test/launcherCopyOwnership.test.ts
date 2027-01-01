import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { ReleaseMaintenance } from "../src/main/releaseMaintenance";

it.each(["Cutex", "TethysUNE"])("leaves another installation's interrupted %s clone alone", async product => {
  const root = await mkdtemp(join(tmpdir(), "launcher-ownership-"));
  try {
    const apps = join(root, "Applications");
    const release = join(root, "releases", "active");
    const bundle = product + ".app";
    const name = ".launcher-copy-" + "a".repeat(32);
    const entries = [name, "." + bundle + ".new-123-" + "b".repeat(32)];
    for (const entry of entries) {
      await mkdir(join(apps, entry), { recursive: true });
      await writeFile(join(apps, entry, "keep"), "foreign");
    }
    await mkdir(release, { recursive: true });
    await writeFile(join(root, ".launcher-copy.json"), JSON.stringify({ name, identity: "0:0:0" }));
    const maintenance = new ReleaseMaintenance({
      baseDir: root, releaseDir: release, releasesDir: join(root, "releases"),
      currentLink: release, launcher: [bundle, "Contents", "MacOS", product],
    }, () => {});
    vi.spyOn(maintenance, "launcherDir").mockReturnValue(apps);
    await maintenance.syncLauncherAtStartup();
    for (const entry of entries) expect(await readFile(join(apps, entry, "keep"), "utf8")).toBe("foreign");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
