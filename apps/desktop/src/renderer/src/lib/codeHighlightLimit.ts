// Which code blocks get syntax colours (owner 2026-12-14: opening an 18 MB HTML artifact froze the window).
// @streamdown/code tokenizes a block with Shiki synchronously on the renderer's main thread, and its regex
// engine is quadratic on one long line: a 4 KB base64 string in HTML took 0.9 s, 128 KB 52 s, and the 256 KB
// source preview shown before 「仍然显示」 of a large page several minutes. A block past these bounds is shown as
// plain code (streamdown's own unhighlighted rendering); everything else is coloured as before.

/** Longest line coloured: about 70 ms for the worst case measured (a base64 string in an HTML script). */
export const HIGHLIGHT_MAX_LINE_CHARS = 1_000;
/** Largest block coloured: ordinary code takes about 0.25 s per 100 000 characters. */
export const HIGHLIGHT_MAX_CHARS = 100_000;
/** Long open fences change on every flush. Finish colouring them when the fence closes. */
export const STREAM_HIGHLIGHT_CHARS = 4_096;

export function highlightable(code: string): boolean {
  if (code.length > HIGHLIGHT_MAX_CHARS) return false;
  if (code.length <= HIGHLIGHT_MAX_LINE_CHARS) return true;
  for (let start = 0; ; ) {
    const end = code.indexOf("\n", start);
    if ((end < 0 ? code.length : end) - start > HIGHLIGHT_MAX_LINE_CHARS) return false;
    if (end < 0) return true;
    start = end + 1;
  }
}

interface Highlighter<O extends { code: string }, R, C> {
  highlight(options: O, callback?: C): R | null;
}

/** Streamdown keeps the previous tokens on null (async pending). Publish the current text
 *  explicitly when skipping Shiki, including after crossing a size bound mid-stream. */
export function plainCode(code: string) {
  return { bg: "transparent", fg: "inherit", tokens: code.split("\n").map(content => [{ content, color: "inherit" }]) };
}

export function boundedCodePlugin<P extends Highlighter<{ code: string; isIncomplete?: boolean }, unknown, unknown>>(
  plugin: P, plain?: (code: string) => NonNullable<ReturnType<P["highlight"]>>,
): P {
  return {
    ...plugin,
    highlight(options: Parameters<P["highlight"]>[0], callback?: Parameters<P["highlight"]>[1]) {
      const { code, isIncomplete } = options;
      if ((isIncomplete && code.length >= STREAM_HIGHLIGHT_CHARS) || !highlightable(code)) return plain?.(code) ?? null;
      return plugin.highlight(options, callback);
    },
  };
}
