import { useI18n } from "../i18n";
import { actionFailureText, historyActionFailure } from "../lib/actionFailure";
import { EVENT_ICONS } from "../lib/eventIcons";
import { jobToolTitle } from "../lib/jobToolHistory";
import type { TaskRowOutcome } from "../lib/taskRows";
import type { RawItem } from "../lib/timeline";
import { PlainToolRow } from "./PlainToolRow";

/** Both the ordinary and fallback job error rows use the same projected fields. */
export function JobToolFailureRow({ item, outcome }: { item: RawItem; outcome: TaskRowOutcome }) {
  const { t } = useI18n();
  const key = jobToolTitle(item);
  if (!key) return null;
  const feedback = historyActionFailure(item, outcome);
  const detail = actionFailureText(t, feedback);
  const safeItem: RawItem = { type: item.type, id: item.id, status: feedback.status, durationMs: item.durationMs };
  return <PlainToolRow item={safeItem} presentation={{
    kind: "job", key, detail, icon: EVENT_ICONS.task, outcome: feedback.outcome,
    details: detail ? <p className="text-subtle">{detail}</p> : null,
  }} />;
}
