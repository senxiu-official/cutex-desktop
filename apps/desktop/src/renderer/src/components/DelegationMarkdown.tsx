// Text another agent wrote in a delegation (its 结果, progress notes, questions, a revision, a late answer), shown as
// Markdown (owner 2026-12-20). Links into a host follow where the text comes from (owner 2026-12-21, review of
// f79a51f3c P3-1; lib/delegationTextSource):
// - `source` (both parties are agents of the record's host, the author a known one): file links resolve in the author's
//   workspace on that host and open there, `cutex:` links open on that host — never against the selected conversation;
//   nothing is read before a click (Markdown fileReads "scoped", as a 备忘: no thumbnails, no `cutex:` look-ups);
// - no source (a paired host's mirror, a peer, an old host, an unknown agent): inert (MarkdownLinkPolicy "inert": file
//   links, local image paths, `cutex:` links and images read as their text; nothing is looked up or fetched).
// External http(s) links stay links either way. A preview that cutex cut shows its whole Markdown, then the cut block as
// plain text and 「…」 (lib/markdownPreview previewParts).
import { useMemo } from "react";
import { Markdown, MarkdownLinkPolicyContext } from "./Markdown";
import { AgentMarkdownScope } from "./AgentMarkdownScope";
import { CUT_MARK, previewParts } from "../lib/markdownPreview";
import { delegationRefOpener, type DelegationTextSource } from "../lib/delegationTextSource";
import { RefOpenVia } from "../lib/refOpenVia";

export function DelegationMarkdown({ text, compact = false, preview = false, source = null }: { text: string; compact?: boolean; /** May be cutex's cut preview. */ preview?: boolean; /** Its author's agent (lib/delegationTextSource); null: inert. */ source?: DelegationTextSource | null }) {
  const parts = preview ? previewParts(text) : { markdown: text, tail: null, cut: false };
  const hostId = source?.hostId ?? null, sessionId = source?.sessionId ?? null;
  const opener = useMemo(() => (hostId && sessionId ? delegationRefOpener({ hostId, sessionId }) : null), [hostId, sessionId]);
  const body = <>
    {parts.markdown && <Markdown text={parts.markdown} streaming={false} compact={compact} fileReads={source ? "scoped" : "auto"} />}
    {parts.cut && <p className={`whitespace-pre-wrap break-words ${parts.markdown ? "mt-2" : ""}`} data-preview-cut="">{parts.tail ? `${parts.tail}${CUT_MARK}` : CUT_MARK}</p>}
  </>;
  if (!hostId || !sessionId) return <MarkdownLinkPolicyContext.Provider value="inert">{body}</MarkdownLinkPolicyContext.Provider>;
  return (
    <MarkdownLinkPolicyContext.Provider value="default">
      <RefOpenVia.Provider value={opener}>
        <AgentMarkdownScope paneId={`delegation:${hostId}:${sessionId}`} hostId={hostId} sessionId={sessionId}>{body}</AgentMarkdownScope>
      </RefOpenVia.Provider>
    </MarkdownLinkPolicyContext.Provider>
  );
}
