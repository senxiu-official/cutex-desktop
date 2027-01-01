// An agent shown as who wrote something (owner 2026-12-21, 要处理: the memo's author line had no way to that agent's
// page): its avatar and current name as one control that opens its 「{{agent}}页」 (lib/agentPage), the conversation's
// own agent too (its page opens beside the conversation). Right-click: 打开{{agent}}页 · 打开对话 (not for the open
// conversation's own agent, docs/GLOSSARY 智能体链接). Resolved by session ID on its host (lib/agentLink); an archived
// one opens (its tooltip says so); one not in the lists keeps its letter tile and name, no link.
import type { MouseEvent } from "react";
import { ICONS } from "@cutex-desktop/ui-icons";
import { useApp } from "../store";
import { useI18n } from "../i18n";
import { agentIndex } from "../lib/agentLook";
import { resolveAgentRefCached } from "../lib/agentLink";
import { openAgentConversation, openAgentPage } from "../lib/agentPage";
import { contextMenu, type MenuEntry } from "../lib/contextMenu";
import { useConvSession } from "../lib/conversationScope";
import { Avatar } from "./Avatar";

export function AgentPageLink({ id, name, hostId, size = 16 }: { id: string; name?: string | null; hostId: string; size?: number }) {
  const { t } = useI18n();
  const self = useConvSession();
  const entry = useApp((s) => resolveAgentRefCached(agentIndex(s), { id, hostId }));
  const shown = entry?.session.displayName || entry?.session.formalAgentName || name || id;
  const face = <Avatar name={shown} seed={entry?.session.cutexSessionId ?? id} avatar={entry?.session.avatar} avatarMode={entry?.session.avatarMode} size={size} />;
  if (!entry) {
    return (
      <span data-agent-page-link="unknown" className="flex min-w-0 items-center gap-1" data-tip={[shown, t("mention.agentUnknown")].join("\n")}>
        {face}
        <span className="min-w-0 truncate text-muted">{shown}</span>
      </span>
    );
  }
  const sessionId = entry.session.cutexSessionId;
  const archived = entry.session.lifecycle === "retired";
  const open = () => void openAgentPage(entry.hostId, sessionId);
  const menu = (): MenuEntry[] => [
    { label: t("agentPage.open"), icon: <ICONS.agentView size={14} />, onSelect: open },
    sessionId !== self && { label: t("agentPage.openConversation"), icon: <ICONS.message size={14} />, onSelect: () => void openAgentConversation(entry.hostId, sessionId) },
  ];
  const stop = (e: MouseEvent) => e.stopPropagation();
  return (
    <button
      type="button"
      data-agent-page-link={sessionId}
      data-agent-page-link-host={entry.hostId}
      aria-label={t("agentPage.openFor", { name: shown })}
      data-tip={[shown, archived && t("mention.agentArchived"), t("agentPage.open")].filter(Boolean).join("\n")}
      onPointerDown={stop}
      onClick={(e) => { e.stopPropagation(); open(); }}
      onContextMenu={(e) => { e.stopPropagation(); contextMenu(menu)(e); }}
      className={`flex min-w-0 items-center gap-1 rounded-sm text-left decoration-1 underline-offset-2 hover:underline focus-visible:underline ${archived ? "text-subtle" : "text-muted hover:text-foreground"}`}
    >
      {face}
      <span className="min-w-0 truncate">{shown}</span>
    </button>
  );
}
