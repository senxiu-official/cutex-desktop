import { installDebugReactHook } from "../shared/debugReactHook";
import { installCommitCounter } from "../shared/commitCounter";
import { EventTiming, methodOfEvent } from "../shared/eventTiming";
import { DEBUG_CHANNEL, debugError, type DebugRequest } from "../shared/debug";
import { contextBridge, ipcRenderer, webUtils } from "electron";
import { MAX_FILE_SELECTION } from "../shared/fileUploads";
import { browserBridge } from "./browser";
import { BROWSER_NATIVE_CHANNEL } from "../shared/browserNativeTabs";
import { FRAMES_CHANNEL, type FrameRequest } from "../shared/frames";
import { MODULE_PACKS_CHANNEL, type ModulePacksRequest } from "../shared/modulePacks";
import { desktopTestPreset } from "../shared/desktopInstall";
import { MODULE_DEV_CHANNEL, type ModuleDevRequest } from "../shared/moduleDev";
import { MODULE_DATA_CHANNEL, type ModuleDataRequest } from "../shared/moduleData";
import { DESK_PET_CHANNEL, type DeskPetRequest } from "../shared/deskPet";
import { VOICE_CHANNEL, type VoiceRequest } from "../shared/voice";
import { KNOWN_ISSUES_CHANNEL, type KnownIssuesRequest } from "../shared/knownIssues";
import { GPU_STATUS_CHANNEL, type GpuStatusRequest } from "../shared/gpuStatus";
import { FONT_PACK_CHANNEL, type FontPackRequest } from "../shared/fontCatalog";
import { DIRECTOR_AVATARS_CHANNEL, type DirectorAvatarsRequest } from "../shared/directorAvatars";
import { PORTRAIT_COLLECTIONS_CHANNEL, type PortraitCollectionsRequest } from "../shared/portraitCollections";
import { ICON_PACK_CHANNEL, type IconPackRequest } from "../shared/iconPacks";
import { PORTRAIT_PACKS_CHANNEL, type PortraitPacksRequest } from "../shared/portraitPacks";
import { UNINSTALL_CHANNEL, type UninstallRequest } from "../shared/uninstall";
import {
  EVENT_CHANNEL,
  HOST_METHOD_NAMES,
  HOST_TAGGED_EVENTS,
  INVOKE_CHANNEL,
  SHELL_CHANNEL,
  UPDATE_CHANNEL,
  WINDOW_CHANNEL,
  type DaemonApi,
  type DesktopApi,
  type DesktopEvents,
  type HostTag,
  type InvokeMethod,
  type PreloadBridge,
  type ShellRequest,
  type UpdateRequest,
} from "../shared/ipc";

// A one-time main-owned flag, including reloads after changing the setting.
let debugEnabled = ipcRenderer.sendSync(DEBUG_CHANNEL) === true;
// React commit counts for freeze records (shared/commitCounter): before any renderer bundle; the debug hook wraps it.
try {
  contextBridge.executeInMainWorld({ func: installCommitCounter });
} catch {
  // Evidence only: a page without it has no commit counts.
}
if (debugEnabled) contextBridge.executeInMainWorld({ func: installDebugReactHook });
function invoke(channel: string, ...args: unknown[]): ReturnType<typeof ipcRenderer.invoke> {
  const call = ipcRenderer.invoke(channel, ...args);
  if (!debugEnabled || channel === DEBUG_CHANNEL) return call;
  return call.catch((error: unknown) => {
    const method = typeof args[0] === "string" ? args[0] : String((args[0] as { op?: string } | undefined)?.op ?? "request");
    void ipcRenderer.invoke(DEBUG_CHANNEL, { op: "report", entries: [debugError(error, `${channel}.${method}`)] } satisfies DebugRequest).catch(() => {});
    throw error;
  });
}

const METHODS: InvokeMethod[] = [
  "hosts",
  "sshConfigHosts",
  "addSshHost",
  "importSshHostToken",
  "pairSshHost",
  "setSshConnectAs",
  "updateSshHost",
  "removeSshHost",
  "switchHost",
  "setScope",
  "reconnectHost",
  "connectHost",
  "setHostAutoConnect",
  "setHostAppearance",
  "saveHostGroups",
  "testHost",
  "setHostStartOn",
  "sshPrompts",
  "answerSshPrompt",
  "identityState",
  "profileLinkState", "syncProfileLinks", "resetProfileLinks",
  "exportIdentity",
  "importIdentity",
  "copyIdentityKey",
  "importIdentityKey",
  "setIdentityName",
  "copyProfileToHost",
  "daemonState",
  "browseDirs",
  "approvals",
  "approvalsPage",
  "decideApproval",
  "approvalRules",
  "confirmApprovalRule",
  "createApprovalRule",
  "patchApprovalRule",
  "deleteApprovalRule",
  "approvalRuleAudit",
  "storage",
  "storageRefresh",
  "storageItems",
  "storageCleanupPreview",
  "storageCleanupExecute",
  "storageCleanupHistory",
  "storageCleanupRun",
  "storageDefaultDirectories",
  "setStorageDefaultDirectories",
  "archiveLocation",
  "setArchiveLocation",
  "archivePreview",
  "archiveStart",
  "archiveJobs",
  "archiveJob",
  "workspaceMigrationPreview",
  "workspaceMigrationStart",
  "workspaceMigrationJob",
  "workspaceMigrationCancel",
  "storageTempRoot",
  "storageTempRootRebind",
  "storageTempRootResetSessions",
  "storageDirectoryRoot",
  "storageDirectoryRootRebind",
  "archivedWorkspaces",
  "archivedWorkspace",
  "archivedWorkspaceScan",
  "archivedWorkspaceCancelScan",
  "runtimePackages",
  "runtimePackageRun",
  "startRuntimePackageRun",
  "revertRuntimePackageRun",
  "directorRotations",
  "directorRotation",
  "startDirectorRotation",
  "cancelDirectorRotation",
  "continueDirectorRotation",
  "stuckBusMessages",
  "discardStuckBusMessage",
  "messageEndFollowUp",
  "delegationUpgradeSnapshot",
  "delegationUpgradeAction",
  "delegationUpgradeApproval",
  "delegationContinuationResume",
  "delegationContinuationApprovals",
  "delegationContinuationDecision",
  "delegationRoutingApprovals",
  "delegationUpgradeOperation",
  "delegationRetirementReview",
  "closeBusMessage",
  "busMessageEvidence",
  "busMessages",
  "interactionHistoryPage",
  "runtimes",
  "runtimePrunePlan",
  "cancelRuntimePrunePlan",
  "textRewrite",
  "cancelTextRewrite",
  "structuredTextRewrite",
  "textRewriteTemplates",
  "createTextRewriteTemplate",
  "patchTextRewriteTemplate",
  "deleteTextRewriteTemplate",
  "textRewriteRoute",
  "patchTextRewriteRoute",
  "featureProfiles",
  "createFeatureProfile",
  "patchFeatureProfile",
  "deleteFeatureProfile",
  "testFeatureProfile",
  "pruneRuntimes",
  "claudeAccounts",
  "addProfileVariant",
  "patchProfileVariant",
  "deleteProfileVariant",
  "createClaudeAccount",
  "renameClaudeAccount",
  "setClaudeAccountKey",
  "deleteClaudeAccount",
  "checkClaudeAccount",
  "antigravityStatus",
  "refreshAntigravityStatus",
  "kimiAccounts",
  "createKimiAccount",
  "renameKimiAccount",
  "deleteKimiAccount",
  "checkKimiAccount",
  "logoutKimiAccount",
  "startKimiLogin",
  "kimiLogin",
  "cancelKimiLogin",
  "profileQuotaDetail",
  "patchAgentSecurity",
  "sidebar",
  "sidebarLoadArchived",
  "sidebarPeek",
  "sessionWork",
  "bootstrap",
  "createAgent",
  "abandonAgentCreate",
  "createHumanSession",
  "renameFormalAgent",
  "promoteQuickChat",
  "worktrees",
  "registerExternalWorktree",
  "formalNameHistory",
  "patchNewThreadDefaults",
  "services",
  "registerService",
  "patchService",
  "serviceEligibleOwners",
  "deleteService",
  "serviceAction",
  "openService",
  "serviceLogs",
  "serviceNotificationSettings",
  "setServiceNotificationSettings",
  "serviceNotificationHistory",
  "patchServicesSettings",
  "profileAccount",
  "profileLogin",
  "profileLoginStatus",
  "profileLoginCancel",
  "profileLogout",
  "notificationLevel",
  "setNotificationLevel",
  "history",
  "historyMedia",
  "eventBlob",
  "receivedImage",
  "imageAction",
  "subscribe",
  "notesList", "notesGet", "notesCreate", "notesUpdate", "notesDelete",
  "sideOpen", "sideList", "sideRead", "sideSend", "sideInterrupt", "sideRespond", "sideClose",
  "sessionSearch", "sessionSearchTurn",
  "paScopeRules", "paScopeRulesSave", "paProjectScope", "paProjectScopeSave", "projectAssistingAssistants", "paProjectFolders", "paProjectFoldersSave", "paProjectActions", "paOwnerSettings", "paOwnerSettingsSave", "paProjectScopeEffective", "paProjectRules", "paProjectRulesSave", "paProjectRulesPreview", "paProjectRulesConfirmMigration", "paProjectRulesResolution", "paProjectRulesRestorePreview", "paProjectRulesRestore", "paRemoteOverview", "paRemoteProjects", "paRemoteRequestDecision", "paRemoteExpiredDecision", "paCommunications", "paCommunicationsPatch", "paCommunicationsRecent", "paBrief", "paBriefSchedule", "paReminderCreate", "ownerPinCreate",
  "paCreateOptions", "paList", "paGet", "paCreate", "paUpdate", "paArchive", "paRestore", "paAgenda", "paAudit", "paRequests", "paRequest", "paConfirm", "paCancel",
  "paOwnerRequests", "paNotes", "paNoteDelete", "paTemplates", "paTemplateConfirm", "paTemplateStop", "paTemplateRuns", "paOwnSchedules", "paOwnScheduleUpdate", "paOwnScheduleDelete", "paOwnScheduleRuns", "paCalendar", "paCalendarImport", "paCalendarClear", "paCalendarSubscription", "paCalendarSubscriptionSet", "paCalendarSubscriptionSync", "paCalendarSubscriptionRemove",
  "unsubscribe",
  "submit",
  "interrupt",
  "listModels",
  "updateThreadSettings",
  "compactThread",
  "profileQuota",
  "profileResetCredits",
  "consumeResetCredit",
  "profileResetSchedule",
  "saveProfileResetSchedule",
  "mentionGrantResolve",
  "mentionGrantPrepare",
  "mentionGrantList",
  "mentionGrantGet",
  "mentionGrantRevoke",
  "mentionGrantSubmission",
  "createProfile",
  "profilePresets",
  "startDefaultClaudeLogin",
  "cancelDefaultClaudeLogin",
  "profileLoginHints",
  "checkProfileKey",
  "duplicateProfile",
  "ccSwitchImportList",
  "ccSwitchImport",
  "deleteProfile",
  "accountCleanup",
  "readRateLimits",
  "windowsSandboxReadiness",
  "setupWindowsSandbox",
  "quotaConfig",
  "putQuotaConfig",
  "capabilities",
  "usage",
  "usagePrices",
  "usagePricePeriods",
  "quotaHistory",
  "quotaAttribution",
  "putUsagePrices",
  "guidesPreferences",
  "putGuidesPreferences",
  "usageSources",
  "addUsageSource",
  "patchUsageSource",
  "deleteUsageSource",
  "rescanUsageSource",
  "fsDir",
  "fsFile",
  "hostFile",
  "fsSearch",
  "gitStatus",
  "gitDiff",
  "watchWorkspace",
  "unwatchWorkspace",
  "terminalList",
  "terminalCreate",
  "terminalAttach",
  "terminalDetach",
  "terminalInput",
  "terminalResize",
  "terminalKill",
  "codexRequest",
  "skillArchives",
  "archiveSkill",
  "restoreSkill",
  "runtimeSkills",
  "previewSkillCopy",
  "copySkill",
  "managedMcp",
  "switchProfile",
  "profileSwitchGroups",
  "changeProfileSwitchGroup",
  "sameServiceTargets",
  "previewSameServiceSwitch",
  "submitSameServiceSwitch",
  "sameServiceReceipt",
  "sessionAction",
  "reapproveSessionPaths",
  "openExternal",
  "openServiceExternal",
  "pickFolder",
  "revealPath",
  "revertHistory",
  "incomingReview",
  "prepareRevert",
  "confirmRevert",
  "closeRevertReview",
  "reviewIncoming",
  "setIncomingHold",
  "filesRevert",
  "forkSession",
  "forkPreview",
  "deleteSession",
  "projectRead",
  "operatorAction",
  "operatorRuntimeNotice",
  "projectMutation",
  "projectDeletePreview",
  "projectDeleteAction",
  "projectDelete",
  "projectLifecycle",
  "projectBatchRunControl",
  "projectBatchControl",
  "projectBatchLease",
  "projectIconPicture",
  "putProjectIconPicture",
  "projectPresentation",
  "memberScopes",
  "memberScopeSet",
  "projectMemory",
  "projectMemoryFile",
  "projectMemoryWrite",
  "projectMemoryDelete",
  "projectMemoryVersions",
  "projectMemoryVersion",
  "projectMemoryVersionAction",
  "projectMemoryRewindRelease",
  "projectMcp",
  "setProjectMcp",
  "agentMcp",
  "setAgentMcpDisabled",
  "registeredMcp",
  "registerMcpService",
  "setRegisteredMcpGrants",
  "deleteMcpService",
  "registeredMcpAudit",
  "setAgentRegisteredMcp",
  "revertMemberSettings",
  "asks",
  "ask",
  "askIdLookup",
  "askAnswer",
  "artifact",
  "artifactStoreList",
  "artifactStoreGet",
  "artifactStoreContent",
  "artifactStoreDiff",
  "artifactStoreReaders",
  "artifactStoreNotifyReaders",
  "artifactStoreResolve",
  "artifactStoreUsage",
  "artifactStorePublish",
  "artifactStorePatch",
  "artifactStoreDelete",
  "alarms",
  "cancelAlarm",
  "ownerPins",
  "ownerPinUpdate",
  "ownerPinAnswer",
  "workflowRuns",
  "workflowRun",
  "workflowRunAction",
  "restoreCandidates",
  "idleRuntimes",
  "stopIdle",
  "dismissRestoreCandidates",
  "quotaAutoContinue",
  "setQuotaAutoContinue",
  "cancelQuotaAutoContinue",
  "setQuotaAutoContinueSetting",
  "quotaAutoContinueDefaults",
  "setQuotaAutoContinueGlobal",
  "setQuotaAutoContinueAccount",
  "quotaGuards",
  "changeQuotaGuard",
  "peers",
  "createPeerInvite",
  "addPeer",
  "applyPeerOwnHost",
  "revertPeerOwnHost",
  "confirmOwnerPair",
  "upgradeOwnerPair",
  "patchPeer",
  "deletePeer",
  "peerInflight",
  "peerTellUsage",
  "peerAgents",
  "peerAudit",
  "patchPeersSettings",
  "users",
  "createUser",
  "patchUser",
  "deleteUser",
  "bindUserToken",
  "bindUserPeer",
  "patchUsersSettings",
  "usersMe",
  "patchUsersMe",
  "usersMeDevices",
  "usersMeRemoveDevice",
  "agentAvatarPicture",
  "peerAgentAvatarPicture",
  "putAgentAvatar",
  "userAvatar",
  "userLayout",
  "putUserLayout",
  "putLayoutPointer",
  "userHome",
  "putUserHome",
  "homeCover",
  "putHomeCover",
  "deleteHomeCover",
  "serviceTile",
  "serviceTileImage",
  "putUserPersonKeys",
  "ackTokenPersonChange",
  "upgradeStatus",
  "upgradeCheck",
  "upgradeStage",
  "upgradeApply",
  "upgradeCancel",
  "upgradeRollback",
  "upgradeRuns",
  "upgradeRun",
  "patchUpgradeSettings",
  "hostServiceInfo",
  "hostOwner",
  "setOwnerPerson",
  "clearOwnerPerson",
  "components",
  "componentAction",
  "componentConfigure",
  "componentIndexCheck",
  "hostMaintenance",
  "hostMaintenanceStart",
  "hostMaintenanceCommand",
  "hostMaintenanceGrant",
  "hostUpgrade",
  "hostUpgradeCheck",
  "hostUpgradeStart",
  "hostUpgradeOperation",
  "hostUpgradeCancel",
  "runtimeSetup",
  "runtimeSetupAction",
  "askCommand",
  "askDispose",
  "ownerDispositionSupport",
  "jobCloseFollowUp",
  "jobs",
  "jobServiceCapabilities",
  "cancelJob",
  "jobOutput",
  "markExternalJob",
  "inboundMail",
  "putInboundMail",
  "testInboundMail",
  "deleteInboundMail",
  "nciVerification",
  "putNciVerification",
  "deleteNciVerification",
  "generateNciKey",
  "nciHelper",
  "saveNciHelper",
  "agendaSettings",
  "setAgendaSettings",
  "agendas",
  "agenda",
  "agendaEvents",
  "agendaAction",
  "agendaLookup",
  "memberRequests",
  "setMemberRequestsEnabled",
  "workModesList",
  "workModesHistory",
  "workModesDetail",
  "workModesChange",
  "workModesPreview",
  "workModesIsolation",
  "workModesResolve",
  "workModesTraffic",
  "workModesReason",
  "workModesCards",
  "workModesAct",
  "quotaAlertMode",
  "setQuotaAlertMode",
  "profileQuotaAlerts",
  "setProfileQuotaAlert",
  "projectProfileScope",
  "setProjectProfileScope",
  "ownerVariables",
  "externalSubagent",
  "ownerVariablesSettings",
  "ownerVariableDefine",
  "ownerVariableEdit",
  "ownerVariableDelete",
  "ownerVariableRestore",
  "ownerVariableWrite",
  "ownerVariableNotices",
  "chatBubbles",
  "chatBubbleBytes",
  "importChatBubble",
  "pickChatBubbleFiles",
  "importChatBubbleFile",
  "deleteChatBubble",
  "userAppearance",
  "setUserAppearance",
  "bubbleColors",
  "setBubbleColors",
  "subAgentThread",
  "searchThread",
  "backgroundTerminals",
  "terminateBackgroundTerminal",
  "stopClaudeTask",
  "directorScopeCandidates",
  "directorReviewContent",
  "projectDirector",
  "directorHandovers",
  "directorStartReviews",
  "decideDirectorItem",
  "approveDirectorScope",
  "projectEvents",
  "projectBackground",
  "watchProjectEvents",
  "unwatchProjectEvents",
  "panConnection",
  "panConfigure",
  "panDisconnect",
  "panAuthStart",
  "panAuthPoll",
  "panAuthCode",
  "panFiles",
  "panSearch",
  "panMeta",
  "panDownloads",
  "panStartDownload",
  "panDownloadAction",
  "watchPan",
  "unwatchPan",
  "putUserInstructions",
  "userInstructions",
  "agentHarness",
  "claudeCodeSources",
  "claudeRuntime",
  "repinClaudeRuntime",
  "acpRuntime",
  "repinAcpRuntime",
  "sessionSkills",
  "claudeModelStatus",
  "forkReminder",
  "setForkReminder",
  "sessionSandboxExtras",
  "setSessionSandboxExtras",
  "claudePermissionRules",
  "setClaudePermissionRules",
  "claudeSkillsImportList",
  "importClaudeSkills",
  "patchSettings",
  "patchProxySettings",
  "projectWorkspaceRoot",
  "setProjectWorkspaceRoot",
  "getSettings",
  "createPairingCode",
  "pairingInvites",
  "createPairingInvite",
  "cancelPairingInvite",
  "relayPairing",
  "setRelayPairing",
  "approvePairingRequest",
  "relayEnrollments",
  "approveRelayEnrollment",
  "relayCertificates",
  "revokeRelayCertificate",
  "denyPairingRequest",
  "clientTokens",
  "revokeClientToken",
  "renameClientToken",
  "updateClientToken",
  "ownerNewDevices",
  "ackOwnerNewDevice",
  "attention",
  "attentionRead",
  "attentionDismiss",
  "onlineClients",
  "closeOnlineClient",
  "resetModel",
  "deleteModel",
  "patchModel",
  "discoverModels",
  "profileModels",
  "profileAutoPick",
  "patchProfile",
  "profileImage",
  "putProfileImage",
  "getProfile",
  "listProfiles",
  "inputGet", "inputList", "inputHold", "inputSkipWait", "inputRetry", "inputInterruptSend", "inputInterruptStatus", "inputDismiss", "inputDispose", "inputLeaseRelease", "queueMerge",
  "queueList",
  "queueUpdate",
  "queueRemove",
  "queuePromote",
  "queueMergeInsert",
  "queueMove",
  "queueYield",
  "queueResume",
  "asksPause",
  "asksResume",
  "agentPause",
  "agentResume",
  "stopTurn",
  "respond",
  "threadGoal",
  "setThreadGoal",
  "clearThreadGoal",
  "startReview",
  "collaborationModes",
  "setMemoryMode",
  "resetMemory",
  "experimentalFeatures",
  "setExperimentalFeature",
  "saveMarkdown",
  "pickImages",
  "readPickedImage",
  "releasePickedImages",
  "ownerNotifications",
  "ownerNotificationsPage",
  "ownerNotifyAction",
  "safetyCheckDecide",
  "patchOwnerNotify",
  "ownerNotifyAgent",
  "patchOwnerNotifyAgent",
  "notificationLevels",
  "patchNotificationLevels",
  "evaluateNotification",
];

type Listener = (payload: unknown) => void;
type HostBinding = import("../shared/hosts").HostBinding;
type HostsState = import("../shared/hosts").HostsState;
const listeners = new Map<string, Set<Listener>>();
/**
 * Per host: the connection (routing epoch) the renderer has seen (multi-host RFC §5). A call carries
 * its target host's binding; main admits it only for that exact connection (C-011 per host).
 */
const bindings = new Map<string, HostBinding>();
let observedHosts: HostsState | null = null;
let observation = 0;
let deliveringHosts = false;
const HOST_METHOD_SET: ReadonlySet<string> = new Set(HOST_METHOD_NAMES);
const TAGGED: ReadonlySet<string> = new Set(HOST_TAGGED_EVENTS);

const epochsOf = (state: HostsState | null) => new Map((state?.hosts ?? []).map((h) => [h.id, h.conn?.epoch ?? null] as const));
/** epochsOf(observedHosts), kept with it: a tagged event reads it instead of rebuilding the map (audit FS-04). */
let observedEpochs: Map<string, string | null> = new Map();

function deliverHosts(payload: HostsState): void {
  const revision = ++observation;
  const before = epochsOf(observedHosts);
  const after = epochsOf(payload);
  // Reentrant requests to a host whose connection changed must fail closed while the UI / store
  // resets; hosts whose connection did not change keep working.
  for (const [id, epoch] of bindings) if (after.get(id) !== epoch.epoch || before.get(id) !== epoch.epoch) bindings.delete(id);
  observedHosts = payload;
  observedEpochs = after;
  // Nested delivery invalidates the outer reset. Leave authorization closed until a fresh
  // explicit handshake/event can deliver one coherent host snapshot to every listener.
  if (deliveringHosts) {
    bindings.clear();
    return;
  }
  const callbacks = listeners.get("hostsState");
  const failures: unknown[] = [];
  deliveringHosts = true;
  try {
    // Listeners are isolated: one that throws must neither starve the others of the new host
    // nor leave every daemon call failing until the next host event. Main still admits each
    // request against the target host's current routing epoch.
    for (const listener of [...(callbacks ?? [])]) {
      try { listener(payload); } catch (error) { failures.push(error); }
      if (revision !== observation) break;
    }
  } finally { deliveringHosts = false; }
  // A nested newer notification wins (it left every binding closed).
  if (revision === observation && callbacks?.size)
    for (const host of payload.hosts) if (typeof host.conn?.epoch === "string" && host.conn.epoch) bindings.set(host.id, { hostId: host.id, epoch: host.conn.epoch });
  // Still surface listener bugs to the caller (renderer error log), after authorizing.
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "hostsState listeners failed");
}

/** The binding of the focus host, marked as a focus call (none while a host notification is being delivered). */
const focusBinding = (): HostBinding | null => {
  const binding = deliveringHosts || !observedHosts ? undefined : bindings.get(observedHosts.active);
  return binding ? { ...binding, focus: true } : null;
};

const userGesture = () => (globalThis as { navigator?: { userActivation?: { isActive: boolean } } }).navigator?.userActivation?.isActive === true;

const api = Object.fromEntries(
  METHODS.map((method) => [method, async (...args: unknown[]) => {
    if (method === "startDefaultClaudeLogin" && !userGesture()) return false;
    const before = observation;
    if (HOST_METHOD_SET.has(method)) {
      const result = await invoke(INVOKE_CHANNEL, method, args, null);
      if (method === "hosts") {
        // The explicit startup handshake also updates the renderer before authorizing its API.
        // A late handshake may not replace a newer event or implicitly authorize an old intent.
        if (before === observation) deliverHosts(result);
        return observedHosts ?? result;
      }
      return result;
    }
    // Daemon call on the focus host: main refuses it, or its reply, once the focus moved or that
    // host reconnected ("host switched", HostBinding.focus).
    return invoke(INVOKE_CHANNEL, method, args, focusBinding());
  }]),
) as unknown as DesktopApi;

const DAEMON_METHODS = METHODS.filter((method) => !HOST_METHOD_SET.has(method));
const hostApis = new Map<string, DaemonApi>();
/** Daemon calls bound to one host's current connection (no focus check: background work of that host). */
function apiFor(hostId: string): DaemonApi {
  let hostApi = hostApis.get(hostId);
  if (!hostApi) {
    hostApi = Object.fromEntries(
      DAEMON_METHODS.map((method) => [method, (...args: unknown[]) => {
        if (method === "startDefaultClaudeLogin" && !userGesture()) return Promise.resolve(false);
        return invoke(INVOKE_CHANNEL, method, args, deliveringHosts ? null : (bindings.get(hostId) ?? null));
      }]),
    ) as unknown as DaemonApi;
    hostApis.set(hostId, hostApi);
  }
  return hostApi;
}

// Delivery timing for freeze records (shared/eventTiming): main stamps each send; per frame, the events before it.
const eventTiming = new EventTiming();
// The page's frame and visibility (the preload is typed without the DOM library).
const page = globalThis as unknown as {
  requestAnimationFrame?(run: () => void): number;
  cancelAnimationFrame?(id: number): void;
  document?: { visibilityState: string; addEventListener(type: string, listener: () => void): void };
};
let frameBatch = 0;
let frameFirst = 0;
let frameAsk = 0;
function noteFrameWait(now: number): void {
  if (page.document && page.document.visibilityState !== "visible") return;
  if (frameBatch++ > 0) return;
  frameFirst = now;
  try {
    if (!page.requestAnimationFrame) throw new Error("no frames");
    frameAsk = page.requestAnimationFrame(() => {
      frameAsk = 0;
      const at = Date.now();
      eventTiming.frame(at, frameBatch, at - frameFirst);
      frameBatch = 0;
    });
  } catch {
    frameBatch = 0;
  }
}
// A hidden page draws no frame: the wait would count the hidden time. Dropped; the next event after showing asks again.
page.document?.addEventListener("visibilitychange", () => {
  if (page.document?.visibilityState === "visible" || !frameAsk) return;
  page.cancelAnimationFrame?.(frameAsk);
  frameAsk = 0;
  frameBatch = 0;
});

ipcRenderer.on(EVENT_CHANNEL, (_event, name: string, payload: unknown, sentAt?: unknown) => {
  if (name === "debug" && payload && typeof payload === "object" && "state" in payload) debugEnabled = (payload as { state: { enabled?: boolean } }).state.enabled === true;
  if (name === "hostsState") return deliverHosts(payload as HostsState);
  // An event of a connection the renderer has not seen yet, or of one already replaced: dropped
  // (the matching hostsState starts that host over anyway).
  if (TAGGED.has(name)) {
    const tag = payload as Partial<HostTag> | null;
    const binding = typeof tag?.hostId === "string" ? bindings.get(tag.hostId) : undefined;
    const seen = typeof tag?.hostId === "string" ? observedEpochs.get(tag.hostId) : undefined;
    if (!tag || (binding?.epoch ?? seen) !== tag.epoch) return;
  }
  const callbacks = listeners.get(name);
  const at = Date.now();
  const began = performance.now();
  try {
    // Keep delivery synchronous. One faulty subscriber must not starve unrelated consumers.
    let failures: unknown[] | undefined;
    for (const listener of callbacks ?? []) {
      try { listener(payload); } catch (error) { (failures ??= []).push(error); }
    }
    if (failures?.length === 1) throw failures[0];
    if (failures) throw new AggregateError(failures, `${name} listeners failed`);
  } finally {
    eventTiming.event(at, name, methodOfEvent(payload), typeof sentAt === "number" ? sentAt : null, performance.now() - began, callbacks?.size ?? 0);
    noteFrameWait(at);
  }
});

// A native drop is consumed synchronously by React's handler in this turn. The isolated world
// owns the File and never exposes its path or accepts a caller-supplied one.
let iconDrop = "";
type NativeDrop = {
  isTrusted: boolean;
  dataTransfer?: { files: ArrayLike<File> };
  target?: { closest?(selector: string): unknown };
};
const dropWindow = globalThis as { addEventListener?(type: "drop", handler: (event: NativeDrop) => void, capture: boolean): void };
dropWindow.addEventListener?.("drop", event => {
  iconDrop = "";
  const files = event.dataTransfer?.files;
  if (!event.isTrusted || !event.target?.closest?.("[data-icon-drop]") || files?.length !== 1) return;
  try { iconDrop = webUtils.getPathForFile(files[0]!); } catch { return; }
  setTimeout(() => { iconDrop = ""; }, 0);
}, true);

const bridge: PreloadBridge = {
  imageCache: {
    state: () => invoke("cutex-desktop:image-cache", { op: "state" }),
    configure: (settings) => invoke("cutex-desktop:image-cache", { op: "configure", settings }),
    clear: () => invoke("cutex-desktop:image-cache", { op: "clear" }),
  },
  debug: {
    initiallyEnabled: debugEnabled,
    state: () => invoke(DEBUG_CHANNEL, { op: "state" } satisfies DebugRequest),
    enable: value => invoke(DEBUG_CHANNEL, { op: "enable", value } satisfies DebugRequest),
    save: () => invoke(DEBUG_CHANNEL, { op: "save" } satisfies DebugRequest),
    reveal: () => invoke(DEBUG_CHANNEL, { op: "reveal" } satisfies DebugRequest),
    devtools: () => invoke(DEBUG_CHANNEL, { op: "devtools" } satisfies DebugRequest),
    report: entries => invoke(DEBUG_CHANNEL, { op: "report", entries } satisfies DebugRequest),
  },
  browser: browserBridge({ invoke: (channel, request, binding) => invoke(channel, request, binding), invokeNative: request => invoke(BROWSER_NATIVE_CHANNEL, request), binding: hostId => deliveringHosts ? null : bindings.get(hostId) ?? null, subscribe: listener => bridge.on("browserEvent", listener), subscribeIdentities: listener => bridge.on("browserIdentityEvent", listener) }),
  api,
  apiFor,
  frames: {
    prepareArtifactPage: (input, deskId) => invoke(FRAMES_CHANNEL, { op: "artifactPage", hostId: input.hostId, artifactId: input.artifactId, version: input.version, ...(input.large ? { large: true } : {}), ...(deskId === undefined ? {} : { deskId }) } satisfies FrameRequest),
    prepareFilePage: (input, deskId) => invoke(FRAMES_CHANNEL, { op: "filePage", hostId: input.hostId, path: input.path, ...(input.scope ? { scope: { kind: input.scope.kind, id: input.scope.id } } : {}), ...(input.large ? { large: true } : {}), ...(deskId === undefined ? {} : { deskId }) } satisfies FrameRequest),
    release: (id) => invoke(FRAMES_CHANNEL, { op: "release", id } satisfies FrameRequest),
    page: (id, call) => invoke(FRAMES_CHANNEL, { op: "page", id, call } satisfies FrameRequest),
    pageDataUsage: () => invoke(FRAMES_CHANNEL, { op: "pageDataUsage" } satisfies FrameRequest),
    pageDataClear: (hostId, artifactId) => invoke(FRAMES_CHANNEL, { op: "pageDataClear", hostId, artifactId } satisfies FrameRequest),
  },
  moduleDev: {
    state: () => invoke(MODULE_DEV_CHANNEL, { op: "state" } satisfies ModuleDevRequest),
    setEnabled: (enabled) => invoke(MODULE_DEV_CHANNEL, { op: "setEnabled", enabled } satisfies ModuleDevRequest),
    addFolder: () => invoke(MODULE_DEV_CHANNEL, { op: "addFolder" } satisfies ModuleDevRequest),
    removeFolder: (folder) => invoke(MODULE_DEV_CHANNEL, { op: "removeFolder", folder } satisfies ModuleDevRequest),
    report: (folder, rev, error) => invoke(MODULE_DEV_CHANNEL, { op: "report", folder, rev, error } satisfies ModuleDevRequest),
    onState: (listener) => bridge.on("moduleDev", listener),
  },
  moduleData: {
    read: (id, path) => invoke(MODULE_DATA_CHANNEL, { op: "read", id, path } satisfies ModuleDataRequest),
    write: (id, path, data) => invoke(MODULE_DATA_CHANNEL, { op: "write", id, path, data } satisfies ModuleDataRequest),
    remove: (id, path) => invoke(MODULE_DATA_CHANNEL, { op: "remove", id, path } satisfies ModuleDataRequest),
    list: (id, path) => invoke(MODULE_DATA_CHANNEL, { op: "list", id, path } satisfies ModuleDataRequest),
    usage: (id) => invoke(MODULE_DATA_CHANNEL, { op: "usage", id } satisfies ModuleDataRequest),
    pick: (id, filters) => invoke(MODULE_DATA_CHANNEL, { op: "pick", id, filters } satisfies ModuleDataRequest),
    save: (id, data, suggestedName, filters) => invoke(MODULE_DATA_CHANNEL, { op: "save", id, data, suggestedName, filters } satisfies ModuleDataRequest),
    folders: () => invoke(MODULE_DATA_CHANNEL, { op: "folders" } satisfies ModuleDataRequest),
    clear: (id) => invoke(MODULE_DATA_CHANNEL, { op: "clear", id } satisfies ModuleDataRequest),
  },
  modulePacks: {
    testPreset: desktopTestPreset(process.argv),
    seedBundled: id => invoke(MODULE_PACKS_CHANNEL, { op: "seedBundled", id } satisfies ModulePacksRequest),
    state: () => invoke(MODULE_PACKS_CHANNEL, { op: "state" } satisfies ModulePacksRequest),
    check: () => invoke(MODULE_PACKS_CHANNEL, { op: "check" } satisfies ModulePacksRequest),
    checkOffline: () => invoke(MODULE_PACKS_CHANNEL, { op: "checkOffline" } satisfies ModulePacksRequest),
    installMissing: ({ id, version, serial, offline }) => invoke(MODULE_PACKS_CHANNEL, { op: "installMissing", id, version, serial, offline } satisfies ModulePacksRequest),
    undoInstall: ({ id, installId }) => invoke(MODULE_PACKS_CHANNEL, { op: "undoInstall", id, installId } satisfies ModulePacksRequest),
    install: (input) => invoke(MODULE_PACKS_CHANNEL, { op: "install", id: input.id, ...(input.version !== undefined ? { version: input.version } : {}), ...(input.allowOlder ? { allowOlder: true } : {}) } satisfies ModulePacksRequest),
    remove: (input) => invoke(MODULE_PACKS_CHANNEL, { op: "remove", id: input.id } satisfies ModulePacksRequest),
    installLocal: () => invoke(MODULE_PACKS_CHANNEL, { op: "installLocal" } satisfies ModulePacksRequest),
    allowLocal: (input) => invoke(MODULE_PACKS_CHANNEL, { op: "allowLocal", allow: input.allow } satisfies ModulePacksRequest),
    localFailed: (input) => invoke(MODULE_PACKS_CHANNEL, { op: "localFailed", id: input.id, version: input.version, reason: input.reason } satisfies ModulePacksRequest),
    onState: (listener) => bridge.on("modulePacks", listener),
  },
  deskPet: {
    state: () => invoke(DESK_PET_CHANNEL, { op: "state" } satisfies DeskPetRequest),
    start: (labels) => invoke(DESK_PET_CHANNEL, { op: "start", labels } satisfies DeskPetRequest),
    stop: () => invoke(DESK_PET_CHANNEL, { op: "stop" } satisfies DeskPetRequest),
    set: (patch) => invoke(DESK_PET_CHANNEL, { op: "set", patch } satisfies DeskPetRequest),
    tick: (tick) => invoke(DESK_PET_CHANNEL, { op: "tick", ...tick } satisfies DeskPetRequest),
    reloadArt: () => invoke(DESK_PET_CHANNEL, { op: "reloadArt" } satisfies DeskPetRequest),
    openFolder: () => invoke(DESK_PET_CHANNEL, { op: "openFolder" } satisfies DeskPetRequest),
    preview: (id) => invoke(DESK_PET_CHANNEL, { op: "preview", id } satisfies DeskPetRequest),
    follow: (family) => invoke(DESK_PET_CHANNEL, { op: "follow", family } satisfies DeskPetRequest),
    onState: (listener) => bridge.on("deskPet", listener),
    onOpenSettings: (listener) => bridge.on("deskPetOpenSettings", () => listener()),
  },
  voice: {
    state: () => invoke(VOICE_CHANNEL, { op: "state" } satisfies VoiceRequest),
    status: (hostId, sessionId) => invoke(VOICE_CHANNEL, { op: "status", hostId, sessionId } satisfies VoiceRequest),
    start: (hostId, sessionId, agentName) => invoke(VOICE_CHANNEL, { op: "start", hostId, sessionId, agentName: agentName ?? null } satisfies VoiceRequest),
    stop: () => invoke(VOICE_CHANNEL, { op: "stop" } satisfies VoiceRequest),
    setMuted: (muted) => invoke(VOICE_CHANNEL, { op: "mute", muted } satisfies VoiceRequest),
    setDevice: (deviceId) => invoke(VOICE_CHANNEL, { op: "device", deviceId } satisfies VoiceRequest),
    dismiss: () => invoke(VOICE_CHANNEL, { op: "dismiss" } satisfies VoiceRequest),
    onState: (listener) => bridge.on("voice", listener),
  },
  knownIssues: {
    get: (refresh) => invoke(KNOWN_ISSUES_CHANNEL, { op: "get", refresh: refresh === true } satisfies KnownIssuesRequest),
  },
  gpuStatus: {
    get: () => invoke(GPU_STATUS_CHANNEL, { op: "get" } satisfies GpuStatusRequest),
    claimNotice: () => invoke(GPU_STATUS_CHANNEL, { op: "claimNotice" } satisfies GpuStatusRequest),
    onChange: (listener) => bridge.on("gpuStatus", listener),
  },
  fontPack: {
    state: () => invoke(FONT_PACK_CHANNEL, { op: "state" } satisfies FontPackRequest),
    import: () => invoke(FONT_PACK_CHANNEL, { op: "import" } satisfies FontPackRequest),
    remove: (id) => invoke(FONT_PACK_CHANNEL, { op: "remove", id } satisfies FontPackRequest),
    openFolder: () => invoke(FONT_PACK_CHANNEL, { op: "openFolder" } satisfies FontPackRequest),
    download: () => invoke(FONT_PACK_CHANNEL, { op: "download" } satisfies FontPackRequest),
    cancelDownload: () => invoke(FONT_PACK_CHANNEL, { op: "cancelDownload" } satisfies FontPackRequest),
    onState: (listener) => bridge.on("fontPack", listener),
  },
  directorAvatars: {
    list: () => invoke(DIRECTOR_AVATARS_CHANNEL, { op: "list" } satisfies DirectorAvatarsRequest),
    openFolder: () => invoke(DIRECTOR_AVATARS_CHANNEL, { op: "openFolder" } satisfies DirectorAvatarsRequest),
  },
  portraitCollections: {
    state: () => invoke(PORTRAIT_COLLECTIONS_CHANNEL, { op: "state" } satisfies PortraitCollectionsRequest),
    check: () => invoke(PORTRAIT_COLLECTIONS_CHANNEL, { op: "check" } satisfies PortraitCollectionsRequest),
    install: theme => invoke(PORTRAIT_COLLECTIONS_CHANNEL, { op: "install", theme } satisfies PortraitCollectionsRequest),
    retry: () => invoke(PORTRAIT_COLLECTIONS_CHANNEL, { op: "retry" } satisfies PortraitCollectionsRequest),
  },
  iconPacks: {
    list: () => invoke(ICON_PACK_CHANNEL, { op: "list" } satisfies IconPackRequest),
    image: version => invoke(ICON_PACK_CHANNEL, { op: "image", version } satisfies IconPackRequest),
    choose: (kind, replace) => invoke(ICON_PACK_CHANNEL, { op: "choose", kind, replace } satisfies IconPackRequest),
    finish: (token, apply) => invoke(ICON_PACK_CHANNEL, { op: "finish", token, apply } satisfies IconPackRequest),
    drop: replace => {
      const path = iconDrop;
      iconDrop = "";
      return path ? invoke(ICON_PACK_CHANNEL, { op: "drop", path, replace } satisfies IconPackRequest) : Promise.resolve({ error: "invalid" as const });
    },
    group: (pack, entry, group) => invoke(ICON_PACK_CHANNEL, { op: "group", pack, entry, group } satisfies IconPackRequest),
    remove: (pack, entry) => invoke(ICON_PACK_CHANNEL, { op: "remove", pack, entry } satisfies IconPackRequest),
  },
  portraitPacks: {
    list: () => invoke(PORTRAIT_PACKS_CHANNEL, { op: "list" } satisfies PortraitPacksRequest),
    openFolder: () => invoke(PORTRAIT_PACKS_CHANNEL, { op: "openFolder" } satisfies PortraitPacksRequest),
    image: (ref, kind) => invoke(PORTRAIT_PACKS_CHANNEL, { op: "image", pack: ref.pack, theme: ref.theme, stem: ref.stem, kind } satisfies PortraitPacksRequest),
  },
  on(event, listener) {
    const set = listeners.get(event) ?? new Set();
    set.add(listener as Listener);
    listeners.set(event, set);
    return () => set.delete(listener as Listener);
  },
  platform: process.platform,
  eventTiming: { summary: (start, end) => (typeof start === "number" && typeof end === "number" ? eventTiming.summary(start, end) : null) },
  window: {
    control: (action, deskId) => invoke(WINDOW_CHANNEL, "control", deskId === undefined ? action : { action, deskId }),
    desk: {
      ticket: (deskId) => invoke(WINDOW_CHANNEL, "desk", { op: "ticket", ...(deskId === undefined ? {} : { deskId }) }),
      popoutTicket: () => invoke(WINDOW_CHANNEL, "desk", { op: "popoutTicket" }),
      focus: (deskId) => invoke(WINDOW_CHANNEL, "desk", { op: "focus", deskId }),
      close: (deskId) => invoke(WINDOW_CHANNEL, "desk", { op: "close", deskId }),
      setOnTop: (deskId, on) => invoke(WINDOW_CHANNEL, "desk", { op: "setOnTop", deskId, on }),
    },
    setChrome: (colors) => invoke(WINDOW_CHANNEL, "chrome", colors),
    setBackground: (color) => invoke(WINDOW_CHANNEL, "background", color),
    setScheme: (scheme) => invoke(WINDOW_CHANNEL, "scheme", scheme),
    state: (deskId) => invoke(WINDOW_CHANNEL, "state", deskId),
    // Windows and Linux draw their own buttons (components/WindowControls; owner 2026-12-02); macOS keeps the traffic lights.
    nativeControls: process.platform === "darwin" ? "left" : null,
  },
  shell: {
    remoteCopies: (request) => shellInvoke({ op: "remoteCopies", request }),
    // Never `addPaths` from the page: a path reaches main only from a File the owner dropped / pasted (addFiles).
    fileUploads: (request) => {
      if (!request || typeof request !== "object" || (request as { kind?: unknown }).kind === "addPaths") return Promise.reject(new Error("invalid file upload request"));
      return shellInvoke({ op: "fileUploads", request });
    },
    addFiles: (hostId, sessionId, files) => {
      if (!Array.isArray(files)) return Promise.reject(new Error("invalid file upload request"));
      if (files.length > MAX_FILE_SELECTION) return Promise.reject(new Error("file_selection_too_many"));
      const paths = files.flatMap((file) => {
        try { const p = file instanceof File ? webUtils.getPathForFile(file) : ""; return p ? [p] : []; } catch { return []; }
      });
      return shellInvoke({ op: "fileUploads", request: { kind: "addPaths", hostId, sessionId, paths } });
    },
    filePathInfo: (hostId, path) => shellInvoke({ op: "filePathInfo", hostId, path }),
    filePath: (hostId, path, action) => shellInvoke({ op: "filePath", hostId, path, action }),
    state: () => shellInvoke({ op: "state" }),
    keepAliveSignals: () => shellInvoke({ op: "keepAliveSignals" }),
    setCloseBehavior: (value) => shellInvoke({ op: "setCloseBehavior", value }),
    loginItem: () => shellInvoke({ op: "loginItem" }),
    setLoginItem: (enabled, startHidden) => shellInvoke({ op: "setLoginItem", enabled, startHidden }),
    setAppIcon: (id) => shellInvoke({ op: "setAppIcon", id }),
    ensureAppearance: (id) => shellInvoke({ op: "ensureAppearance", id }),
    setLocale: (value) => shellInvoke({ op: "setLocale", value }),
    setTerms: (value) => shellInvoke({ op: "setTerms", value }),
    setAttention: (count) => shellInvoke({ op: "setAttention", count }),
    setUpdateCheckMinutes: (value) => shellInvoke({ op: "setUpdateCheckMinutes", value }),
    setUpdateProxy: (value) => shellInvoke({ op: "setUpdateProxy", value }),
    logError: (entry) => shellInvoke({ op: "logError", ...entry }),
    openLogs: () => shellInvoke({ op: "openLogs" }),
    openUpdateLog: () => shellInvoke({ op: "openUpdateLog" }),
    openQuickstart: () => shellInvoke({ op: "openQuickstart" }),
    quit: () => shellInvoke({ op: "quit" }),
    rendererReady: () => shellInvoke({ op: "rendererReady" }),
    setZoom: (factor) => shellInvoke({ op: "setZoom", factor }),
    setNotifyOff: (value) => shellInvoke({ op: "setNotifyOff", value }),
    alertDisplays: () => shellInvoke({ op: "alertDisplays" }),
    setAlertDisplay: (value) => shellInvoke({ op: "setAlertDisplay", value }),
    popoutDisplays: () => shellInvoke({ op: "popoutDisplays" }),
    setPopoutDisplay: (value) => shellInvoke({ op: "setPopoutDisplay", value }),
    notify: (notification) => shellInvoke({ op: "notify", notification }),
    eventAlert: (alert) => shellInvoke({ op: "eventAlert", alert }),
    retractAlerts: (retract) => shellInvoke({ op: "retractAlerts", retract }),
    setAllowRemoteClose: (value) => shellInvoke({ op: "setAllowRemoteClose", value }),
    setMemoryHost: (value) => shellInvoke({ op: "setMemoryHost", value }),
    setMultiWindow: (value) => shellInvoke({ op: "setMultiWindow", value }),
    migrateMultiWindow: (value) => shellInvoke({ op: "migrateMultiWindow", value }),
    remoteClose: () => shellInvoke({ op: "remoteClose" }),
    answerRemoteClose: (action) => shellInvoke({ op: "answerRemoteClose", action }),
    boardWasUsed: () => shellInvoke({ op: "boardWasUsed" }),
  },
  update: {
    state: () => invoke(UPDATE_CHANNEL, { op: "state" } satisfies UpdateRequest),
    check: () => invoke(UPDATE_CHANNEL, { op: "check" } satisfies UpdateRequest),
    apply: () => invoke(UPDATE_CHANNEL, { op: "apply" } satisfies UpdateRequest),
    restartToRecover: () => invoke(UPDATE_CHANNEL, { op: "restartToRecover" } satisfies UpdateRequest),
    setChannel: (channel: string) => invoke(UPDATE_CHANNEL, { op: "setChannel", channel } satisfies UpdateRequest),
    requestOldReleases: () => invoke(UPDATE_CHANNEL, { op: "requestOldReleases" } satisfies UpdateRequest),
    deleteOldReleases: () => invoke(UPDATE_CHANNEL, { op: "deleteOldReleases" } satisfies UpdateRequest),
  },
  uninstall: {
    preview: () => invoke(UNINSTALL_CHANNEL, { op: "preview" } satisfies UninstallRequest),
    execute: (selection) => invoke(UNINSTALL_CHANNEL, { op: "execute", selection } satisfies UninstallRequest),
  },
};

function shellInvoke<T>(request: ShellRequest): Promise<T> {
  return invoke(SHELL_CHANNEL, request) as Promise<T>;
}

contextBridge.exposeInMainWorld("cutex", bridge);

export type { DesktopEvents };
