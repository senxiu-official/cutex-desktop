import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { openQuickstartTarget, packageRootOf, quickstartRoots, quickstartUrl, resolveQuickstart } from "../src/shared/quickstart";

const posixJoin = (...parts: string[]) => parts.join("/");
const winJoin = (...parts: string[]) => parts.join("\\");

describe("quickstart", () => {
  it("finds the package root around resources/app", () => {
    expect(packageRootOf("/home/u/Applications/cutex-desktop/releases/0.1.1/resources/app")).toBe("/home/u/Applications/cutex-desktop/releases/0.1.1");
    expect(packageRootOf("C:\\Users\\u\\AppData\\Local\\Programs\\cutex-desktop-app\\releases\\0.1.1\\resources\\app")).toBe("C:\\Users\\u\\AppData\\Local\\Programs\\cutex-desktop-app\\releases\\0.1.1");
    expect(packageRootOf("/Users/u/Applications/cutex-desktop/releases/0.1.1.noindex/Cutex.app/Contents/Resources/app")).toBe("/Users/u/Applications/cutex-desktop/releases/0.1.1.noindex");
    expect(packageRootOf("/opt/elsewhere/app.asar")).toBeNull();
  });

  it("orders source checkout, release dir, package root; dev runs use the repository", () => {
    expect(quickstartRoots({ sourceDir: "/b/src", releaseDir: "/b/releases/abc", appPath: "/b/releases/abc/resources/app", packaged: true })).toEqual(["/b/src", "/b/releases/abc"]);
    expect(quickstartRoots({ sourceDir: null, releaseDir: null, appPath: "/repo/apps/desktop", packaged: false })).toEqual(["/repo"]);
  });

  it("opens the bundled copy of a release package", () => {
    const appPath = "/b/releases/0.1.1/resources/app";
    const target = resolveQuickstart({ sourceDir: null, releaseDir: null, appPath, packaged: true }, "en", (p) => p === "/b/releases/0.1.1/README.md", posixJoin);
    expect(target).toEqual({ kind: "file", path: "/b/releases/0.1.1/README.md" });
    const win = resolveQuickstart({ sourceDir: null, releaseDir: "C:\\b\\releases\\0.1.1", appPath: "C:\\b\\releases\\0.1.1\\resources\\app", packaged: true }, "en", (p) => p.endsWith("README.md"), winJoin);
    expect(win).toEqual({ kind: "file", path: "C:\\b\\releases\\0.1.1\\README.md" });
  });

  it("falls back to the published page only on a packaged app", () => {
    expect(resolveQuickstart({ sourceDir: null, releaseDir: null, appPath: "/Applications/Cutex.app/Contents/Resources/app", packaged: true }, "en", () => false, posixJoin)).toEqual({ kind: "url", url: quickstartUrl("en") });
    expect(resolveQuickstart({ sourceDir: null, releaseDir: null, appPath: "/repo/apps/desktop", packaged: false }, "en", () => false, posixJoin)).toBeNull();
    expect(quickstartUrl("en")).toMatch(/^https:\/\/github\.com\/.+\/blob\/release\/README\.md#quick-start$/);
  });

  it("opens the Chinese README on a Chinese UI and the English one otherwise", () => {
    const inputs = { sourceDir: null, releaseDir: "/b/releases/1", appPath: "/b/releases/1/resources/app", packaged: true };
    const file = (locale: string, exists: (p: string) => boolean = () => true) => resolveQuickstart(inputs, locale, exists, posixJoin);
    for (const locale of ["zh-CN", "zh-Hant-CN", "zh-Hant-TW", "zh-Hant-HK", "zh-Hant-MO"]) {
      expect(file(locale)).toEqual({ kind: "file", path: "/b/releases/1/README.zh-CN.md" });
      expect(file(locale, () => false)).toEqual({ kind: "url", url: "https://github.com/senxiu-official/tethys-une/blob/release/README.zh-CN.md#快速开始" });
    }
    for (const locale of ["en", "en-AU", "ja-JP", "de-DE"]) expect(file(locale)).toEqual({ kind: "file", path: "/b/releases/1/README.md" });
    expect(file("en", () => false)).toEqual({ kind: "url", url: "https://github.com/senxiu-official/tethys-une/blob/release/README.md#quick-start" });
    // An older package without the Chinese copy.
    expect(file("zh-CN", (p) => p.endsWith("/README.md"))).toEqual({ kind: "file", path: "/b/releases/1/README.md" });
  });

  it("links to headings the READMEs have", () => {
    const repo = join(__dirname, "../../..");
    for (const [locale, heading] of [["en", "## Quick start"], ["zh-CN", "## 快速开始"]] as const) {
      const target = resolveQuickstart({ sourceDir: repo, releaseDir: null, appPath: "", packaged: true }, locale, existsSync, join);
      if (target?.kind !== "file") throw new Error("no local README");
      expect(readFileSync(target.path, "utf8").split(/\r?\n/)).toContain(heading);
    }
  });

  it("opens the published page when the system cannot open the file", async () => {
    const target = { kind: "file", path: "/b/README.zh-CN.md" } as const;
    const url = vi.fn();
    await openQuickstartTarget(target, "zh-CN", { path: async () => "", url });
    expect(url).not.toHaveBeenCalled();
    await openQuickstartTarget(target, "zh-CN", { path: async () => "No application is associated", url });
    expect(url.mock.calls).toEqual([[quickstartUrl("zh-CN")]]);
    await openQuickstartTarget({ kind: "url", url: "https://example.com/" }, "en", { path: async () => { throw new Error("not a file"); }, url });
    expect(url).toHaveBeenLastCalledWith("https://example.com/");
  });
});
