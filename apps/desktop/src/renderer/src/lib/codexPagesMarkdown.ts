// Codex Pages in Markdown (owner 2026-12-10; parsing rules: @cutex-desktop/cutex-client/codexPages). A paragraph line
// holding only `::page-preview{page_id="page_…"}` becomes a `<codex-page>` element (components/CodexPageCard):
// the paragraph is split around it, the marker's text kept as the element's child (copy and old readers still see
// it). Anything else, other `::name{…}` lines included, stays as written. Code blocks are not paragraphs.
// Runs after sanitize (fixed tag and attribute names; text copied from the tree).
import { createContext, useContext } from "react";
import { codexPageOfLine, codexPageTitlesFromToolResult, isCodexPagesTool } from "@cutex-desktop/cutex-client/codexPages";
import type { HastNode } from "./markdownPathText";
import type { TimelineState } from "./timeline";

export const CODEX_PAGE_TAG = "codex-page";

type Token = { node: HastNode } | { nl: true };
const isNl = (t: Token): t is { nl: true } => "nl" in t;
const blank = (tokens: Token[]) => tokens.every((t) => isNl(t) || (t.node.type === "text" && !t.node.value?.trim()) || (t.node.type === "element" && t.node.tagName === "br"));

function tokens(children: HastNode[]): Token[] {
  const out: Token[] = [];
  for (const child of children) {
    if (child.type !== "text" || !child.value?.includes("\n")) {
      out.push({ node: child });
      continue;
    }
    child.value.split("\n").forEach((value, i) => {
      if (i) out.push({ nl: true });
      if (value) out.push({ node: { type: "text", value } });
    });
  }
  return out;
}

/** A paragraph's lines (split at line ends; a hard break's `<br>` stays at the end of its line). */
function lines(children: HastNode[]): Token[][] {
  const out: Token[][] = [[]];
  for (const t of tokens(children)) {
    if (isNl(t)) out.push([]);
    else out[out.length - 1]!.push(t);
  }
  return out;
}

const pageOf = (line: Token[]): { id: string; raw: string } | null => {
  if (!line.length || !line.every((t) => !isNl(t) && t.node.type === "text")) return null;
  const raw = line.map((t) => (t as { node: HastNode }).node.value ?? "").join("");
  const id = codexPageOfLine(raw);
  return id ? { id, raw: raw.trim() } : null;
};

/** The nodes a paragraph becomes: unchanged (null) when none of its lines is a page marker. */
function splitParagraph(p: HastNode): HastNode[] | null {
  if (!p.children?.some((c) => c.type === "text" && c.value?.includes("::page-preview"))) return null;
  const rows = lines(p.children);
  if (!rows.some((row) => pageOf(row))) return null;
  const out: HastNode[] = [];
  let run: Token[][] = [];
  const flush = () => {
    // Line ends inside the run back as text; a hard break at its end goes (the card is a block of its own).
    const flat: HastNode[] = [];
    run.forEach((row, i) => {
      if (i) flat.push({ type: "text", value: "\n" });
      for (const t of row) flat.push((t as { node: HastNode }).node);
    });
    while (flat.length && (flat.at(-1)!.type === "element" && flat.at(-1)!.tagName === "br" || flat.at(-1)!.type === "text" && !flat.at(-1)!.value!.trim())) flat.pop();
    while (flat.length && flat[0]!.type === "text" && !flat[0]!.value!.trim()) flat.shift();
    if (flat.length && !blank(flat.map((node) => ({ node })))) out.push({ ...p, children: flat });
    run = [];
  };
  for (const row of rows) {
    const page = pageOf(row);
    if (!page) {
      run.push(row);
      continue;
    }
    flush();
    out.push({ type: "element", tagName: CODEX_PAGE_TAG, properties: { dataPageId: page.id }, children: [{ type: "text", value: page.raw }] });
  }
  flush();
  return out;
}

function walk(node: HastNode): void {
  const kids = node.children;
  if (!kids?.length) return;
  if (node.type === "element" && (node.tagName === "code" || node.tagName === "pre")) return;
  const next: HastNode[] = [];
  let changed = false;
  for (const child of kids) {
    const split = child.type === "element" && child.tagName === "p" ? splitParagraph(child) : null;
    if (split) {
      next.push(...split);
      changed = true;
    } else {
      walk(child);
      next.push(child);
    }
  }
  if (changed) node.children = next;
}

/** rehype: page marker lines → `<codex-page data-page-id>` blocks. */
export function rehypeCodexPages() {
  return (tree: HastNode) => walk(tree);
}

/** Titles named in the rendered reply itself (`[title](https://chatgpt.com/space/<id>)`), from Markdown.tsx. */
export const CodexPageLinkTitles = createContext<ReadonlyMap<string, string>>(new Map());

/**
 * Titles from the turn the reply belongs to (its completed `chatgpt_space` tool results), from the timeline
 * (components/Timeline.tsx): `turnId` is the reply's turn, `titles` reads the timeline when a card renders.
 */
export interface CodexPageTurnTitles {
  titles(turnId: string): ReadonlyMap<string, string>;
}
export const CodexPageTurnSource = createContext<CodexPageTurnTitles | null>(null);
export const CodexPageTurnId = createContext<string | null>(null);

/** The title a card shows: the reply's own link first, then the turn's tool results; null → the generic name. */
export function useCodexPageTitle(pageId: string): string | null {
  const links = useContext(CodexPageLinkTitles);
  const source = useContext(CodexPageTurnSource);
  const turnId = useContext(CodexPageTurnId);
  return links.get(pageId) ?? (source && turnId ? source.titles(turnId).get(pageId) ?? null : null);
}

const turnTitleCache = new WeakMap<object, Map<string, string>>();

/** Page titles from a turn's completed `chatgpt_space` tool results (only titles; first one per page wins). */
export function turnCodexPageTitles(timeline: TimelineState, turnId: string): ReadonlyMap<string, string> {
  const turn = timeline.turns.find((t) => t.id === turnId);
  const titles = new Map<string, string>();
  if (!turn) return titles;
  for (const id of turn.entryIds) {
    const entry = timeline.entries.get(id);
    if (entry?.kind !== "tool") continue;
    const item = entry.item as { type?: unknown; server?: unknown; tool?: unknown; status?: unknown; result?: unknown };
    if (item.type !== "mcpToolCall" || item.status !== "completed" || !isCodexPagesTool(item.server, item.tool) || !item.result) continue;
    // A completed item does not change: read its result once.
    let found = turnTitleCache.get(entry.item as object);
    if (!found) turnTitleCache.set(entry.item as object, (found = new Map(codexPageTitlesFromToolResult(item.result))));
    for (const [page, title] of found) if (!titles.has(page)) titles.set(page, title);
  }
  return titles;
}
