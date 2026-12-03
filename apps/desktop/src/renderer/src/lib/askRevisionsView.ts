// The revisions of one received delegation as its bubble reads them (lib/delegationRevisions). The selector returns a
// string, so a bubble re-renders only when its own revisions change; the scan runs once per non-text timeline version.
import { useMemo } from "react";
import { useConvView } from "./conversationScope";
import { revisionHome, revisionShownInBubble, revisionsOf, timelineAsks, timelineRevisions, type DelegationRevision } from "./delegationRevisions";

/** The revisions under this bubble: only on the newest attempt of the delegation the timeline shows. */
export function useAskRevisions(sessionId: string, askId: string, attempt: number, requesterId: string | null): DelegationRevision[] {
  const key = useConvView(sessionId, (v) => {
    if (!v?.timeline || !requesterId) return "";
    const version = v.version - (v.textVersion ?? 0);
    if (revisionHome(timelineAsks(v.timeline, version), askId, requesterId)?.attempt !== attempt) return "";
    const list = revisionsOf(timelineRevisions(v.timeline, version), askId, requesterId);
    return list.length ? JSON.stringify(list) : "";
  });
  return useMemo(() => (key ? (JSON.parse(key) as DelegationRevision[]) : []), [key]);
}

/** A revision's own 留言 row hides once its delegation's bubble shows it (kept when the bubble is not in the loaded history). */
export function useRevisionInBubble(sessionId: string, entryId: string): boolean {
  return useConvView(sessionId, (v) => !!v?.timeline && revisionShownInBubble(v.timeline, v.version - (v.textVersion ?? 0), entryId));
}
