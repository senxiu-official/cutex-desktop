// Source with its comments blanked (same length and line breaks), so source guards count code and copy only — not a
// rule's explanation in a comment, nor a JSX example inside one. Uses the TypeScript/JSX parser the React transform
// already ships (Babel, through normal dependency resolution; see settingsEffectDeclarations.test.ts).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const babelRequire = createRequire(createRequire(require.resolve("@vitejs/plugin-react")).resolve("@babel/core"));
const { parse } = babelRequire("@babel/parser") as { parse(source: string, options: object): { comments?: { start: number; end: number }[] } };

/** `jsx`: parse as .tsx (a .ts file with `<T>x` casts must not). */
export function stripComments(code: string, jsx = true): string {
  const ast = parse(code, { sourceType: "module", plugins: jsx ? ["typescript", "jsx"] : ["typescript"], errorRecovery: true, createImportExpressions: true });
  let out = "", at = 0;
  for (const c of ast.comments ?? []) {
    out += code.slice(at, c.start) + code.slice(c.start, c.end).replace(/[^\n]/g, " ");
    at = c.end;
  }
  return out + code.slice(at);
}
