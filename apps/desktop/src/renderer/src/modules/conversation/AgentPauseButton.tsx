// The agent page header's 暂停 / 继续 (owner 2026-12-22: 「页头直接暂停/继续」): the agent menu's 暂停{{agent}} /
// 继续{{agent}} (lib/menus agentPauseItem, lib/agentPause) as one button, saying what it does on hover. Nothing on a host
// without agent-pause or for an archived agent; nothing either while a project pause holds the agent — 恢复项目「X」
// resumes every member and confirms in place, so it stays a row on the 管理 tab (and the menu) with what it does.
import { Icon } from "@cutex-desktop/ui-icons";
import { useI18n } from "../../i18n";
import { btn } from "../../components/Button";
import { agentPauseWords, pauseAgent, resumeAgent, useAgentPause, useAgentPauseSupported, useAgentPauseTiming } from "../../lib/agentPause";
import { useProjectPause } from "../../lib/projectPause";
import { sidebarOf, useApp } from "../../store";

export function AgentPauseButton({ hostId, sessionId }: { hostId: string; sessionId: string }) {
  const { t } = useI18n();
  const supported = useAgentPauseSupported(hostId);
  const live = useApp((s) => !!sidebarOf(s, hostId)?.active.some((r) => r.cutexSessionId === sessionId));
  const paused = useAgentPause(hostId, sessionId);
  const project = useProjectPause(hostId, sessionId);
  const words = agentPauseWords(useAgentPauseTiming(hostId, sessionId));
  if (!supported || !live || project) return null;
  const tip = paused ? t("agentPause.resumeHint") : t(words.hint);
  return (
    <button type="button" onClick={() => void (paused ? resumeAgent(hostId, sessionId) : pauseAgent(hostId, sessionId))} data-tip={tip}
      data-agent-page-pause={paused ? "paused" : "running"} className={`${btn({ size: "sm", variant: paused ? "primary" : "secondary" })} ml-auto shrink-0 gap-1`}>
      <Icon name={paused ? "play" : "paused"} size="sm" />
      <span className="whitespace-nowrap">{t(paused ? "agentPause.resume" : words.label)}</span>
    </button>
  );
}
