// A long text's first lines for a hover card (components/HoverCard): at most PREVIEW_CHARS characters and
// PREVIEW_LINES lines, Markdown fences and heading marks dropped, blank-line runs folded. `cut` = there is more.
// `raw` (a command, code): lines kept as they are — only cut by lines and characters.
export const PREVIEW_CHARS = 600;
export const PREVIEW_LINES = 8;

export function briefPreview(text: string | null | undefined, { raw = false }: { raw?: boolean } = {}): { text: string; cut: boolean } {
  if (!text) return { text: "", cut: false };
  const split = text.replace(/\r\n?/g, "\n").split("\n");
  const lines = raw ? split.map((l) => l.trimEnd()) : split.filter((l) => !/^\s*```/.test(l)).map((l) => l.replace(/^\s{0,3}#{1,6}\s+/, "").trimEnd());
  const folded: string[] = [];
  for (const l of lines) if (raw ? folded.length || l : l || (folded.length && folded[folded.length - 1])) folded.push(l);
  while (folded.length && !folded[folded.length - 1]) folded.pop();
  let out = folded.slice(0, PREVIEW_LINES).join("\n");
  let cut = folded.length > PREVIEW_LINES;
  if ([...out].length > PREVIEW_CHARS) {
    out = [...out].slice(0, PREVIEW_CHARS).join("").trimEnd();
    cut = true;
  }
  return { text: cut ? `${out}…` : out, cut };
}
