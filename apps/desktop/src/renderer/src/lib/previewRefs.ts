// References in a one-line text preview (owner 2026-12-05: 「接下来」 showed
// `我同步启动了 [@ba-local-vice](cutex:agent/cutex.01a24447-…` raw): an agent mention reads `@name`, a profile or
// project reference its name, a `[label](cutex:…)` link its label, a bare `cutex:<kind>/<key>` a compact word
// (`[附件]`). Plain text out, so a truncated row never cuts through markup. Only for display: what is sent is unchanged.
// Pure; the app's names and words come in through `PreviewRefOptions` (lib/rowPreview).
import { composerMentionTokens } from "@cutex-desktop/cutex-client/mentions";
import type { MessageKey } from "../i18n";

/** The words of bare references by kind (the rest show their kind). */
export const REF_WORD_KEYS: Readonly<Record<string, MessageKey>> = {
  attachment: "preview.ref.attachment",
  image: "preview.ref.image",
  artifact: "preview.ref.artifact",
  agent: "preview.ref.agent",
  project: "preview.ref.project",
};

export interface PreviewRefOptions {
  /** The name the lists show for an agent id (falls back to the name written in the link). */
  shown?: (id: string) => string | null | undefined;
  /** The word for a bare `cutex:<kind>/…` reference (falls back to the kind). */
  word?: (kind: string) => string | null | undefined;
}

// `[label](cutex:…)` and `![alt](cutex:…)`: label / alt (empty: the kind's word).
const CUTEX_LINK = /!?\[((?:\\.|[^\]\\\r\n])*)\]\(\s*<?cutex:([a-z][a-z0-9-]*)\/[^\s)>]+>?\s*\)/gi;
// A link cut off at the end (a preview cutex shortened inside the link): its label.
const CUT_LINK = /!?\[((?:\\.|[^\]\\\r\n])*)\]\(\s*<?cutex:[^\s)]*$/i;
// A bare reference: up to whitespace, a bracket or CJK punctuation.
const CUTEX_BARE = /cutex:([a-z][a-z0-9-]*)\/[^\s()[\]<>（）【】「」，。；、！？]+/gi;

const unescape = (label: string) => label.replace(/\\(.)/g, "$1").trim();

export function previewRefs(text: string, { shown, word }: PreviewRefOptions = {}): string {
  if (!text.includes("[") && !/cutex:/i.test(text)) return text;
  const wordOf = (kind: string) => `[${word?.(kind.toLowerCase()) || kind.toLowerCase()}]`;
  let out = "", cursor = 0;
  for (const token of composerMentionTokens(text)) {
    out += text.slice(cursor, token.start);
    cursor = token.end;
    if (token.kind === "agent") out += `@${shown?.(token.id) || (token.host ? `${token.name}@${token.host}` : token.name)}`;
    else if (token.kind === "profile") out += `@${token.name ?? token.profile ?? token.model ?? ""}`;
    else if (token.kind === "project") out += token.name ?? token.project;
    else out += text.slice(token.start, token.end);
  }
  out += text.slice(cursor);
  return out
    .replace(CUTEX_LINK, (_m, label: string, kind: string) => unescape(label) || wordOf(kind))
    .replace(CUT_LINK, (_m, label: string) => `${unescape(label)}…`)
    .replace(CUTEX_BARE, (_m, kind: string) => wordOf(kind));
}

/** The references a mention renderer would show raw, as previewRefs words them: a bare `cutex:<kind>/…` and a link
 *  cut off at the end. A `[label](cutex:…)` link stays for the renderer (components/RowMentionText): only its own span
 *  is skipped, so a bare reference in brackets or parentheses next to it is still worded. */
export function bareRefWords(text: string, word?: (kind: string) => string | null | undefined): string {
  if (!/cutex:/i.test(text)) return text;
  const cut = text.replace(CUT_LINK, (_m, label: string) => `${unescape(label)}…`);
  const links = [...cut.matchAll(new RegExp(CUTEX_LINK.source, "gi"))].map((m) => [m.index!, m.index! + m[0].length] as const);
  return cut.replace(new RegExp(CUTEX_BARE.source, "gi"), (ref: string, kind: string, at: number) =>
    links.some(([start, end]) => at >= start && at < end) ? ref : `[${word?.(kind.toLowerCase()) || kind.toLowerCase()}]`);
}

/** previewRefs with the given words for bare references (lib/refWords: this app's). */
export function previewRefsIn(text: string, word: (kind: string) => string | null, shown?: PreviewRefOptions["shown"]): string {
  return previewRefs(text, { shown, word });
}
