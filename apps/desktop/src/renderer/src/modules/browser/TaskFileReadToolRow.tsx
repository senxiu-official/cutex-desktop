import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import type { RawItem } from "../../lib/timeline";
import { withCode } from "../../lib/unknownCode";
import { BrowserToolRow } from "./BrowserTimelineViews";
import { isTaskFileReadTool, taskFileReadHistory } from "./taskFileReadHistory";

function TaskFileReadToolRow({ item }: { item: RawItem }) {
  const { t } = useI18n();
  const history = taskFileReadHistory(item);
  if (!history) return null;
  const { key, tone, values, code } = history;
  const words = t(key, values);
  const icon = tone === "running" ? "loading" : tone === "failed" ? "close" : "file";
  return (
    <div data-task-file-read="" className={`my-1 flex min-w-0 flex-wrap items-center gap-1.5 text-xs ${tone === "failed" ? "text-danger-text" : "text-muted"}`}>
      <Icon name={icon} size="xs" className={tone === "running" ? "shrink-0 animate-spin" : "shrink-0"} aria-hidden />
      <span className="font-medium">{t("browser.taskFileRead.title")}</span>
      <span className="min-w-0 [overflow-wrap:anywhere]">· {code ? withCode(t, words, code) : words}</span>
    </div>
  );
}

export function BrowserHistoryToolRow({ item, sessionId }: { item: RawItem; sessionId: string }) {
  if (isTaskFileReadTool(item)) return <TaskFileReadToolRow item={item} />;
  return <BrowserToolRow item={item} sessionId={sessionId} />;
}
