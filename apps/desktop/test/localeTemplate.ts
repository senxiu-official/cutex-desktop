import { unknownTermTokens } from "../src/renderer/src/lib/terms";

const TOKEN = /\{\{([^{}]+)\}\}|\{(\w+)\}/g;

function parts(text: string) {
  const tokens = [...text.matchAll(TOKEN)].map(([, term, variable]) => {
    if (!term) return `{${variable}}`;
    // An article, capitalization or grammatical number can change with the target language.
    const name = term.replace(/^(?:a|an) /i, "").toLowerCase();
    return `{{${name === "shelves" ? "shelf" : name.replace(/s$/, "")}}}`;
  }).sort();
  return {
    tokens,
    literals: text.replace(TOKEN, "").match(/\{[^{}]*\}|[{}]/g) ?? [],
  };
}

/** Validates interpolation names, counts and any remaining literal braces against the source. */
export function templateMatches(source: string, translation: string): boolean {
  if (!source.includes("{") && !source.includes("}") && !/[{}]/.test(translation)) return true;
  return unknownTermTokens(translation).length === 0
    && JSON.stringify(parts(source)) === JSON.stringify(parts(translation));
}
