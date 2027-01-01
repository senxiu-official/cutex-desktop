import { useMemo } from "react";
import { ForkForm } from "../../components/ForkForm";
import { useI18n } from "../../i18n";
import { featuresOf, sidebarOf, useApp, viewOf } from "../../store";
import { Button } from "../../components/Button";
import { Icon } from "@cutex-desktop/ui-icons";

export interface ForkPageProps {
  hostId: string;
  sessionId: string;
  afterTurnId: string | null;
  onBack(): void;
}

export function ForkPage({ hostId, sessionId, afterTurnId, onBack }: ForkPageProps) {
  const { t } = useI18n();
  const supported = useApp(s => featuresOf(s, hostId).has("session-fork"));
  const source = useApp(s => sidebarOf(s, hostId)?.active.find(r => r.cutexSessionId === sessionId));
  const timeline = useApp(s => viewOf(s, hostId, sessionId)?.timeline);
  const history = useMemo(() => {
    const choices = [{ value: "", label: t("conversation.fork.latest") }];
    // A window of loaded history may not start at turn 1. Use the reply itself as the landmark.
    if (timeline) for (let i = timeline.turns.length - 1; i >= 0; i--) {
      const turn = timeline.turns[i]!;
      if (turn.status === "inProgress") continue;
      let text = "";
      for (const id of turn.entryIds) {
        const item = timeline.entries.get(id);
        if (item?.kind === "agent" || item?.kind === "user") text = item.text.slice(0, 80).replace(/\s+/g, " ").trim() || text;
      }
      const when = turn.startedAt ? new Date(turn.startedAt * 1000).toLocaleTimeString() : turn.id;
      choices.push({ value: turn.id, label: t("conversation.fork.through", { turn: text ? when + " · " + text : when }) });
    }
    if (afterTurnId && !choices.some(c => c.value === afterTurnId)) {
      choices.push({ value: afterTurnId, label: t("conversation.fork.through", { turn: afterTurnId }) });
    }
    return choices;
  }, [timeline, afterTurnId, t]);
  if (!supported) return <div className="space-y-2 p-3">
    <Button onClick={onBack}><Icon name="collapsed" size="sm" className="rotate-180" />{t("conversation.agentPage.progress")}</Button>
    <p role="status">{t("conversation.fork.restricted")}</p>
  </div>;
  return <ForkForm hostId={hostId} sessionId={sessionId} afterTurnId={afterTurnId} history={history}
    sourceName={source?.displayName ?? undefined} sourceAccount={source?.profile ?? undefined} onBack={onBack} />;
}
