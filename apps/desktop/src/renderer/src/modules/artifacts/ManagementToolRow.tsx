import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import type { RawItem } from "../../lib/timeline";
import { withCode } from "../../lib/unknownCode";
import { services } from "../app";
import { useTimelineContext } from "../timelineItemsView";
import { artifactCutexRef, explainOpen } from "./actions";
import { artifactManagementHistory } from "../../lib/artifactManagementHistory";
import { useResolved } from "./store";

export function ArtifactManagementToolRow({ item }: { item: RawItem }) {
  const { t } = useI18n();
  const { hostId } = useTimelineContext();
  const history = artifactManagementHistory(item);
  const ref = history?.summary.ref ?? null;
  const resolved = useResolved(hostId, ref);
  if (!history) return null;
  const { title, summary, status } = history;
  const words = t(summary.key, summary.values);
  const icon = status === "running" ? "loading" : status === "failed" ? "close" : status === "unknown" ? "help" : "artifact";
  const textTone = status === "failed" ? "text-danger-text" : status === "approvalRequired" ? "text-warn-text" : "text-muted";
  const open = (refKey: string, name: string) => {
    const target = { ...artifactCutexRef(refKey, name), hostId };
    void services.refs.open(target, { how: "page" }).then(explainOpen);
  };
  return (
    <div data-artifact-management-tool={String(item.tool)} className={`my-1 flex min-w-0 flex-wrap items-center gap-1.5 text-xs ${textTone}`}>
      <Icon name={icon} size="xs" className={status === "running" ? "shrink-0 animate-spin" : "shrink-0"} aria-hidden />
      <span className="font-medium">{t(title)}</span>
      <span className="min-w-0">· {summary.code ? withCode(t, words, summary.code) : words}</span>
      {ref && (resolved?.ok ? (
        <button type="button" className="press inline-flex min-w-0 items-center gap-1 rounded-sm text-accent hover:underline"
          onClick={() => open(ref, resolved.name)} title={t("artifacts.history.open", { name: resolved.name })}>
          <span className="min-w-0 truncate">{resolved.name}</span>
          <Icon name="go" size="xs" aria-hidden />
        </button>
      ) : <span className="min-w-0 truncate text-subtle" title={ref}>{ref}</span>)}
    </div>
  );
}
