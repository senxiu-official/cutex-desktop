// `[label](cutex:<kind>/<key>)` links in the owner's own messages (owner 2026-12-12: an artifact link in a sent
// bubble showed as raw Markdown). The owner's text is not Markdown (components/MentionText keeps it as written);
// only these links become what an agent's reply shows for them (CutexLink / AgentMentionChip). Links inside a code
// fence or an inline code span stay text, and so do escaped (`\[`) and image (`![`) forms. Pure (tested).
import { parseCutexLink, type CutexLinkTarget } from "./cutexLinks";

export interface OwnerMessageLink { label: string; href: string; target: CutexLinkTarget; raw: string; start: number; end: number }

const LINK = /\[((?:\\[^\r\n]|[^\]\\\r\n])*)\]\((cutex:[^\s)]+)\)/g;

/** Backslashes right before `at`: an odd count escapes the character there. */
function escaped(text: string, at: number): boolean {
  let n = 0;
  for (let i = at - 1; i >= 0 && text[i] === "\\"; i--) n++;
  return n % 2 === 1;
}

/** The code ranges of plain text: ``` / ~~~ fences (to their closing fence or the end) and `inline` spans. */
export function codeRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  const fence = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*$/gm;
  let open: { at: number; mark: string } | null = null;
  for (const m of text.matchAll(fence)) {
    const mark = m[1]!;
    if (!open) open = { at: m.index!, mark };
    else if (mark[0] === open.mark[0] && mark.length >= open.mark.length && m[0].trim() === mark) {
      out.push([open.at, m.index! + m[0].length]);
      open = null;
    }
  }
  if (open) out.push([open.at, text.length]);
  const fences = out.slice();
  const inFence = (i: number) => fences.some(([s, e]) => i >= s && i < e);
  for (const m of text.matchAll(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g)) {
    if (!inFence(m.index!) && !escaped(text, m.index!)) out.push([m.index!, m.index! + m[0].length]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** The cutex links of an owner message outside code and outside `taken` (chips already found there). */
export function ownerMessageLinks(text: string, taken: readonly { start: number; end: number }[] = []): OwnerMessageLink[] {
  if (!text.includes("cutex:")) return [];
  const blocked = [...codeRanges(text).map(([start, end]) => ({ start, end })), ...taken];
  const out: OwnerMessageLink[] = [];
  for (const m of text.matchAll(LINK)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (escaped(text, start) || (text[start - 1] === "!" && !escaped(text, start - 1))) continue;
    if (blocked.some((r) => start < r.end && end > r.start)) continue;
    const target = parseCutexLink(m[2]!);
    if (!target) continue;
    out.push({ label: m[1]!.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, "$1"), href: m[2]!, target, raw: m[0], start, end });
  }
  return out;
}
