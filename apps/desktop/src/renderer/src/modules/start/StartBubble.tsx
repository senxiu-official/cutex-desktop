// A single first-reply suggestion. The full list belongs to Help, even on an older installation.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { replayGuide } from "../../lib/guides";
import { useApp } from "../../store";
import { dismissTryNext, markTryNextDone, tryNextFor, useStartState } from "./state";

export function StartBubble() {
  const { t } = useI18n();
  const state = useStartState();
  const hostId = useApp((s) => s.hosts?.active ?? "local");
  const agent = useApp((s) => state.replied && s.daemon.kind === "connected"
    ? s.sidebar?.active.find((row) => row.cutexSessionId === state.agent?.sessionId) : null);
  if (!agent || !tryNextFor(state, hostId, agent.cutexSessionId) || state.done.includes("side")) return null;
  const showShelf = () => {
    dismissTryNext();
    markTryNextDone("side");
    replayGuide("panel.shelf");
  };
  return (
    <aside data-start-bubble="" className="mx-2 my-1 flex items-center gap-1 rounded-lg border border-border bg-surface p-1 text-meta">
      <button type="button" onClick={showShelf} className="min-w-0 flex-1 rounded px-2 py-1 text-left hover:bg-hover">
        <span className="block text-subtle">{t("start.next.title")}</span>
        <span className="block font-medium text-accent">{t("start.next.side.title")}</span>
      </button>
      <button type="button" onClick={dismissTryNext} title={t("start.next.dismiss")} aria-label={t("start.next.dismiss")}
        className="shrink-0 rounded p-1.5 text-subtle hover:bg-hover hover:text-foreground"><Icon name="close" /></button>
    </aside>
  );
}
