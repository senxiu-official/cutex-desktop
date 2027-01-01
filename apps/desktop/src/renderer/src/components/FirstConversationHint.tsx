import { useEffect, useMemo } from "react";
import { useI18n } from "../i18n";
import { confirmDialog } from "../lib/contextMenu";
import { folderPickBlockedOn, pickDirectory } from "../lib/remoteMode";
import { conversationProgress, ownerTurns, prepareFolder, suggestion } from "../lib/firstConversation";
import { dismissSuggestion, noteFirstReply, useStartState } from "../lib/startState";
import { currentWindow, inWindow } from "../lib/windowScope";
import type { TimelineState } from "../lib/timeline";
import { useApp } from "../store";

export async function chooseAgentFolder(host: string, t: ReturnType<typeof useI18n>["t"]) {
  const win = currentWindow();
  if (folderPickBlockedOn(host)) return;
  const path = await pickDirectory(undefined, host);
  if (!path || currentWindow() !== win) return;
  const trust = await confirmDialog(t("start.folder.trust", { path }), false,
    { ok: t("start.folder.continue"), cancel: t("settings.cancel") });
  if (!trust) return;
  inWindow(win, () => {
    useApp.getState().openPage("agent-config.newAgent", { host, folderChoice: prepareFolder(host, path) });
    dismissSuggestion("folder");
  });
}

interface Props {
  hostId: string;
  sessionId: string;
  timeline: TimelineState | null;
  timelineRev?: number;
  records?: Parameters<typeof ownerTurns>[0];
  cwd: string | null;
  draft: string;
  inProject: boolean;
  canCreate: boolean;
}

export function FirstConversationHint(props: Props) {
  const { agent, folderAgent } = useStartState();
  if (![agent, folderAgent].some((ref) => ref?.hostId === props.hostId && ref.sessionId === props.sessionId)) return null;
  return <Advice {...props} />;
}

function Advice({ hostId, sessionId, timeline, timelineRev, records, draft, cwd, inProject, canCreate }: Props) {
  const { t } = useI18n();
  const state = useStartState();
  const owners = useMemo(() => ownerTurns(records), [records]);
  const { latest, replies } = useMemo(() => conversationProgress(timeline, owners), [timeline, timelineRev, owners]);
  useEffect(() => {
    if (replies) noteFirstReply(hostId, sessionId);
  }, [replies, hostId, sessionId]);
  if (inProject || !canCreate) return null;
  const kind = suggestion(draft.trim() || latest, replies, !!cwd, state.folderDismissed, state.projectDismissed);
  if (!kind || (kind === "folder" && folderPickBlockedOn(hostId))) return null;
  const open = () => {
    if (kind === "folder") return void chooseAgentFolder(hostId, t);
    useApp.getState().openPage("projects.page", { project: "__new__", host: hostId, from: "start" });
    dismissSuggestion("project");
  };
  return (
    <div data-start-suggestion={kind} className="mb-1 flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-meta">
      <button type="button" className="min-w-0 flex-1 text-left text-accent hover:underline" onClick={open}>
        {t(kind === "folder" ? "start.folder.ask" : "start.project.suggest")}
      </button>
      <button type="button" className="shrink-0 text-muted hover:text-foreground" onClick={() => dismissSuggestion(kind)}>{t("common.close")}</button>
    </div>
  );
}
