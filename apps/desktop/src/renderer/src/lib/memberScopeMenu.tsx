// 设置职责… / 编辑职责… in an agent's own menus (sidebar row, conversation header, members list), beside 编辑信息…:
// only for the owner, on a host that keeps 职责 (cutex project-member-scope-v1), for a live member of an active local
// project (cutex refuses archived projects, departed members and remote sessions).
import { Icon } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import { sidebarOf, useApp } from "../store";
import type { MenuAction } from "./contextMenu";
import { editMemberScope, ensureMemberScopes, memberScopeOf, memberScopesOn } from "./memberScopes";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function memberScopeMenuItem(hostId: string, sessionId: string, name: string, t: T): MenuAction | null {
  if (!memberScopesOn(hostId)) return null;
  const sidebar = sidebarOf(useApp.getState(), hostId);
  const projectId = sidebar?.hostRows?.[sessionId]?.projectId;
  const project = projectId ? sidebar?.projects?.projects.find((p) => p.project_id === projectId) : undefined;
  if (!projectId || !project || (project.lifecycle && project.lifecycle !== "active")) return null;
  if (!sidebar?.active.some((s) => s.cutexSessionId === sessionId && s.lifecycle !== "retired")) return null;
  ensureMemberScopes(hostId);
  const has = !!memberScopeOf(hostId, projectId, sessionId);
  return {
    label: t((has ? "memberScope.menuEdit" : "memberScope.menuSet") as MessageKey),
    icon: <Icon name="task" size="sm" />,
    onSelect: () => editMemberScope(hostId, projectId, sessionId, name),
  };
}
