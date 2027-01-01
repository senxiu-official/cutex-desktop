// Markdown previews of text that may have been cut short (owner 2026-12-20: a delegation's 结果 showed **…**, table
// pipes and backticks raw). cutex cuts an answer preview of more than 300 characters (Unicode scalars, after trimming)
// to its first 299 and 「…」 (asks truncate_chars), wherever that falls: inside a link target, a table row, a code
// span. So only the Markdown that is provably whole is rendered: the blocks before the one the cut fell in (block
// boundaries from the renderer's own parser, streamdown). Of that last block, a table keeps its whole rows and a code
// block its whole lines (literal text either way); anything else is left as plain text — never re-parsed, never
// rewritten, never a link — followed by 「…」. Nothing is changed inside text: a URL or code keeps every character.
// One-line previews (a row's summary) get the words only (lib/markdownLine).
import { parseMarkdownIntoBlocks } from "streamdown";
import { CUT_MARK, isCutPreview } from "./cutPreview";

export { CUT_MARK, PREVIEW_CHARS, cutPreview, isCutPreview } from "./cutPreview";

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const TABLE_DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

export interface PreviewParts {
  /** Whole Markdown to render (empty when nothing before the cut is whole). */
  markdown: string;
  /** The cut block's text as it is, shown as plain text (null: nothing to show of it). */
  tail: string | null;
  /** Something was left out: 「…」 follows. */
  cut: boolean;
}

/** The parts of a preview `text` to render (see the header). Text that was not cut is all Markdown. */
export function previewParts(text: string, cut = isCutPreview(text)): PreviewParts {
  if (!cut) return { markdown: text, tail: null, cut: false };
  const body = text.endsWith(CUT_MARK) ? text.slice(0, -CUT_MARK.length) : text;
  // A copy: streamdown caches the array it returns per text, and the next render (the same preview) must find it whole.
  const blocks = [...parseMarkdownIntoBlocks(body)];
  const last = (blocks.pop() ?? "").replace(/^\n+/, "");
  let markdown = blocks.join("").trimEnd();
  let tail: string | null = null;
  const lines = last.split("\n");
  const whole = lines.slice(0, -1); // the last line is where the cut fell
  const fence = FENCE.exec(lines[0] ?? "");
  if (fence) {
    // A code block: its whole lines, closed again (code is literal text: no link can come of it).
    if (whole.length > 1) markdown = `${markdown}${markdown ? "\n\n" : ""}${whole.join("\n").trimEnd()}\n${fence[1]}`;
  } else if (lines.length > 1 && TABLE_DELIMITER.test(lines[1]!) && lines[1]!.includes("-") && (lines[0]!.includes("|") || lines[1]!.includes("|"))) {
    // (A pipe in its header or delimiter row: `Title` over `---` is a heading, not a table.)
    // A table: its whole rows, when one is left besides the header; a header alone is no table.
    if (whole.length > 2) markdown = `${markdown}${markdown ? "\n\n" : ""}${whole.join("\n").trimEnd()}`;
  } else if (last.trim()) tail = last.trim();
  return { markdown, tail, cut: true };
}
