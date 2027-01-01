// A 「接下来」 row's text (owner 2026-12-20): @-mentions as the conversation shows them — the agent chip (avatar and
// name, opens the agent) and the project / profile chips, by the same parsing and rules (components/MentionText,
// lib/mentionWire); bare references read as their words ([附件]). Text without any stays the one-line words it was
// (lib/rowPreview: references as names, whitespace collapsed); a name that does not resolve is never a chip, it stays
// as written. Editing an item puts it back in the composer, which completes @ as usual.
import { composerMentionTokens } from "@cutex-desktop/cutex-client/mentions";
import { useMentionRichText } from "../lib/mentionWire";
import { bareRefWords } from "../lib/previewRefs";
import { refWord } from "../lib/refWords";
import { ownerImageLines, rowPreview } from "../lib/rowPreview";
import { MentionText } from "./MentionText";

/** A mention chip or an agent link in `rich` (the draft form of the text). */
export const hasRowMention = (rich: string): boolean => /\]\(cutex:agent\//.test(rich) || composerMentionTokens(rich).some((t) => t.kind !== "artifact");

export function RowMentionText({ text, hostId, sessionId }: { text: string; hostId: string | null | undefined; sessionId: string }) {
  const rich = useMentionRichText(hostId, sessionId, text);
  if (!hasRowMention(rich)) return <>{rowPreview(text)}</>;
  // Code and mentions are found in the text as written (a fence at the start of a line is one only there); only the
  // plain text between them is made one line (MentionText oneLine).
  const edges = bareRefWords(ownerImageLines(rich), refWord).replace(/^[\s⏎↵]+|[\s⏎↵]+$/gu, "");
  return <span data-row-mentions=""><MentionText text={edges} hostId={hostId} sessionId={sessionId} oneLine /></span>;
}
