// An agent's role in its project, for the agent page's 规则 › 项目角色 (owner 2026-12-31): what it is now, the 副主管 switch
// with the restart its tools wait for, and the way into the existing 更换主管 picker. The writes are the agent menu's own
// (lib/projectOperators, lib/projectRoles, lib/menus); what cannot be done now stays shown with why. Null: no section —
// not the owner's connection, an archived agent, a personal assistant, or an agent of no project.
import type { SessionResource } from "@cutex-desktop/protocol";
import { Icon } from "@cutex-desktop/ui-icons";
import { isOwnerFeatures } from "../../../shared/users";
import { translate, type MessageKey } from "../i18n";
import { featuresOf, sidebarOf, useApp } from "../store";
import type { MenuAction } from "./contextMenu";
import { operatorRestartItem } from "./menus";
import { operatorMenuItem } from "./operatorMenu";
import { paAgentOf } from "./paNames";
import { setProjectOperator } from "./projectOperators";
import { projectRoleEntries } from "./projectRoles";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export interface ProjectRoleView {
  role: "director" | "deputy" | "member";
  /** Null for the Director. `reason`: why it cannot be changed now. */
  deputy: { on: boolean; reason: string | null; set(on: boolean): Promise<void> } | null;
  /** The granted or revoked tools apply after a restart. */
  restartDue: boolean;
  /** That restart; null while the agent is not online. */
  restart: MenuAction | null;
  /** 更换主管… (the Director) or 设为主管… (a member): both open the project page's picker, which states the effects. */
  director: MenuAction;
}

export function projectRoleView(session: SessionResource, hostId: string, t: T): ProjectRoleView | null {
  const app = useApp.getState();
  const id = session.cutexSessionId;
  const sidebar = sidebarOf(app, hostId);
  const projects = sidebar?.projects?.projects;
  if (!sidebar || !projects || session.lifecycle === "retired" || !isOwnerFeatures(featuresOf(app, hostId)) || paAgentOf(hostId, id)) return null;
  // A Director's own row may not carry its project: the project names its Director.
  const project = projects.find((p) => p.project_id === sidebar.hostRows[id]?.projectId) ?? projects.find((p) => p.director_cutex_session_id === id);
  if (!project) return null;
  const projectId = project.project_id;
  const isDirector = project.director_cutex_session_id === id;
  const roster = sidebar.projectOperators?.[projectId];
  const on = roster?.includes(id) === true;
  const archived = !!project.lifecycle && project.lifecycle !== "active";

  const offered = projectRoleEntries(session, hostId, t).manage
    .find((e): e is MenuAction => !!e && e !== "separator" && (e.actionKey === "changeDirector" || e.actionKey === "setDirector"));
  const director: MenuAction = offered ?? {
    label: t(isDirector ? "projects.changeDirector" : "projects.roles.makeDirector"),
    icon: <Icon name="director" />,
    disabled: true,
    title: t(archived ? "conversation.agentPage.roleArchived" : "conversation.agentPage.roleNoChange"),
    onSelect: () => {},
  };
  const item = operatorMenuItem(hostId, id, t);
  const reason = archived ? t("conversation.agentPage.roleArchived")
    : !roster ? t("conversation.agentPage.roleNoDeputies")
      : item?.disabled ? item.title ?? null : null;
  const restart = operatorRestartItem(session, t, hostId);
  return {
    role: isDirector ? "director" : on ? "deputy" : "member",
    deputy: isDirector ? null : {
      on,
      reason,
      set: async (next) => {
        try {
          await setProjectOperator(hostId, projectId, id, next);
        } catch (e) {
          throw e instanceof Error && e.message === "operator_unavailable" ? new Error(translate("projects.operatorMenuUnavailable")) : e;
        }
      },
    },
    restartDue: sidebar.operatorRestartRequired?.includes(id) === true,
    restart: restart && { ...restart, label: t("conversation.agentPage.roleRestart") },
    director,
  };
}
