// 归档项目 + 主管 (owner 2026-10-11: "归档项目的时候连着director一起归档"). Desktop orchestration over
// existing daemon calls only: the project mutation `archive` / `restore` and the session retire /
// restore the agent menu and Settings → 归档 use (lib/menus.tsx `retireAgent` / `restoreArchived`).
//
// Archive: the project first; once that succeeded and the owner kept 「同时归档主管」 checked, the
// Director is retired. A failed retire never rolls the project back: a notice says the project is
// archived but the Director is not, with a retry. Other members stay as they are.
//
// Restore: restoring an archived agent whose project is archived restores the project first
// (lib/archivedAgent.ts). When that project's Director is archived too (and is not the agent being
// restored) the owner is offered 「同时恢复主管」. cutex keeps an archived project's Director in its
// summary (`director_cutex_session_id`); the id remembered at archive time (prefs `projectDirectors`,
// device-local, keyed by hostKey(hostId, projectId)) is the fallback; unknown → no option.
//
// Every call goes to the project's host (multi-host: not the focus host).
//
// cutex project-archive-members (owner 2026-12-06): the host archives the members itself. The box is then
// 「同时归档成员」 (checked; the request carries `archive_members: true`, unchecked omits it) and replaces the Director
// box; protected, paused, busy members and those with open delegations are skipped and listed from the receipt's
// `member_changes` (lib/projectMemberChanges). Restoring that project restores those members on the host, so the
// restore path neither offers nor calls a separate Director restore there. Older hosts keep the Director orchestration.
//
// One `action_id` per confirm (shared/projectMutationAction): a reply that never came is offered again with the same id
// and the identical request, so cutex answers with the first result instead of 「项目已改变」.
import type { ProjectSummary, SessionResource } from "@cutex-desktop/protocol";
import type { MessageKey } from "../i18n";
import { featuresOf, hostApi, sidebarOf, useApp, viewHostOf } from "../store";
import { confirmDialog, noticeDialog, type DialogCheck } from "./contextMenu";
import { ownedServicesNote, restoreArchived, retireAgent } from "./menus";
import { archiveWord } from "./archiveWords";
import { archivedProjectOf } from "./archivedAgent";
import { getUiPrefs, setProjectDirector } from "./prefs";
import { archiveKey, runOnce } from "./actionProgress";
import { errorDetail as errorText } from "./codeAndMessage";
import { hostKey } from "./hostKeys";
import { captureHostAction } from "./hostSwitch";
import { deferWithUndo } from "./undoToast";
import { newProjectActionId, OUTCOME_UNKNOWN } from "../../../shared/projectMutationAction";
import type { ProjectMutationOperation } from "../../../shared/ipc";
import { errorCode } from "./transientError";
import { allApplied, ARCHIVE_MEMBERS_FEATURE, MEMBER_REASON, MEMBER_STATUS, memberChangesOf, type MemberChange } from "./projectMemberChanges";
import { withCode } from "./unknownCode";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;


/** The 「同时归档主管」 box: checked by default, with the agent menu's archive warnings below it. */
export function directorArchiveCheck(director: SessionResource, t: T, hostId: string): DialogCheck {
  const detail = [director.runtime.activeTurnId ? t("projects.archiveDirectorBusy") : "", ownedServicesNote(director.cutexSessionId, t, hostId), t("projects.archiveOthersStay")].filter(Boolean).join("\n");
  return { label: t("projects.archiveWithDirector", { name: director.displayName }), detail, checked: true };
}

/** The host archives / restores the members with the project (cutex project-archive-members). */
export function hostArchivesMembers(hostId: string): boolean {
  return featuresOf(useApp.getState(), hostId).has(ARCHIVE_MEMBERS_FEATURE);
}

/** The 「同时归档成员」 box: checked by default; the (i) says who is skipped and that a restore brings them back. */
export function membersArchiveCheck(t: T): DialogCheck {
  return { label: t("projects.archiveWithMembers"), info: t("projects.archiveWithMembersInfo"), checked: true };
}

export interface ArchiveConfirm {
  /** Archive the project. */
  ok: boolean;
  /** Retire the Director afterwards (older hosts). */
  withDirector: boolean;
  /** Ask the host to archive the members too (project-archive-members). */
  withMembers: boolean;
  /** This confirm's action id: the request and every retry of it carry it. */
  actionId: string;
}

/**
 * The archive confirmation: one plain dialog (archive is restorable: confirm by risk, no typed name), saying how
 * many members it has, with the 「同时归档主管」 box when there is a live Director.
 */
export async function confirmProjectArchive(o: { displayName: string; memberCount: number; director: SessionResource | null; hostId: string; t: T; archiveMembers?: boolean; isCurrent?: () => boolean }): Promise<ArchiveConfirm> {
  const { t } = o;
  const isCurrent = o.isCurrent ?? captureHostAction(o.hostId);
  const actionId = newProjectActionId();
  const members = o.archiveMembers ?? hostArchivesMembers(o.hostId);
  const check = members ? (o.memberCount > 0 ? membersArchiveCheck(t) : undefined) : o.director ? directorArchiveCheck(o.director, t, o.hostId) : undefined;
  const message = o.memberCount === 0 ? t("projects.archiveConfirm", { name: o.displayName }) : t("projects.archiveConfirmMembers", { name: o.displayName, n: o.memberCount });
  const ok = await confirmDialog(message, true, undefined, check, isCurrent) && isCurrent();
  return { ok, withDirector: ok && !members && !!check?.checked, withMembers: ok && members && !!check?.checked, actionId };
}

function archiveMembersOf(sidebar: NonNullable<ReturnType<typeof sidebarOf>>, project: ProjectSummary) {
  const active = [...sidebar.active, ...sidebar.retired].filter((session) => session.lifecycle !== "retired");
  const director = active.find((session) => session.cutexSessionId === project.director_cutex_session_id) ?? null;
  const listed = active.filter((session) => sidebar.hostRows[session.cutexSessionId]?.projectId === project.project_id).length;
  const memberCount = Math.max(listed, project.active_member_count ?? 0, director ? 1 : 0);
  return { director, memberCount, empty: !memberCount && !project.director_cutex_session_id };
}

const pendingEmptyArchives = new Map<string, () => boolean>();

export async function requestProjectArchive(hostId: string, project: ProjectSummary, t: T, isCurrent = captureHostAction(hostId)): Promise<void> {
  const sidebar = sidebarOf(useApp.getState(), hostId);
  if (!sidebar || !isCurrent()) return;
  const projectId = project.project_id;
  // Start timing only after confirmation or the empty project's undo window.
  const submit = (options: Parameters<typeof archiveProject>[0]) =>
    runOnce(archiveKey(hostId, projectId), "agents.state.archiving", async () => { await archiveProject(options); });
  const key = hostKey(hostId, projectId);
  if (pendingEmptyArchives.get(key)?.()) return;
  const displayName = project.presentation.display_name || projectId;
  const expected = { authorityEpoch: project.authority_epoch, projectRevision: project.project_revision ?? 0 };
  const { director, memberCount, empty } = archiveMembersOf(sidebar, project);
  if (empty) {
    pendingEmptyArchives.set(key, isCurrent);
    const clear = () => {
      if (pendingEmptyArchives.get(key) === isCurrent) pendingEmptyArchives.delete(key);
    };
    deferWithUndo(t("projects.archivePending", { name: displayName }), async () => {
      clear();
      const live = sidebarOf(useApp.getState(), hostId);
      const target = live?.projects?.projects.find((item) => item.project_id === projectId);
      if (!isCurrent() || !live || !target || target.lifecycle === "archived" || target.authority_epoch !== expected.authorityEpoch ||
          (target.project_revision ?? 0) !== expected.projectRevision || !archiveMembersOf(live, target).empty) {
        useApp.getState().notify(t("projects.archiveStale", { name: displayName }), "error");
        return;
      }
      await submit({ hostId, projectId, displayName, t, expected, directorId: null, withDirector: false })
        .catch((error) => useApp.getState().notify(errorText(error), "error"));
    }, clear);
    return;
  }
  const answer = await confirmProjectArchive({ displayName, memberCount, director, hostId, t, isCurrent });
  if (!answer.ok || !isCurrent()) return;
  await submit({
    hostId, projectId, displayName, t, expected,
    directorId: director?.cutexSessionId ?? null, withDirector: answer.withDirector,
    withMembers: answer.withMembers, actionId: answer.actionId,
  });
}

/**
 * One archive / restore request with its confirm's action id. A reply that proves nothing (timeout, lost connection,
 * a 5xx; main says so with OUTCOME_UNKNOWN) offers 重试, which sends the identical request with the same id; a refusal throws as before; 稍后 throws the
 * original error. Returns the host's answer.
 */
export async function projectLifecycleWrite(o: { hostId: string; projectId: string; expected: { authorityEpoch: number; projectRevision: number }; operation: ProjectMutationOperation; actionId: string; t: T }): Promise<unknown> {
  const isCurrent = captureHostAction(o.hostId);
  for (;;) {
    try {
      return await hostApi(o.hostId).projectMutation(o.projectId, o.expected, o.operation, { actionId: o.actionId });
    } catch (e) {
      // main marks a reply that proves nothing (shared/projectMutationAction OUTCOME_UNKNOWN); anything else is an answer.
      if (errorCode(e) !== OUTCOME_UNKNOWN || !isCurrent()) throw e;
      const retry = await confirmDialog(o.t("projects.lifecycleUnknown", { error: errorText(e) }), false, { ok: o.t("projects.lifecycleRetry"), cancel: o.t("projects.archiveDirectorLater") }, undefined, isCurrent);
      if (!retry || !isCurrent()) throw e;
    }
  }
}

/** One line per member that did not come out as asked: name, what happened, why (unknown codes raw). */
export function memberChangeLines(changes: readonly MemberChange[], nameOf: (id: string) => string, t: T): string[] {
  return changes.filter((c) => c.status !== "archived" && c.status !== "restored").map((c) => {
    const status = MEMBER_STATUS[c.status] ? t(MEMBER_STATUS[c.status]!) : withCode(t, t("projects.memberChange.other"), c.status);
    const reason = !c.reason ? null : MEMBER_REASON[c.reason] ? t(MEMBER_REASON[c.reason]!) : withCode(t, t("projects.memberChange.reason.other"), c.reason);
    return t(reason ? "projects.memberChange.lineReason" : "projects.memberChange.line", { name: nameOf(c.id), status, reason: reason ?? "" });
  });
}

/** After the write: nothing to say when every member came out as asked (a toast), else the list. */
export async function reportMemberChanges(hostId: string, answer: unknown, kind: "archive" | "restore", projectName: string, t: T): Promise<MemberChange[] | null> {
  const changes = memberChangesOf(answer);
  if (!changes) return null;
  const sidebar = sidebarOf(useApp.getState(), hostId);
  const nameOf = (id: string) => [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === id)?.displayName ?? id;
  const done = changes.filter((c) => c.status === (kind === "archive" ? "archived" : "restored")).length;
  if (allApplied(changes)) {
    if (changes.length) useApp.getState().notify(t(kind === "archive" ? "projects.memberChange.archivedAll" : "projects.memberChange.restoredAll", { project: projectName, n: done }));
    return changes;
  }
  const head = t(kind === "archive" ? "projects.memberChange.archiveHead" : "projects.memberChange.restoreHead", { project: projectName, n: done, total: changes.length });
  await noticeDialog([head, "", ...memberChangeLines(changes, nameOf, t)].join("\n"));
  return changes;
}

/**
 * Archive `projectId` on `hostId`, then (withDirector) its Director. Throws only when the project
 * mutation fails (nothing else happened then). Returns whether the Director ended up archived
 * (false: not asked, already gone, or the owner gave up retrying).
 */
export async function archiveProject(o: {
  hostId: string;
  projectId: string;
  displayName: string;
  expected: { authorityEpoch: number; projectRevision: number };
  directorId: string | null;
  withDirector: boolean;
  /** project-archive-members: the host archives the members (the request carries `archive_members`). */
  withMembers?: boolean;
  /** The confirm's action id (retries reuse it); absent = a new one. */
  actionId?: string;
  t: T;
}): Promise<boolean> {
  const isCurrent = captureHostAction(o.hostId);
  const operation: ProjectMutationOperation = o.withMembers ? { kind: "archive", archive_members: true } : { kind: "archive" };
  const answer = await projectLifecycleWrite({ hostId: o.hostId, projectId: o.projectId, expected: o.expected, operation, actionId: o.actionId ?? newProjectActionId(), t: o.t });
  if (!isCurrent()) return false;
  if (o.withMembers) {
    await useApp.getState().refreshHostSidebar(o.hostId);
    if (!isCurrent()) return false;
    await reportMemberChanges(o.hostId, answer, "archive", o.displayName, o.t);
    return false;
  }
  const directorId = o.withDirector ? o.directorId : null;
  if (directorId) setProjectDirector(o.hostId, o.projectId, directorId);
  await useApp.getState().refreshHostSidebar(o.hostId);
  if (!directorId || !isCurrent()) return false;
  return retireProjectDirector(o.hostId, directorId, o.displayName, o.t);
}

/** Retire the Director (fresh resource each try); on failure offer a retry, never undo the project. */
export async function retireProjectDirector(hostId: string, directorId: string, projectName: string, t: T): Promise<boolean> {
  const isCurrent = captureHostAction(hostId);
  while (isCurrent()) {
    const director = sidebarOf(useApp.getState(), hostId)?.active.find((s) => s.cutexSessionId === directorId);
    if (!director) return false;
    try {
      await retireAgent(director, t, hostId);
      return true;
    } catch (e) {
      if (!isCurrent()) return false;
      const retry = await confirmDialog(t("projects.archiveDirectorFailed", { project: projectName, name: director.displayName, error: errorText(e) }), false, { ok: t("projects.archiveDirectorRetry"), cancel: t("projects.archiveDirectorLater") }, undefined, isCurrent);
      if (!retry || !isCurrent()) return false;
      await useApp.getState().refreshHostSidebar(hostId);
    }
  }
  return false;
}

export interface ArchivedDirector {
  project: { id: string; name: string };
  director: SessionResource;
}

/**
 * The archived Director of `session`'s archived project, other than `session` itself (null: the
 * project is not archived, no Director is known, it is `session`, or it is not archived).
 */
export function archivedDirectorOf(session: SessionResource, hostId: string): ArchivedDirector | null {
  const sidebar = sidebarOf(useApp.getState(), hostId);
  const project = archivedProjectOf(session, sidebar?.projects);
  if (!project) return null;
  const summary = sidebar?.projects?.archived_projects?.find((p) => p.project_id === project.id);
  const directorId = summary?.director_cutex_session_id || getUiPrefs().projectDirectors[hostKey(hostId, project.id)] || null;
  if (!directorId || directorId === session.cutexSessionId) return null;
  const director = sidebar?.retired.find((s) => s.cutexSessionId === directorId);
  return director && archiveWord(director) !== "permanent" ? { project: { id: project.id, name: project.name }, director } : null;
}

/**
 * Restore an archived agent with its archived project (restoreArchived), offering 「同时恢复主管」
 * when that project's Director is archived too. false: cancelled.
 */
export async function restoreWithDirector(session: SessionResource, t: T, hostId = viewHostOf(session.cutexSessionId)): Promise<boolean> {
  if (archiveWord(session) === "permanent") throw new Error(t("agentLifecycle.permanentlyRetiredHint"));
  // project-archive-members: restoring the project restores the members its archive took (the Director among them).
  const found = hostArchivesMembers(hostId) ? null : archivedDirectorOf(session, hostId);
  const own = archivedProjectOf(session, sidebarOf(useApp.getState(), hostId)?.projects);
  if (!found) {
    await restoreArchived(session, true, hostId);
    // Restoring the Director itself brings its project back: the remembered id is no longer needed.
    if (own && getUiPrefs().projectDirectors[hostKey(hostId, own.id)] === session.cutexSessionId) setProjectDirector(hostId, own.id, null);
    return true;
  }
  const check: DialogCheck = { label: t("archive.restoreDirector", { name: found.director.displayName }), checked: true };
  const ok = await confirmDialog(t("archive.restoreProjectConfirm", { name: session.displayName, project: found.project.name }), false, { ok: t("archive.row.restore"), cancel: t("dialog.cancel") }, check);
  if (!ok) return false;
  await restoreArchived(session, true, hostId);
  if (!check.checked) return true;
  await restoreArchived(found.director, false, hostId);
  setProjectDirector(hostId, found.project.id, null);
  return true;
}
