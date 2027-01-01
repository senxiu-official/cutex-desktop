// Paths written as text in an agent's message (owner 2026-12-16: 「行内代码里的路径点不开」): recognised only when the
// owner right-clicks, never by scanning every message. Pure: which text the right-click is on (an inline code span's
// whole text, the selection, or the word under the pointer) and whether it looks like a file / folder path.
// The menu that acts on it is lib/pathMenu.tsx.

/** Longer text is not treated as a path (a whole command, a paragraph). */
export const PATH_TEXT_MAX = 1024;

export interface PathText {
  /** The path as written, without its quotes, trailing punctuation or line suffix. */
  path: string;
  line: number | null;
}

const DRIVE = /^[a-zA-Z]:[\\/]/;
const UNC = /^\\\\[^\\/]+[\\/]/;
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;
/** Characters a path never has (Windows' reserved ones, controls). */
const NOT_PATH = /[<>|"*?\u0000-\u001f]/;
/** A file name with an extension (`README.md`, `.gitignore`, `Markdown.tsx`). */
const FILE_NAME = /^(?:\.?[\w@+-][\w.@+-]*\.[A-Za-z0-9]{1,10}|\.[\w-][\w.-]*)$/;
/** Characters around a path that are not part of it. */
const OPENERS = "\"'`‘“「『（([{<";
const CLOSERS = "\"'`’”」』）)]}>";
const TRAILING = ".,;:!?，。；：！？、";
/** Where a word under the pointer ends: whitespace and CJK / ASCII brackets and punctuation that a path never contains. */
const BREAK = /[\s"'`‘’“”「」『』（）()[\]{}<>，。；：！？、|]/;

function strip(raw: string): string {
  let s = raw.trim();
  for (let changed = true; changed && s;) {
    changed = false;
    if (OPENERS.includes(s[0]!) && CLOSERS.includes(s[s.length - 1]!)) { s = s.slice(1, -1).trim(); changed = true; continue; }
    if (OPENERS.includes(s[0]!)) { s = s.slice(1); changed = true; continue; }
    if (CLOSERS.includes(s[s.length - 1]!)) { s = s.slice(0, -1); changed = true; continue; }
    // A sentence's full stop / comma after the path (`见 a/b.ts。`); a `:12` line suffix stays.
    if (TRAILING.includes(s[s.length - 1]!) && !/:\d+$/.test(s)) { s = s.slice(0, -1); changed = true; }
  }
  return s;
}

/** `path:12`, `path:12:3`, `path#L12` → the path and line 12. */
function splitLine(s: string): PathText {
  const m = /^(.*?)(?::(\d+)(?::\d+)?|#L(\d+)(?:-L?\d+)?)$/.exec(s);
  if (m && m[1] && !/^[a-zA-Z]$/.test(m[1])) return { path: m[1], line: Number(m[2] ?? m[3]) };
  return { path: s, line: null };
}

/**
 * The path in `raw` when it reads as one, else null. `code`: the owner right-clicked text the agent wrote as code (a
 * span or a block), where a plain relative folder (`apps/desktop`) counts; in prose a relative path needs a stronger
 * sign: a file name with an extension, a trailing `/`, `./` / `../`, or two or more separators.
 */
export function pathInText(raw: string, code = false): PathText | null {
  if (!raw || raw.length > PATH_TEXT_MAX || /[\r\n]/.test(raw.trim())) return null;
  const s = strip(raw);
  if (!s || s.length > PATH_TEXT_MAX) return null;
  const { path, line } = splitLine(s);
  if (!path || NOT_PATH.test(path) || path.includes("://")) return null;
  // `cutex:artifact/…`, `mailto:`; a drive letter is not a scheme.
  if (!DRIVE.test(path) && SCHEME.test(path)) return null;
  // `@scope/package` and `--flag=a/b` are not paths.
  if (/^[@-]/.test(path) || path.startsWith("//")) return null;
  // Spaces only inside an absolute path the agent wrote as code (`C:\Program Files\x`).
  const absolute = DRIVE.test(path) || UNC.test(path) || path.startsWith("/") || /^~(?=$|[\\/])/.test(path);
  if (/\s/.test(path) && !(code && absolute)) return null;
  if (absolute) {
    // `/` alone, `~` alone, a drive root: nothing to open by name.
    return /[^\\/~:]/.test(path.replace(/^[a-zA-Z]:/, "")) ? { path, line } : null;
  }
  const segments = path.split(/[\\/]/);
  const separators = segments.length - 1;
  const last = segments[segments.length - 1]!;
  if (segments.some((seg, i) => seg === "" && i !== segments.length - 1)) return null;
  if (separators === 0) return FILE_NAME.test(path) ? { path, line } : null;
  if (/^\.\.?[\\/]/.test(path) || last === "" || FILE_NAME.test(last) || separators >= 2 || code) return { path, line };
  // One separator in prose without an extension (`and/or`, `读/写`): not a path.
  return null;
}

/** The word around `offset` in `text`, by BREAK. */
export function wordAt(text: string, offset: number): string {
  let start = Math.max(0, Math.min(offset, text.length));
  let end = start;
  while (start > 0 && !BREAK.test(text[start - 1]!)) start--;
  while (end < text.length && !BREAK.test(text[end]!)) end++;
  return text.slice(start, end);
}
