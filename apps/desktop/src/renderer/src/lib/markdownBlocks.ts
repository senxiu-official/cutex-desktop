// Block splitting for a streaming message, kept per message (perf baseline 2026-10-20, fix order 4).
// streamdown splits the whole text into blocks on every update; its own incremental path (re-lex only
// after the last settled block) keeps ONE cache for the whole app, so two messages streaming at once
// (two panes, or a reply and its reasoning) evict each other and every update re-lexes everything. It
// also only applies when the new text extends the old one, which its own incomplete-markdown repair
// (closing `**`, fences … at the end) often breaks.
// Here each message keeps its last split. The blocks before the last block ending in a blank line
// (all but the last two at least) are settled — the same rule streamdown uses — and kept when the new
// text still starts with them at the same offsets; only the rest is split again (by streamdown's own
// parser). Anything unusual (footnotes, link reference definitions, CR line ends) is split whole.
import { parseMarkdownIntoBlocks } from "streamdown";

const FOOTNOTE = /\[\^[\w-]{1,200}\]/;
const REFERENCE_DEFINITION = /^ {0,3}\[[^\]]+\]:/m;

// Only trust a simple top-level fence already split as the exact last block. Any possible
// closer (even inside a literal), repaired prefix or non-local syntax goes back to streamdown.
interface OpenFence { offset: number; marker: string }
function openFence(input: string, blocks: readonly string[]): OpenFence | null {
  const tail = blocks.at(-1);
  if (!tail || tail.length < 4096 || !input.endsWith(tail)) return null;
  const opening = /^ {0,3}(`{3}|~{3})[\w.+#-]*[ \t]*\n/.exec(tail);
  if (!opening || tail.includes(opening[1]!, opening[0].length)) return null;
  const offset = input.length - tail.length;
  if (input.slice(0, offset) !== blocks.slice(0, -1).join("")) return null;
  return { offset, marker: opening[1]! };
}

/** How many leading blocks are settled: up to the last block ending in a blank line, two from the end. */
export function settledCount(blocks: readonly string[]): number {
  for (let i = blocks.length - 3; i >= 0; i -= 1) if (blocks[i]!.endsWith("\n\n")) return i + 1;
  return 0;
}

export function createBlockParser(splitBlocks: (markdown: string) => string[] = parseMarkdownIntoBlocks): (markdown: string) => string[] {
  const split = (markdown: string) => mergeOpenDisplayMath(splitBlocks(markdown));
  let last: { input: string; blocks: string[]; fence: OpenFence | null } | null = null;
  return (markdown) => {
    if (last?.input === markdown) return last.blocks;
    let blocks: string[] | null = null;
    const local = !FOOTNOTE.test(markdown) && !REFERENCE_DEFINITION.test(markdown) && !markdown.includes("\r");
    if (last && local) {
      const fence = last.fence;
      // Look back two characters in case the close was split across updates.
      if (fence && markdown.startsWith(last.input) && !markdown.includes(fence.marker, last.input.length - 2)) {
        blocks = [...last.blocks.slice(0, -1), markdown.slice(fence.offset)];
        last = { input: markdown, blocks, fence };
        return blocks;
      }
      const keep = settledCount(last.blocks);
      let offset = 0;
      let n = 0;
      while (n < keep && markdown.startsWith(last.blocks[n]!, offset)) offset += last.blocks[n++]!.length;
      if (n === keep && keep > 0 && offset < markdown.length) blocks = last.blocks.slice(0, keep).concat(split(markdown.slice(offset)));
    }
    blocks ??= split(markdown);
    last = { input: markdown, blocks, fence: local ? openFence(markdown, blocks) : null };
    return blocks;
  };
}

/**
 * While a message streams, a last line made only of fence characters (`` ` ``, ``` `` ```, `~~` …, up to three
 * spaces in front) is a fence still arriving. Shown, it is a stray code line (or literal backticks) for one
 * update and then vanishes, so the block grew a line, shrank and grew again (flicker recorder 2026-10-26).
 * It waits for the rest of its line.
 */
export function withoutPartialFence(markdown: string): string {
  const at = markdown.lastIndexOf("\n") + 1;
  return /^ {0,3}(?:`+|~+)$/.test(markdown.slice(at)) ? markdown.slice(0, at) : markdown;
}

// Display math opening a line (`\[` … `\]`, lib/markdownMath) is one block for the math parser, but the block
// split does not know it: a line of only `=` inside it ends a Setext heading there, so the formula would be
// parsed in two halves (owner report 2026-11-17). streamdown already keeps `$$` pairs together; this keeps a
// block whose last line-start `\[` has no `\]` after it joined with the blocks that follow, until it closes or a
// blank line ends it (display math does not span paragraphs). Code fences and code spans are not looked at.
const FENCE_START = /^ {0,3}(?:`{3}|~{3})/;
const DISPLAY_OPEN = /(?:^|\n)[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?\\\[/g;
const ENDS_IN_BLANK_LINE = /\n[ \t]*\n\s*$/;

function opensDisplayMath(block: string): boolean {
  if (FENCE_START.test(block) || ENDS_IN_BLANK_LINE.test(block)) return false;
  const text = block.replace(/(`+)[^`]*?\1/g, "");
  let after = -1;
  for (const match of text.matchAll(DISPLAY_OPEN)) after = match.index + match[0].length;
  return after >= 0 && !text.slice(after).includes("\\]");
}

export function mergeOpenDisplayMath(blocks: string[]): string[] {
  const merged: string[] = [];
  let open = false;
  for (const block of blocks) {
    if (open) merged[merged.length - 1] += block;
    else merged.push(block);
    open = opensDisplayMath(merged[merged.length - 1]!);
  }
  return merged;
}
