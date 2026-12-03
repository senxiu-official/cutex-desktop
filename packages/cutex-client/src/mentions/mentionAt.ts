// The composer's `@` trigger and a file path pick (the desktop's slash palette and the phone's composer share these).

/** A file path as a mention inserts it: quoted when it has spaces (like the Codex TUI). */
export const filePathText = (path: string): string => (/\s/.test(path) && !path.includes('"') ? `"${path}"` : path);

/** The `@query` token ending at the caret (start of text or after whitespace), if any. */
export function mentionAt(text: string, caret: number): { start: number; end: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!m) return null;
  const start = before.length - m[2]!.length - 1;
  // The token extends past the caret up to the next whitespace.
  const rest = /^[^\s]*/.exec(text.slice(caret))![0];
  return { start, end: caret + rest.length, query: m[2]! };
}

/** Replace the `@query` token with the path (quoted when it has spaces, like the Codex TUI). */
export function insertMention(text: string, token: { start: number; end: number }, path: string): { text: string; caret: number } {
  const inserted = filePathText(path);
  const after = text.slice(token.end);
  const sep = after.startsWith(" ") ? "" : " ";
  const next = `${text.slice(0, token.start)}${inserted}${sep}${after}`;
  return { text: next, caret: token.start + inserted.length + 1 };
}
