import { localInstanceMatches } from "./localHost";
import { CORE_NAME } from "../shared/brand";
import { LocalClaudeLogin } from "./firstChatClaude";
import { CHECK_KEY, LOGIN_HINTS, type KeyCheckRequest } from "../shared/firstChat";
import { checkBody, checkResult, loginHintsOf } from "./firstChat";
import { aliasFieldsOf } from "@cutex-desktop/cutex-client/models";
import type { ForkReminderPut } from "../shared/forkReminder";
import { validReminderLimit } from "../shared/sessionFork";
import { attachmentUuid } from "@cutex-desktop/cutex-client/attachmentRefs";
import { asMentionGrantsSubmit, mentionGrantErrorOf, mentionGrantsApi, MENTION_GRANT_FAILURE, MENTION_GRANTS_FEATURE, type GrantAgent, type GrantIntent, type GrantResource, type GrantState } from "@cutex-desktop/cutex-client/mentions";
import { jobListExtras } from "../shared/jobList";
import { readSubAgentThread, type SubAgentReadMode } from "../shared/subagentRead";
import { INTERACTION_HISTORY_FEATURE, INTERACTION_PAGE_LIMIT, INTERACTION_TURN_CHUNK, hasInteractionHistory, type InteractionHistoryRequest } from "../shared/interactionHistory";
import type { InteractionHistoryPage } from "@cutex-desktop/protocol";
import { currentImageCache } from "./imageCache";
import { portraitThemeFeatures, prepareProfilePortraitPatch, ProfilePortraitThemeError, PROFILE_PORTRAIT_THEME_32_FEATURE, type ProfilePortraitThemeProblem } from "../shared/profilePortraitThemes";
import { isPortraitThemeKey } from "../shared/portraitDefaults";
import type { ProjectWorkspaceRootView, ProfilePatchResult, AskIdLookup, AskIdLookupHit, JobListParams, ThreadSettingsUpdateResult } from "../shared/ipc";
import { daemonFetch } from "./daemonFetch";
import { version as desktopBuild } from "../../package.json";
import { SharedReads, eventChangesSharedReads } from "./sharedReads";
import { collectOwnerPages, ownerPageQuery } from "./ownerStorePages";
import { NOTIFICATION_PAGES_FEATURE, type ApprovalPage, type OwnerStorePageQuery } from "../shared/notificationPaging";
import { BACKGROUND_WORK_METHOD, BackgroundWorkProjection, backgroundWorkChange } from "../shared/backgroundWork";
import { CLAUDE_DIAGNOSTICS_METHOD, claudeDiagnosticsChange } from "../shared/claudeDiagnostics";
import { OUTCOME_UNKNOWN, projectActionIdOf } from "../shared/projectMutationAction";
import { accountCleanup } from "./accountCleanup";
import { ACCOUNT_CLEANUP_FEATURE, type CleanupRequest } from "../shared/accountCleanup";
import { actionRequest, deleteFailure, readPreview, readReceipt, type ProjectDeleteActionResult, type ProjectDeletePreview, type ProjectDeletePreviewResult, type ProjectDeleteRequest, type ProjectDeleteResult } from "../shared/projectDelete";
import { COMPONENT_NAME_RE, readRuntimeSetup, readUninstallBlock, RUNTIME_SETUP_PATH, setupPath, validSetupPaths, VERSION_RE, type SetupRequest, type RuntimeSetup, type SetupQuery } from "../shared/runtimeSetup";
import { readDelegationUpgrade, executeDelegationUpgrade, projectDelegationApproval, readContinuationResume, readContinuationApprovals, decideContinuation } from "../shared/delegationUpgradeAdapter";
import { checkLifecycleRequest, controlOutcome, runControlRequest, writeErrorOutcome, type RunControlWrite, type WriteOutcome } from "../shared/projectBatchOutcome";
import { SidebarReadCache, SidebarRefresh } from "./sidebarReadCache";
import { SessionDeltaCatalog } from "./sessionDeltaCatalog";
import { hostBusyRetryDelay, retryableHostBusy, retryableSteerPreflight, withHostBusyRetry, withSteerPreflightRetry } from "../shared/queueSteerRetry";
import { hostBusyActionWire } from "../shared/hostBusyAction";
import { ownerJoinIntent } from "../shared/ownerJoin";
import { interruptSendSelection } from "../shared/interruptSendSelection";
import { fullTextReference, needsFullTextRepair, hydrateFullText } from "./liveFullText";
import { OperatorRestartNotices, projectOperatorRuntimeNotice } from "./operatorRestart";
import { projectOperatorMembers } from "../shared/projectOperatorMembers";
import { AGENT_PAUSE_METHOD, AGENT_RESUME_METHOD, type AgentPauseResult } from "../shared/agentPause";
import type { IncomingReviewApi, IncomingPage, IncomingQuery, PrepareRevert, ConfirmRevert, CloseReview, ReviewIncoming, SetIncomingHold } from "../shared/incomingReview";
import { isMemoryActionId, isOpaqueId, memoryVersionSearch, type MemoryReceipt, type MemoryRewindRelease, type MemoryVersionDetail, type MemoryVersionPage, type MemoryVersionQuery, type MemoryVersionResult } from "../shared/memoryRevert";
import type { EventEnvelope, SessionResource } from "@cutex-desktop/protocol";
import { readProjectOperators } from "./projectOperators";
import { forkPreview, forkRequestParams, forkResult, requestIdOf, worktreeOf } from "./sessionFork";
import { worktreeListPath, worktreeRowOf, worktreeRowsOf, type ExternalWorktreeRequest, type WorktreeFilter, type WorktreeRow } from "@cutex-desktop/cutex-client/worktrees";
import { agentMcpView, projectMcpView, type AgentMcpResult, type AgentMcpView, type ProjectMcpResult } from "../shared/sessionMcp";
import { definitionProblems, parseAuditPage, parseGrant, parseRegisteredState, parseService, type RegisteredMcpAuditPage, type RegisteredMcpDefinition, type RegisteredMcpGrant, type RegisteredMcpResult, type RegisteredMcpService, type RegisteredMcpState } from "../shared/registeredMcp";
import type { ConfirmRegister } from "./registeredMcpPrompt";
import { MEMBER_SETTINGS_REVERT, type MemberSettingsRevertResult } from "../shared/memberSettings";
import { FILES_REVERT_METHOD, filesRevertFailure, filesRevertPlan, type FilesRevertRequest, type FilesRevertResult } from "../shared/filesRevert";
import { localFileAction } from "./localFiles";
import { remoteCopyTransport } from "./remoteCopyTransport";
import { fileAttachmentsForSubmit, fileAttachmentsSent } from "./fileUploadsIpc";
import type { CopySource } from "../shared/remoteCopies";
import type { SessionForkRequest, SessionForkResult, SessionForkPreviewRequest } from "../shared/sessionFork";
import { storageApi } from "./storage";
import { storageCleanupApi } from "./storageCleanup";
import { storageLocationsApi } from "./storageLocations";
import type { DefaultDirectoryChanges } from "../shared/storageLocations";
import { archivedWorkspacesApi } from "./archivedWorkspaces";
import type { StorageCleanupPreviewRequest, StorageCleanupExecuteRequest } from "../shared/storageCleanup";
import type { StorageItemQuery } from "../shared/storage";
import type { ApprovalRuleAuditPage, ApprovalRuleDraft, ApprovalRuleMutation, ApprovalRulesView, ProjectPresentationUpdate } from "../shared/ipc";
import { readAgentPicture, withPictureAvatar, withPictureAvatars } from "./agentAvatarPictures";
import { ARTIFACT_RAW_DOWNLOAD, NOT_MODIFIED, PICTURE_VERSION, type SessionAvatarUpload, type SessionAvatarUploadResult } from "@cutex-desktop/cutex-client";
import { directorScopeCandidates, directorReviewContent, projectDirector, directorHandovers, directorStartReviews, decideDirectorItem, approveDirectorScope, type DirectorFence, type DirectorScope } from "@cutex-desktop/cutex-client";
import { appWindows } from "./appWindows";
import { downloadFilename, downloadFilters } from "../shared/downloadFilename";
import { createHash, randomUUID } from "node:crypto";
import { promoteDoneOf, QUICK_CHAT_PROMOTE_FEATURE, QUICK_CHAT_PROMOTE_FLAG, validPromoteRequest, validPromoteTarget, type PromoteRequest, type PromoteResult } from "../shared/quickChatPromote";
import { pinnedModelWire } from "../shared/pinnedModel";
import { directoryRootWire } from "../shared/directoryRootBlock";
import { runtimeUnreachableWire } from "../shared/runtimeUnreachable";
import { creatorPathsWire, reapproveFailureWire, validReapproveTarget, withoutCreatorPathsDetail, type ReapprovePathsResult } from "../shared/creatorPaths";
import { FORMAL_RENAME_FEATURE, FORMAL_RENAME_FLAG, holderIds, restoreNameWire, nameHistoryPath, validRenameRequest, validRenameTarget, type FormalRenameRequest, type FormalRenameResult, type NameHistoryEvent, type NameHistoryPage } from "../shared/agentRename";
import type { HostProxyPatch } from "../shared/proxy";
import { traceSendStage } from "../shared/sendTrace";
import { fastTierOf, speedTiersOf } from "../shared/fastMode";
import { logError } from "./errorLog";
import { imageActionBytes, mediaReadRequest, withoutLiveImages } from "./eventMedia";
import { EVENT_MEDIA_BLOBS_FEATURE, MAX_EVENT_MEDIA_BYTES, mediaRecord, parseCutexBlobRef, parseCutexMediaRef } from "../shared/mediaBlobs";
import type { HistoryMediaExpected, HistoryMediaPayload, ImageActionInput, ImageActionResult } from "../shared/ipc";
import { RecentFeedTraffic, submitHttpTraceBuffer } from "./sendDiagnostics";
import { notesApi, sideApi } from "./notesSideApi";
import { sessionSearchApi } from "./sessionSearchApi";
import { personalAssistantsApi } from "./personalAssistantsApi";
import { AttentionFeed } from "./attentionFeed";
import { ATTENTION_BATCH, isAttentionAgentId, isItemKey, isThrough, readAttentionSnapshot, type AttentionResult, type AttentionSnapshot } from "../shared/attention";
import type { PaAgendaQuery, PaCalendarClear, PaCalendarImport, PaCalendarSubscriptionSet, PaCalendarSubscriptionRemove, PaCancelInput, PaConfirmInput, PaCreateInput, PaNoteDelete, PaNotesQuery, PaOwnerRequestsQuery, PaRequestsQuery, PaTemplateConfirmInput, PaTemplateStopInput, PaUpdateInput, PaOwnScheduleUpdate, PaOwnScheduleDelete } from "../shared/personalAssistants";
import { PA_PARITY_FEATURE, paProjectCreationSelection, type PaProjectCreationSelection } from "../shared/personalAssistants";
import type { SessionSearchQuery } from "../shared/sessionSearch";
import type { ExportReply, ImportReply } from "./profileTransfer";
import { remoteJobsApi } from "./remoteJobsApi";
import { chatBubblesApi } from "./chatBubblesApi";
import { agendasApi } from "./agendasApi";
import { memberRequestsApi } from "./memberRequestsApi";
import { quotaAlertsApi } from "./quotaAlertsApi";
import { profileScopeApi } from "./profileScopeApi";
import { sameServiceApi } from "./sameServiceApi";
import { SAME_SERVICE_FEATURE, type SwitchGroupWrite } from "../shared/sameService";
import { ownerVariablesApi } from "./ownerVariablesApi";
import { externalSubagent } from "./externalSubagent";
import { workModesApi, type WorkModeMethods } from "./workModesApi";
import { WORK_MODES_FEATURE, WORK_MODES_FLAG } from "../shared/workModes";
/** 构筑's capability: the boolean `workModesV1` is exactly true (features or top level); nothing else counts. */
const workModesOn = (caps: CapabilitiesView): boolean =>
  caps.features?.[WORK_MODES_FLAG] === true || (caps as { [WORK_MODES_FLAG]?: unknown })[WORK_MODES_FLAG] === true;
import { followPanEvents, panApi } from "./panApi";
import { TextRewrites, type RewriteOwner } from "./textRewrite";
import type { TextRewriteRequest } from "../shared/textRewrite";
import {
  isRewriteTemplateId, parseRewriteGlobalRouteReply, parseRewriteTemplateList, parseRewriteTemplateReply, rewriteGlobalRouteBody, rewriteTemplateCreateBody, rewriteTemplatePatchBody,
  type RewriteTemplate, type RewriteTemplateCreate, type RewriteTemplatePatch, type RewriteTemplateRoute, type StructuredRewriteRequest,
} from "../shared/textRewriteV2";
import { featureProfileCreateBody, featureProfilePatchBody, featureProfileTestBody, isFeatureProfileId, parseFeatureProfileList, parseFeatureProfileReply, parseFeatureProfileTestResult, type FeatureProfile, type FeatureProfileCreate, type FeatureProfileListView, type FeatureProfilePatch, type FeatureProfileTestRequest, type FeatureProfileTestResult } from "../shared/featureProfiles";
import { BAIDU_PAN_FEATURE, type PanAppInput, type PanDownloadAction, type PanDownloadRequest } from "../shared/baiduPan";
import type { InboundMailInput, MarkExternalInput, NciVerificationInput } from "../shared/remoteJobs";
import type { AppearanceUser, BubbleColorsPatch, UserAppearancePatch } from "../shared/chatBubbles";
import type { NoteCreate, NotesQuery, NoteUpdate } from "../shared/notes";
import type { SideMessageInput, SideOpenInput, SideReply } from "../shared/sideChat";
import { readFile, writeFile } from "node:fs/promises";
import { PickedImageReads } from "./pickedImageReads";
import { MAX_IMAGE_SELECTION } from "../shared/fileUploads";
import { basename, extname, isAbsolute } from "node:path";
import { app, BrowserWindow, ClipboardItem, clipboard, dialog, nativeImage, shell } from "electron";
import { hostname } from "node:os";
import { approvalClientFacts } from "../shared/approvalOrigin";
import {
  CLIENT_INSTANCE_ID,
  messageSettlementCloseBody,
  messageSettlementEvidenceBody,
  CutexApiError,
  upgradeRefusalOf,
  CutexClient,
  CutexUnreachableError,
  EventFeed,
  LIVE_DELTAS_FEATURE,
  openStream,
  ProjectEventFollower,
  projectBackground,
  projectEventsPage,
  type StreamHandle,
  type DaemonEndpoint,
  PROFILE_IMAGE_KINDS,
  PROFILE_IMAGE_MAX_BYTES,
  type AvatarContentType,
  type ProfileImageKind,
} from "@cutex-desktop/cutex-client";
import type { IdleRuntimes, StopIdleRequest, StopIdleResult } from "../shared/stopIdle";
import type { ProjectBackground, ProjectEventPage, ProjectEventsQuery, ProjectEventsResult, ProjectEventsWatch } from "../shared/projectEvents";
import { BOUNDED_BUS_FEATURE } from "../shared/boundedBus";
/** cutex capability: history reads may return media as `cutex-media:` references (design 025). */
const HISTORY_MEDIA_REFS = "history-media-refs";
import type { AdmissionRef, GuidesPreferences, HostSessionRow, SessionList, OwnerNotification, OwnerNotificationList, OwnerNotifyFilter, OwnerNotifySettingsPatch, ProjectsResponse, QueueItem, QueueMoveResult, QueueYieldResult } from "@cutex-desktop/protocol";
import { OWNER_INGRESS, OWNER_INGRESS_ALL, supportsIngressSubmit, SAFETY_CHECK_DISMISS, SAFETY_CHECK_GRANT } from "@cutex-desktop/protocol";
import { asRecord, isNotificationId, sanitizeOwnerNotifyPatch } from "../shared/ownerNotify";
import { sanitizeOwnerNotifyAgentPatch, validAgentId, type OwnerNotifyAgentPatch, type OwnerNotifyAgentView } from "../shared/ownerNotifyAgent";
import { ASK_DISPOSE_OUTCOMES, CONNECTION_CHANGED, jobCanCloseFollowUp, OWNER_DISPOSITION_UNSUPPORTED, ownerDispositionFeatureList, ownerDispositionSupport, type AskDisposeOutcome, type AskDisposeResult, type MessageEndFollowUpRequest, type MessageEndFollowUpResult, type OwnerDispositionSupport, type OwnerMessageSettlement } from "../shared/ownerDispositions";
import { asDecision, asLevelsView, sanitizeEvaluate, sanitizeLevelsPatch, type NotificationDecision, type NotificationEvaluateRequest, type NotificationLevelsPatch, type NotificationLevelsView } from "../shared/notificationLevels";
import { OWNER_REPLY_MAX, type OwnerNotifyAction, type OwnerNotifyResult, type SafetyCheckDecision, type SafetyCheckResult } from "../shared/ipc";
import type {
  CollaborationModeListResponse,
  CollaborationModeMask,
  ConfigReadResponse,
  ExperimentalFeatureListResponse,
  ModelListResponse,
  ReviewStartResponse,
  ReviewTarget,
  ThreadGoal,
  ThreadGoalClearResponse,
  ThreadGoalGetResponse,
  ThreadGoalSetResponse,
  ThreadGoalStatus,

} from "@cutex-desktop/protocol/codex/v2";
import type { ThreadMemoryMode } from "@cutex-desktop/protocol/codex";
import { checkDefaultsPatch } from "../shared/sessionDefaults";
import { GEMINI_AUTHORITY_METHOD, checkGeminiAuthorityParams } from "../shared/geminiAuthority";
import { AUTO_ONLINE_METHOD, checkAutoOnlineParams } from "../shared/autoOnline";
import { OWNER_START_LOCK_METHOD, checkOwnerStartLockParams } from "../shared/ownerStartLock";
import { ownerIngressWaitMessage } from "../shared/ipcInput";
import { MAX_IMAGE_BYTES, SESSION_ACTION_METHODS, type DaemonApi, type DirBrowse, type ExtraInput, type ExperimentalFeaturesView, type PickedImage, type QueuePromoteResult, type SessionActionMethod, type SubmitOptions, type ThreadSearchHit, type ThreadSearchPage } from "../shared/ipc";
import { ASK_COMMAND_METHODS, type ArtifactView, type AskAnswerPage, type AskCommandMethod, type AskDetail, type AskFilter, type AskSummary } from "../shared/ipc";
import type { JobListPage, JobOutputPage, JobResult, JobRow, JobServiceCapabilities, JobStream } from "../shared/ipc";
import { dataUrlImage, sanitizeExtraInput, uploadKind } from "../shared/input";
import { shownSessions } from "../shared/hiddenSessions";
import { queueMoveErrorKind, queueMoveErrorMessage } from "../shared/queueMove";
import { queueSteerBusyDetail, queueSteerErrorDetail, queueSteerErrorKind, queueSteerShownKind, queueSteerErrorMessage, queueSteerRawDetail, type QueueSteerErrorKind } from "../shared/queueSteer";
import { imageDeliveryOf } from "../shared/imageDelivery";
import { mergeableOwnerItem, mergeQueueInputs, planQueueMerge, queueMergeErrorMessage, type QueueMergeResult } from "../shared/queueMerge";
import { RUNTIME_PRUNE_PLAN_TIMEOUT, type RuntimesWire } from "../shared/runtimes";
import type { HostServiceInfo, UpgradeApplyRequest, UpgradeResult, UpgradeRollbackRequest, UpgradeRollbackResult, UpgradeRun, UpgradeSettings, UpgradeSettingsPatch, UpgradeStaging, UpgradeStatus } from "../shared/backendUpgrade";
import { checkMaintenanceCommand, checkMaintenanceGrant, checkMaintenanceStart, isMaintenanceId, MAINTENANCE_PATH, readHostMaintenance, readMaintenanceGrant, readMaintenanceReceipt, type HostMaintenance, type MaintenanceGrant, type MaintenanceReceipt, type MaintenanceResult } from "../shared/hostMaintenance";
import { checkHostUpgradeLookup, isHostUpgradePending, checkHostUpgradeStart, HOST_UPGRADE_PATH, isHostUpgradeId, isHostUpgradeRequestId, readHostUpgrade, readHostUpgradeOperation, readHostUpgradeReceipt, type HostUpgradeOperation, type HostUpgradeReceipt, type HostUpgradeView } from "../shared/hostUpgrade";
import { COMPONENT_INDEX_CHECK_PATH, COMPONENT_NAME, componentConfigureBody, readComponentOperation, readComponentsList, sourceOnlyOffer, type ComponentAction, type ComponentRefusal, type ComponentConfigureRequest, type ComponentResult, type ComponentsList } from "../shared/components";
import { consumeErrorOf, consumeResultOf, resetCreditsViewOf, validIdempotencyKey, type ResetConsumeResult, type ResetCreditsView } from "../shared/resetCredits";
import { resetScheduleBody, resetScheduleViewOf, type ResetSchedulePolicy, type ResetScheduleView } from "../shared/resetCreditSchedule";
import { effortFallbackOf, permissionFallbackOf, validActionId, type CreateAbandonResult } from "../shared/createAbandon";
import { autoPickPreviewOf, autoPickQuery, profilePickOf } from "../shared/profileAutoPick";
import { credentialSourceBody, profileApiKey, variantBaseUrl, variantAddBody, variantIdOf, variantPatchBody, type ProfileRuntimeVariant, type VariantResult } from "../shared/profileVariants";
import { antigravityStatusOf, type AntigravityRefreshResult, type AntigravityStatus } from "../shared/antigravity";
import { kimiAccountCreateBody, kimiAccountId, kimiAccountRenameBody, kimiLoginId, type KimiAccount, type KimiAccountList, type KimiAccountRemoved, type KimiAccountRemoveResult, type KimiAccountResult, type KimiLogin, type KimiLoginResult } from "../shared/kimiAccounts";
import { claudeAccountCreateBody, claudeAccountId, claudeAccountKeyBody, claudeAccountRenameBody, DEFAULT_CLAUDE_ACCOUNT, writeOnlyApiKey, type ClaudeAccount, type ClaudeAccountCreate, type ClaudeAccountList, type ClaudeAccountRemoved, type ClaudeAccountRemoveResult, type ClaudeAccountResult, type ProfileQuotaDetail } from "../shared/claudeAccounts";
import { directorRotationBody, ROTATION_ID } from "../shared/directorRotation";
import { ccSwitchImportBody, type CcSwitchImportItem, type CcSwitchImportList, type CcSwitchImportResult } from "../shared/ccSwitchImport";
import { artifactContentQuery, artifactDiffQuery, artifactId, artifactListQuery, artifactNotifyVersion, artifactReadersQuery, type ArtifactNotifyReadersResult, type ArtifactReadersPage, artifactPatchBody, artifactPublishBody, artifactResolveBody, artifactVersionSel, type ArtifactContent, type ArtifactDeleteResult, type ArtifactDetail, type ArtifactDiff, type ArtifactList, type ArtifactListQuery, type ArtifactPatch, type ArtifactPatchResult, type ArtifactPublished, type ArtifactPublishRequest, type ArtifactPublishResult, type ArtifactResolveItem, type ArtifactSummary, type ArtifactUsage } from "../shared/artifactStore";
import { ALARM_ID, type AlarmCancelResult, type AlarmList, type AlarmView } from "../shared/alarms";
import { asOwnerPin, OWNER_PIN_ANSWER_NOTE_MAX, OWNER_PIN_ANSWER_TEXT_MAX, OWNER_PIN_ID, OWNER_PINS_MAX_LIMIT, type OwnerPinAnswerRequest, type OwnerPinChange, type OwnerPinList, type OwnerPinUpdateResult } from "../shared/ownerPins";
import { USAGE_SOURCE_ID, USAGE_SOURCE_KINDS, type UsageSource, type UsageSourceCreate, type UsageSourceDeleteResult, type UsageSourcePatch, type UsageSourceResult, type UsageSourcesView } from "../shared/usageSources";
import { SKILL_ARCHIVE_ID, type SkillArchiveList, type SkillArchiveRecord, type SkillArchiveResult } from "../shared/skillsArchive";
import { copyRequestBody, copySelectionBody, isSkillRuntime, validCopyRequest, validCopySelection, type RuntimeSkillList, type RuntimeSkillsAnswer, type SkillCopyAnswer, type SkillCopyPreview, type SkillCopyPreviewAnswer, type SkillCopyRequest, type SkillCopyResult, type SkillCopySelection, type SkillRuntime } from "../shared/runtimeSkills";
import { WORKFLOW_RUN_ID, type WorkflowRunAction, type WorkflowRunList, type WorkflowRunView } from "../shared/workflows";
import type { RestoreCandidates } from "../shared/runtimeRestore";
import type { QuotaContinueResult, QuotaContinueView, QuotaDefaults, QuotaDefaultsResult, QuotaSetting } from "../shared/quotaContinue";
import { parseQuotaGuardView, quotaGuardBody, type QuotaGuardChange, type QuotaGuardResult, type QuotaGuardView } from "../shared/quotaGuard";
import type { QuotaAttribution, QuotaHistory } from "../shared/quotaAttribution";
import type { OwnDeviceRevoked, OwnDevices, PeerBindingResult, SelfProfile, SelfProfilePatch, TokenBindingResult, UserCreate, UserPatch, UsersList, UsersResult, UsersSettings, UserWriteResult } from "../shared/users";
import type { HomeCoverUpload, HomeDoc, HomeImage, HomeResult, HomeView, ServiceTileAnswer } from "../shared/home";
import type { IdentityChallenge, IdentityClaimResult, PersonKeyInput, PersonKeysResult } from "../shared/personIdentity";
import { accessRefusalDetailsOf, canWriteProjectPicture, hostUserAccessOf, clientTokenUpdateBody, DEVICE_SCOPES, readDeviceScope, readIssuedVia, readOwnerNewDevices, userAccessOf, type ClientTokenUpdate, type ClientTokenUpdated, type DeviceScope, type OwnerDeviceAck, type OwnerNewDevice, type TokenPersonAckResult } from "../shared/users";
import { ownerPairEpochBody, ownerPairUpgradeBody, ownHostRevertBody, type OwnHostApplied, type OwnHostRevert, type OwnHostSource, PEER_ID, peerAddBody, peerInviteBody, peerPatchBody, peersSettingsBody, peerUsageQuery, type PeerUsage, type PeerUsagePage, type PeerUsageQuery, type PeerAgents, type PeerAuditEntry, type PeerInvite, type PeerList, type PeerPatch, type PeerResult, type PeersSettingsPatch, type PeerView } from "../shared/peers";
import { asStuckDiscarded, asStuckView, cleanMinAge, stuckDiscardRequest } from "../shared/agentBusStuck";
import { sanitizeLaunch, type NewThreadDefaultsPatch } from "../shared/launch";
import type { ClientState, OnlineClientView, RemoteCloseResult } from "../shared/remoteClose";
import { CLIENT_INSTANCE } from "./clientPresence";
import type { ClientTokenView, CreatedPairingInviteView, RelayPairingStatusView, PairingApproveResult, PairingApproveTexts, PairingCodeView, PairingInviteView, RelayApproveResult, RelayApproveTexts, RelayCertificateView, RelayEnrollmentPick, RelayEnrollmentView, RelayRevokeResult, RelayRevokeTexts, WindowsSandboxReadiness } from "../shared/ipc";
import { approvePairing, type PairingConfirm } from "./pairingInvites";
import { paCommId, paCommPatchBody, paCommQuery } from "../shared/paContacts";
import { approveRelayEnrollment, revokeRelayCertificate } from "./relayEnrollments";
import { windowsSandboxReadinessOf } from "../shared/windowsSandbox";
import { HOST_EVENT_SESSION_ID, localDaemonSetup, readHostOwner, type HostOwner } from "../shared/hosts";
import { isValidTokenId } from "../shared/hosts";
import { SERVICES_WORKERS_FEATURE, SERVICES_WORKERS_FLAG, servicesSettingsPatch } from "../shared/servicesSettings";
import { historyQuery, SERVICE_SLUG, settingsBody, type ServiceNotificationHistoryQuery } from "../shared/serviceNotificationQueries";
import type { ServiceNotificationConfiguration, ServiceNotificationPage, ServiceNotificationSettings } from "../shared/serviceNotifications";
import type { ClaudeRepinDone, ClaudeRepinResult, ClaudeRuntimeView } from "../shared/claudeRepin";
import type { AcpRepinDone, AcpRepinResult, AcpRuntimeView } from "../shared/acpRepin";
import { MEMBER_SCOPES_PATH, memberScopeRequest, parseMemberScopeRow, parseMemberScopes, type MemberScopeList, type MemberScopeRow } from "../shared/memberScope";
import { externalUrlAllowed, serviceDirectUrl } from "./browser/services";
import { pricePeriodParam, type PricePeriods } from "../shared/pricePeriods";
import type { AgentSecurityPatch, ApprovalDecision, ApprovalDecisionOrigin, ApprovalDecisionResult, ApprovalRecord, CutexRefusal, RuntimePackageRun, RuntimePackageRunResult, RuntimePackagesView, MutationResult, ProfileCreateBody, ProfilePreset, NotificationLevel, ProfileAccountView, ServiceView, ServicesList, ServicesSettings, ServicesSettingsPatch, ProfileLogin, TerminalSummary, ProjectMemoryMutation, ProjectMemoryView, ProjectMutationOperation, BackgroundTerminal, CapabilitiesView, CatalogModelPatch, GlobalSettings, ProfileDetail, ProfileItem, ProfileModelsView, ProfilePatch, UserInstructions, AgentHarnessPreview, ClaudeCodeSources, ClaudePermissionRules, ClaudeSkillsImportList, ClaudeSkillsImportResult, SessionSandboxExtras, SessionSandboxExtrasPatch, FsDir, FsFile, GitStatus, UsageDimension, UsagePrices, UsageReport, UsageSourceFilter, WorkspaceScope, DaemonState, DesktopApi, DaemonEvents, ModelOption, QuotaConfigView, QuotaGauge, ServerRequestReply, SidebarSnapshot, DirectorRotation, DirectorRotationResult, DirectorRotationStart, StuckBusDiscardRequest, StuckBusDiscardResult, StuckBusView } from "../shared/ipc";
import * as approvalRules from "./daemonApprovalRules";
import { confirmRevertBody, memoryFilePath, memoryRefusal, memoryVersionPath, memoryVersionRefusal } from "./daemonMemory";
import { artifactPublishRefusalOf, changedAtOf, changedOf, peersApiAbsent, profileOf, publicProfileItem, refusalOf } from "./daemonResponses";
import { CLAUDE_CREATE_CODES, CLAUDE_KEY_CODES, credentialRefusal, publicProfileLogin } from "./credentialFailures";

export { confirmRevertBody, memoryRefusal, memoryVersionRefusal } from "./daemonMemory";
export { peersApiAbsent } from "./daemonResponses";

// cutex-client SESSION_AVATAR_PICTURES_FEATURE / PEER_AGENT_AVATAR_PICTURES_FEATURE, spelled here like main's other
// capability names (the capability path also runs under tests that mock the client).
const SESSION_AVATAR_PICTURES_FEATURE = "session-avatar-pictures";
const PEER_AGENT_AVATAR_PICTURES_FEATURE = "peer-agent-avatar-pictures";
// Shared file transfer v1 (cutex-client fileTransfers), spelled here for the same reason; test/fileUploads pins them to the client's.
const FILE_TRANSFER_BINARY = "file-transfer-binary-v1";
const SESSION_FILE_ATTACHMENTS = "session-file-attachments-v1";
const ARTIFACT_BINARY_DOWNLOAD = "artifact-binary-download-v1";
const FILE_ATTACHMENTS_PER_MESSAGE = 8;

/** What a queue-steer refusal carries after its kind: the native refusal, or an unknown outcome's raw answer (详情). */
function steerErrorDetail(kind: QueueSteerErrorKind, error: CutexApiError): string {
  if (kind === "runtimeRefused") return queueSteerErrorDetail(error.details);
  // The code on the owner's line (feedback: unknown / not retryable answers show their code).
  if (kind === "notRetryable" || kind === "attachmentConflict") return error.code;
  if (kind === "unrecognized") {
    // An unknown steer_unavailable reason is the code the owner needs to quote (renderer queueSteerUnrecognizedCode).
    const reason = (error.details as { reason?: unknown } | null | undefined)?.reason;
    return queueSteerRawDetail(error.code === "steer_unavailable" && typeof reason === "string" ? `${error.message} (reason: ${reason})` : error.message, error.details);
  }
  return kind === "outcomeUnknown" ? queueSteerRawDetail(error.message, error.details) : "";
}

/** Keep protocol reason codes in diagnostics; never log input or native error messages. */
function logSteerFailure(method: string, sessionId: string, error: unknown, attempt?: number): void {
  if (!(error instanceof CutexApiError)) return;
  const details = error.details as { reason?: unknown; nativeError?: { code?: unknown }; resyncRequired?: unknown } | null | undefined;
  const reason = typeof details?.reason === "string" ? details.reason : "none";
  logError({ source: "queue-steer-preflight", method, sessionId, message: `${attempt ? "retrying a definite pre-send refusal" : "queue operation refused"} (${error.code}/${reason})`,
    code: error.code, reason: details?.reason, nativeCode: details?.nativeError?.code, resyncRequired: details?.resyncRequired === true,
    status: error.status, retryable: error.retryable, attempt });
}

/** The host connection changed while an owner disposition read its capabilities: nothing was sent; safe to try again. */
const CONNECTION_CHANGED_MESSAGE = "the host connection changed before this was sent; nothing was sent, try again";
function connectionChanged(): CutexRefusal {
  return { code: CONNECTION_CHANGED, message: CONNECTION_CHANGED_MESSAGE };
}

async function mutation(run: () => Promise<unknown>): Promise<MutationResult> {
  try {
    await run();
    return { ok: true };
  } catch (error) {
    const refusal = refusalOf(error);
    if (refusal) return { ok: false, error: refusal };
    throw error;
  }
}

export type DaemonEmit = <K extends keyof DaemonEvents>(event: K, payload: DaemonEvents[K]) => void;

/** Largest file uploaded as a session attachment (cutex `session-attachments` caps at 8 MiB). */
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
/** An artifact image is put together in main memory before it is cached; larger ones keep their windowed reads. */
const ARTIFACT_CACHE_MAX_BYTES = 64 * 1024 * 1024;
/** Read-only connection probes must not strand a host in `connecting` forever. */
const CONNECTION_READ_TIMEOUT_MS = 15_000;
// Only reads that may race the local stream's identity probe. Never defer writes,
// cancellation, subscriptions or a user gesture across a reconnect.
const LOCAL_RECHECK_READS = new Set<keyof DaemonApi>([
  "capabilities", "sidebar", "bootstrap", "history", "historyMedia", "eventBlob",
  "busMessages", "interactionHistoryPage", "inputGet", "inputList", "sessionWork", "sessionSearch",
]);

function localRecheck(signal: AbortSignal) {
  let finish!: (verified: boolean) => void;
  const verified = new Promise<boolean>(resolve => {
    // One budget for this probe, independent of the longer transport timeout.
    const timer = setTimeout(() => resolve(false), 1000);
    finish = ok => { clearTimeout(timer); resolve(ok); };
    signal.addEventListener("abort", () => finish(false), { once: true });
  });
  return { verified, finish };
}

/** Workspace watch: no message or keepalive (cutex: every 15 s) for this long = reconnect. */
const WATCH_IDLE_TIMEOUT_MS = 45_000;
/** Durable-change polling of a host not shown (DaemonService.setInView); shown hosts every 5 s. */
const OFF_VIEW_POLL_MS = 30_000;
const IMAGE_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp" };

/** Runtime-package runs for named agents (a retry of failed ones): a short list of session ids from the renderer, or none (= all). */
function checkAgentIds(agentIds: unknown): asserts agentIds is string[] | undefined {
  if (agentIds === undefined) return;
  if (!Array.isArray(agentIds) || agentIds.length === 0 || agentIds.length > 500 || !agentIds.every((id) => typeof id === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(id))) throw new Error("bad agent ids");
}

/**
 * Owns the connection to the active cutex daemon: the host-wide event feed (sidebar refresh) and
 * per-session feeds. Which daemon (local discovery or an SSH tunnel) is decided by `HostManager`,
 * which hands it an endpoint (`useEndpoint`). Implements the renderer-facing `DaemonApi`.
 */
/** How long main waits for `GET /v2/runtimes/prune`; the message is what the renderer sees (shared/runtimes.ts). */
const RUNTIME_PRUNE_PLAN_TIMEOUT_MS = 20_000;

/** `model/list` paging: rows per page and a stop after this many pages (a broken cursor cannot loop). */
const MODEL_LIST_PAGE = 200;
const MODEL_LIST_PAGES = 20;

export class DaemonService implements DaemonApi {
  private readonly operatorRestartNotices = new OperatorRestartNotices();
  storage() { return storageApi(this.requireClient()).storage(); }
  storageCleanupPreview(request: StorageCleanupPreviewRequest) { return storageCleanupApi(this.requireClient()).storageCleanupPreview(request); }
  storageCleanupExecute(request: StorageCleanupExecuteRequest) { return storageCleanupApi(this.requireClient()).storageCleanupExecute(request); }
  storageCleanupHistory() { return storageCleanupApi(this.requireClient()).storageCleanupHistory(); }
  storageCleanupRun(runId: string) { return storageCleanupApi(this.requireClient()).storageCleanupRun(runId); }
  storageDefaultDirectories() { return storageLocationsApi(this.requireClient()).storageDefaultDirectories(); }
  setStorageDefaultDirectories(expectedRevision: number, changes: DefaultDirectoryChanges) { return storageLocationsApi(this.requireClient()).setStorageDefaultDirectories(expectedRevision, changes); }
  archiveLocation() { return storageLocationsApi(this.requireClient()).archiveLocation(); }
  setArchiveLocation(input: { path?: string | null; automatic?: boolean }) { return storageLocationsApi(this.requireClient()).setArchiveLocation(input); }
  archivePreview(sessionIds: string[]) { return storageLocationsApi(this.requireClient()).archivePreview(sessionIds); }
  archiveStart(id: string) { return storageLocationsApi(this.requireClient()).archiveStart(id); }
  archiveJobs() { return storageLocationsApi(this.requireClient()).archiveJobs(); }
  archiveJob(id: string) { return storageLocationsApi(this.requireClient()).archiveJob(id); }
  workspaceMigrationPreview(sessionIds: string[]) { return storageLocationsApi(this.requireClient()).workspaceMigrationPreview(sessionIds); }
  workspaceMigrationStart(requestId: string, sessions: { sessionId: string; confirmation: string }[]) { return storageLocationsApi(this.requireClient()).workspaceMigrationStart(requestId, sessions); }
  workspaceMigrationJob(jobId: string) { return storageLocationsApi(this.requireClient()).workspaceMigrationJob(jobId); }
  workspaceMigrationCancel(jobId: string) { return storageLocationsApi(this.requireClient()).workspaceMigrationCancel(jobId); }
  storageTempRoot(rootId: string, after?: string) { return storageLocationsApi(this.requireClient()).storageTempRoot(rootId, after); }
  storageTempRootRebind(rootId: string, expectedRevision: number) { return storageLocationsApi(this.requireClient()).storageTempRootRebind(rootId, expectedRevision); }
  storageDirectoryRoot(rootId: string) { return storageLocationsApi(this.requireClient()).storageDirectoryRoot(rootId); }
  storageDirectoryRootRebind(rootId: string, expectedRevision: number) { return storageLocationsApi(this.requireClient()).storageDirectoryRootRebind(rootId, expectedRevision); }
  storageTempRootResetSessions(rootId: string, sessions: { sessionId: string; expectedRuntimeGeneration: number }[]) { return storageLocationsApi(this.requireClient()).storageTempRootResetSessions(rootId, sessions); }
  archivedWorkspaces(query?: { limit?: number; after?: string }) { return archivedWorkspacesApi(this.requireClient()).archivedWorkspaces(query); }
  archivedWorkspace(projectId: string) { return archivedWorkspacesApi(this.requireClient()).archivedWorkspace(projectId); }
  archivedWorkspaceScan(projectId: string) { return archivedWorkspacesApi(this.requireClient()).archivedWorkspaceScan(projectId); }
  archivedWorkspaceCancelScan(projectId: string, scanId: string) { return archivedWorkspacesApi(this.requireClient()).archivedWorkspaceCancelScan(projectId, scanId); }
  storageRefresh(stores?: string[]) { return storageApi(this.requireClient()).storageRefresh(stores); }
  storageItems(storeId: string, query?: StorageItemQuery) { return storageApi(this.requireClient()).storageItems(storeId, query); }
  notesList(query?: NotesQuery) { return notesApi(this.requireClient()).notesList(query); }
  notesGet(id: string) { return notesApi(this.requireClient()).notesGet(id); }
  notesCreate(input: NoteCreate) { return notesApi(this.requireClient()).notesCreate(input); }
  notesUpdate(id: string, patch: NoteUpdate) { return notesApi(this.requireClient()).notesUpdate(id, patch); }
  notesDelete(id: string, expectedRevision: number) { return notesApi(this.requireClient()).notesDelete(id, expectedRevision); }
  sideOpen(sessionId: string, input?: SideOpenInput) { return sideApi(this.requireClient()).sideOpen(sessionId, input); }
  sideList(sessionId: string) { return sideApi(this.requireClient()).sideList(sessionId); }
  sideRead(sessionId: string, chatId: string, afterRevision?: number, waitMs?: number) { return sideApi(this.requireClient()).sideRead(sessionId, chatId, afterRevision, waitMs); }
  sideSend(sessionId: string, chatId: string, input: SideMessageInput) { return sideApi(this.requireClient()).sideSend(sessionId, chatId, input); }
  sideInterrupt(sessionId: string, chatId: string) { return sideApi(this.requireClient()).sideInterrupt(sessionId, chatId); }
  sideRespond(sessionId: string, chatId: string, requestId: string | number, reply: SideReply) { return sideApi(this.requireClient()).sideRespond(sessionId, chatId, requestId, reply); }
  sideClose(sessionId: string, chatId: string) { return sideApi(this.requireClient()).sideClose(sessionId, chatId); }
  sessionSearch(query: SessionSearchQuery) { return sessionSearchApi(this.requireClient()).sessionSearch(query); }
  sessionSearchTurn(sessionId: string, turnId: string) { return sessionSearchApi(this.requireClient()).sessionSearchTurn(sessionId, turnId); }
  paScopeRules(id: string) { return personalAssistantsApi(this.requireClient()).paScopeRules(id); }
  paScopeRulesSave(id: string, body: import("../shared/personalAssistantsPhase1").PaScopeSaveInput) { return personalAssistantsApi(this.requireClient()).paScopeRulesSave(id, body); }
  paProjectScope(id: string) { return personalAssistantsApi(this.requireClient()).paProjectScope(id); }
  projectAssistingAssistants(projectId: string) { return personalAssistantsApi(this.requireClient()).projectAssistingAssistants(projectId); }
  paProjectScopeSave(id: string, body: import("../shared/personalAssistantsPhase1").PaProjectScopeSaveInput) { return personalAssistantsApi(this.requireClient()).paProjectScopeSave(id, body); }
  paProjectFolders() { return personalAssistantsApi(this.requireClient()).paProjectFolders(); }
  paProjectActions(id: string, cursor: string | null) { return personalAssistantsApi(this.requireClient()).paProjectActions(id, cursor); }
  paOwnerSettings() { return personalAssistantsApi(this.requireClient()).paOwnerSettings(); }
  paOwnerSettingsSave(body: import("../shared/personalAssistantsPhase1").PaOwnerSettingsSaveInput) { return personalAssistantsApi(this.requireClient()).paOwnerSettingsSave(body); }
  paProjectRules(id: string) { return personalAssistantsApi(this.requireClient()).paProjectRules(id); }
  paProjectRulesSave(id: string, body: import("../shared/personalAssistantsPhase1").PaProjectRulesWrite) { return personalAssistantsApi(this.requireClient()).paProjectRulesSave(id, body); }
  paProjectRulesPreview(id: string, rules: import("../shared/personalAssistantsPhase1").PaProjectRule[] | null) { return personalAssistantsApi(this.requireClient()).paProjectRulesPreview(id, rules); }
  paProjectRulesConfirmMigration(id: string, body: import("../shared/personalAssistantsPhase1").PaProjectRulesWrite) { return personalAssistantsApi(this.requireClient()).paProjectRulesConfirmMigration(id, body); }
  paProjectRulesResolution(id: string, query: import("../shared/personalAssistantsPhase1").PaResolutionQuery) { return personalAssistantsApi(this.requireClient()).paProjectRulesResolution(id, query); }
  paRemoteOverview(query: import("../shared/personalAssistantsPhase1").PaRemoteOverviewQuery) { return personalAssistantsApi(this.requireClient()).paRemoteOverview(query); }
  paRemoteProjects(id: string, query: import("../shared/personalAssistantsPhase1").PaRemoteProjectsQuery) { return personalAssistantsApi(this.requireClient()).paRemoteProjects(id, query); }
  paRemoteRequestDecision(body: import("../shared/personalAssistantsPhase1").PaRemoteRequestDecision) { return personalAssistantsApi(this.requireClient()).paRemoteRequestDecision(body); }
  paRemoteExpiredDecision(body: import("../shared/personalAssistantsPhase1").PaRemoteExpiredDecision) { return personalAssistantsApi(this.requireClient()).paRemoteExpiredDecision(body); }
  // 联络 (contract .claude/reports/pa-communications-contract-20261202.md; owner-only routes on the assistant's home host).
  paCommunications(id: string, query?: { cursor?: string; mentionWakeCursor?: string; limit?: number }): Promise<import("../shared/paContacts").PaCommPage> {
    return this.requireClient().request("GET", `/v2/personal-assistants/${encodeURIComponent(paCommId(id))}/communications`, { query: paCommQuery(query, 200) });
  }
  paCommunicationsPatch(id: string, patch: import("../shared/paContacts").PaCommPatch): Promise<import("../shared/paContacts").PaCommPatchResult> {
    return this.requireClient().request("PATCH", `/v2/personal-assistants/${encodeURIComponent(paCommId(id))}/communications`, { body: paCommPatchBody(patch) });
  }
  paCommunicationsRecent(id: string, query?: { limit?: number }): Promise<{ items: import("../shared/paContacts").PaCommRecent[] }> {
    return this.requireClient().request("GET", `/v2/personal-assistants/${encodeURIComponent(paCommId(id))}/communications/recent`, { query: paCommQuery(query, 30) });
  }
  paProjectRulesRestorePreview(id: string) { return personalAssistantsApi(this.requireClient()).paProjectRulesRestorePreview(id); }
  paProjectRulesRestore(id: string, body: import("../shared/personalAssistantsPhase1").PaProjectRulesRestore) { return personalAssistantsApi(this.requireClient()).paProjectRulesRestore(id, body); }
  paProjectScopeEffective(id: string, cursor: string) { return personalAssistantsApi(this.requireClient()).paProjectScopeEffective(id, cursor); }
  paProjectFoldersSave(body: import("../shared/personalAssistantsPhase1").PaProjectFoldersSaveInput) { return personalAssistantsApi(this.requireClient()).paProjectFoldersSave(body); }
  paBrief(id: string) { return personalAssistantsApi(this.requireClient()).paBrief(id); }
  paBriefSchedule(id: string, body: import("../shared/personalAssistantsPhase1").PaBriefScheduleInput) { return personalAssistantsApi(this.requireClient()).paBriefSchedule(id, body); }
  paReminderCreate(id: string, body: import("../shared/personalAssistantsPhase1").PaReminderCreateInput) { return personalAssistantsApi(this.requireClient()).paReminderCreate(id, body); }
  ownerPinCreate(body: import("../shared/personalAssistantsPhase1").OwnerPinCreateInput) { return personalAssistantsApi(this.requireClient()).ownerPinCreate(body); }
  paCreateOptions() { return personalAssistantsApi(this.requireClient()).paCreateOptions(); }
  paList(query?: { cursor?: string | null; limit?: number }) { return personalAssistantsApi(this.requireClient()).paList(query); }
  paGet(id: string) { return personalAssistantsApi(this.requireClient()).paGet(id); }
  paCreate(input: PaCreateInput) { return personalAssistantsApi(this.requireClient()).paCreate(input); }
  paUpdate(id: string, input: PaUpdateInput) { return personalAssistantsApi(this.requireClient()).paUpdate(id, input); }
  paArchive(id: string, input: import("../shared/personalAssistants").PaLifecycleInput) { return personalAssistantsApi(this.requireClient()).paArchive(id, input); }
  paRestore(id: string, input: import("../shared/personalAssistants").PaLifecycleInput) { return personalAssistantsApi(this.requireClient()).paRestore(id, input); }
  paAgenda(id: string, query?: PaAgendaQuery) { return personalAssistantsApi(this.requireClient()).paAgenda(id, query); }
  paAudit(id: string, query?: { cursor?: number | null; limit?: number }) { return personalAssistantsApi(this.requireClient()).paAudit(id, query); }
  paRequests(id: string, query?: PaRequestsQuery) { return personalAssistantsApi(this.requireClient()).paRequests(id, query); }
  paRequest(id: string, requestId: string) { return personalAssistantsApi(this.requireClient()).paRequest(id, requestId); }
  paConfirm(id: string, requestId: string, input: PaConfirmInput) { return personalAssistantsApi(this.requireClient()).paConfirm(id, requestId, input); }
  paCancel(id: string, requestId: string, input: PaCancelInput) { return personalAssistantsApi(this.requireClient()).paCancel(id, requestId, input); }
  paOwnerRequests(query: PaOwnerRequestsQuery) { return personalAssistantsApi(this.requireClient()).paOwnerRequests(query); }
  paNotes(id: string, query?: PaNotesQuery) { return personalAssistantsApi(this.requireClient()).paNotes(id, query); }
  paNoteDelete(id: string, input: PaNoteDelete) { return personalAssistantsApi(this.requireClient()).paNoteDelete(id, input); }
  paTemplates(id: string, query?: { cursor?: string | null; limit?: number }) { return personalAssistantsApi(this.requireClient()).paTemplates(id, query); }
  paTemplateConfirm(id: string, key: string | null, input: PaTemplateConfirmInput) { return personalAssistantsApi(this.requireClient()).paTemplateConfirm(id, key, input); }
  paTemplateStop(id: string, key: string, how: "pause" | "cancel", input: PaTemplateStopInput) { return personalAssistantsApi(this.requireClient()).paTemplateStop(id, key, how, input); }
  paTemplateRuns(id: string, key: string, query?: { cursor?: string | null; limit?: number }) { return personalAssistantsApi(this.requireClient()).paTemplateRuns(id, key, query); }
  paOwnSchedules(sessionId: string, query?: { cursor?: string | null; limit?: number }) { return personalAssistantsApi(this.requireClient()).paOwnSchedules(sessionId, query); }
  paOwnScheduleUpdate(scheduleId: string, input: PaOwnScheduleUpdate) { return personalAssistantsApi(this.requireClient()).paOwnScheduleUpdate(scheduleId, input); }
  paOwnScheduleDelete(scheduleId: string, input: PaOwnScheduleDelete) { return personalAssistantsApi(this.requireClient()).paOwnScheduleDelete(scheduleId, input); }
  paOwnScheduleRuns(scheduleId: string, query?: { cursor?: string | null; limit?: number }) { return personalAssistantsApi(this.requireClient()).paOwnScheduleRuns(scheduleId, query); }
  paCalendar(id: string) { return personalAssistantsApi(this.requireClient()).paCalendar(id); }
  paCalendarImport(id: string, input: PaCalendarImport) { return personalAssistantsApi(this.requireClient()).paCalendarImport(id, input); }
  paCalendarClear(id: string, input: PaCalendarClear) { return personalAssistantsApi(this.requireClient()).paCalendarClear(id, input); }
  // Calendar subscription: the ICS link passes here once (checked in paCalendarSubscriptionBody) and is never read back.
  paCalendarSubscription(id: string) { return personalAssistantsApi(this.requireClient()).paCalendarSubscription(id); }
  paCalendarSubscriptionSet(id: string, input: PaCalendarSubscriptionSet) { return personalAssistantsApi(this.requireClient()).paCalendarSubscriptionSet(id, input); }
  paCalendarSubscriptionSync(id: string) { return personalAssistantsApi(this.requireClient()).paCalendarSubscriptionSync(id); }
  paCalendarSubscriptionRemove(id: string, input: PaCalendarSubscriptionRemove) { return personalAssistantsApi(this.requireClient()).paCalendarSubscriptionRemove(id, input); }
  private backgroundWork = new BackgroundWorkProjection();
  /** Identical startup reads share one request (main/sharedReads); writes, host events and reconnects drop them. */
  private readonly sharedReads = new SharedReads();
  private readonly followedLists = new Set<"approvals" | "services">();
  private listRevision = 0;
  /** Authority events seen during a list read, released as soon as that read settles. */
  private readonly serviceReads = new Set<Map<string, ServiceView | null>>();
  private approvalReads = new Set<{ client: CutexClient; changes: Map<string, ApprovalRecord> }>();
  private sidebarRefresh = new SidebarRefresh<SidebarSnapshot>(2000);
  private retiredCache = new SidebarReadCache<SessionList>();
  private sessionDeltas: SessionDeltaCatalog | undefined;
  private sessionDeltaPoll: ReturnType<typeof setInterval> | undefined;
  /** The host is shown (focus or in the view scope); off view its catalog is polled every 30 s, not 5 s. */
  private inView = true;
  private polledAt = 0;
  private pollNow: (() => void) | undefined;
  private sessionDeltaProjectsVersion = -1;
  private projectsCache = new SidebarReadCache<ProjectsResponse>();
  private operatorsCache = new SidebarReadCache<Awaited<ReturnType<typeof readProjectOperators>>>();
  /** The Operator rosters were read once for this client and access: later sidebar reads wait for them. */
  private operatorsSettled = false;
  private capabilitiesCache = new SidebarReadCache<CapabilitiesView | null>();
  private capabilitiesRevision = 0;
  private accessRevision = 0;
  private client: CutexClient | null = null;
  private endpoint: (DaemonEndpoint & { expectedInstanceId?: string }) | null = null;
  private state: DaemonState = { kind: "connecting", baseUrl: "" };
  private hostFeed: EventFeed | null = null;
  /** Design 061: this host's attentionChanged events (started by the first attention snapshot read). */
  private attentionFeed: { client: CutexClient; feed: AttentionFeed } | null = null;
  private connectAttempt = 0;
  private connectRead: AbortController | null = null;
  private pendingLocalCheck: ReturnType<typeof localRecheck> | null = null;
  private hostFeedAttempt = 0;
  private hostFeedRead: AbortController | null = null;
  private awaitingFirstLive = false;
  private hostTraffic = new RecentFeedTraffic();
  private sessionTraffic = new RecentFeedTraffic();
  private sessionFeeds = new Map<string, EventFeed>();
  /** The last permanent-delete preview per project: remediations run only from it, by index (shared/projectDelete). */
  private projectDeletePreviews = new Map<string, ProjectDeletePreview>();
  private fullTextActive = 0;
  private fullTextQueue: { client: CutexClient; envelope: EventEnvelope; sessionId: string; feed: EventFeed; key: string }[] = [];
  private fullTextKeys = new Set<string>();
  private sessionFeedAttempt = 0;
  private sessionFeedAttempts = new Map<string, number>();
  /** The client whose host proxies peer agents' pictures (peer-agent-avatar-pictures). */
  private peerAvatarClient: CutexClient | null = null;
  private liveDeltasClient: CutexClient | null = null;
  private liveDeltasSupported = false;
  private mediaResyncSeen = new Set<string>();
  private mediaResyncPending = new Map<string, symbol>();
  private mediaResyncEmitted = new Set<string>();
  private mediaResyncAgain = new Set<string>();
  private retryTimer: NodeJS.Timeout | null = null;
  private watches = new Map<string, StreamHandle>();
  /** Project 「动态」 live watches (watchProjectEvents); closed with the connection. */
  private projectWatches = new Map<string, ProjectEventFollower>();
  /** 百度网盘 event feeds (watchPan), one per open page; closed with the connection. */
  private panWatches = new Map<string, { stop(): void }>();
  /** Attached terminal output streams, by terminal id (the PTYs themselves live in cutex). */
  private terminals = new Map<string, StreamHandle>();
  /** Bumped whenever the app moves to another daemon; stale replies are dropped (main/index.ts). */
  private gen = 0;
  /** The active host is not this machine: no native file / folder dialogs, images are uploaded. */
  private remote = false;
  /**
   * The connection is not the host owner's (cutex `users`; read from each `/v2/capabilities` reply): a
   * non-owner's images go up as attachments (users-p2-access), never inline or as host paths.
   */
  private restricted = false;
  /** This connection refused `/v2/sessions?includeHidden=true` (older cutex or a non-root token). */
  private hiddenRefused = false;
  /** Archived agents are read only once something needs them (the archive list, search, an archived agent opened). */
  private archivedWanted = false;
  /** Local files the user picked in the image chooser (only these may be uploaded to a remote). */
  private pickedImages = new Set<string>();
  private readonly pickedImageReads = new PickedImageReads();

  constructor(private readonly emit: DaemonEmit) {}

  get generation(): number {
    return this.gen;
  }

  get isRemote(): boolean {
    return this.remote;
  }

  get currentState(): DaemonState {
    return this.state;
  }

  /** Connect to a new daemon: everything tied to the previous one is torn down first. */
  useEndpoint(endpoint: DaemonEndpoint & { expectedInstanceId?: string }, options: { remote: boolean }): void {
    this.teardown();
    this.remote = options.remote;
    // A copy: `retarget` mutates it in place so feeds / handles follow a moved tunnel port.
    this.endpoint = { ...endpoint };
    this.sharedReads.clear();
    this.client = new CutexClient(this.endpoint, { backgroundReads: true, fetch: this.sharedReads.clearingFetch(daemonFetch), desktopBuild });
    void this.connect();
  }

  /** No daemon for now (switching, SSH tunnel not up yet / failed): requests fail fast. */
  suspend(state: DaemonState, options: { remote: boolean }): void {
    this.teardown();
    this.remote = options.remote;
    this.endpoint = null;
    this.client = null;
    this.setState(state);
  }

  /**
   * Same daemon, new local URL (an SSH tunnel had to move to another local port). Feeds keep their
   * cursors and simply reconnect to the new port.
   */
  retarget(baseUrl: string): void {
    if (!this.endpoint || this.endpoint.baseUrl === baseUrl) return;
    this.endpoint.baseUrl = baseUrl;
    this.reconnectNow();
  }

  /** Skip the 5 s retry wait (the tunnel just came back). */
  reconnectNow(): void {
    if (!this.client) return;
    if (this.state.kind === "connected") {
      this.hostFeed?.reconnectNow();
      return this.kickSessionFeeds();
    }
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    void this.connect();
  }

  /**
   * The SSH tunnel moved to a better route. Requests in flight stay on the old one and finish there;
   * streams would stay too, so they reopen now from their cursors and the old route can drain.
   */
  moveStreams(): void {
    this.hostFeed?.reopen();
    for (const feed of this.sessionFeeds.values()) feed.reopen();
    for (const follower of this.projectWatches.values()) follower.reconnectNow();
    for (const watch of this.watches.values()) watch.reopen();
    for (const terminal of this.terminals.values()) terminal.reopen();
  }

  stop(): void {
    this.teardown();
  }

  /**
   * The app stopped showing this host but stays connected to it (multi-host: the focus moved): the
   * session feeds, workspace watches and terminals the views opened go, the host feed (counts,
   * notifications, big alerts) stays. Coming back opens them again, as after a switch.
   */
  detachViews(): void {
    this.localClaudeLogin.cancel();
    for (const feed of this.sessionFeeds.values()) feed.stop();
    this.sessionFeeds.clear();
    this.sessionFeedAttempts.clear();
    this.fullTextQueue = [];
    this.fullTextKeys.clear();
    this.mediaResyncPending.clear();
    this.mediaResyncEmitted.clear();
    this.mediaResyncAgain.clear();
    for (const watch of this.watches.values()) watch.close();
    this.watches.clear();
    for (const t of this.terminals.values()) t.close();
    this.terminals.clear();
  }

  private teardown(): void {
    this.textRewrites.cancelAll();
    void this.pickedImageReads.clear();
    this.localClaudeLogin.cancel();
    this.sharedReads.clear();
    this.followedLists.clear();
    this.serviceReads.clear();
    this.resetSessionDeltas();
    this.client?.dispose?.();
    this.mediaResyncSeen.clear();
    this.mediaResyncPending.clear();
    this.mediaResyncEmitted.clear();
    this.mediaResyncAgain.clear();
    this.gen++;
    this.accessRevision++;
    this.capabilitiesRevision++;
    this.backgroundWork = new BackgroundWorkProjection();
    this.sidebarRefresh = new SidebarRefresh<SidebarSnapshot>(2000);
    this.retiredCache = new SidebarReadCache<SessionList>();
    this.projectsCache = new SidebarReadCache<ProjectsResponse>();
    this.operatorsCache = new SidebarReadCache<Awaited<ReturnType<typeof readProjectOperators>>>();
    this.operatorsSettled = false;
    this.capabilitiesCache = new SidebarReadCache<CapabilitiesView | null>();
    this.restricted = false;
    this.hiddenRefused = false;
    this.hostTraffic = new RecentFeedTraffic();
    this.sessionTraffic = new RecentFeedTraffic();
    this.connectAttempt++;
    this.hostFeedAttempt++;
    this.connectRead?.abort();
    this.connectRead = null;
    this.pendingLocalCheck = null;
    this.hostFeedRead?.abort();
    this.hostFeedRead = null;
    this.awaitingFirstLive = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.hostFeed?.stop();
    this.hostFeed = null;
    this.attentionFeed?.feed.stop();
    this.attentionFeed = null;
    for (const feed of this.sessionFeeds.values()) feed.stop();
    for (const watch of this.watches.values()) watch.close();
    this.watches.clear();
    for (const t of this.terminals.values()) t.close();
    this.terminals.clear();
    this.sessionFeeds.clear();
    this.sessionFeedAttempts.clear();
    this.fullTextQueue = [];
    this.fullTextKeys.clear();
    for (const w of this.projectWatches.values()) w.stop();
    this.projectWatches.clear();
    for (const w of this.panWatches.values()) w.stop();
    this.panWatches.clear();
  }

  private setState(state: DaemonState): void {
    if (state.kind !== "connected") {
      this.localClaudeLogin.cancel();
      this.backgroundWork = new BackgroundWorkProjection();
      this.retiredCache = new SidebarReadCache<SessionList>();
      this.sidebarRefresh = new SidebarRefresh<SidebarSnapshot>(2000);
    }
    this.state = state;
    this.emit("daemonState", state);
  }

  /** Reuse canonical history reload once for an explicitly partial event; never replay-loop it. */
  private resyncPartialMedia(envelope: EventEnvelope, boundSessionId?: string, force = false): void {
    const message: unknown = envelope.native?.message;
    const marker = mediaRecord(message) ? message._cutexTruncated : undefined;
    if (!force && needsFullTextRepair(envelope) && mediaRecord(message) && message._cutexFullText !== undefined) return;
    if (!force && (!mediaRecord(marker) || marker.reason !== "event_size_limit" || marker.resyncRequired !== true)) return;
    const sessionId = boundSessionId ?? envelope.cutexSessionId;
    if (!sessionId || (boundSessionId && envelope.cutexSessionId && envelope.cutexSessionId !== boundSessionId) || !this.sessionFeeds.has(sessionId)) return;
    const key = JSON.stringify([sessionId, envelope.streamId, envelope.eventId, envelope.cursor]);
    if (this.mediaResyncSeen.has(key)) return;
    this.mediaResyncSeen.add(key);
    if (this.mediaResyncSeen.size > 512) this.mediaResyncSeen.delete(this.mediaResyncSeen.values().next().value!);
    if (this.mediaResyncPending.has(sessionId)) {
      // A new partial event after load() started might not be covered by that snapshot.
      if (this.mediaResyncEmitted.has(sessionId)) this.mediaResyncAgain.add(sessionId);
      return;
    }
    this.queuePartialMediaResync(sessionId);
  }

  private repairFullText(envelope: EventEnvelope, sessionId: string, feed: EventFeed): void {
    if (!Number.isSafeInteger(envelope.correlation?.runtimeGeneration) || !fullTextReference(envelope)) { this.resyncPartialMedia(envelope, sessionId, true); return; }
    const key = JSON.stringify([this.gen, this.sessionFeedAttempts.get(sessionId), sessionId, envelope.streamId, envelope.eventId, envelope.cursor]);
    if (this.fullTextKeys.has(key)) return;
    // Two bounded 32 MiB reads per host; queued entries retain descriptors/previews only.
    if (this.fullTextQueue.length >= 32) { this.resyncPartialMedia(envelope, sessionId, true); return; }
    this.fullTextKeys.add(key);
    this.fullTextQueue.push({ client: this.requireClient(), envelope, sessionId, feed, key });
    this.pumpFullText();
  }

  private pumpFullText(): void {
    while (this.fullTextActive < 2 && this.fullTextQueue.length) {
      const job = this.fullTextQueue.shift()!;
      const current = () => this.client === job.client && this.sessionFeeds.get(job.sessionId) === job.feed;
      if (!current()) { this.fullTextKeys.delete(job.key); continue; }
      this.fullTextActive++;
      void hydrateFullText(job.envelope, (sessionId, sha, expected) => job.client.eventBlob(sessionId, sha, expected)).then(full => {
        if (!current()) return;
        if (full) this.emit("sessionFullText", { sessionId: job.sessionId, envelope: full });
        else this.resyncPartialMedia(job.envelope, job.sessionId, true);
      }, () => { if (current()) this.resyncPartialMedia(job.envelope, job.sessionId, true); }).finally(() => {
        this.fullTextActive--;
        this.fullTextKeys.delete(job.key);
        this.pumpFullText();
      }).catch(() => {});
    }
  }

  private queuePartialMediaResync(sessionId: string): void {
    const token = Symbol(), generation = this.gen;
    this.mediaResyncPending.set(sessionId, token);
    queueMicrotask(() => {
      if (this.gen !== generation || this.mediaResyncPending.get(sessionId) !== token || !this.sessionFeeds.has(sessionId)) return;
      // Kept pending until subscribe resumes after the renderer's existing load() call.
      this.mediaResyncEmitted.add(sessionId);
      this.emit("sessionResync", { sessionId, reason: "event_size_limit" });
    });
  }

  private async connect(probe = false, verified?: () => void): Promise<void> {
    // The host probe is the only request allowed before local identity is confirmed.
    const client = this.client;
    if (!client) return;
    const gen = this.gen;
    const attempt = ++this.connectAttempt;
    this.connectRead?.abort();
    const controller = new AbortController();
    this.connectRead = controller;
    const timer = setTimeout(() => controller.abort(), CONNECTION_READ_TIMEOUT_MS);
    const current = () => gen === this.gen && attempt === this.connectAttempt;
    const baseUrl = client.endpoint.baseUrl;
    const access = this.accessRevision;
    const wasConnected = probe && this.state.kind === "connected";
    const check = wasConnected && !this.remote && this.endpoint?.expectedInstanceId ? localRecheck(controller.signal) : null;
    this.pendingLocalCheck = check;
    if (!wasConnected) this.setState({ kind: "connecting", baseUrl });
    try {
      const host = await client.host({ signal: controller.signal });
      clearTimeout(timer);
      if (!current()) return;
      if (!this.remote && this.endpoint) {
        const expected = this.endpoint.expectedInstanceId;
        if (!localInstanceMatches(host.instanceId, expected)) {
          // Stop all feeds and retries, including those of a surviving connection.
          this.suspend({ kind: "error", baseUrl, message: "Local instance identity mismatch" }, { remote: false });
          return;
        }
        // Legacy installations without an instance-id still pin the first
        // identity the backend reports for all subsequent probes.
        if (host.instanceId) this.endpoint.expectedInstanceId = host.instanceId;
        this.connectRead = null;
      }
      if (!wasConnected) this.setState({ kind: "connected", baseUrl, hostId: host.hostId, ...(host.instanceId ? { instanceId: host.instanceId } : {}), ...(typeof host.platform === "string" ? { platform: host.platform } : {}), ...(typeof host.arch === "string" && host.arch ? { arch: host.arch } : {}) });
      // The daemon answers again (e.g. the SSH tunnel came back): session feeds waiting out their
      // backoff (up to 15 s) reconnect now instead of leaving the open agent stale.
      if (!wasConnected) {
        this.hostFeed?.reconnectNow();
        this.kickSessionFeeds();
      }
      verified?.();
      check?.finish(current() && this.endpoint?.baseUrl === baseUrl && this.accessRevision === access);
      if (!this.hostFeed) await this.startHostFeed();
    } catch (error) {
      if (!current()) return;
      const message = error instanceof Error ? error.message : String(error);
      // A busy HTTP route proves the host still answers; a connected probe must not
      // turn a single overload refusal into a disconnected UI or kick every session feed.
      if (!(wasConnected && error instanceof CutexApiError && (error.status === 503 || error.status === 429))) this.setState(
        error instanceof CutexUnreachableError
          ? { kind: "unreachable", baseUrl, message, ...(this.remote ? {} : { setup: localDaemonSetup(client.endpoint) }) }
          : { kind: "error", baseUrl, message, ...(error instanceof CutexApiError ? { status: error.status } : {}) },
      );
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (current()) void this.connect(wasConnected);
      }, 5000);
    } finally {
      clearTimeout(timer);
      check?.finish(false);
      if (this.pendingLocalCheck === check) this.pendingLocalCheck = null;
      if (this.connectRead === controller) this.connectRead = null;
    }
  }

  /** Session feeds in a reconnect wait retry at once, with their backoff reset (live ones are left alone). */
  kickSessionFeeds(): void {
    for (const feed of this.sessionFeeds.values()) feed.reconnectNow();
    for (const w of this.projectWatches.values()) w.reconnectNow();
  }

  private async startHostFeed(): Promise<void> {
    const client = this.activeClient();
    if (!client) return;
    const gen = this.gen;
    const attempt = ++this.hostFeedAttempt;
    const current = () => gen === this.gen && attempt === this.hostFeedAttempt;
    this.hostFeed?.stop();
    this.hostFeed = null;
    this.hostFeedRead?.abort();
    const controller = new AbortController();
    this.hostFeedRead = controller;
    const timer = setTimeout(() => controller.abort(), CONNECTION_READ_TIMEOUT_MS);
    // /v2/sessions reports the live tail (`management.eventStream.latest`); start there so the
    // sidebar feed does not replay the retained backlog. Falls back to fast-forward paging.
    let position: { streamId?: string; after?: string } = {};
    try {
      // Capable owner hosts recover their catalog through its own durable cursor.
      // Do not fetch a whole session list solely to discover the SSE tail.
      const caps = await this.readCapabilities(client, { signal: controller.signal }).catch(() => null);
      if (!this.supportsSessionDeltas(caps)) {
        const list = await client.sessions("active", { signal: controller.signal, background: true });
        const stream = (list.management as { eventStream?: { streamId?: string; latest?: { cursor?: string } | null } } | null)?.eventStream;
        if (stream?.streamId) position = { streamId: stream.streamId, after: stream.latest?.cursor ?? undefined };
      }
    } catch {
      // fall through to fromLatest paging
    } finally {
      clearTimeout(timer);
      if (this.hostFeedRead === controller) this.hostFeedRead = null;
    }
    // A slower tail read from a previous connection/reset must never start an orphan feed.
    if (!current()) return;
    let refused = false;
    // The initial sidebar read can precede the SSE subscription. A first live
    // handshake closes that gap just like a reconnect of non-replayable status.
    let statusGap = true;
    let statusWasLive = false;
    const feed = new EventFeed(
      client,
      {
        event: (envelope) => { if (current()) { if (eventChangesSharedReads(envelope)) this.sharedReads.clear(); this.invalidateSidebarEvent(envelope); this.emit("hostEvent", withoutLiveImages(withoutCreatorPathsDetail(envelope))); this.resyncPartialMedia(envelope); } },
        traffic: (sample) => { if (current()) this.hostTraffic.add(sample); },
        resync: (reason, detail) => {
          if (!current()) return;
          this.backgroundWork = new BackgroundWorkProjection();
          this.sidebarRefresh = new SidebarRefresh<SidebarSnapshot>(2000);
          // users: the token's user / grant changed — the renderer re-reads the capabilities and lists.
          this.invalidateSidebarParts(false);
          this.sessionDeltas?.invalidateActive();
          this.invalidateCapabilities();
          if (reason === "access_changed") {
            this.invalidateAccess();
            this.emit("accessChanged", { changedAt: changedAtOf(detail) });
          }
          this.emit("hostResync", { reason });
          // Restart from the live tail; renderer caches must re-read the state they follow.
          void this.startHostFeed();
        },
        status: (status, error) => {
          if (!current()) return;
          this.awaitingFirstLive = !statusWasLive && status === "connecting";
          if (status === "retrying" || (status === "connecting" && statusWasLive)) statusGap = true;
          const firstLive = !statusWasLive;
          if (status === "live" && statusGap) {
            statusGap = false;
            const resync = () => {
              if (!current()) return;
              // The process behind a surviving SSH endpoint may have been upgraded. The
              // renderer's resync must read its new capabilities rather than our old cache.
              this.invalidateCapabilities();
              // Ephemeral status cannot be replayed from the durable cursor. Recover once
              // per reconnect; events arriving during that snapshot still overlay its rows.
              this.backgroundWork = new BackgroundWorkProjection();
              this.sidebarRefresh = new SidebarRefresh<SidebarSnapshot>(2000);
              this.invalidateSidebarParts(false);
              // Status events before this moment were not streamed: only rows read before it are read again.
              this.sessionDeltas?.invalidateActive(Date.now());
              // A fresh feed jumps to the tail. Only lists requested before this handshake
              // can have missed durable changes. An ordinary retry follows its cursor.
              const refreshLists = firstLive && !refused && !this.restricted ? [...this.followedLists] : [];
              if (refreshLists.length) {
                // Advance and evict both entries synchronously before notifying readers.
                // Otherwise a stale followedList retry could join its own pending promise.
                this.listRevision++;
                this.sharedReads.forget("approvals:pending");
                this.sharedReads.forget("services");
              }
              this.emit("hostResync", { reason: "session_status_reconnected", ...(refreshLists.length ? { refreshLists } : {}) });
            };
            // A local stream can resume on the same port after a restart,
            // before the transport retry timer would recheck the instance.
            if (statusWasLive && !this.remote && this.endpoint?.expectedInstanceId) void this.connect(true, resync);
            else resync();
          }
          if (status === "live") statusWasLive = true;
          // A later HTTP answer/live stream cancels a not-yet-started transport probe.
          if ((status === "live" || error instanceof CutexApiError) && this.state.kind === "connected" && this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
          }
          // users: a refusal (403 access_pending / owner_required) is not a lost connection — the host
          // answers. Keep the feed's own backoff instead of reconnecting in a loop; once it streams
          // again (the owner assigned this device) the renderer re-reads what this device may see.
          if (status === "retrying" && error instanceof CutexApiError && error.status === 403) {
            if (!refused) this.invalidateAccess();
            refused = true;
            return;
          }
          if (status === "live" && refused) {
            refused = false;
            this.invalidateAccess();
            this.emit("accessChanged", { changedAt: null });
          }
          // HTTP errors (including route 503) prove the host is reachable. EventFeed owns
          // their backoff. Only transport loss starts a bounded host recovery probe.
          if (status === "retrying" && error instanceof CutexUnreachableError && !this.connectRead && !this.retryTimer) {
            this.retryTimer = setTimeout(() => {
              this.retryTimer = null;
              if (current()) void this.connect(true);
            }, 5000);
          }
        },
      },
      { ...position, fromLatest: position.streamId === undefined, background: true, sessionStatus: true },
    );
    this.hostFeed = feed;
    feed.start();
  }

  /** Wait before first dispatch only. The caller must repeat its IPC admission checks at dispatch. */
  dispatchAfterLocalCheck<T>(method: keyof DaemonApi, dispatch: (waited: boolean) => Promise<T>): Promise<T> {
    const check = this.pendingLocalCheck;
    if (!check || !LOCAL_RECHECK_READS.has(method)) return dispatch(false);
    const attempt = this.connectAttempt, generation = this.gen, access = this.accessRevision;
    const instance = this.endpoint?.expectedInstanceId, url = this.endpoint?.baseUrl;
    return check.verified.then(verified => {
      if (!verified || generation !== this.gen || attempt !== this.connectAttempt || access !== this.accessRevision ||
        this.remote || !instance || this.endpoint?.expectedInstanceId !== instance || this.endpoint.baseUrl !== url ||
        !this.activeClient()) throw new Error(`not connected to ${CORE_NAME}`);
      return dispatch(true);
    });
  }

  private requireClient(): CutexClient {
    const client = this.activeClient();
    if (!client) throw new Error(`not connected to ${CORE_NAME}`);
    return client;
  }

  /** The active client and its generation (HostManager: revoke / test on the active host). */
  activeClient(): CutexClient | null {
    if (!this.remote && this.endpoint?.expectedInstanceId && (this.connectRead || this.state.kind !== "connected")) return null;
    return this.client;
  }

  // ---------- DaemonApi ----------

  async daemonState(): Promise<DaemonState> {
    return this.state;
  }

  async browseDirs(path?: string): Promise<DirBrowse | null> {
    try {
      return await this.requireClient().request<DirBrowse>("GET", "/v2/fs/dirs", { query: { path: path?.trim() || undefined } });
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405) && error.code !== "path_not_found") return null;
      throw error;
    }
  }

  /**
   * Remote host: a local file the user picked becomes a host-side file (`session-attachments`), sent
   * as that path. Only paths returned by `pickImages` are read — the renderer cannot make main read
   * arbitrary files. Inline/ref images upload on local and remote hosts; existing host paths pass through.
   */
  private assertInputScope(client: CutexClient, generation: number): void {
    if (this.gen !== generation || this.client !== client) throw new Error("host switched");
  }

  private async remoteInput(sessionId: string, items: ExtraInput[], client: CutexClient, generation: number): Promise<ExtraInput[]> {
    this.assertInputScope(client, generation);
    if (!this.remote && !this.restricted && !items.some(item => item.type === "image")) return items;
    const ctx = { remote: this.remote, restricted: this.restricted, picked: (path: string) => this.pickedImages.has(path) };
    const out: ExtraInput[] = [];
    for (const item of items) {
      this.assertInputScope(client, generation);
      if (item.type === "image") {
        const blob = parseCutexBlobRef(item.url), ref = blob ?? parseCutexMediaRef(item.url);
        if (ref) {
          const image = blob ? await client.eventBlob(ref.sessionId, ref.sha256)
            : await client.historyMedia(ref.sessionId, ref.sha256, { transport: "bytes" });
          this.assertInputScope(client, generation);
          if (!image || !(image.bytes instanceof Uint8Array) || !image.bytes.length || !Object.values(IMAGE_MIME).includes(image.mime)) throw new Error("image_unavailable");
          if (image.bytes.length > MAX_ATTACHMENT_BYTES) throw new Error("image too large");
          const uploaded = await this.uploadImage(sessionId, new Uint8Array(image.bytes), image.mime, client, generation);
          out.push({ type: "localImage", path: uploaded.path });
          continue;
        }
      }
      const kind = uploadKind(item, ctx);
      if (!kind) {
        out.push(item);
        continue;
      }
      let bytes: Uint8Array<ArrayBuffer>;
      let mime: string;
      if (kind === "path" && item.type === "localImage") {
        const type = IMAGE_MIME[extname(item.path).slice(1).toLowerCase()];
        if (!type) throw new Error(`unsupported image type: ${basename(item.path)}`);
        mime = type;
        bytes = new Uint8Array(await readFile(item.path));
        if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error(`image too large: ${basename(item.path)}`);
      } else if (item.type === "image") {
        const data = dataUrlImage(item.url);
        if (!data) throw new Error("unsupported image type: only PNG, JPEG, GIF and WebP images can be sent to this host");
        mime = data.mime;
        bytes = new Uint8Array(Buffer.from(data.base64, "base64"));
      } else {
        out.push(item);
        continue;
      }
      this.assertInputScope(client, generation);
      if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error("image too large");
      const uploaded = await this.uploadImage(sessionId, bytes, mime, client, generation);
      out.push({ type: "localImage", path: uploaded.path });
    }
    return out;
  }

  /** Keep inline binary data out of typed management receipts on every supported host. */
  private async uploadImage(sessionId: string, bytes: Uint8Array<ArrayBuffer>, mime: string, client: CutexClient, generation: number) {
    this.assertInputScope(client, generation);
    if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error("image too large");
    if (mime === "image/bmp") {
      const decoded = nativeImage.createFromBuffer(Buffer.from(bytes));
      if (decoded.isEmpty()) throw new Error("image_unavailable");
      bytes = new Uint8Array(decoded.toPNG());
      mime = "image/png";
      if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES) throw new Error("image too large");
    }
    const uploaded = await client.uploadAttachment(sessionId, bytes, mime);
    this.assertInputScope(client, generation);
    return uploaded;
  }

  /**
   * The owner sees every persistent agent, also ones an agent created with `expose_to_im: false` (cutex
   * lists them only with `includeHidden=true`; hidden local-only sessions stay out: shared/hiddenSessions). Older cutex (400) and non-root tokens (403) refuse the switch: then
   * the plain listing, and not asked again on this connection.
   */
  private async activeSessions(client: CutexClient): Promise<SessionList> {
    const access = this.accessRevision;
    if (!this.hiddenRefused) {
      try {
        const list = await client.sessions("active", { includeHidden: true, background: true });
        return { ...list, sessions: shownSessions(list.sessions) };
      } catch (error) {
        if (!(error instanceof CutexApiError && (error.status === 400 || error.status === 403))) throw error;
        if (this.client === client && access === this.accessRevision) this.hiddenRefused = true;
      }
    }
    if (this.client !== client || access !== this.accessRevision) throw new Error("access changed");
    return client.sessions("active", { background: true });
  }

  async sessionWork(sessionId: string, generation: number, turnId: string) {
    const client = this.requireClient(), scope = this.gen, access = this.accessRevision;
    const row = await client.session(sessionId, undefined, { background: true });
    this.assertInputScope(client, scope);
    const rt = row.runtime;
    if (access !== this.accessRevision || row.cutexSessionId !== sessionId || rt.status !== "online" || !rt.appServerConnected ||
        (rt.connectionReason && rt.connectionReason !== "request_outcome_unknown") ||
        rt.runtimeGeneration !== generation || !turnId || rt.activeTurnId !== turnId) return null;
    const work = row.workState && row.workState !== "unknown" ? row.workState : rt.workState;
    return work === "held" || work === "generating" || work === "toolExecuting" ? work : null;
  }

  sidebar(): Promise<SidebarSnapshot> {
    const client = this.requireClient(), generation = this.gen;
    const backgroundWork = this.backgroundWork;
    return this.sidebarRefresh.read(async () => {
      this.assertInputScope(client, generation);
      const access = this.accessRevision;
      const snapshot = await this.readSidebar(client);
      this.assertInputScope(client, generation);
      if (access !== this.accessRevision) throw new Error("access changed");
      // A feed (re)connect meanwhile: the renderer reads again, and that read joins the catalog read in
      // flight, which re-reads only the rows read before the gap (invalidateActive).
      if (backgroundWork !== this.backgroundWork) throw new Error("sidebar event scope changed");
      return backgroundWork.project(withPictureAvatars(snapshot));
    }, () => setTimeout(() => { if (this.client === client) this.emit("sidebarChanged", { reason: "changed_during_read" }); }, 0));
  }

  /**
   * Whether this host is shown. Off view its catalog is polled every 30 s (its event feed still wakes it); shown
   * again, it is polled at once, so switching back finds it current.
   */
  setInView(inView: boolean): void {
    if (this.inView === inView) return;
    this.inView = inView;
    if (inView) this.pollNow?.(); else this.polledAt = Date.now();
  }

  /** First update immediately, then the latest every 400 ms. Only sidebar() delivers the whole list:
   * loaded equals the known total on every inline page, even when more pages follow. */
  private progressAt = Number.NEGATIVE_INFINITY;
  private progressTimer: ReturnType<typeof setTimeout> | undefined;
  private sidebarProgress(catalog: SessionDeltaCatalog, loaded: number, total: number): void {
    const send = () => {
      this.progressTimer = undefined;
      if (this.sessionDeltas !== catalog) return;
      this.progressAt = Date.now();
      this.emit("sidebarProgress", { loaded, total });
    };
    if (this.progressTimer) clearTimeout(this.progressTimer);
    const wait = this.progressAt + 400 - Date.now();
    if (wait <= 0) send();
    else this.progressTimer = setTimeout(send, wait);
  }

  /**
   * While a host's first sidebar read runs: the active agents read so far (`loading`, `partial`), shown before
   * the rest arrives. null when no such read runs (the next `sidebar()` is the whole list).
   */
  async sidebarPeek(): Promise<SidebarSnapshot | null> {
    const peek = this.sessionDeltas?.peek();
    if (!peek) return null;
    // The projects to group the rows by come meanwhile (one read; the whole read reads them again after).
    const client = this.client;
    if (client && !this.projectsCache.peek()) void this.projectsCache.read(() => client.projects({ background: true })).catch(() => undefined);
    const snapshot: SidebarSnapshot = {
      active: peek.active, retired: peek.retired, hostRows: peek.hostRows, projects: this.projectsCache.peek() ?? null,
      ...(peek.claudeRuntime ? { claudeRuntime: peek.claudeRuntime } : {}),
      partial: true, archivedPending: { count: peek.archivedPending ?? 0 }, loading: peek.loading!,
    };
    return this.backgroundWork.project(withPictureAvatars(snapshot));
  }

  /** Reads the archived agents from now on (one list read); the renderer is told to read the sidebar again. */
  async sidebarLoadArchived(): Promise<void> {
    const client = this.requireClient();
    const wanted = this.archivedWanted;
    this.archivedWanted = true;
    if (!(this.sessionDeltas?.wantArchived() ?? !wanted)) return;
    this.sidebarRefresh.invalidate();
    setTimeout(() => { if (this.client === client) this.emit("sidebarChanged", { reason: "archived_wanted" }); }, 0);
  }

  /** This client's own write has returned: the next `sidebar()` shows it. `id`: its row, read directly (a new agent's too). */
  private noteSidebarWrite(id?: string): void {
    if (id) this.sessionDeltas?.invalidate(id);
    this.sessionDeltas?.noteWrite();
    this.sidebarRefresh.noteWrite();
  }

  private invalidateSidebarParts(resources = true): void {
    if (resources) this.sessionDeltas?.invalidate();
    this.sidebarRefresh.invalidate();
    this.retiredCache = new SidebarReadCache<SessionList>();
    this.projectsCache = new SidebarReadCache<ProjectsResponse>();
    this.operatorsCache = new SidebarReadCache<Awaited<ReturnType<typeof readProjectOperators>>>();
  }

  private invalidateAccess(): void {
    this.followedLists.clear();
    this.serviceReads.clear();
    this.sharedReads.forget("approvals:pending");
    this.sharedReads.forget("services");
    this.resetSessionDeltas();
    this.accessRevision++;
    this.backgroundWork = new BackgroundWorkProjection();
    this.sidebarRefresh = new SidebarRefresh<SidebarSnapshot>(2000);
    this.invalidateSidebarParts();
    this.operatorsSettled = false;
    this.invalidateCapabilities();
    this.hiddenRefused = false;
    this.restricted = true;
  }

  private invalidateCapabilities(): void {
    this.capabilitiesRevision++;
    this.capabilitiesCache = new SidebarReadCache<CapabilitiesView | null>();
    this.liveDeltasClient = null;
    this.mediaRefsClient = null;
    this.boundedBusClient = null;
    this.interactionHistoryClient = null;
  }

  private invalidateSidebarEvent(envelope: EventEnvelope): void {
    const method = envelope.cutex?.method ?? "";
    // The recovery snapshot may have been taken just before a live update.
    if (method === "cutex/services/changed" && this.serviceReads.size) {
      const change = envelope.cutex?.params as { slug?: string; reason?: string; service?: ServiceView } | undefined;
      if (change?.slug) for (const changes of this.serviceReads)
        changes.set(change.slug, change.reason === "removed" ? null : change.service ?? null);
    }
    if (method === "cutex/approvals/changed") {
      const record = (envelope.cutex?.params as { approval?: ApprovalRecord } | undefined)?.approval;
      if (record && typeof record.approvalId === "string" && typeof record.state === "string") this.noteApprovalDuringRead(record);
    }
    // Counts patch projections; they must not invalidate a whole-list read in flight.
    if (method === BACKGROUND_WORK_METHOD) {
      const change = backgroundWorkChange(envelope.cutex?.params);
      if (change) this.backgroundWork.record(change);
      return;
    }
    // claude-runtime-diagnostics-v1: the same non-durable status channel; patches rows, never invalidates reads.
    if (method === CLAUDE_DIAGNOSTICS_METHOD) {
      const change = claudeDiagnosticsChange(envelope.cutex?.params);
      if (change) this.backgroundWork.recordClaudeDiagnostics(change);
      return;
    }
    // Only what changes who this connection is or may see. Per-user preferences (cutex/users/me/…, e.g. the
    // layout pointer this desktop writes) and owner-device notices never restart the host's catalog.
    if (method === "cutex/users/changed" || method === "cutex/access/changed") this.invalidateAccess();
    else if (method.startsWith("cutex/components/") || method.startsWith("cutex/features/") ||
        method.startsWith("cutex/featureFlags/") || method.startsWith("cutex/settings/") || method.startsWith("cutex/capabilities/"))
      this.invalidateCapabilities();
    const native = envelope.native?.message.method ?? "";
    const params = envelope.cutex?.params as { cutexSessionId?: string } | undefined;
    const id = params?.cutexSessionId ?? envelope.cutexSessionId;
    if (method.startsWith("cutex/project/") || method.startsWith("cutex/projects/") || method.startsWith("cutex/agentManagement/"))
      this.sessionDeltas?.invalidate(); // Project membership/presentation is a separate authority.
    else if ((id && method && method !== "cutex/sessions/changed") || (method.startsWith("cutex/session/") && !method.includes("history/")) || method.startsWith("cutex/activity/") || method.startsWith("cutex/runtime/") ||
        native.startsWith("turn/") || native.startsWith("thread/status") || native === "thread/name/updated" || native === "thread/settings/updated") {
      if (id !== HOST_EVENT_SESSION_ID) this.sessionDeltas?.invalidate(id);
    } else if (method.startsWith("cutex/components/") || method.startsWith("cutex/settings/") || method.startsWith("cutex/profiles/"))
      this.sessionDeltas?.invalidateActive();
    if (method || native.startsWith("turn/") || native.startsWith("thread/status") || native === "thread/name/updated" || native === "thread/settings/updated")
      this.sidebarRefresh.invalidate();
    if (method.startsWith("cutex/project/") || method.startsWith("cutex/projects/") ||
        method.startsWith("cutex/agentManagement/") || (method === "cutex/sessions/changed" && !this.sessionDeltas)) {
      this.invalidateSidebarParts();
    } else if (method.startsWith("cutex/session/") && !method.includes("history/")) {
      if (/retire|restore|delete|created|fork/.test(method) && !this.sessionDeltas) this.invalidateSidebarParts();
      else {
        const params = envelope.cutex?.params as { cutexSessionId?: string } | undefined;
        const id = params?.cutexSessionId ?? envelope.cutexSessionId;
        const retired = this.retiredCache.peek();
        // Initial/unknown target reads remain conservative. Known active metadata never
        // invalidates the archive; retired names/defaults still update without a TTL.
        if (!retired || !id || retired.sessions.some(session => session.cutexSessionId === id))
          this.retiredCache = new SidebarReadCache<SessionList>();
      }
    }
  }

  private async readSidebar(client: CutexClient): Promise<SidebarSnapshot> {
    // Capture before awaiting: an old host must never fill a new host's caches.
    const retiredCache = this.retiredCache;
    const cachedCaps = this.capabilitiesCache.peek();
    const caps = cachedCaps === undefined ? await this.readCapabilities(client) : cachedCaps;
    const catalog = this.supportsSessionDeltas(caps) ? this.sessionDeltaCatalog(client) : undefined;
    if (!catalog && this.sessionDeltas) this.resetSessionDeltas();
    const catalogValue = catalog ? await catalog.read() : undefined;
    if (catalog) {
      if (this.sessionDeltas !== catalog) throw new Error("session catalog scope changed");
      if (catalog.membershipVersion !== this.sessionDeltaProjectsVersion) {
        this.projectsCache.invalidate(); this.operatorsCache.invalidate();
        this.sessionDeltaProjectsVersion = catalog.membershipVersion;
      }
    }
    const projectsCache = this.projectsCache, operatorsCache = this.operatorsCache;
    const projectsRead = projectsCache.read(() => client.projects({ background: true })).catch((error: unknown): ProjectsResponse | null => {
      if (error instanceof CutexApiError) return null;
      throw error;
    });
    const fetchesRosters = (list: ProjectsResponse) => list.projects.some(p => Number.isSafeInteger(p.operator_count) && p.operator_count! > 0);
    const operatorsRead = projectsRead.then(projects => projects ? operatorsCache.read(async () => {
      // The first live handshake replaces these caches. Give it a short head start on the
      // optional per-project fanout, without holding back the first sidebar or depending on SSE.
      const current = () => this.operatorsCache === operatorsCache && this.client === client;
      if (current() && !this.operatorsSettled && (this.hostFeedRead || this.awaitingFirstLive) && fetchesRosters(projects)) {
        await new Promise<void>(resolve => setTimeout(resolve, 500));
      }
      const roster = await readProjectOperators(projects.projects, id => client.project(id, { background: true }), current);
      // Failed projections must be tried again, without retaining the old role.
      if (projects.projects.some(p => Number.isSafeInteger(p.operator_count) && p.operator_count! >= 0 && !Object.hasOwn(roster ?? {}, p.project_id)))
        operatorsCache.invalidate();
      return roster;
    }) : undefined);
    operatorsRead.catch(() => { /* The sidebar read reports a failed projects read itself. */ });
    const [active, retired, projects, hostRows] = await Promise.all([
      catalogValue ? { sessions: catalogValue.active, claudeRuntime: catalogValue.claudeRuntime } : this.activeSessions(client),
      catalogValue ? { sessions: catalogValue.retired }
        : !this.archivedWanted ? { sessions: [], pending: true as const }
        : retiredCache.read(() => client.sessions("retired", { background: true })).catch(() => ({ sessions: [], failed: true as const })),
      projectsRead,
      // users: `/v2/host/sessions` is owner-only; another user's rows (name, project) come from its
      // filtered summary instead, so the sidebar still groups its agents by project.
      catalogValue ? catalogValue.hostRows : this.allHostRows(client).catch((error: unknown) => (error instanceof CutexApiError && error.status === 403 ? this.summaryHostRows(client) : {})),
    ]);
    // The host's first sidebar does not wait for the projects' Operator rosters (one workspace read per project
    // with Operators; perf audit 2026-11-24 #5): it shows without them (Operator unknown, as for an older host) and
    // is read again once they are in. Later reads wait for them as before, so a replaced Operator never shows stale.
    const fetchesOperators = !!projects && fetchesRosters(projects);
    let projectOperators: Awaited<typeof operatorsRead>;
    if (this.operatorsSettled || !fetchesOperators) {
      projectOperators = await operatorsRead;
      if (this.operatorsCache === operatorsCache) this.operatorsSettled = true;
    } else {
      // Projects without Operators are known to have none (no read); the others stay unknown until read.
      projectOperators = Object.fromEntries(projects!.projects.filter(p => p.operator_count === 0).map(p => [p.project_id, [] as string[]]));
      void operatorsRead.then(() => {
        if (this.client !== client || this.operatorsCache !== operatorsCache) return;
        this.operatorsSettled = true;
        this.sidebarRefresh.invalidateNow();
        this.emit("sidebarChanged", { reason: "project_operators" });
      }, () => { /* Unsettled: the next read tries again. */ });
    }
    const claudeRuntime = active.claudeRuntime;
    const archivedPending = catalogValue ? catalogValue.archivedPending === undefined ? undefined : { count: catalogValue.archivedPending }
      : "pending" in retired ? { count: null } : undefined;
    const activeIncomplete = catalogValue ? !!catalogValue.missing : this.hiddenRefused;
    const partial = ("failed" in retired && retired.failed) || !!archivedPending || activeIncomplete;
    return { active: active.sessions, retired: retired.sessions, projects, hostRows, operatorRestartRequired: this.operatorRestartNotices.current(active.sessions), ...(projectOperators ? { projectOperators } : {}), ...(claudeRuntime ? { claudeRuntime } : {}),
      ...(partial ? { partial: true as const } : {}),
      ...(partial && !activeIncomplete ? { activeComplete: true as const } : {}),
      ...(archivedPending ? { archivedPending } : {}) };
  }

  private supportsSessionDeltas(caps: CapabilitiesView | null): boolean {
    return caps?.featureList?.includes("session-deltas-v1") === true && caps.featureList.includes("session-deltas-host-v1") && userAccessOf(caps).isOwner;
  }

  private resetSessionDeltas(): void {
    if (this.progressTimer) clearTimeout(this.progressTimer);
    this.progressTimer = undefined;
    this.progressAt = Number.NEGATIVE_INFINITY;
    this.sessionDeltas?.dispose(); this.sessionDeltas = undefined;
    this.sessionDeltaProjectsVersion = -1;
    if (this.sessionDeltaPoll) clearInterval(this.sessionDeltaPoll);
    this.sessionDeltaPoll = undefined;
  }

  private sessionDeltaCatalog(client: CutexClient): SessionDeltaCatalog {
    if (client !== this.client) throw new Error("session catalog host changed");
    if (this.sessionDeltas) return this.sessionDeltas;
    const options = { background: true };
    const batch = this.capabilitiesCache.peek()?.featureList?.includes("session-deltas-resources-v1") === true;
    const catalog = new SessionDeltaCatalog({
      page: (lifecycle, cursor) => client.sessionPage({ lifecycle, cursor, limit: batch ? 50 : 200, maxBytes: 262144,
        ...(batch && lifecycle === "active" ? { include: "resource,hostRow" as const } : {}),
      }, options),
      changes: cursor => client.sessionChanges(cursor, { limit: 1000, maxBytes: 65536 }, options),
      session: async (id, lifecycle) => {
        for (const kind of [lifecycle, lifecycle === "active" ? "retired" : "active"] as const) {
          try { return await client.session(id, kind, options); }
          catch (error) { if (!(error instanceof CutexApiError && error.status === 404)) throw error; }
        }
        return null;
      },
      hostRow: id => client.hostSession(id, options),
      retired: async () => (await client.sessions("retired", options)).sessions,
      // A whole-catalog reread (project / Agent Management events, status gaps) walks these pages, not every row.
      pagedResources: batch,
    }, (loaded, total) => this.sidebarProgress(catalog, loaded, total));
    if (this.archivedWanted) catalog.wantArchived();
    this.sessionDeltas = catalog;
    // Other-process and previous-build writes do not publish in-process wake hints.
    // Poll the bounded durable transport too, without forcing catalog snapshots on SSE gaps.
    let polling = false;
    const poll = (force = false) => {
      if (polling || this.sessionDeltas !== catalog || this.state.kind !== "connected" || !this.supportsSessionDeltas(this.capabilitiesCache.peek() ?? null)) return;
      if (!force && !this.inView && Date.now() - this.polledAt < OFF_VIEW_POLL_MS) return;
      polling = true; this.polledAt = Date.now();
      const revision = catalog.version;
      void catalog.read().then(() => {
        if (this.sessionDeltas === catalog && catalog.version !== revision)
          this.emit("hostResync", { reason: "session_catalog_changed" });
      }).catch(() => { /* Keep the cursor; a later hint/poll retries transient failures. */ }).finally(() => { polling = false; });
    };
    this.pollNow = () => poll(true);
    this.sessionDeltaPoll = setInterval(poll, 5000);
    this.sessionDeltaPoll.unref?.();
    return catalog;
  }

  /** Host rows of the agents a non-owner user sees (`GET /v2/summary`, filtered by cutex); {} on any error. */
  private async summaryHostRows(client = this.requireClient()): Promise<Record<string, HostSessionRow>> {
    try {
      const summary = await client.summary(undefined, { background: true });
      const projects = new Map(summary.projects.map((p) => [p.id, p.name]));
      return Object.fromEntries(summary.agents.map((a) => [a.id, {
        id: a.id, name: a.name, kind: a.kind ?? "agent", hostId: summary.hostId, profile: null, provider: a.provider,
        projectId: a.projectId, projectName: a.projectId ? projects.get(a.projectId) ?? null : null,
        cwd: null, state: a.status, generation: 0, nativeId: null,
      } satisfies HostSessionRow]));
    } catch {
      return {};
    }
  }

  private async allHostRows(client = this.requireClient()): Promise<Record<string, HostSessionRow>> {
    const rows: Record<string, HostSessionRow> = {};
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const result = await client.hostSessions("", cursor, 200, { background: true });
      for (const row of result.data) rows[row.id] = row;
      if (!result.nextCursor) return rows;
      cursor = result.nextCursor;
    }
    logError({ source: "sidebar-pagination", message: "host session listing truncated at page limit", pages: 50, rows: Object.keys(rows).length });
    return rows;
  }

  /**
   * The client whose host offers history-media-refs (design 025): its history reads ask for media
   * as `cutex-media:` references, read back one by one with historyMedia. Older cutex refuses the
   * parameter, so it is only sent to the client the capability came from.
   */
  private mediaRefsClient: CutexClient | null = null;
  /** The client whose host offers bootstrap-bounded-bus (`bus=bounded` and bus-messages pages go only to it). */
  private boundedBusClient: CutexClient | null = null;
  private interactionHistoryClient: CutexClient | null = null;

  private mediaRefs(client: CutexClient): boolean {
    return this.mediaRefsClient === client;
  }

  /** `opts.boundedBus`: an ordinary page open; sent as `bus=bounded` only to a host with bootstrap-bounded-bus. */
  async bootstrap(sessionId: string, turnLimit?: number, opts?: { boundedBus?: boolean }) {
    const client = this.requireClient();
    if (opts?.boundedBus && this.capabilitiesCache.peek() === undefined) {
      const generation = this.gen, access = this.accessRevision;
      await this.negotiateSessionCapabilities(client);
      this.assertInputScope(client, generation);
      if (access !== this.accessRevision) throw new Error("access changed");
    }
    const boundedBus = opts?.boundedBus === true && this.boundedBusClient === client;
    return client.bootstrap(sessionId, { turnLimit, mediaRefs: this.mediaRefs(client), ...(boundedBus ? { boundedBus } : {}) });
  }

  /** bootstrap-bounded-bus: a page of the agent's bus messages linked to turns / items; null on a host without it. */
  async busMessages(sessionId: string, query: import("../shared/boundedBus").BusMessagesRequest): Promise<import("@cutex-desktop/protocol").BusMessagesPage | null> {
    const client = this.requireClient();
    if (this.boundedBusClient !== client) return null;
    return client.busMessages(sessionId, { direction: query.direction, cursor: query.cursor, limit: query.limit, turnIds: query.turnIds, itemIds: query.itemIds });
  }

  /** session-interaction-history-v1: a page of saved answered questions / approvals; null on a host without it. */
  async interactionHistoryPage(sessionId: string, request: InteractionHistoryRequest): Promise<InteractionHistoryPage | null> {
    const client = this.requireClient();
    if (this.interactionHistoryClient !== client) return null;
    const turnIds = Array.isArray(request?.turnIds) ? request.turnIds.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, INTERACTION_TURN_CHUNK) : undefined;
    const limit = typeof request?.limit === "number" && Number.isInteger(request.limit) ? Math.min(Math.max(request.limit, 1), INTERACTION_PAGE_LIMIT) : undefined;
    const cursor = typeof request?.cursor === "string" && request.cursor ? request.cursor : undefined;
    return client.sessionInteractionHistory(sessionId, { limit, cursor, turnIds: turnIds?.length ? turnIds : undefined });
  }

  /** An image of a `media=ref` history (`cutex-media:<session>/<sha256>`); null when the host no longer has it. */
  async historyMedia(sessionId: string, sha256: string, expected?: HistoryMediaExpected): Promise<HistoryMediaPayload | null> {
    const ref = mediaReadRequest(sessionId, sha256, expected), client = this.requireClient(), generation = this.gen;
    return this.cachedMedia(client, generation, "media", ref.sessionId, ref.sha256, ref.expected, () => client.historyMedia(ref.sessionId, ref.sha256, { transport: "bytes", ...(ref.expected ? { expected: ref.expected } : {}) }));
  }

  async eventBlob(sessionId: string, sha256: string, expected?: HistoryMediaExpected): Promise<HistoryMediaPayload | null> {
    const ref = mediaReadRequest(sessionId, sha256, expected), client = this.requireClient(), generation = this.gen;
    const payload = await this.cachedMedia(client, generation, "blob", ref.sessionId, ref.sha256, ref.expected, () => client.eventBlob(ref.sessionId, ref.sha256, ref.expected));
    return payload && "bytes" in payload && payload.bytes.length <= MAX_EVENT_MEDIA_BYTES ? payload : null;
  }

  /** owner-attachment-history-read-v1: an owner image forwarded to this recipient session; null on 404 / no image. */
  async receivedImage(sessionId: string, ref: string): Promise<HistoryMediaPayload | null> {
    if (typeof sessionId !== "string" || !sessionId || sessionId.length > 200) throw new Error("bad session id");
    const uuid = attachmentUuid(ref);
    if (!uuid) throw new Error("bad attachment ref");
    const client = this.requireClient(), generation = this.gen;
    return this.cachedMedia(client, generation, "received", sessionId, uuid, undefined, () => client.receivedImage(sessionId, `cutex:attachment/${uuid}`));
  }

  private async cachedMedia(client: CutexClient, generation: number, kind: string, sessionId: string, sha: string, expected: HistoryMediaExpected | undefined, read: () => Promise<unknown>): Promise<HistoryMediaPayload | null> {
    const cache = currentImageCache();
    if (!cache) { const payload = await read(); this.assertInputScope(client, generation); return this.mediaPayload(payload, expected); }
    let legacy: HistoryMediaPayload | null = null;
    const image = await cache.read([this.imageCacheScope(client), kind, sessionId, sha, expected ?? null], async () => {
      const payload = this.mediaPayload(await read(), expected); this.assertInputScope(client, generation);
      if (!payload || !("bytes" in payload)) { legacy = payload; return null; }
      return { bytes: payload.bytes instanceof Uint8Array ? payload.bytes : new Uint8Array(payload.bytes), mime: payload.mime };
    }, kind === "blob" ? sha : undefined);
    this.assertInputScope(client, generation);
    return image ? this.mediaPayload({ ...image, size: image.bytes.length }, expected) : legacy;
  }

  private mediaPayload(media: unknown, expected?: HistoryMediaExpected): HistoryMediaPayload | null {
    if (!mediaRecord(media)) return null;
    if (media.bytes instanceof Uint8Array && typeof media.mime === "string" && media.size === media.bytes.length
      && media.bytes.length > 0 && media.bytes.length <= (expected ? MAX_EVENT_MEDIA_BYTES : 64 * 1024 * 1024)
      && (!expected || (media.mime === expected.mime && media.size === expected.size))) {
      return { bytes: media.bytes, mime: media.mime, size: media.bytes.length };
    }
    // Additive compatibility with older image clients; real byte reads never encode to base64.
    return !expected && typeof media.contentType === "string" && /^image\/(?:png|jpeg|webp)$/.test(media.contentType)
      && typeof media.data === "string" && media.data.length <= 64 * 1024 * 1024 * 4 / 3
      ? { dataUrl: `data:${media.contentType};base64,${media.data}` } : null;
  }

  async imageAction(input: ImageActionInput, action: "copy" | "save"): Promise<ImageActionResult> {
    if (action !== "copy" && action !== "save") throw new Error("invalid_image_action");
    const client = this.client, generation = this.gen;
    const check = () => { if (this.client !== client || this.gen !== generation) throw new Error("host switched"); };
    const image = await imageActionBytes(input, (sessionId, sha, expected, blob) => blob ? this.eventBlob(sessionId, sha, expected) : this.historyMedia(sessionId, sha, expected));
    check();
    const decoded = nativeImage.createFromBuffer(Buffer.from(image.bytes.buffer, image.bytes.byteOffset, image.bytes.byteLength));
    if (decoded.isEmpty()) throw new Error("image_unavailable");
    if (action === "copy") {
      const png = new Uint8Array(decoded.toPNG());
      check();
      await clipboard.write([new ClipboardItem({ "image/png": new Blob([png], { type: "image/png" }) })]);
      return { status: "copied" };
    }
    const win = BrowserWindow.getFocusedWindow() ?? appWindows()[0];
    const defaultPath = downloadFilename("image", { extension: image.extension, mime: image.mime });
    const options = { defaultPath, filters: downloadFilters(defaultPath, image.mime) };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    check();
    if (result.canceled || !result.filePath) return { status: "cancelled" };
    await writeFile(result.filePath, image.bytes);
    return { status: "saved" };
  }

  async history(sessionId: string, cursor?: string | null, limit = 20) {
    try {
      const client = this.requireClient();
      return await client.history(sessionId, { limit, cursor, mediaRefs: this.mediaRefs(client) });
    } catch (e) {
      if (e instanceof CutexApiError && (e.status === 404 || e.status === 409)) return null;
      throw e;
    }
  }

  /** Join the connection's shared probe. Old or slow hosts still serve the compatibility form. */
  private async negotiateSessionCapabilities(client: CutexClient): Promise<void> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([this.readCapabilities(client, { signal: controller.signal }), new Promise<never>((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error("session capability probe timed out")); }, 1_500);
      })]);
    } catch { /* Capability negotiation cannot stall a session open. */ }
    finally { if (timer !== undefined) clearTimeout(timer); }
  }

  async subscribe(sessionId: string, from: Parameters<DesktopApi["subscribe"]>[1]): Promise<void> {
    const client = this.requireClient();
    const attempt = ++this.sessionFeedAttempt;
    this.sessionFeedAttempts.set(sessionId, attempt);
    if (this.liveDeltasClient !== client) await this.negotiateSessionCapabilities(client);
    if (this.client !== client || this.sessionFeedAttempts.get(sessionId) !== attempt) return;
    // A new bootstrap advances the subscription checkpoint. Recover outcomes of
    // owner inputs that were held before it, without replaying native deltas into
    // the already rebuilt thread and without submitting any input again.
    if (from.ownerAdmissionReplay) {
      this.sessionFeeds.get(sessionId)?.stop();
      this.sessionFeeds.delete(sessionId);
      const replay = from.ownerAdmissionReplay;
      const ids = new Set(replay.ids);
      let after = replay.after;
      const signal = AbortSignal.timeout(10_000);
      for (let pageCount = 0; ; pageCount++) {
        if (pageCount >= 20) throw new Error("owner admission receipt recovery exceeded its read budget; reload to retry");
        const page = await client.events({ cutexSessionId: sessionId, streamId: from.streamId, ...(after ? { after } : {}), limit: 1000 }, { signal });
        if (this.client !== client || this.sessionFeedAttempts.get(sessionId) !== attempt) return;
        for (const envelope of page.events) {
          if (envelope.sequence > replay.throughSequence) break;
          const id = (envelope.cutex?.params as { clientUserMessageId?: string } | undefined)?.clientUserMessageId;
          if (id && ids.has(id) && /^cutex\/userInput\/(held|submitted|queued|failed)$/.test(envelope.cutex?.method ?? ""))
            this.emit("sessionEvent", { sessionId, envelope: withoutLiveImages(withoutCreatorPathsDetail(envelope)) });
        }
        if (!page.hasMore || page.events.some(event => event.sequence >= replay.throughSequence)) break;
        if (!page.nextCursor || page.nextCursor === after) throw new Error("owner admission receipt recovery did not advance; reload to retry");
        after = page.nextCursor;
      }
    }
    const liveDeltas = this.liveDeltasClient === client && this.liveDeltasSupported;
    let latestGeneration = -1;
    let liveGeneration = -1;
    const again = this.mediaResyncAgain.delete(sessionId);
    this.mediaResyncPending.delete(sessionId);
    this.mediaResyncEmitted.delete(sessionId);
    this.sessionFeeds.get(sessionId)?.stop();
    const feed = new EventFeed(
      this.requireClient(),
      {
        event: (envelope) => {
          if (this.sessionFeeds.get(sessionId) !== feed) return;
          const generation = envelope.correlation?.runtimeGeneration;
          if (generation != null) latestGeneration = Math.max(latestGeneration, generation);
          this.emit("sessionEvent", { sessionId, envelope: withoutLiveImages(withoutCreatorPathsDetail(envelope)) });
          if (needsFullTextRepair(envelope, liveDeltas && generation != null && generation === liveGeneration && generation === latestGeneration)) this.repairFullText(envelope, sessionId, feed);
          else this.resyncPartialMedia(envelope, sessionId);
        },
        liveDelta: (frame) => {
          if (this.sessionFeeds.get(sessionId) === feed) {
            if (frame.runtimeGeneration >= latestGeneration) liveGeneration = frame.runtimeGeneration;
            this.emit("sessionLiveDelta", { sessionId, frame });
          }
        },
        liveReset: () => {
          if (this.sessionFeeds.get(sessionId) === feed) this.emit("sessionLiveReset", { sessionId });
        },
        traffic: (sample) => { if (this.sessionFeeds.get(sessionId) === feed) this.sessionTraffic.add(sample); },
        resync: (reason) => {
          if (this.sessionFeeds.get(sessionId) !== feed) return;
          this.sessionFeedAttempts.delete(sessionId);
          this.sessionFeeds.delete(sessionId);
          this.emit("sessionResync", { sessionId, reason });
        },
        status: (status) => { if (this.sessionFeeds.get(sessionId) === feed) this.emit("sessionStatus", { sessionId, status }); },
      },
      { cutexSessionId: sessionId, streamId: from.streamId, after: from.after ?? undefined, liveDeltas },
    );
    this.sessionFeeds.set(sessionId, feed);
    feed.start();
    if (again) this.queuePartialMediaResync(sessionId);
  }

  async unsubscribe(sessionId: string): Promise<void> {
    this.sessionFeedAttempts.delete(sessionId);
    this.mediaResyncPending.delete(sessionId);
    this.mediaResyncEmitted.delete(sessionId);
    this.mediaResyncAgain.delete(sessionId);
    this.sessionFeeds.get(sessionId)?.stop();
    this.sessionFeeds.delete(sessionId);
  }

  async submit(sessionId: string, text: string, strategy: "auto" | "queue" | "interrupt", startIfOffline = false, options: SubmitOptions = {}) {
    const client = this.requireClient();
    const joinDelegation = ownerJoinIntent(options.joinDelegation);
    const generation = this.gen;
    const clientUserMessageId = typeof options.clientUserMessageId === "string" && options.clientUserMessageId.length <= 128 ? options.clientUserMessageId : undefined;
    // interrupt-send-many-v1: only with an interrupt and never with a join (the host refuses both combinations).
    const interruptSend = strategy === "interrupt" && !joinDelegation ? interruptSendSelection(options.interruptSend, clientUserMessageId) : undefined;
    const trace = { sessionId, clientUserMessageId, hostId: this.state.kind === "connected" ? this.state.hostId : undefined };
    const extra = sanitizeExtraInput(options.extra ?? []);
    // Plain files of the draft (shared file transfer 1C) are not input items: they go as `fileAttachments` below.
    const uploadIds = extra.flatMap((item) => (item.type === "cutexFileUpload" ? [item.id] : []));
    const items = await traceSendStage({ ...trace, stage: "prepare-input" }, (record) => logError({ ...record }),
      () => this.remoteInput(sessionId, extra.filter((item) => item.type !== "cutexFileUpload"), client, generation));
    this.assertInputScope(client, generation);
    // An image-only message has no text item (cute-codex accepts any non-empty input list).
    const input = text.trim() || items.length === 0 ? [{ type: "text", text, text_elements: [] }, ...items] : items;
    const httpTrace = submitHttpTraceBuffer();
    // Capabilities are populated by connection/bootstrap. Do not add a probe or
    // opt an older host into a response its client cannot reconcile.
    const caps = this.capabilitiesCache.peek();
    const allowHeld = caps?.featureList?.some(feature => feature === "owner-admission-held-v1" || feature === "ownerAdmissionHeldV1") === true
      || caps?.features?.ownerAdmissionHeldV1 === true;
    // mention-grants-v1: only to a host that says it has it; an older host never sees the field.
    const mentionGrants = options.mentionGrants === undefined ? undefined : asMentionGrantsSubmit(options.mentionGrants);
    if (options.mentionGrants !== undefined && !mentionGrants) throw new Error(MENTION_GRANT_FAILURE + JSON.stringify({ code: "invalidIntent", retryable: false }));
    if (mentionGrants && caps?.featureList?.includes(MENTION_GRANTS_FEATURE) !== true) throw new Error(MENTION_GRANT_FAILURE + JSON.stringify({ code: "featureUnsupported", retryable: false }));
    if (mentionGrants && clientUserMessageId === undefined) throw new Error(MENTION_GRANT_FAILURE + JSON.stringify({ code: "invalidIntent", retryable: false }));
    // session-file-attachments-v1: the draft's committed files, only to a host that has them (an older host never sees the field).
    if (uploadIds.length > FILE_ATTACHMENTS_PER_MESSAGE) throw new Error("file_attachments_too_many");
    if (uploadIds.length && (caps?.featureList?.includes(SESSION_FILE_ATTACHMENTS) !== true || this.state.kind !== "connected")) throw new Error("file attachments are unavailable on this host");
    const fileAttachments = uploadIds.length && this.state.kind === "connected" ? fileAttachmentsForSubmit(this.state.hostId, sessionId, uploadIds) : undefined;
    const submitOptions = {
      startIfOffline: joinDelegation ? false : startIfOffline, clientUserMessageId, joinDelegation,
      ...(allowHeld ? { allowHeld: true } : {}), ...(interruptSend ? { interruptSend } : {}),
      ...(mentionGrants ? { mentionGrants } : {}), ...(fileAttachments?.length ? { fileAttachments } : {}),
    };
    const ingressAll = caps?.featureList?.includes(OWNER_INGRESS_ALL) === true || caps?.features?.ownerIngressAllV1 === true;
    const ingress = (ingressAll || caps?.featureList?.includes(OWNER_INGRESS) === true || caps?.features?.ownerIngressV1 === true)
      && userAccessOf(caps).isOwner && supportsIngressSubmit(strategy, input, submitOptions, ingressAll);
    const hostTraffic = this.hostTraffic, sessionTraffic = this.sessionTraffic;
    const result = await traceSendStage({ ...trace, stage: "daemon-submit" }, (record) => logError({
      ...record, httpStages: httpTrace.snapshot(),
      hostSse: hostTraffic.snapshot(), sessionSse: sessionTraffic.snapshot(),
    }), async () => {
      try {
        return await client.submitInput(sessionId, input, strategy, { ...submitOptions, ...(ingress ? { ingress: true, ...(ingressAll ? { ingressAll: true } : {}) } : {}), onHttpTrace: httpTrace.observe });
      } catch (error) {
        if (error instanceof CutexApiError && error.ownerIngressBlocked) throw new Error(ownerIngressWaitMessage(error.retryAfterMs, error.code));
        // A grant refusal (per chip): said as such, so the composer keeps the draft and marks the chip.
        const grantError = mentionGrants ? mentionGrantErrorOf(error) : null;
        if (grantError) throw new Error(MENTION_GRANT_FAILURE + JSON.stringify(grantError));
        // Only a definite pre-execution refusal authorizes repeating an offline send.
        const wire = startIfOffline && !joinDelegation ? hostBusyActionWire(error) : null;
        if (wire) {
          logSteerFailure("cutex/userInput/submit", sessionId, error);
          throw new Error(wire);
        }
        throw error;
      }
    });
    this.assertInputScope(client, generation);
    if (fileAttachments?.length) fileAttachmentsSent(uploadIds);
    return result;
  }

  // Files are chosen on this machine. Local host: sent as localImage paths; remote host: uploaded
  // on send (remoteInput), so the chosen paths are remembered.
  async pickImages(maxBytes?: number): Promise<PickedImage[]> {
    const generation = this.gen;
    const epoch = this.pickedImageReads.epoch;
    const limit = typeof maxBytes === "number" && maxBytes > 0 ? Math.min(maxBytes, MAX_IMAGE_BYTES) : MAX_IMAGE_BYTES;
    const win = BrowserWindow.getFocusedWindow() ?? appWindows()[0];
    const options = { properties: ["openFile", "multiSelections"] as ("openFile" | "multiSelections")[], filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp"] }] };
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (r.canceled || generation !== this.gen || epoch !== this.pickedImageReads.epoch) return [];
    if (r.filePaths.length > MAX_IMAGE_SELECTION) throw new Error("image_selection_too_many");
    const picked = await Promise.all(r.filePaths.map(path => this.pickedImageReads.add(path, limit)));
    if (generation !== this.gen || epoch !== this.pickedImageReads.epoch) return [];
    for (const p of picked) if (!p.error && !p.shrunk) this.pickedImages.add(p.path);
    return picked;
  }

  readPickedImage(ticket: string): Promise<Uint8Array<ArrayBuffer>> {
    return this.pickedImageReads.next(ticket);
  }

  releasePickedImages(tickets: string[]): Promise<void> {
    return this.pickedImageReads.releaseMany(tickets);
  }

  // Main only. A new document may reuse this connection, never its pending chooser.
  clearPickedImageReads(): Promise<void> {
    return this.pickedImageReads.clear();
  }

  async interrupt(sessionId: string, threadId: string, turnId: string): Promise<void> {
    await this.requireClient().interrupt(sessionId, threadId, turnId);
  }

  async listModels(sessionId: string): Promise<ModelOption[]> {
    // Every page (a relay Profile lists 79+ models; the old `limit: 100` cut longer lists silently), hidden rows
    // included and marked: the picker leaves them out, but a hidden current model is still listed (not 「不支持」).
    const rows: ModelListResponse["data"] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MODEL_LIST_PAGES; page++) {
      const result: ModelListResponse = await this.requireClient().native<ModelListResponse>(sessionId, "model/list", { limit: MODEL_LIST_PAGE, includeHidden: true, ...(cursor ? { cursor } : {}) });
      rows.push(...result.data);
      cursor = result.nextCursor ?? null;
      if (!cursor || !result.data.length) break;
    }
    return rows.map((m) => ({
      id: m.id,
      model: m.model,
      displayName: m.displayName,
      description: m.description,
      efforts: m.supportedReasoningEfforts.map((e) => e.reasoningEffort),
      defaultEffort: m.defaultReasoningEffort,
      isDefault: m.isDefault,
      inputModalities: m.inputModalities ?? [],
      fastTier: fastTierOf(m),
      speedTiers: speedTiersOf(m),
      ...(m.hidden ? { hidden: true } : {}),
      ...(m.modelSpecialty ? { specialty: m.modelSpecialty } : {}),
      // cutex resolved-reasoning-effort (Claude): the SDK alias resolution, not in the generated protocol types.
      ...aliasFieldsOf(m),
    }));
  }

  async updateThreadSettings(sessionId: string, threadId: string, patch: Record<string, unknown>): Promise<ThreadSettingsUpdateResult> {
    const result = await this.requireClient().native<{ appliesOn?: unknown } | null | undefined>(sessionId, "thread/settings/update", { ...patch, threadId });
    // Only the two known values pass to the renderer; anything else (older runtimes answer {} or nothing) = applied now.
    const appliesOn = result && typeof result === "object" ? result.appliesOn : undefined;
    return appliesOn === "now" || appliesOn === "nextTurn" ? { appliesOn } : {};
  }

  async profileQuota(profile: string, refresh = false): Promise<QuotaGauge[]> {
    try {
      const result = await this.requireClient().request<{ gauges: QuotaGauge[] }>(
        "GET",
        `/v2/profiles/${encodeURIComponent(profile)}/quota`,
        { query: refresh ? { refresh: "true" } : undefined },
      );
      return result.gauges ?? [];
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return [];
      throw error;
    }
  }

  async profileQuotaDetail(profile: string, options?: { cacheOnly?: boolean }): Promise<ProfileQuotaDetail | null> {
    if (typeof profile !== "string" || !profile || profile.length > 200) throw new Error("bad profile");
    if (options !== undefined && (options === null || typeof options !== "object" || (options.cacheOnly !== undefined && typeof options.cacheOnly !== "boolean"))) throw new Error("bad options");
    // cutex profile-quota-cache-only: the daemon's snapshot only (the renderer asks only when the host advertises it).
    const cacheOnly = options?.cacheOnly === true;
    try {
      const r = await this.requireClient().request<{ source?: string | null; gauges?: QuotaGauge[]; nativeQuota?: Record<string, unknown> | null }>("GET", `/v2/profiles/${encodeURIComponent(profile)}/quota`, {
        query: cacheOnly ? { cacheOnly: "true" } : undefined,
      });
      return { source: r.source ?? null, gauges: r.gauges ?? [], nativeQuota: r.nativeQuota ?? null };
    } catch (error) {
      if (cacheOnly && error instanceof CutexApiError && error.status === 422 && error.code === "quota_cache_unsupported") return { source: null, gauges: [], nativeQuota: null, cacheUnsupported: true };
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  /** `GET /v2/profiles/{p}/reset-credits` (cutex `profile-reset-credits`); null when the route is missing. */
  async profileResetCredits(profile: string, refresh = false): Promise<ResetCreditsView | null> {
    if (typeof profile !== "string" || !profile || profile.length > 200) throw new Error("bad profile");
    try {
      const raw = await this.requireClient().request<unknown>("GET", `/v2/profiles/${encodeURIComponent(profile)}/reset-credits`, {
        query: refresh ? { refresh: "true" } : undefined,
      });
      return resetCreditsViewOf(raw);
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  /** `POST /v2/profiles/{p}/reset-credits/consume`: uses one reset credit. Only after the owner's confirm. */
  async consumeResetCredit(profile: string, body: { idempotencyKey: string; creditId?: string | null }): Promise<ResetConsumeResult> {
    if (typeof profile !== "string" || !profile || profile.length > 200) throw new Error("bad profile");
    if (!body || typeof body.idempotencyKey !== "string" || !validIdempotencyKey(body.idempotencyKey)) throw new Error("bad idempotency key");
    const creditId = typeof body.creditId === "string" && body.creditId.length > 0 && body.creditId.length <= 200 ? body.creditId : undefined;
    try {
      const raw = await this.requireClient().request<unknown>("POST", `/v2/profiles/${encodeURIComponent(profile)}/reset-credits/consume`, {
        body: { idempotencyKey: body.idempotencyKey, ...(creditId ? { creditId } : {}) },
      });
      return consumeResultOf(raw);
    } catch (error) {
      if (error instanceof CutexApiError) return consumeErrorOf(error.status, error.code);
      throw error;
    }
  }

  /** `GET /v2/profiles/{p}/reset-credits/schedule` (cutex `profile-reset-credit-schedule`, Root only); null when the route is missing. */
  async profileResetSchedule(profile: string): Promise<ResetScheduleView | null> {
    if (typeof profile !== "string" || !profile || profile.length > 200) throw new Error("bad profile");
    try {
      return resetScheduleViewOf(await this.requireClient().request<unknown>("GET", `/v2/profiles/${encodeURIComponent(profile)}/reset-credits/schedule`, { background: true }));
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  /** `PUT /v2/profiles/{p}/reset-credits/schedule {expectedRevision, policy}`: the body is rebuilt from known fields. */
  async saveProfileResetSchedule(profile: string, body: { expectedRevision: number; policy: ResetSchedulePolicy }): Promise<ResetScheduleView | null> {
    if (typeof profile !== "string" || !profile || profile.length > 200) throw new Error("bad profile");
    const raw = await this.requireClient().request<unknown>("PUT", `/v2/profiles/${encodeURIComponent(profile)}/reset-credits/schedule`, { body: resetScheduleBody(body) });
    return resetScheduleViewOf(raw);
  }

  // ---------- mention grants v1 (cutex-client mentions/grantsApi) ----------
  private readonly grantsApi = mentionGrantsApi(() => this.requireClient());
  mentionGrantResolve(body: { recipient: GrantAgent; resource: GrantResource; actionId?: string }) { return this.grantsApi.mentionGrantResolve(body); }
  mentionGrantPrepare(body: { clientMessageId: string; actionId: string; intent: GrantIntent }) { return this.grantsApi.mentionGrantPrepare(body); }
  mentionGrantList(query: { parentId?: string; state?: GrantState; cursor?: string }) { return this.grantsApi.mentionGrantList(query); }
  mentionGrantGet(grantId: string) { return this.grantsApi.mentionGrantGet(grantId); }
  mentionGrantRevoke(grantId: string, body: { actionId: string; expectedRevision: number }) { return this.grantsApi.mentionGrantRevoke(grantId, body); }
  mentionGrantSubmission(messageId: string, recipientSessionId?: string) { return this.grantsApi.mentionGrantSubmission(messageId, recipientSessionId); }

  async readRateLimits(sessionId: string): Promise<Record<string, unknown> | null> {
    try {
      // No params: the app-server schema rejects `{}` for this method.
      const result = await this.requireClient().native<{ rateLimits?: Record<string, unknown> | null }>(sessionId, "account/rateLimits/read", undefined);
      return result?.rateLimits ?? null;
    } catch {
      return null;
    }
  }

  async windowsSandboxReadiness(sessionId: string): Promise<WindowsSandboxReadiness | null> {
    try {
      // No params: the app-server schema wants none for this method.
      const result = await this.requireClient().native<{ status?: unknown }>(sessionId, "windowsSandbox/readiness", undefined);
      return windowsSandboxReadinessOf(result?.status);
    } catch {
      return null;
    }
  }

  setupWindowsSandbox(sessionId: string): Promise<{ started: boolean }> {
    return this.requireClient().native<{ started: boolean }>(sessionId, "windowsSandbox/setupStart", { mode: "unelevated" });
  }

  quotaConfig(profile: string): Promise<QuotaConfigView> {
    return this.requireClient().request<QuotaConfigView>("GET", `/v2/profiles/${encodeURIComponent(profile)}/quota-config`);
  }

  putQuotaConfig(profile: string, patch: Parameters<DesktopApi["putQuotaConfig"]>[1]): Promise<QuotaConfigView> {
    return this.requireClient().request<QuotaConfigView>("PUT", `/v2/profiles/${encodeURIComponent(profile)}/quota-config`, { body: patch });
  }

  async capabilities(): Promise<CapabilitiesView | null> {
    return this.readCapabilities(this.requireClient());
  }

  private readCapabilities(client: CutexClient, options: { signal?: AbortSignal } = {}): Promise<CapabilitiesView | null> {
    const cache = this.capabilitiesCache;
    const load = async () => {
      const caps = await this.loadCapabilities(client, options);
      // A missing route can appear after an in-place daemon upgrade; don't memoize absence.
      if (caps === null) cache.invalidate();
      return caps;
    };
    return cache.read(() => {
      const signal = options.signal;
      if (!signal) return load();
      return new Promise<CapabilitiesView | null>((resolve, reject) => {
        const abort = () => reject(new Error("capability probe aborted"));
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
        load().then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
      });
    });
  }

  private async loadCapabilities(client: CutexClient, options: { signal?: AbortSignal }): Promise<CapabilitiesView | null> {
    const access = this.accessRevision, revision = this.capabilitiesRevision;
    const raw = await client.capabilities<CapabilitiesView>(options);
    if (options.signal?.aborted || this.client !== client || access !== this.accessRevision || revision !== this.capabilitiesRevision) throw new Error("capability scope changed");
    const blobs = raw?.eventMediaBlobs === true || raw?.featureList?.some(feature => feature === EVENT_MEDIA_BLOBS_FEATURE || feature === "eventMediaBlobs");
    let caps = blobs && !raw?.featureList?.includes(EVENT_MEDIA_BLOBS_FEATURE)
      ? { ...raw!, featureList: [...(raw?.featureList ?? []), EVENT_MEDIA_BLOBS_FEATURE] } : raw;
    if (caps?.features?.paParityV1 === true && !caps.featureList?.includes(PA_PARITY_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), PA_PARITY_FEATURE] };
    if (caps?.features?.profileLoginHints === true && !caps.featureList?.includes(LOGIN_HINTS))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), LOGIN_HINTS] };
    if (caps?.features?.profileKeyCheckV2 === true && !caps.featureList?.includes(CHECK_KEY))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), CHECK_KEY] };
    if (caps?.features?.sameServiceProfileSwitchV1 === true && !caps.featureList?.includes(SAME_SERVICE_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), SAME_SERVICE_FEATURE] };
    if (caps?.features?.profileAccountCleanup === true && !caps.featureList?.includes(ACCOUNT_CLEANUP_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), ACCOUNT_CLEANUP_FEATURE] };
    if (caps?.features?.runtimePruneV1 === true && !caps.featureList?.includes("runtime-prune-v1"))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), "runtime-prune-v1"] };
    if (caps?.features?.profileAvatarStyleTheme32 === true && !caps.featureList?.includes(PROFILE_PORTRAIT_THEME_32_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), PROFILE_PORTRAIT_THEME_32_FEATURE] };
    // cutex r300-kit profile-model visibility (renderer lib/modelVisibility MODEL_VISIBILITY_FEATURE).
    if (caps?.features?.profileModelVisibility === true && !caps.featureList?.includes("profile-model-visibility"))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), "profile-model-visibility"] };
    if (caps?.features?.liveTextDeltas === true && !caps.featureList?.includes(LIVE_DELTAS_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), LIVE_DELTAS_FEATURE] };
    if (caps?.features?.ownerIngressAllV1 === true && !caps.featureList?.includes(OWNER_INGRESS_ALL))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), OWNER_INGRESS_ALL] };
    if (caps?.features?.ownerIngressV1 === true && !caps.featureList?.includes(OWNER_INGRESS))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), OWNER_INGRESS] };
    if (caps?.features?.ownerAdmissionHeldV1 === true && !caps.featureList?.includes("owner-admission-held-v1"))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), "owner-admission-held-v1"] };
    if (caps?.features?.[FORMAL_RENAME_FLAG] === true && !caps.featureList?.includes(FORMAL_RENAME_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), FORMAL_RENAME_FEATURE] };
    if (caps?.features?.[QUICK_CHAT_PROMOTE_FLAG] === true && !caps.featureList?.includes(QUICK_CHAT_PROMOTE_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), QUICK_CHAT_PROMOTE_FEATURE] };
    if (caps?.features?.[SERVICES_WORKERS_FLAG] === true && !caps.featureList?.includes(SERVICES_WORKERS_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), SERVICES_WORKERS_FEATURE] };
    // session-interaction-history-v1 is also `features.sessionInteractionHistoryV1`: the renderer gates on the kebab name.
    if (hasInteractionHistory(caps) && !caps?.featureList?.includes(INTERACTION_HISTORY_FEATURE))
      caps = { ...caps!, featureList: [...(caps?.featureList ?? []), INTERACTION_HISTORY_FEATURE] };
    // 百度网盘 contract v1 names the capability `baiduPan` in features; the desktop gates on the kebab name.
    if (caps?.features?.baiduPan === true && !caps.featureList?.includes(BAIDU_PAN_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), BAIDU_PAN_FEATURE] };
    // r289 owner dispositions (shared/ownerDispositions.ts): camel flags (`features.askStopSettlementV1`, top-level
    // `stopAnswerAdmissionV1`, …) also read as their kebab names.
    const dispositions = ownerDispositionFeatureList(caps).filter(feature => !caps?.featureList?.includes(feature));
    if (caps && dispositions.length) caps = { ...caps, featureList: [...(caps.featureList ?? []), ...dispositions] };
    // 构筑 (G management v1): only the reserved boolean `workModesV1` === true (under features, or top level) opens it;
    // a `work-modes-v1` string the host listed itself is dropped, so the renderer and the methods below see one answer.
    if (caps) caps = { ...caps, featureList: [...(caps.featureList ?? []).filter((f) => f !== WORK_MODES_FEATURE), ...(workModesOn(caps) ? [WORK_MODES_FEATURE] : [])] };
    if (caps?.features?.projectIconPictures === true && !caps.featureList?.includes("project-icon-pictures"))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), "project-icon-pictures"] };
    // session-avatar-pictures (also `features.sessionAvatarPictures`): direct session reads opt in to picture avatars.
    if (caps?.features?.sessionAvatarPictures === true && !caps.featureList?.includes(SESSION_AVATAR_PICTURES_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), SESSION_AVATAR_PICTURES_FEATURE] };
    if (caps?.features?.peerAgentAvatarPictures === true && !caps.featureList?.includes(PEER_AGENT_AVATAR_PICTURES_FEATURE))
      caps = { ...caps, featureList: [...(caps.featureList ?? []), PEER_AGENT_AVATAR_PICTURES_FEATURE] };
    if (this.client === client && access === this.accessRevision) {
      // Optional call: test doubles and other client builds may not have it.
      (client as { setSessionAvatarPictures?: (on: boolean) => void }).setSessionAvatarPictures?.(caps?.featureList?.includes(SESSION_AVATAR_PICTURES_FEATURE) === true);
      this.liveDeltasClient = caps === null ? null : client;
      this.peerAvatarClient = caps?.featureList?.includes(PEER_AGENT_AVATAR_PICTURES_FEATURE) ? client : null;
      this.liveDeltasSupported = caps?.featureList?.includes(LIVE_DELTAS_FEATURE) === true;
      this.restricted = !userAccessOf(caps).isOwner;
      if (this.sessionDeltas && !this.supportsSessionDeltas(caps)) this.resetSessionDeltas();
      this.boundedBusClient = caps?.featureList?.includes(BOUNDED_BUS_FEATURE) ? client : null;
      this.interactionHistoryClient = hasInteractionHistory(caps) ? client : null;
      this.mediaRefsClient = caps?.featureList?.some(feature => feature === HISTORY_MEDIA_REFS || feature === EVENT_MEDIA_BLOBS_FEATURE || feature === "eventMediaBlobs") || caps?.eventMediaBlobs === true ? client : null;
    }
    return caps;
  }

  /** Main-only (跨主机同步 of 浏览器身份, cutex r297): four fixed routes, absent from DaemonApi / preload. */
  browserIdentities(method: "GET" | "POST" | "PUT", route: "directory" | "desktop" | "sync" | "mutations", body?: unknown): Promise<unknown> {
    const path = route === "directory" ? "/v2/browser-identities" : `/v2/browser-identities/${route}`;
    const allowed = (route === "directory" && method === "GET") || (route === "sync" && method === "PUT") || ((route === "desktop" || route === "mutations") && method === "POST");
    if (!allowed) return Promise.reject(new Error("invalid_browser_identity_route"));
    return this.requireClient().request<unknown>(method, path, body === undefined ? {} : { body });
  }

  /** Main-only: the fixed link-secret route is deliberately absent from DaemonApi/preload. */
  profileLinkRequest<T>(method: "GET" | "PUT", body?: unknown): Promise<T> {
    return this.requireClient().request<T>(method, "/v2/profile-link/secret", body === undefined ? {} : { body });
  }

  async usage(query: { from?: string; to?: string; groupBy: UsageDimension[]; source?: UsageSourceFilter }): Promise<UsageReport | null> {
    try {
      return await this.requireClient().request<UsageReport>("GET", "/v2/usage", {
        query: { from: query.from, to: query.to, groupBy: query.groupBy.join(","), source: query.source },
      });
    } catch (error) {
      if (error instanceof CutexApiError && error.status === 404) return null;
      throw error;
    }
  }

  async quotaHistory(query: { profile: string; from: string; to: string }): Promise<QuotaHistory | null> {
    try {
      return await this.requireClient().request<QuotaHistory>("GET", "/v2/usage/quota-history", { query: { from: query.from, to: query.to, profile: query.profile } });
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  async quotaAttribution(query: { profile: string; window: string }): Promise<QuotaAttribution | null> {
    try {
      return await this.requireClient().request<QuotaAttribution>("GET", "/v2/usage/quota-attribution", { query: { profile: query.profile, window: query.window } });
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  /** cutex `usage-price-periods`: the provider's price period now for one profile / model; null on hosts without it. */
  async usagePricePeriods(query: { profile?: string | null; model?: string | null }): Promise<PricePeriods | null> {
    try {
      const r = await this.requireClient().request<PricePeriods>("GET", "/v2/usage/price-periods", { query: { profile: pricePeriodParam(query?.profile), model: pricePeriodParam(query?.model) } });
      return r && Array.isArray(r.providers) ? r : null;
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  usagePrices(): Promise<UsagePrices> {
    return this.requireClient().request<UsagePrices>("GET", "/v2/usage/prices");
  }

  putUsagePrices(prices: UsagePrices): Promise<UsagePrices> {
    return this.requireClient().request<UsagePrices>("PUT", "/v2/usage/prices", { body: prices });
  }

  // The owner's guide choice (cutex guides.preferences): 全部跳过 shared across the owner's devices.
  guidesPreferences(): Promise<GuidesPreferences> {
    return this.requireClient().request<GuidesPreferences>("GET", "/v2/human/preferences/guides");
  }

  putGuidesPreferences(skippedThrough: string | null): Promise<GuidesPreferences> {
    return this.requireClient().request<GuidesPreferences>("PUT", "/v2/human/preferences/guides", { body: { schema: 1, skippedThrough } });
  }

  // Extra usage sources (cutex usage-external-sources): Claude Code / Codex CLI / ZCode directories cutex imports.
  async usageSources(): Promise<UsageSourcesView | null> {
    try {
      return await this.requireClient().request<UsageSourcesView>("GET", "/v2/usage/sources");
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  private async usageSourceCall(method: "POST" | "PATCH", path: string, body?: Record<string, unknown>): Promise<UsageSourceResult> {
    try {
      return { ok: true, source: await this.requireClient().request<UsageSource>(method, path, body === undefined ? {} : { body }) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  addUsageSource(source: UsageSourceCreate): Promise<UsageSourceResult> {
    if (!(USAGE_SOURCE_KINDS as readonly string[]).includes(source.kind)) throw new Error("bad usage source kind");
    if (typeof source.path !== "string" || !source.path.trim() || source.path.length > 4096) throw new Error("bad usage source path");
    const body: Record<string, unknown> = { kind: source.kind, path: source.path.trim() };
    if (source.label?.trim()) body.label = source.label.trim();
    if (source.billing === "subscription" || source.billing === "api") body.billing = source.billing;
    if (typeof source.enabled === "boolean") body.enabled = source.enabled;
    return this.usageSourceCall("POST", "/v2/usage/sources", body);
  }

  private usageSourcePath(id: string, rest = ""): string {
    if (typeof id !== "string" || !USAGE_SOURCE_ID.test(id)) throw new Error("bad usage source id");
    return `/v2/usage/sources/${encodeURIComponent(id)}${rest}`;
  }

  patchUsageSource(id: string, patch: UsageSourcePatch): Promise<UsageSourceResult> {
    const body: Record<string, unknown> = {};
    if (typeof patch.path === "string") body.path = patch.path.trim();
    if (typeof patch.label === "string") body.label = patch.label.trim();
    if (patch.billing === "subscription" || patch.billing === "api") body.billing = patch.billing;
    if (typeof patch.enabled === "boolean") body.enabled = patch.enabled;
    return this.usageSourceCall("PATCH", this.usageSourcePath(id), body);
  }

  async deleteUsageSource(id: string, purge: boolean): Promise<UsageSourceDeleteResult> {
    const path = this.usageSourcePath(id);
    try {
      const r = await this.requireClient().request<{ purged?: boolean }>("DELETE", path, { query: { purge: purge ? "true" : undefined } });
      return { ok: true, purged: r.purged === true };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  rescanUsageSource(id: string): Promise<UsageSourceResult> {
    return this.usageSourceCall("POST", this.usageSourcePath(id, "/rescan"));
  }

  // ---------- workspace (cutex project / session file, git routes) ----------

  private scopePath(scope: WorkspaceScope): string {
    return `/v2/${scope.kind === "project" ? "projects" : "sessions"}/${encodeURIComponent(scope.id)}`;
  }

  fsDir(scope: WorkspaceScope, path: string): Promise<FsDir> {
    return this.requireClient().request<FsDir>("GET", `${this.scopePath(scope)}/fs/dir`, { query: { path } });
  }

  fsFile(scope: WorkspaceScope, path: string, maxBytes?: number, offset?: number): Promise<FsFile> {
    if (offset !== undefined) return this.fileWindow(scope, path, offset, maxBytes);
    return this.cachedImageFile(`${this.scopePath(scope)}/fs/file`, path, maxBytes);
  }

  /** Owner-only host file read (cutex fs-file-read): previews a file outside every workspace root. */
  hostFile(path: string, maxBytes?: number, offset?: number): Promise<FsFile> {
    if (offset !== undefined) return this.fileWindow(undefined, path, offset, maxBytes);
    return this.cachedImageFile("/v2/fs/file", path, maxBytes);
  }

  /**
   * File pages and preview navigation: one window of a file — the workspace route with `scope`, else
   * fs-file-read. `offset` is always sent; a cutex with fs-file-window echoes it in the body.
   */
  fileWindow(scope: WorkspaceScope | undefined, path: string, offset: number, maxBytes?: number): Promise<FsFile> {
    if (!Number.isSafeInteger(offset) || offset < 0) return Promise.reject(new Error("invalid file offset"));
    const route = scope ? `${this.scopePath(scope)}/fs/file` : "/v2/fs/file";
    return this.requireClient().request<FsFile & { offset?: number; revision?: string }>("GET", route, { query: { path, maxBytes, offset } });
  }

  /** Pinned artifact versions (scope, id, version) that are not images, or too big to assemble for the cache. */
  private uncachedArtifacts = new Set<string>();

  private imageCacheScope(client: CutexClient): string {
    const state = this.state;
    return createHash("sha256").update(JSON.stringify([state.kind === "connected" ? [state.hostId, state.instanceId] : client.endpoint.baseUrl, client.endpoint.token])).digest("hex");
  }

  private async cachedImageFile(route: string, path: string, maxBytes?: number): Promise<FsFile> {
    const client = this.requireClient(), generation = this.gen, cache = currentImageCache();
    const read = (limit = maxBytes) => client.request<FsFile>("GET", route, { query: { path, maxBytes: limit } });
    if (!cache || !/\.(png|jpe?g|gif|webp|bmp|avif|ico|svg)$/i.test(path) || maxBytes === 1) return read();
    // The existing one-byte preview returns size/mtime and enforces the same scope/permission
    // as a full read. Missing/inaccessible files throw before looking up any cached bytes.
    const meta = await read(1); this.assertInputScope(client, generation);
    if (meta.size > (maxBytes ?? 1048576) || !meta.mime.startsWith("image/")) return read();
    let original: FsFile | undefined;
    const image = await cache.read([this.imageCacheScope(client), route, path, meta.size, meta.modifiedAt], async () => {
      original = await read(); this.assertInputScope(client, generation);
      if (original.truncated || original.size !== meta.size || original.modifiedAt !== meta.modifiedAt) return null;
      const bytes = new Uint8Array(Buffer.from(original.content, original.encoding === "base64" ? "base64" : "utf8"));
      return bytes.length === original.size ? { bytes, mime: original.mime } : null;
    });
    this.assertInputScope(client, generation);
    return image ? { ...meta, content: Buffer.from(image.bytes).toString("base64"), encoding: "base64", truncated: false, mime: image.mime } : original ?? await read();
  }

  /** Main-only: this host's client for plain file uploads (session-file-attachments-v1 over file-transfer-binary-v1). */
  async fileTransferClient(check: () => void): Promise<CutexClient> {
    const client = this.requireClient();
    const caps = await this.capabilities();
    check();
    if (!caps?.featureList?.includes(FILE_TRANSFER_BINARY) || !caps.featureList.includes(SESSION_FILE_ATTACHMENTS)) throw new Error("file attachments are unavailable on this host");
    return client;
  }

  /** Main-only byte transport; never exposed through DaemonApi or the renderer. */
  async copyTransport(source: CopySource, check: () => void) {
    const client = this.requireClient(), generation = this.generation;
    const caps = await this.capabilities();
    check();
    // A pinned artifact version is read through the artifact store; only a plain file needs the file transfer.
    if (source.file && (!caps?.featureList?.includes(FILE_TRANSFER_BINARY) || !caps.featureList.includes(SESSION_FILE_ATTACHMENTS))) throw new Error("file attachments are unavailable on this host");
    if (!source.file && (source.artifact ? !caps?.featureList?.includes("artifacts") : !caps?.featureList?.includes("fs-file-transfer-v1"))) throw new Error(source.artifact ? "artifact reads are unavailable on this host" : "file transfer is unavailable on this host");
    return remoteCopyTransport(client, source, () => {
      check();
      if (this.client !== client || this.generation !== generation) throw new Error("source connection changed");
    }, {
      artifactRaw: !!caps?.featureList?.includes(ARTIFACT_RAW_DOWNLOAD),
      artifactBinary: !!caps?.featureList?.includes(FILE_TRANSFER_BINARY) && !!caps?.featureList?.includes(ARTIFACT_BINARY_DOWNLOAD),
    });
  }

  fsSearch(scope: WorkspaceScope, q: string, limit?: number) {
    return this.requireClient().request<{ query: string; results: { path: string; score: number }[] }>("GET", `${this.scopePath(scope)}/fs/search`, { query: { q, limit } });
  }

  gitStatus(scope: WorkspaceScope): Promise<GitStatus> {
    return this.requireClient().request<GitStatus>("GET", `${this.scopePath(scope)}/git/status`);
  }

  gitDiff(scope: WorkspaceScope, path?: string, staged?: boolean) {
    return this.requireClient().request<{ path: string | null; staged: boolean; diff: string; truncated: boolean }>("GET", `${this.scopePath(scope)}/git/diff`, {
      query: { path, staged: staged === undefined ? undefined : String(staged) },
    });
  }

  async watchWorkspace(scope: WorkspaceScope): Promise<string> {
    const watchId = randomUUID();
    let readies = 0;
    const handle = openStream(
      this.requireClient(),
      `${this.scopePath(scope)}/fs/watch`,
      {
        onMessage: (message) => {
          // `ready` again = the stream reconnected (dropped, or idle past the keepalive): changes in
          // the gap were not reported, so the views reload everything they show once.
          if (message.event === "ready") {
            if (readies++ > 0) this.emit("workspaceChanged", { watchId, paths: [], gitChanged: true, overflow: true });
            return;
          }
          if (message.event !== "changed") return;
          const data = JSON.parse(message.data) as { paths: string[]; gitChanged: boolean; overflow: boolean };
          this.emit("workspaceChanged", { watchId, paths: data.paths, gitChanged: data.gitChanged, overflow: data.overflow });
        },
      },
      // cutex sends `: keepalive` every 15 s: three missed = a half-open connection, reconnect.
      { reconnect: true, idleTimeoutMs: WATCH_IDLE_TIMEOUT_MS },
    );
    this.watches.set(watchId, handle);
    return watchId;
  }

  async unwatchWorkspace(watchId: string): Promise<void> {
    this.watches.get(watchId)?.close();
    this.watches.delete(watchId);
  }

  async terminalList(scope: WorkspaceScope): Promise<TerminalSummary[]> {
    const r = await this.requireClient().request<{ terminals?: TerminalSummary[] }>("GET", `${this.scopePath(scope)}/terminals`);
    return r.terminals ?? [];
  }

  terminalCreate(scope: WorkspaceScope, cols: number, rows: number): Promise<TerminalSummary> {
    return this.requireClient().request<TerminalSummary>("POST", `${this.scopePath(scope)}/terminals`, { body: { cols, rows } });
  }

  async terminalAttach(terminalId: string): Promise<void> {
    if (this.terminals.has(terminalId)) return;
    const handle = openStream(
      this.requireClient(),
      `/v2/terminals/${encodeURIComponent(terminalId)}/stream`,
      {
        onMessage: (message) => {
          if (message.event === "output") {
            const d = JSON.parse(message.data) as { data: string; replay?: boolean; reset?: boolean };
            this.emit("terminalOutput", { terminalId, data: d.data, replay: !!d.replay, reset: !!d.reset });
          } else if (message.event === "exit") {
            const d = JSON.parse(message.data) as { exitCode: number | null };
            this.emit("terminalExit", { terminalId, exitCode: d.exitCode ?? null });
            this.terminals.get(terminalId)?.close();
            this.terminals.delete(terminalId);
          }
        },
      },
      { reconnect: true },
    );
    this.terminals.set(terminalId, handle);
  }

  async terminalDetach(terminalId: string): Promise<void> {
    this.terminals.get(terminalId)?.close();
    this.terminals.delete(terminalId);
  }

  async terminalInput(terminalId: string, data: string): Promise<void> {
    await this.requireClient().request("POST", `/v2/terminals/${encodeURIComponent(terminalId)}/input`, { body: { data } });
  }

  async terminalResize(terminalId: string, cols: number, rows: number): Promise<void> {
    await this.requireClient().request("POST", `/v2/terminals/${encodeURIComponent(terminalId)}/resize`, { body: { cols, rows } });
  }

  async terminalKill(terminalId: string): Promise<void> {
    await this.terminalDetach(terminalId);
    await this.requireClient().request("DELETE", `/v2/terminals/${encodeURIComponent(terminalId)}`);
  }

  async codexRequest(method: string, params?: unknown): Promise<unknown> {
    const response = await this.requireClient().request<{ result?: unknown; error?: { code: number; message: string; data?: unknown } }>("POST", "/v2/codex/requests", {
      body: { requestId: randomUUID(), method, params: params ?? null },
    });
    if (response.error) throw new Error(response.error.message || `codex error ${response.error.code}`);
    return response.result;
  }

  // Skills archive (cutex skills-archive): user skills moved out of the shared CODEX_HOME and back.
  async skillArchives(): Promise<SkillArchiveList | null> {
    try {
      return await this.requireClient().request<SkillArchiveList>("GET", "/v2/codex/skills/archive");
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  private async skillArchiveCall(path: string, body: Record<string, unknown>): Promise<SkillArchiveResult> {
    try {
      const r = await this.requireClient().request<{ archive: SkillArchiveRecord }>("POST", path, { body: { requestId: randomUUID(), ...body } });
      return { ok: true, archive: r.archive };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  archiveSkill(path: string): Promise<SkillArchiveResult> {
    if (typeof path !== "string" || !path || path.length > 4096) throw new Error("bad skill path");
    return this.skillArchiveCall("/v2/codex/skills/archive", { path });
  }

  restoreSkill(archiveId: string): Promise<SkillArchiveResult> {
    if (typeof archiveId !== "string" || !SKILL_ARCHIVE_ID.test(archiveId)) throw new Error("bad archive id");
    return this.skillArchiveCall(`/v2/codex/skills/archive/${encodeURIComponent(archiveId)}/restore`, {});
  }

  // Runtime skills (cutex runtime-skills / runtime-skill-copy): the owner's per-runtime inventory and Codex ↔ Claude copy.
  // Refusals (unsupported_runtime, skill_not_copyable, skill_copy_preview_stale …) come back as `ok: false`.
  private async refusable<T, A>(call: () => Promise<T>, wrap: (value: T) => A): Promise<A | { ok: false; error: CutexRefusal }> {
    try {
      return wrap(await call());
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  runtimeSkills(runtime: SkillRuntime): Promise<RuntimeSkillsAnswer> {
    if (!isSkillRuntime(runtime)) throw new Error("bad runtime");
    return this.refusable(() => this.requireClient().request<RuntimeSkillList>("GET", `/v2/runtime-skills?runtime=${runtime}`), (list) => ({ ok: true as const, list }));
  }

  previewSkillCopy(selection: SkillCopySelection): Promise<SkillCopyPreviewAnswer> {
    if (!validCopySelection(selection)) throw new Error("bad skill copy selection");
    return this.refusable(() => this.requireClient().request<SkillCopyPreview>("POST", "/v2/runtime-skills/copy/preview", { body: copySelectionBody(selection) }), (preview) => ({ ok: true as const, preview }));
  }

  copySkill(request: SkillCopyRequest): Promise<SkillCopyAnswer> {
    if (!validCopyRequest(request)) throw new Error("bad skill copy request");
    return this.refusable(() => this.requireClient().request<SkillCopyResult>("POST", "/v2/runtime-skills/copy", { body: copyRequestBody(request) }), (result) => ({ ok: true as const, result }));
  }

  /** `POST /v2/sessions/{id}/reapprove-paths` (session-path-reapproval, owner full token): approves the agent's current folders; starts nothing. */
  async reapproveSessionPaths(id: string): Promise<ReapprovePathsResult> {
    if (!validReapproveTarget(id)) throw new Error("bad session id");
    const client = this.requireClient();
    try {
      const r = await client.request<{ cutexSessionId: string; revision: number }>("POST", `/v2/sessions/${encodeURIComponent(id)}/reapprove-paths`, { body: {} });
      return { cutexSessionId: r.cutexSessionId, revision: r.revision };
    } catch (error) {
      // Fixed codes only: the daemon's text names folders.
      throw new Error(reapproveFailureWire(error));
    } finally {
      if (this.client === client) this.noteSidebarWrite(id);
    }
  }

  // ---------- 自己的名字 (formal-agent-name-rename-v1) ----------

  async renameFormalAgent(id: string, request: FormalRenameRequest): Promise<FormalRenameResult> {
    if (!validRenameTarget(id) || !validRenameRequest(request)) throw new Error("bad rename request");
    const body = { requestId: request.requestId, expectedRevision: request.expectedRevision, name: request.name };
    const client = this.requireClient();
    try {
      const r = await client.request<{ event: NameHistoryEvent; replayed?: boolean; session?: SessionResource | null }>("POST", `/v2/human/agents/${encodeURIComponent(id)}/rename`, { body });
      return { ok: true, event: r.event, replayed: r.replayed === true, session: withPictureAvatar(r.session ?? null) };
    } catch (error) {
      if (error instanceof CutexApiError) {
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        const holders = holderIds(error.details);
        // 503 persistence_unavailable / admission_busy made no rename: the same request may go again.
        return { ok: false, error: { code: error.code, message, retrySame: error.status >= 500, ...(holders ? { holderSessionIds: holders } : {}) } };
      }
      // No answer: it may have been renamed. Only the exact same request may be replayed.
      return { ok: false, error: { code: "transport", message: error instanceof Error ? error.message : String(error), retrySame: true } };
    } finally {
      if (this.client === client) this.noteSidebarWrite(id);
    }
  }

  // ---------- 转为智能体 (quick-chat-promote-v1) ----------

  // ---------- managed worktree ownership (managed-worktrees-ownership-v1) ----------

  async worktrees(filter: WorktreeFilter): Promise<WorktreeRow[]> {
    const one = filter && typeof filter === "object" ? Object.keys(filter) : [];
    const value = (filter as Record<string, unknown> | null)?.[one[0] ?? ""];
    if (one.length !== 1 || !["projectId", "cutexSessionId"].includes(one[0]!) || typeof value !== "string" || !value || value.length > 200) throw new Error("bad worktree filter");
    return worktreeRowsOf(await this.requireClient().request<unknown>("GET", worktreeListPath(filter)));
  }

  async registerExternalWorktree(request: ExternalWorktreeRequest): Promise<WorktreeRow> {
    const { requestId, cutexSessionId, path } = request ?? ({} as ExternalWorktreeRequest);
    if (typeof cutexSessionId !== "string" || !validRenameTarget(cutexSessionId) || typeof path !== "string" || !path.trim() || path.length > 4096) throw new Error("bad worktree registration");
    const row = worktreeRowOf(await this.requireClient().request<unknown>("POST", "/v2/worktrees/external", { body: { requestId: requestIdOf(requestId) ?? randomUUID(), cutexSessionId, path } }));
    if (!row) throw new Error("unexpected worktree registration answer");
    return row;
  }

  async promoteQuickChat(id: string, request: PromoteRequest): Promise<PromoteResult> {
    if (!validPromoteTarget(id) || !validPromoteRequest(request)) throw new Error("bad promote request");
    const body = { requestId: request.requestId, expectedRevision: request.expectedRevision, name: request.name, projectId: request.projectId };
    const client = this.requireClient();
    try {
      const r = await client.request<unknown>("POST", `/v2/human/sessions/${encodeURIComponent(id)}/promote`, { body });
      const done = promoteDoneOf(r, request, id);
      if (!done) return { ok: false, error: { code: "transport", message: "promote response does not match the request", retrySame: true } };
      return { ok: true, result: done };
    } catch (error) {
      if (error instanceof CutexApiError) {
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        // 503 admission_busy / persistence_unavailable changed nothing: the identical request may go again.
        return { ok: false, error: { code: error.code, message, retrySame: error.status >= 500 } };
      }
      // No answer: it may have been promoted. Only the identical request may be replayed.
      return { ok: false, error: { code: "transport", message: error instanceof Error ? error.message : String(error), retrySame: true } };
    } finally {
      if (this.client === client) this.noteSidebarWrite(id);
    }
  }

  async formalNameHistory(id: string, before: number | null): Promise<NameHistoryPage> {
    if (!validRenameTarget(id) || (before !== null && !(Number.isSafeInteger(before) && before > 0))) throw new Error("bad name history request");
    const r = await this.requireClient().request<{ events?: NameHistoryEvent[]; next?: number | null }>("GET", nameHistoryPath(id, before));
    return { events: Array.isArray(r.events) ? r.events : [], next: typeof r.next === "number" ? r.next : null };
  }

  // ---------- profiles / settings (cutex settings routes) ----------

  private profilePath(profile: string, rest = ""): string {
    return `/v2/profiles/${encodeURIComponent(profile)}${rest}`;
  }

  async listProfiles(): Promise<{ defaultProfile: string | null; profiles: ProfileItem[] } | null> {
    try {
      const client = this.requireClient();
      return await this.sharedReads.get("profiles", async () => {
        const reply = await client.request<{ defaultProfile: string | null; profiles: ProfileItem[] }>("GET", "/v2/profiles");
        return Array.isArray(reply?.profiles) ? { ...reply, profiles: reply.profiles.map(publicProfileItem) } : null;
      });
    } catch (error) {
      if (error instanceof CutexApiError && error.status === 404) return null;
      throw error;
    }
  }

  async getProfile(profile: string): Promise<ProfileDetail> {
    return profileOf(await this.requireClient().request<{ profile: ProfileDetail }>("GET", this.profilePath(profile)));
  }

  async patchProfile(profile: string, patch: ProfilePatch): Promise<ProfilePatchResult> {
    let body: ProfilePatch = { ...patch };
    let portraitProblem: ProfilePortraitThemeProblem | null = null;
    if (body.avatarStyle?.kind === "portrait") {
      const invalid = Array.isArray(body.avatarStyle.portraitThemes) ? body.avatarStyle.portraitThemes.filter(ref => !isPortraitThemeKey(ref)) : [];
      if (invalid.length) throw new ProfilePortraitThemeError({ kind: "invalidReferences", references: invalid, maxThemeLength: 32 });
      const prepared = prepareProfilePortraitPatch(body, portraitThemeFeatures(await this.capabilities()));
      body = prepared.patch;
      portraitProblem = prepared.problem;
    }
    // Write-only fields are rebuilt here (shared/profileVariants.ts); errors never repeat a key.
    if (body.apiKey !== undefined && body.apiKey !== null) body.apiKey = profileApiKey(body.apiKey);
    if (body.providerBaseUrl !== undefined && body.providerBaseUrl !== null) body.providerBaseUrl = variantBaseUrl(body.providerBaseUrl);
    if (body.credential !== undefined) body.credential = credentialSourceBody(body.credential);
    if (body.defaultVariant !== undefined && body.defaultVariant !== null) body.defaultVariant = variantIdOf(body.defaultVariant);
    if (body.kimiAccount !== undefined && body.kimiAccount !== null) body.kimiAccount = kimiAccountId(body.kimiAccount);
    // A style-only incompatibility has no mutation left. Return the current
    // profile with the same problem instead of sending an empty PATCH.
    const next = portraitProblem && !Object.keys(body).length ? await this.getProfile(profile)
      : profileOf(await this.requireClient().request<{ profile: ProfileDetail }>("PATCH", this.profilePath(profile), { body }));
    return portraitProblem ? { ...next, portraitProblem } : next;
  }

  // profile-runtime-variants (r265): add / edit / remove a Profile's runtime variants; refusals come back as data.
  async addProfileVariant(profile: string, request: Parameters<DesktopApi["addProfileVariant"]>[1]): Promise<VariantResult> {
    const body = variantAddBody(request);
    return this.variantCall(() => this.requireClient().request<{ variant?: ProfileRuntimeVariant; profile: ProfileDetail }>("POST", `${this.profilePath(profile)}/variants`, { body }));
  }

  async patchProfileVariant(profile: string, variantId: string, defaults: Parameters<DesktopApi["patchProfileVariant"]>[2]): Promise<VariantResult> {
    const body = variantPatchBody(defaults);
    return this.variantCall(() => this.requireClient().request<{ variant?: ProfileRuntimeVariant; profile: ProfileDetail }>("PATCH", `${this.profilePath(profile)}/variants/${encodeURIComponent(variantIdOf(variantId))}`, { body }));
  }

  async deleteProfileVariant(profile: string, variantId: string): Promise<{ ok: true; defaultVariant: string | null; profile?: ProfileDetail } | { ok: false; error: CutexRefusal }> {
    const path = `${this.profilePath(profile)}/variants/${encodeURIComponent(variantIdOf(variantId))}`;
    try {
      const r = await this.requireClient().request<{ defaultVariant?: string | null; profile?: ProfileDetail }>("DELETE", path);
      return { ok: true, defaultVariant: r?.defaultVariant ?? null, ...(r?.profile ? { profile: profileOf(r.profile) } : {}) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  private async variantCall(run: () => Promise<{ variant?: ProfileRuntimeVariant; profile: ProfileDetail }>): Promise<VariantResult> {
    try {
      const r = await run();
      return { ok: true, profile: profileOf(r.profile), variant: r.variant ?? null };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  // cutex `profile-avatar`: the picture / intro portrait of a profile (owner only, like every profile route).
  async profileImage(profileId: string, kind: ProfileImageKind): Promise<{ dataUrl: string; etag: string | null } | null> {
    const image = await this.requireClient().profileImage(profileId, kind);
    return image ? { dataUrl: `data:${image.contentType};base64,${image.data}`, etag: image.etag } : null;
  }

  async putProfileImage(profileId: string, kind: ProfileImageKind, dataUrl: string | null): Promise<{ etag: string | null }> {
    if (!PROFILE_IMAGE_KINDS.includes(kind)) throw new Error("bad profile image kind");
    if (dataUrl === null) return this.requireClient().putProfileImage(profileId, kind, null);
    const match = typeof dataUrl === "string" ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl) : null;
    // base64 grows 4/3; cutex checks the decoded size and the image itself.
    if (!match || match[2]!.length > Math.ceil(PROFILE_IMAGE_MAX_BYTES[kind] / 3) * 4) throw new Error("bad profile image");
    return this.requireClient().putProfileImage(profileId, kind, { contentType: match[1] as AvatarContentType, data: match[2]! });
  }

  async createProfile(request: ProfileCreateBody): Promise<ProfileDetail> {
    // Forward only the known fields (cutex validates kind / preset / URL).
    const body: Record<string, unknown> = { name: request.name.trim(), kind: request.kind };
    for (const k of ["preset", "model"] as const) {
      const v = request[k]?.trim();
      if (v) body[k] = v;
    }
    if (request.baseUrl?.trim()) body.baseUrl = variantBaseUrl(request.baseUrl);
    if (request.interfaceBaseUrls !== undefined) {
      if (request.kind !== "apiKey" && request.kind !== "dsh") throw new Error("interface base URLs are only valid for API-key or DSH profiles");
      const urls = request.interfaceBaseUrls;
      if (!urls || typeof urls !== "object" || Array.isArray(urls)) throw new Error("bad interface base URLs");
      // Rebuild the allow-listed interface map; never forward arbitrary renderer fields.
      body.interfaceBaseUrls = urls.deepseekNative === undefined ? {} : { deepseekNative: variantBaseUrl(urls.deepseekNative) };
    }
    if (request.kind === "dsh") {
      const dsh = request.options?.dsh;
      // profile-runtime-variants: a stored key or a named variable replaces the legacy env default (no fallback).
      const ownCredential = request.apiKey !== undefined || request.credential !== undefined;
      // No (valid) model: leave it out and cutex picks its default — main writes no model name of its own.
      const model = typeof dsh?.model === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(dsh.model.trim()) ? dsh.model.trim() : null;
      body.options = { dsh: { ...(model ? { model } : {}), ...(ownCredential ? {} : { apiKeyEnv: "DEEPSEEK_API_KEY" }), ...(dsh?.reasoningEffort && ["off", "low", "high", "max"].includes(dsh.reasoningEffort) ? { reasoningEffort: dsh.reasoningEffort } : {}) } };
      if (request.credential !== undefined) body.credential = credentialSourceBody(request.credential);
    }
    // Write-only: an API-key or DSH profile's key, in this one request (never logged or returned).
    if (request.apiKey !== undefined) {
      if (request.kind !== "apiKey" && request.kind !== "dsh") throw new Error("apiKey is only valid for API-key or DSH profiles");
      const key = writeOnlyApiKey(request.apiKey);
      if (request.credential?.source !== "env") body.apiKey = key;
    }
    // claude-accounts: a Claude profile's account (a well-formed id; `default` = leave it out).
    if (request.kind === "claude" && request.claudeAccount !== undefined && request.claudeAccount !== DEFAULT_CLAUDE_ACCOUNT) body.claudeAccount = claudeAccountId(request.claudeAccount);
    // kimi-runtime-profiles: the account is the credential; Kimi relay addresses use the primary baseUrl.
    if (request.kind === "kimi") {
      for (const k of ["preset", "model"] as const) delete body[k];
      if (request.baseUrl !== undefined) body.baseUrl = variantBaseUrl(request.baseUrl);
      if (request.kimiAccount !== undefined) body.kimiAccount = kimiAccountId(request.kimiAccount);
    }
    // antigravity-runtime-profiles: `{name, kind}` only; the host's own Google sign-in is the credential.
    if (request.kind === "antigravity") for (const k of Object.keys(body)) if (k !== "name" && k !== "kind") delete body[k];
    return profileOf(await this.requireClient().request<{ profile: ProfileDetail }>("POST", "/v2/profiles", { body }));
  }

  /** cutex's API-key presets (the renderer's lib/profilePresets.ts checks each item); null = no such route (older cutex). */
  async profilePresets(): Promise<ProfilePreset[] | null> {
    try {
      const reply = await this.requireClient().request<{ presets?: unknown }>("GET", "/v2/profile-presets");
      return Array.isArray(reply.presets) ? (reply.presets as ProfilePreset[]) : null;
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  private readonly localClaudeLogin = new LocalClaudeLogin();

  async cancelDefaultClaudeLogin() {
    this.localClaudeLogin.cancel();
  }

  async startDefaultClaudeLogin() {
    const generation = this.generation;
    const current = () => {
      const caps = this.capabilitiesCache.peek();
      return generation === this.generation && app.isPackaged && !this.remote && this.state.kind === "connected" &&
        !!caps?.featureList?.includes("claude-accounts") && userAccessOf(caps).isOwner && hostUserAccessOf(caps).ownerLocal === true;
    };
    if (!current()) return false;
    return this.localClaudeLogin.start(async () => {
      const list = await this.claudeAccounts();
      const account = list?.accounts.find(a => a.id === "default" && a.isDefault && a.kind === "subscription");
      const dir = account?.loginCommand?.claudeConfigDir;
      return typeof dir === "string" && account?.home === dir ? dir : null;
    }, current, this.state.kind === "connected" ? this.state.instanceId : undefined);
  }

  async profileLoginHints() {
    try {
      return loginHintsOf(await this.requireClient().request("GET", "/v2/profile-login-hints"));
    } catch { return null; } // Optional hints never prevent a manual sign-in.
  }

  async checkProfileKey(request: KeyCheckRequest) {
    const body = checkBody(request);
    try {
      return checkResult(await this.requireClient().request("POST", "/v2/profile-presets/check-key", { body }));
    } catch (error) {
      // Never put a provider's error body on the IPC or debug error path.
      if (body.preset === "custom" && error instanceof CutexApiError && error.status === 400) {
        // A validated request with publicGatewayOnly is rejected by the old request parser.
        if (error.code === "invalid_request" && error.message === "invalid_request: invalid key check request or missing confirmation") {
          return { ...checkResult(null), gatewayUpgradeRequired: true as const };
        }
        if (error.code === "gateway_destination_restricted" || error.code === "invalid_request") {
          return { ...checkResult(null), gatewayRestricted: true as const };
        }
      }
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      return checkResult(null);
    }
  }

  async duplicateProfile(profile: string, name: string): Promise<ProfileDetail> {
    return profileOf(await this.requireClient().request<{ profile: ProfileDetail }>("POST", this.profilePath(profile, "/duplicate"), { body: { name: name.trim() } }));
  }

  /** cutex `profile-import-cc-switch`: CC Switch's providers on the host (never with keys); null = no such route (older cutex). */
  async ccSwitchImportList(): Promise<CcSwitchImportList | null> {
    try {
      return await this.requireClient().request<CcSwitchImportList>("GET", "/v2/profile-imports/cc-switch");
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  /** cutex `profile-import-cc-switch`: the body is rebuilt from known fields (shared/ccSwitchImport.ts). */
  ccSwitchImport(items: CcSwitchImportItem[]): Promise<CcSwitchImportResult> {
    return this.requireClient().request<CcSwitchImportResult>("POST", "/v2/profile-imports/cc-switch", { body: ccSwitchImportBody(items) });
  }

  /**
   * profile-transfer, MAIN ONLY (never an IPC method: not in DaemonApi / ALLOWED): the reply's bundle
   * may hold an API key. Used by main/profileTransfer.ts through HostManager.copyProfileToHost.
   */
  exportProfileBundle(profile: string, includeCredentials: boolean): Promise<ExportReply> {
    return this.requireClient().request<ExportReply>("POST", this.profilePath(profile, "/export"), { body: { includeCredentials } });
  }

  /** profile-transfer, MAIN ONLY: create a new profile from a bundle (cutex refuses a name clash). */
  importProfileBundle(bundle: unknown, name: string): Promise<ImportReply> {
    return this.requireClient().request<ImportReply>("POST", "/v2/profiles/import", { body: { bundle, name: name.trim(), onConflict: "fail" } });
  }

  accountCleanup(request: CleanupRequest) {
    return accountCleanup(this.requireClient(), request);
  }

  deleteProfile(profile: string, options?: { archived?: "detach" }): Promise<MutationResult> {
    const query = options?.archived === "detach" ? "?archived=detach" : "";
    return mutation(() => this.requireClient().request("DELETE", this.profilePath(profile, query)));
  }

  profileModels(profile: string): Promise<ProfileModelsView> {
    return this.requireClient().request<ProfileModelsView>("GET", this.profilePath(profile, "/models"));
  }

  discoverModels(profile: string): Promise<ProfileModelsView> {
    return this.requireClient().request<ProfileModelsView>("POST", this.profilePath(profile, "/models/discover"), { body: { apply: true } });
  }

  patchModel(profile: string, modelId: string, patch: CatalogModelPatch): Promise<ProfileModelsView> {
    return this.requireClient().request<ProfileModelsView>("PATCH", this.profilePath(profile, `/models/${encodeURIComponent(modelId)}`), { body: patch });
  }

  deleteModel(profile: string, modelId: string): Promise<ProfileModelsView> {
    return this.requireClient().request<ProfileModelsView>("DELETE", this.profilePath(profile, `/models/${encodeURIComponent(modelId)}`));
  }

  resetModel(profile: string, modelId: string): Promise<ProfileModelsView> {
    return this.requireClient().request<ProfileModelsView>("POST", this.profilePath(profile, `/models/${encodeURIComponent(modelId)}/reset`), { body: {} });
  }

  getSettings(): Promise<GlobalSettings> {
    const client = this.requireClient();
    return this.sharedReads.get("settings", () => client.request<GlobalSettings>("GET", "/v2/settings"));
  }

  patchAgentSecurity(patch: AgentSecurityPatch): Promise<GlobalSettings> {
    // Only the writable fields: cutex rejects unknown ones (the view's options / limits).
    const body: Record<string, unknown> = {};
    if (patch.crossProjectAccess === "isolated" || patch.crossProjectAccess === "host") body.crossProjectAccess = patch.crossProjectAccess;
    if (Array.isArray(patch.links)) body.links = patch.links.filter((l) => Array.isArray(l) && l.length === 2 && l.every((k) => typeof k === "string")).map(([a, b]) => [a, b]);
    if (Array.isArray(patch.externalAgents)) {
      body.externalAgents = patch.externalAgents
        .filter((g) => g && typeof g.project === "string" && typeof g.agent === "string")
        .map((g) => ({ project: g.project, agent: g.agent }));
    }
    return this.requireClient().request<GlobalSettings>("PATCH", "/v2/settings", { body: { agentSecurity: body } });
  }

  private async ownerPagesContext() {
    const client = this.requireClient(), generation = this.gen, access = this.accessRevision;
    const caps = await this.readCapabilities(client);
    const verify = () => {
      this.assertInputScope(client, generation);
      if (access !== this.accessRevision) throw new Error("access changed");
    };
    verify();
    return { client, verify, paged: caps?.featureList?.includes(NOTIFICATION_PAGES_FEATURE) === true };
  }

  private noteApprovalDuringRead(record: ApprovalRecord, client = this.client): void {
    if (client === this.client) this.sharedReads.clear();
    for (const read of this.approvalReads) if (read.client === client) read.changes.set(record.approvalId, record);
  }

  /** An older request that finishes after the new stream opened must join the
   * post-gap read instead of replacing its result (also for a late failure). */
  private followedList<T>(list: "approvals" | "services", read: () => Promise<T>): Promise<T> {
    const key = list === "approvals" ? "approvals:pending" : "services";
    this.followedLists.add(list);
    return this.sharedReads.get(key, async () => {
      const revision = this.listRevision, access = this.accessRevision;
      try {
        const value = await read();
        if (access !== this.accessRevision) throw new Error("access changed");
        if (revision === this.listRevision) return value;
      } catch (error) {
        if (revision === this.listRevision || access !== this.accessRevision) throw error;
      }
      if (this.restricted) throw new Error("access changed");
      return this.followedList(list, read);
    });
  }

  approvals(state: "pending" | "all"): Promise<ApprovalRecord[] | null> {
    if (state === "pending") return this.followedList("approvals", () => this.readApprovals(state));
    return this.sharedReads.get(`approvals:${state}`, () => this.readApprovals(state));
  }

  private async readApprovals(state: "pending" | "all"): Promise<ApprovalRecord[] | null> {
    const { client, verify, paged } = await this.ownerPagesContext();
    const read = { client, changes: new Map<string, ApprovalRecord>() };
    this.approvalReads.add(read);
    try {
      const records = paged ? await collectOwnerPages(async (cursor, limit) => {
        const page = await client.approvalsPage<ApprovalRecord>(state, { limit, cursor });
        verify();
        return page ? { items: page.approvals, nextCursor: page.nextCursor } : null;
      }) : await client.approvals<ApprovalRecord>(state);
      verify();
      if (records === null || read.changes.size === 0) return records;
      const rows = new Map(records.map(record => [record.approvalId, record]));
      for (const record of read.changes.values()) {
        if (state === "pending" && record.state !== "pending") rows.delete(record.approvalId);
        else rows.set(record.approvalId, record);
      }
      return [...rows.values()].sort((a, b) => (Date.parse(b.createdAt) - Date.parse(a.createdAt)) || 0);
    } finally {
      this.approvalReads.delete(read);
    }
  }

  async approvalsPage(state: "pending" | "all", query: OwnerStorePageQuery = {}): Promise<ApprovalPage<ApprovalRecord> | null> {
    const { client, verify, paged } = await this.ownerPagesContext();
    const request = ownerPageQuery(query);
    if (!paged) {
      if (request.cursor) throw new Error("owner-store pages unavailable");
      const records = await client.approvals<ApprovalRecord>(state);
      verify();
      return records === null ? null : { approvals: records };
    }
    const page = await client.approvalsPage<ApprovalRecord>(state, request);
    verify();
    return page;
  }

  async decideApproval(approvalId: string, decision: ApprovalDecision, note?: string, origin?: ApprovalDecisionOrigin, projectCreation?: PaProjectCreationSelection): Promise<ApprovalDecisionResult> {
    const client = this.requireClient();
    // approval-decided-by: the renderer passes an origin only to a cutex that has it (older ones refuse `client`).
    const facts = approvalClientFacts(origin, app.getVersion(), hostname());
    try {
      // The selection is checked against the schema's shape in the client (paProjectCreationSelection), never trusted as sent.
      const approval = await client.decideApproval<ApprovalRecord>(approvalId, decision, note, facts, projectCreation === undefined ? undefined : paProjectCreationSelection(projectCreation));
      this.noteApprovalDuringRead(approval, client);
      return { ok: true, approval };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async approvalRules(): Promise<ApprovalRulesView | null> {
    try {
      return await approvalRules.read(() => this.requireClient());
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  confirmApprovalRule(rule: ApprovalRuleDraft, typedPhrase: string): Promise<{ confirmationToken: string; requiredPhrase: string; expiresInSeconds: number }> {
    return approvalRules.confirm(() => this.requireClient(), rule, typedPhrase);
  }

  createApprovalRule(expectedRevision: number, rule: ApprovalRuleDraft, confirmationToken?: string): Promise<ApprovalRuleMutation> {
    return approvalRules.create(() => this.requireClient(), expectedRevision, rule, confirmationToken);
  }

  patchApprovalRule(ruleId: string, expectedRevision: number, rule: ApprovalRuleDraft, confirmationToken?: string): Promise<ApprovalRuleMutation> {
    return approvalRules.patch(() => this.requireClient(), ruleId, expectedRevision, rule, confirmationToken);
  }

  deleteApprovalRule(ruleId: string, expectedRevision: number): Promise<ApprovalRuleMutation> {
    return approvalRules.remove(() => this.requireClient(), ruleId, expectedRevision);
  }

  approvalRuleAudit(cursor = 0, limit = 100): Promise<ApprovalRuleAuditPage> {
    return approvalRules.audit(() => this.requireClient(), cursor, limit);
  }

  runtimePackages(includeArchived?: boolean): Promise<RuntimePackagesView | null> {
    if (includeArchived !== undefined && typeof includeArchived !== "boolean") throw new Error("bad includeArchived");
    return this.requireClient().runtimePackages<RuntimePackagesView>({ includeArchived: includeArchived === true });
  }

  runtimePackageRun(runId: string): Promise<RuntimePackageRun | null> {
    if (typeof runId !== "string" || !/^rpu-[A-Za-z0-9-]{1,80}$/.test(runId)) throw new Error("bad run id");
    return this.requireClient().runtimePackageRun<RuntimePackageRun>(runId);
  }

  async startRuntimePackageRun(agentIds?: string[], includeArchived?: boolean): Promise<RuntimePackageRunResult> {
    checkAgentIds(agentIds);
    if (includeArchived !== undefined && typeof includeArchived !== "boolean") throw new Error("bad includeArchived");
    return this.runtimePackageRunCall(() => this.requireClient().startRuntimePackageRun<RuntimePackageRun>(agentIds === undefined ? { all: true, includeArchived: includeArchived === true } : { agentIds: [...agentIds] }));
  }

  async revertRuntimePackageRun(runId: string, agentIds?: string[]): Promise<RuntimePackageRunResult> {
    if (typeof runId !== "string" || !/^rpu-[A-Za-z0-9-]{1,80}$/.test(runId)) throw new Error("bad run id");
    checkAgentIds(agentIds);
    return this.runtimePackageRunCall(() => this.requireClient().revertRuntimePackageRun<RuntimePackageRun>(runId, agentIds));
  }

  directorRotations(projectId: string): Promise<DirectorRotation[] | null> {
    if (typeof projectId !== "string" || !projectId || projectId.length > 200) throw new Error("bad project id");
    return this.requireClient().directorRotations<DirectorRotation>(projectId, 20);
  }

  directorRotation(rotationId: string): Promise<DirectorRotation | null> {
    if (typeof rotationId !== "string" || !ROTATION_ID.test(rotationId)) throw new Error("bad rotation id");
    return this.requireClient().directorRotation<DirectorRotation>(rotationId);
  }

  startDirectorRotation(request: DirectorRotationStart): Promise<DirectorRotationResult> {
    const body = directorRotationBody(request);
    return this.directorRotationCall(() => this.requireClient().startDirectorRotation<DirectorRotation>(body));
  }

  cancelDirectorRotation(rotationId: string): Promise<DirectorRotationResult> {
    if (typeof rotationId !== "string" || !ROTATION_ID.test(rotationId)) throw new Error("bad rotation id");
    return this.directorRotationCall(() => this.requireClient().directorRotationAction<DirectorRotation>(rotationId, "cancel"));
  }

  continueDirectorRotation(rotationId: string): Promise<DirectorRotationResult> {
    if (typeof rotationId !== "string" || !ROTATION_ID.test(rotationId)) throw new Error("bad rotation id");
    return this.directorRotationCall(() => this.requireClient().directorRotationAction<DirectorRotation>(rotationId, "continue"));
  }

  delegationUpgradeSnapshot(projectId: string, cursor?: string) {
    return readDelegationUpgrade(this.requireClient(),projectId,cursor);
  }
  delegationUpgradeAction(projectId: string, action: import("../shared/delegationUpgradePreview").UpgradeAction) {
    return executeDelegationUpgrade(this.requireClient(),projectId,action);
  }
  /** 允许继续 on a delegation card (owner 2026-11-25): one node's permission and revision, read-only. */
  delegationContinuationResume(projectId: string | null, askId: string) {
    return readContinuationResume(this.requireClient(), projectId, askId);
  }
  /** r296 continuation approvals (approvals page, card): validated pending records; [] on older hosts. */
  delegationContinuationApprovals(projectId: string | null) {
    return readContinuationApprovals(this.requireClient(), projectId);
  }
  /** r296 owner decision on a continuation approval; re-reads it and writes only on an exact CAS match. */
  delegationContinuationDecision(projectId: string | null, request: import("../shared/delegationUpgradePreview").ContinuationDecisionRequest) {
    return decideContinuation(this.requireClient(), projectId, request);
  }
  async delegationUpgradeApproval(approvalId: string) {
    return projectDelegationApproval(await this.requireClient().delegationApproval(approvalId));
  }
  async delegationRoutingApprovals(projectId: string) {
    if (!/^(?!\.+$)[A-Za-z0-9_.:-]{1,256}$/.test(projectId)) throw new Error("bad project identifier");
    const result = await this.requireClient().request<{ routingApprovals: import("@cutex-desktop/protocol").DelegationApproval[] }>("GET", `/v2/projects/${projectId}/delegation-approvals`, { query: { state: "pending" } });
    return result.routingApprovals.map(projectDelegationApproval);
  }
  delegationUpgradeOperation(actionId: string) {
    return this.requireClient().delegationOperation(actionId);
  }
  async delegationRetirementReview(projectId: string, request: import("@cutex-desktop/protocol").PermanentRetirementReviewRequest) {
    const client=this.requireClient();
    const caps=await client.capabilities<{featureList:string[];user?:unknown}>();
    if (!caps?.featureList.includes("agent-archive-kind-v1") || !userAccessOf(caps).isOwner) throw new Error("retirement_review_unavailable");
    const workspace=await client.project(projectId);
    if (![...workspace.active_agents,...projectOperatorMembers(workspace,projectId),...workspace.retired_agents,...(workspace.archived_agents??[])].some(row=>row.agent.cutex_session_id===request.cutex_session_id)&&workspace.director?.cutex_session_id!==request.cutex_session_id) throw new Error("member_scope_changed");
    return client.permanentRetirementReview(request);
  }

  async busMessageEvidence(request: { messageId: string }): Promise<import("../shared/ipc").MessageSettlementEvidenceResult> {
    const body = messageSettlementEvidenceBody(request);
    try {
      return { ok: true, result: await this.requireClient().busMessageEvidence(body) };
    } catch (error) {
      if (error instanceof CutexApiError) return { ok: false, error: { code: error.code, message: error.message, status: error.status } };
      throw error;
    }
  }

  async closeBusMessage(request: import("@cutex-desktop/protocol").MessageSettlementCloseRequest): Promise<import("../shared/ipc").MessageSettlementCloseResult> {
    const body = messageSettlementCloseBody(request);
    try {
      return { ok: true, result: await this.requireClient().closeBusMessage(body) };
    } catch (error) {
      if (error instanceof CutexApiError) return { ok: false, error: { code: error.code, message: error.message, status: error.status } };
      throw error;
    }
  }

  async stuckBusMessages(minAgeSecs: number): Promise<StuckBusView | null> {
    const wanted = cleanMinAge(minAgeSecs);
    const raw = await this.requireClient().stuckBusMessages(wanted);
    return raw === null ? null : asStuckView(raw, wanted);
  }

  async discardStuckBusMessage(request: StuckBusDiscardRequest): Promise<StuckBusDiscardResult> {
    const body = stuckDiscardRequest(request);
    try {
      return { ok: true, discarded: asStuckDiscarded(await this.requireClient().discardStuckBusMessage(body), body.messageId) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  /** agent-bus-owner-end-followup-v1: the owner ends follow-up of a message without evidence (outcome unconfirmed);
   *  works with the recipient offline, archived or deleted. Older hosts refuse without a request. */
  async messageEndFollowUp(request: MessageEndFollowUpRequest): Promise<MessageEndFollowUpResult> {
    const scope = await this.dispositionScope();
    if (!scope.live()) return { ok: false, error: connectionChanged() };
    if (!scope.support.messageEndFollowUp)
      return { ok: false, error: { code: OWNER_DISPOSITION_UNSUPPORTED, message: "this host cannot end follow-up of a message" } };
    try {
      const r = await scope.client.endBusMessageFollowUp<{ messageId?: unknown; changed?: unknown; settlement?: unknown }>(request);
      const settlement = r?.settlement && typeof r.settlement === "object" ? (r.settlement as OwnerMessageSettlement) : null;
      if (!settlement) throw new Error("end-follow-up returned no settlement");
      return { ok: true, result: { messageId: typeof r.messageId === "string" ? r.messageId : request.messageId, changed: r.changed === true, settlement } };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  private async directorRotationCall(call: () => Promise<DirectorRotation>): Promise<DirectorRotationResult> {
    try {
      return { ok: true, rotation: await call() };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  // The plan read can take minutes or never answer (EVA 2026-11-15). Each read gets ~20 s and can be dropped when the
  // panel closes, so it never holds the client's read slot and connection for nothing.
  private readonly prunePlanReads = new Set<AbortController>();

  async runtimePrunePlan() {
    const client = this.requireClient();
    const read = new AbortController();
    this.prunePlanReads.add(read);
    const timer = setTimeout(() => read.abort(new Error(RUNTIME_PRUNE_PLAN_TIMEOUT)), RUNTIME_PRUNE_PLAN_TIMEOUT_MS);
    try {
      return await client.runtimePrunePlan({ signal: read.signal });
    } catch (error) {
      if (read.signal.aborted && read.signal.reason instanceof Error) throw read.signal.reason;
      throw error;
    } finally {
      clearTimeout(timer);
      this.prunePlanReads.delete(read);
    }
  }

  cancelRuntimePrunePlan() {
    for (const read of this.prunePlanReads) read.abort(new Error("runtime prune plan read cancelled"));
    this.prunePlanReads.clear();
  }

  // 提示词增强 (main/textRewrite.ts): one-shot, cancellable by requestId.
  private readonly textRewrites = new TextRewrites();
  /** `owner`: the asking renderer (main/index.ts passes event.sender); its reload / crash / close cancels the call. */
  textRewrite(request: TextRewriteRequest, owner?: RewriteOwner) { return this.textRewrites.run(this.requireClient(), request, owner); }
  cancelTextRewrite(requestId: string) { this.textRewrites.cancel(requestId); }
  // 输入优化 v2 (shared/textRewriteV2.ts): the structured call shares the v1 slot, cancel and owner binding.
  structuredTextRewrite(request: StructuredRewriteRequest, owner?: RewriteOwner) { return this.textRewrites.runStructured(this.requireClient(), request, owner); }
  async textRewriteTemplates(): Promise<RewriteTemplate[]> {
    return parseRewriteTemplateList(await this.requireClient().request<unknown>("GET", "/v2/text-rewrite/templates"));
  }
  async createTextRewriteTemplate(input: RewriteTemplateCreate): Promise<RewriteTemplate> {
    const body = rewriteTemplateCreateBody(input);
    return parseRewriteTemplateReply(await this.requireClient().request<unknown>("POST", "/v2/text-rewrite/templates", { body }));
  }
  async patchTextRewriteTemplate(id: string, patch: RewriteTemplatePatch): Promise<RewriteTemplate> {
    if (!isRewriteTemplateId(id)) throw new Error("invalid template id");
    const body = rewriteTemplatePatchBody(patch);
    return parseRewriteTemplateReply(await this.requireClient().request<unknown>("PATCH", `/v2/text-rewrite/templates/${encodeURIComponent(id)}`, { body }));
  }
  // r298 (text-rewrite-global-route): the global Profile order templates follow.
  async textRewriteRoute(): Promise<RewriteTemplateRoute> {
    return parseRewriteGlobalRouteReply(await this.requireClient().request<unknown>("GET", "/v2/text-rewrite/route"));
  }
  async patchTextRewriteRoute(route: RewriteTemplateRoute): Promise<RewriteTemplateRoute> {
    const body = rewriteGlobalRouteBody(route);
    return parseRewriteGlobalRouteReply(await this.requireClient().request<unknown>("PATCH", "/v2/text-rewrite/route", { body }));
  }
  async deleteTextRewriteTemplate(id: string): Promise<void> {
    if (!isRewriteTemplateId(id)) throw new Error("invalid template id");
    await this.requireClient().request<unknown>("DELETE", `/v2/text-rewrite/templates/${encodeURIComponent(id)}`);
  }

  // 功能 Profile (shared/featureProfiles.ts): bodies rebuilt from known fields; only the parsed view goes back (no key).
  async featureProfiles(): Promise<FeatureProfileListView> {
    return parseFeatureProfileList(await this.requireClient().request<unknown>("GET", "/v2/feature-profiles"));
  }
  async createFeatureProfile(input: FeatureProfileCreate): Promise<FeatureProfile> {
    const body = featureProfileCreateBody(input);
    return parseFeatureProfileReply(await this.requireClient().request<unknown>("POST", "/v2/feature-profiles", { body }));
  }
  async patchFeatureProfile(id: string, patch: FeatureProfilePatch): Promise<FeatureProfile> {
    if (!isFeatureProfileId(id)) throw new Error("invalid feature profile id");
    const body = featureProfilePatchBody(patch);
    return parseFeatureProfileReply(await this.requireClient().request<unknown>("PATCH", `/v2/feature-profiles/${encodeURIComponent(id)}`, { body }));
  }
  async deleteFeatureProfile(id: string): Promise<void> {
    if (!isFeatureProfileId(id)) throw new Error("invalid feature profile id");
    await this.requireClient().request<unknown>("DELETE", `/v2/feature-profiles/${encodeURIComponent(id)}`);
  }
  /** 测试连接: the body rebuilt from known fields (the draft's key goes to the host only); the parsed result back. */
  async testFeatureProfile(request: FeatureProfileTestRequest): Promise<FeatureProfileTestResult> {
    const body = featureProfileTestBody(request);
    return parseFeatureProfileTestResult(await this.requireClient().request<unknown>("POST", "/v2/feature-profiles/test", { body }));
  }

  /** Only `discardUndo: true` passes on (the renderer's object is not forwarded). */
  pruneRuntimes(ids: string[], options?: { discardUndo?: boolean }) { return this.requireClient().pruneRuntimes(ids, options?.discardUndo === true ? { discardUndo: true } : {}); }

  runtimes(): Promise<RuntimesWire | null> {
    return this.requireClient().runtimes<RuntimesWire>();
  }

  // Claude accounts: bodies are rebuilt from known fields here (shared/claudeAccounts.ts); an API key
  // passes only as the write-only `apiKey` of create / setClaudeAccountKey; logins run in the owner's terminal.
  claudeAccounts(): Promise<ClaudeAccountList | null> {
    return this.requireClient().claudeAccounts<ClaudeAccountList>();
  }

  createClaudeAccount(request: ClaudeAccountCreate): Promise<ClaudeAccountResult> {
    const body = claudeAccountCreateBody(request);
    // cutex-client's createClaudeAccount refuses `apiKey` (its keyless contract); the inline key goes
    // through the plain request. Retain the known conflict without forwarding backend text to diagnostics.
    if (body.apiKey !== undefined) return this.claudeAccountCall(
      () => this.requireClient().request<ClaudeAccount>("POST", "/v2/claude/accounts", { body }),
      CLAUDE_CREATE_CODES,
    );
    return this.claudeAccountCall(() => this.requireClient().createClaudeAccount<ClaudeAccount>(body));
  }

  renameClaudeAccount(id: string, label: string): Promise<ClaudeAccountResult> {
    const accountId = claudeAccountId(id);
    const patch = claudeAccountRenameBody(label);
    return this.claudeAccountCall(() => this.requireClient().updateClaudeAccount<ClaudeAccount>(accountId, patch));
  }

  /** Write-only: the key goes to cutex in this one request and is not kept, logged or returned. */
  setClaudeAccountKey(id: string, apiKey: string): Promise<ClaudeAccountResult> {
    const accountId = claudeAccountId(id);
    const patch = claudeAccountKeyBody(apiKey);
    return this.claudeAccountCall(() => this.requireClient().updateClaudeAccount<ClaudeAccount>(accountId, patch), CLAUDE_KEY_CODES);
  }

  async deleteClaudeAccount(id: string): Promise<ClaudeAccountRemoveResult> {
    const accountId = claudeAccountId(id);
    try {
      return { ok: true, removed: await this.requireClient().deleteClaudeAccount<ClaudeAccountRemoved>(accountId) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  checkClaudeAccount(id: string): Promise<ClaudeAccountResult> {
    const accountId = claudeAccountId(id);
    return this.claudeAccountCall(() => this.requireClient().checkClaudeAccount<ClaudeAccount>(accountId));
  }

  // Kimi accounts (r266): ids / labels checked here; the login runs on the host (cutex drives `kimi login`), the
  // desktop only shows its URL / code and polls. No token ever passes through the desktop.
  async kimiAccounts(): Promise<KimiAccountList | null> {
    try {
      return await this.requireClient().request<KimiAccountList>("GET", "/v2/kimi/accounts");
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  createKimiAccount(request: { label: string; region?: string }): Promise<KimiAccountResult> {
    const body = kimiAccountCreateBody(request);
    return this.kimiCall((account) => ({ ok: true, account }), () => this.requireClient().request<KimiAccount>("POST", "/v2/kimi/accounts", { body }));
  }

  renameKimiAccount(id: string, label: string): Promise<KimiAccountResult> {
    const path = this.kimiAccountPath(id);
    const body = kimiAccountRenameBody(label);
    return this.kimiCall((account) => ({ ok: true, account }), () => this.requireClient().request<KimiAccount>("PATCH", path, { body }));
  }

  deleteKimiAccount(id: string): Promise<KimiAccountRemoveResult> {
    const path = this.kimiAccountPath(id);
    return this.kimiCall((removed) => ({ ok: true, removed }), () => this.requireClient().request<KimiAccountRemoved>("DELETE", path));
  }

  checkKimiAccount(id: string): Promise<KimiAccountResult> {
    const path = `${this.kimiAccountPath(id)}/status`;
    return this.kimiCall((account) => ({ ok: true, account }), () => this.requireClient().request<KimiAccount>("POST", path, { body: {} }));
  }

  logoutKimiAccount(id: string): Promise<KimiAccountResult> {
    const path = `${this.kimiAccountPath(id)}/logout`;
    return this.kimiCall((account) => ({ ok: true, account }), () => this.requireClient().request<KimiAccount>("POST", path, { body: {} }));
  }

  startKimiLogin(id: string): Promise<KimiLoginResult> {
    const path = `${this.kimiAccountPath(id)}/login`;
    return this.kimiCall((login) => ({ ok: true, login }), () => this.requireClient().request<KimiLogin>("POST", path, { body: {} }));
  }

  kimiLogin(id: string, loginId: string): Promise<KimiLoginResult> {
    const path = `${this.kimiAccountPath(id)}/login/${encodeURIComponent(kimiLoginId(loginId))}`;
    return this.kimiCall((login) => ({ ok: true, login }), () => this.requireClient().request<KimiLogin>("GET", path));
  }

  cancelKimiLogin(id: string, loginId: string): Promise<KimiLoginResult> {
    const path = `${this.kimiAccountPath(id)}/login/${encodeURIComponent(kimiLoginId(loginId))}`;
    return this.kimiCall((login) => ({ ok: true, login }), () => this.requireClient().request<KimiLogin>("DELETE", path));
  }

  // r308 Antigravity (Gemini): the host's Google sign-in as cutex last observed it. Refresh runs the official CLI probe on
  // the host (never a login prompt); no URL / code / token passes through the desktop. null = the daemon predates it.
  async antigravityStatus(): Promise<AntigravityStatus | null> {
    try {
      return antigravityStatusOf(await this.requireClient().request<unknown>("GET", "/v2/antigravity/status"));
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  async refreshAntigravityStatus(): Promise<AntigravityRefreshResult> {
    try {
      const status = antigravityStatusOf(await this.requireClient().request<unknown>("POST", "/v2/antigravity/status/refresh", { body: {} }));
      return status ? { ok: true, status } : { ok: false, error: { code: "invalid_response", message: `${CORE_NAME} sent no Antigravity status` } };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  private kimiAccountPath(id: string): string {
    return `/v2/kimi/accounts/${encodeURIComponent(kimiAccountId(id))}`;
  }

  private async kimiCall<T, R>(ok: (value: T) => R, call: () => Promise<T>): Promise<R | { ok: false; error: CutexRefusal }> {
    try {
      return ok(await call());
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  private async claudeAccountCall(call: () => Promise<ClaudeAccount>, credentialCodes?: readonly string[]): Promise<ClaudeAccountResult> {
    try {
      return { ok: true, account: await call() };
    } catch (error) {
      const refusal = credentialCodes ? credentialRefusal(error, credentialCodes) : refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  private async runtimePackageRunCall(start: () => Promise<RuntimePackageRun>): Promise<RuntimePackageRunResult> {
    try {
      return { ok: true, run: await start() };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async createPairingCode(label?: string, userId?: string, scope?: DeviceScope, includeTailnet?: boolean): Promise<PairingCodeView> {
    if (scope !== undefined && scope !== null && !DEVICE_SCOPES.includes(scope)) throw new Error("bad scope");
    // The reply carries a one-time code: returned to the renderer only, never logged here.
    const r = await this.requireClient().createPairingCode(typeof label === "string" ? label : undefined, { ...(typeof userId === "string" ? { userId } : {}), ...(scope ? { scope } : {}), ...(includeTailnet === true ? { includeTailnet: true } : {}) });
    const bound = (r as { userId?: unknown }).userId;
    const ttl = r.ttlSeconds;
    const granted = readDeviceScope(r.scope);
    return {
      code: r.code, expiresAt: r.expiresAt, label: r.label ?? null, hostId: r.hostId, ...(r.instanceId ? { instanceId: r.instanceId } : {}), urls: Array.isArray(r.urls) ? r.urls : [], qr: r.qr,
      ...(typeof bound === "string" ? { userId: bound } : {}),
      // owner-device-notice / device-scope (absent on older hosts).
      ...(typeof ttl === "number" && Number.isFinite(ttl) && ttl > 0 ? { ttlSeconds: ttl } : {}),
      ...(granted ? { scope: granted } : {}),
      ...(typeof r.ownerDevice === "boolean" ? { ownerDevice: r.ownerDevice } : {}),
    };
  }

  /** Set by main/index.ts: the native confirm before allowing a full-control device, and this host's label. */
  pairingConfirm: PairingConfirm | null = null;
  pairingHostLabel: () => string = () => { const state = this.currentState; return state.kind === "connected" ? state.hostId : ""; };

  pairingInvites(): Promise<UsersResult<PairingInviteView[]>> {
    return this.usersCall(() => this.requireClient().pairingInvites());
  }

  createPairingInvite(options: { userId?: string; scope?: DeviceScope; label?: string; deviceId?: string; includeTailnet?: boolean }): Promise<UsersResult<CreatedPairingInviteView>> {
    const o = options && typeof options === "object" ? options : {};
    // The reply carries the invite secret (in `qr`): returned to the renderer only, never logged here.
    return this.usersCall(() => this.requireClient().createPairingInvite({
      ...(typeof o.userId === "string" ? { userId: o.userId } : {}),
      ...(typeof o.scope === "string" ? { scope: o.scope } : {}),
      ...(typeof o.label === "string" ? { label: o.label } : {}),
      // 补开中继: existing-device mode (the host takes that device's user and scope).
      ...(typeof o.deviceId === "string" ? { deviceId: o.deviceId } : {}),
      // r327: Tailscale addresses in the QR only when the owner ticked it.
      ...(o.includeTailnet === true ? { includeTailnet: true } : {}),
    }));
  }

  relayEnrollments(): Promise<UsersResult<RelayEnrollmentView[]>> {
    return this.usersCall(() => this.requireClient().relayEnrollments());
  }

  approveRelayEnrollment(shown: RelayEnrollmentPick, texts: RelayApproveTexts): Promise<RelayApproveResult> {
    return approveRelayEnrollment(this.requireClient(), (run) => this.usersCall(run), this.pairingConfirm, this.pairingHostLabel(), shown, texts);
  }

  relayCertificates(): Promise<UsersResult<RelayCertificateView[]>> {
    return this.usersCall(() => this.requireClient().relayCertificates());
  }

  revokeRelayCertificate(certificateId: string, texts: RelayRevokeTexts): Promise<RelayRevokeResult> {
    return revokeRelayCertificate(this.requireClient(), (run) => this.usersCall(run), this.pairingConfirm, this.pairingHostLabel(), certificateId, texts);
  }

  relayPairing(): Promise<UsersResult<RelayPairingStatusView>> {
    return this.usersCall(() => this.requireClient().relayPairing());
  }

  setRelayPairing(enabled: boolean): Promise<UsersResult<RelayPairingStatusView>> {
    // Strictly a boolean from the renderer: anything else is a bad call, never "on".
    if (typeof enabled !== "boolean") return Promise.resolve({ ok: false, error: { code: "relay_invalid_request", message: "enabled must be a boolean" } });
    return this.usersCall(() => this.requireClient().setRelayPairing(enabled));
  }

  cancelPairingInvite(inviteId: string): Promise<UsersResult<null>> {
    return this.usersCall(async () => { await this.requireClient().cancelPairingInvite(String(inviteId)); return null; });
  }

  approvePairingRequest(inviteId: string, requestId: string, texts: PairingApproveTexts): Promise<PairingApproveResult> {
    return approvePairing(this.requireClient(), (run) => this.usersCall(run), this.pairingConfirm, this.pairingHostLabel(), inviteId, requestId, texts);
  }

  denyPairingRequest(inviteId: string, requestId: string): Promise<UsersResult<null>> {
    return this.usersCall(async () => { await this.requireClient().denyPairingRequest(String(inviteId), String(requestId)); return null; });
  }

  async clientTokens(): Promise<ClientTokenView[]> {
    const r = await this.requireClient().clientTokens();
    return (r.tokens ?? []).map((t) => ({
      tokenId: t.tokenId,
      label: t.label,
      kind: t.kind,
      deviceName: t.deviceName ?? null,
      platform: t.platform ?? null,
      ownerName: t.ownerName ?? null,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt ?? null,
      lastAddress: t.lastAddress ?? null,
      // device-scope / owner-local-only (absent on older hosts).
      ...((s) => (s ? { scope: s } : {}))(readDeviceScope(t.scope)),
      ...((v) => (v ? { issuedVia: v } : {}))(readIssuedVia(t.issuedVia)),
    }));
  }

  async revokeClientToken(tokenId: string): Promise<void> {
    if (!isValidTokenId(tokenId)) throw new Error("bad token id");
    await this.requireClient().revokeClientToken(tokenId);
  }

  async renameClientToken(tokenId: string, name: string | null): Promise<{ tokenId: string; ownerName: string | null }> {
    if (!isValidTokenId(tokenId)) throw new Error("bad token id");
    if (name !== null && typeof name !== "string") throw new Error("bad name");
    const r = await this.requireClient().renameClientToken(tokenId, name === null ? null : name.slice(0, 200));
    return { tokenId: r.tokenId, ownerName: r.ownerName ?? null };
  }

  /** `PATCH /v2/client-tokens/{id}` `{name?, scope?}` (client-token-rename / device-scope); refusals as values. */
  updateClientToken(tokenId: string, patch: ClientTokenUpdate): Promise<UsersResult<ClientTokenUpdated>> {
    if (!isValidTokenId(tokenId)) throw new Error("bad token id");
    const body = clientTokenUpdateBody(patch);
    return this.usersCall(async () => {
      const r = await this.requireClient().request<{ tokenId?: unknown; ownerName?: unknown; scope?: unknown }>("PATCH", `/v2/client-tokens/${encodeURIComponent(tokenId)}`, { body });
      return { tokenId: typeof r?.tokenId === "string" ? r.tokenId : tokenId, ownerName: typeof r?.ownerName === "string" ? r.ownerName : null, scope: readDeviceScope(r?.scope) ?? null };
    });
  }

  // ---------- new owner devices (cutex `owner-device-notice`, shared/users.ts) ----------

  /** `GET /v2/users/owner/new-devices`: unacknowledged owner devices; null on a cutex without the route. */
  ownerNewDevices(): Promise<UsersResult<OwnerNewDevice[] | null>> {
    return this.usersCall(async () => {
      try {
        return readOwnerNewDevices(await this.requireClient().request<unknown>("GET", "/v2/users/owner/new-devices"));
      } catch (error) {
        if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
        throw error;
      }
    });
  }

  /** `POST /v2/users/owner/new-devices/{tokenId}/ack` (full owner principals; idempotent). */
  ackOwnerNewDevice(tokenId: string): Promise<UsersResult<OwnerDeviceAck>> {
    if (!isValidTokenId(tokenId)) throw new Error("bad token id");
    return this.usersCall(async () => {
      const r = await this.requireClient().request<{ tokenId?: unknown; acknowledged?: unknown }>("POST", `/v2/users/owner/new-devices/${encodeURIComponent(tokenId)}/ack`);
      return { tokenId: typeof r?.tokenId === "string" ? r.tokenId : tokenId, acknowledged: r?.acknowledged === true };
    });
  }

  // ---------- read state (design 061, cutex `attention-state-v1`, shared/attention.ts) ----------

  /** `GET /v2/attention`: the owner person's read / 需要你 state. Starts following its `attentionChanged` events. */
  attention(): Promise<AttentionResult<AttentionSnapshot>> {
    return this.attentionCall(async () => {
      const client = this.requireClient();
      const snapshot = readAttentionSnapshot(await client.request<unknown>("GET", "/v2/attention", { background: true }));
      if (!snapshot) return { ok: false, code: "attention_unavailable" };
      if (this.client === client) {
        if (this.attentionFeed?.client !== client) {
          this.attentionFeed?.feed.stop();
          this.attentionFeed = { client, feed: new AttentionFeed(client, (change) => { if (this.client === client) this.emit("attentionChanged", change); }, (state) => { if (this.client === client) this.emit("attentionFeed", state); }) };
        }
        this.attentionFeed.feed.follow(snapshot.cursor);
      }
      return { ok: true, value: snapshot };
    });
  }

  /** `POST /v2/attention/read`: the person saw exactly these replies (tokens from the snapshot; ≤ 100). */
  attentionRead(reads: readonly { agentId: string; through: string }[]): Promise<AttentionResult<{ changed: number }>> {
    if (!Array.isArray(reads) || reads.length === 0 || reads.length > ATTENTION_BATCH || !reads.every((r) => isAttentionAgentId(r?.agentId) && isThrough(r?.through))) throw new Error("bad attention read");
    const body = { reads: reads.map((r) => ({ agentId: r.agentId, through: r.through })) };
    return this.attentionCall(async () => ({ ok: true, value: changedOf(await this.requireClient().request<unknown>("POST", "/v2/attention/read", { body })) }));
  }

  /** `POST /v2/attention/dismiss`: hide these 需要你 items for the person on every device (keys from the snapshot; ≤ 100). */
  attentionDismiss(items: readonly { agentId: string; itemKey: string }[]): Promise<AttentionResult<{ changed: number }>> {
    if (!Array.isArray(items) || items.length === 0 || items.length > ATTENTION_BATCH || !items.every((i) => isAttentionAgentId(i?.agentId) && isItemKey(i?.itemKey))) throw new Error("bad attention dismissal");
    const body = { items: items.map((i) => ({ agentId: i.agentId, itemKey: i.itemKey })) };
    return this.attentionCall(async () => ({ ok: true, value: changedOf(await this.requireClient().request<unknown>("POST", "/v2/attention/dismiss", { body })) }));
  }

  /** Refusals and an unreachable / disconnected host as values (`code`: the cutex error code, else `unavailable`). */
  private async attentionCall<T>(run: () => Promise<AttentionResult<T>>): Promise<AttentionResult<T>> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof CutexApiError && !error.code.startsWith("http_")) return { ok: false, code: error.code };
      return { ok: false, code: "unavailable" };
    }
  }

  // ---------- online desktops (cutex `client-remote-close`, shared/remoteClose.ts) ----------

  /** `GET /v2/clients`; `self` = this launch's instance (main/clientPresence.ts CLIENT_INSTANCE). */
  onlineClients(): Promise<RemoteCloseResult<OnlineClientView[]>> {
    return this.remoteCloseCall(async () => (await this.requireClient().onlineClients()).map((c) => ({ ...c, self: c.instanceId === CLIENT_INSTANCE })));
  }

  /** `POST /v2/clients/{instanceId}/close` (the contract's 15 s countdown); refusals as values. */
  closeOnlineClient(instanceId: string): Promise<RemoteCloseResult<{ instanceId: string; state: ClientState }>> {
    if (typeof instanceId !== "string" || !CLIENT_INSTANCE_ID.test(instanceId)) throw new Error("bad instance id");
    if (instanceId === CLIENT_INSTANCE) throw new Error("this desktop is closed from its own window");
    return this.remoteCloseCall(() => this.requireClient().closeClient(instanceId));
  }

  private async remoteCloseCall<T>(run: () => Promise<T>): Promise<RemoteCloseResult<T>> {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      if (error instanceof CutexApiError) {
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        return { ok: false, error: { code: error.code, message } };
      }
      throw error;
    }
  }

  patchSettings(patch: Partial<GlobalSettings>): Promise<GlobalSettings & { restartRequired: string[] }> {
    // newThreadDefaults has its own patch shape (null = reset); it goes through patchNewThreadDefaults.
    // agentSecurity too (patchAgentSecurity): the view carries read-only fields cutex would reject.
    // listen-settings: only managementListen / managementCorsOrigins are writable.
    const {
      newThreadDefaults: _current,
      newThreadDefaultsBuiltin: _builtin,
      agentSecurity: _security,
      managementListenDefault: _listenDefault,
      managementListenEntries: _listenEntries,
      managementListenActiveRemote: _listenActive,
      managementCorsOriginsDefault: _corsDefault,
      remoteAccess: _remoteAccess,
      // owner-notify: through patchOwnerNotify (the view carries read-only deliveryDefault / phonePaired).
      ownerNotify: _ownerNotify,
      agentHarnessDefault: _harnessDefault,
      promptCacheKeyDefault: _promptCacheKeyDefault,
      agentBusDefault: _agentBusDefault,
      agentBusRange: _agentBusRange,
      // peers-v2: through patchPeersSettings (loopback-only; a stray copy must not make every save fail remotely).
      peers: _peers,
      // proxy-modes: through patchProxySettings (the view carries read-only fields; owner credential only).
      proxy: _proxy,
      // r295 heavy-read slots: only heavyReadConcurrency is writable.
      heavyReadConcurrencyDefault: _heavyReadDefault,
      heavyReadConcurrencyActive: _heavyReadActive,
      heavyReadConcurrencyOptions: _heavyReadOptions,
      ...rest
    } = patch;
    return this.requireClient().request<GlobalSettings & { restartRequired: string[] }>("PATCH", "/v2/settings", { body: rest });
  }

  patchProxySettings(patch: HostProxyPatch): Promise<GlobalSettings> {
    // Forward only the known fields; cutex validates the URL and keeps an omitted url / noProxy.
    const proxy: Record<string, unknown> = { mode: patch.mode };
    if (patch.url !== undefined) proxy.url = patch.url;
    if (patch.noProxy !== undefined) proxy.noProxy = patch.noProxy;
    return this.requireClient().request<GlobalSettings>("PATCH", "/v2/settings", { body: { proxy } });
  }

  /** Feature project-workspace-root: where new projects go on this host. */
  projectWorkspaceRoot(): Promise<ProjectWorkspaceRootView> {
    return this.requireClient().request<ProjectWorkspaceRootView>("GET", "/v2/settings/project-workspace-root");
  }

  /** Owner only; null = back to the default. cutex checks the path (absolute, outside .cutex). */
  setProjectWorkspaceRoot(root: string | null): Promise<ProjectWorkspaceRootView> {
    if (root !== null && (typeof root !== "string" || !root.trim())) throw new Error("invalid project workspace root");
    return this.requireClient().request<ProjectWorkspaceRootView>("PUT", "/v2/settings/project-workspace-root", { body: { root } });
  }

  patchNewThreadDefaults(patch: NewThreadDefaultsPatch): Promise<GlobalSettings & { restartRequired: string[] }> {
    // Forward only the known kinds; cutex validates the field values (enums, absolute roots).
    const body: Record<string, unknown> = {};
    for (const kind of ["agent", "quickChat"] as const) if (kind in patch) body[kind] = patch[kind];
    return this.requireClient().request<GlobalSettings & { restartRequired: string[] }>("PATCH", "/v2/settings", { body: { newThreadDefaults: body } });
  }

  userInstructions(): Promise<UserInstructions> {
    return this.requireClient().request<UserInstructions>("GET", "/v2/user-instructions");
  }

  agentHarness(sessionId: string): Promise<AgentHarnessPreview> {
    return this.requireClient().request<AgentHarnessPreview>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/harness`);
  }

  claudeCodeSources(sessionId: string): Promise<ClaudeCodeSources> {
    return this.requireClient().request<ClaudeCodeSources>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/claude-code`);
  }

  claudeRuntime(sessionId: string): Promise<ClaudeRuntimeView> {
    return this.requireClient().request<ClaudeRuntimeView>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/claude-runtime`);
  }

  async repinClaudeRuntime(sessionId: string, target: string): Promise<ClaudeRepinResult> {
    if (typeof target !== "string" || !target || target.length > 200) throw new Error("bad runtime target");
    try {
      const done = await this.requireClient().request<ClaudeRepinDone>("POST", `/v2/sessions/${encodeURIComponent(sessionId)}/claude-runtime/repin`, { body: { target } });
      return { ok: true, done };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  /** cutex r329 acp-runtime-repin: an Antigravity / Kimi / DSH agent's pin, the selected and previous components. */
  acpRuntime(sessionId: string): Promise<AcpRuntimeView> {
    return this.requireClient().request<AcpRuntimeView>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/acp-runtime`);
  }

  async repinAcpRuntime(sessionId: string, target: string, requestId?: string): Promise<AcpRepinResult> {
    if (typeof target !== "string" || !target || target.length > 200) throw new Error("bad runtime target");
    if (requestId !== undefined && (typeof requestId !== "string" || !requestId || requestId.length > 200)) throw new Error("bad request id");
    try {
      const done = await this.requireClient().request<AcpRepinDone>("POST", `/v2/sessions/${encodeURIComponent(sessionId)}/acp-runtime/repin`, { body: requestId ? { target, requestId } : { target } });
      return { ok: true, done };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async claudeModelStatus(sessionId: string, threadId: string): Promise<unknown> {
    return this.requireClient()
      .native<unknown>(sessionId, "claude/model/status", { threadId })
      .catch((e: unknown) => {
        if (e instanceof CutexApiError && e.code === "session_offline") return null;
        throw e;
      });
  }

  sessionSkills(sessionId: string): Promise<unknown> {
    return this.requireClient().request<unknown>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/skills`);
  }

  /** `GET /v2/sessions/{id}/fork-reminder` (feature session-fork-reminder, owner). */
  forkReminder(sessionId: string): Promise<unknown> {
    return this.requireClient().request<unknown>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/fork-reminder`);
  }

  /** A toast undo can restore the remaining number of notices instead of turning them on forever. */
  setForkReminder(sessionId: string, body: ForkReminderPut): Promise<unknown> {
    const { actionId, reminderDismissed, reminderPolicy } = body;
    const path = `/v2/sessions/${encodeURIComponent(sessionId)}/fork-reminder`;
    if (reminderPolicy !== undefined) {
      if (reminderDismissed !== undefined || reminderPolicy?.mode !== "firstN" || !validReminderLimit(reminderPolicy.limit)) throw new Error("invalid fork reminder policy");
      return this.requireClient().request<unknown>("PUT", path, { body: { actionId, reminderPolicy: { mode: "firstN", limit: reminderPolicy.limit } } });
    }
    return this.requireClient().request<unknown>("PUT", path, { body: { actionId, reminderDismissed } });
  }

  sessionSandboxExtras(sessionId: string): Promise<SessionSandboxExtras> {
    return this.requireClient().request<SessionSandboxExtras>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/sandbox-extras`);
  }

  setSessionSandboxExtras(sessionId: string, patch: SessionSandboxExtrasPatch): Promise<SessionSandboxExtras> {
    return this.requireClient().request<SessionSandboxExtras>("PATCH", `/v2/sessions/${encodeURIComponent(sessionId)}/sandbox-extras`, { body: { ...patch } });
  }

  claudePermissionRules(sessionId: string): Promise<ClaudePermissionRules> {
    return this.requireClient().request<ClaudePermissionRules>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/claude-permission-rules`);
  }

  setClaudePermissionRules(sessionId: string, allow: string[], expectedRevision?: number): Promise<ClaudePermissionRules> {
    return this.requireClient().request<ClaudePermissionRules>("PUT", `/v2/sessions/${encodeURIComponent(sessionId)}/claude-permission-rules`, {
      body: expectedRevision === undefined ? { allow } : { allow, expectedRevision },
    });
  }

  claudeSkillsImportList(source?: string): Promise<ClaudeSkillsImportList> {
    const query = source ? `?source=${encodeURIComponent(source)}` : "";
    return this.requireClient().request<ClaudeSkillsImportList>("GET", `/v2/claude/skills/import${query}`);
  }

  importClaudeSkills(names: string[], options?: { source?: string; overwrite?: boolean }): Promise<ClaudeSkillsImportResult> {
    const body: Record<string, unknown> = { names };
    if (options?.source) body.source = options.source;
    if (options?.overwrite) body.overwrite = true;
    return this.requireClient().request<ClaudeSkillsImportResult>("POST", "/v2/claude/skills/import", { body });
  }

  putUserInstructions(content: string, expectedRevision: string): Promise<UserInstructions> {
    return this.requireClient().request<UserInstructions>("PUT", "/v2/user-instructions", { body: { content, expectedRevision } });
  }

  services(): Promise<ServicesList> {
    const client = this.requireClient();
    return this.followedList("services", async () => {
      const changes = new Map<string, ServiceView | null>();
      this.serviceReads.add(changes);
      try {
        const list = await client.request<ServicesList>("GET", "/v2/services", { query: { visibility: "all" } });
        if (!changes.size) return list;
        const rows = new Map(list.services.map(service => [service.slug, service]));
        for (const [slug, service] of changes) {
          if (service) rows.set(slug, service);
          else rows.delete(slug);
        }
        return { ...list, services: [...rows.values()] };
      } finally {
        this.serviceReads.delete(changes);
      }
    });
  }

  serviceEligibleOwners(slug: string): Promise<import("../shared/serviceOwners").EligibleServiceOwners> {
    return this.requireClient().request("GET", `/v2/services/${encodeURIComponent(slug)}/eligible-owners`);
  }

  async registerService(request: Record<string, unknown>): Promise<ServiceView> {
    return (await this.requireClient().request<{ service: ServiceView }>("POST", "/v2/services", { body: request })).service;
  }

  async patchService(slug: string, patch: Record<string, unknown>): Promise<ServiceView> {
    return (await this.requireClient().request<{ service: ServiceView }>("PATCH", `/v2/services/${encodeURIComponent(slug)}`, { body: patch })).service;
  }

  async deleteService(slug: string): Promise<void> {
    await this.requireClient().request("DELETE", `/v2/services/${encodeURIComponent(slug)}`);
  }

  async serviceAction(slug: string, action: "start" | "stop" | "restart" | "archive" | "restore"): Promise<ServiceView> {
    if (!["start", "stop", "restart", "archive", "restore"].includes(action)) throw new Error("bad service action");
    return (await this.requireClient().request<{ service: ServiceView }>("POST", `/v2/services/${encodeURIComponent(slug)}/${action}`)).service;
  }

  async openService(slug: string): Promise<{ url: string; localUrl: string }> {
    const r = await this.requireClient().request<{ url: string; localUrl: string }>("POST", `/v2/services/${encodeURIComponent(slug)}/open`);
    return { url: r.url, localUrl: r.localUrl };
  }

  async serviceNotificationSettings(slug: string): Promise<ServiceNotificationConfiguration> {
    if (!SERVICE_SLUG.test(slug)) throw new Error("bad service slug");
    return this.requireClient().request<ServiceNotificationConfiguration>("GET", `/v2/services/${slug}/notification-settings`);
  }

  async setServiceNotificationSettings(slug: string, settings: ServiceNotificationSettings): Promise<ServiceNotificationConfiguration> {
    if (!SERVICE_SLUG.test(slug)) throw new Error("bad service slug");
    return this.requireClient().request<ServiceNotificationConfiguration>("PUT", `/v2/services/${slug}/notification-settings`, { body: settingsBody(settings) });
  }

  async serviceNotificationHistory(query: ServiceNotificationHistoryQuery): Promise<ServiceNotificationPage> {
    return this.requireClient().request<ServiceNotificationPage>("GET", "/v2/service-notifications", { query: historyQuery(query ?? {}) });
  }

  async serviceLogs(slug: string, tail = 300): Promise<{ text: string }> {
    const r = await this.requireClient().request<{ text: string }>("GET", `/v2/services/${encodeURIComponent(slug)}/logs`, { query: { tail: String(tail) } });
    return { text: r.text };
  }

  async patchServicesSettings(patch: ServicesSettingsPatch): Promise<ServicesSettings> {
    const body = servicesSettingsPatch(patch);
    if (body.ephemeralIdleMinutes !== undefined) {
      if (body.agentPersistentApproval !== undefined) throw new Error("service TTL and approval settings must be changed separately");
      const answer = await this.requireClient().request<{ services: ServicesSettings }>("PATCH", "/v2/settings", { body: { services: body } });
      return answer.services;
    }
    return (await this.requireClient().request<{ settings: ServicesSettings }>("PATCH", "/v2/services", { body })).settings;
  }

  async profileAccount(profile: string): Promise<ProfileAccountView | null> {
    try {
      const view = await this.requireClient().request<ProfileAccountView>("GET", `${this.profilePath(profile)}/account`);
      return view?.activeLogin ? { ...view, activeLogin: publicProfileLogin(view.activeLogin) } : view;
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.code === "unsupported")) return null;
      throw error;
    }
  }

  async profileLogin(profile: string, request: { type: "chatgpt" } | { type: "apiKey"; apiKey: string }): Promise<ProfileLogin> {
    const r = await this.requireClient().request<{ login: ProfileLogin }>("POST", `${this.profilePath(profile)}/login`, { body: request });
    return publicProfileLogin(r.login, request.type === "apiKey");
  }

  async profileLoginStatus(profile: string, loginId: string): Promise<ProfileLogin> {
    const r = await this.requireClient().request<{ login: ProfileLogin }>("GET", `${this.profilePath(profile)}/login/${encodeURIComponent(loginId)}`);
    return publicProfileLogin(r.login);
  }

  async profileLoginCancel(profile: string, loginId: string): Promise<ProfileLogin> {
    const r = await this.requireClient().request<{ login: ProfileLogin }>("POST", `${this.profilePath(profile)}/login/${encodeURIComponent(loginId)}/cancel`);
    return publicProfileLogin(r.login);
  }

  profileLogout(profile: string): Promise<ProfileAccountView> {
    return this.requireClient().request<ProfileAccountView>("POST", `${this.profilePath(profile)}/logout`);
  }

  notificationLevel(threadId: string): Promise<NotificationLevel> {
    return this.requireClient().notificationLevel(threadId);
  }

  setNotificationLevel(threadId: string, level: NotificationLevel): Promise<NotificationLevel> {
    return this.requireClient().setNotificationLevel(threadId, level);
  }

  async createAgent(request: Parameters<DesktopApi["createAgent"]>[0]) {
    const body: Record<string, unknown> = { requestId: requestIdOf(request.requestId) ?? randomUUID(), name: request.name, start: request.start };
    // managed-worktrees-create-v1: only when chosen (older cutex refuses the field); the renderer checks the capability.
    const worktree = worktreeOf(request.worktree);
    if (worktree) body.worktree = worktree;
    if (request.projectId) body.projectId = request.projectId;
    if (request.cwd) body.cwd = request.cwd;
    if (request.profile) body.profile = request.profile;
    // profile-runtime-variants: the renderer sends it only to hosts that report the capability.
    if (request.variantId !== undefined) body.variantId = variantIdOf(request.variantId);
    // agent-memory-injection: only the non-default value is sent (older cutex refuses the field).
    if (request.memoryInjection === false) body.memoryInjection = false;
    // human-agent-avatar-mode (r318): sent only to hosts that report it (the renderer checks); older cutex refuses the field.
    if (request.avatarMode === "inherit" || request.avatarMode === "fixed") body.avatarMode = request.avatarMode;
    const launch = sanitizeLaunch(request.launch);
    if (launch) body.launch = launch;
    const client = this.requireClient();
    let created: string | undefined;
    try {
      const r = await client.request<{ cutexSessionId: string; effortFallback?: unknown; profilePick?: unknown; permissionFallback?: unknown }>("POST", "/v2/human/agents", { body });
      created = r.cutexSessionId;
      return { cutexSessionId: r.cutexSessionId, effortFallback: effortFallbackOf(r.effortFallback), profilePick: profilePickOf(r.profilePick), permissionFallback: permissionFallbackOf(r.permissionFallback) };
    } finally {
      // Joining a project changes its summary too (the Director CAS reads its revision next).
      if (this.client === client) { this.invalidateSidebarParts(false); this.noteSidebarWrite(created); }
    }
  }

  async profileAutoPick(query: Parameters<DesktopApi["profileAutoPick"]>[0]) {
    const raw = await this.requireClient().request<unknown>("GET", `/v2/profile-auto-pick${autoPickQuery(query ?? {})}`);
    const preview = autoPickPreviewOf(raw);
    if (!preview) throw new Error("unexpected profile-auto-pick answer");
    return preview;
  }

  async abandonAgentCreate(actionId: string, dryRun: boolean): Promise<CreateAbandonResult> {
    if (typeof actionId !== "string" || !validActionId(actionId)) throw new Error("bad action id");
    const client = this.requireClient();
    try { return await client.request<CreateAbandonResult>("POST", "/v2/agent-management/create-abandon", { body: { action_id: actionId, dry_run: !!dryRun } }); }
    finally { if (!dryRun && this.client === client) this.noteSidebarWrite(); }
  }

  async createHumanSession(request: Parameters<DesktopApi["createHumanSession"]>[0]) {
    const body: Record<string, unknown> = { requestId: randomUUID(), start: !!request.start };
    if (request.cwd) body.cwd = request.cwd;
    if (request.profile) body.profile = request.profile;
    if (request.displayName?.trim()) body.displayName = request.displayName.trim().slice(0, 64).trim();
    if (request.variantId !== undefined) body.variantId = variantIdOf(request.variantId);
    const launch = sanitizeLaunch(request.launch);
    if (launch) body.launch = launch;
    const client = this.requireClient();
    let created: string | undefined;
    try {
      const r = await client.request<{ cutexSessionId: string }>("POST", "/v2/human/sessions", { body });
      created = r.cutexSessionId;
      return { cutexSessionId: r.cutexSessionId };
    } finally {
      if (this.client === client) this.noteSidebarWrite(created);
    }
  }

  async sessionAction(sessionId: string, method: SessionActionMethod, params: Record<string, unknown>, requestId?: string) {
    if (!(SESSION_ACTION_METHODS as readonly string[]).includes(method)) throw new Error(`method not allowed: ${method}`);
    if (method === "cutex/session/defaults/update") checkDefaultsPatch(params);
    if (method === GEMINI_AUTHORITY_METHOD) checkGeminiAuthorityParams(params);
    if (method === AUTO_ONLINE_METHOD) checkAutoOnlineParams(params);
    if (method === OWNER_START_LOCK_METHOD) checkOwnerStartLockParams(params);
    const client = this.requireClient();
    // A defaults save is never sent twice (Z5: the owner reviews a choice against one revision; no transport retry).
    try { return await (method === "cutex/session/defaults/update" ? client.cutex<unknown>(sessionId, method, params, { retryable: false }) : requestId ? client.cutex<unknown>(sessionId, method, params, { requestId: requestIdOf(requestId) }) : client.cutex<unknown>(sessionId, method, params)); }
    catch (error) {
      // Restore refused because its own name is someone else's now: the renderer offers 改名 (shared/agentRename).
      const nameBlocked = method === "cutex/session/restore" ? restoreNameWire(error) : null;
      if (nameBlocked) throw new Error(nameBlocked);
      // A child agent whose folders changed since creation: the renderer offers 重新批准文件夹 (shared/creatorPaths).
      const pathsChanged = creatorPathsWire(error);
      if (pathsChanged) throw new Error(pathsChanged);
      // An old agent whose saved model / effort is no longer offered: the renderer offers 更换模型 (shared/pinnedModel).
      const pinned = pinnedModelWire(error);
      if (pinned) throw new Error(pinned);
      // A registered default directory is unavailable: the renderer links to its recovery (shared/directoryRootBlock).
      const directory = directoryRootWire(error);
      if (directory) throw new Error(directory);
      // r295: the runtime could not be reached (classified by cutex): a fixed message, the renderer words it.
      const unreachable = method === "cutex/runtime/online" ? runtimeUnreachableWire(error) : null;
      if (unreachable) throw new Error(unreachable);
      if (["cutex/session/delete", "cutex/runtime/online", "cutex/session/retire"].includes(method)) {
        const wire = hostBusyActionWire(error);
        if (wire) {
          logSteerFailure(method, sessionId, error);
          throw new Error(wire);
        }
      }
      throw error;
    }
    finally {
      if (this.client === client) {
        this.invalidateSidebarEvent({ cutexSessionId: sessionId, cutex: { method, params } } as EventEnvelope);
        this.noteSidebarWrite();
      }
    }
  }

  forkPreview(sessionId: string, request?: SessionForkPreviewRequest) { return forkPreview(this.requireClient(), sessionId, request); }

  async forkSession(sessionId: string, request: SessionForkRequest): Promise<SessionForkResult> {
    const client = this.requireClient();
    const result = forkResult(await this.sessionAction(sessionId, "cutex/session/fork", forkRequestParams(request), requestIdOf(request.requestId)));
    if (this.client === client) this.noteSidebarWrite(result.cutexSessionId);
    return result;
  }

  deleteSession(sessionId: string, expectedRevision?: number): Promise<MutationResult> {
    return mutation(() => this.sessionAction(sessionId, "cutex/session/delete", expectedRevision === undefined ? {} : { expectedRevision }));
  }

  incomingReview(sessionId: string, query: IncomingQuery = {}) {
    const search = new URLSearchParams();
    for (const key of ["cursor", "revertReviewId", "historicalCursor", "outboundCursor", "memoryCursor", "status", "limit"] as const) {
      if (query[key] != null) search.set(key, String(query[key]));
    }
    if (!sessionId || sessionId === "." || sessionId === "..") throw new Error("Invalid incoming review session");
    return this.requireClient().request<IncomingPage>("GET", `/v2/sessions/${encodeURIComponent(sessionId)}/incoming-review${search.size ? "?" + search : ""}`);
  }

  async prepareRevert(sessionId: string, params: PrepareRevert) {
    const client = this.requireClient();
    try { return await client.cutex<Awaited<ReturnType<IncomingReviewApi["prepareRevert"]>>>(sessionId, "cutex/session/history/prepareRevert", params); }
    finally { if (this.client === client) this.noteSidebarWrite(sessionId); }
  }

  async confirmRevert(sessionId: string, params: ConfirmRevert) {
    const client = this.requireClient();
    try { return await client.cutex<Awaited<ReturnType<IncomingReviewApi["confirmRevert"]>>>(sessionId, "cutex/session/history/confirmRevert", confirmRevertBody(params)); }
    finally { if (this.client === client) this.noteSidebarWrite(sessionId); }
  }

  async closeRevertReview(sessionId: string, params: CloseReview) {
    const client = this.requireClient();
    try { return await client.cutex<Awaited<ReturnType<IncomingReviewApi["closeRevertReview"]>>>(sessionId, "cutex/session/history/closeRevertReview", params); }
    finally { if (this.client === client) this.noteSidebarWrite(sessionId); }
  }

  reviewIncoming(sessionId: string, params: ReviewIncoming) {
    return this.requireClient().cutex<Awaited<ReturnType<IncomingReviewApi["reviewIncoming"]>>>(sessionId, "cutex/input/reviewIncoming", params);
  }

  setIncomingHold(sessionId: string, params: SetIncomingHold) {
    return this.requireClient().cutex<Awaited<ReturnType<IncomingReviewApi["setIncomingHold"]>>>(sessionId, "cutex/input/setIncomingHold", params);
  }

  async revertHistory(sessionId: string, beforeTurnId: string, expectedRevision: number, options?: { rewindFiles?: boolean }) {
    // Only sent when requested: older cutex rejects the unknown parameter.
    const params = options?.rewindFiles === true ? { beforeTurnId, expectedRevision, rewindFiles: true } : { beforeTurnId, expectedRevision };
    const client = this.requireClient();
    try { return await client.cutex<unknown>(sessionId, "cutex/session/history/revert", params); }
    finally { if (this.client === client) this.noteSidebarWrite(sessionId); }
  }

  /**
   * The owner undoes a Director or assistant member-settings change: cutex restores each previous value if it
   * still has the value set by the original change, and records the undo as its own event.
   */
  async revertMemberSettings(sessionId: string, eventId: string): Promise<MemberSettingsRevertResult> {
    if (typeof sessionId !== "string" || !sessionId || typeof eventId !== "string" || !eventId) throw new Error("Invalid member settings revert");
    try {
      await this.requireClient().cutex<unknown>(sessionId, MEMBER_SETTINGS_REVERT, { eventId });
      return { ok: true };
    } catch (error) {
      if (error instanceof CutexApiError) {
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        return { ok: false, code: error.status === 404 && error.code !== "member_settings_event_not_found" ? "unsupported" : error.code, message };
      }
      if (error instanceof CutexUnreachableError) return { ok: false, code: "unreachable", message: error.message };
      throw error;
    }
  }

  /** `cutex/session/files/revert` (Codex agents, feature session-files-revert): preview, or execute a previewed plan. */
  async filesRevert(sessionId: string, turnId: string, request: FilesRevertRequest): Promise<FilesRevertResult> {
    if (typeof turnId !== "string" || !turnId || !request || typeof request.dryRun !== "boolean") throw new Error("Invalid files revert request");
    if (!request.dryRun && (typeof request.expectedPlanDigest !== "string" || !request.expectedPlanDigest)) throw new Error("Invalid files revert request");
    const params = request.dryRun ? { turnId, dryRun: true } : { turnId, dryRun: false, expectedPlanDigest: request.expectedPlanDigest };
    try {
      const plan = filesRevertPlan(await this.requireClient().cutex<unknown>(sessionId, FILES_REVERT_METHOD, params));
      return plan ? { ok: true, plan } : { ok: false, code: "invalid_response", message: `${CORE_NAME} returned no revert plan`, plan: null, journalPath: null };
    } catch (error) {
      if (error instanceof CutexApiError) return filesRevertFailure(error.code, error.message, error.details);
      if (error instanceof CutexUnreachableError) return { ok: false, code: "unreachable", message: error.message, plan: null, journalPath: null };
      throw error;
    }
  }

  async backgroundTerminals(sessionId: string, threadId: string): Promise<BackgroundTerminal[]> {
    // An offline agent has no app-server, hence no background terminals: not an error.
    const r = await this.requireClient()
      .native<{ data: (Omit<BackgroundTerminal, "rssKb"> & { rssKb: number | string | null })[] }>(sessionId, "thread/backgroundTerminals/list", { threadId, limit: 50 })
      .catch((e: unknown) => {
        if (e instanceof CutexApiError && e.code === "session_offline") return { data: [] };
        throw e;
      });
    return r.data.map((t) => ({ ...t, rssKb: t.rssKb === null ? null : Number(t.rssKb) }));
  }

  async terminateBackgroundTerminal(sessionId: string, threadId: string, processId: string): Promise<void> {
    await this.requireClient().native(sessionId, "thread/backgroundTerminals/terminate", { threadId, processId });
  }

  async stopClaudeTask(sessionId: string, threadId: string, taskId: string): Promise<void> {
    await this.requireClient().native(sessionId, "claude/tasks/stop", { threadId, taskId });
  }

  // ---------- project log (project-events, design 022) ----------

  private async projectEventRead<T>(read: (client: CutexClient) => Promise<T>): Promise<ProjectEventsResult<T>> {
    try {
      return { ok: true, value: await read(this.requireClient()) };
    } catch (error) {
      if (error instanceof CutexApiError) {
        // A cutex without the route: router 404 / 405 with no project-events code.
        const missing = (error.status === 404 || error.status === 405) && error.code !== "project_not_found";
        return { ok: false, code: missing ? "unsupported" : error.code, message: error.message };
      }
      if (error instanceof CutexUnreachableError) return { ok: false, code: "unreachable", message: error.message };
      throw error;
    }
  }

  directorScopeCandidates(projectId: string) { return this.projectEventRead((c) => directorScopeCandidates(c, projectId)); }
  directorReviewContent(projectId: string, id: string) { return this.projectEventRead((c) => directorReviewContent(c, projectId, id)); }
  projectDirector(projectId: string) { return this.projectEventRead((c) => projectDirector(c, projectId)); }
  directorHandovers(projectId: string) { return this.projectEventRead((c) => directorHandovers(c, projectId)); }
  directorStartReviews(projectId: string) { return this.projectEventRead((c) => directorStartReviews(c, projectId)); }
  decideDirectorItem(projectId: string, kind: "handover" | "start-reviews", id: string, decision: "accept" | "discard", fence: DirectorFence) {
    if (!["handover", "start-reviews"].includes(kind) || !["accept", "discard"].includes(decision)) throw new Error("Invalid Director decision");
    return this.projectEventRead((c) => decideDirectorItem(c, projectId, kind, id, decision, fence));
  }
  approveDirectorScope(projectId: string, scope: DirectorScope) { return this.projectEventRead((c) => approveDirectorScope(c, projectId, scope)); }

  projectEvents(projectId: string, query: ProjectEventsQuery): Promise<ProjectEventsResult<ProjectEventPage>> {
    const limit = typeof query.limit === "number" ? Math.min(500, Math.max(1, Math.floor(query.limit))) : undefined;
    return this.projectEventRead((client) => projectEventsPage(client, projectId, { ...query, limit }));
  }

  projectBackground(projectId: string): Promise<ProjectEventsResult<ProjectBackground>> {
    return this.projectEventRead((client) => projectBackground(client, projectId));
  }

  async watchProjectEvents(projectId: string, watch: ProjectEventsWatch): Promise<string> {
    const watchId = randomUUID();
    const follower = new ProjectEventFollower(
      this.requireClient(),
      projectId,
      {
        event: (event) => this.emit("projectEvents", { watchId, kind: "event", event }),
        status: (status) => this.emit("projectEvents", { watchId, kind: "status", status }),
        reset: () => {
          this.projectWatches.delete(watchId);
          this.emit("projectEvents", { watchId, kind: "reset" });
        },
        failed: (error) => {
          this.projectWatches.delete(watchId);
          this.emit("projectEvents", { watchId, kind: "failed", code: error.code, message: error.message });
        },
      },
      // cutex keeps alive every 25 s: three missed = a half-open connection.
      { after: watch.after, streamId: watch.streamId ?? null, kinds: watch.kinds, sessionId: watch.sessionId ?? null, idleTimeoutMs: 80_000 },
    );
    this.projectWatches.set(watchId, follower);
    follower.start();
    return watchId;
  }

  async unwatchProjectEvents(watchId: string): Promise<void> {
    this.projectWatches.get(watchId)?.stop();
    this.projectWatches.delete(watchId);
  }

  async subAgentThread(sessionId: string, threadId: string, opts?: { mode?: SubAgentReadMode }): Promise<unknown> {
    const client = this.requireClient();
    return readSubAgentThread((method, params) => client.native<unknown>(sessionId, method, params), threadId, opts?.mode ?? "full");
  }

  async searchThread(sessionId: string, threadId: string, term: string, cursor?: string | null): Promise<ThreadSearchPage> {
    const page = await this.requireClient().native<{ data?: ThreadSearchHit[]; nextCursor?: string | null }>(sessionId, "thread/searchOccurrences", { threadId, searchTerm: term, cursor: cursor ?? null, limit: 50 });
    return { data: Array.isArray(page?.data) ? page.data : [], nextCursor: typeof page?.nextCursor === "string" ? page.nextCursor : null };
  }

  async operatorRuntimeNotice(projectId: string, sessionId: string) {
    const client = this.requireClient(), generation = this.gen;
    const current = () => this.gen === generation;
    return projectOperatorRuntimeNotice({ projectId, sessionId, project: () => client.project(projectId), read: () => client.session(sessionId), notices: this.operatorRestartNotices, current });
  }
  projectRead(projectId: string) { return this.requireClient().project(projectId); }
  async operatorAction(request: import("@cutex-desktop/cutex-client").OperatorActionRequest) {
    const client = this.requireClient();
    try { return await client.operatorAction(request); }
    finally { if (this.client === client) { this.invalidateSidebarParts(); this.noteSidebarWrite(); } }
  }

  async projectMutation(projectId: string, expected: { authorityEpoch: number; projectRevision: number }, operation: ProjectMutationOperation, opts?: { actionId?: string }) {
    // One id for an archive / restore confirm and its retries (shared/projectMutationAction); else a fresh one.
    const actionId = projectActionIdOf(opts);
    const client = this.requireClient();
    try { return await client.request<unknown>("POST", "/v2/agent-management/project-mutations", {
      body: {
        schema: "cutex/human-management-project-mutation/v1",
        action_id: actionId,
        project_id: projectId,
        expected_authority_epoch: expected.authorityEpoch,
        expected_project_revision: expected.projectRevision,
        operation,
      },
    }); }
    catch (e) {
      // A confirm with its own id (archive / restore) learns here, where the status is still known, whether the
      // reply proves anything: a lost one reads `outcome_unknown: …` so the renderer can offer the same request again.
      if (opts?.actionId !== undefined && writeErrorOutcome(e).outcome === "unknown") throw new Error(`${OUTCOME_UNKNOWN}: ${e instanceof Error ? e.message : String(e)}`);
      throw e;
    }
    finally { if (this.client === client) { this.invalidateSidebarParts(); this.noteSidebarWrite(); } }
  }

  // ---- permanent project deletion (cutex project-permanent-delete-v1; shared/projectDelete) ----

  /** `GET …/projects/{id}/delete-preview` (read-only); kept for projectDeleteAction. */
  async projectDeletePreview(projectId: string): Promise<ProjectDeletePreviewResult> {
    try {
      const raw = await this.requireClient().request<unknown>("GET", `/v2/agent-management/projects/${encodeURIComponent(projectId)}/delete-preview`);
      const preview = readPreview(raw);
      this.projectDeletePreviews.set(projectId, preview);
      return { ok: true, preview };
    } catch (error) {
      return { ok: false, error: deleteFailure(error) };
    }
  }

  /**
   * One remediation of the kept preview (`digest` must still be its digest): the request cutex filled in, with a fresh
   * id; `resume_delete` continues the original delete. Paths outside the contract are refused here.
   */
  async projectDeleteAction(projectId: string, digest: string, blocker: number, action: number): Promise<ProjectDeleteActionResult> {
    const preview = this.projectDeletePreviews.get(projectId);
    const chosen = preview && preview.previewDigest === digest ? preview.blockers[blocker]?.actions[action] : undefined;
    if (!chosen) return { ok: false, error: { code: "project_delete_preview_stale", message: "read the preview again", status: null, uncertain: false } };
    const request = actionRequest(chosen, projectId, randomUUID());
    if (!request) return { ok: false, error: { code: "action_not_supported", message: `${chosen.code} ${chosen.path}`, status: null, uncertain: false } };
    if (request.kind === "resume") {
      const result = await this.projectDelete(projectId, request.request);
      return result.ok ? { ok: true } : result;
    }
    const client = this.requireClient();
    try {
      await client.request<unknown>("POST", request.path, { body: request.body });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: deleteFailure(error) };
    } finally {
      if (this.client === client) { this.invalidateSidebarParts(); this.noteSidebarWrite(); }
    }
  }

  /** `POST …/projects/{id}/delete` with `{actionId, previewDigest}`; the same request again continues it or returns its receipt. */
  async projectDelete(projectId: string, request: ProjectDeleteRequest): Promise<ProjectDeleteResult> {
    if (typeof request?.actionId !== "string" || typeof request.previewDigest !== "string") throw new Error("invalid_request: actionId and previewDigest");
    const body = { actionId: request.actionId, previewDigest: request.previewDigest };
    const client = this.requireClient();
    try {
      const receipt = readReceipt(await client.request<unknown>("POST", `/v2/agent-management/projects/${encodeURIComponent(projectId)}/delete`, { body }));
      this.projectDeletePreviews.delete(projectId);
      return { ok: true, receipt };
    } catch (error) {
      return { ok: false, error: deleteFailure(error, body) };
    } finally {
      if (this.client === client) { this.invalidateSidebarParts(); this.noteSidebarWrite(); }
    }
  }

  /**
   * 项目 table batch (archive / restore): the same mutation, answered with what it proves instead of a throw, so a lost
   * reply is `unknown` and not a refusal (shared/projectBatchOutcome).
   */
  async projectLifecycle(projectId: string, expected: { authorityEpoch: number; projectRevision: number }, kind: "archive" | "restore"): Promise<WriteOutcome> {
    // Only archive / restore, checked here: never another project mutation through this path. Nothing sent: refused.
    let checked: ReturnType<typeof checkLifecycleRequest>;
    try { checked = checkLifecycleRequest(projectId, expected, kind); } catch { return { outcome: "refused", code: "bad_request" }; }
    try { await this.projectMutation(checked.projectId, checked.expected, { kind: checked.kind }); return { outcome: "done" }; }
    catch (e) { return writeErrorOutcome(e); }
  }

  /** The project's run control alone (`GET /v2/projects/{id}/run-control`), without the delegation snapshot's session lists. */
  projectBatchRunControl(projectId: string) { return this.requireClient().projectRunControl(projectId); }

  /** 项目 table batch pause / resume: one control request (epoch CAS on cutex), answered with what its receipt proves. */
  async projectBatchControl(projectId: string, action: RunControlWrite): Promise<WriteOutcome> {
    // Built here from the checked payload: a whole-project pause after the current 回合, or lifting the pause just read.
    let request: ReturnType<typeof runControlRequest>;
    try { request = runControlRequest(projectId, action); } catch { return { outcome: "refused", code: "bad_request" }; }
    const client = this.requireClient();
    try {
      const raw = await client.delegationControl(request);
      return controlOutcome(raw, request.body.actionId, request.kind === "pause" ? "project.pause" : "project.resume");
    } catch (e) { return writeErrorOutcome(e); }
  }

  async projectIconPicture(projectId: string, version: string): Promise<{ dataUrl: string } | null> {
    if (!projectId || typeof projectId !== "string" || typeof version !== "string" || !PICTURE_VERSION.test(version)) return null;
    const client = this.requireClient(), generation = this.gen;
    const picture = await readAgentPicture(currentImageCache(), this.imageCacheScope(client), version, async () => {
      const image = await client.projectIconPicture(projectId, version);
      this.assertInputScope(client, generation);
      return image && { bytes: new Uint8Array(Buffer.from(image.data, "base64")), mime: image.contentType };
    }, ["project-icon", projectId]);
    this.assertInputScope(client, generation);
    return picture;
  }

  async putProjectIconPicture(projectId: string, write: import("@cutex-desktop/cutex-client").ProjectPictureWrite): Promise<void> {
    const client = this.requireClient(), generation = this.gen;
    const caps = await this.readCapabilities(client);
    this.assertInputScope(client, generation);
    if (!caps?.featureList?.includes("project-icon-pictures") || !canWriteProjectPicture(hostUserAccessOf(caps))) {
      throw new Error("project icon picture write unavailable");
    }
    try {
      await client.putProjectIconPicture(projectId, write);
      this.assertInputScope(client, generation);
    } finally { if (this.client === client) { this.invalidateSidebarParts(); this.noteSidebarWrite(); } }
  }

  async projectPresentation(projectId: string, expected: { authorityEpoch: number; presentationRevision: number }, presentation: ProjectPresentationUpdate) {
    const client = this.requireClient();
    try { return await client.request<unknown>("POST", "/v2/agent-management/project-presentation", {
      body: {
        schema: "cutex/human-management-project-presentation/v1",
        project_id: projectId,
        expected_authority_epoch: expected.authorityEpoch,
        expected_presentation_revision: expected.presentationRevision,
        presentation,
      },
    }); }
    finally { if (this.client === client) { this.invalidateSidebarParts(); this.noteSidebarWrite(); } }
  }

  /** Members' 职责 (cutex project-member-scope-v1, owner only): the local memberships that have one. */
  async memberScopes(): Promise<MemberScopeList> {
    return parseMemberScopes(await this.requireClient().request<unknown>("GET", MEMBER_SCOPES_PATH));
  }

  /** Sets (or, with null / "", clears) one member's 职责; checked here, so only this field is ever sent. */
  async memberScopeSet(projectId: string, sessionId: string, scope: string | null): Promise<MemberScopeRow> {
    const body = memberScopeRequest(projectId, sessionId, scope);
    const row = parseMemberScopeRow(await this.requireClient().request<unknown>("POST", MEMBER_SCOPES_PATH, { body }));
    if (!row || row.projectId !== body.projectId || row.sessionId !== body.sessionId) throw new Error("bad member scope reply");
    return row;
  }

  async projectMemory(projectId: string): Promise<ProjectMemoryView | null> {
    try {
      return await this.requireClient().request<ProjectMemoryView>("GET", `/v2/projects/${encodeURIComponent(projectId)}/memory`);
    } catch (error) {
      if (error instanceof CutexApiError && error.status === 404) return null;
      throw error;
    }
  }

  async projectMemoryFile(projectId: string, file: string) {
    return this.requireClient().request<{ file: string; content: string; bytes: number; updatedAt: string | null; revision?: string }>("GET", `/v2/projects/${encodeURIComponent(projectId)}/memory/${encodeURIComponent(file)}`);
  }

  async projectMemoryWrite(projectId: string, file: string, content: string, expectedRevision: string | null, updateIndex: boolean): Promise<ProjectMemoryMutation> {
    if (typeof content !== "string" || typeof updateIndex !== "boolean" || !(expectedRevision === null || (typeof expectedRevision === "string" && expectedRevision))) throw new Error("bad memory write");
    try {
      const r = await this.requireClient().request<{ file: string; revision: string; indexUpdated?: boolean; createdVersionId?: unknown }>("PUT", memoryFilePath(projectId, file), { body: { content, expectedRevision, updateIndex } });
      return { ok: true, file: r.file, revision: r.revision, indexUpdated: !!r.indexUpdated, ...(isOpaqueId(r.createdVersionId) ? { createdVersionId: r.createdVersionId } : {}) };
    } catch (error) {
      return memoryRefusal(error);
    }
  }

  async projectMemoryDelete(projectId: string, file: string, expectedRevision: string): Promise<ProjectMemoryMutation> {
    if (typeof expectedRevision !== "string" || !expectedRevision) throw new Error("bad memory delete");
    try {
      const r = await this.requireClient().request<{ file: string; indexUpdated?: boolean; createdVersionId?: unknown }>("DELETE", memoryFilePath(projectId, file), { query: { expectedRevision } });
      return { ok: true, file: r.file, revision: null, indexUpdated: !!r.indexUpdated, ...(isOpaqueId(r.createdVersionId) ? { createdVersionId: r.createdVersionId } : {}) };
    } catch (error) {
      return memoryRefusal(error);
    }
  }

  /** memory-revert-v1: a topic's (or the project's) recorded versions, newest first. */
  async projectMemoryVersions(projectId: string, query: MemoryVersionQuery = {}): Promise<MemoryVersionPage> {
    const search = memoryVersionSearch(query);
    return this.requireClient().request<MemoryVersionPage>("GET", memoryVersionPath(projectId) + (search.size ? "?" + search : ""));
  }

  async projectMemoryVersion(projectId: string, versionId: string): Promise<MemoryVersionDetail> {
    if (!isOpaqueId(versionId)) throw new Error("bad memory version");
    return this.requireClient().request<MemoryVersionDetail>("GET", memoryVersionPath(projectId, versionId));
  }

  /** Undo the head version or forget the topic; the same `actionId` only for a retry of the same choice. */
  async projectMemoryVersionAction(projectId: string, versionId: string, action: "undo" | "forget", actionId: string): Promise<MemoryVersionResult> {
    if ((action !== "undo" && action !== "forget") || !isMemoryActionId(actionId)) throw new Error("bad memory action");
    try {
      const receipt = await this.requireClient().request<MemoryReceipt>("POST", memoryVersionPath(projectId, versionId, action), { body: { actionId } });
      return { ok: true, receipt };
    } catch (error) {
      return memoryVersionRefusal(error);
    }
  }

  /**
   * Root releases a Claude file rewind's memory write protection (memory-rewind-release-v1): the owner confirmed the
   * original SDK and its child processes stopped writing; cutex still requires its own evidence that the recorded
   * process exited (409 memory_rewind_busy otherwise). Only the action id and one flag cross: the body is fixed, plus
   * `acknowledgeUnverifiedWriter` when the owner acknowledged a writer cutex cannot verify (a held rewind with no
   * executor record; cutex still checks a recorded executor).
   */
  async projectMemoryRewindRelease(projectId: string, actionId: string, acknowledgeUnverifiedWriter = false): Promise<MemoryRewindRelease> {
    if (!isOpaqueId(actionId)) throw new Error("bad memory rewind action");
    if (typeof acknowledgeUnverifiedWriter !== "boolean") throw new Error("bad memory rewind acknowledgement");
    try {
      const result = await this.requireClient().request<Extract<MemoryRewindRelease, { ok: true }>["result"]>("POST", memoryVersionPath(projectId, actionId, "release-rewind"), { body: acknowledgeUnverifiedWriter ? { confirmSdkStopped: true, acknowledgeUnverifiedWriter: true } : { confirmSdkStopped: true } });
      return { ok: true, result };
    } catch (error) {
      const refusal = memoryVersionRefusal(error);
      if (refusal.ok) throw error;
      return refusal;
    }
  }

  async projectMcp(projectId: string) {
    try {
      return await this.requireClient().request<{ servers: Record<string, unknown>; revision: number; updatedAt: string | null }>("GET", `/v2/projects/${encodeURIComponent(projectId)}/mcp`);
    } catch (error) {
      if (error instanceof CutexApiError && error.status === 404) return null;
      throw error;
    }
  }

  /**
   * Replace the project layer's MCP servers (项目 › 设置 › MCP). `servers` is the whole layer: a secret the owner left
   * as it was goes back as `<redacted>`, which cutex swaps for the stored value. A change since `expectedRevision`
   * answers `revision_conflict` with cutex's current revision.
   */
  async setProjectMcp(projectId: string, servers: Record<string, unknown>, expectedRevision: number): Promise<ProjectMcpResult> {
    const plain = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
    if (typeof projectId !== "string" || !projectId || !plain(servers) || Object.values(servers).some((c) => !plain(c)) || !Number.isInteger(expectedRevision) || expectedRevision < 0) throw new Error("Invalid project MCP request");
    try {
      const body = await this.requireClient().request<unknown>("PUT", `/v2/projects/${encodeURIComponent(projectId)}/mcp`, { body: { servers, expectedRevision } });
      const view = projectMcpView(body);
      return view ? { ok: true, view } : { ok: false, code: "invalid_response", message: `${CORE_NAME} returned no project MCP view` };
    } catch (error) {
      if (error instanceof CutexApiError) {
        const missing = (error.status === 404 || error.status === 405) && !["project_not_found", "scoped_mcp_store_unavailable"].includes(error.code);
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        const current = (error.details as { currentRevision?: unknown } | null | undefined)?.currentRevision;
        return { ok: false, code: missing ? "unsupported" : error.code, message, ...(typeof current === "number" ? { currentRevision: current } : {}) };
      }
      if (error instanceof CutexUnreachableError) return { ok: false, code: "unreachable", message: error.message };
      throw error;
    }
  }

  /** A scoped-MCP call's outcome: a router 404 / 405 without a scoped-MCP code is a cutex without the route. */
  private async agentMcpCall(run: (client: CutexClient) => Promise<AgentMcpView | null>): Promise<AgentMcpResult> {
    try {
      const view = await run(this.requireClient());
      return view ? { ok: true, view } : { ok: false, code: "invalid_response", message: `${CORE_NAME} returned no MCP view` };
    } catch (error) {
      if (error instanceof CutexApiError) {
        const missing = (error.status === 404 || error.status === 405) && !["session_not_found", "scoped_mcp_store_unavailable"].includes(error.code);
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        return { ok: false, code: missing ? "unsupported" : error.code, message };
      }
      if (error instanceof CutexUnreachableError) return { ok: false, code: "unreachable", message: error.message };
      throw error;
    }
  }

  private async readAgentMcp(client: CutexClient, sessionId: string): Promise<AgentMcpView | null> {
    const path = `/v2/sessions/${encodeURIComponent(sessionId)}/mcp`;
    const [scope, effective] = await Promise.all([client.request<unknown>("GET", path), client.request<unknown>("GET", `${path}/effective`)]);
    return agentMcpView(sessionId, scope, effective);
  }

  /** cutex `scoped-mcp`: the MCP servers this agent launches with, and its own on / off list. */
  agentMcp(sessionId: string): Promise<AgentMcpResult> {
    return this.agentMcpCall((client) => this.readAgentMcp(client, sessionId));
  }

  /**
   * Turn inherited servers off / on for this agent (the agent layer's `disabled`). The agent layer's own
   * servers are sent back as cutex returned them (secrets stay `<redacted>`, which cutex keeps); a change
   * since `expectedRevision` answers `revision_conflict`.
   */
  setAgentMcpDisabled(sessionId: string, disabled: string[], expectedRevision: number): Promise<AgentMcpResult> {
    if (!Array.isArray(disabled) || disabled.some((n) => typeof n !== "string" || !n) || !Number.isInteger(expectedRevision)) throw new Error("Invalid MCP switch request");
    return this.agentMcpCall(async (client) => {
      const path = `/v2/sessions/${encodeURIComponent(sessionId)}/mcp`;
      const scope = await client.request<{ servers?: Record<string, unknown> }>("GET", path);
      await client.request<unknown>("PUT", path, { body: { servers: scope.servers ?? {}, disabled: [...new Set(disabled)], expectedRevision } });
      return this.readAgentMcp(client, sessionId);
    });
  }

  // ---------- 外部 MCP (cutex `registered-mcp`, shared/registeredMcp.ts) ----------

  /** cutex's refusals as one code: `registered_mcp_refused` carries the reason in details.refusalCode. */
  private async registeredCall<T>(run: (client: CutexClient) => Promise<T | null>): Promise<RegisteredMcpResult<T>> {
    try {
      const value = await run(this.requireClient());
      return value === null ? { ok: false, code: "invalid_response", message: `${CORE_NAME} returned no registered MCP data` } : { ok: true, value };
    } catch (error) {
      if (error instanceof CutexApiError) {
        const refusal = (error.details as { refusalCode?: unknown } | null | undefined)?.refusalCode;
        const missing = (error.status === 404 || error.status === 405) && !["session_not_found", "scoped_mcp_store_unavailable"].includes(error.code);
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        const targets = (error.details as { targetSessionIds?: unknown } | null | undefined)?.targetSessionIds;
        const targetSessionIds = Array.isArray(targets) ? targets.filter((t): t is string => typeof t === "string") : undefined;
        return { ok: false, code: missing ? "unsupported" : typeof refusal === "string" && refusal ? refusal : error.code, message, ...(targetSessionIds ? { targetSessionIds } : {}) };
      }
      if (error instanceof CutexUnreachableError) return { ok: false, code: "unreachable", message: error.message };
      throw error;
    }
  }

  /** The host's registered services and the owner's grants (one catalog revision). */
  registeredMcp(): Promise<RegisteredMcpResult<RegisteredMcpState>> {
    return this.registeredCall(async (client) => {
      const [catalog, grants] = await Promise.all([client.request<unknown>("GET", "/v2/codex/registered-mcp"), client.request<unknown>("GET", "/v2/codex/registered-mcp/grants")]);
      return parseRegisteredState(catalog, grants);
    });
  }

  /**
   * Register service `id` or change it (`editing`). cutex wants the owner to have reviewed exactly what is sent, so main
   * shows its own dialog built from this definition (main/registeredMcpPrompt.ts) and sends nothing unless the owner
   * confirms; the renderer cannot skip it. Secret values pass through here once and are never returned.
   */
  async registerMcpService(id: string, definition: RegisteredMcpDefinition, expectedRevision: number, editing: boolean, confirm?: ConfirmRegister): Promise<RegisteredMcpResult<RegisteredMcpService>> {
    const d = definition && typeof definition === "object" ? definition : null;
    if (typeof id !== "string" || !d || !Number.isInteger(expectedRevision)) throw new Error("Invalid MCP registration");
    const clean: RegisteredMcpDefinition = { name: d.name, description: d.description, dataScope: d.dataScope, version: d.version, config: d.config };
    const problems = definitionProblems(id, clean);
    if (problems.length) return { ok: false, code: "invalid_service_metadata", message: problems.join(", ") };
    if (!confirm || !(await confirm(id, clean, editing === true))) return { ok: false, code: "canceled", message: "" };
    return this.registeredCall(async (client) => parseService(await client.request<unknown>("PUT", "/v2/codex/registered-mcp", { body: { id, definition: clean, expectedRevision } })));
  }

  /** Delete a registered service (and its grants). cutex refuses while any agent still has it attached. */
  deleteMcpService(id: string, expectedRevision: number): Promise<RegisteredMcpResult<{ revision: number }>> {
    if (typeof id !== "string" || !id || !Number.isInteger(expectedRevision)) throw new Error("Invalid MCP deletion");
    return this.registeredCall(async (client) => {
      const r = await client.request<{ revision?: unknown }>("DELETE", `/v2/codex/registered-mcp/${encodeURIComponent(id)}`, { body: { expectedRevision } });
      return typeof r?.revision === "number" ? { revision: r.revision } : null;
    });
  }

  /** One page of the registered-MCP audit, newest first (`cursor`: the previous page's nextCursor). */
  registeredMcpAudit(cursor: string | null, limit = 50): Promise<RegisteredMcpResult<RegisteredMcpAuditPage>> {
    if ((cursor !== null && (typeof cursor !== "string" || !cursor)) || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid MCP audit request");
    return this.registeredCall(async (client) => parseAuditPage(await client.request<unknown>("GET", "/v2/codex/registered-mcp/audit", { query: { limit: String(limit), ...(cursor ? { cursor } : {}) } })));
  }

  /** Replace the owner's whole grant list (revoking = leaving a grant out). */
  setRegisteredMcpGrants(grants: RegisteredMcpGrant[], expectedRevision: number): Promise<RegisteredMcpResult<{ revision: number }>> {
    if (!Array.isArray(grants) || !Number.isInteger(expectedRevision)) throw new Error("Invalid MCP grants");
    const clean = grants.map((g) => {
      const grant = parseGrant(g);
      if (!grant) throw new Error("Invalid MCP grant");
      return grant;
    });
    return this.registeredCall(async (client) => {
      const r = await client.request<{ revision?: unknown }>("PUT", "/v2/codex/registered-mcp/grants", { body: { grants: clean, expectedRevision } });
      return typeof r?.revision === "number" ? { revision: r.revision } : null;
    });
  }

  /** The owner adds a registered service to this agent or removes it (by the attached digest); next launch. */
  setAgentRegisteredMcp(sessionId: string, change: { serviceId: string; definitionSha256: string; enabled: boolean }, expectedRevision: number): Promise<AgentMcpResult> {
    if (typeof sessionId !== "string" || !change || typeof change.serviceId !== "string" || typeof change.definitionSha256 !== "string" || typeof change.enabled !== "boolean" || !Number.isInteger(expectedRevision)) throw new Error("Invalid registered MCP change");
    return this.agentMcpCall(async (client) => {
      try {
        await client.request<unknown>("PUT", `/v2/sessions/${encodeURIComponent(sessionId)}/mcp/registered`, { body: { serviceId: change.serviceId, definitionSha256: change.definitionSha256, enabled: change.enabled, expectedRevision } });
      } catch (error) {
        // The reason, not the generic `registered_mcp_refused`.
        const refusal = error instanceof CutexApiError ? (error.details as { refusalCode?: unknown } | null | undefined)?.refusalCode : null;
        if (error instanceof CutexApiError && typeof refusal === "string" && refusal) throw new CutexApiError(error.status, refusal, error.message, error.retryable, error.details);
        throw error;
      }
      return this.readAgentMcp(client, sessionId);
    });
  }

  // ---------- delegations (cutex asks, root credential) ----------

  asks(filter: AskFilter): Promise<AskSummary[] | null> {
    const { background, ...query } = filter;
    return this.requireClient().asks<AskSummary>(query, { background });
  }

  ask(askId: string): Promise<AskDetail | null> {
    return this.requireClient().ask<AskDetail>(askId);
  }

  /** cutex r296 `asks-short-id-lookup-v1` (sidebar id search): delegations whose id starts / ends with `idPrefix`. */
  askIdLookup(idPrefix: string, limit?: number): Promise<AskIdLookup | null> {
    return this.requireClient().askShortIdLookup<AskIdLookupHit>(idPrefix, limit, { background: true });
  }

  askAnswer(askId: string, cursor?: number): Promise<AskAnswerPage | null> {
    return this.requireClient().askAnswer<AskAnswerPage>(askId, cursor);
  }

  // ---------- jobs (cutex Job Service bridge, root credential) ----------

  /** `client`: a captured connection (an owner disposition's capability read and write share it); default = the current
   *  one, resolved inside the try so a disconnected daemon still reads as `unreachable`. */
  private async jobCall<T>(method: "GET" | "POST", path: string, body?: Record<string, unknown>, client?: CutexClient): Promise<JobResult<T>> {
    try {
      const value = await (client ?? this.requireClient()).request<T>(method, path, body ? { body } : {});
      return { ok: true, value };
    } catch (error) {
      if (error instanceof CutexApiError) {
        // A cutex without the route (router 404 / 405 with no job error code).
        const missing = (error.status === 404 || error.status === 405) && !error.code.startsWith("job");
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        return { ok: false, code: missing ? "unsupported" : error.code, message };
      }
      return { ok: false, code: "unreachable", message: String((error as Error)?.message ?? error) };
    }
  }

  jobs(params: JobListParams): Promise<JobResult<JobListPage>> {
    const body: Record<string, unknown> = { query: typeof params?.query === "string" ? params.query.slice(0, 256) : "" };
    if (typeof params?.cursor === "string" && params.cursor.length <= 160) body.cursor = params.cursor;
    if (typeof params?.limit === "number" && Number.isFinite(params.limit)) body.limit = Math.max(1, Math.min(50, Math.floor(params.limit)));
    // r296 (the renderer sends these only to a Job Service with `activeList`; an older one refuses unknown keys).
    if (params?.activeOnly === true) body.activeOnly = true;
    if (params?.includeWaiters === true) body.includeWaiters = true;
    return this.jobCall<{ data?: JobRow[]; nextCursor?: string | null; activeCounts?: unknown; waitersAvailable?: unknown; retention?: unknown }>("POST", "/v2/job-service/management-query", body).then((r) =>
      r.ok ? { ok: true, value: { data: Array.isArray(r.value?.data) ? r.value.data : [], nextCursor: r.value?.nextCursor ?? null, ...jobListExtras(r.value) } } : r,
    );
  }

  jobServiceCapabilities(): Promise<JobResult<JobServiceCapabilities>> {
    return this.jobCall<JobServiceCapabilities>("GET", "/v2/job-service/capabilities");
  }

  cancelJob(jobId: string, expectedRevision: number): Promise<JobResult<unknown>> {
    if (typeof jobId !== "string" || !/^[A-Za-z0-9._:-]{1,160}$/.test(jobId)) throw new Error("bad job id");
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("bad revision");
    return this.jobCall("POST", "/v2/job-service/cancel", { jobId, expectedRevision });
  }

  /** Job Service 结束跟进 (`humanOperations` closeFollowUp, r289): terminal `unconfirmed`, no process signalled. An older
   *  Job Service refuses with `unsupported` before anything is sent. */
  async jobCloseFollowUp(jobId: string, expectedRevision: number, reason: string): Promise<JobResult<unknown>> {
    if (typeof jobId !== "string" || !/^[A-Za-z0-9._:-]{1,160}$/.test(jobId)) throw new Error("bad job id");
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("bad revision");
    if (typeof reason !== "string" || !reason.trim()) throw new Error("bad reason");
    // The Job Service's capabilities and the write share one connection (review 2026-11-17: a reply from a replaced
    // connection once authorised the new route on its successor).
    let client: CutexClient;
    try {
      client = this.requireClient();
    } catch (error) {
      // Disconnected: the same JobResult every Job API gives (jobCall), nothing sent.
      return { ok: false, code: "unreachable", message: String((error as Error)?.message ?? error) };
    }
    const access = this.accessRevision;
    const live = () => this.client === client && this.accessRevision === access;
    const caps = await this.jobCall<JobServiceCapabilities>("GET", "/v2/job-service/capabilities", undefined, client);
    if (!live()) return { ok: false, code: CONNECTION_CHANGED, message: CONNECTION_CHANGED_MESSAGE };
    if (!caps.ok) return caps;
    if (!jobCanCloseFollowUp(caps.value)) return { ok: false, code: "unsupported", message: "this Job Service cannot end follow-up" };
    return this.jobCall("POST", "/v2/job-service/close-follow-up", { jobId, expectedRevision, reason: reason.trim().slice(0, 300) }, client);
  }

  jobOutput(jobId: string, stream: JobStream, offset: number | "tail"): Promise<JobResult<JobOutputPage>> {
    if (typeof jobId !== "string" || !/^[A-Za-z0-9._:-]{1,160}$/.test(jobId)) throw new Error("bad job id");
    if (stream !== "stdout" && stream !== "stderr") throw new Error("bad stream");
    // r296 readOutputTail: the newest retained page (tail and a numeric offset are exclusive).
    if (offset === "tail") return this.jobCall<JobOutputPage>("POST", "/v2/job-service/output", { jobId, stream, tail: true, maxBytes: 8192 });
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("bad offset");
    return this.jobCall<JobOutputPage>("POST", "/v2/job-service/output", { jobId, stream, offset, maxBytes: 8192 });
  }

  // Remote (NCI) jobs: owner marking, PBS mailbox, Gadi scheduler check (main/remoteJobsApi.ts).
  markExternalJob(input: MarkExternalInput) { return remoteJobsApi(this.requireClient()).markExternalJob(input); }
  inboundMail() { return remoteJobsApi(this.requireClient()).inboundMail(); }
  putInboundMail(input: InboundMailInput) { return remoteJobsApi(this.requireClient()).putInboundMail(input); }
  testInboundMail(input: InboundMailInput | null) { return remoteJobsApi(this.requireClient()).testInboundMail(input); }
  deleteInboundMail() { return remoteJobsApi(this.requireClient()).deleteInboundMail(); }
  nciVerification() { return remoteJobsApi(this.requireClient()).nciVerification(); }
  putNciVerification(input: NciVerificationInput, locale?: string) { return remoteJobsApi(this.requireClient(), locale).putNciVerification(input); }
  deleteNciVerification() { return remoteJobsApi(this.requireClient()).deleteNciVerification(); }
  generateNciKey(replace: boolean) { return remoteJobsApi(this.requireClient()).generateNciKey(replace); }
  nciHelper() { return remoteJobsApi(this.requireClient()).nciHelper(); }
  // 百度网盘 (`/v2/pan/*`, main/panApi.ts): the account and downloads live in this host's daemon.
  panConnection() { return panApi(this.requireClient()).panConnection(); }
  panConfigure(input: PanAppInput) { return panApi(this.requireClient()).panConfigure(input); }
  panDisconnect() { return panApi(this.requireClient()).panDisconnect(); }
  panAuthStart() { return panApi(this.requireClient()).panAuthStart(); }
  panAuthPoll(authId: string) { return panApi(this.requireClient()).panAuthPoll(authId); }
  panAuthCode(code: string, redirectUri: string) { return panApi(this.requireClient()).panAuthCode(code, redirectUri); }
  panFiles(dir: string, start?: number, limit?: number) { return panApi(this.requireClient()).panFiles(dir, start, limit); }
  panSearch(key: string, dir: string) { return panApi(this.requireClient()).panSearch(key, dir); }
  panMeta(path: string) { return panApi(this.requireClient()).panMeta(path); }
  panDownloads(limit?: number) { return panApi(this.requireClient()).panDownloads(limit); }
  panStartDownload(req: PanDownloadRequest) { return panApi(this.requireClient()).panStartDownload(req); }
  panDownloadAction(downloadId: string, action: PanDownloadAction) { return panApi(this.requireClient()).panDownloadAction(downloadId, action); }
  async watchPan(): Promise<string> {
    const watchId = randomUUID();
    const feed = followPanEvents(this.requireClient(), {
      download: (download) => this.emit("panEvents", { watchId, kind: "download", download }),
      status: (status) => this.emit("panEvents", { watchId, kind: "status", status }),
    });
    this.panWatches.set(watchId, feed);
    return watchId;
  }
  async unwatchPan(watchId: string): Promise<void> {
    this.panWatches.get(watchId)?.stop();
    this.panWatches.delete(watchId);
  }
  saveNciHelper() { return remoteJobsApi(this.requireClient()).saveNciHelper(); }

  async artifact(artifactId: string): Promise<ArtifactView | null> {
    if (!/^[A-Za-z0-9._:-]{1,160}$/.test(artifactId)) throw new Error("bad artifact id");
    try {
      return await this.requireClient().request<ArtifactView>("GET", `/v2/artifacts/${encodeURIComponent(artifactId)}`);
    } catch (error) {
      if (error instanceof CutexApiError && error.status === 404) return null;
      throw error;
    }
  }

  // Artifact store (docs/research/artifacts-api-v1.md): ids, queries and bodies rebuilt from known
  // fields (shared/artifactStore.ts). Reads answer null on a 404; mutations return 4xx refusals.

  private async artifactRead<T>(path: string, options: { query?: Record<string, string | number>; body?: unknown; method?: "GET" | "POST" } = {}): Promise<T | null> {
    try {
      return await this.requireClient().request<T>(options.method ?? "GET", path, { ...(options.query ? { query: options.query } : {}), ...(options.body !== undefined ? { body: options.body } : {}) });
    } catch (error) {
      if (error instanceof CutexApiError && error.status === 404) return null;
      throw error;
    }
  }

  artifactStoreList(query: ArtifactListQuery): Promise<ArtifactList | null> {
    return this.artifactRead<ArtifactList>("/v2/artifact-store", { query: artifactListQuery(query) });
  }

  artifactStoreGet(id: string): Promise<ArtifactDetail | null> {
    return this.artifactRead<ArtifactDetail>(`/v2/artifact-store/${artifactId(id)}`);
  }

  artifactStoreContent(id: string, version: number | "latest", opts?: { offset?: number; maxBytes?: number; imagePreview?: boolean }): Promise<ArtifactContent | null> {
    return this.cachedArtifactImage(id, version, opts);
  }

  private async cachedArtifactImage(id: string, version: number | "latest", opts?: { offset?: number; maxBytes?: number; imagePreview?: boolean }): Promise<ArtifactContent | null> {
    const route = `/v2/artifact-store/${artifactId(id)}/versions/${artifactVersionSel(version)}/content`;
    const query = artifactContentQuery(opts), cache = currentImageCache(), client = this.requireClient(), generation = this.gen;
    const raw = async (offset?: number, maxBytes?: number) => {
      this.assertInputScope(client, generation);
      const page = await this.artifactRead<ArtifactContent>(route, { query: artifactContentQuery({ offset, maxBytes }) });
      this.assertInputScope(client, generation); return page;
    };
    if (!cache || version === "latest") return this.artifactRead<ArtifactContent>(route, { query });
    // A pinned version never changes: once its detail says it is no cacheable image, skip the cache for it.
    const pinned = JSON.stringify([this.imageCacheScope(client), id, version]);
    if (this.uncachedArtifacts.has(pinned)) return this.artifactRead<ArtifactContent>(route, { query });
    const window = { offset: query.offset ?? 0, maxBytes: query.maxBytes ?? 262144 };
    let externalImage: import("./imageCache").CachedImage | null = null;
    const image = await cache.read([this.imageCacheScope(client), "artifact", id, version], async () => {
      this.assertInputScope(client, generation);
      const detail = await this.artifactStoreGet(id); this.assertInputScope(client, generation);
      const v = detail?.versions.find(v => v.version === version);
      if (v && (!v.mediaType.startsWith("image/") || v.bytes > ARTIFACT_CACHE_MAX_BYTES)) { if (this.uncachedArtifacts.size >= 4096) this.uncachedArtifacts.clear(); this.uncachedArtifacts.add(pinned); }
      if (!v || !v.mediaType.startsWith("image/") || v.bytes > ARTIFACT_CACHE_MAX_BYTES || (!opts?.imagePreview && v.bytes > (opts?.maxBytes ?? 262144))) return null;
      const assemble = async () => {
        if (!Number.isSafeInteger(v.bytes) || v.bytes <= 0) throw Error("invalid artifact image size");
        const bytes = new Uint8Array(v.bytes);
        let offset = 0;
        do {
          const page = await raw(offset, 4 * 1024 * 1024); this.assertInputScope(client, generation);
          if (!page || page.externalChanged || page.version !== version || page.offset !== offset || page.totalBytes !== v.bytes) throw Error("artifact content unavailable");
          const part = Buffer.from(page.content, page.encoding === "base64" ? "base64" : "utf8");
          if (!part.length || part.length > 4 * 1024 * 1024 || offset + part.length > v.bytes) throw Error("invalid artifact image window");
          bytes.set(part, offset);
          offset += part.length;
          if (!page.truncated && offset !== v.bytes) throw Error("partial artifact image");
        } while (offset < v.bytes);
        // The cache verifies this expected digest before exposing even the first window.
        return { bytes, mime: v.mediaType, digest: v.sha256 ?? undefined };
      };
      if (v.storage === "external") {
        // The artifact content route checks its registered source size/mtime/hash. Never serve
        // an external version without asking that route whether its source is still present.
        const probe = await raw(0, 1); this.assertInputScope(client, generation);
        if (!probe || probe.externalChanged) return null;
        externalImage = await cache.read([this.imageCacheScope(client), "external-artifact", id, version, probe.sha256, probe.totalBytes], assemble, v.sha256 ?? undefined, window);
        return null; // do not put moving external sources under the immutable key
      }
      return assemble();
    }, undefined, window);
    this.assertInputScope(client, generation);
    const shown = image ?? externalImage;
    if (!shown) return this.artifactRead<ArtifactContent>(route, { query });
    const offset = typeof query.offset === "number" ? query.offset : 0;
    const bytes = shown.bytes, total = shown.size ?? bytes.length;
    return { version, encoding: "base64", content: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64"), offset, totalBytes: total, truncated: offset + bytes.length < total, mediaType: shown.mime, sha256: shown.digest ?? null, externalChanged: null };
  }

  artifactStoreDiff(id: string, from: number, to: number): Promise<ArtifactDiff | null> {
    return this.artifactRead<ArtifactDiff>(`/v2/artifact-store/${artifactId(id)}/diff`, { query: artifactDiffQuery(from, to) });
  }

  artifactStoreReaders(id: string, cursor?: number | null): Promise<ArtifactReadersPage | null> {
    return this.artifactRead<ArtifactReadersPage>(`/v2/artifact-store/${artifactId(id)}/readers`, { query: artifactReadersQuery(cursor) });
  }

  async artifactStoreNotifyReaders(id: string, version: number): Promise<ArtifactNotifyReadersResult> {
    const path = `/v2/artifact-store/${artifactId(id)}/versions/${artifactNotifyVersion(version)}/notify-readers`;
    try {
      const r = await this.requireClient().request<{ ref?: unknown; enqueued?: unknown; pending?: unknown; notifiedAt?: unknown }>("POST", path, { body: {} });
      return { ok: true, ref: typeof r?.ref === "string" ? r.ref : `${id}@${version}`, enqueued: r?.enqueued === true, pending: r?.pending === true, notifiedAt: typeof r?.notifiedAt === "string" ? r.notifiedAt : null };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async artifactStoreResolve(refs: string[]): Promise<ArtifactResolveItem[] | null> {
    const r = await this.artifactRead<{ items?: ArtifactResolveItem[] }>("/v2/artifact-store/resolve", { method: "POST", body: artifactResolveBody(refs) });
    return r ? (r.items ?? []) : null;
  }

  artifactStoreUsage(): Promise<ArtifactUsage | null> {
    return this.artifactRead<ArtifactUsage>("/v2/artifact-store/usage");
  }

  async artifactStorePublish(request: ArtifactPublishRequest): Promise<ArtifactPublishResult> {
    const body = artifactPublishBody(request);
    try {
      return { ok: true, published: await this.requireClient().request<ArtifactPublished>("POST", "/v2/artifact-store", { body }) };
    } catch (error) {
      const refusal = artifactPublishRefusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async artifactStorePatch(id: string, patch: ArtifactPatch): Promise<ArtifactPatchResult> {
    const path = `/v2/artifact-store/${artifactId(id)}`;
    const body = artifactPatchBody(patch);
    try {
      const r = await this.requireClient().request<{ artifact: ArtifactSummary }>("PATCH", path, { body });
      return { ok: true, artifact: r.artifact };
    } catch (error) {
      const refusal = refusalOf(error);
      if (!refusal) throw error;
      const revision = (error as CutexApiError).details as { revision?: unknown } | null | undefined;
      return typeof revision?.revision === "number" ? { ok: false, error: refusal, revision: revision.revision } : { ok: false, error: refusal };
    }
  }

  async artifactStoreDelete(id: string): Promise<ArtifactDeleteResult> {
    const path = `/v2/artifact-store/${artifactId(id)}`;
    try {
      const r = await this.requireClient().request<{ artifactId?: string }>("DELETE", path);
      return { ok: true, artifactId: r?.artifactId ?? id };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  // Agent alarms (cutex alarms-api): the owner's view of alarm_set reminders and their cancel.
  alarms(query: { sessionId?: string; state?: "pending" | "all"; limit?: number }): Promise<AlarmList | null> {
    const sessionId = query?.sessionId;
    if (sessionId !== undefined && (typeof sessionId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(sessionId))) throw new Error("bad session id");
    const limit = typeof query?.limit === "number" ? query.limit : undefined;
    return this.requireClient().alarms<AlarmList>({ ...(sessionId ? { sessionId } : {}), state: query?.state === "all" ? "all" : "pending", ...(limit !== undefined ? { limit } : {}) });
  }

  // 备忘 · 要处理 (cutex owner-pins): what agents pinned for the owner, and the owner's done / set aside / reopen / remove.
  async ownerPins(query: { state?: "open" | "all"; agentId?: string; limit?: number }): Promise<OwnerPinList | null> {
    const agentId = query?.agentId;
    if (agentId !== undefined && (typeof agentId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(agentId))) throw new Error("bad agent id");
    const limit = typeof query?.limit === "number" && Number.isFinite(query.limit) ? Math.max(1, Math.min(OWNER_PINS_MAX_LIMIT, Math.floor(query.limit))) : undefined;
    try {
      return await this.requireClient().request<OwnerPinList>("GET", "/v2/owner-pins", { query: { state: query?.state === "all" ? "all" : "open", ...(agentId ? { agentId } : {}), ...(limit !== undefined ? { limit } : {}) } });
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  async ownerPinUpdate(pinId: string, change: OwnerPinChange): Promise<OwnerPinUpdateResult> {
    if (typeof pinId !== "string" || !OWNER_PIN_ID.test(pinId)) throw new Error("bad pin id");
    const remove = !!change && "delete" in change && change.delete === true;
    const state = !remove && change && "state" in change ? change.state : null;
    if (!remove && state !== "open" && state !== "done" && state !== "dropped") throw new Error("bad pin change");
    const revision = !remove && change && "expectedRevision" in change ? change.expectedRevision : undefined;
    if (revision !== undefined && (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)) throw new Error("bad pin revision");
    try {
      if (remove) {
        await this.requireClient().request("DELETE", `/v2/owner-pins/${pinId}`);
        return { ok: true, pin: null };
      }
      const r = await this.requireClient().request<{ pin: unknown }>("PATCH", `/v2/owner-pins/${pinId}`, { body: { state, ...(revision !== undefined ? { expectedRevision: revision } : {}) } });
      return { ok: true, pin: asOwnerPin(r?.pin) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  /** `POST /v2/owner-pins/{id}/answer` (r336 owner-pin-answers): the owner answers a decision pin with an option or own text. */
  async ownerPinAnswer(pinId: string, req: OwnerPinAnswerRequest): Promise<OwnerPinUpdateResult> {
    if (typeof pinId !== "string" || !OWNER_PIN_ID.test(pinId)) throw new Error("bad pin id");
    const revision = req?.expectedRevision;
    if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) throw new Error("bad pin revision");
    const index = req && "optionIndex" in req ? req.optionIndex : undefined;
    const text = req && "text" in req ? req.text : undefined;
    if ((index === undefined) === (text === undefined)) throw new Error("bad pin answer");
    if (index !== undefined && (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || index > 5)) throw new Error("bad pin answer");
    if (text !== undefined && (typeof text !== "string" || !text.trim() || text.length > OWNER_PIN_ANSWER_TEXT_MAX)) throw new Error("bad pin answer");
    const note = req.note;
    if (note !== undefined && (typeof note !== "string" || note.length > OWNER_PIN_ANSWER_NOTE_MAX)) throw new Error("bad pin note");
    const body = { expectedRevision: revision, ...(index !== undefined ? { optionIndex: index } : { text }), ...(note?.trim() ? { note } : {}) };
    try {
      const r = await this.requireClient().request<{ pin: unknown }>("POST", `/v2/owner-pins/${pinId}/answer`, { body });
      return { ok: true, pin: asOwnerPin(r?.pin) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async cancelAlarm(alarmId: string): Promise<AlarmCancelResult> {
    if (typeof alarmId !== "string" || !ALARM_ID.test(alarmId)) throw new Error("bad alarm id");
    try {
      return { ok: true, alarm: await this.requireClient().cancelAlarm<AlarmView>(alarmId) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  // Workflow runs (cutex workflows): the owner's list / detail and stop / resume / delete.
  workflowRuns(query: { state?: "open" | "closed" | "all"; sessionId?: string; projectId?: string; limit?: number }): Promise<WorkflowRunList | null> {
    const state = query?.state === "open" || query?.state === "closed" ? query.state : "all";
    const sessionId = typeof query?.sessionId === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(query.sessionId) ? query.sessionId : undefined;
    const projectId = typeof query?.projectId === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(query.projectId) ? query.projectId : undefined;
    const limit = typeof query?.limit === "number" ? query.limit : undefined;
    return this.requireClient().workflowRuns<WorkflowRunList>({ state, ...(sessionId ? { sessionId } : {}), ...(projectId ? { projectId } : {}), ...(limit !== undefined ? { limit } : {}) });
  }

  workflowRun(runId: string, include: ("steps" | "log" | "result" | "script")[]): Promise<WorkflowRunView> {
    if (typeof runId !== "string" || !WORKFLOW_RUN_ID.test(runId)) throw new Error("bad run id");
    const allowed = Array.isArray(include) ? include.filter((i) => ["steps", "log", "result", "script"].includes(i)) : [];
    return this.requireClient().workflowRun<WorkflowRunView>(runId, allowed);
  }

  async workflowRunAction(runId: string, action: WorkflowRunAction): Promise<{ ok: true } | { ok: false; error: CutexRefusal }> {
    if (typeof runId !== "string" || !WORKFLOW_RUN_ID.test(runId)) throw new Error("bad run id");
    if (action !== "stop" && action !== "resume" && action !== "delete") throw new Error("bad workflow action");
    try {
      await this.requireClient().workflowRunAction(runId, action);
      return { ok: true };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  // Restore after an unclean stop (cutex runtime-restore-candidates).
  restoreCandidates(): Promise<RestoreCandidates | null> {
    return this.requireClient().restoreCandidates<RestoreCandidates>();
  }

  // Stop idle agents (cutex stop-idle-agents, design 031): cutex classifies and stops.
  async idleRuntimes(query: { minIdleSecs: number; projectId?: string }): Promise<IdleRuntimes | null> {
    try {
      return await this.requireClient().request<IdleRuntimes>("GET", "/v2/runtimes/idle", {
        query: { minIdleSecs: String(Math.max(0, Math.round(query.minIdleSecs))), ...(query.projectId ? { projectId: query.projectId } : {}) },
      });
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  stopIdle(body: StopIdleRequest): Promise<StopIdleResult> {
    return this.requireClient().request<StopIdleResult>("POST", "/v2/runtimes/stop-idle", { body });
  }

  dismissRestoreCandidates(): Promise<MutationResult> {
    return mutation(() => this.requireClient().dismissRestoreCandidates());
  }

  // Claude quota auto-continue (cutex claude-quota-auto-continue, shared/quotaContinue.ts).
  quotaAutoContinue(sessionId: string): Promise<QuotaContinueView | null> {
    if (typeof sessionId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(sessionId)) throw new Error("bad session id");
    return this.requireClient().quotaAutoContinue<QuotaContinueView>(sessionId);
  }

  async setQuotaAutoContinue(sessionId: string, enabled: boolean): Promise<QuotaContinueResult> {
    if (typeof sessionId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(sessionId)) throw new Error("bad session id");
    try {
      return { ok: true, view: await this.requireClient().setQuotaAutoContinue<QuotaContinueView>(sessionId, enabled === true) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async cancelQuotaAutoContinue(sessionId: string): Promise<QuotaContinueResult> {
    if (typeof sessionId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(sessionId)) throw new Error("bad session id");
    try {
      return { ok: true, view: await this.requireClient().cancelQuotaAutoContinue<QuotaContinueView>(sessionId) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  // Layered defaults (cutex quota-auto-continue-layers-v1). Settings are checked against the three known values.
  async setQuotaAutoContinueSetting(sessionId: string, setting: QuotaSetting): Promise<QuotaContinueResult> {
    if (typeof sessionId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(sessionId)) throw new Error("bad session id");
    if (setting !== "inherit" && setting !== "on" && setting !== "off") throw new Error("bad setting");
    try {
      return { ok: true, view: await this.requireClient().setQuotaAutoContinueSetting<QuotaContinueView>(sessionId, setting) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  quotaAutoContinueDefaults(): Promise<QuotaDefaults | null> {
    return this.requireClient().quotaAutoContinueDefaults<QuotaDefaults>();
  }

  async setQuotaAutoContinueGlobal(global: boolean): Promise<QuotaDefaultsResult> {
    try {
      return { ok: true, defaults: await this.requireClient().setQuotaAutoContinueGlobal<QuotaDefaults>(global === true) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async setQuotaAutoContinueAccount(accountId: string, setting: QuotaSetting): Promise<QuotaDefaultsResult> {
    if (typeof accountId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(accountId)) throw new Error("bad account id");
    if (setting !== "inherit" && setting !== "on" && setting !== "off") throw new Error("bad setting");
    try {
      return { ok: true, defaults: await this.requireClient().setQuotaAutoContinueAccount<QuotaDefaults>(accountId, setting) };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  // Quota guard (cutex quota-guard, shared/quotaGuard.ts). Bodies are rebuilt from known fields; refusals
  // (quota_guard_unsupported, quota_guard_not_paused, invalid_arguments) come back as values.
  async quotaGuards(sessionId?: string): Promise<QuotaGuardView[] | null> {
    if (sessionId !== undefined && (typeof sessionId !== "string" || !/^(?!\.+$)[A-Za-z0-9._:-]{1,200}$/.test(sessionId))) throw new Error("bad session id");
    const rows = await this.requireClient().quotaGuards<unknown>(sessionId);
    return rows === null ? null : rows.flatMap((row) => parseQuotaGuardView(row) ?? []);
  }

  async changeQuotaGuard(sessionId: string, change: QuotaGuardChange): Promise<QuotaGuardResult> {
    if (typeof sessionId !== "string" || !/^(?!\.+$)[A-Za-z0-9._:-]{1,200}$/.test(sessionId)) throw new Error("bad session id");
    const client = this.requireClient();
    const action = change?.action;
    const run = action === "set" ? () => client.setQuotaGuard<unknown>(sessionId, quotaGuardBody(change.patch ?? {}))
      : action === "clear" ? () => client.clearQuotaGuard<unknown>(sessionId)
      : action === "resume" ? () => client.resumeQuotaGuard<unknown>(sessionId)
      : null;
    if (!run) throw new Error("invalid quota guard action");
    try {
      const view = parseQuotaGuardView(await run());
      if (!view) throw new Error("malformed quota guard answer");
      return { ok: true, view };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  // ---------- cross-host peers (cutex peers-v2, shared/peers.ts) ----------
  // Bodies are rebuilt from known fields; refusals (loopback_only, invalid_pairing_code, …) come back
  // as values so the renderer can explain them. No peer credential ever passes this bridge.

  async peers(): Promise<PeerList | null> {
    try {
      return await this.requireClient().request<PeerList>("GET", "/v2/peers");
    } catch (error) {
      if (peersApiAbsent(error)) return null;
      throw error;
    }
  }

  private async peerCall<T>(run: () => Promise<T>): Promise<PeerResult<T>> {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      // Peer routes also answer coded 5xx (`peer_unreachable` 503, `persistence_unavailable`): keep
      // the code so the page can explain it instead of a bare "http_503".
      if (error instanceof CutexApiError && !error.code.startsWith("http_")) {
        const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
        return { ok: false, error: { code: error.code, message } };
      }
      throw error;
    }
  }

  private peerPath(peerId: string, tail = ""): string {
    if (typeof peerId !== "string" || !PEER_ID.test(peerId)) throw new Error("bad peer id");
    return `/v2/peers/${peerId}${tail}`;
  }

  createPeerInvite(request: { label?: string; sameOwnerInstanceId?: string }): Promise<PeerResult<PeerInvite>> {
    const body = peerInviteBody(request);
    return this.peerCall(() => this.requireClient().request<PeerInvite>("POST", "/v2/peers/invites", { body }));
  }

  addPeer(request: { url: string; code: string; label?: string; sameOwnerInstanceId?: string }): Promise<PeerResult<PeerView>> {
    const body = peerAddBody(request);
    return this.peerCall(async () => (await this.requireClient().request<{ peer: PeerView }>("POST", "/v2/peers", { body })).peer);
  }

  /**
   * The own-host preset; a full owner device off the host answers cutex's 428 once (action peerOwnHost, r337). R6:
   * `source: "ownerPair"` is the one-gesture link (exports, wake, visibility only); omitted = the manual preset. Nothing
   * else is ever sent as a source (cutex refuses it, 400 own_host_source_unknown).
   */
  applyPeerOwnHost(peerId: string, source?: OwnHostSource): Promise<PeerResult<{ peer: PeerView; ownHost: OwnHostApplied }>> {
    if (source !== undefined && source !== "ownerPair") throw new Error("bad own-host source");
    return this.ownerConfirmedPost(this.peerPath(peerId, "/own-host"), source ? { source } : {});
  }

  /**
   * POST a same-owner widening action under the owner's click. A full owner device that is not owner-local gets 428
   * owner_confirm_required with a single-use token bound to this exact request; the same request is repeated once with
   * `?ownerConfirm=` (cutex tells every owner device). A relayed peer refusal keeps the other host's code
   * (`details.remoteCode`).
   */
  private async ownerConfirmedPost<T>(path: string, body: unknown): Promise<PeerResult<T>> {
    const send = (query?: Record<string, string>) => this.requireClient().request<T>("POST", path, { body, ...(query ? { query } : {}) });
    let failed: unknown = null;
    const result = await this.peerCall(async () => {
      try {
        return await send();
      } catch (error) {
        const token = error instanceof CutexApiError && error.status === 428 && error.code === "owner_confirm_required" ? (error.details as { confirmToken?: unknown } | null | undefined)?.confirmToken : undefined;
        if (typeof token !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(token)) throw (failed = error);
        try {
          return await send({ ownerConfirm: token });
        } catch (again) {
          throw (failed = again);
        }
      }
    });
    const remote = failed instanceof CutexApiError ? (failed.details as { remoteCode?: unknown } | null | undefined)?.remoteCode : undefined;
    return !result.ok && typeof remote === "string" && /^[a-z][a-z0-9_]{1,63}$/.test(remote) ? { ok: false, error: { ...result.error, remoteCode: remote } } : result;
  }

  /** cutex r338 `revert-own-host`: the host compares and writes in one transaction; 428 answered once (action peerOwnHostRevert). */
  revertPeerOwnHost(peerId: string, request: unknown): Promise<PeerResult<{ peer: PeerView; revert: OwnHostRevert }>> {
    return this.ownerConfirmedPost(this.peerPath(peerId, "/revert-own-host"), ownHostRevertBody(request));
  }

  confirmOwnerPair(peerId: string, epoch: string): Promise<PeerResult<{ confirmed: boolean; epoch: string }>> {
    const path = this.peerPath(peerId, "/confirm-owner-pair");
    const body = ownerPairEpochBody(epoch);
    return this.peerCall(() => this.requireClient().request<{ confirmed: boolean; epoch: string }>("POST", path, { body }));
  }

  /** cutex r337 `upgrade-owner-pair` (prepare on B, commit on A); 428 answered once (action peerOwnerPairUpgrade). */
  upgradeOwnerPair(peerId: string, request: unknown): Promise<PeerResult<{ epoch: string; upgradeToken?: string; confirmed?: boolean }>> {
    return this.ownerConfirmedPost(this.peerPath(peerId, "/upgrade-owner-pair"), ownerPairUpgradeBody(request));
  }

  patchPeer(peerId: string, patch: PeerPatch): Promise<PeerResult<PeerView>> {
    const path = this.peerPath(peerId);
    const body = peerPatchBody(patch);
    return this.peerCall(async () => (await this.requireClient().request<{ peer: PeerView }>("PATCH", path, { body })).peer);
  }

  deletePeer(peerId: string): Promise<PeerResult<{ removed: boolean }>> {
    const path = this.peerPath(peerId);
    return this.peerCall(() => this.requireClient().request<{ removed: boolean }>("DELETE", path));
  }

  async peerInflight(peerId: string): Promise<AskDetail[]> {
    const r = await this.requireClient().request<{ asks?: AskDetail[] }>("GET", this.peerPath(peerId, "/inflight"));
    return Array.isArray(r?.asks) ? r.asks : [];
  }

  async peerTellUsage(peerId: string, query?: PeerUsageQuery): Promise<PeerUsage | PeerUsagePage | null> {
    const path = this.peerPath(peerId, "/tell-rate-limit");
    const filter = peerUsageQuery(query);
    try {
      return await this.requireClient().request<PeerUsage | PeerUsagePage>("GET", path, { query: filter });
    } catch (error) {
      if (peersApiAbsent(error)) return null;
      throw error;
    }
  }

  peerAgents(peerId: string): Promise<PeerAgents> {
    return this.requireClient().request<PeerAgents>("GET", this.peerPath(peerId, "/agents"));
  }

  async peerAudit(peerId: string, limit?: number): Promise<PeerAuditEntry[]> {
    const n = typeof limit === "number" && Number.isFinite(limit) ? Math.max(1, Math.min(1000, Math.floor(limit))) : 100;
    const r = await this.requireClient().request<{ entries?: PeerAuditEntry[] }>("GET", this.peerPath(peerId, "/audit"), { query: { limit: n } });
    return Array.isArray(r?.entries) ? r.entries : [];
  }

  patchPeersSettings(patch: PeersSettingsPatch): Promise<PeerResult<GlobalSettings>> {
    const peers = peersSettingsBody(patch);
    return this.peerCall(() => this.requireClient().request<GlobalSettings>("PATCH", "/v2/settings", { body: { peers } }));
  }

  // ---------- users and grants (cutex users, shared/users.ts) ----------
  // Owner only; refusals (owner_required, user_in_use, owner_immutable, …) come back as values.

  async users(): Promise<UsersList | null> {
    const client = this.requireClient();
    return this.sharedReads.get("users", () => client.users());
  }

  private async usersCall<T>(run: () => Promise<T>): Promise<UsersResult<T>> {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      if (!(error instanceof CutexApiError) || error.code.startsWith("http_")) throw error;
      const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
      const details = error.details as { tokens?: unknown; peers?: unknown; userId?: unknown; publicKey?: unknown } | null | undefined;
      const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);
      const tokens = ids(details?.tokens);
      const peers = ids(details?.peers);
      // person_key_in_use: who holds the key.
      const userId = typeof details?.userId === "string" ? details.userId : undefined;
      const publicKey = typeof details?.publicKey === "string" ? details.publicKey : undefined;
      // owner_local_only (disableOwnerApproval) / owner_person_local_only / device_scope_denied: their details.
      const access = accessRefusalDetailsOf(error.code, error.details);
      return { ok: false, error: { code: error.code, message, ...(tokens ? { tokens } : {}), ...(peers ? { peers } : {}), ...(userId ? { userId } : {}), ...(publicKey ? { publicKey } : {}), ...(access ? { access } : {}) } };
    }
  }

  createUser(request: UserCreate): Promise<UsersResult<UserWriteResult>> {
    return this.usersCall(() => this.requireClient().createUser(request));
  }

  patchUser(userId: string, patch: UserPatch): Promise<UsersResult<UserWriteResult>> {
    return this.usersCall(() => this.requireClient().patchUser(userId, patch));
  }

  deleteUser(userId: string): Promise<UsersResult<{ userId: string; deleted: boolean }>> {
    return this.usersCall(() => this.requireClient().deleteUser(userId));
  }

  bindUserToken(tokenId: string, userId: string | null): Promise<UsersResult<TokenBindingResult>> {
    return this.usersCall(() => this.requireClient().bindTokenUser(tokenId, userId));
  }

  bindUserPeer(peerId: string, userId: string): Promise<UsersResult<PeerBindingResult>> {
    return this.usersCall(() => this.requireClient().bindPeerUser(peerId, userId));
  }

  patchUsersSettings(patch: UsersSettings): Promise<UsersResult<{ settings: UsersSettings }>> {
    return this.usersCall(() => this.requireClient().patchUsersSettings(patch));
  }

  usersMe(): Promise<SelfProfile | null> {
    return this.requireClient().usersMe();
  }

  patchUsersMe(patch: SelfProfilePatch): Promise<UsersResult<SelfProfile>> {
    return this.usersCall(() => this.requireClient().patchUsersMe(patch));
  }

  /** cutex `user-own-devices`: the caller's own devices (refusals such as user_pending as values). */
  usersMeDevices(): Promise<UsersResult<OwnDevices | null>> {
    return this.usersCall(() => this.requireClient().usersMeDevices());
  }

  /** cutex `user-own-devices`: remove one of the caller's own devices (refusals as values). */
  usersMeRemoveDevice(tokenId: string): Promise<UsersResult<OwnDeviceRevoked>> {
    return this.usersCall(() => this.requireClient().usersMeRemoveDevice(tokenId));
  }

  /** person-identity, owner only: replace a user's person keys (refusals as values). */
  putUserPersonKeys(userId: string, personKeys: PersonKeyInput[]): Promise<UsersResult<PersonKeysResult>> {
    return this.usersCall(() => this.requireClient().putUserPersonKeys(userId, personKeys));
  }

  /** person-identity-ack, owner only: acknowledge a device's key change (refusals as values). */
  ackTokenPersonChange(tokenId: string): Promise<UsersResult<TokenPersonAckResult>> {
    return this.usersCall(() => this.requireClient().ackTokenPersonChange(tokenId));
  }

  // ---------- backend upgrade (cutex backend-upgrade, shared/backendUpgrade.ts) ----------
  // Owner only. The client rebuilds every body from known fields and returns refusals as values
  // (upgrade_blocked {reason}, one_way_unconfirmed {migrations}, no_trusted_keys, …).

  upgradeStatus(): Promise<UpgradeStatus | null> {
    return this.requireClient().upgradeStatus();
  }

  upgradeCheck(): Promise<UpgradeResult<UpgradeStatus>> {
    return this.requireClient().upgradeCheck();
  }

  upgradeStage(release?: string | null): Promise<UpgradeResult<UpgradeStaging>> {
    return this.requireClient().upgradeStage(release);
  }

  upgradeApply(request: UpgradeApplyRequest): Promise<UpgradeResult<UpgradeRun>> {
    return this.requireClient().upgradeApply(request);
  }

  upgradeCancel(): Promise<UpgradeResult<UpgradeRun>> {
    return this.requireClient().upgradeCancel();
  }

  upgradeRollback(request: UpgradeRollbackRequest): Promise<UpgradeResult<UpgradeRollbackResult>> {
    return this.requireClient().upgradeRollback(request);
  }

  upgradeRuns(limit?: number): Promise<UpgradeResult<UpgradeRun[]>> {
    return this.requireClient().upgradeRuns(limit);
  }

  async upgradeRun(runId: string): Promise<UpgradeResult<UpgradeRun>> {
    return this.requireClient().upgradeRun(runId);
  }

  patchUpgradeSettings(patch: UpgradeSettingsPatch): Promise<UpgradeResult<UpgradeSettings>> {
    return this.requireClient().patchUpgradeSettings(patch);
  }

  hostServiceInfo(): Promise<HostServiceInfo> {
    return this.requireClient().hostServiceInfo();
  }

  // ---------- host owner person (cutex `host-owner-person`, docs/research/host-ownership-20261019.md §1.2) ----------

  /** `GET /v2/host` `owner`; null when absent (older cutex). */
  async hostOwner(): Promise<HostOwner | null> {
    return readHostOwner(await this.requireClient().request<unknown>("GET", "/v2/host"));
  }

  /** `PUT /v2/users/owner-person`: root credential on loopback only (403 `owner_person_local_only` as a value). */
  setOwnerPerson(publicKey: string): Promise<UsersResult<HostOwner | null>> {
    if (typeof publicKey !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(publicKey)) return Promise.resolve({ ok: false, error: { code: "invalid_public_key", message: "publicKey" } });
    return this.usersCall(async () => readHostOwner(await this.requireClient().request<unknown>("PUT", "/v2/users/owner-person", { body: { publicKey } })));
  }

  /** `DELETE /v2/users/owner-person` (unconfirmed again); same rule as setOwnerPerson. */
  clearOwnerPerson(): Promise<UsersResult<HostOwner | null>> {
    return this.usersCall(async () => readHostOwner(await this.requireClient().request<unknown>("DELETE", "/v2/users/owner-person")));
  }

  // ---------- optional components (cutex `components`, shared/components.ts) ----------
  // Owner only. The desktop only asks cutex to install / remove; cutex downloads, verifies, starts.

  // ---------- host maintenance (cutex maintenance-mode-v1, shared/hostMaintenance.ts) ----------
  // Bodies are rebuilt from checked fields only (no free path or field from the renderer); refusals come back as values.

  /** `GET /v2/host/maintenance`; null on a cutex without the route. */
  async hostMaintenance(): Promise<HostMaintenance | null> {
    try {
      return readHostMaintenance(await this.requireClient().request<unknown>("GET", MAINTENANCE_PATH));
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405) && (error.code.startsWith("http_") || error.code === "not_found")) return null;
      throw error;
    }
  }

  /** `POST /v2/host/maintenance/operations` (owner; a verified plan only). */
  hostMaintenanceStart(request: unknown): Promise<MaintenanceResult<MaintenanceReceipt>> {
    const body = checkMaintenanceStart(request);
    if (!body) return Promise.resolve({ ok: false, error: { status: 400, code: "invalid_request", message: "start" } });
    return this.maintenanceCall(async () => readMaintenanceReceipt(await this.requireClient().request<unknown>("POST", `${MAINTENANCE_PATH}/operations`, { body: { ...body } }), body.requestId));
  }

  /** `POST /v2/host/maintenance/operations/{operationId}/commands`: extendWait / interruptAgent / cancel. */
  hostMaintenanceCommand(operationId: unknown, command: unknown): Promise<MaintenanceResult<MaintenanceReceipt>> {
    const body = checkMaintenanceCommand(command);
    if (!isMaintenanceId(operationId) || !body) return Promise.resolve({ ok: false, error: { status: 400, code: "invalid_request", message: "command" } });
    const route = body.action === "abort" ? "abort" : body.action === "forceRelease" ? "force-release" : "commands";
    const payload = route === "commands" ? { ...body } : {};
    return this.maintenanceCall(async () => readMaintenanceReceipt(await this.requireClient().request<unknown>("POST", `${MAINTENANCE_PATH}/operations/${encodeURIComponent(operationId)}/${route}`, { body: payload }), body.requestId));
  }

  /** `PUT /v2/host/maintenance/grants/{sessionId}` (owner; an empty list revokes). */
  hostMaintenanceGrant(sessionId: unknown, change: unknown): Promise<MaintenanceResult<MaintenanceGrant>> {
    const body = checkMaintenanceGrant(change);
    if (!isMaintenanceId(sessionId) || !body) return Promise.resolve({ ok: false, error: { status: 400, code: "invalid_request", message: "grant" } });
    return this.maintenanceCall(async () => {
      const grant = readMaintenanceGrant(await this.requireClient().request<unknown>("PUT", `${MAINTENANCE_PATH}/grants/${encodeURIComponent(sessionId)}`, { body: { ...body } }));
      return grant ?? { hostId: null, sessionId, revision: body.expectedRevision + 1, permissions: body.permissions };
    });
  }

  // ---------- 升级主机 (cutex host-upgrade-v1 DRAFT, shared/hostUpgrade.ts) ----------
  // Same rules as maintenance: bodies rebuilt from checked fields, refusals as values, a lost answer is thrown (the
  // renderer then looks the request up by its id instead of sending it again).

  /** `GET /v2/host/upgrade`; null on a cutex without the route. */
  async hostUpgrade(): Promise<HostUpgradeView | null> {
    try {
      return readHostUpgrade(await this.requireClient().request<unknown>("GET", HOST_UPGRADE_PATH));
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405) && (error.code.startsWith("http_") || error.code === "not_found")) return null;
      throw error;
    }
  }

  /** `POST /v2/host/upgrade/check`. */
  hostUpgradeCheck(): Promise<MaintenanceResult<HostUpgradeView>> {
    return this.maintenanceCall(async () => readHostUpgrade(await this.requireClient().request<unknown>("POST", `${HOST_UPGRADE_PATH}/check`, { body: {} })));
  }

  /** `POST /v2/host/upgrade/operations` (owner; the shown plan only). */
  hostUpgradeStart(request: unknown): Promise<MaintenanceResult<HostUpgradeReceipt>> {
    const body = checkHostUpgradeStart(request);
    if (!body) return Promise.resolve({ ok: false, error: { status: 400, code: "invalid_request", message: "start" } });
    return this.maintenanceCall(async () => readHostUpgradeReceipt(await this.requireClient().request<unknown>("POST", `${HOST_UPGRADE_PATH}/operations`, { body: { ...body } }), body.requestId));
  }

  /** `GET /v2/host/upgrade/operations/{id}` or `…/operations?requestId=` (404 `operation_not_found` as a value). */
  hostUpgradeOperation(lookup: unknown): Promise<MaintenanceResult<HostUpgradeOperation>> {
    const q = checkHostUpgradeLookup(lookup);
    if (!q) return Promise.resolve({ ok: false, error: { status: 400, code: "invalid_request", message: "lookup" } });
    const path = "operationId" in q ? `${HOST_UPGRADE_PATH}/operations/${encodeURIComponent(q.operationId)}` : `${HOST_UPGRADE_PATH}/operations?requestId=${encodeURIComponent(q.requestId)}`;
    return this.maintenanceCall(async () => {
      const raw = await this.requireClient().request<unknown>("GET", path);
      // 202 operation_pending: the host is still deciding this request; returned as a value (keep looking).
      if (isHostUpgradePending(raw)) throw new CutexApiError(202, "operation_pending", "pending");
      const op = readHostUpgradeOperation(raw);
      if (!op) throw new CutexApiError(502, "invalid_response", "operation");
      return op;
    });
  }

  /** `POST /v2/host/upgrade/operations/{id}/cancel` (before the switch). */
  hostUpgradeCancel(operationId: unknown, requestId: unknown): Promise<MaintenanceResult<HostUpgradeOperation>> {
    if (!isHostUpgradeId(operationId) || !isHostUpgradeRequestId(requestId)) return Promise.resolve({ ok: false, error: { status: 400, code: "invalid_request", message: "cancel" } });
    return this.maintenanceCall(async () => {
      const op = readHostUpgradeOperation(await this.requireClient().request<unknown>("POST", `${HOST_UPGRADE_PATH}/operations/${encodeURIComponent(operationId)}/cancel`, { body: { requestId } }));
      if (!op) throw new CutexApiError(502, "invalid_response", "operation");
      return op;
    });
  }

  private async maintenanceCall<T>(run: () => Promise<T>): Promise<MaintenanceResult<T>> {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      if (!(error instanceof CutexApiError) || (error.code.startsWith("http_") && error.status !== 403 && error.status !== 409 && error.status !== 503)) throw error;
      const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
      const details = error.details as { operationId?: unknown } | null | undefined;
      const operationId = typeof details?.operationId === "string" ? details.operationId : undefined;
      return { ok: false, error: { status: error.status, code: error.code, message, ...(operationId ? { operationId } : {}) } };
    }
  }

  /** `GET /v2/components` (null on a cutex without the route), read raw so the r269 `external` / `index` / `indexOperation` / `result` fields survive (shared/componentIndex.ts). */
  async components(): Promise<ComponentsList | null> {
    try {
      return readComponentsList(await this.requireClient().request<unknown>("GET", "/v2/components"));
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  componentAction(name: string, action: ComponentAction, opts?: { version?: string }): Promise<ComponentResult> {
    if (action === "remove" && !opts?.version) return this.requireClient().componentAction(name, action);
    // An empty install (legacy manifest semantics) goes through componentCall too: the same POST {} as the client's, but the
    // refusal keeps r270 `component_source_only` details (the explicit version cutex suggests; sourceOnlyOffer).
    if (action === "install" && !opts?.version) return this.componentCall(`/v2/components/${this.componentName(name)}/install`, {});
    if (action !== "install" && action !== "check") throw new Error("bad component action");
    // r269 (shared/componentIndex.ts): install `{version}` from the effective verified offers; `check` re-runs the external-install probe.
    return this.componentCall(`/v2/components/${this.componentName(name)}/${action}`, action === "install" && typeof opts?.version === "string" ? { version: opts.version } : {});
  }

  /** r269 owner action `POST /v2/components/{name}/configure` (Moth's route; shared/componentIndex.ts). */
  componentConfigure(name: string, req: ComponentConfigureRequest): Promise<ComponentResult> {
    return this.componentCall(`/v2/components/${this.componentName(name)}/configure`, componentConfigureBody(req));
  }

  /** r269 `POST /v2/components/index/check`: refresh the configured signed index (own operation slot; no selection change). */
  componentIndexCheck(): Promise<ComponentResult> {
    return this.componentCall(COMPONENT_INDEX_CHECK_PATH, {});
  }

  // ---- runtime setup (cutex runtime-setup-v1 + onboarding extension; shared/runtimeSetup) ----

  async runtimeSetup(query?: SetupQuery | null): Promise<RuntimeSetup | null> {
    const path = setupPath(query);
    if (!path) throw new Error("invalid_request: runtime setup query");
    try {
      return readRuntimeSetup(await this.requireClient().request<unknown>("GET", path));
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  /** Only the contract routes, with only their own fields (names and versions checked here). */
  runtimeSetupAction(action: "refresh" | "install" | "uninstall" | "detect", body: SetupRequest = {}): Promise<ComponentResult> {
    if (body?.paths !== undefined && (action !== "detect" || body.name !== "antigravity-runtime" || !validSetupPaths(body.paths))) {
      throw new Error("invalid_request: runtime setup paths");
    }
    if (action === "refresh") return this.componentCall(`${RUNTIME_SETUP_PATH}/refresh`, {});
    const name = body?.name;
    if (typeof name !== "string" || !COMPONENT_NAME_RE.test(name)) throw new Error("invalid_request: component name");
    if (action === "detect") return this.componentCall(`${RUNTIME_SETUP_PATH}/detect`, { name, ...(body.paths !== undefined && { paths: body.paths }) });
    if (action === "install" || action === "uninstall") {
      const version = body.version;
      if (typeof version !== "string" || !VERSION_RE.test(version)) throw new Error("invalid_request: component version");
      // runtime-setup-uninstall-v1: a 409 names who keeps the version (references) or what the host has instead.
      return this.componentCall(`${RUNTIME_SETUP_PATH}/${action}`, { name, version }, action === "uninstall" ? readUninstallBlock : undefined);
    }
    throw new Error("invalid_request: runtime setup action");
  }

  private componentName(name: string): string {
    if (typeof name !== "string" || !COMPONENT_NAME.test(name)) throw new Error("bad component name");
    return encodeURIComponent(name);
  }

  /** `POST` a component route → `{operation}` (with its r269 `result`); coded refusals as values (like the client's componentAction). */
  private async componentCall(path: string, body: Record<string, unknown>, uninstallDetails?: (details: unknown) => import("../shared/runtimeSetup").UninstallBlock | null): Promise<ComponentResult> {
    try {
      const r = await this.requireClient().request<{ operation?: unknown } | null>("POST", path, { body });
      return { ok: true, value: readComponentOperation(r?.operation) };
    } catch (error) {
      if (!(error instanceof CutexApiError) || error.code.startsWith("http_")) throw error;
      const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
      const refusal: ComponentRefusal = upgradeRefusalOf(error.status, error.code, message, error.details);
      const offered = sourceOnlyOffer(error.code, error.details);
      if (offered) refusal.offeredVersion = offered;
      const block = uninstallDetails?.(error.details);
      if (block) refusal.uninstall = block;
      return { ok: false, error: refusal };
    }
  }

  // person-identity claim (main/personIdentity.ts only; not renderer IPC: signing stays in main).
  identityChallenge(): Promise<IdentityChallenge> {
    return this.requireClient().identityChallenge();
  }

  identityClaim(claim: { publicKey: string; signature: string; nonce: string; displayName?: string | null }): Promise<IdentityClaimResult> {
    return this.requireClient().identityClaim(claim);
  }

  /**
   * cutex `session-avatar-pictures` (r304): an agent's picture avatar as a data: URL, from the main-only disk image
   * cache keyed by this host and the version (its SHA-256, checked on write and read), so a version is downloaded once
   * per host. A new version is a new key. Null: none / gone / older cutex.
   */
  /**
   * cutex `peer-agent-avatar-pictures`: peer `peerId`'s agent `sessionId` picture (the directory's avatarPicture.version)
   * through this host, cached in main per (peer, version) and checked against the SHA-256. null (the letter) on a host
   * without the capability, 404 avatar_not_found and 403; 502 peer_avatar_unavailable throws and is never cached.
   */
  async peerAgentAvatarPicture(peerId: string, sessionId: string, version: string): Promise<{ dataUrl: string } | null> {
    if (typeof peerId !== "string" || !peerId || typeof sessionId !== "string" || !sessionId || typeof version !== "string" || !PICTURE_VERSION.test(version)) return null;
    const client = this.requireClient(), generation = this.gen, cache = currentImageCache();
    if (this.peerAvatarClient !== client) return null;
    const load = async () => {
      const image = await client.peerAgentAvatarPicture(peerId, sessionId, version);
      this.assertInputScope(client, generation);
      return image ? { bytes: new Uint8Array(Buffer.from(image.data, "base64")), mime: image.contentType } : null;
    };
    const picture = await readAgentPicture(cache, this.imageCacheScope(client), version, load, ["peer-agent-avatar", peerId]);
    this.assertInputScope(client, generation);
    return picture;
  }

  async agentAvatarPicture(sessionId: string, version: string): Promise<{ dataUrl: string } | null> {
    if (typeof sessionId !== "string" || !sessionId || typeof version !== "string" || !PICTURE_VERSION.test(version)) return null;
    const client = this.requireClient(), generation = this.gen, cache = currentImageCache();
    const load = async () => {
      const image = await client.sessionAvatarPicture(sessionId, version);
      this.assertInputScope(client, generation);
      if (!image || image === NOT_MODIFIED) return null;
      return { bytes: new Uint8Array(Buffer.from(image.data, "base64")), mime: image.contentType };
    };
    const picture = await readAgentPicture(cache, this.imageCacheScope(client), version, load);
    this.assertInputScope(client, generation);
    return picture;
  }

  /** cutex `session-avatar-pictures` (r304): the owner's upload of an agent's picture (credentials stay here). */
  putAgentAvatar(sessionId: string, upload: SessionAvatarUpload): Promise<SessionAvatarUploadResult> {
    return this.requireClient().putSessionAvatar(sessionId, upload);
  }

  // 项目议程 (cutex project-agendas-v1; main/agendasApi.ts).
  agendaSettings(projectId: string) { return agendasApi(this.requireClient()).agendaSettings(projectId); }
  setAgendaSettings(projectId: string, patch: Parameters<DaemonApi["setAgendaSettings"]>[1]) { return agendasApi(this.requireClient()).setAgendaSettings(projectId, patch); }
  agendas(projectId: string, query?: Parameters<DaemonApi["agendas"]>[1]) { return agendasApi(this.requireClient()).agendas(projectId, query); }
  agenda(projectId: string, agendaId: string) { return agendasApi(this.requireClient()).agenda(projectId, agendaId); }
  agendaEvents(projectId: string, agendaId: string, cursor?: string | null) { return agendasApi(this.requireClient()).agendaEvents(projectId, agendaId, cursor); }
  agendaAction(projectId: string, action: Parameters<DaemonApi["agendaAction"]>[1]) { return agendasApi(this.requireClient()).agendaAction(projectId, action); }
  agendaLookup(projectId: string, askRefs: Parameters<DaemonApi["agendaLookup"]>[1]) { return agendasApi(this.requireClient()).agendaLookup(projectId, askRefs); }
  // 成员请示 (cutex project-member-requests; main/memberRequestsApi.ts).
  memberRequests(projectId: string, query?: Parameters<DaemonApi["memberRequests"]>[1]) { return memberRequestsApi(this.requireClient()).memberRequests(projectId, query); }
  setMemberRequestsEnabled(projectId: string, patch: Parameters<DaemonApi["setMemberRequestsEnabled"]>[1]) { return memberRequestsApi(this.requireClient()).setMemberRequestsEnabled(projectId, patch); }
  // 构筑 (cutex workModesV1; main/workModesApi.ts). Nothing is sent to a host that does not advertise the capability.
  private async workModes<M extends WorkModeMethods>(method: M, ...args: Parameters<DaemonApi[M]>): Promise<Awaited<ReturnType<DaemonApi[M]>>> {
    const client = this.requireClient();
    const caps = await this.capabilities();
    if (!caps || !workModesOn(caps)) return { ok: false, code: "work_modes_unsupported", message: "this host does not offer loadouts" } as Awaited<ReturnType<DaemonApi[M]>>;
    return (workModesApi(client)[method] as (...a: Parameters<DaemonApi[M]>) => ReturnType<DaemonApi[M]>)(...args) as Promise<Awaited<ReturnType<DaemonApi[M]>>>;
  }
  workModesList(...a: Parameters<DaemonApi["workModesList"]>) { return this.workModes("workModesList", ...a); }
  workModesHistory(...a: Parameters<DaemonApi["workModesHistory"]>) { return this.workModes("workModesHistory", ...a); }
  workModesDetail(...a: Parameters<DaemonApi["workModesDetail"]>) { return this.workModes("workModesDetail", ...a); }
  workModesChange(...a: Parameters<DaemonApi["workModesChange"]>) { return this.workModes("workModesChange", ...a); }
  workModesPreview(...a: Parameters<DaemonApi["workModesPreview"]>) { return this.workModes("workModesPreview", ...a); }
  workModesIsolation(...a: Parameters<DaemonApi["workModesIsolation"]>) { return this.workModes("workModesIsolation", ...a); }
  workModesResolve(...a: Parameters<DaemonApi["workModesResolve"]>) { return this.workModes("workModesResolve", ...a); }
  workModesTraffic(...a: Parameters<DaemonApi["workModesTraffic"]>) { return this.workModes("workModesTraffic", ...a); }
  workModesReason(...a: Parameters<DaemonApi["workModesReason"]>) { return this.workModes("workModesReason", ...a); }
  workModesCards(...a: Parameters<DaemonApi["workModesCards"]>) { return this.workModes("workModesCards", ...a); }
  workModesAct(...a: Parameters<DaemonApi["workModesAct"]>) { return this.workModes("workModesAct", ...a); }
  // 额度提醒发送方式 (cutex profile-quota-alert-mode-v1; main/quotaAlertsApi.ts).
  quotaAlertMode() { return quotaAlertsApi(this.requireClient()).quotaAlertMode(); }
  setQuotaAlertMode(mode: Parameters<DaemonApi["setQuotaAlertMode"]>[0]) { return quotaAlertsApi(this.requireClient()).setQuotaAlertMode(mode); }
  profileQuotaAlerts(profile: string) { return quotaAlertsApi(this.requireClient()).profileQuotaAlerts(profile); }
  setProfileQuotaAlert(profile: string, patch: Parameters<DaemonApi["setProfileQuotaAlert"]>[1]) { return quotaAlertsApi(this.requireClient()).setProfileQuotaAlert(profile, patch); }
  // 项目可用 Profile (cutex project-profile-scope-v1; main/profileScopeApi.ts).
  projectProfileScope(projectId: string) { return profileScopeApi(this.requireClient()).projectProfileScope(projectId); }
  setProjectProfileScope(projectId: string, write: Parameters<DaemonApi["setProjectProfileScope"]>[1]) { return profileScopeApi(this.requireClient()).setProjectProfileScope(projectId, write); }
  externalSubagent(request: Parameters<DaemonApi["externalSubagent"]>[0]) {
    return externalSubagent(this.remote || this.restricted ? null : this.client, request,
      e => e instanceof CutexApiError ? e.code : "unreachable");
  }

  // 主人变量 (cutex ownerVariables; main/ownerVariablesApi.ts).
  ownerVariables() { return ownerVariablesApi(this.requireClient()).ownerVariables(); }
  ownerVariablesSettings(patch: Parameters<DaemonApi["ownerVariablesSettings"]>[0]) { return ownerVariablesApi(this.requireClient()).ownerVariablesSettings(patch); }
  ownerVariableDefine(def: Parameters<DaemonApi["ownerVariableDefine"]>[0]) { return ownerVariablesApi(this.requireClient()).ownerVariableDefine(def); }
  ownerVariableEdit(key: string, edit: Parameters<DaemonApi["ownerVariableEdit"]>[1]) { return ownerVariablesApi(this.requireClient()).ownerVariableEdit(key, edit); }
  ownerVariableDelete(key: string, expectedRevision: number) { return ownerVariablesApi(this.requireClient()).ownerVariableDelete(key, expectedRevision); }
  ownerVariableRestore(key: string, restore: Parameters<DaemonApi["ownerVariableRestore"]>[1]) { return ownerVariablesApi(this.requireClient()).ownerVariableRestore(key, restore); }
  ownerVariableWrite(write: Parameters<DaemonApi["ownerVariableWrite"]>[0]) { return ownerVariablesApi(this.requireClient()).ownerVariableWrite(write); }
  ownerVariableNotices(sessionId: string, before?: string | null) { return ownerVariablesApi(this.requireClient()).ownerVariableNotices(sessionId, before); }
  // 聊天气泡 (cutex chat-bubbles-v1; main/chatBubblesApi.ts).
  chatBubbles() { return chatBubblesApi(this.requireClient()).chatBubbles(); }
  chatBubbleBytes(sha256: string) { return chatBubblesApi(this.requireClient()).chatBubbleBytes(sha256); }
  importChatBubble() { return chatBubblesApi(this.requireClient()).importChatBubble(); }
  pickChatBubbleFiles() { return chatBubblesApi(this.requireClient()).pickChatBubbleFiles(); }
  importChatBubbleFile(token: string) { return chatBubblesApi(this.requireClient()).importChatBubbleFile(token); }
  deleteChatBubble(sha256: string) { return chatBubblesApi(this.requireClient()).deleteChatBubble(sha256); }
  userAppearance(user: AppearanceUser) { return chatBubblesApi(this.requireClient()).userAppearance(user); }
  setUserAppearance(user: AppearanceUser, patch: UserAppearancePatch) { return chatBubblesApi(this.requireClient()).setUserAppearance(user, patch); }
  bubbleColors(sha256: string) { return chatBubblesApi(this.requireClient()).bubbleColors(sha256); }
  setBubbleColors(sha256: string, patch: BubbleColorsPatch) { return chatBubblesApi(this.requireClient()).setBubbleColors(sha256, patch); }

  async userAvatar(userId: string): Promise<{ dataUrl: string; etag: string | null } | null> {
    const avatar = await this.requireClient().userAvatar(userId);
    return avatar ? { dataUrl: `data:${avatar.contentType};base64,${avatar.data}`, etag: avatar.etag } : null;
  }

  // ---------- home page (cutex `user-home`) and service tiles (`service-tiles`), shared/home.ts ----------

  /** Refusals as values; `home_revision_conflict` carries the host's current revision (`details.revision`). */
  private async homeCall<T>(run: () => Promise<T>): Promise<HomeResult<T>> {
    try {
      return { ok: true, value: await run() };
    } catch (error) {
      if (!(error instanceof CutexApiError) || error.code.startsWith("http_")) throw error;
      const message = error.message.startsWith(`${error.code}: `) ? error.message.slice(error.code.length + 2) : error.message;
      const revision = (error.details as { revision?: unknown } | null | undefined)?.revision;
      return { ok: false, error: { code: error.code, message, ...(typeof revision === "number" && Number.isInteger(revision) && revision >= 0 ? { revision } : {}) } };
    }
  }

  userLayout() { return this.homeCall(() => this.requireClient().userLayout()); }
  putUserLayout(section: string, revision: number, data: Record<string, unknown> | null) { return this.homeCall(() => this.requireClient().putUserLayout(section, revision, data)); }
  putLayoutPointer(pointer: import("@cutex-desktop/cutex-client").MemoryHost) { return this.homeCall(() => this.requireClient().putLayoutPointer(pointer)); }

  userHome(): Promise<HomeResult<HomeView | null>> {
    const client = this.requireClient();
    return this.sharedReads.get("userHome", () => this.homeCall(() => client.userHome()));
  }

  putUserHome(revision: number, home: HomeDoc | null): Promise<HomeResult<HomeView>> {
    return this.homeCall(() => this.requireClient().putUserHome(revision, home));
  }

  async homeCover(): Promise<HomeImage | null> {
    const image = await this.requireClient().homeCover();
    return image ? { dataUrl: `data:${image.contentType};base64,${image.data}`, etag: image.etag } : null;
  }

  putHomeCover(upload: HomeCoverUpload): Promise<HomeResult<HomeView>> {
    return this.homeCall(() => this.requireClient().putHomeCover(upload));
  }

  deleteHomeCover(): Promise<HomeResult<HomeView>> {
    return this.homeCall(() => this.requireClient().deleteHomeCover());
  }

  serviceTile(slug: string): Promise<ServiceTileAnswer | null> {
    return this.requireClient().serviceTile(slug);
  }

  async serviceTileImage(slug: string): Promise<HomeImage | null> {
    const image = await this.requireClient().serviceTileImage(slug);
    return image ? { dataUrl: `data:${image.contentType};base64,${image.data}`, etag: image.etag } : null;
  }

  askCommand(sessionId: string, method: AskCommandMethod, params: { askId: string; outcome?: "accepted" | "abandoned" }): Promise<MutationResult> {
    if (!ASK_COMMAND_METHODS.includes(method)) throw new Error(`method not allowed: ${String(method)}`);
    if (typeof params?.askId !== "string" || !/^[A-Za-z0-9._:-]{1,120}$/.test(params.askId)) throw new Error("bad ask id");
    // Exactly the fields cutex accepts: its schema refuses anything else.
    const body: Record<string, unknown> = { askId: params.askId };
    if (method === "cutex/ask/close") {
      if (params.outcome !== "accepted" && params.outcome !== "abandoned") throw new Error("bad outcome");
      body.outcome = params.outcome;
    }
    return mutation(() => this.requireClient().cutex<unknown>(sessionId, method, body));
  }

  /** Which r289 owner-disposition routes and fields this host offers (all false on older hosts or when unreadable). */
  async ownerDispositionSupport(): Promise<OwnerDispositionSupport> {
    return ownerDispositionSupport(await this.capabilities().catch(() => null));
  }

  /**
   * One connection lifetime for an owner disposition (review 2026-11-17): the client is captured once, its own
   * capabilities decide the route, and the write goes to that same client. `live()` is false once the connection (or its
   * credential) was replaced; the caller then refuses with CONNECTION_CHANGED instead of sending an old connection's
   * decision to the new one. Unreadable capabilities on a live connection = an older host (today's paths).
   */
  private async dispositionScope(): Promise<{ client: CutexClient; support: OwnerDispositionSupport; live: () => boolean }> {
    const client = this.requireClient();
    const access = this.accessRevision;
    const live = () => this.client === client && this.accessRevision === access;
    const caps = await this.readCapabilities(client).catch(() => null);
    return { client, support: ownerDispositionSupport(live() ? caps : null), live };
  }

  /**
   * The owner closes / stops a delegation. New hosts (owner-ask-disposition-v1): `POST /v2/asks/{askId}/close`, which
   * names the ask and works for an archived or deleted target. Older hosts: `cutex/ask/stop|close` on `sessionId` (the
   * target's session) as before; 结束跟进 (followUpEnded) does not exist there and is refused without a request.
   */
  async askDispose(sessionId: string, askId: string, outcome: AskDisposeOutcome, actionId: string): Promise<AskDisposeResult> {
    if (typeof askId !== "string" || !/^[A-Za-z0-9._:-]{1,120}$/.test(askId)) throw new Error("bad ask id");
    if (!ASK_DISPOSE_OUTCOMES.includes(outcome)) throw new Error("bad outcome");
    if (typeof actionId !== "string" || !/^[A-Za-z0-9._:-]{1,160}$/.test(actionId)) throw new Error("bad action id");
    const scope = await this.dispositionScope();
    if (!scope.live()) return { ok: false, error: connectionChanged() };
    if (scope.support.askDisposition) {
      try {
        const r = await scope.client.closeAskAsOwner<{ ask?: unknown; stopping?: unknown }>(askId, { outcome, actionId });
        return { ok: true, route: "ask", ...(r?.ask !== undefined ? { ask: r.ask } : {}), ...(r?.stopping === true ? { stopping: true } : {}) };
      } catch (error) {
        const refusal = refusalOf(error);
        if (refusal) return { ok: false, error: refusal };
        throw error;
      }
    }
    if (outcome === "followUpEnded") return { ok: false, error: { code: OWNER_DISPOSITION_UNSUPPORTED, message: "this host cannot end follow-up of a delegation" } };
    if (typeof sessionId !== "string" || !sessionId || sessionId.length > 200) throw new Error("bad session id");
    // Exactly the fields the old session commands accept (as askCommand), on the same connection.
    const r = await mutation(() => scope.client.cutex<unknown>(sessionId, outcome === "stop" ? "cutex/ask/stop" : "cutex/ask/close", outcome === "stop" ? { askId } : { askId, outcome }));
    return r.ok ? { ok: true, route: "session" } : r;
  }

  // Local host only: on a remote host the renderer browses the host's folders (browseDirs).
  async pickFolder(defaultPath?: string): Promise<string | null> {
    if (this.remote) throw new Error("the active host is remote: use the in-app folder browser");
    const win = BrowserWindow.getFocusedWindow() ?? appWindows()[0];
    const options = { properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[], defaultPath: defaultPath || undefined };
    const r = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return r.canceled ? null : (r.filePaths[0] ?? null);
  }

  // Local host only (a remote path means nothing here). Reveal, never open: opening could run it.
  async revealPath(path: string) {
    if (this.remote) throw new Error("the active host is remote: its files are not on this machine");
    await localFileAction("local", path, "reveal", shell);
  }

  async openExternal(url: string) {
    if (!externalUrlAllowed(url)) throw new Error("only http(s) URLs that are not service proxy addresses can be opened externally");
    await shell.openExternal(url);
  }

  /**
   * 在系统浏览器打开 for a service tab (owner 2026-12-11): main looks the service up on this host and opens its own
   * loopback port with the tab's path, only when the service runs on this machine. Never the ticketed proxy URL.
   */
  async openServiceExternal(slug: string, path: string): Promise<void> {
    if (this.remote) throw new Error("service_remote: the service runs on another host");
    if (typeof slug !== "string" || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) throw new Error("bad service slug");
    const found = (await this.services()).services.find((s) => s.slug === slug);
    if (!found) throw new Error("service_not_found");
    const url = serviceDirectUrl(found.port, path);
    if (!url) throw new Error("service_no_port: the service has no direct port");
    await shell.openExternal(url);
  }

  profileSwitchGroups() { return sameServiceApi(this.requireClient()).profileSwitchGroups(); }
  changeProfileSwitchGroup(write: SwitchGroupWrite) { return sameServiceApi(this.requireClient()).changeProfileSwitchGroup(write); }
  sameServiceTargets(sessionId: string) { return sameServiceApi(this.requireClient()).sameServiceTargets(sessionId); }
  previewSameServiceSwitch(sessionId: string, targetProfileId: string, expectedRevision: number) {
    return sameServiceApi(this.requireClient()).previewSameServiceSwitch(sessionId, targetProfileId, expectedRevision);
  }
  submitSameServiceSwitch(sessionId: string, actionId: string, previewId: string) {
    return sameServiceApi(this.requireClient()).submitSameServiceSwitch(sessionId, actionId, previewId);
  }
  sameServiceReceipt(sessionId: string, actionId: string) { return sameServiceApi(this.requireClient()).sameServiceReceipt(sessionId, actionId); }

  async switchProfile(sessionId: string, profile: string, when: "now" | "afterTurn", expectedRevision: number) {
    return this.requireClient().cutex<{ status: "switched" | "scheduled"; from: string; to: string }>(sessionId, "cutex/session/profile/switch", { profile, when, expectedRevision });
  }

  async managedMcp() {
    try {
      return await this.requireClient().request<Awaited<ReturnType<DesktopApi["managedMcp"]>>>("GET", "/v2/codex/managed-mcp");
    } catch (error) {
      if (error instanceof CutexApiError && error.status === 404) return null;
      throw error;
    }
  }

  async compactThread(sessionId: string, threadId: string): Promise<void> {
    await this.requireClient().native(sessionId, "thread/compact/start", { threadId });
  }

  inputGet(sessionId: string, inputIds: readonly string[]) { return this.requireClient().inputGet(sessionId, inputIds); }
  inputList(sessionId: string, query: import("@cutex-desktop/protocol").InputListParams = {}) { return this.requireClient().inputList(sessionId, query); }
  private interruptIngressClient(requestId: string) {
    const caps = this.capabilitiesCache.peek();
    if (typeof requestId !== "string" || !requestId.trim() || requestId.length > 256 || !userAccessOf(caps).isOwner
      || !(caps?.featureList?.includes(OWNER_INGRESS_ALL) || caps?.features?.ownerIngressAllV1 === true))
      throw new Error("interrupt_ingress_unavailable");
    return this.requireClient();
  }
  inputInterruptSend(sessionId: string, params: import("@cutex-desktop/protocol").InputInterruptSendParams, requestId?: string) {
    return requestId === undefined ? this.requireClient().inputInterruptSend(sessionId, params)
      : this.interruptIngressClient(requestId).inputInterruptIngress(sessionId, params, requestId);
  }
  inputInterruptStatus(sessionId: string, requestId: string) {
    return this.interruptIngressClient(requestId).inputInterruptStatus(sessionId, requestId);
  }
  inputHold(sessionId: string, params: import("@cutex-desktop/protocol").InputHoldParams) { return this.requireClient().inputHold(sessionId, params); }
  inputSkipWait(sessionId: string, params: import("@cutex-desktop/protocol").InputSkipWaitParams) { return this.requireClient().inputSkipWait(sessionId, params); }
  inputRetry(sessionId: string, inputId: string, expectedRev: number) { return this.requireClient().inputRetry(sessionId, inputId, expectedRev); }
  queueMerge(sessionId: string, params: import("@cutex-desktop/protocol").UserInputQueueMergeParams) { return this.requireClient().queueMerge(sessionId, params); }
  inputDismiss(sessionId: string, inputId: string, expectedRev: number) { return this.requireClient().inputDismiss(sessionId, inputId, expectedRev); }
  inputDispose(sessionId: string, inputId: string) { return this.requireClient().inputDispose(sessionId, inputId); }
  inputLeaseRelease(sessionId: string, expectedLease: import("@cutex-desktop/protocol").InputLease) { return this.requireClient().inputLeaseRelease(sessionId, expectedLease); }

  queueList(sessionId: string) {
    const client = this.requireClient(), generation = this.gen;
    return withHostBusyRetry(() => client.queueList(sessionId), () => this.assertInputScope(client, generation),
      (error, attempt) => logSteerFailure("queueList", sessionId, error, attempt));
  }

  async queueUpdate(sessionId: string, queueId: string, expectedRevision: number, text: string): Promise<void> {
    await this.requireClient().queueUpdate(sessionId, queueId, expectedRevision, [{ type: "text", text, text_elements: [] }]);
  }

  async queueRemove(sessionId: string, queueId: string, expectedRevision: number): Promise<void> {
    await this.requireClient().queueRemove(sessionId, queueId, expectedRevision);
  }

  /**
   * admission-order: move an owner queued item before `before` (null = to the end). A refusal cutex
   * names (revision conflict, passing_not_allowed, item gone) becomes a `queue_move_refused:` message.
   */
  async queueMove(sessionId: string, queueId: string, expectedRevision: number, before: AdmissionRef | null): Promise<QueueMoveResult> {
    try {
      return await this.requireClient().queueMove(sessionId, queueId, expectedRevision, before);
    } catch (error) {
      const kind = error instanceof CutexApiError ? queueMoveErrorKind(error.code) : null;
      if (kind === null) throw error;
      throw new Error(queueMoveErrorMessage(kind));
    }
  }

  /** admission-owner-yield: waiting ride-alongs go before the owner's queued input once. */
  queueYield(sessionId: string): Promise<QueueYieldResult> {
    return this.requireClient().queueYield(sessionId);
  }

  /** queue-pause: clear a stopped queue's pause; cutex sends the next item once the thread is idle. */
  queueResume(sessionId: string) {
    return this.requireClient().queueResume(sessionId);
  }

  /** asks-pause-v2: the owner pauses / resumes delegation (委托) for this session. */
  asksPause(sessionId: string) {
    return this.requireClient().asksPause(sessionId);
  }

  asksResume(sessionId: string) {
    return this.requireClient().asksResume(sessionId);
  }

  /** agent-pause: the owner pauses / resumes the whole agent (session requests, Management root credential). */
  agentPause(sessionId: string) {
    return this.requireClient().cutex<AgentPauseResult>(sessionId, AGENT_PAUSE_METHOD);
  }

  agentResume(sessionId: string) {
    return this.requireClient().cutex<AgentPauseResult>(sessionId, AGENT_RESUME_METHOD);
  }

  /** queue-pause "停止": cutex pauses the queue first, then interrupts the active turn (no auto-send). */
  stopTurn(sessionId: string) {
    return this.requireClient().turnStop(sessionId);
  }

  /**
   * Queue item → steer. `steer` (the host has queue-steer): cutex's atomic `queue/steer` sends it into
   * the running turn (idle: starts it) and only then removes it; a refusal (delegation turn, runtime
   * without steering, turn changed, ...) leaves it queued and throws a `queue_steer_refused:` message.
   * Older cutex: CAS-remove it (fails if it changed, was flushed or removed meanwhile, so it is never
   * sent twice), then submit the stored input with `auto` under its own clientUserMessageId + origin
   * (cutex dedupes that id against the thread) — which cutex may queue again (an ask holds the
   * session, a Claude turn runs). `options.ifIdle` "fail": a steer that never starts a turn (a draft
   * with images queued first, then steered: r264 image-input-steering).
   */
  async queuePromote(sessionId: string, queueId: string, expectedRevision: number, steer = false, join?: import("@cutex-desktop/protocol").OwnerJoinDelegation, options: { ifIdle?: "fail" } = {}): Promise<QueuePromoteResult> {
    const joinDelegation = ownerJoinIntent(join);
    if (joinDelegation && !steer) throw new Error("queue_steer_refused:joinChanged");
    const client = this.requireClient();
    const generation = this.gen;
    if (steer) {
      try {
        const send = () => client.queueSteer(sessionId, queueId, expectedRevision, { ifIdle: joinDelegation || options.ifIdle === "fail" ? "fail" as const : "start" as const, ...(joinDelegation ? { joinDelegation } : {}) });
        const r = this.capabilitiesCache.peek()?.featureList?.some(feature => feature === "input-ledger-v1" || feature === "inputLedgerV1") ? await send() : await withSteerPreflightRetry(send, () => {
          this.assertInputScope(client, generation);
        }, (error, attempt) => logSteerFailure("queuePromote", sessionId, error, attempt));
        const imageDelivery = imageDeliveryOf(r);
        return { result: { ...(r.input ? { input: r.input } : {}), disposition: r.disposition, turnId: r.turnId, ...(imageDelivery ? { imageDelivery } : {}) }, clientUserMessageId: r.clientUserMessageId };
      } catch (error) {
        logSteerFailure("queuePromote", sessionId, error);
        const kind = error instanceof CutexApiError ? retryableHostBusy(error) ? "hostBusy" : retryableSteerPreflight(error) ? "runtimeNotReady" : queueSteerShownKind(queueSteerErrorKind(error.code, error.details), error.retryable) : null;
        if (kind === null) throw error;
        // A definite pre-send busy refusal names its wait: the renderer asks again quietly (shared/queueSteer queueSteerBusyWait).
        const detail = kind === "hostBusy" && retryableHostBusy(error) ? queueSteerBusyDetail(hostBusyRetryDelay(error, 0)) : steerErrorDetail(kind, error as CutexApiError);
        throw new Error(queueSteerErrorMessage(kind, detail));
      }
    }
    const { items } = await withHostBusyRetry(() => client.queueList(sessionId), () => this.assertInputScope(client, generation), (error, attempt) => logSteerFailure("queuePromote", sessionId, error, attempt));
    const item = items.find((x) => x.queueId === queueId && x.revision === expectedRevision);
    if (!item) throw new Error("queue item changed or already sent");
    await client.queueRemove(sessionId, queueId, expectedRevision);
    const result = await client.submitInput(sessionId, item.input, "auto", { clientUserMessageId: item.clientUserMessageId, origin: item.origin });
    return { result, clientUserMessageId: item.clientUserMessageId, input: item.input };
  }

  /**
   * 「全部合并插入」 (shared/queueMerge): merge the queued owner messages `requested` (queue order, at
   * the revisions the owner saw) into ONE input and steer it into the running turn. cutex has no
   * atomic merge, so the merged text always lives in a cutex queue item (never only here):
   *   1. queue/list: every requested item still at its revision (else nothing is touched: `changed`).
   *   2. queue/remove the 2nd..Nth merged items with their expected revisions (in order; a conflict
   *      stops there — the rest stay queued as they are).
   *   3. queue/update the 1st (the carrier) with the merged input of itself + the removed ones.
   *      Refused (sent / edited meanwhile): the removed ones go back as ONE queued item at the front.
   *   4. queue/steer the carrier (one clientUserMessageId: the carrier's); cutex removes it only once
   *      the native accepted it. Refused: it stays queued as one item, moved to the front (`kept`).
   *      Older cutex (no queue-steer): CAS-remove + submit `auto`; a failed submit is queued again.
   */
  async queueMergeInsert(sessionId: string, requested: { queueId: string; revision: number }[], steer = false, join?: import("@cutex-desktop/protocol").OwnerJoinDelegation): Promise<QueueMergeResult> {
    const joinDelegation = ownerJoinIntent(join);
    if (joinDelegation && !steer) throw new Error("queue_steer_refused:joinChanged");
    const client = this.requireClient();
    const generation = this.gen;
    const { items } = await withHostBusyRetry(() => client.queueList(sessionId), () => this.assertInputScope(client, generation), (error, attempt) => logSteerFailure("queueMergeInsert", sessionId, error, attempt)).catch(error => {
      logSteerFailure("queueMergeInsert", sessionId, error);
      if (retryableHostBusy(error)) throw new Error(queueSteerErrorMessage("hostBusy"));
      throw error;
    });
    const wanted = requested.map((r) => items.find((x) => x.queueId === r.queueId && x.revision === r.revision));
    if (wanted.some((x) => !x)) throw new Error(queueMergeErrorMessage("changed"));
    const plan = planQueueMerge(wanted as QueueItem[]);
    if (!plan) throw new Error(queueMergeErrorMessage(wanted.filter((x) => mergeableOwnerItem(x!)).length >= 2 ? "tooLarge" : "changed"));
    const [carrier, ...others] = plan.items as [QueueItem, ...QueueItem[]];
    const removed: QueueItem[] = [];
    for (const other of others) {
      if (await this.removeForMerge(sessionId, other)) removed.push(other);
      else break;
    }
    if (!removed.length) throw new Error(queueMergeErrorMessage("changed"));
    const merged = [carrier, ...removed];
    const input = mergeQueueInputs(merged.map((x) => x.input));
    const skipped = requested.map((r) => r.queueId).filter((id) => !merged.some((x) => x.queueId === id));
    let revision: number;
    try {
      const updated = (await client.queueUpdate(sessionId, carrier.queueId, carrier.revision, input)) as { revision?: unknown } | null;
      if (typeof updated?.revision !== "number") throw new Error("queue/update returned no revision");
      revision = updated.revision;
    } catch (error) {
      // Not in the carrier: the removed messages' text must not vanish — one item at the front.
      await this.requeueMergedFront(sessionId, mergeQueueInputs(removed.map((x) => x.input)), carrier.origin);
      throw new Error(queueMergeErrorMessage("kept", error instanceof Error ? error.message : String(error)));
    }
    const done = (result: QueueMergeResult["result"]): QueueMergeResult => ({ result, clientUserMessageId: carrier.clientUserMessageId, input, merged: merged.map((x) => x.queueId), skipped });
    if (steer) {
      try {
        const r = await withSteerPreflightRetry(() => client.queueSteer(sessionId, carrier.queueId, revision, { ifIdle: joinDelegation ? "fail" : "start", ...(joinDelegation ? { joinDelegation } : {}) }), () => {
          this.assertInputScope(client, generation);
        }, (error, attempt) => logSteerFailure("queueMergeInsert", sessionId, error, attempt));
        const imageDelivery = imageDeliveryOf(r);
        return done({ disposition: r.disposition, turnId: r.turnId, ...(imageDelivery ? { imageDelivery } : {}) });
      } catch (error) {
        this.assertInputScope(client, generation);
        logSteerFailure("queueMergeInsert", sessionId, error);
        const kind = error instanceof CutexApiError ? retryableHostBusy(error) ? "hostBusy" : retryableSteerPreflight(error) ? "runtimeNotReady" : queueSteerShownKind(queueSteerErrorKind(error.code, error.details), error.retryable) : null;
        // May have reached the native: never moved or re-sent from here.
        if (kind === "outcomeUnknown" || kind === "unrecognized" || kind === null) throw new Error(queueSteerErrorMessage("outcomeUnknown", kind ? steerErrorDetail(kind, error as CutexApiError) : error instanceof Error ? error.message : String(error)));
        await this.moveToFront(sessionId, carrier.queueId, () => this.assertInputScope(client, generation));
        const detail = kind ? queueSteerErrorMessage(kind, steerErrorDetail(kind, error as CutexApiError)) : error instanceof Error ? error.message : String(error);
        throw new Error(queueMergeErrorMessage("kept", detail));
      }
    }
    try {
      await client.queueRemove(sessionId, carrier.queueId, revision);
    } catch (error) {
      await this.moveToFront(sessionId, carrier.queueId);
      throw new Error(queueMergeErrorMessage("kept", error instanceof Error ? error.message : String(error)));
    }
    try {
      const result = await client.submitInput(sessionId, input, "auto", { clientUserMessageId: carrier.clientUserMessageId, origin: carrier.origin });
      return done(result);
    } catch (error) {
      await this.requeueMergedFront(sessionId, input, carrier.origin);
      throw new Error(queueMergeErrorMessage("kept", error instanceof Error ? error.message : String(error)));
    }
  }

  /** queue/remove at the expected revision for a merge; true = removed (an unknown outcome counts if it is gone). */
  private async removeForMerge(sessionId: string, item: QueueItem): Promise<boolean> {
    const client = this.requireClient();
    try {
      await client.queueRemove(sessionId, item.queueId, item.revision);
      return true;
    } catch (error) {
      // Changed / sent / removed by someone else: not ours to merge.
      if (error instanceof CutexApiError && ["revision_conflict", "queue_item_not_found", "queue_input_already_submitted"].includes(error.code)) return false;
      // Unknown outcome (transport): if it is gone now, this remove took it — merge its text.
      try {
        const { items } = await client.queueList(sessionId);
        return !items.some((x) => x.queueId === item.queueId);
      } catch {
        // Unreadable: count it as removed (a duplicate is better than a lost message).
        return true;
      }
    }
  }

  /** Queue `input` again as ONE item (new id) and put it at the front; best effort beyond the submit. */
  private async requeueMergedFront(sessionId: string, input: unknown[], origin: QueueItem["origin"]): Promise<void> {
    if (!input.length) return;
    const result = await this.requireClient().submitInput(sessionId, input, "queue", { clientUserMessageId: randomUUID(), origin });
    const queueId = (result as { queue?: { queueId?: string } | null }).queue?.queueId;
    if (queueId) await this.moveToFront(sessionId, queueId);
  }

  /** Best effort: move an owner queue item before the first admission item (cutex may refuse passing a delegation). */
  private async moveToFront(sessionId: string, queueId: string, checkCurrent: () => void = () => {}): Promise<void> {
    checkCurrent();
    try {
      const client = this.requireClient();
      const { admission } = await client.queueList(sessionId);
      checkCurrent();
      const first = admission?.items[0];
      if (!admission || !first || (first.kind === "owner" && first.id === queueId)) return;
      await client.queueMove(sessionId, queueId, admission.orderRevision ?? admission.revision, { kind: first.kind, id: first.id });
    } catch {
      checkCurrent();
      // stays where it is (still queued)
    }
  }

  async respond(sessionId: string, runtimeGeneration: number, requestId: string | number, reply: ServerRequestReply): Promise<void> {
    await this.requireClient().respondServerRequest(sessionId, runtimeGeneration, requestId, reply);
  }

  // ---------- composer slash commands ----------

  /** Native request that cutex may not forward yet: turn its 403 into a readable gap error. */
  private async nativeOrGap<R>(sessionId: string, method: string, params: unknown): Promise<R> {
    try {
      return await this.requireClient().native<R>(sessionId, method, params);
    } catch (e) {
      if (e instanceof CutexApiError && e.code === "native_method_denied") throw new Error(`${CORE_NAME} does not forward \`${method}\` yet (native request allowlist)`);
      throw e;
    }
  }

  async threadGoal(sessionId: string, threadId: string): Promise<ThreadGoal | null> {
    const r = await this.requireClient().native<ThreadGoalGetResponse>(sessionId, "thread/goal/get", { threadId });
    return r.goal ?? null;
  }

  async setThreadGoal(sessionId: string, threadId: string, patch: { objective?: string; status?: ThreadGoalStatus; tokenBudget?: number | null }): Promise<ThreadGoal> {
    const params: Record<string, unknown> = { threadId };
    if (patch.objective !== undefined) params.objective = patch.objective;
    if (patch.status !== undefined) params.status = patch.status;
    if (patch.tokenBudget !== undefined) params.tokenBudget = patch.tokenBudget;
    return (await this.requireClient().native<ThreadGoalSetResponse>(sessionId, "thread/goal/set", params)).goal;
  }

  async clearThreadGoal(sessionId: string, threadId: string): Promise<boolean> {
    return (await this.requireClient().native<ThreadGoalClearResponse>(sessionId, "thread/goal/clear", { threadId })).cleared;
  }

  async startReview(sessionId: string, threadId: string, target: ReviewTarget): Promise<{ turnId: string }> {
    const r = await this.requireClient().native<ReviewStartResponse>(sessionId, "review/start", { threadId, target, delivery: "inline" });
    return { turnId: r.turn.id };
  }

  async collaborationModes(sessionId: string): Promise<CollaborationModeMask[]> {
    return (await this.requireClient().native<CollaborationModeListResponse>(sessionId, "collaborationMode/list", {})).data;
  }

  async setMemoryMode(sessionId: string, threadId: string, mode: ThreadMemoryMode): Promise<void> {
    await this.requireClient().native(sessionId, "thread/memoryMode/set", { threadId, mode });
  }

  async resetMemory(sessionId: string): Promise<void> {
    await this.nativeOrGap(sessionId, "memory/reset", undefined);
  }

  async experimentalFeatures(sessionId: string, threadId: string | null): Promise<ExperimentalFeaturesView> {
    try {
      const r = await this.requireClient().native<ExperimentalFeatureListResponse>(sessionId, "experimentalFeature/list", { limit: 200, ...(threadId ? { threadId } : {}) });
      return {
        source: "native",
        features: r.data.map((f) => ({ name: f.name, displayName: f.displayName, description: f.description, stage: f.stage, enabled: f.enabled, defaultEnabled: f.defaultEnabled })),
      };
    } catch (e) {
      // cutex forwards neither experimentalFeature/* method yet: show what config.toml sets.
      if (!(e instanceof CutexApiError && (e.code === "native_method_denied" || e.code === "session_offline"))) throw e;
      const read = (await this.codexRequest("config/read", { includeLayers: false })) as ConfigReadResponse;
      const table = (read.config as Record<string, unknown>).features;
      const flags = table && typeof table === "object" ? Object.entries(table as Record<string, unknown>).filter(([, v]) => typeof v === "boolean") : [];
      return { source: "config", features: flags.map(([name, v]) => ({ name, displayName: null, description: null, stage: null, enabled: v as boolean, defaultEnabled: null })) };
    }
  }

  async setExperimentalFeature(name: string, enabled: boolean): Promise<void> {
    if (!/^[a-z0-9_]+$/i.test(name)) throw new Error("bad feature name");
    await this.codexRequest("config/value/write", { keyPath: `features.${name}`, value: enabled, mergeStrategy: "replace" });
  }

  // ---------- owner notify (capability owner-messages) ----------

  async ownerNotifications(query: { filter?: OwnerNotifyFilter; agentId?: string; limit?: number }): Promise<OwnerNotification[]> {
    const filter = query?.filter === "pending" || query?.filter === "alerting" || query?.filter === "all" ? query.filter : undefined;
    const agentId = typeof query?.agentId === "string" && query.agentId.length <= 200 ? query.agentId : undefined;
    const limit = typeof query?.limit === "number" && Number.isFinite(query.limit) ? Math.max(1, Math.min(500, Math.floor(query.limit))) : undefined;
    const { client, verify, paged } = await this.ownerPagesContext();
    if (paged) {
      return await collectOwnerPages(async (cursor, pageLimit) => {
        const page = await client.ownerNotificationsPage({ filter, agentId, limit: pageLimit, cursor });
        verify();
        return page ? { items: page.notifications.map(asRecord).filter((n): n is OwnerNotification => n !== null), nextCursor: page.nextCursor } : null;
      }, limit ?? 100) ?? [];
    }
    try {
      const r = await client.request<OwnerNotificationList>("GET", "/v2/owner-notifications", { query: { filter, agentId, limit } });
      verify();
      return (Array.isArray(r?.notifications) ? r.notifications : []).map(asRecord).filter((n): n is OwnerNotification => n !== null);
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405) && !error.code.startsWith("notification")) return [];
      throw error;
    }
  }

  async ownerNotificationsPage(query: { filter?: OwnerNotifyFilter; agentId?: string; limit?: number; cursor?: string }): Promise<OwnerNotificationList> {
    const { client, verify, paged } = await this.ownerPagesContext();
    const request = ownerPageQuery(query);
    if (!paged) {
      if (request.cursor) throw new Error("owner-store pages unavailable");
      return { notifications: await this.ownerNotifications(query) };
    }
    const filter = query?.filter === "pending" || query?.filter === "alerting" || query?.filter === "all" ? query.filter : undefined;
    const agentId = typeof query?.agentId === "string" && query.agentId.length <= 200 ? query.agentId : undefined;
    const page = await client.ownerNotificationsPage({ ...request, filter, agentId });
    verify();
    return { notifications: (page?.notifications ?? []).map(asRecord).filter((n): n is OwnerNotification => n !== null), ...(page?.nextCursor ? { nextCursor: page.nextCursor } : {}) };
  }

  async ownerNotifyAction(agentId: string, action: OwnerNotifyAction, notificationId: string, text?: string): Promise<OwnerNotifyResult> {
    if (typeof agentId !== "string" || !agentId || agentId.length > 200) throw new Error("bad agent id");
    if (!isNotificationId(notificationId)) throw new Error("bad notification id");
    const method = action === "ack" ? "cutex/ownerNotify/ack" : action === "reply" ? "cutex/ownerNotify/reply" : action === "dismiss" ? "cutex/ownerNotify/dismiss" : action === "delete" ? "cutex/ownerNotify/delete" : null;
    if (!method) throw new Error("bad owner notify action");
    const params: Record<string, unknown> = { notificationId };
    if (action === "reply") {
      if (typeof text !== "string" || !text.trim() || text.length > OWNER_REPLY_MAX) throw new Error("bad reply text");
      params.text = text;
    }
    // owner-notify-direct-v1: ack / dismiss / delete name the notice itself, so an archived agent's notice closes too.
    // 回复 still goes to the agent's session (it is a message to the agent).
    const scope = await this.dispositionScope();
    if (!scope.live()) return { ok: false, error: connectionChanged() };
    const direct = action !== "reply" && scope.support.ownerNotifyDirect;
    try {
      const r = direct
        ? await scope.client.ownerNotificationAction<{ notification?: unknown }>(notificationId, action as "ack" | "dismiss" | "delete")
        : await scope.client.cutex<{ notification?: unknown }>(agentId, method, params);
      const notification = asRecord(r?.notification);
      if (!notification) throw new Error(`${method} returned no notification`);
      return { ok: true, notification };
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal) return { ok: false, error: refusal };
      throw error;
    }
  }

  async safetyCheckDecide(agentId: string, blockId: string, decision: SafetyCheckDecision, notificationId: string): Promise<SafetyCheckResult> {
    if (typeof agentId !== "string" || !agentId || agentId.length > 200) throw new Error("bad agent id");
    if (!isNotificationId(blockId)) throw new Error("bad block id");
    if (!isNotificationId(notificationId)) throw new Error("bad notification id");
    const method = decision === "grant" ? SAFETY_CHECK_GRANT : decision === "dismiss" ? SAFETY_CHECK_DISMISS : null;
    if (!method) throw new Error("bad safety check decision");
    // owner-notify-direct-v1: 不批准 (dismiss) works for an archived / deleted agent with no runtime IO; the route names
    // the notice (`/v2/owner-notifications/{notificationId}/safety-dismiss`), whose id cutex makes apart from the
    // runtime's blockId. The session methods name the block. 批准一次 (grant) still goes to the agent's session.
    const scope = await this.dispositionScope();
    if (!scope.live()) return { ok: false, error: connectionChanged() };
    const direct = decision === "dismiss" && scope.support.ownerNotifyDirect;
    try {
      type Failure = { code?: unknown; message?: unknown } | null;
      type Decided = { notification?: unknown; noticeError?: Failure; submitError?: Failure; notice?: { inputId?: unknown; messageId?: unknown } };
      const r = direct
        ? await scope.client.ownerNotificationAction<Decided>(notificationId, "safety-dismiss")
        : await scope.client.cutex<Decided>(agentId, method, { blockId });
      const notification = asRecord(r?.notification);
      if (!notification) throw new Error(`${method} returned no notification`);
      // Granted, but the agent was not told it may retry: r289+ `noticeError`, older cutex `submitError`.
      const failure = (f: Failure | undefined) => (f && typeof f.code === "string" ? { code: f.code, message: typeof f.message === "string" ? f.message : "" } : null);
      const noticeError = failure(r?.noticeError) ?? failure(r?.submitError);
      const n = r?.notice;
      const notice = n && typeof n.inputId === "string" && typeof n.messageId === "string" ? { notice: { inputId: n.inputId, messageId: n.messageId } } : {};
      return { ok: true, notification, noticeError, ...notice };
    } catch (error) {
      const refusal = refusalOf(error);
      if (!refusal) throw error;
      // safety_block_closed carries the notice as the runtime has it (decided elsewhere meanwhile).
      const notification = error instanceof CutexApiError ? asRecord((error.details as { notification?: unknown } | null | undefined)?.notification) : null;
      return { ok: false, error: refusal, ...(notification ? { notification } : {}) };
    }
  }

  patchOwnerNotify(patch: OwnerNotifySettingsPatch): Promise<GlobalSettings> {
    return this.requireClient().request<GlobalSettings>("PATCH", "/v2/settings", { body: { ownerNotify: sanitizeOwnerNotifyPatch(patch) } });
  }

  /** cutex owner-notify-agent-allowlist: one agent's 可以通知你 and delivery override. */
  ownerNotifyAgent(cutexSessionId: string): Promise<OwnerNotifyAgentView> {
    if (!validAgentId(cutexSessionId)) throw new Error("bad agent id");
    return this.requireClient().request<OwnerNotifyAgentView>("GET", `/v2/settings/owner-notify/agents/${encodeURIComponent(cutexSessionId)}`);
  }

  /** Never retried: the write is fenced by the revision the owner saw. */
  patchOwnerNotifyAgent(cutexSessionId: string, patch: OwnerNotifyAgentPatch): Promise<OwnerNotifyAgentView> {
    if (!validAgentId(cutexSessionId)) throw new Error("bad agent id");
    return this.requireClient().request<OwnerNotifyAgentView>("PATCH", `/v2/settings/owner-notify/agents/${encodeURIComponent(cutexSessionId)}`, { body: sanitizeOwnerNotifyAgentPatch(patch), retryable: false });
  }

  // ---------- notification levels (capability notification-levels) ----------

  async notificationLevels(): Promise<NotificationLevelsView | null> {
    try {
      return asLevelsView(await this.requireClient().request<unknown>("GET", "/v2/notification-levels"));
    } catch (error) {
      if (error instanceof CutexApiError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  async patchNotificationLevels(patch: NotificationLevelsPatch): Promise<NotificationLevelsView> {
    const view = asLevelsView(await this.requireClient().request<unknown>("PATCH", "/v2/notification-levels", { body: sanitizeLevelsPatch(patch) }));
    if (!view) throw new Error("PATCH /v2/notification-levels returned no view");
    return view;
  }

  async evaluateNotification(request: NotificationEvaluateRequest): Promise<NotificationDecision> {
    const decision = asDecision(await this.requireClient().request<unknown>("POST", "/v2/notification-levels/evaluate", { body: sanitizeEvaluate(request) }));
    if (!decision) throw new Error("POST /v2/notification-levels/evaluate returned no decision");
    return decision;
  }

  // Export always goes to this machine's disk (also when the active host is remote).
  async saveMarkdown(defaultName: string, content: string): Promise<string | null> {
    const win = BrowserWindow.getFocusedWindow() ?? appWindows()[0];
    const defaultPath = downloadFilename(defaultName || "conversation", { extension: "md", maxLength: 120 });
    const options = { defaultPath, filters: downloadFilters(defaultPath, "Markdown") };
    const r = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (r.canceled || !r.filePath) return null;
    await writeFile(r.filePath, content, "utf8");
    return r.filePath;
  }
}
