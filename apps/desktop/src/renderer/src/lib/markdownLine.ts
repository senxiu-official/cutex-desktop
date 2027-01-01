// A Markdown text as one line of words for a collapsed row (a delegation's revision / result line; owner 2026-12-20).
// Pure but for markdownRow, which also names references as the lists do (lib/rowPreview).
import { previewRefText } from "./rowPreview";
import { rowText } from "./queueRow";

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const TABLE_DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const CODE_SPAN = /(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g;
const URL = /\b(?:https?|ftp):\/\/[^\s<>()]+|<[a-z][a-z0-9+.-]*:[^\s<>]+>/gi;

const QUOTE = /^ {0,3}(?:> ?)+/;
// Emphasis may run over a line break inside a paragraph (a list item's continuation), never over a blank line.
const SPAN = String.raw`(?!\s)((?:[^\n]|\n(?!\s*\n))+?)`;
const STRONG = new RegExp(String.raw`(^|[^\w*~])(\*\*|~~)${SPAN}\2(?![\w*~])`, "g");
const UNDERSCORE = new RegExp(String.raw`(^|\W)__${SPAN}__(?!\w)`, "g");

/**
 * A Markdown text as one line of words (a collapsed row's summary): heading, list and quote markers, fence lines and
 * table delimiter rows removed, table pipes as 「·」, a link as its label, emphasis marks removed; code (spans and the
 * lines of a code block, in a quote too) and URLs keep every character (only their backticks / angle brackets go).
 * Line by line on the text as written, so a code block keeps its lines as words. Whitespace is collapsed by the row
 * (lib/rowPreview).
 */
export function markdownLine(text: string): string {
  const kept: string[] = [];
  const keep = (value: string) => `\u0000${kept.push(value) - 1}\u0000`;
  let fence: string | null = null;
  const lines: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(QUOTE, "");
    const mark = FENCE.exec(line)?.[1] ?? null;
    if (fence !== null) {
      // A close: the same character, at least as long, nothing after it.
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length).trim()) fence = null;
      else lines.push(keep(line.trim()));
      continue;
    }
    if (mark) { fence = mark; continue; }
    if (TABLE_DELIMITER.test(line) && line.includes("-")) continue;
    lines.push(line
      .replace(CODE_SPAN, (_m, _ticks: string, code: string) => keep(code.trim()))
      .replace(URL, (url) => keep(url.replace(/^<|>$/g, "")))
      // (Any indent: a nested list's marker goes too.)
      .replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/, "")
      .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
      .replace(/\s*\|\s*/g, " · "));
  }
  return lines
    .join("\n")
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(STRONG, "$1$3")
    .replace(UNDERSCORE, "$1$2")
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?![\w*])/g, "$1$2")
    .replace(/\u0000(\d+)\u0000/g, (_m, i: string) => kept[Number(i)]!);
}

/** A collapsed row's words: references named (lib/rowPreview), then the Markdown words line by line on the text as
 *  written (a code block at the start keeps its lines and what follows), then one line. */
export function markdownRow(text: string): string {
  return rowText(markdownLine(previewRefText(text)));
}
