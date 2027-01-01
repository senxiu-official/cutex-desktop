// Beyond one message's grant (owner 2026-12-15: an agent of another project, shared 可查看 once, could not be raised to
// 发消息 later, and the long-term setting was not found). Two ways out of the @ menu and the grants list:
// - 长期允许: the recipient's project may see and message an agent outside it for good — 项目页 › 协作 › 可见的外部
//   智能体 (cutex agent-external-grants, `security.externalAgents`). Same host only (the list is per host); opened on that
//   page, where the owner confirms it (a security change is never made silently from a menu).
// - 改权限 from 共享的访问: open the recipient's conversation with the agent mentioned again and its menu open; the
//   owner picks the new level and sends (a grant only widens by a send; lowering is a revoke, cutex has no update).
import { useEffect, useMemo, useState } from "react";
import { agentMentionMarkdown, draftKeyOf, grantResourceKey, type GrantAgent, type GrantResource } from "@cutex-desktop/cutex-client/mentions";
import { sidebarOf, useApp } from "../store";
import { hostApi } from "./hostLists";
import { insertComposerDraft } from "./composerDrafts";
import { addChip } from "./mentionGrantStore";
import { requestGrantMenu } from "./mentionGrantMenu";
import { openAgentInScope } from "./scopedAgentOpen";
import { closeSettingsShelf } from "./settingsShelf";
import { hostDaemon } from "./hostScope";
import { mentionTargetHost } from "./mentionIdentity";

type Sidebar = ReturnType<typeof sidebarOf>;

export interface LongTermTarget { hostId: string; projectId: string; projectName: string; agentId: string }

/**
 * The 可见的外部智能体 entry a chip offers: an agent on the recipient's host, outside the recipient's project (the
 * recipient in one). Null otherwise (an artifact, another host, the same project, a recipient in no project).
 */
export function longTermTarget(sidebar: Sidebar, recipient: GrantAgent, resource: GrantResource): LongTermTarget | null {
  if (resource.kind !== "agent" || resource.agent.hostId !== recipient.hostId) return null;
  const projectId = sidebar?.hostRows[recipient.sessionId]?.projectId ?? null;
  if (!projectId || sidebar?.hostRows[resource.agent.sessionId]?.projectId === projectId) return null;
  const projectName = sidebar?.projects?.projects.find((p) => p.project_id === projectId)?.presentation.display_name ?? projectId;
  return { hostId: recipient.hostId, projectId, projectName, agentId: resource.agent.sessionId };
}

/** longTermTarget over the recipient host's sidebar (selected as is: a fresh object from a selector would loop). */
export function useLongTermTarget(recipient: GrantAgent, resource: GrantResource): LongTermTarget | null {
  const sidebar = useApp(s => sidebarOf(s, recipient.hostId));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the recipient by its ids
  return useMemo(() => longTermTarget(sidebar, recipient, resource), [sidebar, recipient.hostId, recipient.sessionId, resource]);
}

/** Whether the host already lists it (read once when the menu opens); null while unknown. */
export function useLongTermListed(target: LongTermTarget | null): boolean | null {
  const [listed, setListed] = useState<{ key: string; on: boolean } | null>(null);
  const key = target ? `${target.hostId}\n${target.projectId}\n${target.agentId}` : "";
  useEffect(() => {
    if (!target) return;
    let alive = true;
    hostApi(target.hostId).getSettings().then((s) => {
      const grants = s.agentSecurity?.externalAgents ?? [];
      if (alive) setListed({ key, on: grants.some((g) => g.project === target.projectId && g.agent === target.agentId) });
    }, () => {});
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- key names the target
  return listed?.key === key ? listed.on : null;
}

/** 项目页 › 协作 of the recipient's project, where 可见的外部智能体 is added (with the owner's confirmation). */
export function openLongTerm(target: LongTermTarget): void {
  const s = useApp.getState();
  closeSettingsShelf();
  s.openPage("projects.page", { project: target.projectId, tab: "settings", focus: "collab", ...(target.hostId === (s.hosts?.active ?? "local") ? {} : { host: target.hostId }) });
}

/**
 * 改权限: the recipient's conversation, `name` mentioned again at the end of its draft, the chip checked and its menu
 * opened once its badge is on screen. False: the recipient is outside the device scope (nothing opened).
 */
export function changeGrantInConversation(recipient: GrantAgent, resource: GrantResource & { kind: "agent" }, name: string): boolean {
  const state = useApp.getState();
  const remote = resource.agent.hostId !== recipient.hostId;
  const linkHost = remote ? state.hosts?.hosts.find((h) => h.id === resource.agent.hostId)?.label ?? null : null;
  const daemon = remote ? hostDaemon(state, resource.agent.hostId) : null;
  const instanceId = daemon?.kind === "connected" ? daemon.instanceId : null;
  if (remote && (!linkHost || mentionTargetHost(state, recipient.hostId, resource.agent.sessionId, linkHost, instanceId) !== resource.agent.hostId)) return false;
  let mention: string;
  try { mention = agentMentionMarkdown(name, resource.agent.sessionId, linkHost, instanceId); } catch { return false; }
  if (!openAgentInScope(recipient.sessionId, recipient.hostId)) return false;
  closeSettingsShelf();
  const draft = draftKeyOf(recipient.hostId, recipient.sessionId);
  insertComposerDraft(recipient.hostId, recipient.sessionId, `${mention} `, "append");
  addChip(draft, recipient, resource, name);
  requestGrantMenu(draft, grantResourceKey(resource));
  return true;
}
