import { Icon } from "@cutex-desktop/ui-icons";
import { PROJECT_AGENDAS_FEATURE } from "../../../../shared/agendas";
import { useI18n } from "../../i18n";
import { agendaToolHistory } from "../../lib/agendaToolHistory";
import type { RawItem } from "../../lib/timeline";
import { withCode } from "../../lib/unknownCode";
import { useHostData } from "../../lib/useHostScope";
import { useTimelineContext } from "../timelineItemsView";
import { openAgendaPage } from "./open";
import { agendaStateWord } from "./parts";
import { useAgendaDetail, useAgendaSettings } from "./store";

export function AgendaToolRow({ item }: { item: RawItem }) {
  const { t } = useI18n();
  const { hostId } = useTimelineContext();
  const host = useHostData(hostId);
  const history = agendaToolHistory(item);
  const target = history?.result.target;
  const canRead = !!target && host?.daemon.kind === "connected" && host.features.has(PROJECT_AGENDAS_FEATURE);
  const projectId = target?.projectId ?? "";
  const settings = useAgendaSettings(hostId, projectId, canRead);
  const enabled = canRead && settings?.status === "ok" && settings.value.effectiveEnabled;
  const agendaId = enabled ? (target?.agendaId ?? null) : null;
  const detail = useAgendaDetail(hostId, projectId, agendaId);
  if (!history) return null;

  const { title, result, state, code } = history;
  const words = t(result.key, result.values);
  const icon = state === "running" ? "loading" : state === "failed" || state === "declined" ? "close" : "agenda";
  const tone = state === "failed" || state === "declined" ? "text-danger-text" : state === "approval" ? "text-warn-text" : "text-muted";
  const readable = agendaId && detail?.status === "ok" && detail.value.agendaId === agendaId;
  return (
    <div data-agenda-tool={state} className={`my-1 flex min-w-0 flex-wrap items-center gap-1.5 text-xs ${tone}`}>
      <Icon name={icon} size="xs" className={state === "running" ? "shrink-0 animate-spin" : "shrink-0"} aria-hidden />
      <span className="font-medium">{t(title)}</span>
      <span>· {code ? withCode(t, words, code) : words}</span>
      {readable ? (
        <button type="button" className="press inline-flex min-w-0 items-center gap-1 rounded-sm text-accent hover:underline"
          title={t("agenda.line.open")}
          onClick={() => openAgendaPage(hostId, projectId, { kind: "open", agendaId })}>
          <span className="min-w-0 truncate">{detail.value.title}</span>
          <Icon name="go" size="xs" aria-hidden />
        </button>
      ) : result.label && <span className="min-w-0 truncate text-subtle" title={result.label}>{result.label}</span>}
      {result.state && <span>· {agendaStateWord(t, result.state)}</span>}
    </div>
  );
}
