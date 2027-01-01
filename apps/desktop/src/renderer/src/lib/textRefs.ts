// References written as plain text where the owner right-clicks (owner 2026-12-14: a 复测单 `cutex:artifact/af-…@4`
// in a rendered document could not be opened). The selection menu (lib/selectionMenu) offers 「打开成果 …」 for each
// artifact link or `af-` ID in the selected text, or in the word under the pointer, and 「打开 cutex:…」 for the other
// cutex link kinds (not agents: their links name a host by label, the input bar resolves those). Artifact links are
// read by the composer's paste recognition (cutex-client pastedLinks) and must read the same in Ctrl+K
// (lib/artifactIdQuery), so the menu never offers what the search would refuse or read as another version. Nothing
// is guessed: an invalid version (`@0`, `@abc`, `@4@0`), a link inside a URL or a word, or a reference cut off by the
// scan limit is not offered. Only a bounded slice of text is read, in linear passes. Pure (tested).
import { pastedLinks } from "@cutex-desktop/cutex-client/mentions";
import { artifactIdQuery } from "./artifactIdQuery";
import { linkableKind, parseCutexLink } from "./cutexLinks";

/** An artifact to look up and open (as typed into Ctrl+K), or another cutex link to open as written. */
export type TextRef =
  | { kind: "artifact"; artifactId: string; version: number | "latest"; query: string; start: number; end: number }
  | { kind: "link"; href: string; start: number; end: number };

/** Most selected text read. */
export const SELECTION_SCAN_MAX = 4000;
/** Text read on each side of the pointer. */
export const POINT_SCAN = 300;
/** Most references offered in one menu. */
export const TEXT_REFS_MAX = 3;

// Where a written reference ends: whitespace, brackets, quotes (curly ones too), CJK punctuation, an ellipsis.
const DELIM = /[\s()[\]<>{}"'`“”‘’（）【】「」『』《》〈〉，。；：、！？…]/;
const OTHER = /cutex:[a-z][a-z0-9.:-]{0,99}\/[^\s()[\]<>{}"'`“”‘’（）【】「」『』《》〈〉，。；：、！？…]+/g;
const BARE_ID = /af-[0-9a-f]{32}/g;
const VERSION = /^@(latest|[1-9][0-9]{0,8})/;
const TRAILING = ".,;:!?";
/** After a bare ID (and any sentence punctuation): the reference goes on as a word, path, query or fragment. */
const CONTINUES = /[\w@\-/\\#=&%+~$*|^]/;
/** Before a reference: part of a longer word, a path, a URL or a query (`?ref=…`, `#…`, `x…`). */
const JOINED = /[\w/:.\-=&?#%+@~]/;

function trimEnd(raw: string): string {
  let end = raw.length;
  while (end > 0 && TRAILING.includes(raw[end - 1]!)) end--;
  return raw.slice(0, end);
}

/** Positions inside a token that holds `scheme://` (a URL Markdown did not link): one forward pass. */
function urlTokens(text: string): (i: number) => boolean {
  const starts: number[] = [];
  const urls: boolean[] = [];
  let tokenStart = 0;
  let url = false;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || /\s/.test(text[i]!)) {
      starts.push(tokenStart);
      urls.push(url);
      tokenStart = i + 1;
      url = false;
    } else if (text.startsWith("://", i)) url = true;
  }
  return (at) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= at) lo = mid;
      else hi = mid - 1;
    }
    return urls[lo]!;
  };
}

/** After a bare ID: a valid version or nothing, then the end of the reference. Null = not a reference as written. */
function bareIdEnd(text: string, end: number): { end: number; version: number | "latest" } | null {
  let version: number | "latest" = "latest";
  if (text[end] === "@") {
    const v = VERSION.exec(text.slice(end, end + 12));
    if (!v) return null;
    version = v[1] === "latest" ? "latest" : Number(v[1]);
    end += v[0].length;
  }
  // Then the end as written: nothing, a delimiter, or sentence punctuation that ends there. A path, query or fragment
  // (`/other`, `?x=1`, `#ref`) or more word characters make it something else (review 1db07b18 P3).
  let after = end;
  while (after < text.length && TRAILING.includes(text[after]!)) after++;
  const next = text[after];
  if (next !== undefined && CONTINUES.test(next)) return null;
  return { end, version };
}

/**
 * Every reference in `text` (callers bound its length), in order, without overlaps. `cut`: the text was cut from a
 * longer one at its start / end, so the first / last written word may be part of a longer reference: not offered.
 */
export function textRefs(text: string, cut: { start?: boolean; end?: boolean } = {}): TextRef[] {
  if (!/cutex:|af-/.test(text)) return [];
  const out: TextRef[] = [];
  const inUrl = urlTokens(text);
  const joined = (start: number) => (start > 0 && JOINED.test(text[start - 1]!)) || inUrl(start);
  const taken = (start: number, end: number) => out.some((r) => start < r.end && end > r.start);
  const artifact = (artifactId: string, version: number | "latest", start: number, end: number) => {
    // The same candidate must read the same in Ctrl+K (its lookup and open run on it).
    const query = `${artifactId}@${version}`;
    if (artifactIdQuery(text.slice(start, end))?.ref !== query || taken(start, end)) return;
    out.push({ kind: "artifact", artifactId, version, query: `cutex:artifact/${query}`, start, end });
  };
  for (const link of pastedLinks(text)) if (link.kind === "artifact" && !joined(link.start)) artifact(link.artifactId, link.version, link.start, link.end);
  for (const m of text.matchAll(OTHER)) {
    const start = m.index!;
    if (joined(start)) continue;
    const href = trimEnd(m[0]);
    const target = parseCutexLink(href);
    if (!target || target.kind === "artifact" || target.kind === "agent" || !linkableKind(target.kind) || taken(start, start + href.length)) continue;
    out.push({ kind: "link", href, start, end: start + href.length });
  }
  for (const m of text.matchAll(BARE_ID)) {
    const start = m.index!;
    const tail = bareIdEnd(text, start + m[0].length);
    if (!tail || joined(start)) continue;
    artifact(m[0], tail.version, start, tail.end);
  }
  // A cut text: drop what touches the cut word.
  let first = 0;
  while (cut.start && first < text.length && !DELIM.test(text[first]!)) first++;
  let last = text.length;
  while (cut.end && last > 0 && !DELIM.test(text[last - 1]!)) last--;
  const whole = out.filter((r) => (!cut.start || r.start > first) && (!cut.end || r.end < last));
  return whole.sort((a, b) => a.start - b.start);
}

const keyOf = (r: TextRef) => (r.kind === "artifact" ? r.query : r.href);

function distinct(refs: readonly TextRef[]): TextRef[] {
  const seen = new Set<string>();
  return refs.filter((r) => !seen.has(keyOf(r)) && !!seen.add(keyOf(r))).slice(0, TEXT_REFS_MAX);
}

/** The references in selected text (its first SELECTION_SCAN_MAX characters; a reference cut there is not offered). */
export function selectionRefs(text: string): TextRef[] {
  return distinct(textRefs(text.slice(0, SELECTION_SCAN_MAX), { end: text.length > SELECTION_SCAN_MAX }));
}

/** The reference under the pointer: the one whose text holds `offset` (a character of `text`), read nearby only. */
export function refAtPoint(text: string, offset: number): TextRef | null {
  const from = Math.max(0, offset - POINT_SCAN);
  const to = Math.min(text.length, offset + POINT_SCAN);
  const at = offset - from;
  const hit = textRefs(text.slice(from, to), { start: from > 0, end: to < text.length }).find((r) => at >= r.start && at <= r.end);
  return hit ? { ...hit, start: hit.start + from, end: hit.end + from } : null;
}

/** A short label for a menu row: `af-3f9a…@2`, or the link itself clipped. */
export function textRefLabel(ref: TextRef): string {
  if (ref.kind === "artifact") return `${ref.artifactId.slice(0, 11)}…${ref.version === "latest" ? "" : ` v${ref.version}`}`;
  return ref.href.length > 48 ? `${ref.href.slice(0, 47)}…` : ref.href;
}
