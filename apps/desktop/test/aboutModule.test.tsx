// Settings → 关于 (about module): the page shows the desktop version, the license and project links, and
// the built-in known issues (docs/known-issues.json, mirrored by docs/KNOWN-ISSUES.md) with zh-CN and en
// strings. The fetched list (shared/knownIssues.ts, main/knownIssues.ts) is covered in knownIssues.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ version: "0.1.2", opened: [] as string[], state: { daemon: { kind: "disconnected" }, hosts: null, features: new Set<string>(), openSettings: () => {} } as Record<string, unknown> }));

vi.mock("../src/renderer/src/bridge", () => ({
  api: { openExternal: (url: string) => void fx.opened.push(url), capabilities: () => Promise.resolve(null) },
  bridge: {},
  onEvent: () => () => {},
  cleanIpcMessage: (m: string) => m,
}));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join(",")})` : key), locale: "en" }),
}));
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useApp: Object.assign((select: (s: unknown) => unknown) => select(fx.state), { getState: () => fx.state, setState: () => {}, subscribe: () => () => {} }),
}));
vi.mock("../src/renderer/src/lib/update", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useUpdateStatus: () => ({ state: "idle", current: { commit: "abcdef1234567", committedAt: "2026-10-16T09:30:00Z", version: fx.version } }),
}));
vi.mock("../src/renderer/src/lib/runtimePackagesView", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useHostRuntimePackages: () => null,
  useOutdatedAgentCount: () => 0,
}));
vi.mock("../src/renderer/src/lib/runtimePackageStore", async (importOriginal) => ({ ...(await importOriginal<object>()), refreshRuntimePackages: () => Promise.resolve() }));
vi.mock("../src/renderer/src/components/settings/AboutDragon", () => ({ AboutDragon: () => null }));
// The page places the module's sections through the slot outlet; here they are rendered directly.
vi.mock("../src/renderer/src/modules/Outlet", async () => {
  const { AboutLinksSection, ChangelogSection, KnownIssuesSection } = await import("../src/renderer/src/modules/about/AboutSections");
  return { SettingsSections: ({ page }: { page: string }) => (page === "about" ? h("div", null, h(KnownIssuesSection), h(AboutLinksSection)) : page === "whats-new" ? h(ChangelogSection) : null) };
});

const { AboutPage } = await import("../src/renderer/src/components/settings/AppSettings");
const { BUNDLED_CHANGELOG } = await import("../src/renderer/src/modules/about/changelog");
const { ChangelogSection, olderReleases } = await import("../src/renderer/src/modules/about/AboutSections");
const { featureReleases } = await import("../src/renderer/src/lib/releaseNotes");
const { RELATED_REPO_URLS } = await import("../src/renderer/src/lib/update");
const { BUNDLED_KNOWN_ISSUES, ABOUT_LINKS } = await import("../src/renderer/src/modules/about/knownIssues");
const { parseKnownIssues } = await import("../src/shared/knownIssues");
const { applyTerms, DEFAULT_TERMS } = await import("../src/renderer/src/lib/terms");
const about = (await import("../src/renderer/src/modules/about")).default;

const root = join(__dirname, "../../..");
const json = JSON.parse(readFileSync(join(root, "docs/known-issues.json"), "utf8")) as { issues: unknown[] };
const en = (s: string) => applyTerms(s, DEFAULT_TERMS.en, "en");
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

describe("about module", () => {
  it("更早版本 (Settings → 新功能): the bundled changelog before 0.2 only, folded", () => {
    const older = olderReleases(BUNDLED_CHANGELOG.releases);
    // Together they are the whole changelog; 0.2 and later are 新功能's own entries.
    expect(older.length + featureReleases(BUNDLED_CHANGELOG.releases).length).toBe(BUNDLED_CHANGELOG.releases.length);
    expect(older.every((r) => r.version.startsWith("0.1."))).toBe(true);
    fx.version = "0.1.2";
    const page = renderToStaticMarkup(h(ChangelogSection));
    expect(page).toContain('data-changelog=""');
    expect(page).toContain('data-release="0.1.3"');
    expect(page).toContain('data-release="0.1.2"');
    expect(page).not.toContain(`data-release="${BUNDLED_CHANGELOG.releases[0]!.version}"`);
    // 0.1.2 lags the bundled list (it has newer releases): nothing badged, and nothing open (新功能 above is current).
    expect(page).not.toContain('aria-expanded="true"');
    expect(page).not.toContain("about.changelog.installed");
    expect(page).toContain("about.changelog.older");
    // A 0.2+ build: nothing here is installed, everything folded.
    fx.version = BUNDLED_CHANGELOG.releases[0]!.version;
    const newer = renderToStaticMarkup(h(ChangelogSection));
    fx.version = "0.1.2";
    expect(newer).not.toContain("about.changelog.installed");
    expect(newer).not.toContain('aria-expanded="true"');
    expect(page).toContain(`title="https://github.com/senxiu-official/tethys-une/blob/release/CHANGELOG.md"`);
    // 关于 no longer lists it.
    expect(renderToStaticMarkup(h(AboutPage))).not.toContain('data-changelog=""');
  });

  const html = renderToStaticMarkup(h(AboutPage));

  it("leads with the desktop version and always-visible exact build information, then license, notices and every project link", () => {
    expect(html).toContain(">0.1.2<");
    expect(html).not.toContain("settings.details");
    expect(html).toContain("shell.about.desktopBuild");
    expect(html).toContain("abcdef1");
    expect(html).toContain("0.1.2 · abcdef1");
    expect(html).toContain("Apache-2.0");
    expect(html).toContain("about.thirdParty");
    // One project card: a row per repository (name, what it is, its own Star opening its page), no second copy on 更新与诊断.
    expect(RELATED_REPO_URLS.map(r => r.url)).toEqual([
      "https://github.com/senxiu-official/tethys-une",
      "https://github.com/senxiu-official/tethys-une-core",
      "https://github.com/senxiu-official/cute-codex",
    ]);
    for (const [name, hint] of [["TethysUNE", "about.repo.desktop"], ["TethysUNE Core", "about.repo.cutex"], ["cute-codex", "about.repo.cuteCodex"]]) {
      expect(html).toContain(`>${name}<`);
      expect(html).toContain(hint);
      expect(html).toContain(`data-repo="${name}"`);
      expect(html).toContain(`data-tip="${RELATED_REPO_URLS.find((r) => r.name === name)!.url}"`);
    }
    expect(html.split("about.repo.star").length - 1).toBe(3);
    // The longer texts sit behind (i): third-party notices, the portrait note.
    expect(html).toContain("about.thirdPartyShort");
    expect(html).toContain("about.portraits");
    // The changelog link sits on 新功能 → 更早版本 (tested above); the rest on 关于.
    for (const link of ABOUT_LINKS.filter((l) => l.id !== "changelog")) {
      // A plain link keeps its URL as a native title; one drawn by the settings Button carries it as an app tip (UI audit P0-1).
      expect(html.includes(`title="${link.url}"`) || html.includes(`data-tip="${link.url}"`), link.url).toBe(true);
      expect(link.url.startsWith("https://github.com/senxiu-official/tethys-une")).toBe(true);
    }
    expect(ABOUT_LINKS.find((l) => l.id === "knownIssues")?.url).toBe("https://github.com/senxiu-official/tethys-une/blob/release/docs/KNOWN-ISSUES.md");
  });

  it("lists every built-in known issue (no fetched list yet) with its fix-version badge", () => {
    expect(html).toContain('data-known-issues-source="builtin"');
    expect(html).toContain("about.sourceBuiltin");
    for (const issue of BUNDLED_KNOWN_ISSUES.issues) {
      expect(html).toContain(`data-issue="${issue.id}"`);
      expect(html).toContain(escape(en(issue.title.en)));
      expect(html).toContain(escape(en(issue.body.en)));
      if (issue.fixedIn) expect(html).toContain(`about.fixedIn(${issue.fixedIn})`);
    }
    // Term tokens are filled in, never shown raw.
    expect(html).not.toContain("{{");
  });

  it("bundles docs/known-issues.json whole: every entry valid, zh-CN, zh-Hant-CN and en strings", () => {
    // The app imports a byte-identical copy (app code may not import outside apps/desktop).
    expect(readFileSync(join(root, "apps/desktop/src/renderer/src/modules/about/known-issues.bundled.json"), "utf8"), "copy docs/known-issues.json to modules/about/known-issues.bundled.json").toBe(readFileSync(join(root, "docs/known-issues.json"), "utf8"));
    expect(BUNDLED_KNOWN_ISSUES.issues.length).toBeGreaterThan(0);
    expect(BUNDLED_KNOWN_ISSUES.issues.length).toBe(json.issues.length);
    expect(parseKnownIssues(json)).toEqual(BUNDLED_KNOWN_ISSUES);
    for (const issue of BUNDLED_KNOWN_ISSUES.issues) {
      for (const text of [issue.title, issue.body, issue.workaround].filter((v) => !!v)) {
        expect(text!["zh-Hant-CN"], `${issue.id} zh-Hant-CN`).toBeTruthy();
        expect(text!["zh-CN"], issue.id).not.toBe(text!.en);
      }
    }
  });

  it("mirrors docs/KNOWN-ISSUES.md: same entries in the same order, same planned fix", () => {
    const doc = readFileSync(join(root, "docs/KNOWN-ISSUES.md"), "utf8");
    const sections = doc.split(/^## /m).slice(1);
    expect(sections.map((s) => s.split("\n")[0]!.trim())).toEqual(BUNDLED_KNOWN_ISSUES.issues.map((i) => en(i.title.en)));
    sections.forEach((section, n) => {
      const issue = BUNDLED_KNOWN_ISSUES.issues[n]!;
      const planned = /^- (?:Fix schedule|Fixed in): (.+)$/m.exec(section)?.[1] ?? "";
      if (issue.fixedIn) expect(planned, issue.id).toContain(issue.fixedIn);
      else expect(planned, issue.id).toMatch(/^not scheduled/);
      expect(/^- Workaround: none/im.test(section), issue.id).toBe(!issue.workaround);
    });
  });

  it("is a required module placing its sections on the shell's 关于 page", () => {
    expect(about.required).toBe(true);
    // The changelog (更早版本) sits on Settings → 新功能, the one place for what is new.
    expect(about.contributes?.["settings.section"]?.map((s) => s.page)).toEqual(["about", "about", "whats-new", "about"]);
    expect(about.contributes?.["settings.section"]?.map((s) => s.id)).toEqual(["about.debug", "about.knownIssues", "about.changelog", "about.links"]);
  });
});
