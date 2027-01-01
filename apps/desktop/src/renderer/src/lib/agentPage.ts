// 「{{agent}}页」 of a named agent (owner 2026-12-21: 「要处理这里没有跳转到 agent 页面的选项」): its conversation opens
// (the page follows the selected agent; already open: nothing moves), then the page opens in its Shelf — as the agent
// menu's 打开文件面板 does with the file tree.
// An agent on a host outside the current device scope is not opened (openAgent would widen the scope to 所有设备,
// lib/scopedAgentOpen): the owner is told instead, as a memo's 回到原处 / 打开对话 do (review 3941280f1 P2-1).
import { translate } from "../i18n";
import { useApp } from "../store";
import { agentPageKey, setAgentPageTab, type AgentPageTab } from "./agentPageState";
import { inViewScope } from "./scopedAgentOpen";
import { openSide } from "./sideOpen";
import { AGENT_PAGE_COMPONENT } from "./sideKinds";

function outOfScope(hostId: string): void {
  const host = useApp.getState().hosts?.hosts.find((h) => h.id === hostId)?.label ?? hostId;
  useApp.getState().notify(translate("agentPage.outOfScope", { host }), "info");
}

/** Its conversation, in scope only; false (and the owner told) when its host is outside the shown devices. */
export async function openAgentConversation(hostId: string, sessionId: string): Promise<boolean> {
  if (!inViewScope(hostId)) return (outOfScope(hostId), false);
  await useApp.getState().openAgent(sessionId, hostId);
  return true;
}

/** `tab`: the page opens on it (else on the tab it last showed). */
export async function openAgentPage(hostId: string, sessionId: string, tab?: AgentPageTab): Promise<void> {
  if (!(await openAgentConversation(hostId, sessionId))) return;
  if (tab) setAgentPageTab(agentPageKey(hostId, sessionId), tab);
  openSide(AGENT_PAGE_COMPONENT, {}, { focus: true, reveal: true });
}
