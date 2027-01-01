import { ICONS, Icon } from "@cutex-desktop/ui-icons";
import { INCOMING_REVIEW } from "../../../shared/incomingReview";
import { openIncoming, reviewActive } from "./incomingReview";
import { sessionCwd } from "./sessionCwd";
import { requestFork } from "./requestFork";
import { openInZoneEntry } from "./publicZone";
import { isHostBusyActionPending } from "./hostBusyActions";
import { mentionPlainText } from "./mentionWire";
import { projectRoleEntries } from "./projectRoles";
import { agentPauseNow, agentPauseSupported, agentPauseTimingNow, agentPauseWords, pauseAgent, resumeAgent, startRuntimeByHand } from "./agentPause";
import { projectPauseBlock, projectPauseOf } from "./projectPause";
import { projectResumeItem } from "./projectPauseMenu";
import { fileActions } from "./fileActions";
// Menu item builders (DESIGN §4.12). Each surface — sidebar row, project header, message, tool
// row, file link / tree / changes entry, side-pane tab — gets one builder shared by its
// right-click menu and its hover "⋯" button.
import { BatteryWarning, GitFork, Hash, MailCheck, Power, RotateCw, Type, CircleArrowUp, CalendarCheck, Repeat } from "lucide-react";
import { desksEnabled } from "./deskWindows";
import { openInNewDesk, openInWindow, windowChoices } from "./deskActions";
import { MAIN_WINDOW } from "./windowScope";
import type { SessionBadge, SessionAvatar, SessionResource } from "@cutex-desktop/protocol";
import type { AgentInfo, AgentInfoOptions } from "./avatar";
import { translate, type MessageKey } from "../i18n";
import { creatorPathsBlock } from "../../../shared/creatorPaths";
import { directoryRootBlock } from "../../../shared/directoryRootBlock";
import { pinnedModelBlock } from "../../../shared/pinnedModel";
import { isRuntimeUnreachable } from "../../../shared/runtimeUnreachable";
import { agentHost, featuresOf, hostApi, pinnedOn, sidebarOf, useApp, viewHostOf, viewOf } from "../store";
import type { FileRef } from "./workspace";
import { apiFor } from "../bridge";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { MEMORY_INJECTION_FEATURE, memoryInjectionOf } from "../../../shared/memoryInjection";
import { AUTO_ONLINE_FEATURE, AUTO_ONLINE_METHOD, autoOnlineOf } from "../../../shared/autoOnline";
import { startLockSwitchOf } from "../../../shared/ownerStartLock";
import { promoteOffered } from "./quickChatPromote";
import { agentInfoDialog, agentMcpDialog, promoteChatDialog, confirmDialog, confirmPermanentDelete, noticeDialog, promptDialog, type MenuAction, type MenuEntry } from "./contextMenu";
import { showsAgentMcp } from "./agentMcp";
import { refActionEntries } from "./refActions";
import { agentSettingsOpener } from "./agentPageOpen";
import { agentRef } from "./refs";
import { AVATAR_COLOR_FEATURE, agentInfoPatch } from "./avatar";
import { BADGE_TINT_HEX_FEATURE } from "./sessionBadge";
import { paAgentOf } from "./paNames";
import { realAgentName } from "@cutex-desktop/cutex-client/mentions";
import { canRenameFormal, restoreError, RestoreNameError, sessionOf } from "./agentRename";
import { keepsRecoveryCopy } from "./deleteRecoveryCopy";
import { deleteEmptyNoteKey, hostDeletesEmptyOnArchive, mayDeleteOnArchive, retireParams } from "./archiveDeleteEmpty";
import { deferWithUndo, offerUndo } from "./undoToast";
import { writeMetadataRetrying } from "./metadataRetry";
import { holdMetadata, releaseMetadata, serverView } from "./pendingMetadata";
import { refusalText } from "./profileCreate";
import { isBusyRefusal, stopUntilIdle } from "./stopAndDelete";
import { agentFeaturesOf, canRewindFiles, lacks } from "./agentFeatures";
import { agentFeaturesFor } from "./agentFeaturesView";
import { revertTexts } from "./runtimeWording";
import { messageActions, type MessageActionId } from "./messageActions";
import type { StructuralOp } from "./structuralGate";
import { errorDetail } from "./codeAndMessage";
import { structuralBlockFor, structuralBlockText, structuralErrorText } from "./structuralGateView";
import { markReadOn, turnMarksOn } from "./turnUnread";
import { parseUnsupported } from "../../../shared/unsupported";
import { unsupportedNotice } from "../store";
import { captureHostAction } from "./hostSwitch";
import { archivedProjectOf } from "./archivedAgent";
// Cycle by design (projectArchive reuses retireAgent / restoreArchived); both only call each other at run time.
import { hostArchivesMembers, projectLifecycleWrite, reportMemberChanges, restoreWithDirector } from "./projectArchive";
import { newProjectActionId } from "../../../shared/projectMutationAction";
import { openGitDiff, openPath, openSide, otherSource, revealInTree, type OpenSource } from "./sideOpen";
import { openPaSurface } from "./paOpen";
import { FILES_COMPONENT } from "./sideKinds";
import { openAgentPage } from "./agentPage";
import { OWNER_ROTATION_FEATURE } from "../../../shared/directorRotation";
import { FORK_PROFILE_FEATURE } from "../../../shared/sessionFork";
import type { MutationResult } from "../../../shared/ipc";
import { asksPauseKind } from "./stopHold";
import { loadQuotaContinue, quotaContinueNow, setQuotaContinue } from "./quotaContinue";
import { isOwnerFeatures } from "../../../shared/users";
import { connectionProblem } from "./runtimeConnection";
import { abandonRuntimeStart, runtimeStartView, START_DEADLINE_MS } from "./runtimeStart";
import { formatAbsolute } from "./time";
import { archiveWord } from "./archiveWords";
import { repinApplies, repinMenuOffer, runRepinFlow, type RepinFlowResult } from "./claudeRepin";
import { avatarSwitchOf, hiddenAvatar, shownAvatar } from "./avatarDefault";
import { themedEmoji } from "./avatarThemes";
import { agentThemesNow } from "./agentLook";
import { getUiPrefs } from "./prefs";
import { shownStyleAvatar } from "./avatarStyleAssign";
import { AgentIcon, AssistantIcon } from "../components/AgentIcons";
import { paDefaultAccess } from "./paDefaultAccess";
import { pictureToUpload, uploadAgentPicture } from "./agentPictureUpload";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
const ICON = 14;

export function copyText(text: string): void {
  void navigator.clipboard.writeText(text);
}

function reportError(error: unknown): void {
  if (isHostBusyActionPending(error)) return; // the persistent action row owns its retry button
  const message = errorDetail(error);
  // "Not available for this agent" is a notice, not a failure dialog.
  const feature = parseUnsupported(message);
  if (feature !== null) return useApp.getState().notify(unsupportedNotice(feature));
  // A child agent whose folders moved: its conversation says so and offers 重新批准文件夹 (CreatorPathsNote).
  if (creatorPathsBlock(error)) return useApp.getState().notify(translate("creatorPaths.notice"), "error");
  // An old agent whose saved model / effort is no longer offered: its conversation offers 更换模型 (PinnedModelNote).
  if (pinnedModelBlock(error)) return useApp.getState().notify(translate("pinnedModel.notice"), "error");
  // A default directory the agent uses is unavailable: its conversation links to the recovery in Settings → 存储.
  const directory = directoryRootBlock(error);
  if (directory) return useApp.getState().notify(translate("conversation.directoryBlocked", { code: directory.code }), "error");
  // Archive / delete / fork of an agent whose workspace is being moved (cutex storage-workspace-migrations).
  if (/\bworkspace_migration_in_progress\b/.test(message)) return useApp.getState().notify(translate("menu.migrationInProgress"), "error");
  // r295: cutex could not reach the runtime (classified): plain words, never the wire text.
  if (isRuntimeUnreachable(error)) return useApp.getState().notify(translate("runtime.unreachable"), "error");
  // So is a busy Claude agent's refusal of fork / revert (it got busy after the menu opened).
  const structural = structuralErrorText(error);
  if (structural.refused) return useApp.getState().notify(structural.text);
  // Surface failures without a toast system yet.
  window.alert(message);
}

const guarded = (fn: () => Promise<unknown>) => () => void fn().catch(reportError);

/** cutex capabilities behind the session lifecycle items. */
export const SESSION_FEATURES = { fork: "session-fork", delete: "session-delete", deleteEmpty: "session-delete-empty-on-archive", revert: "session-history-revert" } as const;

const focusHost = () => useApp.getState().hosts?.active ?? "local";

/**
 * The fence of an action on `host`'s agent: the focus host's switch epoch, or that host's own epoch
 * (another host of the scope: its menus act on it in place, multi-host P1).
 */
const fenceOf = (host: string) => captureHostAction(host === focusHost() ? undefined : host);

/** The default host of a session helper: the host of its open view, else the focus host. */
const hostOfSession = (session: Pick<SessionResource, "cutexSessionId">) => viewHostOf(session.cutexSessionId);

/**
 * Retire without asking (the caller confirmed: the agent menu, `/archive`, 归档项目 + 主管); with `archiveDeleteEmpty` cutex may
 * delete an empty session instead (`{deleted:true}`). True when it was deleted (nothing to restore).
 */
export async function retireAgent(session: SessionResource, t: T, host: string): Promise<boolean> {
  const current = fenceOf(host);
  const app = useApp.getState();
  const r = (await app.sessionAction(session.cutexSessionId, "cutex/session/retire", retireParams(session), host)) as { deleted?: boolean } | null;
  if (!current()) return !!r?.deleted;
  if (r?.deleted) {
    const s = useApp.getState();
    if (s.selectedId === session.cutexSessionId && agentHost(s) === host) useApp.setState({ selectedId: null });
    app.notify(t("menu.archivedDeletedEmpty", { name: session.displayName }));
  }
  return !!r?.deleted;
}

/** Permanent delete after a confirmation; cutex's refusal reasons are shown in readable form. */
export async function deleteAgent(session: SessionResource, t: T, host = hostOfSession(session)): Promise<boolean> {
  const current = fenceOf(host);
  const expectedRevision = session.revision;
  const busy = !!session.runtime.activeTurnId;
  const kept = keepsRecoveryCopy(host, [session]);
  const ask = busy ? (kept ? "menu.deleteConfirmBusyKept" : "menu.deleteConfirmBusy") : kept ? "menu.deleteConfirmKept" : "menu.deleteConfirm";
  if (!(await confirmPermanentDelete(t(ask, { name: session.displayName }), { ok: t("menu.delete"), cancel: t("dialog.cancel") }))) return false;
  if (!current()) return false;
  // The owner confirmed deleting a working agent (r290 P11 / B7): stop the turn, then delete.
  if (busy) return stopThenDelete(session, t, host);
  return deleteAgentNow(session, t, expectedRevision, host);
}

/** Permanent delete without asking (the caller confirmed, e.g. a click-twice button). */
export async function deleteAgentNow(session: SessionResource, t: T, expectedRevision = session.revision, host = hostOfSession(session)): Promise<boolean> {
  if (lacks(agentFeaturesOf(session), "threadDelete")) return false;
  const current = fenceOf(host);
  const result = await deleteAgentResult(session, t, expectedRevision, host);
  if (!result) return false;
  if (!result.ok) {
    // A turn started meanwhile: offer 停止并删除 in place instead of a dead end.
    if (isBusyRefusal(result.error)) {
      const labels = { ok: t("menu.stopAndDelete"), cancel: t("dialog.cancel") };
      if (!(await confirmDialog(t("refusal.session_busyStop", { name: session.displayName }), true, labels))) return false;
      if (!current()) return false;
      return stopThenDelete(session, t, host);
    }
    await noticeDialog(refusalText(result.error, t));
    return false;
  }
  return true;
}

/** Stop the running turn, wait (bounded) until cutex reports it idle, then delete its current revision. */
async function stopThenDelete(session: SessionResource, t: T, host: string): Promise<boolean> {
  const current = fenceOf(host);
  const id = session.cutexSessionId;
  const app = useApp.getState();
  app.notify(t("menu.stoppingForDelete", { name: session.displayName }), "info");
  const idle = await stopUntilIdle({
    session: () => sessionOf(host, id),
    // queue-pause hosts stop by session (no open view needed); older hosts interrupt the shown turn.
    stop: async () => { if (featuresOf(useApp.getState(), host).has("queue-pause")) await hostApi(host).stopTurn(id); else await useApp.getState().interrupt(id, host); },
    refresh: () => useApp.getState().refreshHostSidebar(host),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
  });
  if (!current()) return false;
  if (!idle) {
    useApp.getState().notify(t("menu.stopForDeleteTimeout", { name: session.displayName }), "error");
    return false;
  }
  const result = await deleteAgentResult(idle, t, idle.revision, host);
  if (!result) return false;
  if (!result.ok) {
    await noticeDialog(refusalText(result.error, t));
    return false;
  }
  return true;
}

/**
 * deleteAgentNow for a caller that shows the refusal itself (null: the host changed meanwhile).
 * No `expectedRevision`: cutex deletes the current revision (agents the desktop doesn't list).
 */
export async function deleteAgentResult(session: Pick<SessionResource, "cutexSessionId" | "displayName">, t: T, expectedRevision?: number, host = hostOfSession(session)): Promise<MutationResult | null> {
  const current = fenceOf(host);
  const app = useApp.getState();
  const result = await app.deleteSession(session.cutexSessionId, expectedRevision, host);
  if (!current()) return null;
  if (result.ok) app.notify(t("menu.deleted", { name: session.displayName }));
  return result;
}

const projectRestores = new Map<string, Promise<unknown>>();

/**
 * Restore an archived agent. Its project is restored first when that is archived too (see
 * lib/archivedAgent.ts); `withProject: false` restores only the agent. `host`: the agent's host.
 */
export async function restoreArchived(session: SessionResource, withProject = true, host = hostOfSession(session)): Promise<void> {
  const current = fenceOf(host);
  const app = useApp.getState();
  // A project restore can bring back other members. Reject a stale selection before any project write.
  const live = sessionOf(host, session.cutexSessionId);
  if (archiveWord(session) === "permanent" || (live && archiveWord(live) === "permanent")) {
    throw new Error(translate("agentLifecycle.permanentlyRetiredHint"));
  }
  const project = withProject ? archivedProjectOf(session, sidebarOf(app, host)?.projects) : null;
  if (project) {
    // Bulk restores (全部 agent dialog) run in parallel: one project restore per project revision.
    const key = `${host}|${project.id}@${project.expected.authorityEpoch}.${project.expected.projectRevision}`;
    let pending = projectRestores.get(key);
    if (!pending) {
      // One action id for this restore and its retries (lib/projectArchive projectLifecycleWrite); on a host with
      // project-archive-members the answer lists the members it restored with the project.
      pending = projectLifecycleWrite({ hostId: host, projectId: project.id, expected: project.expected, operation: { kind: "restore" }, actionId: newProjectActionId(), t: translate })
        .then((answer) => reportMemberChanges(host, answer, "restore", project.name, translate));
      projectRestores.set(key, pending);
      pending.catch(() => projectRestores.delete(key));
    }
    await pending;
    // project-archive-members: the project's restore may have brought this agent back already.
    if (current() && hostArchivesMembers(host)) {
      await app.refreshHostSidebar(host);
      if (!sidebarOf(useApp.getState(), host)?.retired.some((s) => s.cutexSessionId === session.cutexSessionId)) return;
    }
  }
  if (!current()) return;
  try {
    await app.sessionAction(session.cutexSessionId, "cutex/session/restore", undefined, host);
  } catch (error) {
    throw restoreError(error, host, session);
  }
}

/**
 * Restore refused because its own name is taken / reserved now: say so and offer 改名… (编辑信息…, where an
 * archived agent can be renamed in place); it stays archived until the owner restores it again. Other errors pass.
 */
export async function offerRenameAfterRestore(error: unknown, t: T): Promise<void> {
  if (!(error instanceof RestoreNameError)) throw error;
  if (error.block.renameRequired === false) { await noticeDialog(error.message); return; }
  const fresh = sessionOf(error.host, error.session.cutexSessionId) ?? error.session;
  if (await confirmDialog(error.message, false, { ok: t("rename.restoreRename"), cancel: t("dialog.cancel") })) await editAgentInfo(fresh, error.host);
}

function ownedServices(id: string, host: string) {
  const app = useApp.getState();
  const services = host === focusHost() ? app.services : app.byHost[host]?.services;
  return (services ?? []).filter((s) => s.ownerCutexSessionId === id);
}

/** Archiving an agent that owns services: name them so the owner can reassign later. */
export function ownedServicesNote(id: string, t: T, host: string): string {
  const owned = ownedServices(id, host);
  if (owned.length === 0) return "";
  return t("menu.archiveOwnsServices", { n: owned.length, names: owned.map((s) => s.displayName || s.slug).join("、") });
}

/**
 * 显示名称… (menu + `/rename`): `name` given → set it directly, else ask. Empty = back to the default.
 * Only displayNameOverride changes: cutex lists and addresses an agent by its formal name (agent_list, short ids,
 * bus headers fall back to the override only when there is no formal name), so the dialog says which case this is.
 */
export async function renameAgent(session: SessionResource, t: T, name?: string | null, host = hostOfSession(session)): Promise<void> {
  const current = fenceOf(host);
  const formal = session.formalAgentName?.trim() || null;
  const hint = formal ? t("menu.displayNameHint", { name: formal }) : t("menu.displayNameHintNoFormal");
  const next = name ?? (await promptDialog(t("menu.displayName"), session.displayNameOverride ?? session.displayName, { placeholder: formal ?? undefined, hint }));
  if (next === null || !current()) return;
  // r301: cutex renames a 个人助理's agent with the assistant (one name; a clash is refused, never suffixed).
  if (next.trim() && paAgentOf(host, session.cutexSessionId)?.lifecycle !== undefined) return renameAssistantToo(host, session.cutexSessionId, next.trim());
  await updateMetadata(session, host, { displayName: next.trim() || null }, { displayNameOverride: session.displayNameOverride ?? null });
  await renameAssistantToo(host, session.cutexSessionId, next.trim());
}

/** 归档 for a 个人助理's agent: the whole assistant on r301 hosts, greyed with why on older ones. */
function paArchiveItem(host: string, pa: NonNullable<ReturnType<typeof paAgentOf>>, t: T): MenuAction {
  if (pa.lifecycle === undefined) return { label: t("menu.archive"), icon: <Icon name="archive" />, disabled: true, info: t("menu.assistantArchiveNo"), onSelect: () => {} };
  return {
    label: t("menu.archive"), icon: <Icon name="archive" />, danger: true, armed: t("menu.assistantArchiveArmed"), disabled: pa.lifecycle !== "active",
    info: pa.lifecycle !== "active" ? t("menu.assistantArchiveInactive") : undefined,
    onSelect: guarded(async () => {
      const m = await import("./personalAssistantStore");
      const a = m.usePa.getState().byHost[host]?.assistants.find((x) => x.id === pa.assistantId);
      if (a) await m.setAssistantArchived(host, a, true);
    }),
  };
}

/** A 个人助理's agent renamed: its PA record takes the name too (both in cutex; r299 keeps them apart). */
async function renameAssistantToo(host: string, sessionId: string, name: string): Promise<void> {
  if (!name || !paAgentOf(host, sessionId)) return;
  const { renameAssistantOfSession } = await import("./personalAssistantStore");
  await renameAssistantOfSession(host, sessionId, name);
}

/** The session as the host has it now (the sidebar re-read; fields of a write in flight at cutex's values, lib/pendingMetadata). */
async function rereadSession(id: string, host: string): Promise<SessionResource | null> {
  await useApp.getState().refreshHostSidebar(host);
  const sidebar = sidebarOf(useApp.getState(), host);
  const row = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((r) => r.cutexSessionId === id);
  return row ? serverView(row) : null;
}

/**
 * A metadata write the owner sees at once (note, badge: owner 2026-10-27 「设置徽章、备注很慢」): the new values are
 * drawn before cutex answers and kept over sidebar refreshes until the write settles (lib/pendingMetadata). On a
 * failure cutex's values come back and the promise rejects (the caller says why). Resolves when cutex has it and the
 * sidebar was read again (store sessionAction), like updateMetadata.
 */
async function updateMetadataNow(session: SessionResource, host: string, fields: Partial<SessionResource>): Promise<void> {
  const id = session.cutexSessionId;
  const app = useApp.getState();
  const current = [...(sidebarOf(app, host)?.active ?? []), ...(sidebarOf(app, host)?.retired ?? [])].find((r) => r.cutexSessionId === id) ?? session;
  const before = serverView(current) as unknown as Record<string, unknown>;
  const token = holdMetadata(id, fields, serverView(current));
  app.patchSessionResource(id, host, fields);
  try {
    await updateMetadata(session, host, fields, Object.fromEntries(Object.keys(fields).map((k) => [k, before[k] ?? null])));
    releaseMetadata(id, token);
  } catch (error) {
    useApp.getState().patchSessionResource(id, host, releaseMetadata(id, token) as Partial<SessionResource>);
    throw error;
  }
}

/**
 * One metadata update fenced by the revision the dialog started from. A conflict caused by something
 * else (a turn or a status change moving the session revision, another writer winning cutex's store
 * CAS) is retried against the fresh session while the fields being changed (`before`, resource field
 * names) still hold what the dialog showed (lib/metadataRetry).
 */
async function updateMetadata(session: SessionResource, host: string, patch: Record<string, unknown>, before: Record<string, unknown>): Promise<void> {
  const id = session.cutexSessionId;
  await writeMetadataRetrying<SessionResource>({
    write: (fresh) => useApp.getState().sessionAction(id, "cutex/session/metadata/update", { ...patch, expectedRevision: (fresh ?? session).revision }, host),
    reread: () => rereadSession(id, host),
    before,
    fenced: true,
    changed: () => new Error(translate("menu.metadataConflict")),
  });
}

/** Tray's small editor uses exactly the same field-level fence and conflict refresh as 编辑信息. */
export async function updateAgentBadge(session: SessionResource, host: string, badge: SessionBadge | null): Promise<void> {
  const features = featuresOf(useApp.getState(), host);
  if (!features.has("session-badge") || !isOwnerFeatures(features)) throw new Error(translate("menu.metadataConflict"));
  if (JSON.stringify(badge) === JSON.stringify(session.badge ?? null)) return;
  await updateMetadataNow(session, host, { badge });
}

/** What 编辑信息 starts from (the dialog and the agent page's 信息 tab): the form's values and options, and the fence. */
export interface AgentInfoSetup {
  session: SessionResource;
  host: string;
  name: string;
  color: string | null;
  seed: string;
  initial: AgentInfo;
  options: AgentInfoOptions;
  before: Record<string, unknown> & { avatar: SessionAvatar | null; note: string | null };
  memory: boolean | undefined;
  autoOnline: boolean | undefined;
  current: () => boolean;
}

export function agentInfoSetup(session: SessionResource, host: string): AgentInfoSetup {
  const current = fenceOf(host);
  const app = useApp.getState();
  const features = featuresOf(app, host);
  const style = sidebarOf(app, host)?.hostRows[session.cutexSessionId]?.profileStyle as { color?: unknown } | null | undefined;
  const editName = features.has("session-metadata");
  // agent-memory-injection: the switch rides along; it is a runtime default, saved apart from the metadata.
  const memory = features.has(MEMORY_INJECTION_FEATURE) && session.lifecycle !== "retired" ? memoryInjectionOf(session) : undefined;
  // runtime-auto-online-on-boot (r331): owner-only, applies at the host's next boot.
  const autoOnline = features.has(AUTO_ONLINE_FEATURE) && session.lifecycle !== "retired" ? autoOnlineOf(session) : undefined;
  const before = { avatar: session.avatar ?? null, ...(features.has("session-avatar-mode") ? { avatarMode: session.avatarMode ?? null } : {}), note: session.note ?? null, ...(features.has("session-badge") ? { badge: session.badge ?? null } : {}), ...(editName ? { displayName: session.displayNameOverride ?? null } : {}) };
  const options = { editAvatarMode: features.has("session-avatar-mode"), realName: realAgentName(session), ownName: session.formalAgentName?.trim() || null, combineColor: features.has(AVATAR_COLOR_FEATURE), editName, editBadge: features.has("session-badge"), badgeTintHex: features.has(BADGE_TINT_HEX_FEATURE),
    avatarSwitch: avatarSwitchDraft(session, host, features),
    rename: canRenameFormal(features, session) ? { host, sessionId: session.cutexSessionId, revision: session.revision, archived: session.lifecycle === "retired" } : null,
    // 主人启动锁 (owner 2026-12-19): owner-only like 开机自动上线; written by the switch itself, not by 确定.
    startLock: startLockSwitchOf(features, session, host) };
  const initial: AgentInfo = { ...before, ...(memory === undefined ? {} : { memoryInjection: memory }), ...(autoOnline === undefined ? {} : { autoOnlineOnBoot: autoOnline }) };
  return { session, host, name: session.displayName, color: typeof style?.color === "string" ? style.color : null, seed: session.cutexSessionId, initial, options, before, memory, autoOnline, current };
}

/** 编辑信息: 显示名 + avatar + note in one dialog, one metadata update with only what changed. */
export async function editAgentInfo(session: SessionResource, host: string, { identityOnly = false }: { identityOnly?: boolean } = {}): Promise<void> {
  const full = agentInfoSetup(session, host);
  const setup = identityOnly ? identityInfoSetup(full) : full;
  const after = await agentInfoDialog(setup.name, setup.color, setup.seed, setup.initial, setup.options);
  if (after) await saveAgentInfo(setup, after);
}

export function identityInfoSetup(setup: AgentInfoSetup): AgentInfoSetup {
  const { memoryInjection: _memory, autoOnlineOnBoot: _autoOnline, ...initial } = setup.initial;
  return { ...setup, initial, memory: undefined, autoOnline: undefined, options: { ...setup.options, startLock: null } };
}

/** Writes what the 编辑信息 form changed (one metadata update, the picture, the two runtime switches). false: not written (the host changed under it); a failed write throws. */
export async function saveAgentInfo(setup: AgentInfoSetup, after: AgentInfo): Promise<boolean> {
  const { session, host, before, memory, autoOnline, current } = setup;
  const app = useApp.getState();
  const features = featuresOf(app, host);
  if (!current()) return false;
  const patch: Record<string, unknown> = agentInfoPatch(before, after);
  // r301: a 个人助理's agent takes its name from the assistant (renamed there, below).
  const paName = typeof patch.displayName === "string" && patch.displayName.trim() && paAgentOf(host, session.cutexSessionId)?.lifecycle !== undefined ? patch.displayName.trim() : null;
  if (paName) delete patch.displayName;
  // A picture kept by cutex changes only through its PUT; its reference is never written back as metadata.
  if ((patch.avatar as SessionAvatar | null | undefined)?.kind === "picture") delete patch.avatar;
  if ("avatar" in patch && !("avatarMode" in patch) && features.has("session-avatar-mode")) patch.avatarMode = "fixed";
  // session-avatar-pictures (r304): a picture this device holds goes up to cutex — a new one, or (the migration) the
  // device-local one kept unchanged — so every desktop and client sees it; the PUT also sets avatarMode fixed.
  let saved = session;
  const local = pictureToUpload(features, after.avatar);
  if (local) {
    // A stale revision (409 revision_conflict) is retried like the metadata route: on the fresh session, while its
    // avatar still holds what the dialog showed.
    const box: { up?: Awaited<ReturnType<typeof uploadAgentPicture>> } = {};
    await writeMetadataRetrying<SessionResource>({
      write: async (fresh) => { box.up = await uploadAgentPicture(host, session.cutexSessionId, (fresh ?? session).revision, local); },
      reread: () => rereadSession(session.cutexSessionId, host),
      before: { avatar: before.avatar, avatarMode: session.avatarMode ?? null },
      fenced: true,
      changed: () => new Error(translate("menu.metadataConflict")),
    });
    const up = box.up;
    if (!current() || !up) return false;
    saved = { ...session, avatar: up.avatar, avatarMode: "fixed", revision: up.revision };
    delete patch.avatar;
    delete patch.avatarMode;
  }
  if (Object.keys(patch).length) {
    const fields: Record<string, unknown> = {};
    for (const field of Object.keys(patch)) fields[field === "displayName" ? "displayNameOverride" : field] = field === "displayName" ? session.displayNameOverride ?? null : before[field as keyof typeof before];
    await updateMetadata(saved, host, patch, fields);
    if (typeof patch.displayName === "string") await renameAssistantToo(host, session.cutexSessionId, patch.displayName.trim());
  }
  if (paName && current()) await renameAssistantToo(host, session.cutexSessionId, paName);
  // Applies at the agent's next launch; no confirm (owner 2026-11-06).
  if (memory !== undefined && after.memoryInjection !== undefined && after.memoryInjection !== memory && current()) {
    await app.sessionAction(session.cutexSessionId, "cutex/session/defaults/update", { patch: { memoryInjection: after.memoryInjection } }, host);
  }
  if (autoOnline !== undefined && after.autoOnlineOnBoot !== undefined && after.autoOnlineOnBoot !== autoOnline && current()) {
    await app.sessionAction(session.cutexSessionId, AUTO_ONLINE_METHOD, { enabled: after.autoOnlineOnBoot }, host);
  }
  return true;
}

/**
 * 显示头像 / 隐藏头像 (默认头像 = 仅重要智能体): the owner's explicit, synced choice — writes the 拟人头像 of
 * the enabled themes for its model family (else the theme's default emoji) as the agent's cutex avatar, or clears it back to the dot. Needs `session-metadata`
 * (the avatar field of cutex/session/metadata/update); Directors / pinned agents and pictures get none.
 */
function avatarSwitchDraft(session: SessionResource, host: string, features: ReadonlySet<string>): AgentInfoOptions["avatarSwitch"] {
  if (!features.has("session-metadata") || session.lifecycle === "retired") return null;
  const id = session.cutexSessionId;
  const pinned = (host === focusHost() ? useApp.getState().pinned : pinnedOn(host)).has(id);
  const isDirector = !!sidebarOf(useApp.getState(), host)?.projects?.projects.some((p) => p.director_cutex_session_id === id);
  const current = session.avatar ?? null;
  const which = avatarSwitchOf(getUiPrefs().agentAvatarDefault, { isDirector, pinned, avatar: current });
  if (!which) return null;
  const base = (): SessionAvatar => shownStyleAvatar(id, host) ?? { kind: "emoji", value: themedEmoji(id, agentThemesNow(id)).glyph };
  const avatar = which === "show" ? shownAvatar(base(), current, features.has(AVATAR_COLOR_FEATURE)) : hiddenAvatar(current);
  return { direction: which, avatar };
}

/** One avatar write through the same fenced metadata update as 编辑信息. */
export async function setAgentAvatar(session: SessionResource, host: string, avatar: SessionAvatar | null): Promise<void> {
  const capable = featuresOf(useApp.getState(), host).has("session-avatar-mode");
  await updateMetadata(session, host, { avatar, ...(capable ? { avatarMode: "fixed" } : {}) }, { avatar: session.avatar ?? null, avatarMode: session.avatarMode ?? null });
}

/** Explicit dynamic follow: the backend clears any stored avatar atomically. */
export async function followAgentProfile(session: SessionResource, host: string): Promise<void> {
  const features = featuresOf(useApp.getState(), host);
  if (!features.has("session-avatar-mode") || !isOwnerFeatures(features)) return;
  await updateMetadata(session, host, { avatarMode: "inherit" }, { avatar: session.avatar ?? null, avatarMode: session.avatarMode ?? null });
}

/** One note write (the tray's 「备注…」) through the same fenced metadata update as 编辑信息, drawn at once
 *  (updateMetadataNow); null / blank clears it. */
export async function setAgentNote(session: SessionResource, host: string, note: string | null): Promise<void> {
  const next = note?.trim() || null;
  if (next === (session.note ?? null)) return;
  await updateMetadataNow(session, host, { note: next });
}

/**
 * 归档 by risk (owner 2026-12-05, 「二次确认太过分」): an idle agent that owns no services gets 撤销
 * before a possible deletion, otherwise after the archive; a running turn (interrupted) or owned services keep the dialog that
 * names them: cutex reclaims an archived owner's ephemeral services (reclaim_on_owner_archive), so restoring the agent
 * would not bring them back.
 */
export function archiveNeedsDialog(session: SessionResource, host: string): boolean {
  return !!session.runtime.activeTurnId || ownedServices(session.cutexSessionId, host).length > 0;
}

function archiveDialogText(session: SessionResource, t: T, host: string): string {
  const busy = !!session.runtime.activeTurnId;
  return [t(busy ? "menu.archiveConfirmBusy" : "menu.archiveConfirm", { name: session.displayName }), ownedServicesNote(session.cutexSessionId, t, host)].filter(Boolean).join("\n\n");
}

/**
 * Archive after the confirmation its state needs now (`/archive`, the agent menu's 归档). The agent is read again first,
 * so one that started a turn or took a service since the menu opened still gets the dialog. False when cancelled.
 */
export async function archiveAgent(session: SessionResource, t: T, host = hostOfSession(session)): Promise<boolean> {
  const current = fenceOf(host);
  const initial = sessionOf(host, session.cutexSessionId) ?? session;
  // Busy sessions cannot be empty. Keep their interrupt confirmation synchronous.
  const checkSetting = mayDeleteOnArchive(initial) && featuresOf(useApp.getState(), host).has(SESSION_FEATURES.deleteEmpty);
  const state = checkSetting ? await hostDeletesEmptyOnArchive(host) : "off";
  if (!current()) return false;
  const now = checkSetting ? sessionOf(host, session.cutexSessionId) ?? initial : initial;
  const ask = archiveNeedsDialog(now, host);
  const note = mayDeleteOnArchive(now) && deleteEmptyNoteKey(state);
  if (ask && !(await confirmDialog([archiveDialogText(now, t, host), note && t(note)].filter(Boolean).join("\n\n"), true))) return false;
  if (!ask && note) {
    deferWithUndo(t("agents.archivePending", { n: 1 }), async () => {
      if (!current()) return;
      const fresh = sessionOf(host, now.cutexSessionId);
      if (archiveNeedsDialog(fresh ?? now, host)) throw new Error(t("agents.archiveChanged"));
      await retireAgent(now, t, host);
    });
    return true;
  }
  if (!current()) return false;
  const deleted = await retireAgent(now, t, host);
  // owner 2026-12-05: idle, no services → no confirmation, 撤销 instead: restore it (only the agent: its project was not
  // archived with it) and start it again when it was online (retire stops the runtime). Not for a deleted empty session.
  if (!ask && !deleted) {
    const wasOnline = now.runtime.status === "online";
    offerUndo(t("undoToast.archivedN", { n: 1 }), async () => {
      await restoreArchived(now, false, host);
      if (wasOnline) await useApp.getState().sessionAction(now.cutexSessionId, "cutex/runtime/online", { openVisibleTerminal: false }, host);
    });
  }
  return current();
}

type ClaudeTool = "claudeAllowWrite" | "claudeAllowExec";

/** A Claude session's own tool switch (claude-tools-settings); null for other sessions / older cutex. */
function claudeTool(session: SessionResource, key: ClaudeTool): boolean | null {
  const value = session.runtimeDefaults?.[key];
  return typeof value === "boolean" ? value : null;
}

/** Flip one Claude tool; it applies at the next start, so an online session offers a restart. */
async function toggleClaudeTool(session: SessionResource, key: ClaudeTool, t: T, host: string): Promise<void> {
  const current = fenceOf(host);
  const app = useApp.getState();
  const id = session.cutexSessionId;
  await app.sessionAction(id, "cutex/session/defaults/update", { patch: { [key]: !claudeTool(session, key) } }, host);
  if (!current() || session.runtime.status !== "online") return;
  const busy = !!session.runtime.activeTurnId;
  if (!(await confirmDialog(t(busy ? "menu.claudeToolsRestartBusy" : "menu.claudeToolsRestart", { name: session.displayName }), busy))) return;
  if (!current()) return;
  await app.sessionAction(id, "cutex/runtime/offline", undefined, host);
  if (!current()) return;
  await app.sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, host);
}

/** Claude 工具: its two switches, flattened into 设置 › under a 「Claude 工具」 note (no third menu level); [] when not a Claude agent. */
function claudeToolRows(session: SessionResource, t: T, host: string): MenuAction[] {
  const write = claudeTool(session, "claudeAllowWrite");
  const exec = claudeTool(session, "claudeAllowExec");
  if (write === null || exec === null) return [];
  const state = (on: boolean) => (on ? t("menu.on") : t("menu.off"));
  return [
    { label: t("menu.claudeTools"), note: true, disabled: true, onSelect: () => {} },
    { label: t("menu.claudeWrite"), icon: <Icon name="repaired" />, hint: state(write), onSelect: guarded(() => toggleClaudeTool(session, "claudeAllowWrite", t, host)) },
    { label: t("menu.claudeExec"), icon: <Icon name="repaired" />, hint: state(exec), onSelect: guarded(() => toggleClaudeTool(session, "claudeAllowExec", t, host)) },
  ];
}

/**
 * 设置 ›'s parts: the Claude tool switches, 额度用完后自动继续 and MCP 服务器… (the agent page puts them under 权限 / 规则).
 * `load` false: build from what is cached only (the page draws its rows again as the agent changes; it loads once
 * itself, preloadAgentRows); the menu loads on each open.
 */
export function agentSettingsParts(session: SessionResource, t: T, host: string, { load = true }: { load?: boolean } = {}): { claude: MenuAction[]; quota: MenuEntry; mcp: MenuAction | null } {
  const claude = claudeToolRows(session, t, host);
  const quota = quotaContinueItem(session, t, host, load);
  // MCP 服务器… (cutex scoped-mcp): this agent's MCP switches in a dialog (components/AgentMcpDialog).
  const mcp: MenuAction | null = showsAgentMcp(session, featuresOf(useApp.getState(), host))
    ? { label: t("agent-config.mcp.menu"), icon: <Icon name="mcp" />, onSelect: () => void agentMcpDialog(session.cutexSessionId, host) }
    : null;
  return { claude, quota, mcp };
}

/** 打开 › (owner 2026-11-05): 打开文件面板, 打开所在项目 and the window rows; one row alone stays at the top level. */
function openEntries(rows: (MenuAction | false | null | undefined | "")[], t: T): MenuEntry[] {
  const shown = rows.filter((r): r is MenuAction => !!r);
  if (shown.length <= 1) return shown;
  return [{ label: t("menu.open"), icon: <Icon name="openExternal" />, onSelect: () => {}, submenu: shown }];
}

/**
 * 额度用完后自动继续 开 / 关 (cutex claude-quota-auto-continue, lib/quotaContinue) for a Claude agent on a
 * host that has it. The menu shows the cached switch (default on) and loads the agent's state for the
 * next open; a flip reads the current state first.
 */
function quotaContinueItem(session: SessionResource, t: T, host: string, load = true): MenuEntry {
  const view = quotaContinueNow(host, session);
  if (!view) return null;
  const id = session.cutexSessionId;
  if (load) void loadQuotaContinue(host, id);
  return {
    label: t("quotaContinue.menu"),
    icon: <BatteryWarning size={ICON} />,
    hint: view.enabled ? t("menu.on") : t("menu.off"),
    info: t("quotaContinue.menuHint"),
    onSelect: guarded(async () => {
      await loadQuotaContinue(host, id);
      const current = quotaContinueNow(host, session) ?? view;
      await setQuotaContinue(host, id, !current.enabled);
    }),
  };
}

/** The archive state row of an archived agent (W13): 已归档（可恢复） or 已永久退休 (+ the greyed 恢复); none on older hosts. */
function archiveRows(session: SessionResource, t: T): MenuEntry[] {
  const word = archiveWord(session);
  if (word === "restorable") return [{ label: t("agentLifecycle.archivedRestorable"), icon: <Icon name="archive" />, disabled: true, info: t("agentLifecycle.archivedRestorableHint"), onSelect: () => {} }];
  if (word !== "permanent") return [];
  return [
    { label: t("agentLifecycle.permanentlyRetired"), icon: <Icon name="archive" />, disabled: true, info: t("agentLifecycle.permanentlyRetiredHint"), onSelect: () => {} },
    { label: t("menu.restore"), icon: <Icon name="unarchive" />, disabled: true, title: t("agentLifecycle.permanentlyRetiredHint"), onSelect: () => {} },
  ];
}

/**
 * 停止 for a start past its deadline (启动未确认, lib/runtimeStart S11): an offline request fenced by the runtime
 * generation the agent shows now; the start in flight is given up locally so a late answer changes nothing here.
 */
function stopUnconfirmedStart(session: SessionResource, t: T, host: string, since: number): MenuAction {
  const id = session.cutexSessionId;
  return {
    actionKey: "agent.stopRuntime",
    label: t("menu.stop"),
    icon: <Power size={ICON} />,
    info: t("runtime.stopUnconfirmedHint", { time: formatAbsolute(Math.floor(since / 1000)) }),
    armed: t("menu.stopArmed"),
    onSelect: guarded(async () => {
      abandonRuntimeStart(host, id);
      await useApp.getState().sessionAction(id, "cutex/runtime/offline", { expectedRuntimeGeneration: session.runtime.runtimeGeneration }, host);
    }),
  };
}

/**
 * The runtime rows of the agent menu: 启动未确认 (a note with why), 重新读取 and 停止 once a start is past its
 * deadline (lib/runtimeStart START_DEADLINE_MS); otherwise runtimeItem.
 */
function runtimeEntries(session: SessionResource, t: T, host: string): MenuEntry[] {
  const start = ownerRuntimeView(session, host);
  if (start?.phase !== "unconfirmed") return [runtimeItem(session, t, host)];
  const time = formatAbsolute(Math.floor(start.since / 1000));
  return [
    { label: t("runtime.startUnconfirmed"), icon: <Power size={ICON} />, disabled: true, info: t("runtime.startUnconfirmedHint", { time }), onSelect: () => {} },
    { label: t("runtime.reread"), icon: <RotateCw size={ICON} />, info: t("runtime.rereadHint"), onSelect: guarded(() => useApp.getState().refreshHostSidebar(host)) },
    stopUnconfirmedStart(session, t, host, start.since),
  ];
}

/** The start view of an active agent whose runtime the owner may start / stop here (null otherwise). */
function ownerRuntimeView(session: SessionResource, host: string) {
  if (session.lifecycle === "retired" || !isOwnerFeatures(featuresOf(useApp.getState(), host))) return null;
  return runtimeStartView(host, session.cutexSessionId, session.runtime);
}

/**
 * 启动运行时 / 停止运行时 for an active agent (null while cutex reports it starting, within the start deadline, or
 * archived). Shared by the agent menu and the title bar's runtime button; run it with runAction so the confirmation
 * applies. Past the deadline (启动未确认) it is the fenced 停止.
 */
export function runtimeItem(session: SessionResource, t: T, host = hostOfSession(session)): MenuAction | null {
  const app = useApp.getState();
  // users: starting / stopping a runtime is the host owner's (also hides the title bar's ⏻).
  if (!isOwnerFeatures(featuresOf(app, host))) return null;
  const id = session.cutexSessionId;
  const status = session.runtime.status;
  if (session.lifecycle === "retired") return null;
  const problem = connectionProblem(session);
  if (problem === "runtime_binding_mismatch" || problem === "runtime_closing") return null;
  const start = runtimeStartView(host, id, session.runtime);
  if (start?.phase === "unconfirmed") return stopUnconfirmedStart(session, t, host, start.since);
  if (status === "starting") return null;
  if (status !== "online") {
    // A start of ours still waiting for cutex's answer (lib/runtimeStart): shown, not offered again.
    if (start) return { label: t("menu.starting"), icon: <Power size={ICON} />, disabled: true, info: t("runtime.startingHint", { time: formatAbsolute(Math.floor((start.since + START_DEADLINE_MS) / 1000)) }), onSelect: () => {} };
    // The desktop is the front end: no "attach from a terminal" step.
    return { label: t("menu.start"), icon: <Power size={ICON} />, onSelect: guarded(() => startRuntimeByHand(host, id, () => app.sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, host))) };
  }
  const busy = !!session.runtime.activeTurnId;
  const stop = () => app.sessionAction(id, "cutex/runtime/offline", { expectedRuntimeGeneration: session.runtime.runtimeGeneration }, host);
  // owner 2026-12-05: a working agent keeps the click-twice (its turn is interrupted); an idle one stops at once and
  // offers 撤销 (start it again). Shared by the agent menu and the title bar's runtime button (ConversationHeader).
  const stopRow = { actionKey: "agent.stopRuntime", label: t("menu.stop"), info: t("menu.runtimeOfflineInfo"), icon: <Power size={ICON} /> };
  if (busy) return { ...stopRow, armed: t("menu.stopArmedBusy"), onSelect: guarded(stop) };
  return {
    ...stopRow,
    onSelect: guarded(async () => {
      // A turn started since the row / button rendered: the dialog says it is interrupted.
      if (sessionOf(host, id)?.runtime.activeTurnId && !(await confirmDialog([t("agents.stopConfirm", { count: 1 }), t("confirmTrim.busyN", { n: 1 })].join("\n\n"), true))) return;
      await stop();
      offerUndo(t("undoToast.stoppedN", { n: 1 }), () => useApp.getState().sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, host));
    }),
  };
}

/** 重启运行时 for an online agent (stop, then start; click twice, the armed text warns when busy). */
function restartItem(session: SessionResource, t: T, host: string): MenuAction | null {
  if (session.lifecycle === "retired" || session.runtime.status !== "online") return null;
  const id = session.cutexSessionId;
  const busy = !!session.runtime.activeTurnId;
  const operatorPending = sidebarOf(useApp.getState(), host)?.operatorRestartRequired?.includes(id) === true;
  return {
    actionKey: "agent.restartRuntime",
    label: t(operatorPending ? "projects.operatorRestartNow" : "menu.restart"),
    info: t("menu.runtimeRestartInfo"),
    icon: <RotateCw size={ICON} />,
    armed: t(operatorPending ? "projects.operatorRestartArmed" : busy ? "menu.restartArmedBusy" : "menu.restartArmed"),
    onSelect: guarded(async () => {
      const current = fenceOf(host);
      const app = useApp.getState();
      await app.sessionAction(id, "cutex/runtime/offline", { expectedRuntimeGeneration: session.runtime.runtimeGeneration }, host);
      if (!current()) return;
      await app.sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, host);
    }),
  };
}

/** The same restart while the agent's 副主管 tools wait for one (the agent page's 项目角色); null when none is due or it is not online. */
export function operatorRestartItem(session: SessionResource, t: T, host: string): MenuAction | null {
  return sidebarOf(useApp.getState(), host)?.operatorRestartRequired?.includes(session.cutexSessionId) ? restartItem(session, t, host) : null;
}

/**
 * 升级运行时 (cutex claude-runtime-repin, lib/claudeRepin): a Claude agent whose pinned runtime is older than
 * the host's selected one ("claude-r17 → claude-r19"). Decided from the agent list (cutex
 * session-claude-runtime; older cutex: the cached view, loaded now for the next open); the click reloads
 * the view, confirms and repins; a running agent is offered the restart.
 */
function repinItem(session: SessionResource, t: T, host: string, after?: (result: RepinFlowResult) => void, load = true): MenuAction | null {
  const app = useApp.getState();
  if (!repinApplies(featuresOf(app, host), session)) return null;
  const id = session.cutexSessionId;
  const sidebar = sidebarOf(app, host);
  // The list's row is the freshest copy of the agent (the caller's may predate a reload).
  const row = sidebar?.active.find((s) => s.cutexSessionId === id) ?? session;
  const offer = repinMenuOffer(() => hostApi(host), host, row, sidebar?.claudeRuntime, load);
  if (!offer) return null;
  return {
    label: t("menu.upgradeRuntime"),
    icon: <CircleArrowUp size={ICON} />,
    hint: `${offer.fromLabel} → ${offer.toLabel}`,
    onSelect: guarded(async () => {
      const current = fenceOf(host);
      const result = await runRepinFlow({
        api: hostApi(host),
        hostId: host,
        session,
        t,
        confirm: (message, labels, danger) => confirmDialog(message, danger, labels),
        notice: noticeDialog,
        notify: (message) => useApp.getState().notify(message),
        restart: async () => {
          if (!current()) return;
          const live = useApp.getState();
          await live.sessionAction(id, "cutex/runtime/offline", undefined, host);
          if (!current()) return;
          await live.sessionAction(id, "cutex/runtime/online", { openVisibleTerminal: false }, host);
        },
      });
      after?.(result);
    }),
  };
}

/**
 * The same 升级运行时 for a conversation's note (an old Claude adapter refusing an offline model change,
 * components/PinnedModelNote); `after` hears how it ended, so the note can offer the effort again once applied.
 */
export const upgradeRuntimeAction = repinItem;

function agentPauseItems(hostId: string, sessionId: string, t: T, includeReview: boolean): MenuAction[] {
  const app = useApp.getState();
  const inbox = featuresOf(app, hostId).has(INCOMING_REVIEW);
  const reviewing = inbox && reviewActive(hostId, sessionId);
  const actions: MenuAction[] = [];
  if (agentPauseSupported(app, hostId) && (!reviewing || projectPauseOf(app, hostId, sessionId))) {
    actions.push(agentPauseItem(hostId, sessionId, t));
  }
  if (includeReview && inbox) actions.push({
    label: t("conversation.incoming.title"), icon: <Icon name="incomingReview" size="sm" />,
    info: reviewing ? t("conversation.incoming.manage") : t("conversation.incoming.menuInfo"),
    onSelect: () => void openIncoming(hostId, sessionId).catch(err => useApp.getState().notify(String(err), "error", { hostId, sessionId })),
  });
  return actions;
}

export function agentPauseItem(hostId: string, sessionId: string, t: T): MenuAction {
  // A project pause holds the member (owner 2026-12-02): its own 继续 / 暂停 change nothing the owner can see, so the
  // row is 恢复项目「X」 (click twice: every member goes on), saying who paused the project (lib/projectPause).
  const project = projectPauseOf(useApp.getState(), hostId, sessionId);
  if (project) return projectResumeItem(hostId, project, t);
  const pause = agentPauseNow(hostId, sessionId);
  if (pause) return { label: t("agentPause.resume"), info: t("agentPause.resumeHint"), icon: <Icon name="play" />, onSelect: () => void resumeAgent(hostId, sessionId) };
  // Says when it takes effect (owner 2026-12-26): 暂停{{agent}} when idle or not known, 下一个工具调用前暂停 /
  // 回合结束后暂停 while a turn runs (lib/agentPause agentPauseTimingOf).
  const words = agentPauseWords(agentPauseTimingNow(hostId, sessionId));
  return { label: t(words.label), info: t(words.hint), icon: <Icon name="paused" />, onSelect: () => void pauseAgent(hostId, sessionId) };
}

/**
 * Multi-window (P3; only with the 多窗口 setting on, P6): 「在主窗口打开」 / 「在 桌子 N 打开」 for every other window, 「在新窗口打开」.
 * One copy per agent: it moves from where it is (lib/deskActions openInWindow).
 */
function windowEntries(host: string, id: string, t: T): MenuEntry[] {
  if (!desksEnabled()) return [];
  return [
    ...windowChoices().map((w): MenuAction => ({ label: w.key === MAIN_WINDOW ? t("desk.openInMain") : t("desk.openIn", { n: w.n }), icon: <Icon name="openWindow" />, info: t("desk.openInHint"), onSelect: () => openInWindow(w.key, host, id) })),
    { label: t("desk.openInNew"), icon: <Icon name="openWindow" />, info: t("desk.moveToWindowHint"), onSelect: () => void openInNewDesk(host, id) },
  ];
}

export function agentMenu(session: SessionResource, t: T, hostId?: string, { inTray = false }: { inTray?: boolean } = {}): MenuEntry[] {
  const app = useApp.getState();
  const id = session.cutexSessionId;
  const host = hostId ?? viewHostOf(id);
  const focus = host === focusHost();
  const features = featuresOf(app, host);
  const retired = session.lifecycle === "retired";
  const pinned = (focus ? app.pinned : pinnedOn(host)).has(id);
  // 标为已读: a done / failed turn mark on this host (lib/turnUnread; the same clear as opening it).
  const unread = id in turnMarksOn(host);
  // 分叉为新 agent (from the latest turn): store.forkSession routes by the open view's host, so only
  // for an agent whose view belongs to `host`; a busy Claude agent without forkWhileBusy refuses (lib/structuralGate).
  const canFork = !retired && features.has(SESSION_FEATURES.fork) && !lacks(agentFeaturesFor(id, host), "fork");
  const block = canFork ? structuralBlockFor(id, "fork", host) : null;
  const projectId = sidebarOf(app, host)?.hostRows[id]?.projectId ?? null;
  const pa = !retired && paAgentOf(host, id);
  const owner = isOwnerFeatures(features);
  const life = owner ? agentLifecycleEntries(session, t, host, { includeReview: false }) : null;
  const refs = refActionEntries(agentRef(host, id, session.displayName)).filter((entry): entry is MenuAction => !!entry && entry !== "separator");
  const tray = refs.find((entry) => entry.actionKey === "home.pin");
  const settings = agentSettingsOpener();
  const other = refs.filter((entry) => entry !== tray);
  const assistant = pa && owner ? paEntries(host, id, pa, t) : null;
  const showPin = !pa && !retired;
  const trayItem = !inTray && tray;
  const copyWithEdit = showPin && !!trayItem && unread;
  // 更换主管… / 设为主管… / 设为副主管 with the other management rows, 移出项目 with 归档 (lib/projectRoles, owner 2026-12-26).
  const roles = owner && !pa ? projectRoleEntries(session, host, t) : null;
  return [
    ...(assistant?.local ?? []),
    "separator",
    ...openEntries([
      ...other,
      ...(assistant?.pages ?? []),
      ...(owner && !retired ? (windowEntries(host, id, t) as MenuAction[]) : []),
      owner && !retired && {
        label: t("menu.openFiles"),
        icon: <Icon name="folderOpen" />,
        onSelect: async () => {
          await app.openAgent(id, host);
          openSide(FILES_COMPONENT, {}, { focus: true });
        },
      },
      { label: t("agentPage.open"), icon: <ICONS.agentView size={ICON} />, onSelect: () => void openAgentPage(host, id) },
      !pa && projectId && { label: t("menu.openProject"), icon: <Icon name="project" />, onSelect: () => app.openPage("projects.page", { project: projectId, ...(focus ? {} : { host }) }) },
      owner && !pa && projectId && host === LOCAL_HOST_ID && !retired && {
        label: t("projects.page.communications"), icon: <Icon name="message" size="sm" />,
        onSelect: () => app.openPage("projects.page", { project: projectId, tab: "communications", focus: id, host }),
      },
    ], t),
    showPin && { label: pinned ? t("menu.unpin") : t("menu.pin"), icon: pinned ? <Icon name="unpin" /> : <Icon name="pin" />, onSelect: () => app.togglePin(id, host) },
    trayItem,
    unread && { label: t("menu.markRead"), icon: <MailCheck size={ICON} />, onSelect: () => markReadOn(host, id) },
    copyWithEdit && "separator",
    {
      label: t("menu.copy"),
      icon: <Icon name="copy" />,
      onSelect: () => {},
      submenu: [
        { label: t("menu.copyName"), icon: <Type size={ICON} />, onSelect: () => copyText(realAgentName(session)) },
        owner && sessionCwd(session) && { label: t("menu.copyCwd"), icon: <ICONS.copy size={ICON} />, onSelect: () => copyText(sessionCwd(session)!) },
        { label: t("menu.copyId"), icon: <Hash size={ICON} />, onSelect: () => copyText(id) },
      ],
    },
    !copyWithEdit && "separator",
    owner && { label: t("menu.editInfo"), icon: <Icon name="edit" />, onSelect: guarded(() => editAgentInfo(session, host, { identityOnly: true })) },
    owner && !retired && !pa && settings && { label: t("menu.editOther"), icon: <Icon name="options" />, onSelect: () => settings(host, id) },
    copyWithEdit && "separator",
    owner && !pa && promoteOffered(features, session, sidebarOf(app, host)?.hostRows?.[id]) && {
      label: t("promote.menu"),
      icon: <AgentIcon size={ICON} />,
      onSelect: () => void promoteChatDialog(id, host),
    },
    owner && !pa && canFork && {
      label: t("menu.forkAgent") + (features.has(FORK_PROFILE_FEATURE) ? "…" : ""),
      icon: <GitFork size={ICON} />,
      ...(block ? { disabled: true, hint: t("structural.busyHint"), title: structuralBlockText(block) } : {}),
      onSelect: guarded(() => requestFork(id, null, host)),
    },
    ...(roles?.manage ?? []),
    "separator",
    ...(life ? (pa ? life.pauseItems : life.pause) : []),
    "separator",
    ...(life?.runtime ?? []).map((entry) =>
      entry && entry !== "separator" && (entry.actionKey === "agent.stopRuntime" || entry.actionKey === "agent.restartRuntime")
        ? { ...entry, danger: true } : entry),
    "separator",
    ...(roles?.danger ?? []),
    ...(life?.archive ?? []),
  ];
}

/**
 * What the agent page's rows read but do not load themselves (`load: false`): 额度用完后自动继续 and the Claude runtime
 * pin's view, loaded once per agent; their answers land in their caches, which the page follows.
 */
export function preloadAgentRows(session: SessionResource, host: string): void {
  if (quotaContinueNow(host, session)) void loadQuotaContinue(host, session.cutexSessionId);
  const app = useApp.getState();
  if (repinApplies(featuresOf(app, host), session)) repinMenuOffer(() => hostApi(host), host, session, sidebarOf(app, host)?.claudeRuntime);
}

/**
 * The agent's lifecycle rows, shared by its menu (agentMenu) and the agent page's 信息 tab (owner 2026-12-21: 暂停、归档
 * 也放一份): pause (the whole agent, or only new delegations) · its runtime · archive / restore / delete.
 */
export function agentLifecycleEntries(session: SessionResource, t: T, hostId?: string, { load = true, includeReview = true }: { load?: boolean; includeReview?: boolean } = {}): { pause: MenuEntry[]; runtime: MenuEntry[]; archive: MenuEntry[]; pauseItems: MenuAction[] } {
  const app = useApp.getState();
  const id = session.cutexSessionId;
  const host = hostId ?? viewHostOf(id);
  const features = featuresOf(app, host);
  const retired = session.lifecycle === "retired";
  const canDelete = features.has(SESSION_FEATURES.delete) && !lacks(agentFeaturesOf(session), "threadDelete");
  const pa = paAgentOf(host, id);
  // 暂停委托 / 继续委托 (asks-pause-v2): the explicit owner pause of new delegations to this agent (its
  // view on this host, keyed by host + id: panes step 2).
  const pauseKind = asksPauseKind(viewOf(app, host, id)?.asksPaused);
  const asksPaused = pauseKind !== null;
  const resumeBlocked = asksPaused ? projectPauseBlock(app, host, id) : null;
  // 已随停止暂停 (stop-holds-ridealongs, lib/stopHold): 继续发送 (queue resume releases the stop hold).
  const stopOnly = pauseKind === "stop";
  // A closed runtime gate (runtime-gate-pause): 恢复输入 = asks resume (reopens the gate).
  const gate = pauseKind === "gate";
  const asksPauseItem: MenuAction | false = !retired && features.has("asks-pause-v2") && {
    label: t(stopOnly ? "paused.resume" : gate ? "asksPause.gateResumeMenu" : asksPaused ? "menu.asksResume" : "menu.asksPause"),
    disabled: !!resumeBlocked,
    title: resumeBlocked ?? undefined,
    info: t(stopOnly ? "paused.resumeHintStop" : gate ? "asksPause.gateResumeHint" : asksPaused ? "asksPause.resumeHint" : "menu.asksPauseHint"),
    icon: <Icon name="waiting" />,
    onSelect: guarded(() => (stopOnly ? app.resumePaused(id, host) : asksPaused ? app.resumeAsks(id, host) : app.pauseAsks(id, host))),
  };
  // 暂停智能体 / 继续智能体 (agent-pause, lib/agentPause): the whole agent, after its running turn; not 暂停新委托.
  const pauseItems = retired ? [] : agentPauseItems(host, id, t, includeReview);
  // The menu never waits on host settings. Resolve the risk at selection time, including /archive.
  const archiveItem: MenuAction = {
    label: t("menu.archive"),
    info: features.has(SESSION_FEATURES.deleteEmpty) && mayDeleteOnArchive(session) ? t("agents.archiveRisk") : undefined,
    icon: <Icon name="archive" />,
    danger: true,
    onSelect: guarded(() => archiveAgent(session, t, host)),
  };
  // Confirms itself (deleteAgent), so the refusal can follow in the same flow.
  const deleteItem: MenuAction = { label: t("menu.delete"), icon: <Icon name="delete" />, danger: true, onSelect: guarded(() => deleteAgent(session, t, host)) };
  return {
    pauseItems,
    pause: [...pauseItems, asksPauseItem],
    runtime: [...runtimeEntries(session, t, host), restartItem(session, t, host), repinItem(session, t, host, undefined, load)],
    archive: [
    // 已归档（可恢复） / 已永久退休 (lib/archiveWords, W13): a permanently retired agent can't be restored (greyed, with why).
    ...archiveRows(session, t),
    retired && archiveWord(session) !== "permanent" && { label: t("menu.restore"), icon: <Icon name="unarchive" />, onSelect: guarded(() => restoreWithDirector(session, t, host).catch((e: unknown) => offerRenameAfterRestore(e, t))) },
    // A 个人助理's agent (lib/paNames): archiving or deleting the session alone would leave the assistant pointing at
    // nothing (r299 has no PA archive; cutex/session/retire does not retire the PA record or its project). r301 archives
    // the whole assistant (confirmed in place); r299: greyed with why (the assistant's page offers 停用).
    !retired && (pa ? paArchiveItem(host, pa, t) : archiveItem),
    canDelete && !pa && deleteItem,
    ],
  };
}

/**
 * The 今日 Shelf on a tab, beside the assistant's conversation (lib/paOpen: the 「{{agent}}」 page there, owner 2026-12-17).
 * The row names its assistant, so the surface shows that one (`host` + `id`), whatever it showed before (Astra
 * review of 1c05ebf31 §1); the session id only opens the conversation.
 */
async function openPaShelf(host: string, sessionId: string, assistantId: string, tab: "today" | "templates" | "settings" | "grants"): Promise<void> {
  await useApp.getState().openAgent(sessionId, host);
  openPaSurface("shelf", { host, id: assistantId, tab });
}

function paEntries(host: string, id: string, pa: NonNullable<ReturnType<typeof paAgentOf>>, t: T): { local: MenuEntry[]; pages: MenuAction[] } {
  const access = paDefaultAccess();
  const isDefault = !!access?.isDefault(host, pa.assistantId);
  return {
    local: [
      access && {
        label: t("personal-assistants.menu.setDefault"),
        icon: isDefault ? <Icon name="checked" /> : <AssistantIcon size={ICON} />,
        onSelect: () => {
          if (!isDefault) access.setDefault(host, pa.assistantId);
        },
      },
      { label: t("personal-assistants.tab.templates"), icon: <Repeat size={ICON} />, onSelect: () => void openPaShelf(host, id, pa.assistantId, "templates") },
    ],
    pages: [
      { label: t("personal-assistants.todayView.title"), icon: <CalendarCheck size={ICON} />, onSelect: () => void openPaShelf(host, id, pa.assistantId, "today") },
      { label: t("personal-assistants.tab.settings"), icon: <ICONS.settings size={ICON} />, onSelect: () => void openPaShelf(host, id, pa.assistantId, "settings") },
      { label: t("personal-assistants.tab.grants"), icon: <Icon name="secure" />, onSelect: () => void openPaShelf(host, id, pa.assistantId, "grants") },
    ],
  };
}

export interface MessageMenuInput {
  readOnly?: boolean;
  dropped?: number;
  sessionId: string;
  /** The agent's host (panes step 2: the conversation's; default the host of its latest view). */
  hostId?: string;
  kind: "user" | "agent" | "received" | "sent";
  text: string;
  /** A user message's image / skill input items (编辑并重发 puts them back). */
  extra?: unknown[];
  turnId: string | null;
  /** Agent replies: the turn after this one ("回退到这里" reverts from it) and how many turns that drops. */
  nextTurnId?: string | null;
  laterTurns?: number;
  /** Long-message folding: the current state and its toggle (null = nothing to fold). */
  fold?: { folded: boolean; toggle(): void } | null;
}

/** `text` as a Markdown quote for the composer. */
export function quoteText(text: string): string {
  return `${text
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n")}\n\n`;
}

export function messageMenu(m: MessageMenuInput, t: T, canRevert: boolean): MenuEntry[] {
  const app = useApp.getState();
  const host = m.hostId ?? viewHostOf(m.sessionId);
  const features = featuresOf(app, host);
  const agent = agentFeaturesFor(m.sessionId, host);
  const blockedBy = (op: StructuralOp) => {
    const block = structuralBlockFor(m.sessionId, op, host);
    return block ? structuralBlockText(block) : null;
  };
  const actions = messageActions({
    ...m, count: m.kind === "user" ? m.dropped ?? 1 : m.laterTurns ?? 0, texts: revertTexts(agent.runtime),
    canFork: features.has(SESSION_FEATURES.fork) && !lacks(agent, "fork"),
    canRevert: canRevert && !lacks(agent, "historyRevert"), canRewindFiles: canRewindFiles(agent, features),
    blocked: blockedBy("revert"), forkBlocked: blockedBy("fork"),
  }, t);
  const handlers: Record<MessageActionId, MenuAction["onSelect"]> = {
    copy: () => copyText(mentionPlainText(m.text)),
    quote: () => app.insertIntoComposer(m.sessionId, quoteText(m.text), "append", undefined, host),
    fold: () => m.fold?.toggle(),
    editResend: guarded(() => app.editAndResend(m.sessionId, m.turnId!, m.text, host, m.extra)),
    fork: guarded(() => requestFork(m.sessionId, m.turnId, host)),
    revert: guarded(() => app.revertTo(m.sessionId, m.nextTurnId!, { hostId: host })),
    revertFiles: guarded(() => app.revertTo(m.sessionId, m.nextTurnId!, { rewindFiles: true, hostId: host })),
  };
  const entries: MenuEntry[] = [];
  let history = false;
  for (const action of actions) {
    if (action.history && !history) {
      if (entries.length) entries.push("separator");
      history = true;
    }
    entries.push({
      actionKey: action.id, label: action.label, icon: <Icon name={action.icon} />,
      disabled: !!action.blocked, info: action.blocked ?? action.info,
      armed: features.has(INCOMING_REVIEW) ? undefined : action.armed,
      onSelect: handlers[action.id],
    });
  }
  return entries;
}

export function toolMenu(item: { type: string; command?: unknown; aggregatedOutput?: unknown }, files: { path: string }[], t: T): MenuEntry[] {
  const output = typeof item.aggregatedOutput === "string" ? item.aggregatedOutput : null;
  return [
    item.type === "commandExecution" && { label: t("menu.copyCommand"), icon: <Icon name="copy" />, onSelect: () => copyText(String(item.command ?? "")) },
    output && { label: t("menu.copyOutput"), icon: <ICONS.copy size={ICON} />, onSelect: () => copyText(output) },
    files.length > 0 && "separator",
    ...files.slice(0, 8).map((f) => ({ label: f.path, icon: <Icon name="artifact" />, onSelect: () => void openPath(f.path) })),
  ];
}

/** Workspace file (relative path) — file links, tool rows, file tree, changes list. */
export function fileMenu(path: string, root: string | null, t: T, opts: { changed?: boolean; isDir?: boolean; inTree?: boolean; hostId?: string; line?: number | null; /** Markdown outside a conversation pane: preview / reveal / diff target this agent (lib/markdownOpenSource). */ source?: OpenSource } = {}): MenuEntry[] {
  const app = useApp.getState();
  const hostId = opts.hostId ?? agentHost(app);
  const abs = root ? `${root.replace(/[\\/]+$/, "")}${root.includes("\\") ? "\\" : "/"}${root.includes("\\") ? path.replace(/\//g, "\\") : path}` : null;
  const sessionId = app.selectedId;
  // Another agent's file (a side chat, a note): the 文件 tree and the diff view show the selected workspace only.
  const other = !!otherSource(opts.source);
  const preview = () => openPath(path, opts.line ?? null, "link", undefined, opts.source);
  return fileActions({
    hostId, path: abs ?? path, relativePath: path, line: opts.line, isDir: opts.isDir,
    zone: !opts.isDir && openInZoneEntry(preview),
    preview: opts.inTree ? undefined : preview, viewText: preview,
    revealTree: opts.inTree || other ? undefined : () => void revealInTree(path, opts.source),
    diff: opts.changed && !other ? () => void openGitDiff(path) : undefined,
    insert: sessionId ? () => app.insertIntoComposer(sessionId, `\`${path}\` `, "append") : undefined,
  }, t);
}

/**
 * A file link outside what the workspace `fs/file` serves (outside the agent's root, no known
 * root, `~` with an unknown home): the full path, copy, "show in folder" on the local host only,
 * and with `preview` (cutex fs-file-read, an absolute path) the side-pane preview by host path.
 */
export function outsideFileMenu(ref: FileRef, full: string, remote: boolean, t: T, preview?: (() => void) | null, hostId = agentHost(useApp.getState())): MenuEntry[] {
  const app = useApp.getState();
  // Older callers supplied only the remote flag: a focus-host fallback must
  // never reinterpret that remote path as a local one.
  const sourceHostId = remote && hostId === LOCAL_HOST_ID ? "unknown-remote" : hostId;
  const sessionId = app.selectedId;
  const path = ref.abs ?? ref.path;
  return [
    { label: full, hint: !ref.abs ? (preview ? undefined : t("menu.filePathIncomplete", { path })) : t(preview ? "menu.fileOutsideWorkspaceHost" : "menu.fileOutsideWorkspace"), note: true, disabled: true, onSelect: () => {} },
    "separator",
    ...fileActions({
      hostId: sourceHostId, path, line: ref.line, zone: preview && openInZoneEntry(preview),
      preview: preview ?? undefined, viewText: preview ?? undefined,
      insert: sessionId ? () => app.insertIntoComposer(sessionId, `\`${path}\` `, "append") : undefined,
    }, t),
  ];
}
