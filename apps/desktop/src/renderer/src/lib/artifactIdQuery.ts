// An artifact typed or pasted into a search box by its ID (owner 2026-12-14: Ctrl+K found nothing for
// `cutex:artifact/af-…@4`). A whole ID, with or without `@<version>` / `@latest`, in any of the forms agents write
// it — `cutex:artifact/af-…@4`, `[name](cutex:artifact/af-…@4)`, `af-…`, the 32 hex digits alone — is one exact ref
// the host can resolve (any project the owner may read). Links are read by the composer's paste recognition
// (cutex-client pastedLinks), so a link the input bar turns into a chip is the same one found here; quotes, brackets
// and sentence punctuation around it (「“cutex:artifact/af-…@4”。」) are not part of it. Shorter fragments match the
// IDs of the artifacts the palette already listed (its terms). Pure (tested).
import { pastedLinks } from "@cutex-desktop/cutex-client/mentions";
import { ARTIFACT_ID } from "../../../shared/artifactStore";

/** A whole ID to resolve. `ref` is `af-…@<n>` or `af-…@latest`. */
export interface ArtifactIdQuery { artifactId: string; ref: string }

/** Longest text read (a pasted paragraph is not a query). */
export const ARTIFACT_QUERY_MAX = 400;
const BARE_ID = /^(?:af-)?([0-9a-f]{32})(?:@(latest|[1-9][0-9]{0,8}))?$/i;
// Around a whole query: whitespace, quotes, brackets, sentence punctuation (ASCII and CJK), an ellipsis.
const AROUND = new Set([..." \t\r\n\"'`“”‘’()（）[]【】「」『』《》〈〉<>,，.。;；:：!！?？、…"]);

/** The text without the quotes / brackets / punctuation around it (linear). */
export function stripAround(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && AROUND.has(text[start]!)) start++;
  while (end > start && AROUND.has(text[end - 1]!)) end--;
  return text.slice(start, end);
}

export function artifactIdQuery(query: string): ArtifactIdQuery | null {
  if (query.length > ARTIFACT_QUERY_MAX) return null;
  const links = pastedLinks(query);
  const link = links[0];
  if (links.length === 1 && link?.kind === "artifact") {
    // The link and nothing else (punctuation and quotes aside).
    if (stripAround(query.slice(0, link.start) + query.slice(link.end))) return null;
    return { artifactId: link.artifactId, ref: `${link.artifactId}@${link.version}` };
  }
  if (links.length) return null;
  const whole = BARE_ID.exec(stripAround(query));
  if (!whole) return null;
  const artifactId = `af-${whole[1]!.toLowerCase()}`;
  if (!ARTIFACT_ID.test(artifactId)) return null;
  return { artifactId, ref: `${artifactId}@${whole[2]?.toLowerCase() ?? "latest"}` };
}
