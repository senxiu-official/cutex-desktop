// The incoming-review entry above the queue card (docs/ui status-line §6): 回退 with its count, plus the hold only
// while one is on. Warning colour only when something waits or the read failed; muted otherwise. During a revert review
// of a paused agent the pause row already says 打开回退页 (Next Up registry 2.18), so this line steps aside.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../i18n";
import { sidebarOf, useApp } from "../store";
import { openIncoming, useIncoming } from "../lib/incomingReview";
import { holdText } from "../lib/incomingModel";
import { useAgentPause } from "../lib/agentPause";
import { useProjectPause } from "../lib/projectPause";
import { CountBadge } from "./Tag";

export function IncomingStrip({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const { enabled, page, error, senders } = useIncoming(hostId, sessionId);
  const people = useApp(s => page?.hold.mode === "sender" ? sidebarOf(s, hostId)?.active : undefined);
  const paused = !!useAgentPause(hostId, sessionId);
  const projectPaused = !!useProjectPause(hostId, sessionId);
  if (!enabled || !page || (!page.review && !page.pendingCount && page.hold.mode === "off")) return null;
  const review = page.review;
  // The pause row (agentPaused, 2.18) carries the review's entry; a project pause hides that row, so keep this one then.
  if (review && paused && !projectPaused && !error) return null;
  const preparing = review && review.phase !== "committed";
  const n = page.pendingCount;
  const loud = n > 0 || !!error;
  return <div className="flex min-w-0 items-center px-1 py-0.5">
    <button type="button" data-incoming-status="" data-tip={error || t("conversation.incoming.open")}
      className={`flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-caption/[inherit] hover:bg-hover ${loud ? "text-warn-text" : "text-muted"}`}
      onClick={() => void openIncoming(hostId, sessionId).catch(err => useApp.getState().notify(String(err), "error", { hostId, sessionId }))}>
      <Icon name={error ? "warning" : "incomingReview"} size="sm" className="shrink-0" />
      <span className="shrink-0">{t(preparing ? "conversation.incoming.revertRange" : "conversation.incoming.title")}</span>
      {!preparing && n > 0 && <CountBadge count={n} aria-label={t("conversation.incoming.pending", { n })} />}
      {page.hold.mode !== "off" && <span className="truncate">· {t("conversation.incoming.hold")} · {holdText(page, people ?? [], senders)}</span>}
    </button>
  </div>;
}
