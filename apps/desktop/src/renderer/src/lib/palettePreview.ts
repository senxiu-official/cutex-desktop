// The colours of one theme + palette (+ 文字对比度), for a small preview pane on 设置 → 外观 → 颜色 (owner 2026-11-28):
// the palettes are declared on :root in styles.css (`:root[data-light-palette=…]`, `:root[data-theme="dark"][data-dark-
// palette=…]`, `…[data-contrast=…]`), so a pane cannot pick them up by attribute. This reads those same rules from the
// page's stylesheets and returns their custom properties, in cascade order, to set on the pane: one source of truth,
// no copy of the colours here. Values that refer to other variables (`--accent: var(--accent-dark, …)`,
// `color-mix(… var(--accent) …)`) resolve against the pane, so the 强调色 the pane sets shows through.
import type { ContrastPref, DarkPalette, LightPalette } from "./theme";

export type PaletteScheme = "light" | "dark";

/** The :root selectors whose custom properties make up a theme, lowest first (pure, for tests). */
export function paletteSelectors(scheme: PaletteScheme, palette: LightPalette | DarkPalette, contrast: ContrastPref): string[] {
  if (scheme === "light") {
    return [":root", `:root[data-light-palette="${palette}"]`, ...(contrast === "standard" ? [] : [`:root[data-contrast="${contrast}"]`])];
  }
  return [":root", ':root[data-theme="dark"]', `:root[data-theme="dark"][data-dark-palette="${palette}"]`, ...(contrast === "standard" ? [] : [`:root[data-theme="dark"][data-contrast="${contrast}"]`])];
}

const norm = (selector: string) => selector.replace(/'/g, '"').replace(/\s+/g, "");

/** Custom properties of a declaration block's text (`--a: x; --b: y`). */
export function customProperties(cssText: string): [string, string][] {
  const out: [string, string][] = [];
  for (const m of cssText.matchAll(/(--[\w-]+)\s*:\s*([^;]+?)\s*(?:;|$)/g)) out.push([m[1]!, m[2]!]);
  return out;
}

type Rule = { selector: string; text: string };

function styleRules(doc: Document): Rule[] {
  const out: Rule[] = [];
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      const r = rule as CSSStyleRule & { cssRules?: CSSRuleList };
      // Style rules (also nested in @media / @layer: the dark blocks under prefers-color-scheme are copies of the
      // [data-theme="dark"] ones, which are what is matched here).
      if (typeof r.selectorText === "string" && r.style) out.push({ selector: norm(r.selectorText), text: r.style.cssText });
      if (r.cssRules) walk(r.cssRules);
    }
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      // a sheet from another origin: not ours
    }
  }
  return out;
}

let cache: { sheets: number; rules: Rule[] } | null = null;

/** The pane's variables for a theme (empty where the stylesheets are not readable). */
export function paletteVars(scheme: PaletteScheme, palette: LightPalette | DarkPalette, contrast: ContrastPref, doc: Document = document): Record<string, string> {
  if (!cache || cache.sheets !== doc.styleSheets.length) cache = { sheets: doc.styleSheets.length, rules: styleRules(doc) };
  const vars: Record<string, string> = {};
  // Tailwind's theme block (`:root, :host { --color-win: var(--win) … }`, from styles.css @theme) first: those resolve
  // on the element that declares them, so the pane declares them again to make bg-win / text-muted follow its palette.
  for (const selector of [":root,:host", ...paletteSelectors(scheme, palette, contrast)].map(norm)) {
    for (const rule of cache.rules) if (rule.selector === selector) for (const [k, v] of customProperties(rule.text)) vars[k] = v;
  }
  return vars;
}

export function resetPaletteCacheForTest(): void {
  cache = null;
}
