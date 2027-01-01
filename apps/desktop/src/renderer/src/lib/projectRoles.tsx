// An agent's place in its project, in its own menu (owner 2026-12-26, menu audit §4.1 / §4.3): the sidebar row, the
// conversation header, the tray and the 项目 page's member list share this one builder.
//
// Listed directly, no submenu (owner 2026-12-26: 「在项目「X」中 ›」 read like a status line, not like actions). The
// management group: 更换主管… for the Director (the project page's picker: 从成员里选 or 新建继任者); for a member
// 设为主管… (the same picker, this member already chosen; an operator is told to give that up first) and 设为 / 取消副主管
// (lib/operatorMenu). The danger group, beside 归档 and 永久删除: 移出项目 (click twice; the agent itself stays; greyed
// with why for the Director). Each row's ⓘ names the project. Only the owner's connection, never for a personal
// assistant, an archived agent or an archived project.
import { Icon } from "@cutex-desktop/ui-icons";
import type { SessionResource } from "@cutex-desktop/protocol";
import type { MessageKey } from "../i18n";
import { translate } from "../i18n";
import { featuresOf, hostApi, sidebarOf, useApp } from "../store";
import type { MenuAction, MenuEntry } from "./contextMenu";
import { isOwnerFeatures } from "../../../shared/users";
import { OWNER_ROTATION_FEATURE } from "../../../shared/directorRotation";
import { OPTIONAL_DIRECTOR_FEATURE } from "./projectCreate";
import { rotationRunningOn } from "./rotationProbe";
import { operatorMenuItem } from "./operatorMenu";
import { focusHostId } from "./hostKeys";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** The rows for the agent menu's management group and for its danger group (with 归档 / 永久删除). */
export interface ProjectRoleGroups {
  manage: MenuEntry[];
  danger: MenuEntry[];
}

const NONE: ProjectRoleGroups = { manage: [], danger: [] };

function openPicker(hostId: string, projectId: string, successor: string | null): void {
  const app = useApp.getState();
  app.openPage("projects.page", { project: projectId, tab: "members", pick: "director", ...(successor ? { successor } : {}), ...(hostId === focusHostId() ? {} : { host: hostId }) });
}

/** 移出项目 from a menu: the project page's detach_member against the project's current revision. */
export async function detachFromMenu(hostId: string, projectId: string, sessionId: string): Promise<void> {
  const app = useApp.getState();
  const project = sidebarOf(app, hostId)?.projects?.projects?.find((p) => p.project_id === projectId);
  if (!project) return;
  try {
    await hostApi(hostId).projectMutation(projectId, { authorityEpoch: project.authority_epoch, projectRevision: project.project_revision ?? 0 }, { kind: "detach_member", cutex_session_id: sessionId });
  } catch (e) {
    app.notify(translate("projects.roles.detachFailed", { error: e instanceof Error ? e.message : String(e) }), "error");
  }
  await app.refreshHostSidebar(hostId).catch(() => {});
}

export function projectRoleEntries(session: SessionResource, hostId: string, t: T): ProjectRoleGroups {
  const app = useApp.getState();
  const features = featuresOf(app, hostId);
  const id = session.cutexSessionId;
  const sidebar = sidebarOf(app, hostId);
  // A Director's own row may not carry its project: the project names its Director.
  const projectId = sidebar?.hostRows[id]?.projectId ?? sidebar?.projects?.projects?.find((p) => p.director_cutex_session_id === id)?.project_id;
  const project = projectId ? sidebar?.projects?.projects?.find((p) => p.project_id === projectId) : undefined;
  if (!isOwnerFeatures(features) || session.lifecycle === "retired" || !projectId || !project || (project.lifecycle && project.lifecycle !== "active")) return NONE;
  const name = project.presentation?.display_name || projectId;
  const directorId = project.director_cutex_session_id ?? null;
  const rotating = !!directorId && hostId === focusHostId() && rotationRunningOn(hostId, projectId);
  if (directorId === id) {
    return {
      manage: features.has(OWNER_ROTATION_FEATURE) ? [{
        actionKey: "changeDirector",
        label: t("projects.changeDirector"),
        icon: <Icon name="director" />,
        disabled: rotating,
        title: rotating ? t("projects.directorRotating") : undefined,
        info: t("projects.roles.changeDirectorInfo", { project: name }),
        onSelect: () => openPicker(hostId, projectId, null),
      }] : [],
      danger: [{
        actionKey: "detachMember",
        label: t("projects.detach"),
        icon: <Icon name="detach" />,
        disabled: true,
        title: t("projects.detachDirectorBlocked", { project: name }),
        onSelect: () => {},
      }],
    };
  }
  const canMake = directorId ? features.has(OWNER_ROTATION_FEATURE) : features.has(OPTIONAL_DIRECTOR_FEATURE);
  const operator = sidebar?.projectOperators?.[projectId]?.includes(id) === true;
  const blocked = operator ? t("projects.roles.operatorFirst") : rotating ? t("projects.directorRotating") : null;
  const operatorItem = operatorMenuItem(hostId, id, t);
  return {
    manage: [
      canMake && {
        actionKey: "setDirector",
        label: t("projects.roles.makeDirector"),
        icon: <Icon name="director" />,
        disabled: !!blocked,
        title: blocked ?? undefined,
        info: t(directorId ? "projects.roles.makeDirectorInfo" : "projects.roles.makeFirstDirectorInfo", { project: name }),
        onSelect: () => openPicker(hostId, projectId, id),
      },
      operatorItem && {
        ...operatorItem,
        actionKey: "setOperator",
        info: t(operator ? "projects.roles.revokeOperatorInfo" : "projects.roles.setOperatorInfo", { project: name }),
      },
    ],
    danger: [{
      actionKey: "detachMember",
      label: t("projects.detach"),
      icon: <Icon name="detach" />,
      danger: true,
      info: t("projects.roles.detachInfo", { project: name }),
      armed: t("projects.detachArmed", { name: session.displayName }),
      onSelect: () => void detachFromMenu(hostId, projectId, id),
    }],
  };
}

/**
 * The 项目 page's member list: its own row for an actionKey the agent menu also has (更换主管…, 设为主管…, 设为副主管,
 * 移出项目) takes that row's place, so it stays in its group (移出项目 beside 归档) and keeps the ⓘ naming the project.
 * The page's other danger rows (清除主管) go just before 移出项目, in the danger group (Director 2026-12-26); any
 * remaining page rows go on top.
 */
export function withPageRows(own: MenuEntry[], agent: MenuEntry[]): MenuEntry[] {
  const byKey = new Map(own.flatMap((entry) => (entry && entry !== "separator" && entry.actionKey ? [[entry.actionKey, entry] as const] : [])));
  const used = new Set<string>();
  const merged = agent.map((entry): MenuEntry => {
    if (!entry || entry === "separator" || !entry.actionKey) return entry;
    const page = byKey.get(entry.actionKey);
    if (!page) return entry;
    used.add(entry.actionKey);
    return { ...page, info: page.info ?? entry.info } satisfies MenuAction;
  });
  const rest = own.filter((entry) => !entry || entry === "separator" || !entry.actionKey || !used.has(entry.actionKey));
  const detachAt = merged.findIndex((entry) => !!entry && entry !== "separator" && entry.actionKey === "detachMember");
  const danger = detachAt < 0 ? [] : rest.filter((entry): entry is MenuAction => !!entry && entry !== "separator" && entry.danger === true);
  const withDanger = danger.length ? [...merged.slice(0, detachAt), ...danger, ...merged.slice(detachAt)] : merged;
  const top = rest.filter((entry) => !(danger as MenuEntry[]).includes(entry));
  return top.some((entry) => entry && entry !== "separator") ? [...top, "separator", ...withDanger] : withDanger;
}
