// Codex Pages (ChatGPT Space pages, owner 2026-12-10): a Codex agent signed in with ChatGPT calls the hosted
// `codex_apps` tools `chatgpt_space.*` and writes `::page-preview{page_id="page_…"}` on a line of its reply. Clients
// show that line as a title card: the title (and the source), never the page's summary or body, and no ChatGPT
// credential. Pure helpers shared by the desktop and mobile renderers (no DOM, no network).
//
// Rules:
// - Only a line holding exactly that marker (surrounding blanks allowed), outside code fences, is a page. Any other
//   `::name{…}` line stays text as written.
// - The address is always the official `https://chatgpt.com/space/<page_id>`; a link in the reply or a tool result
//   only confirms it. Other hosts, look-alikes, credentials or ports are never used.
// - A title comes from the same reply's link to that page (`[title](https://chatgpt.com/space/<id>)`) or from the
//   same turn's `chatgpt_space` tool result whose page id matches; plain text, one line, at most TITLE_MAX chars.

export const CODEX_PAGE_HOST = "chatgpt.com";
const ID = "page_[A-Za-z0-9_-]{1,128}";
const LINE = new RegExp(`^[ \\t]*::page-preview\\{page_id="(${ID})"\\}[ \\t]*$`);
const ID_ONLY = new RegExp(`^${ID}$`);
const TITLE_MAX = 200;
const LEAD = '::page-preview{page_id="';

/** The page id of a marker line, or null (anything else: not a page). */
export function codexPageOfLine(line: string): string | null {
  return LINE.exec(line)?.[1] ?? null;
}

export function isCodexPageId(value: unknown): value is string {
  return typeof value === "string" && ID_ONLY.test(value);
}

/** The official address of a page. */
export function codexPageUrl(pageId: string): string {
  return `https://${CODEX_PAGE_HOST}/space/${pageId}`;
}

/**
 * `raw` names this page on the official host (https, chatgpt.com, no credentials or port, path `/space/<pageId>`
 * with an optional trailing slash; query and fragment ignored). Returns the canonical address, else null.
 */
export function officialCodexPageUrl(raw: string, pageId: string): string | null {
  if (!isCodexPageId(pageId)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port !== "") return null;
  if (url.hostname.replace(/\.$/, "") !== CODEX_PAGE_HOST) return null;
  const path = url.pathname.replace(/\/$/, "");
  return path === `/space/${pageId}` ? codexPageUrl(pageId) : null;
}

/** One line of plain text, at most TITLE_MAX characters; empty → null. */
export function cleanCodexPageTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return [...text].length > TITLE_MAX ? `${[...text].slice(0, TITLE_MAX - 1).join("")}…` : text;
}

/** Fence state across lines (``` / ~~~, CommonMark: a closer is at least as long as the opener, same character). */
function fenceTracker() {
  let open: { char: string; size: number } | null = null;
  return (line: string): boolean => {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open) {
      if (m && m[1]![0] === open.char && m[1]!.length >= open.size && !m[2]!.trim()) open = null;
      return true;
    }
    if (m && !(m[1]![0] === "`" && m[2]!.includes("`"))) {
      open = { char: m[1]![0]!, size: m[1]!.length };
      return true;
    }
    return false;
  };
}

export type CodexPageSegment = { kind: "text"; text: string } | { kind: "page"; pageId: string; raw: string };

/**
 * A reply split at its page marker lines (outside code fences), for renderers that place cards between Markdown
 * blocks (mobile). Joining every segment's `text` / `raw` in order gives the reply back (a marker's line end starts
 * the next text segment).
 */
export function splitCodexPages(text: string): CodexPageSegment[] {
  const out: CodexPageSegment[] = [];
  const inFence = fenceTracker();
  let buffer = "";
  for (const piece of text.split(/(?<=\n)/)) {
    const line = piece.replace(/\r?\n$/, "");
    const fenced = inFence(line);
    const pageId = fenced ? null : codexPageOfLine(line);
    if (!pageId) {
      buffer += piece;
      continue;
    }
    if (buffer) out.push({ kind: "text", text: buffer });
    buffer = piece.slice(line.length);
    out.push({ kind: "page", pageId, raw: line });
  }
  if (buffer) out.push({ kind: "text", text: buffer });
  return out;
}

/** Page ids of a reply's marker lines, in order, once each. */
export function codexPageIds(text: string): string[] {
  return [...new Set(splitCodexPages(text).flatMap((s) => (s.kind === "page" ? [s.pageId] : [])))];
}

/**
 * While a reply streams: its unfinished last line when that line is on its way to a page marker (`::p`,
 * `::page-preview{page_id="page_ab`), so the half-written marker does not flash as text before the card.
 * Returns the text without it; any other text unchanged.
 */
export function withoutPartialCodexPage(text: string): string {
  const start = text.lastIndexOf("\n") + 1;
  const line = text.slice(start).replace(/^[ \t]+/, "");
  if (line.length < 2) return text;
  const partial = LEAD.startsWith(line) || (line.startsWith(LEAD) && /^[A-Za-z0-9_-]*"?$/.test(line.slice(LEAD.length)));
  return partial ? text.slice(0, start) : text;
}

const stripInline = (label: string) => label.replace(/\\([\\`*_[\]])/g, "$1").replace(/[*_`]+/g, "");

/** Titles from the reply's own links to its pages: `[title](https://chatgpt.com/space/<id>)` (first link wins). */
export function codexPageLinkTitles(text: string): Map<string, string> {
  const titles = new Map<string, string>();
  for (const m of text.matchAll(/\[((?:\\.|[^\]\\\n]){1,400})\]\(\s*<?(https:\/\/[^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
    const id = /\/space\/(page_[A-Za-z0-9_-]{1,128})\/?(?:[?#]|$)/.exec(m[2]!)?.[1];
    if (!id || titles.has(id) || !officialCodexPageUrl(m[2]!, id)) continue;
    const title = cleanCodexPageTitle(stripInline(m[1]!));
    if (title) titles.set(id, title);
  }
  return titles;
}

/** A `codex_apps` tool of the Pages plugin (`chatgpt_space.*`, however the runtime splits server and tool). */
export function isCodexPagesTool(server: unknown, tool: unknown): boolean {
  const name = `${typeof server === "string" ? server : ""}.${typeof tool === "string" ? tool : ""}`;
  return /(^|[._])chatgpt_space([._]|$)/.test(name);
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Page titles in one completed `chatgpt_space` tool result (`structuredContent`, JSON text in `content`, `_meta`):
 * objects naming a `page_id` and a `title` (as `metadata` of create_page / read_page does). Only titles are taken.
 */
export function codexPageTitlesFromToolResult(result: unknown): Map<string, string> {
  const titles = new Map<string, string>();
  const visit = (value: unknown, depth: number) => {
    if (depth > 6 || titles.size >= 64) return;
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 200)) visit(item, depth + 1);
      return;
    }
    if (!isRecord(value)) return;
    const id = value.page_id ?? value.pageId;
    const title = cleanCodexPageTitle(value.title);
    if (isCodexPageId(id) && title && !titles.has(id)) titles.set(id, title);
    for (const child of Object.values(value)) visit(child, depth + 1);
  };
  if (!isRecord(result)) return titles;
  visit(result.structuredContent, 0);
  visit(result._meta, 0);
  if (Array.isArray(result.content)) {
    for (const block of result.content.slice(0, 50)) {
      if (!isRecord(block) || block.type !== "text" || typeof block.text !== "string" || block.text.length > 512 * 1024) continue;
      try {
        visit(JSON.parse(block.text) as Json, 0);
      } catch {
        /* not JSON: no title */
      }
    }
  }
  return titles;
}
