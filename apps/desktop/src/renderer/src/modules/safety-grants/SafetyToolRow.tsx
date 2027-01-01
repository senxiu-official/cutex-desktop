// The compact line under a tool row a runtime safety check declined (claude-safety-grants): 「已拦下，
// 等主人决定」 → 「主人已批准一次」 / 「主人未批准」, from the safety-block notice of that tool call. The row
// itself is the core one, read as 已拦截（安全检查） with the check's reason instead of 失败; a declined
// row without a block stays the plain fallback.
import { useContext } from "react";
import { ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";
import { PlainToolRow } from "../../components/PlainToolRow";
import { ReviewedToolRow } from "../../components/ReviewedToolRow";
import { reviewedToolHistory } from "../../lib/reviewedToolHistory";
import { AgentActionHistoryRow } from "../../components/AgentActionHistoryRow";
import { agentActionHistory } from "../../lib/agentActionHistory";
import { useI18n } from "../../i18n";
import type { RawItem } from "../../lib/timeline";
import { safetyNoteOfItem } from "../../lib/ownerNotify";
import { focusOwnerNote, useHostOwnerNotes } from "../../lib/ownerNotifyStore";
import { useConvHost } from "../../lib/conversationScope";
import { TimelineFallbackContext } from "../timelineFallback";

export function SafetyToolRow({ item, sessionId }: { item: RawItem; sessionId: string }) {
  const { t } = useI18n();
  const fallback = useContext(TimelineFallbackContext);
  const host = useConvHost();
  const notes = useHostOwnerNotes(host);
  const note = safetyNoteOfItem(notes, sessionId, item.id);
  const state = note?.safetyBlock?.state;
  if (!note || !state) return <>{fallback}</>;
  // safety-block-stale: still `blocked` but no longer waiting for the owner.
  const stale = state === "blocked" && !!note.safetyBlock?.staleAt;
  const open = state === "blocked" && !stale;
  const Icon = state === "dismissed" || stale ? ShieldX : open ? ShieldAlert : ShieldCheck;
  const tone = open ? "text-warn-text" : state === "dismissed" || stale ? "text-subtle" : "text-ok-text";
  const history = agentActionHistory(item);
  const reviewed = reviewedToolHistory(item);
  return (
    <>
      {history ? <AgentActionHistoryRow item={item} history={history} safetyBlock={{ reason: null }} /> : reviewed
        ? <ReviewedToolRow item={item} history={reviewed} hostId={host} safetyBlock={{ reason: null }} />
        : <PlainToolRow item={item} safetyBlock={{ reason: note.safetyBlock?.reason ?? null }} />}
      <div data-safety-line={stale ? "stale" : state} className={`-mt-0.5 mb-1 ml-6 flex items-center gap-1 text-meta/[inherit] ${tone}`}>
        <Icon size={12} aria-hidden />
        <span>{t(stale ? "safety-grants.line.stale" : open ? "safety-grants.line.blocked" : state === "dismissed" ? "safety-grants.line.dismissed" : "safety-grants.line.granted")}</span>
        {open && (
          <button onClick={() => focusOwnerNote(sessionId, note.notificationId, host)} className="ml-1 rounded px-1 text-accent hover:underline">
            {t("safety-grants.line.open")}
          </button>
        )}
      </div>
    </>
  );
}
