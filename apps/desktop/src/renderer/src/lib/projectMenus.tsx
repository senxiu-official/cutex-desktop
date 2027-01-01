// The sidebar project menu (project header, collapsed project row; DESIGN §4.12). Every item acts
// on the project's own host (multi-host P1) through paths the app already has: the 项目 page tabs,
// the new-agent page, the agent list's runtime mutation, turn marks (lib/turnUnread), sidebar prefs.
import { StarOff } from "lucide-react";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import { Icon } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import { featuresOf, hostApi, sidebarOf, useApp } from "../store";
import { promptDialog, type MenuEntry } from "./contextMenu";
import { folderPickBlockedOn, pickDirectory } from "./remoteMode";
import { projectRootErrorText, setProjectRoot } from "./projectRootAction";
import { getUiPrefs, hostListKeys, setProjectRemark, toggleStarred } from "./prefs";
import { REMARK_MAX } from "./projectRemarks";
import { errorDetail } from "./codeAndMessage";
import { uiFailureCode } from "./uiFailure";
import { hostKey } from "./hostKeys";
import { projectMuted, projectMuteSupported, toggleProjectMuted } from "./notificationLevelsStore";
import { buildSidebar, type AgentRow, type SidebarGroup } from "./sidebar";
import { requestProjectArchive } from "./projectArchive";
import { projectDeleteMenuEntry } from "./projectDelete";
import { openAgentList } from "./agentListDialog";
import { moveToSectionEntry } from "./sectionMenus";
import { viewMenuEntries } from "./sidebarViewActions";
import { sidebarMenuTail } from "./customizeMenu";
import { folderIdleScope, hostIdleScope, projectIdleScope, stopIdleAvailable, stopIdleMenuEntries, type StopIdleMenuScope } from "./stopIdle";
import { sectionOf } from "./sidebarSections";
import { markReadManyOn, turnMarksOn } from "./turnUnread";
import { runLimited, START_CONCURRENCY } from "./agentList";
import { captureHostAction } from "./hostSwitch";
import { OWNER_ROTATION_FEATURE } from "../../../shared/directorRotation";
import { OPTIONAL_DIRECTOR_FEATURE } from "./projectCreate";
import { rotationRunningOn } from "./rotationProbe";
import { projectTabsNow } from "./projectTabsView";
import { hasProjectComms, projectPageTabs, tabIcon, tabId, tabTitleKey } from "./projectPages";
import { projectAddonPagesNow } from "./projectAddonsView";
import { isOwnerFeatures } from "../../../shared/users";
import { projectMenuExtras } from "./projectMenuExtras";
import { pausedProjectOf } from "./projectPause";
import { projectResumeItem } from "./projectPauseMenu";
import { projectRunMenuItem } from "./projectRunMenu";
import { EntityIcon } from "../components/EntityIcon";
import { NewAgentIcon } from "../components/AgentIcons";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
const ICON = 14;

const copyText = (text: string) => void navigator.clipboard.writeText(text);

/** 下线空闲的… scopes from a project header: this project (or the independent agents), its folder if any, the host. */
function idleScopesFor(groupId: string, project: boolean, name: string, host: string): StopIdleMenuScope[] {
  const folder = sectionOf(getUiPrefs().sidebarSections, hostKey(host, groupId));
  const hostLabel = useApp.getState().hosts?.hosts.find((h) => h.id === host)?.label ?? host;
  return [projectIdleScope(host, project ? groupId : null, name), ...(folder ? [folderIdleScope(folder.name, folder.members)] : []), hostIdleScope(host, hostLabel)];
}

/** Online agents with nothing running (not the Director): what 停止空闲 stops. */
export function idleStoppable(group: Pick<SidebarGroup, "online">): AgentRow[] {
  return group.online.filter((r) => r.status === "idle" && !r.isDirector && !r.session.runtime.activeTurnId && r.session.runtime.status === "online");
}

/** The group's agents that carry a done / failed turn mark on `host` (全部标为已读). */
export function markedRows(group: Pick<SidebarGroup, "online" | "offline">, host: string): AgentRow[] {
  const marks = turnMarksOn(host);
  return [...group.online, ...group.offline].filter((r) => r.id in marks);
}

/**
 * 打开项目页 › its pages (project page v2, owner 2026-12-03): 概览 · 成员 · 委托 · 成果 · 服务 · 记忆 · 设置, then any
 * other module tab and `project.page` (v1.35) — the same list as the page's title bar (lib/projectPages).
 */
function projectPageSubmenu(projectId: string, host: string, t: T): MenuEntry[] {
  return projectPageTabs(projectTabsNow(host, projectId), projectAddonPagesNow(host), hasProjectComms(host, featuresOf(useApp.getState(), host))).map((x) => {
    const Glyph = tabIcon(x);
    return { label: t(tabTitleKey(x)), icon: Glyph ? <Glyph size={14} /> : undefined, onSelect: () => openProjectPage(projectId, host, { tab: tabId(x) }) };
  });
}

/** Opens the 项目 page of `projectId` on `host` (the focus host needs no param). */
function openProjectPage(projectId: string, host: string, params: Record<string, string> = {}): void {
  const app = useApp.getState();
  const focus = app.hosts?.active ?? "local";
  app.openPage("projects.page", { project: projectId, ...params, ...(host === focus ? {} : { host }) });
}

async function stopIdle(rows: AgentRow[], name: string, host: string, t: T): Promise<void> {
  const current = captureHostAction(host === (useApp.getState().hosts?.active ?? "local") ? undefined : host);
  const app = useApp.getState();
  const failed: string[] = [];
  await runLimited(rows, START_CONCURRENCY, async (row) => {
    if (!current()) return;
    try {
      // Same mutation as the agent menu's 停止运行时 / the agent list's bulk 停止.
      await app.sessionAction(row.id, "cutex/runtime/offline", { expectedRuntimeGeneration: row.session.runtime.runtimeGeneration }, host);
    } catch (e) {
      failed.push(`${row.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  if (current() && failed.length) app.notify(t("menu.stopIdleFailed", { project: name, count: failed.length, error: failed.join("; ") }));
}

async function renameProject(projectId: string, host: string, t: T): Promise<void> {
  const current = captureHostAction(host === (useApp.getState().hosts?.active ?? "local") ? undefined : host);
  const app = useApp.getState();
  const summary = sidebarOf(app, host)?.projects?.projects.find((p) => p.project_id === projectId);
  if (!summary) return;
  const next = (await promptDialog(t("menu.renameProject"), summary.presentation.display_name))?.trim();
  if (!next || next === summary.presentation.display_name || !current()) return;
  // The 项目 page's 基本信息 save (same expected revision, badge and colour kept).
  try {
    await hostApi(host).projectPresentation(
      projectId,
      { authorityEpoch: summary.authority_epoch, presentationRevision: summary.presentation.revision ?? 0 },
      { display_name: next, badge_label: summary.presentation.badge_label, color: summary.presentation.color },
    );
  } catch (error) {
    if (uiFailureCode(error) !== "project_presentation_revision_conflict") throw error;
    if (current()) await app.refreshHostSidebar(host);
    if (current()) app.notify(t("toolError.revision_conflict"), "error");
    return;
  }
  if (current()) await app.refreshHostSidebar(host);
}

/** 本机备注…: edit the device-local note of `projectId` on `host` (prefilled; empty clears it). */
export async function editProjectRemark(projectId: string, host: string, name: string, t: T): Promise<void> {
  const initial = getUiPrefs().projectRemarks[hostKey(host, projectId)] ?? "";
  const next = await promptDialog(t("remark.dialogTitle", { name }), initial, { placeholder: t("remark.placeholder"), maxLength: REMARK_MAX, hint: t("remark.hint", { max: REMARK_MAX }) });
  if (next !== null) setProjectRemark(host, projectId, next);
}

/** 清除主管: the 项目 page's clear_director, against the project's host with its current revision. */
export async function clearProjectDirector(projectId: string, host: string, t: T): Promise<void> {
  const current = captureHostAction(host === (useApp.getState().hosts?.active ?? "local") ? undefined : host);
  const app = useApp.getState();
  const summary = sidebarOf(app, host)?.projects?.projects.find((p) => p.project_id === projectId);
  if (!summary?.director_cutex_session_id) return;
  try {
    await hostApi(host).projectMutation(projectId, { authorityEpoch: summary.authority_epoch, projectRevision: summary.project_revision ?? 0 }, { kind: "clear_director" });
  } catch (e) {
    if (current()) app.notify(t("projects.clearDirectorFailed", { error: e instanceof Error ? e.message : String(e) }));
    return;
  }
  if (current()) await app.refreshHostSidebar(host);
}

/** 选择目录… of a project without a 项目目录: the host's picker sets it at once; no picker → the settings row. */
async function chooseRootFromMenu(host: string, summary: ProjectSummary, t: T): Promise<void> {
  if (folderPickBlockedOn(host)) return openProjectPage(summary.project_id, host, { tab: "settings" });
  const dir = await pickDirectory(undefined, host);
  if (!dir) return;
  try {
    await setProjectRoot(host, summary, dir);
  } catch (e) {
    throw new Error(projectRootErrorText(e, t));
  }
}

function report(error: unknown): void {
  useApp.getState().notify(errorDetail(error));
}

export function projectPageMenu(hostId: string, projectId: string, t: T): MenuEntry[] {
  const snapshot = sidebarOf(useApp.getState(), hostId);
  const summary = snapshot?.projects?.projects.find((item) => item.project_id === projectId);
  if (!snapshot || !summary || summary.lifecycle === "archived") return [];
  const look = summary.presentation;
  const group = buildSidebar(snapshot, { hostId }).groups.find((item) => item.kind === "project" && item.id === projectId);
  return projectMenu(group ?? {
    kind: "project", hostId, id: projectId, name: look.display_name || projectId,
    badge: look.badge_label, color: look.color, online: [], offline: [],
  }, summary.workspace_root ?? null, false, null, t);
}

/**
 * The project menu. `group`: the sidebar group (a project or 独立智能体), on its own host; `collapsed`
 * / `toggle`: the header's fold (null on a collapsed one-row project).
 */
export function projectMenu(group: SidebarGroup, workspaceRoot: string | null, collapsed: boolean, toggle: (() => void) | null, t: T): MenuEntry[] {
  const app = useApp.getState();
  const focus = app.hosts?.active ?? "local";
  const host = group.hostId ?? focus;
  const isCurrent = captureHostAction(host);
  const project = group.kind === "project";
  const name = project ? group.name : t("sidebar.independent");
  const starred = hostListKeys("starredProjects", [host]).includes(hostKey(host, group.id));
  const muted = projectMuted(group.id);
  const sidebar = sidebarOf(app, host);
  const summary = project ? sidebar?.projects?.projects.find((p) => p.project_id === group.id) : undefined;
  const directorId = summary?.director_cutex_session_id ?? null;
  const director = directorId ? sidebar?.active.find((s) => s.cutexSessionId === directorId && s.lifecycle !== "retired") : undefined;
  const marked = markedRows(group, host);
  const idle = idleStoppable(group);
  const features = featuresOf(app, host);
  // The rotation store follows the focus host only.
  const rotating = !!director && host === focus && rotationRunningOn(host, group.id);
  // users: a non-owner connection may only look (no new agents, bulk stop, rename, Director changes).
  const owner = isOwnerFeatures(features);
  // 恢复项目 while the project is paused (its members carry the pause; lib/projectPause), first: it is why nobody works.
  const paused = project ? pausedProjectOf(app, host, group.id) : null;
  const allAgents = { label: t("menu.allAgents"), icon: <Icon name="members" />, onSelect: () => openAgentList(group.id, "online", host) };
  const directorItems: MenuEntry[] = [
    owner && summary && (director ? features.has(OWNER_ROTATION_FEATURE) : !directorId && features.has(OPTIONAL_DIRECTOR_FEATURE)) && {
      label: t(director ? "projects.changeDirector" : "projects.pickDirector"),
      icon: <Icon name="director" />,
      disabled: rotating,
      title: rotating ? t("projects.directorRotating") : undefined,
      onSelect: () => openProjectPage(group.id, host, { tab: "members", pick: "director" }),
    },
    owner && director && features.has(OPTIONAL_DIRECTOR_FEATURE) && {
      label: t("projects.clearDirector"),
      isCurrent,
      icon: <Icon name="clearDirector" />,
      danger: true,
      disabled: rotating,
      title: rotating ? t("projects.clearDirectorRotating") : undefined,
      info: t("projects.clearDirectorInfo", { project: name }),
      armed: t("projects.clearDirectorArmed", { name: director.displayName }),
      onSelect: () => void clearProjectDirector(group.id, host, t),
    },
  ];
  // Design 031: cutex decides who is idle (stop-idle-agents); older cutex keeps the desktop's own list.
  const idleEntries: MenuEntry[] = stopIdleAvailable(host)
    ? stopIdleMenuEntries(idleScopesFor(group.id, project, name, host), t, <Icon name="power" />)
    : [
        owner && idle.length > 0 && {
          label: t("menu.stopIdle", { count: idle.length }),
          icon: <Icon name="power" />,
          confirm: t("menu.stopIdleConfirm", { project: name, count: idle.length }),
          isCurrent,
          onSelect: () => void stopIdle(idle, name, host, t).catch(report),
        },
      ];
  const run = projectRunMenuItem({ group, hostId: host, name, paused, rotating, idle: idleEntries, t });
  const deletion = owner && summary && projectDeleteMenuEntry({ hostId: host, projectId: group.id, name, badge: summary.presentation.badge_label || name.slice(0, 1), color: summary.presentation.color });
  return [
    paused && projectResumeItem(host, paused, t),
    paused && "separator",
    // ── open ──
    project && {
      label: t("menu.openProjectPage"),
      icon: <Icon name="project" />,
      onSelect: () => {},
      submenu: [...projectPageSubmenu(group.id, host, t), "separator", allAgents],
    },
    director && { label: t("menu.openDirector", { name: director.displayName }), icon: <EntityIcon entity={{ kind: "agent", id: director.cutexSessionId, name: director.displayName }} />, onSelect: () => void app.select(director.cutexSessionId, host) },
    !project && allAgents,
    owner && {
      label: t(project ? "menu.newAgentHere" : "menu.newIndependentAgent"),
      icon: <Icon name="add" />,
      onSelect: () => app.openPage("agent-config.newAgent", project ? { project: group.id, host } : { host }),
    },
    owner && summary && { label: `${t("projects.addMember")}…`, icon: <NewAgentIcon size={ICON} />, onSelect: () => openProjectPage(group.id, host, { tab: "members", pick: "add" }) },
    "separator",
    { label: starred ? t("menu.unstar") : t("menu.star"), info: starred ? undefined : t("menu.starHint"), icon: starred ? <StarOff size={ICON} /> : <Icon name="star" />, onSelect: () => toggleStarred(group.id, host) },
    project && moveToSectionEntry(hostKey(host, group.id), t),
    ...(project ? viewMenuEntries(hostKey(host, group.id), t) : []),
    host === focus && projectMuteSupported() && { label: muted ? t("menu.unmuteProject") : t("menu.muteProject"), icon: muted ? <Icon name="notification" /> : <Icon name="muted" />, onSelect: () => toggleProjectMuted(group.id) },
    ...(project ? projectMenuExtras({ hostId: host, projectId: group.id, name }) : []),
    "separator",
    // ── bulk ──
    marked.length > 0 && { label: t("menu.markProjectRead", { count: marked.length }), icon: <Icon name="markRead" />, onSelect: () => markReadManyOn(host, marked.map((r) => r.id)) },
    // 运行 › (owner 2026-12-26): the project's pause / resume with 下线空闲的… inside; without run control, 下线 as before.
    ...(run ? [run] : idleEntries),
    directorItems.some(Boolean) && { label: t("sidebar.director"), icon: <Icon name="director" />, onSelect: () => {}, submenu: directorItems },
    "separator",
    project && {
      label: t("menu.editProject"), icon: <Icon name="edit" />, onSelect: () => {},
      submenu: [
        owner && summary && !summary.workspace_root && !workspaceRoot && {
          label: t("menu.chooseProjectRoot"), icon: <Icon name="folderOpen" />, info: t("projects.rootPrompt.why"),
          onSelect: () => void chooseRootFromMenu(host, summary, t).catch(report),
        },
        owner && summary && { label: t("menu.renameProject"), icon: <Icon name="edit" />, onSelect: () => void renameProject(group.id, host, t).catch(report) },
        { label: t("remark.menu"), icon: <Icon name="note" />, info: t("remark.tooltip"), onSelect: () => void editProjectRemark(group.id, host, name, t) },
      ],
    },
    project && {
      label: t("menu.copy"),
      icon: <Icon name="copy" />,
      onSelect: () => {},
      submenu: [
        { label: t("menu.copyName"), icon: <Icon name="copyName" />, onSelect: () => copyText(name) },
        workspaceRoot && { label: t("menu.copyRoot"), icon: <Icon name="copy" />, onSelect: () => copyText(workspaceRoot) },
        { label: t("menu.copyId"), icon: <Icon name="copyId" />, onSelect: () => copyText(group.id) },
      ],
    },
    !project && workspaceRoot && { label: t("menu.copyRoot"), icon: <Icon name="copy" />, onSelect: () => copyText(workspaceRoot) },
    "separator",
    {
      label: t("settings.panel.sidebar"), icon: <Icon name="options" />, onSelect: () => {},
      submenu: [
        toggle && { label: collapsed ? t("menu.expand") : t("menu.collapse"), icon: collapsed ? <Icon name="expandAll" /> : <Icon name="collapseAll" />, onSelect: toggle },
        ...sidebarMenuTail(t),
      ],
    },
    "separator",
    owner && summary && {
      label: `${t("projects.archive")}…`, icon: <Icon name="archive" />, danger: true,
      isCurrent,
      onSelect: () => requestProjectArchive(host, summary, t, isCurrent).catch(report),
    },
    // 永久删除… right after 归档项目… (owner 2026-12-26), as the agent menu puts 永久删除 after 归档; its dialog confirms.
    deletion,
  ];
}
