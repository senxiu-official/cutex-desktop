// JSX scanning for source guards (design 040 §2.1 native titles; docs/ui/dialog.md native dialogs), shared by
// nativeTitleGuard, uiGuardBaselines and dialogShell. Parsed with the TypeScript/JSX parser the React transform already
// ships (Babel, through normal dependency resolution), so comments, strings and attribute values are never taken for
// tags or attributes (review 2026-12-18 r2: `data-tip="copy title=x"`, `data-tip={"{"}`, `const s = "<dialog>"`).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const babelRequire = createRequire(createRequire(require.resolve("@vitejs/plugin-react")).resolve("@babel/core"));
// Babel nodes have a different shape for each syntax kind.
export type AstNode = { type: string; loc?: { start: { line: number } }; [key: string]: any };
const { parse } = babelRequire("@babel/parser") as { parse(source: string, options: object): AstNode };

/** Components that pass `title` on to their element (so `title=` on them is a native title). */
export const FORWARDS_TITLE = new Set(["Tag", "EffectButton"]);

export interface JsxTag {
  /** Element name as written (`div`, `Tag`, `Foo.Bar`). */
  name: string;
  /** The tag's own attributes by name (spreads are not listed); the value node, null for a bare attribute. */
  attrs: Map<string, AstNode | null>;
  line: number;
}

export function parseSource(code: string, jsx = true): AstNode {
  return parse(code, { sourceType: "module", plugins: jsx ? ["typescript", "jsx"] : ["typescript"], errorRecovery: true, createImportExpressions: true });
}

function nameOf(n: AstNode): string {
  if (n.type === "JSXIdentifier") return n.name;
  if (n.type === "JSXMemberExpression") return `${nameOf(n.object)}.${nameOf(n.property)}`;
  if (n.type === "JSXNamespacedName") return `${n.namespace.name}:${n.name.name}`;
  return "";
}

/** Every node of `root`, depth first. */
export function* walk(root: AstNode): Generator<AstNode> {
  const stack: AstNode[] = [root];
  while (stack.length) {
    const n = stack.pop()!;
    yield n;
    for (const [k, v] of Object.entries(n)) {
      if (k === "loc" || k === "leadingComments" || k === "trailingComments" || k === "innerComments" || k === "extra") continue;
      if (Array.isArray(v)) for (let i = v.length - 1; i >= 0; i--) { if (v[i] && typeof v[i].type === "string") stack.push(v[i]); }
      else if (v && typeof v === "object" && typeof (v as AstNode).type === "string") stack.push(v as AstNode);
    }
  }
}

/** Every JSX opening tag in `code` with its own attributes, in source order. */
export function jsxTags(code: string): JsxTag[] {
  const out: JsxTag[] = [];
  for (const n of walk(parseSource(code))) {
    if (n.type !== "JSXOpeningElement") continue;
    const attrs = new Map<string, AstNode | null>();
    for (const a of n.attributes as AstNode[]) if (a.type === "JSXAttribute") attrs.set(nameOf(a.name), a.value ?? null);
    out.push({ name: nameOf(n.name), attrs, line: n.loc?.start.line ?? 0 });
  }
  return out.sort((a, b) => a.line - b.line);
}

/** A native title: `title` on an element (lowercase) or on a component that forwards it. */
export const nativeTitle = (tag: JsxTag) => tag.attrs.has("title") && (/^[a-z]/.test(tag.name) || FORWARDS_TITLE.has(tag.name));

// Babel's traverse (with scopes), so a name is resolved to the binding that is really in scope there (review
// 2026-12-18 r3: a parameter named like an import shadowed it).
const traverse = (babelRequire("@babel/traverse") as { default: (ast: AstNode, visitors: object) => void }).default;

/** "<source>#<imported name>" when `name` at `path` is bound to a named import; null for a local or unknown binding. */
export function importAt(path: { scope: { getBinding(name: string): { kind: string; path: { node: AstNode; parent: AstNode } } | undefined } }, name: string): string | null {
  const b = path.scope.getBinding(name);
  if (!b || b.kind !== "module" || b.path.node.type !== "ImportSpecifier") return null;
  const imported = b.path.node.imported;
  return `${b.path.parent.source.value}#${imported.name ?? imported.value}`;
}

/** Visit `code`'s tree with Babel visitors (`{ JSXOpeningElement(path) {…} }`). */
export function traverseSource(code: string, visitors: object): void {
  traverse(parseSource(code), visitors);
}
