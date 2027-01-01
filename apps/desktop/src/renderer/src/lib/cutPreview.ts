// cutex's preview of a long text (asks truncate_chars / views PREVIEW_CHARS): trimmed, more than 300 Unicode scalars →
// its first 299 and 「…」. Pure (lib/delegations replays results with it; lib/markdownPreview renders them).

/** cutex's truncation mark. */
export const CUT_MARK = "…";
/** cutex's preview length in Unicode scalars, the mark included. */
export const PREVIEW_CHARS = 300;

/** A preview cut the way cutex cuts one, for a client that holds the whole text (a replayed result), so its preview
 *  carries the same mark. Whole characters only (never half a surrogate pair). */
export function cutPreview(text: string): string {
  const trimmed = text.trim();
  const chars = Array.from(trimmed);
  return chars.length > PREVIEW_CHARS ? `${chars.slice(0, PREVIEW_CHARS - 1).join("")}${CUT_MARK}` : trimmed;
}

/** Whether a preview was cut: it ends with 「…」 and is exactly PREVIEW_CHARS scalars long (a shorter text that ends with
 *  its own 「…」 was not cut). A whole text of exactly that length ending in 「…」 cannot be told apart. */
export function isCutPreview(text: string): boolean {
  return text.endsWith(CUT_MARK) && Array.from(text).length === PREVIEW_CHARS;
}
