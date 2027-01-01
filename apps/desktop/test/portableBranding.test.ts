import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, it } from "vitest";

const script = (name: string) => readFileSync(resolve(__dirname, "../../../scripts", name), "utf8");
const page = "https://github.com/senxiu-official/tethys-une/releases";

it.runIf(process.platform === "linux")("packages a mock 0.3.0 Linux tree without source or a real runtime", () => {
  const root = mkdtempSync(join(tmpdir(), "portable 测试 "));
  function put(name: string, value = "") {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value);
  }
  try {
    put("scripts/package-portable.mjs", script("package-portable.mjs"));
    put("scripts/lib/linux-apparmor.sh", script("lib/linux-apparmor.sh"));
    put("scripts/third-party-notices.mjs", "export function thirdPartyNotices() {return 'fixture'}");
    put("apps/desktop/package.json", JSON.stringify({ name: "@cutex-desktop/app", productName: "Cutex" }));
    put("apps/desktop/node_modules/electron/package.json", "{}");
    put("apps/desktop/node_modules/electron/dist/electron", "fixture");
    put("apps/desktop/out/main/index.cjs");
    put("apps/desktop/out/main/appearance-proof.json");
    put("apps/desktop/resources/icons/icon.ico");
    for (const file of ["README.md", "README.zh-CN.md", "NOTICE", "LICENSES/fixture"]) put(file);
    const manual = "---\nname: cutex-docs\n---\nSee cutex-docs\n";
    put("skills/cutex-docs/SKILL.md", manual);
    put("skills/cutex-docs/ref/doc.md", "shared");
    const dest = join(root, "package");
    const get = (name: string) => readFileSync(join(dest, name), "utf8");
    const log = execFileSync(process.execPath, ["scripts/package-portable.mjs", dest, "--no-source", "--version", "0.3.0", "--release-page", page], {
      cwd: root, encoding: "utf8", env: { HOME: root, PATH: root, CUTEX_DESKTOP_MODULE_UPGRADE_DIR: "missing", TETHYS_UNE_DESKTOP_MODULE_UPGRADE_DIR: "" },
    });
    expect(log).toContain("portable TethysUNE 0.3.0");
    expect(get("cutex")).toBe("fixture");
    expect(existsSync(join(dest, "tethys-une"))).toBe(false);
    expect(JSON.parse(get("resources/app/package.json"))).toMatchObject({
      name: "@cutex-desktop/app", productName: "Cutex", version: "0.3.0", releasePage: page, sourceDir: null,
    });
    expect(get("skills/cutex-docs/SKILL.md")).toBe(manual);
    expect(get("skills/tethysune-docs/SKILL.md")).toBe(manual.replace("name: cutex-docs", "name: tethysune-docs"));
    for (const name of ["cutex-docs", "tethysune-docs"]) expect(get("skills/" + name + "/ref/doc.md")).toBe("shared");
    expect(get("scripts/lib/linux-apparmor.sh")).toBe(script("lib/linux-apparmor.sh"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("separates the display name from the Windows and macOS identities", () => {
  const pack = script("package-portable.mjs");
  expect(pack).toContain('const DISPLAY_NAME = "TethysUNE"');
  expect(pack).toContain("FileDescription: DISPLAY_NAME, ProductName: DISPLAY_NAME");
  expect(pack).toContain('InternalName: "cutex", OriginalFilename: "cutex.exe"');
  expect(pack).toContain('":CFBundleDisplayName", DISPLAY_NAME');
  for (const key of ["CFBundleName", "CFBundleExecutable"]) expect(pack).toContain('":' + key + '", "Cutex"');
  const win = script("install-portable.ps1");
  for (const value of ["'TethysUNE.lnk'", "'Cutex.lnk'", "$sc.Description = 'TethysUNE'", "$sc.TargetPath = Join-Path $current 'cutex.exe'"]) {
    expect(win).toContain(value);
  }
});

// The release package checker is maintainer tooling and is not part of the public tree.
it.skipIf(!existsSync(resolve(__dirname, "../../../scripts/check-public-package.mjs")))("checks the exact release page for 0.3.0 and preserves validation of historical packages", () => {
  const root = mkdtempSync(join(tmpdir(), "portable check "));
  const put = (name: string, value: string) => {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value);
  };
  try {
    const hidden = "apps/desktop/internal/external-subagents";
    put(hidden + "/pack.json", JSON.stringify({ id: "fixture-id" }));
    put("scripts/public-export/projects/cutex-desktop/project.json", JSON.stringify({ exclude: [hidden] }));
    put("scripts/check-public-package.mjs", script("check-public-package.mjs"));
    // Stand in for the nested profile suite. Only the package path from the command may reach it.
    put("apps/desktop/node_modules/vitest/package.json", JSON.stringify({ bin: { vitest: "fixture.cjs" } }));
    put("apps/desktop/node_modules/vitest/fixture.cjs", [
      'if (!process.env.CUTEX_PUBLIC_PACKAGE_JSON.endsWith("package.json")) process.exit(1);',
      'if (Object.values(process.env).includes("stale-fixture")) process.exit(2);',
    ].join("\n"));
    const old = "https://github.com/senxiu-official/cutex-desktop/releases/tag/v0.2.1";
    for (const [version, releasePage, status] of [
      ["0.2.1-r14", old, 0], ["0.3.0", page, 0], ["0.3.0", old, 1],
      ["0.3.0", page + "/tag/v0.3.0", 1], ["0.2.invalid", old, 1],
    ] as const) {
      put("pkg/resources/app/package.json", JSON.stringify({
        version, releasePage, channel: "release", sourceDir: null, nodeDir: null, commit: "a".repeat(40), dirty: false,
      }));
      const env: Record<string, string> = { HOME: root, PATH: root };
      for (const prefix of ["CUTEX_", "TETHYS_UNE_"]) {
        for (const key of ["PUBLIC_PACKAGE_JSON", "KEPT_USERDATA", "KEPT_BASE_CHANNEL"]) env[prefix + key] = "stale-fixture";
      }
      const result = spawnSync(process.execPath, ["scripts/check-public-package.mjs", "--package", "pkg"], { cwd: root, env, encoding: "utf8" });
      expect(result.status, result.stdout + result.stderr).toBe(status);
      if (status === 1) expect(result.stdout).toContain("FAIL  releasePage");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
