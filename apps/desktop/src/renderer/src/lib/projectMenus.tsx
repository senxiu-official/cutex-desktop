// The sidebar project menu (project header, collapsed project row; DESIGN §4.12). Every item acts
// on the project's own host (multi-host P1) through paths the app already has: the 项目 page tabs,
// the new-agent page, the agent list's runtime mutation, turn marks (lib/turnUnread), sidebar prefs.
import {
  ArrowRightLeft,
  Bell,
  BellOff,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardCopy,
  Copy,
  Crown,
  FolderKanban,
  Hash,
  MailCheck,
  Pencil,
  Plus,
  Power,
  Star,
  StarOff,
  StickyNote,
  Type,
  Users,
  UserX,
} from "lucide-react";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import { Icon } from "@cutex-desktop/ui-icons";
import type { MessageKey } from "../i18n";
import { featuresOf, hostApi, sidebarOf, useApp } from "../store";
import { promptDialog, type MenuEntry } from "./contextMenu";
import { folderPickBlockedOn, pickDirectory } from "./remoteMode";
import { projectRootErrorText, setProjectRoot } from "./projectRootAction";
import { getUiPrefs, hostListKeys, setProjectRemark, toggleStarred } from "./prefs";
import { REMARK_MAX } from "./projectRemarks";
import { hostKey } from "./hostKeys";
import { projectMuted, projectMuteSupported, toggleProjectMuted } from "./notificationLevelsStore";
import type { AgentRow, SidebarGroup } from "./sidebar";
import { openAgentList } from "./agentListDialog";
import { moveToSectionEntry } from "./sectionMenus";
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
import { projectPageTabs, tabIcon, tabId, tabTitleKey } from "./projectPages";
import { projectAddonPagesNow } from "./projectAddonsView";
import { isOwnerFeatures } from "../../../shared/users";
import { projectMenuExtras } from "./projectMenuExtras";
import { pausedProjectOf } from "./projectPause";
import { projectResumeItem } from "./projectPauseMenu";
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
  return projectPageTabs(projectTabsNow(host, projectId), projectAddonPagesNow(host)).map((x) => {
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
  await hostApi(host).projectPresentation(
    projectId,
    { authorityEpoch: summary.authority_epoch, presentationRevision: summary.presentation.revision ?? 0 },
    { display_name: next, badge_label: summary.presentation.badge_label, color: summary.presentation.color },
  );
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
  useApp.getState().notify(error instanceof Error ? error.message : String(error));
}

/**
 * The project menu. `group`: the sidebar group (a project or 独立智能体), on its own host; `collapsed`
 * / `toggle`: the header's fold (null on a collapsed one-row project). Grouped: open · create ·
 * bulk · display (device-local prefs) · copy · Director.
 */
export function projectMenu(group: SidebarGroup, workspaceRoot: string | null, collapsed: boolean, toggle: (() => void) | null, t: T): MenuEntry[] {
  const app = useApp.getState();
  const focus = app.hosts?.active ?? "local";
  const host = group.hostId ?? focus;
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
  return [
    paused && projectResumeItem(host, paused, t),
    paused && "separator",
    // ── open ──
    project && {
      label: t("menu.openProjectPage"),
      icon: <FolderKanban size={ICON} />,
      onSelect: () => {},
      submenu: projectPageSubmenu(group.id, host, t),
    },
    director && { label: t("menu.openDirector", { name: director.displayName }), icon: <EntityIcon entity={{ kind: "agent", id: director.cutexSessionId, name: director.displayName }} />, onSelect: () => void app.select(director.cutexSessionId, host) },
    { label: t("menu.allAgents"), icon: <Users size={ICON} />, onSelect: () => openAgentList(group.id, "online", host) },
    owner && {
      label: t(project ? "menu.newAgentHere" : "menu.newIndependentAgent"),
      icon: <Plus size={ICON} />,
      onSelect: () => app.openPage("agent-config.newAgent", project ? { project: group.id, host } : { host }),
    },
    // Modules' rows for the project (lib/projectMenuExtras, e.g. 钉到托盘).
    ...(project ? projectMenuExtras({ hostId: host, projectId: group.id, name }) : []),
    "separator",
    // ── bulk ──
    marked.length > 0 && { label: t("menu.markProjectRead", { count: marked.length }), icon: <MailCheck size={ICON} />, onSelect: () => markReadManyOn(host, marked.map((r) => r.id)) },
    // Design 031: cutex decides who is idle (stop-idle-agents); older cutex keeps the desktop's own list.
    ...(stopIdleAvailable(host)
      ? stopIdleMenuEntries(idleScopesFor(group.id, project, name, host), t, <Power size={ICON} />)
      : [
          owner && idle.length > 0 && {
            label: t("menu.stopIdle", { count: idle.length }),
            icon: <Power size={ICON} />,
            confirm: t("menu.stopIdleConfirm", { project: name, count: idle.length }),
            onSelect: () => void stopIdle(idle, name, host, t).catch(report),
          },
        ]),
    "separator",
    // ── display (this device) ──
    toggle && { label: collapsed ? t("menu.expand") : t("menu.collapse"), icon: collapsed ? <ChevronsUpDown size={ICON} /> : <ChevronsDownUp size={ICON} />, onSelect: toggle },
    { label: starred ? t("menu.unstar") : t("menu.star"), info: starred ? undefined : t("menu.starHint"), icon: starred ? <StarOff size={ICON} /> : <Star size={ICON} />, onSelect: () => toggleStarred(group.id, host) },
    // Sidebar sections (pure UI): keyed by host + project, so each host's entry moves on its own.
    project && moveToSectionEntry(hostKey(host, group.id), t),
    // The notification mute is the focus host's setting only (notificationLevelsStore).
    host === focus && projectMuteSupported() && { label: muted ? t("menu.unmuteProject") : t("menu.muteProject"), icon: muted ? <Bell size={ICON} /> : <BellOff size={ICON} />, onSelect: () => toggleProjectMuted(group.id) },
    "separator",
    // ── copy ──
    project && {
      label: t("menu.copy"),
      icon: <Copy size={ICON} />,
      onSelect: () => {},
      submenu: [
        { label: t("menu.copyName"), icon: <Type size={ICON} />, onSelect: () => copyText(name) },
        workspaceRoot && { label: t("menu.copyRoot"), icon: <ClipboardCopy size={ICON} />, onSelect: () => copyText(workspaceRoot) },
        { label: t("menu.copyId"), icon: <Hash size={ICON} />, onSelect: () => copyText(group.id) },
      ],
    },
    !project && workspaceRoot && { label: t("menu.copyRoot"), icon: <ClipboardCopy size={ICON} />, onSelect: () => copyText(workspaceRoot) },
    // ── edit ── (membership and the Director: the project page's agent tab; workspace root: 项目设置)
    // No 项目目录 yet (owner 2026-12-09): set it from here — the host's folder picker, else 项目设置 → 项目目录.
    owner && summary && !summary.workspace_root && !workspaceRoot && {
      label: t("menu.chooseProjectRoot"),
      icon: <Icon name="folderOpen" />,
      info: t("projects.rootPrompt.why"),
      onSelect: () => void chooseRootFromMenu(host, summary, t).catch(report),
    },
    owner && summary && { label: t("menu.renameProject"), icon: <Pencil size={ICON} />, onSelect: () => void renameProject(group.id, host, t).catch(report) },
    // Device-local (prefs `projectRemarks`): needs no project summary from the daemon.
    project && { label: t("remark.menu"), icon: <StickyNote size={ICON} />, info: t("remark.tooltip"), onSelect: () => void editProjectRemark(group.id, host, name, t) },
    // 添加成员… / 指定·更换主管…: the project page's agent tab with its picker open (param pick).
    owner && summary && { label: `${t("projects.addMember")}…`, icon: <NewAgentIcon size={ICON} />, onSelect: () => openProjectPage(group.id, host, { tab: "members", pick: "add" }) },
    owner && summary && (director ? features.has(OWNER_ROTATION_FEATURE) : !directorId && features.has(OPTIONAL_DIRECTOR_FEATURE)) && {
      label: t(director ? "projects.changeDirector" : "projects.pickDirector"),
      icon: <Crown size={ICON} />,
      disabled: rotating,
      title: rotating ? t("projects.directorRotating") : undefined,
      onSelect: () => openProjectPage(group.id, host, { tab: "members", pick: "director" }),
    },
    // 轮换主管… (owner-rotation): the dialog lives on the project page, whose rotation store follows the focus host only.
    // A running rotation stays openable here (the dialog then shows its progress).
    owner && director && host === focus && features.has(OWNER_ROTATION_FEATURE) && {
      label: t("projects.rotation.menu"),
      icon: <ArrowRightLeft size={ICON} />,
      onSelect: () => openProjectPage(group.id, host, { tab: "members", rotate: "1" }),
    },
    // 清除主管 (project-optional-director): confirms in place (click twice); the agent stays a member.
    owner && director && features.has(OPTIONAL_DIRECTOR_FEATURE) && {
      label: t("projects.clearDirector"),
      icon: <UserX size={ICON} />,
      danger: true,
      disabled: rotating,
      title: rotating ? t("projects.clearDirectorRotating") : undefined,
      armed: t("projects.clearDirectorArmed", { name: director.displayName }),
      onSelect: () => void clearProjectDirector(group.id, host, t),
    },
    "separator",
    ...sidebarMenuTail(t),
  ];
}
