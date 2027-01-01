import { applyTerms, DEFAULT_TERMS, type TermLocale } from "../src/renderer/src/lib/terms";

/** For tests that supply a catalog instead of mounting I18nProvider. Use the real one-pass formatter. */
export function catalogText(catalog: Record<string, string>, locale: TermLocale, terms = DEFAULT_TERMS[locale]) {
  return (key: string, vars?: Record<string, string | number>) => {
    const template = catalog[key];
    return template === undefined ? key : applyTerms(template, terms, locale, vars);
  };
}
