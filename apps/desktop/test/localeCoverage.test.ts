// Real translation coverage of the non-English catalogs (Director 2026-12-14, locale audit batch 1).
//
// Key presence says nothing: every partial catalog spreads the English module strings first, so a
// key "present" in ja-JP may still be English. Here a key counts as translated when its value
// differs from en, or when the en value has nothing to translate (only brands, codes, units,
// placeholders, URLs) or the key is in INTENTIONAL_ENGLISH.
//
// Gate: each key already translated must stay translated. New zh-CN/en strings can wait for
// the next translation pass. After adding translations, refresh the baseline:
//   UPDATE_LOCALE_COVERAGE_BASELINE=1 pnpm exec vitest run test/localeCoverage.test.ts
// Per-prefix report of what is still English:
//   LOCALE_COVERAGE_REPORT=<file.json> pnpm exec vitest run test/localeCoverage.test.ts
//
// Release mode (owner 2026-12-14: 「dev 跟中英，public release 补全」): before a public release every kept
// language must be complete. Every translatable key still equal to en (or absent) fails, except
// INTENTIONAL_ENGLISH. The missing list, by locale and key prefix with the en text to translate, is
// written for the translation pass (LOCALE_COVERAGE_MISSING=<file.json>, else a file in the temp dir):
//   LOCALE_COVERAGE_RELEASE=1 [LOCALE_COVERAGE_LOCALES=ja-JP,de-DE] [LOCALE_COVERAGE_MISSING=<file.json>] //     pnpm exec vitest run test/localeCoverage.test.ts
// Daily merges never run it: the default run only applies the no-regression gate above.
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CATALOGS, coverage, enCatalog, hasTranslatableWord, INTENTIONAL_ENGLISH, isTranslated, missingTranslations, RELEASE_LOCALES, TRANSLATION_LOCALES, translatableKeys } from "./localeCoverageModel";

const BASELINE = resolve(__dirname, "localeCoverageBaseline.json");
const RELEASE = process.env.LOCALE_COVERAGE_RELEASE === "1";

interface TranslationBaseline {
  locales: readonly string[];
  /** Keys grouped by a bitmask of the locales that translated them. */
  translated: Record<string, string[]>;
}

function translationBaseline(): TranslationBaseline {
  const translated: TranslationBaseline["translated"] = {};
  for (const key of [...translatableKeys].sort()) {
    const mask = TRANSLATION_LOCALES.reduce((bits, locale, index) =>
      isTranslated(CATALOGS[locale]!, key, locale) ? bits | (1 << index) : bits, 0);
    if (mask) (translated[mask] ??= []).push(key);
  }
  return { locales: TRANSLATION_LOCALES, translated };
}

describe("locale translation coverage", () => {
  const now = Object.fromEntries(Object.entries(CATALOGS).map(([locale, catalog]) => [locale, coverage(catalog, locale)]));

  it("keep-English heuristics behave", () => {
    expect(hasTranslatableWord("Claude · Codex · MCP")).toBe(false);
    expect(hasTranslatableWord("{n} MiB")).toBe(false);
    expect(hasTranslatableWord("Open `config.toml`")).toBe(true);
    expect(hasTranslatableWord("{{Subagent}}")).toBe(false);
    expect(hasTranslatableWord("Read file")).toBe(true);
    expect(hasTranslatableWord("{{Agents}} on")).toBe(true);
    expect(hasTranslatableWord("{on} of {total} on")).toBe(true);
    expect(hasTranslatableWord("To: {path}")).toBe(true);
    expect(hasTranslatableWord("{n} ms")).toBe(false);
  });

  it("no locale loses translated strings against the baseline", () => {
    const report = process.env.LOCALE_COVERAGE_REPORT;
    if (report) writeFileSync(report, `${JSON.stringify(now, null, 1)}\n`);
    if (process.env.UPDATE_LOCALE_COVERAGE_BASELINE === "1") {
      writeFileSync(BASELINE, `${JSON.stringify(translationBaseline(), null, 1)}\n`);
    }
    const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as TranslationBaseline;
    expect(baseline.locales).toEqual(TRANSLATION_LOCALES);
    const translatable = new Set(translatableKeys);
    const regressions: string[] = [];
    for (const [mask, keys] of Object.entries(baseline.translated)) {
      for (const key of keys) {
        if (!translatable.has(key)) continue; // Removed keys and newly intentional English never render untranslated.
        baseline.locales.forEach((locale, index) => {
          if ((Number(mask) & (1 << index)) && !isTranslated(CATALOGS[locale]!, key, locale)) regressions.push(`${locale}: ${key}`);
        });
      }
    }
    expect(regressions, "existing translations now fall back to English").toEqual([]);
  });

  it("release check finds untranslated keys and leaves translated and intentional ones", () => {
    const key = translatableKeys[0]!;
    expect(missingTranslations({})[key.split(".")[0]!]?.[key]).toBe(enCatalog[key]);
    expect(missingTranslations({ [key]: enCatalog[key] })[key.split(".")[0]!]?.[key]).toBe(enCatalog[key]);
    expect(missingTranslations({ [key]: `≠${enCatalog[key]}` })[key.split(".")[0]!]?.[key]).toBeUndefined();
    expect(translatableKeys.some((k) => INTENTIONAL_ENGLISH[k] === enCatalog[k])).toBe(false);
    const untranslated = missingTranslations({});
    expect(untranslated.runtimes?.["runtimes.card.inUse"]).toBe("{{Agents}} on");
    expect(untranslated["quota-alerts"]?.["quota-alerts.mode.off"]).toBe("Off");
    expect(missingTranslations(CATALOGS["de-DE"]!, "de-DE").storage?.["storage.details"]).toBeUndefined();
    expect(missingTranslations({}, "de-DE").appearance?.["appearance.accent.indigo"]).toBeUndefined();
    expect(missingTranslations({ "settings.pageHint.storage": "Data kept on this host." }).settings?.["settings.pageHint.storage"]).toBe(enCatalog["settings.pageHint.storage"]);
  });

  it.skipIf(!RELEASE)("release: every kept language is fully translated (LOCALE_COVERAGE_RELEASE=1)", () => {
    const requested = process.env.LOCALE_COVERAGE_LOCALES?.split(",").map((l) => l.trim()).filter(Boolean);
    const locales = requested?.length ? requested : [...RELEASE_LOCALES];
    expect(locales.filter((l) => !(l in CATALOGS)), "unknown locales in LOCALE_COVERAGE_LOCALES").toEqual([]);
    const missing = Object.fromEntries(locales.map((l) => [l, missingTranslations(CATALOGS[l]!, l)]));
    const file = process.env.LOCALE_COVERAGE_MISSING || join(tmpdir(), "cutex-desktop-locale-missing.json");
    writeFileSync(file, `${JSON.stringify(missing, null, 1)}\n`);
    const summary = locales.map((l) => {
      const byPrefix = Object.entries(missing[l]!).map(([p, ks]) => [p, Object.keys(ks).length] as const).sort((a, b) => b[1] - a[1]);
      const total = byPrefix.reduce((n, [, c]) => n + c, 0);
      return { locale: l, total, top: byPrefix.slice(0, 8).map(([p, c]) => `${p} ${c}`).join(", ") };
    });
    console.log(`Locale release check — missing translations (full list: ${file})\n` + summary.map((r) => `  ${r.locale}: ${r.total}${r.total ? ` (${r.top})` : ""}`).join("\n"));
    expect(summary.filter((r) => r.total > 0).map((r) => `${r.locale}: ${r.total}`), `untranslated strings; list in ${file}`).toEqual([]);
  });
});
