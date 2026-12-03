import { agentMentionTokens, type AgentMentionToken } from "./agentMentions";
import { profileMentionTokens, type ProfileMentionToken } from "./profileMentions";
import { projectMentionTokens, type ProjectMentionToken } from "./projectMentions";
import { artifactLinks, type ArtifactLinkToken } from "./grantDraft";

export type ComposerMentionToken = (AgentMentionToken & { kind: "agent" }) | ProfileMentionToken | ProjectMentionToken | (ArtifactLinkToken & { kind: "artifact" });

/**
 * The same offset model backs every typed atom, including selection, clipboard and undo. `artifacts`: a pinned artifact
 * link (`[name vN](cutex:artifact/af-…@N)`) is an atom too — only in the composer of a host with mention grants
 * (mention-grants-v1), where it is a sharing chip; elsewhere it stays text, as before.
 */
export function composerMentionTokens(text: string, artifacts = false): ComposerMentionToken[] {
  const candidates: ComposerMentionToken[] = [
    ...agentMentionTokens(text).map(token => ({ ...token, kind: "agent" as const })),
    ...profileMentionTokens(text),
    ...projectMentionTokens(text),
    ...(artifacts ? artifactLinks(text).map(token => ({ ...token, kind: "artifact" as const })) : []),
  ];
  const tokens: ComposerMentionToken[] = [];
  for (const token of candidates.sort((a, b) => a.start - b.start || b.end - a.end)) {
    // A field/label containing mention syntax belongs to the outer atom.
    if (!tokens.length || token.start >= tokens[tokens.length - 1]!.end) tokens.push(token);
  }
  return tokens;
}
