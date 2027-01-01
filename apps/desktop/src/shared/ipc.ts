import type { ApprovalKind, ApprovalRule, ApprovalRuleDraft, PersonalAssistantsApi } from "@cutex-desktop/cutex-client";
import type { PaContactsApi } from "./paContacts";
import type { UninstallBridge } from "./uninstall";
import type { ProfileIsolationView } from "./profileIsolation";
import type { PaProjectCreationSelection } from "@cutex-desktop/cutex-client/personalAssistants";
import type { SessionForkRequest, SessionForkResult, SessionForkPreview, SessionForkPreviewRequest } from "./sessionFork";
import type { AgentMcpResult, ProjectMcpResult } from "./sessionMcp";
import type { FilesRevertRequest, FilesRevertResult } from "./filesRevert";
import type { ApprovalPage, OwnerStorePageQuery } from "./notificationPaging";
import type { ServiceNotificationOpen } from "./serviceNotifications";
import type { NotifySettingsShellTarget } from "./ownerAlert";
// IPC contract between Electron main and the renderer. The renderer never sees the cutex token
// and never talks to the daemon directly; everything goes through these calls.
import type { AgentPauseResult } from "./agentPause";
import type { IncomingReviewApi } from "./incomingReview";
import type { InboundMailInput, InboundMailStatus, MarkExternalInput, NciHelper, NciVerificationInput, NciVerificationStatus } from "./remoteJobs";
import type { AppLocale } from "./locales";
import type { CredentialSourcePatch, InterfaceBaseUrls, ProfileVariantFields, ProviderInterface, RuntimeCompatibility, VariantAddRequest, VariantDefaults, VariantResult } from "./profileVariants";
import type { HostProxyPatch, HostProxyView, ProfileProxyPatch, ProfileProxyView, UpdateProxyPref, UpdateProxyRequest } from "./proxy";
import type {
  AdmissionRef,
  EventEnvelope,
  HostClaudeRuntime,
  HostSessionRow,
  ProjectsResponse,
  QueueItem,
  QueueListResult,
  QueueMoveResult,
  QueueYieldResult,
  QueueResumeResult,
  AsksPauseResult,
  TurnStopResult,
  SessionBootstrap,
  SessionHistory,
  SessionResource,
  SubmitStrategy,
  UserInputSubmitResult,
  OwnerJoinDelegation,
  OwnerNotification,
  OwnerNotificationList,
  OwnerNotifyFilter,
  OwnerNotifySettings,
  OwnerNotifySettingsPatch,
  GuidesPreferences,
} from "@cutex-desktop/protocol";
import type { OperatorActionRequest, OperatorActionReceipt, OperatorProjectWorkspace, CutexBuild, ProfileImageKind } from "@cutex-desktop/cutex-client";
import type { ThreadMemoryMode } from "@cutex-desktop/protocol/codex";
import type { ProjectIcon } from "@cutex-desktop/protocol";

/** Body of a project presentation update (cutex project-presentation; `icon` needs `project-icon`). */
export interface ProjectPresentationUpdate {
  display_name: string;
  badge_label: string;
  color: string;
  icon?: ProjectIcon | null;
}
import type { CollaborationModeMask, ReviewTarget, ThreadGoal, ThreadGoalStatus } from "@cutex-desktop/protocol/codex/v2";
import type { AddSshHostRequest, DirBrowse, HostAppearancePatch, HostGroupDraft, HostResult, HostsState, HostStartOn, HostTestResult, SshHostPatch, ViewScope } from "./hosts";
import type { LaunchOverrides, NewThreadDefaults, NewThreadDefaultsPatch } from "./launch";
import type { DeviceOff, NotificationDecision, NotificationEvaluateRequest, NotificationLevelsPatch, NotificationLevelsView } from "./notificationLevels";
import type { RuntimePrunePlan, RuntimePruneResult, RuntimesWire } from "./runtimes";
import type { UpdateUnsupportedCode } from "./update";
import type { Note, NoteCreate, NotesQuery, NotesResult, NoteUpdate } from "./notes";
import type { SideChat, SideMessageInput, SideOpenInput, SideOpenResult, SideReply } from "./sideChat";
import type { CcSwitchImportItem, CcSwitchImportList, CcSwitchImportResult } from "./ccSwitchImport";
import type { CreateAbandonResult, EffortFallback } from "./createAbandon";
import type { ResetConsumeResult, ResetCreditsView } from "./resetCredits";
import type { ResetSchedulePolicy, ResetScheduleView } from "./resetCreditSchedule";
import type { ClaudeAccountCreate, ClaudeAccountList, ClaudeAccountRemoveResult, ClaudeAccountResult, ProfileQuotaDetail } from "./claudeAccounts";
import type { KimiAccountList, KimiAccountRemoveResult, KimiAccountResult, KimiLoginResult, KimiRegion } from "./kimiAccounts";
import type { AlarmCancelResult, AlarmList } from "./alarms";
import type { OwnerPinAnswerRequest, OwnerPinChange, OwnerPinList, OwnerPinUpdateResult } from "./ownerPins";
import type { SkillArchiveList, SkillArchiveResult } from "./skillsArchive";
import type { RuntimeSkillsAnswer, SkillCopyAnswer, SkillCopyPreviewAnswer, SkillCopyRequest, SkillCopySelection, SkillRuntime } from "./runtimeSkills";
import type { QuotaAttribution, QuotaHistory } from "./quotaAttribution";
import type { UsageSourceCreate, UsageSourceDeleteResult, UsageSourcePatch, UsageSourceResult, UsageSourcesView } from "./usageSources";
import type { WorkflowRunAction, WorkflowRunList, WorkflowRunView } from "./workflows";
import type { ExternalRequest, ExternalResponse } from "./externalSubagent";
import type { RestoreCandidates } from "./runtimeRestore";
import type { HostServiceInfo, UpgradeApplyRequest, UpgradeResult, UpgradeRollbackRequest, UpgradeRollbackResult, UpgradeRun, UpgradeSettings, UpgradeSettingsPatch, UpgradeStaging, UpgradeStatus } from "./backendUpgrade";
import type { ComponentAction, ComponentResult, ComponentsList } from "./components";
import type { QuotaContinueResult, QuotaContinueView, QuotaDefaults, QuotaDefaultsResult, QuotaSetting } from "./quotaContinue";
import type { QuotaGuardChange, QuotaGuardResult, QuotaGuardView } from "./quotaGuard";
import type { QueueMergeResult } from "./queueMerge";
import type { ClaudeRepinResult, ClaudeRuntimeView } from "./claudeRepin";
import type { AcpRepinResult, AcpRuntimeView } from "./acpRepin";
import type { HomeResult } from "./home";
import type { CapabilitiesUser, PeerBindingResult, SelfProfile, SelfProfilePatch, TokenBindingResult, UserCreate, UserPatch, UsersList, UsersResult, UsersSettings, UserWriteResult } from "./users";
import type { OwnHostApplied, OwnHostSource, PeerAgents, PeerUsage, PeerUsagePage, PeerUsageQuery, PeerAuditEntry, PeerInvite, PeerList, PeerPatch, PeerResult, PeersSettings, PeersSettingsPatch, PeerView } from "./peers";
import type { ArtifactLimitValues } from "./artifactStore";
import type { ArtifactContent, ArtifactDeleteResult, ArtifactDetail, ArtifactDiff, ArtifactNotifyReadersResult, ArtifactReadersPage, ArtifactList, ArtifactListQuery, ArtifactPatch, ArtifactPatchResult, ArtifactPublishRequest, ArtifactPublishResult, ArtifactResolveItem, ArtifactUsage } from "./artifactStore";

export type { AddSshHostRequest, DirBrowse, HostAppearancePatch, HostConnView, HostGroup, HostGroupDraft, HostOwner, HostPlatform, HostResult, HostsState, HostStartOn, HostTestResult, HostView, SshConnectAs, SshConnectAsRequest, SshErrorView, SshHostPatch, TunnelView, ViewScope } from "./hosts";

export type { ApprovalPolicy, LaunchOverrides, LaunchPermissions, NewThreadDefaults, NewThreadDefaultsPatch, SandboxMode, ThreadKind } from "./launch";

import type {
  QuotaGauge, QuotaReaderConfig, QuotaConfigView, ProfileAccountLink, ProfileAppearanceRevisions,
  ProfileConfig, ModelContextSupport, ProfileModelsView, CatalogModelPatch, ModelOption,
} from "./ipcProfiles";
export type {
  QuotaGauge, QuotaReaderConfig, QuotaReaderName, QuotaConfigView, ProfileAccountLink,
  ProfileAppearanceRevisions, ReasoningSummaryMode, WebSearchMode, ProfileConfig, ContextSource,
  ContextEffective, ContextValues, ContextSettingsLayers, ModelContextSupport, CatalogModel, ModelsSource,
  UnavailableModel, ProfileModelsView, CatalogModelPatch, ModelOption,
} from "./ipcProfiles";

import type { ImageBusyBehavior, QueuePromoteResult, SubmitOptions, PickedImage } from "./ipcInput";
export type {
  ImageBusyBehavior, ImageDelivery, ExtraInput, QueuePromoteResult, SubmitOptions, PickedImage,
} from "./ipcInput";

import type {
  ServiceView, ServicePatch, ServiceRegisterRequest, ServicesList, ServicesSettings,
  ServicesSettingsPatch,
} from "./ipcServices";
export type {
  ServiceIdlePreset, ServiceView, ServicePatch, ServiceRegisterRequest, ServicesList,
  ServiceReclaimReason, ServiceTombstone, AgentPersistentApproval, ServicesSettings,
  ServicesSettingsPatch,
} from "./ipcServices";

import type { AskSummary, AskFilter, AskIdLookup, AskDetail, AskAnswerPage } from "./ipcDelegations";
export type {
  AskExecution, AskHold, AskReview, AskClosed, AskInterruptReason, AskRequester, AskRemote, AskLateAnswer,
  AskAttemptView, AskAwaitView, AskJobView, AskSummary, ContinuationWait, AskFilter, AskIdLookupHit,
  AskIdLookup, AskDetail, AskQuestion, AskAnswerPage,
} from "./ipcDelegations";

import type {
  JobStream, JobListPage, JobListParams, JobServiceCapabilities, JobOutputPage, JobResult,
} from "./ipcJobs";
export type {
  JobState, JobStream, JobStreamSummary, JobRow, JobListPage, JobListParams, JobServiceCapabilities,
  JobOutputPage, JobResult,
} from "./ipcJobs";

export type LocalDaemonSetup = "notInstalled" | "notRunning";
export type DaemonState =
  | { kind: "connecting"; baseUrl: string }
  /** `platform`: cutex `/v2/host.platform` (absent in older fixtures). */
  | { kind: "connected"; baseUrl: string; hostId: string; platform?: string; arch?: string; instanceId?: string }
  /** `setup` (this machine only): no cutex config / token here = cutex is not installed yet (first
   *  run), else installed but its management service is not running. Absent for remote hosts. */
  | { kind: "unreachable"; baseUrl: string; message: string; setup?: LocalDaemonSetup }
  | { kind: "error"; baseUrl: string; message: string; /** HTTP status of the failing cutex reply (401 = token rejected). */ status?: number };

export interface SidebarSnapshot {
  /** Canonical per-project Operator IDs; absent when this host lacks the projection. */
  projectOperators?: Record<string, string[]>;
  operatorRestartRequired?: string[];
  active: SessionResource[];
  retired: SessionResource[];
  /** null when the projects route is unavailable (e.g. non-root token). */
  projects: ProjectsResponse | null;
  /** cutexSessionId → host-session row (project membership + appearance), from /v2/host/sessions. */
  hostRows: Record<string, HostSessionRow>;
  /** The host's Claude runtime for new sessions (`GET /v2/sessions` `claudeRuntime`); absent on older cutex. */
  claudeRuntime?: HostClaudeRuntime;
  /**
   * The list leaves agents out (archives pending, unreadable rows, or hidden agents refused): nothing may be judged
   * deleted by it (storage audit 2026-10-23: stored Shelves were pruned against such a list).
   */
  partial?: true;
  /** On a partial live snapshot, only the archives are incomplete. A cached list or peek never proves absence. */
  activeComplete?: true;
  /**
   * The archived agents are not read yet (`retired` is empty, `partial` is set): they are read on demand
   * (`sidebarLoadArchived`). `count` comes from the catalog's ID pages; null on older cutex.
   */
  archivedPending?: { count: number | null };
  /** A peek during the host's first read (`sidebarPeek`): active agents read so far of all. */
  loading?: { loaded: number; total: number };
  /** Renderer only: the host's list kept from an earlier run (lib/sidebarCache), shown until its own list is read. */
  cached?: true;
}

export interface CapabilitiesView {
  /** r260 non-durable text opt-in (normalized into featureList by main). */
  features?: { profileLoginHints?: boolean; profileKeyCheckV2?: boolean; sameServiceProfileSwitchV1?: boolean; profileAccountCleanup?: boolean; runtimePruneV1?: boolean; liveTextDeltas?: boolean; ownerAdmissionHeldV1?: boolean; ownerIngressV1?: boolean; ownerIngressAllV1?: boolean; ownerAdmissionStateV1?: boolean; ownerAdmissionBusyV1?: boolean; formalAgentNameRenameV1?: boolean; quickChatPromoteV1?: boolean; baiduPan?: boolean; workModesV1?: boolean; servicesWorkersV1?: boolean; profileAvatarStyleTheme32?: boolean; profileModelVisibility?: boolean; sessionAvatarPictures?: boolean; projectIconPictures?: boolean; peerAgentAvatarPictures?: boolean; paParityV1?: boolean };
  /** r258 native event media references (also advertised in featureList). */
  eventMediaBlobs?: boolean;
  /** Build identity (cutex r224+; absent on older cutex). */
  cutexBuild?: CutexBuild;
  hostId: string;
  featureList: string[];
  continuationWakeKinds?: string[];
  continuationChildKinds?: string[];
  /** cutex `users`: who this connection is (absent on older cutex = the owner; shared/users.ts userAccessOf). */
  user?: CapabilitiesUser | null;
}

/** `source` (cutex usage-external-sources): cutex itself or an extra usage source (shared/usageSources.ts). */
export type UsageDimension = "day" | "profile" | "model" | "agent" | "project" | "source";
/** `?source=` of GET /v2/usage (usage-external-sources): cutex rows only, every extra source, or one source id. */
export type UsageSourceFilter = "cutex" | "external" | (string & {});

export interface UsageAmounts {
  turns: number;
  requests: number;
  input: number;
  cachedInput: number;
  cacheWriteInput: number;
  output: number;
  reasoningOutput: number;
  total: number;
  estimatedCost?: number;
  unpricedTokens?: number;
  /** cutex `usage-model-map`: the models this row's samples were priced as (price table 「按另一个模型计价」). */
  pricedAs?: string[];
  apiEquivalentUsd?: number;
  /** cutex `usage-turn-shape`: the largest input of one model request in this row (the context one step carried). */
  maxRequestInput?: number;
  /** cutex usage-pricing: the priced part in its own non-USD currency (rate: units per 1 USD); rows only, when one currency. */
  originalCost?: { currency: string; amount: number; rate: number; rateDate?: string | null; rateSource?: string | null } | null;
}

/** `GET /v2/usage` (cutex usage ledger; local calendar days, inclusive). */
export interface UsageReport {
  from: string;
  to: string;
  groupBy: UsageDimension[];
  totals: UsageAmounts;
  /** cutex r218 (id-based ledger): rows with a profile carry `profileId` / `profileState`; `profile` is
   *  the current name, or the last known one for a deleted profile. */
  rows: ({
    key: { day?: string; profile?: string | null; profileId?: string | null; profileState?: "current" | "deleted"; model?: string | null; agent?: string; agentName?: string; project?: string | null; projectName?: string | null; source?: string; sourceLabel?: string | null; sourceKind?: string; sourceBilling?: string | null };
    profileState?: "current" | "deleted";
  } & UsageAmounts)[];
  currency?: string;
  recordingSince: string | null;
  warnings: string[];
  /** cutex `usage-price-catalog`: models used in the range that no source could price. */
  unpricedModels?: { provider: string | null; /** null: rows that recorded no model. */ model: string | null; requests: number; tokens: number; /** `usage-model-map`: mapped to this model, which has no price either. */ pricedAs?: string }[];
  /** cutex `usage-price-catalog` / `usage-currency`: where prices came from (docs/usage-pricing.md in cutex). */
  pricing?: {
    priceSource: string;
    displayCurrency: string;
    exchangeRates: Record<string, number>;
    catalog: { source: string; url: string; fetchedAt: string | null; checkedAt: string | null; lastError: string | null; modelCount: number } | null;
  };
}

export interface UsagePrices {
  currency: string;
  /** Per 1M tokens. `cacheWriteInput` / `currency` / `aliases`: cutex `usage-price-catalog` / `usage-currency`
   *  (not edited here; kept as they are when a row is saved). */
  models: Record<string, { input: number; cachedInput?: number; cacheWriteInput?: number; output: number; currency?: string; aliases?: string[] }>;
  /** cutex `usage-model-map`: price model `from` as model `to` (`{from: to}`; one hop, keys ignore case).
   *  Omitted in a PUT = cutex keeps its stored map. */
  modelMap?: Record<string, string>;
}

/** Workspace root: a project's `workspace_root`, or a session's cwd. */
export interface WorkspaceScope {
  kind: "project" | "session";
  id: string;
}

export interface FsEntry {
  name: string;
  path: string;
  kind: "file" | "dir" | "symlink";
  targetKind: "file" | "dir" | null;
  size: number | null;
  modifiedAt: string;
  ignored: boolean;
}

export interface FsDir {
  root: string;
  path: string;
  entries: FsEntry[];
}

export interface FsFile {
  /** fs-file-window: byte position and revision echoed for an explicit offset. */
  offset?: number;
  revision?: string;
  path: string;
  size: number;
  modifiedAt: string;
  encoding: "utf8" | "base64";
  content: string;
  truncated: boolean;
  mime: string;
}

export interface GitFileStatus {
  path: string;
  origPath: string | null;
  status: "modified" | "added" | "deleted" | "renamed" | "copied" | "typechange" | "conflicted" | "untracked";
  staged: boolean;
  added: number | null;
  deleted: number | null;
}

export interface GitStatus {
  isRepo: boolean;
  branch: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
  head: { sha: string; subject: string } | null;
  files: GitFileStatus[];
  /** Files changed while cutex scanned (newer cutex; absent on older hosts): shown, and read once more soon. */
  possiblyStale?: boolean;
}

/** `GET /v2/profiles` item. */
/** `ProfileVariantFields`: cutex profile-runtime-variants (shared/profileVariants.ts); absent on older hosts. */
export interface ProfileItem extends ProfileVariantFields {
  id: string;
  name: string;
  /** Owner/full-only account identity. Absent on older hosts or when unavailable. */
  link?: ProfileAccountLink;
  accountLinkState?: "auto" | "disabled" | "manual";
  /** Per-field appearance revisions, including deletion tombstones. */
  appearanceRevisions?: ProfileAppearanceRevisions;
  cliKind: string;
  options?: { dsh?: DshProfileOptions };
  /** cutex `profile-proxy` (shared/proxy.ts): the Profile's own proxy and what it resolves to. */
  proxy?: ProfileProxyView;
  source: string | null;
  provider: string | null;
  model: string | null;
  modelProvider: string | null;
  baseUrl: string | null;
  modelReasoningEffort: string | null;
  modelContextWindow: number | null;
  modelAutoCompactTokenLimit: number | null;
  /** cutex profile-model-context-v1 (docs/model-context-contract.md): auto-compact as a share of the window (1–100). */
  modelAutoCompactPercent?: number | null;
  /** profile-model-context-v1: this Profile finished the one-shot migration (per-model values win over the Profile's). */
  modelContextSettingsV1?: boolean;
  /** profile-model-context-v1: whether the unified context settings apply to this Profile, else a reason code. */
  modelContextSettingsSupport?: ModelContextSupport;
  authPresent: boolean;
  authKind: "chatgpt" | "apiKey" | "claude" | "none";
  /** cutex `profile-plan-label`: ChatGPT profiles show the signed-in account's plan, else the stored label. */
  planLabel: string | null;
  /** Explicit owner label for cross-host sync. Absent on older hosts. */
  planLabelManual?: string | null;
  /** Where `planLabel` came from ("account" = the ChatGPT login). Absent on older cutex. */
  planLabelSource?: "account" | "manual" | null;
  isDefault: boolean;
  /** `providerCategory` = set by hand (null = inferred); `effectiveProviderCategory` = what counts
   *  (cutex profile-provider-category-v2: kimi / glm / zai / claude / deepseek / codex / other). */
  appearance: {
    color: string | null;
    effectiveColor: string | null;
    providerCategory: string | null;
    effectiveProviderCategory?: string | null;
    /** cutex `profile-avatar`: the owner's 头像主题 (theme ids, never empty); null = by model family. Absent on older cutex. */
    avatarThemes?: string[] | null;
    /** profile-avatar-style: full style; null explicitly follows the desktop default. */
    avatarStyle?: import("@cutex-desktop/protocol").AvatarStyle | null;
    /** cutex `profile-avatar`: the custom intro greeting; null = the provider pool. Absent on older cutex. */
    introGreeting?: string | null;
  };
  /** cutex `profile-avatar`: ETag of `GET /v2/profiles/{id}/avatar` (null = no picture). Absent on older cutex. */
  avatarEtag?: string | null;
  /** cutex `profile-avatar`: ETag of `GET /v2/profiles/{id}/intro-portrait` (null = none). Absent on older cutex. */
  introPortraitEtag?: string | null;
  quotaEnabled: boolean;
  allowSessionSwitch: boolean;
  lastUsedAt: string | null;
  /**
   * cutex `profile-switch-family`: profiles of one family can replace each other mid-session
   * (cutex refuses others with `provider_family_mismatch`). Absent on older cutex.
   */
  providerFamily?: string | null;
  providerFamilyLabel?: string | null;
  /** cutex `profile-native-subagents`: effective (null for Claude profiles). Absent on older cutex. */
  nativeSubagents?: boolean | null;
  /** cutex `profile-agent-approval`: agents launching agents on this profile wait for an owner approval. */
  agentUseRequiresApproval?: boolean;
  /** cutex browser module: this Profile offers the browser_* tools to its sessions. */
  browserTools?: boolean;
  /** cutex `profile-auto-pick` (design 041): 「参与自动选择」 — `auto:<providerFamily>` may pick this profile. Default off; absent on older cutex. */
  autoPick?: boolean;
  /**
   * cutex `profile-generic-switches` (Codex profiles; `detail.editable.privateChatgptAuthFile`): explicit
   * agent launches use the host's private native ChatGPT `auth.json` with the profile's own model /
   * effort. null on Claude profiles; absent on older cutex.
   */
  privateChatgptAuthFile?: boolean | null;
  /**
   * cutex `profile-tool-schema-compat` (Codex profiles; `detail.editable.toolSchemaCompat`): `strict` lowers
   * tool-parameter schemas for providers with strict function declarations (single-typed enums, no
   * nullable enums). null / absent = off.
   */
  toolSchemaCompat?: "off" | "strict" | null;
  /**
   * cutex `profile-image-history-trim` (Codex profiles; `detail.editable.imageHistoryTrim`): keep only the
   * newest `keep` generated images in the model request once history holds more than `maxInline`; older
   * ones become a note with the saved file path. null = off; absent on older cutex.
   */
  imageHistoryTrim?: import("./imageHistoryTrim").ImageHistoryTrim | null;
  /** cutex `delegation-tools`: effective — agents may wait for delegation results inside the turn
   *  (`delegation_wait`). Absent on older cutex. */
  delegationWait?: boolean;
  /**
   * cutex `profile-search-tool` (Codex API-key profiles; `detail.editable.searchTool`): agents get the
   * cutex `web_search` tool — a separate search-only request to this profile's provider / model. Owner
   * switch, default off. Absent on older cutex.
   */
  searchTool?: boolean;
  /**
   * cutex `claude-accounts`: the Claude account (`GET /v2/claude/accounts`) new agents of a Claude
   * profile run on — `default` (the shared login) or `ca-…`; null for Codex profiles. Existing agents
   * keep the account they were created on. Absent on older cutex.
   */
  claudeAccount?: string | null;
  /** cutex `kimi-runtime-profiles` (r266): the Kimi account (`ka-…`) of a Kimi-kind profile; null elsewhere. */
  kimiAccount?: string | null;
  /**
   * claude-tools-settings (Claude profiles): the effective rules — sessions get Write/Edit (write)
   * and Bash (exec). With `claude-tool-defaults` unset = on, and sessions whose rule was not set
   * for them follow the profile at their next start. null / absent for Codex profiles.
   */
  claudeAllowWrite?: boolean | null;
  claudeAllowExec?: boolean | null;
  /** Claude profiles: effective file checkpoints (null for Codex profiles); absent on older cutex. */
  claudeFileCheckpointing?: boolean | null;
  /** cutex `claude-compaction` (Claude profiles): auto-compaction override; null = Claude Code decides. */
  claudeCompaction?: import("./claudeCompaction").ClaudeCompaction | null;
  /** claude-compaction-models: per-model overrides by exact model id (patch: the whole table; null removes it). */
  claudeCompactionModels?: import("./claudeCompaction").CompactionModels | null;
  /**
   * cutex `claude-launch-permission-mode` (Claude profiles): the Claude Code permission modes a new
   * agent / quick chat of this profile can start in (`launch.claudePermissionMode`), from the host's
   * Claude runtime; [] = none offered. null for Codex profiles, absent on older cutex.
   */
  claudeLaunchPermissionModes?: string[] | null;
  /**
   * cutex `claude-code-sources` (Claude profiles): Claude Code settings sources new launches read —
   * `project` (CLAUDE.md / .claude/ of the workspace), `user` (the Claude account home, never
   * ~/.claude) — and whether the login's claude.ai connectors load. null for Codex profiles.
   */
  claudeSettingSources?: ClaudeSettingSource[] | null;
  claudeAiConnectors?: boolean | null;
  /**
   * cutex `profile-model-display-names`: this profile's own display name per model entry
   * (model id → name). Display only; absent on older cutex.
   */
  modelDisplayNames?: Record<string, string>;
}

/** Kinds `POST /v2/profiles` creates (cutex `profile-create`). */
export type ProfileCreateKind = "chatgpt" | "claude" | "apiKey" | "dsh" | "kimi" | "antigravity";

export interface DshProfileOptions {
  model: string;
  reasoningEffort?: "off" | "low" | "high" | "max";
  apiKeyEnv?: string;
}

/**
 * `GET /v2/profile-presets` item (cutex `profile-create`): an API-key provider cutex knows. Official
 * providers carry their own `baseUrl`; `custom` has none (`baseUrlRequired`).
 */
export interface ProfilePreset {
  candidateModels?: string[];
  /** Additive backend authority for the new-profile preview. */
  runtimeCompatibility?: RuntimeCompatibility[];
  providerInterfaces?: ProviderInterface[];
  id: string;
  /** Other ids `POST /v2/profiles {preset}` accepts (e.g. moonshot: kimi). */
  aliases: string[];
  label: string;
  providerId: string;
  /** The provider's official base URL; null = the caller supplies one (custom). */
  baseUrl: string | null;
  baseUrlRequired: boolean;
  defaultModel: string | null;
  providerFamily: string | null;
  providerFamilyLabel: string | null;
  /** cutex r222+: a profile on this preset's official URL gets an automatic quota reader. Absent on older cutex. */
  autoQuota?: boolean;
  /** cutex profile-generic-switches: the reader a profile created on this preset's official URL starts with (null = none). Absent on older cutex. */
  quotaReader?: string | null;
  /** cutex profile-presets-v2: the preset writes its own model catalog (context, image input, efforts). Absent on older cutex. */
  modelCatalog?: boolean;
  /** cutex profile-presets-v2: the root `web_search` mode the preset writes (e.g. "disabled"); null = native default. Absent on older cutex. */
  webSearch?: string | null;
  /** profile-presets-v2: strict tool-definition normalization, or null = off. */
  toolSchemaCompat?: "off" | "strict" | null;
}

/**
 * `POST /v2/profiles` body. API key: a `preset` (its official base URL), optionally with a `baseUrl`
 * that replaces it, or only a `baseUrl` (custom provider).
 */
export interface ProfileCreateRequest {
  name: string;
  kind: ProfileCreateKind;
  options?: { dsh: DshProfileOptions };
  preset?: string;
  baseUrl?: string;
  model?: string;
  /** API key only, write-only: stored by cutex with the profile (accepted on create since profile-create). */
  apiKey?: string;
  /**
   * cutex `claude-accounts`, Claude profiles only: the Claude account (`ca-…`) new agents of the
   * profile run on; absent = the shared default. cutex answers 400 for an unknown id or another kind.
   */
  claudeAccount?: string;
  /** cutex `kimi-runtime-profiles`, Kimi-kind profiles only: the Kimi account (`ka-…`) that is the credential. */
  kimiAccount?: string;
}

/**
 * `POST /v2/profiles` with the core's write-only credential fields (kept out of `ProfileCreateRequest`, whose keys
 * are what a module's `profile.fieldAction` may fill — modules/slots.ts ProfileOwnedField).
 */
export interface ProfileCreateBody extends ProfileCreateRequest {
  /** profile-relay-runtimes (apiKey / dsh): DSH's separate address, never options.dsh.baseUrl. */
  interfaceBaseUrls?: InterfaceBaseUrls;
  /** apiKey / dsh: the write-only key (dsh needs profile-runtime-variants; cutex then stores it). */
  apiKey?: string;
  /** dsh + profile-runtime-variants: Advanced — read the key from a named host variable instead. */
  credential?: CredentialSourcePatch;
}

/**
 * A cutex refusal the UI explains (code + details survive the IPC hop, unlike thrown errors).
 * `sessions`: agents that block it (`profile_in_use`: active and archived ones, `lifecycle` from cutex).
 */
export interface CutexRefusal {
  code: string;
  message: string;
  sessions?: { cutexSessionId: string; displayName: string; lifecycle?: "active" | "retired" }[];
  /** session_referenced: forks still read this agent's history (native refuses thread/delete). */
  forkReferences?: boolean;
  /** A peer route's refusal relayed from the other host: its own code (cutex `details.remoteCode`). */
  remoteCode?: string;
  /** owner_local_only / owner_person_local_only / device_scope_denied: cutex `details` (shared/users.ts accessRefusalOf). */
  access?: import("./users").AccessRefusalDetails;
  /** variant_in_use: how many agents (archived included) are bound to the variant. */
  count?: number;
}

export type MutationResult = { ok: true } | { ok: false; error: CutexRefusal };

/**
 * owner-notify session methods (`cutex/ownerNotify/ack|reply|dismiss|delete`): the updated record (delete: the removed
 * one), or a refusal (notification_not_found / notification_closed / notification_not_replyable).
 */
export type OwnerNotifyResult = { ok: true; notification: OwnerNotification } | { ok: false; error: CutexRefusal };
export type OwnerNotifyAction = "ack" | "reply" | "dismiss" | "delete";
/**
 * claude-safety-grants: `cutex/safetyCheck/grant|dismiss {blockId}` on the agent's session (owner only). `ok`: the
 * updated notice; a grant whose approval notice to the agent could not be queued still stands (`noticeError`: cutex
 * r289+ `noticeError`, older `submitError`); nothing is retried.
 */
export type SafetyCheckDecision = "grant" | "dismiss";
export type SafetyCheckResult = { ok: true; notification: OwnerNotification; noticeError: CutexRefusal | null; notice?: SafetyGrantNotice } | { ok: false; error: CutexRefusal; notification?: OwnerNotification };
/** safety-grant-delivery: the approval notice a grant queued (ledger `inputId`, bus `messageId`); absent on an older cutex. */
export interface SafetyGrantNotice { inputId: string; messageId: string }
/** Longest owner reply cutex accepts (`cutex/ownerNotify/reply` text 1–20000). */
export const OWNER_REPLY_MAX = 20000;

export interface ProfileDetail extends ProfileItem {
  isolation?: ProfileIsolationView;
  /** Owner/full-only manual marker for exact undo; never an automatic identity. */
  accountLink?: string | null;
  detail: {
    config: ProfileConfig;
    apiKeyPresent: boolean;
    allowSessionSwitchExplicit: boolean | null;
    allowSessionSwitchDefault: boolean;
    catalogEditable: boolean;
    editable: Record<string, unknown>;
    /** profile-native-subagents: the stored value (null = default) and the default (null for Claude). */
    nativeSubagentsExplicit?: boolean | null;
    nativeSubagentsDefault?: boolean | null;
    /** delegation-tools: the stored value (null = default) and the default (Codex on, Claude off). */
    delegationWaitExplicit?: boolean | null;
    delegationWaitDefault?: boolean;
    /** Claude profiles: AskUserQuestion in agent-started turns (see `AgentTurnQuestions`). */
    agentTurnQuestions?: AgentTurnQuestions | null;
    /** profile-plan-label: the stored (manual) label; ChatGPT profiles use it only while signed out. */
    planLabelManual?: string | null;
    /** claude-tool-defaults (Claude profiles): stored rule (null = unset) and what unset means (on). */
    claudeAllowWriteExplicit?: boolean | null;
    claudeAllowWriteDefault?: boolean | null;
    claudeAllowExecExplicit?: boolean | null;
    claudeAllowExecDefault?: boolean | null;
    /** Claude profiles: file checkpoints (Claude Code snapshots files before edits) — stored value
     *  (null = unset) and the default (false; null for Codex). Absent on older cutex. */
    claudeFileCheckpointingExplicit?: boolean | null;
    claudeFileCheckpointingDefault?: boolean | null;
    /** claude-compaction: why the stored claude-runtime.json is refused (the launch fails until fixed). */
    claudeCompactionError?: string | null;
    /** claude-compaction-models: why the stored claude-compaction-models.json is refused. */
    claudeCompactionModelsError?: string | null;
    /** claude-code-sources: stored sources (null = the default) and the default ([]; null for Codex). */
    claudeSettingSourcesExplicit?: ClaudeSettingSource[] | null;
    claudeSettingSourcesDefault?: ClaudeSettingSource[] | null;
    /** claude-profile-default-model (Claude profiles): the item's `model` is the effective default of
     *  new sessions; these are its sources — the profile's own default, the per-profile
     *  `newSessionDefaults` override (wins; a PATCH `model` drops it) and the built-in default. */
    claudeProfileModel?: string | null;
    claudeNewSessionModel?: string | null;
    claudeBuiltinDefaultModel?: string | null;
  };
  /** Same as `detail.agentTurnQuestions` (cutex may put it at either level). */
  agentTurnQuestions?: AgentTurnQuestions | null;
}

/**
 * Claude profiles: what AskUserQuestion does in a turn another agent / the bus started — "decide"
 * (answer "no human available, decide yourself"; the default) or "wait" (wait for the owner).
 * Owner-started turns always wait.
 */
export type AgentTurnQuestions = "decide" | "wait";

/** Profile fields after a PATCH; an omitted portrait choice remains a renderer draft. */
export type ProfilePatchResult = ProfileDetail & {
  portraitProblem?: import("./profilePortraitThemes").ProfilePortraitThemeProblem;
};

/** PATCH body: omitted = keep, null = clear. `apiKey` is write-only. */
export type ProfilePatch = { options?: { dsh: DshProfileOptions } } & Partial<{ [K in Exclude<keyof ProfileConfig, "modelCatalogJson">]: ProfileConfig[K] }> & {
  /** profile-relay-runtimes: merge interface addresses; null restores the default. */
  interfaceBaseUrls?: InterfaceBaseUrls;
  /** profile-account-link: null = auto, none = disable, m-… = manual group. */
  accountLink?: string | null;
  color?: string | null;
  /** profile-provider-category-v2: kimi / glm / zai / claude / deepseek / codex / other; null = infer again. */
  providerCategory?: string | null;
  /** profile-avatar: 头像主题 ids (non-empty, unique, known to the host); null = by model family. */
  avatarThemes?: string[] | null;
  /** profile-avatar-style: independent of the legacy emoji theme field. */
  avatarStyle?: import("@cutex-desktop/protocol").AvatarStyle | null;
  /** profile-avatar-style-import-if-unset: atomic import into a never-saved empty host style. */
  avatarStyleImportIfUnset?: true;
  /** profile-avatar: the intro greeting (≤ 300 chars); null / "" = the provider pool. */
  introGreeting?: string | null;
  allowSessionSwitch?: boolean | null;
  /** Write-only. null = remove the stored key (DSH profiles, profile-runtime-variants). */
  apiKey?: string | null;
  /** profile-runtime-variants, DSH profiles: stored key or a named host variable (Advanced). */
  credential?: CredentialSourcePatch;
  /** profile-runtime-variants: the variant new agents get when none is picked; null = the primary. */
  defaultVariant?: string | null;
  /** Rename — only sent when cutex reports `detail.editable.name === true`. */
  name?: string;
  /** profile-native-subagents (Codex only): null = back to the default. */
  nativeSubagents?: boolean | null;
  /** profile-agent-approval. */
  agentUseRequiresApproval?: boolean;
  /** profile-auto-pick: 「参与自动选择」. */
  autoPick?: boolean;
  /** profile-generic-switches (Codex profiles, `detail.editable.privateChatgptAuthFile`). */
  privateChatgptAuthFile?: boolean;
  /** profile-tool-schema-compat (Codex profiles): null = back to the default (off). */
  toolSchemaCompat?: "off" | "strict" | null;
  /** profile-image-history-trim (Codex profiles): {maxInline, keep} (keep 1..50, maxInline keep+1..500); null = off. */
  imageHistoryTrim?: import("./imageHistoryTrim").ImageHistoryTrim | null;
  /** delegation-tools: `delegation_wait` on this profile; null = back to the default. */
  delegationWait?: boolean | null;
  /** profile-search-tool (Codex API-key profiles, `detail.editable.searchTool`): the `web_search` cutex tool. */
  searchTool?: boolean;
  /** Claude profiles (`detail.editable.agentTurnQuestions`). */
  agentTurnQuestions?: AgentTurnQuestions;
  /** claude-tools-settings (Claude profiles, `detail.editable.claudeTools`); null = unset (claude-tool-defaults: on). */
  claudeAllowWrite?: boolean | null;
  claudeAllowExec?: boolean | null;
  /** Claude profiles (`detail.editable.claudeFileCheckpointing`): null = clear (off); applies at the next runtime launch. */
  claudeFileCheckpointing?: boolean | null;
  /** claude-compaction (Claude profiles): {window, percent}; null removes it (Claude Code decides). Next runtime start. */
  claudeCompaction?: import("./claudeCompaction").ClaudeCompaction | null;
  /** claude-compaction-models: per-model overrides by exact model id (patch: the whole table; null removes it). */
  claudeCompactionModels?: import("./claudeCompaction").CompactionModels | null;
  /** claude-code-sources (Claude profiles): the full source list; null = back to the default (none). Next launch. */
  claudeSettingSources?: ClaudeSettingSource[] | null;
  /** claude-code-sources (Claude profiles): claude.ai connectors of a subscription login. Next launch. */
  claudeAiConnectors?: boolean;
  /** profile-plan-label (Codex profiles, ≤ 40 chars): null clears the stored label. */
  planLabel?: string | null;
  /** claude-accounts (Claude profiles): `ca-…`, or null / `default` = the shared account; an unknown id → 400. */
  claudeAccount?: string | null;
  /** kimi-runtime-profiles (Kimi-kind profiles): the Kimi account `ka-…`; applies to new agents only. */
  kimiAccount?: string | null;
  /** profile-model-display-names: merge; a string sets that entry's name, null removes it. */
  modelDisplayNames?: Record<string, string | null>;
  /** profile-proxy: inherit / none / manual (omitted url keeps the stored one); null = inherit. */
  proxy?: ProfileProxyPatch | null;
};

export interface UserInstructions {
  path: string;
  exists: boolean;
  content: string;
  revision: string;
  maxBytes: number;
  overridePath: string;
  overrideActive: boolean;
}

export type PromptCacheKeyStatus = "off" | "pending" | "active" | "unsupported" | "probe_failed";

/** cutex project-workspace-root: `root` is the effective absolute path; `configuredRoot` the owner's choice (null = default). */
export interface ProjectWorkspaceRootView {
  root: string;
  configuredRoot: string | null;
}

/** cutex `operation-notice-switches-v1`: the routine operation-notice switches (absent field = unchanged in a PATCH).
 *  `serviceChanges` (SERVICE_CHANGED notices) is absent on hosts that predate it. */
export interface OperationNoticeSwitches {
  memberLifecycle?: boolean;
  runtimeSettings?: boolean;
  serviceChanges?: boolean;
}

/** cutex r357 A: limits on agents' external commands (lib/externalCommandLimits). A PATCH carries one or more fields. */
export interface ExternalCommandLimits {
  perAgent: number;
  perHost: number;
  timeoutSeconds: number;
}

export interface GlobalSettings {
  /** Newer hosts: Claude Code source; omitted by hosts without bundled CLI support. */
  claudeCli?: "bundled" | "system";
  /** cutex `proxy-modes` (shared/proxy.ts); changed only through `patchProxySettings`. Older cutex: another shape or null. */
  proxy?: HostProxyView | null;
  defaultProfile: string | null;
  defaultProfileDirectLaunch: boolean;
  newSessionDefaults: Record<string, { model: string | null; reasoning: string | null }>;
  newSessionNotification: "important" | "normal" | "off";
  agentBusEnabled: boolean;
  agentBusPort: number | null;
  agentBusEffectivePort: number | null;
  /** Templates around relayed agent messages; gone since cutex `agent-harness` (r218 rejects them). */
  agentMessagePrefixTemplate?: string | null;
  agentMessageSuffixTemplate?: string | null;
  claudeUsageRefreshMinutes: number | null;
  secretsPresent: Record<string, boolean>;
  restartRequiredFields: string[];
  newRuntimesOnlyFields: string[];
  /** Effective per-kind launch defaults (feature new-thread-defaults; absent on older cutex). */
  newThreadDefaults?: NewThreadDefaults;
  newThreadDefaultsBuiltin?: NewThreadDefaults;
  /** cutex `session-delete-empty-on-archive`: archiving a session with no turns deletes it. */
  /** cutex session-delete-empty-on-archive (default true). */
  archiveDeleteEmpty?: boolean;
  /** cutex `quick-chat-default-profile`: profile for new quick chats (null = the global default). */
  /** cutex quick-chat-default-profile: used by quick chats created without a profile. */
  quickChatDefaultProfile?: string | null;
  /** cutex `auto-thread-titles`: name unnamed chats after their first message (default on). */
  autoThreadTitles?: boolean;
  /** Model for those titles; null = gpt-5.6-luna on a ChatGPT login, else the chat's own model. */
  threadTitleModel?: string | null;
  /** cutex `codex-plugins`: Codex agents launch with the shared home's [plugins] (default on). */
  codexConfigFollowShared?: boolean;
  /** cutex `agent-project-boundary` (absent on older cutex). Changed through `patchAgentSecurity`. */
  agentSecurity?: AgentSecurity;
  // ---------- cutex `listen-settings` (absent on older cutex) ----------
  /** Configured Management listen entries; null = default (loopback only). Applies at the next daemon start. */
  managementListen?: string[] | null;
  managementListenDefault?: string[];
  /** Parsed rows of the effective list, or `{error}` when the stored list is invalid. */
  managementListenEntries?: ListenEntry[] | { error: string };
  /** Remote listeners bound right now ("ip:port"). */
  managementListenActiveRemote?: string[];
  /** Exact Origin allow-list for browser / Capacitor clients; null = default. Applied at once. */
  managementCorsOrigins?: string[] | null;
  managementCorsOriginsDefault?: string[];
  /** Issued client / device tokens (null = token store unreadable). */
  remoteAccess?: { clientTokens: number | null; devices: number | null };
  /** cutex `owner-notify` (absent on older cutex). Changed through `patchOwnerNotify`. */
  ownerNotify?: OwnerNotifySettings;
  /** cutex `agent-harness`: the `# Cutex` launch section (new runtimes only; absent on older cutex). */
  agentHarness?: { enabled: boolean };
  agentHarnessDefault?: { enabled: boolean };
  /** cutex `prompt-cache-key` (design 034; absent on older cutex): native launches pin one stable
   *  Responses prompt cache key per host + workspace, so a fresh agent's first request can hit
   *  the cache too. Default off; applies at the next launch. */
  promptCacheKey?: { enabled: boolean };
  promptCacheKeyDefault?: { enabled: boolean };
  /** What the key is doing for native launches (cutex release after r250; absent on older cutex): off, pending (the next
   *  launch will pin it), active, unsupported (this native build cannot), probe_failed (the probe failed: launched the old way). */
  promptCacheKeyStatus?: PromptCacheKeyStatus;
  /** cutex `wake-busy-wait` (r220; absent on older cutex): a wake / delegation results for a busy Codex
   *  agent wait this long for the turn to end, then are read at its next step. 0 = next step at once;
   *  null = never early (wait for the turn end). Read per delivery (no restart). PATCH `{agentBus:
   *  {wakeBusyWaitSecs}}`; a negative value is stored as null.
   *  cutex `agent-wake-chain-limit-v1` (r332) adds `wakeChainLimit`: how many times in a row two local agents may
   *  wake each other without an owner action before a wake is delivered as a note (1-20; null = no limit;
   *  default 5; owner only). PATCH merges by key, so each field can be sent alone.
   *  cutex `operation-notice-switches-v1` (r357) adds `operationNotices`: whether this host's newly generated routine
   *  operation notices reach agent conversations — `memberLifecycle` (online / offline / restart) and
   *  `runtimeSettings` (model / effort / fast / service tier). Both default true; PATCH merges by key, so
   *  `{agentBus: {operationNotices: {runtimeSettings: false}}}` leaves the other switch alone. */
  agentBus?: { wakeBusyWaitSecs?: number | null; wakeChainLimit?: number | null; operationNotices?: OperationNoticeSwitches };
  agentBusDefault?: { wakeBusyWaitSecs?: number | null; wakeChainLimit?: number | null; operationNotices?: OperationNoticeSwitches };
  agentBusRange?: { wakeBusyWaitSecs?: [number, number]; wakeChainLimit?: [number, number] };
  /** cutex r357 A; absent on older hosts. Partial in a PATCH. */
  externalCommandLimits?: Partial<ExternalCommandLimits>;
  /** cutex `peers-v2`: global cross-host settings. Changed through `patchPeersSettings`. */
  peers?: PeersSettings;
  /** cutex `admission-order` (absent on older cutex): `ownerMayPassAsks` (default true) lets the owner
   *  move a queued message ahead of delegations / deliveries; false refuses such a move
   *  (`passing_not_allowed`). PATCH `{queue: {ownerMayPassAsks}}`. */
  queue?: { ownerMayPassAsks: boolean };
  queueDefault?: { ownerMayPassAsks: boolean };
  /** cutex `image-input-steering` (r264; absent on older cutex): what an ordinary busy send (`auto`) with
   *  images does — `queue` (default; the original image goes out when the turn ends) or `steer`. Explicit
   *  queue / queue-steer / owner join never read it. PATCH `{imageInput: {busyBehavior}}`. */
  imageInput?: { busyBehavior: ImageBusyBehavior };
  /** cutex r295 heavy-read slots (absent on older cutex): how many heavy reads (session history, …) the Management
   *  service handles at once. The saved manual choice or null = automatic; PATCH `{heavyReadConcurrency: n | null}`
   *  (owner only). A change applies after the Management service restarts (`restartRequired` lists it). */
  heavyReadConcurrency?: number | null;
  /** The host-computed automatic number (read-only). */
  heavyReadConcurrencyDefault?: number;
  /** The number the running Management service uses (read-only). */
  heavyReadConcurrencyActive?: number;
  /** Allowed manual choices, currently [2, 4, 6, 8] (read-only). */
  heavyReadConcurrencyOptions?: number[];
  /** The artifact store's limits for the whole host (shared/artifactStore ArtifactLimits; read at every publish).
   *  PATCH takes any subset, e.g. `{ artifacts: { quotaBytes } }`. */
  artifacts?: Partial<ArtifactLimitValues> & Record<string, unknown>;
  /** The built-in limits (read-only). */
  artifactsDefault?: Partial<ArtifactLimitValues> & Record<string, unknown>;
  /** Each limit's `[min, max]` in bytes (read-only). */
  artifactsRange?: Record<string, unknown>;
}

/** cutex capability for {@link SessionSandboxExtras}: live network / extra writable roots of a session. */
export const SESSION_SANDBOX_EXTRAS_FEATURE = "session-sandbox-extras";

/**
 * `GET|PATCH /v2/sessions/{id}/sandbox-extras` (cutex `session-sandbox-extras`, owner): network access
 * and extra writable roots of a workspace-write Codex session, stored on the session (kept across
 * restarts). `editable` false: `reason` = sandbox_not_workspace_write | unsupported_runtime | session_retired.
 */
export interface SessionSandboxExtras {
  cutexSessionId: string;
  sandbox: string | null;
  networkAccess: boolean;
  writableRoots: string[];
  editable: boolean;
  reason: string | null;
  /** PATCH only: the stored values changed. */
  changed?: boolean;
  /** PATCH only: applied = on the running thread from its next turn; offline / failed = at the next start. */
  live?: { status: "applied" | "offline" | "failed"; diagnostic?: unknown };
}

/** cutex capability for {@link ClaudePermissionRules}: persistent "always allow" rules of Claude agents. */
export const CLAUDE_PERMISSION_RULES_FEATURE = "claude-permission-rules";

/**
 * `GET|PUT /v2/sessions/{id}/claude-permission-rules` (cutex `claude-permission-rules`, owner): the
 * Claude permission rules (`Bash(git status:*)`, `Edit(src/**)`, …) kept by cutex for the agent's
 * workspace — shared by every Claude agent with that working directory, never written into the repo.
 * `supported` false: the agent's adapter predates them (it keeps asking).
 */
export interface ClaudePermissionRules {
  cutexSessionId: string;
  workspace: string;
  revision: number;
  updatedAt: string | null;
  allow: string[];
  supported: boolean;
  /** PUT only: what each Claude agent of the workspace did with the new list. */
  sessions?: { cutexSessionId: string; status: "live" | "nextStart" | "unsupported" }[];
}

/** One skill of `GET /v2/claude/skills/import` (cutex `claude-skills-import`). */
export interface ClaudeSkillImportItem {
  /** Directory name (what is imported and how it is named in ~/.cutex/claude-skills). */
  name: string;
  /** `name` / `description` from its SKILL.md front matter. */
  title: string | null;
  description: string | null;
  bytes: number | null;
  files: number | null;
  /** A skill of that name is already in the shared directory (skipped unless overwrite). */
  exists: boolean;
  importable: boolean;
  /** Why not importable: symlinkOutsideSource | tooLarge | tooManyFiles | tooDeep | skillFileTooLarge. */
  reason?: string;
  /** Links inside the skill that are left out (outside the source, or directories). */
  skippedLinks: number;
}

export interface ClaudeSkillsImportList {
  source: string;
  defaultSource: string | null;
  sourceExists: boolean;
  target: string;
  skills: ClaudeSkillImportItem[];
  truncated: boolean;
}

export interface ClaudeSkillsImportResult {
  imported: string[];
  skipped: { name: string; reason: string }[];
  failed: { name: string; reason: string; message: string }[];
  target: string;
}

export interface SessionSandboxExtrasPatch {
  networkAccess?: boolean;
  writableRoots?: string[];
}

/** cutex `claude-code-sources`: a Claude Code settings source a Claude profile can turn on. */
export type ClaudeSettingSource = "project" | "user";

/** What one Claude launch passes (`next`) or passed (`launched`); no secret values. */
export interface ClaudeCodeLaunchSummary {
  settingSources: ClaudeSettingSource[];
  claudeAiConnectors: boolean;
  /** External MCP servers (merged global / project / agent layers) the adapter gets. */
  mcpServers: string[];
  skipped: { name: string; reason: string | null }[];
  launchedAt?: string;
}

/** One merged MCP layer entry and what happens to it for this Claude agent. */
export interface ClaudeCodeServer {
  name: string;
  layers: ("global" | "project" | "agent")[];
  transport: "stdio" | "http" | "unknown";
  status: "included" | "disabled" | "skipped";
  /** disabled: agent | config; skipped: reserved | name | transport | unsupportedRuntime | limit */
  reason: string | null;
  ignoredFields: string[];
}

/** `GET /v2/sessions/{id}/claude-code` (cutex `claude-code-sources`, root): Claude Code sources / MCP of one Claude agent. */
export interface ClaudeCodeSources {
  cutexSessionId: string;
  profile: string | null;
  adapterSupports: { settingSources: boolean; mcpServers: boolean; claudeAiConnectors: boolean };
  profileSettingSources: ClaudeSettingSource[];
  profileClaudeAiConnectors: boolean;
  next: ClaudeCodeLaunchSummary;
  servers: ClaudeCodeServer[];
  /** What the running / last adapter got; null before its first launch by a cutex with this feature. */
  launched: ClaudeCodeLaunchSummary | null;
  running: boolean;
  restartNeeded: boolean;
}

/** Section ids of `GET /v2/sessions/{id}/harness`, in launch order. */
export type AgentHarnessSectionId = "cutex" | "agentsMdUser" | "agentsMdProject" | "fileReferences" | "memory";

/** `GET /v2/sessions/{id}/harness` (cutex `agent-harness`, root): the launch text cutex adds, rendered now. */
export interface AgentHarnessPreview {
  cutexSessionId: string;
  runtime: "codex" | "claude" | "dsh" | "kimi" | "antigravity";
  enabled: boolean;
  /** The `# Cutex` section (rendered also when disabled). */
  harness: string;
  harnessBytes: number;
  /** Codex: developer instructions (the profile / role instructions between `cutex` and
   *  `fileReferences` are not included); Claude: appended to the Claude Code preset prompt. */
  placement: "developerInstructions" | "claudePresetAppend";
  sections: { id: AgentHarnessSectionId | (string & {}); text: string; bytes: number }[];
  text: string;
  bytes: number;
}

/** One `/v2/settings` `managementListenEntries` row. */
export interface ListenEntry {
  entry: string;
  kind: "loopback" | "tailscale" | "address" | "wildcard" | string;
  port: number;
  warning: string | null;
}

/** `POST /v2/pairing-codes` (cutex device-pairing). `code` is the one secret the UI shows; never logged. */
export interface PairingCodeView {
  code: string;
  expiresAt: string;
  label?: string | null;
  hostId: string;
  instanceId?: string;
  urls: string[];
  qr: string;
  /** cutex `users`: the user the paired device will be bound to (echoed). */
  userId?: string | null;
  /** cutex `owner-device-notice`: lifetime in seconds (owner codes 300, member codes 600); absent: older host. */
  ttlSeconds?: number;
  /** cutex `device-scope`: the paired device's scope (absent: older host = full). */
  scope?: import("./users").DeviceScope;
  /** cutex `owner-device-notice`: the code pairs a device with the owner's full rights (say so before showing it). */
  ownerDevice?: boolean;
}

/** Pairing v2 (QR invites, cutex-client pairingInvites.ts): one owner-list row; never a secret. */
export type PairingInviteView = import("@cutex-desktop/cutex-client").PairingInvite;
/** Pairing v2: a new invite; `qr` (= the paste string) is its one-time secret: shown, never logged. */
export type CreatedPairingInviteView = import("@cutex-desktop/cutex-client").CreatedPairingInvite;
/** 公网扫码配对 (cutex `relay-pairing-switch-v1`): the switch and whether the relay pairing entry listens. */
export type RelayPairingStatusView = import("@cutex-desktop/cutex-client").RelayPairingStatus;
/**
 * Main's native confirm before allowing a device with full control. Main fills `{host}`, `{device}`,
 * `{platform}`, `{user}` and `{code}` from the host's own list (the code is always shown, also when a template
 * leaves it out).
 */
export interface PairingApproveTexts {
  title: string;
  message: string;
  detail: string;
  allow: string;
  cancel: string;
  /** Platform names by id (android / ios / web / other). */
  platforms: Record<string, string>;
}
/** Allow: done, the owner said no in the dialog (`canceled`), or the request is no longer the one shown (`changed`). */
export type PairingApproveResult = { ok: true; invite: PairingInviteView | null } | { ok: false; canceled: true } | { ok: false; changed: true } | { ok: false; error: import("./users").UsersRefusal };

/** 中继开通 (cutex-client relayEnrollments.ts): one pending CSR enrollment; display fields only. */
export type RelayEnrollmentView = import("@cutex-desktop/cutex-client").RelayEnrollment;
/** One issued relay client certificate (never its PEM). */
export type RelayCertificateView = import("@cutex-desktop/cutex-client").RelayCertificate;
/** The three values of the enrollment the owner looked at (main approves only that exact row). */
export interface RelayEnrollmentPick {
  enrollmentId: string;
  csrSha256: string;
  keySha256: string;
}
/** Main's native confirm before issuing a relay certificate: `{host}`, `{device}`, `{code}`, `{csr}`, `{key}` come from the host's list (code and both fingerprints are always shown). */
export interface RelayApproveTexts {
  title: string;
  message: string;
  detail: string;
  allow: string;
  cancel: string;
}
/** Main's native confirm before revoking: `{host}`, `{device}`, `{id}`. */
export type RelayRevokeTexts = RelayApproveTexts;
export type RelayApproveResult = { ok: true } | { ok: false; canceled: true } | { ok: false; changed: true } | { ok: false; error: import("./users").UsersRefusal };
export type RelayRevokeResult = RelayApproveResult;

/** `GET /v2/client-tokens` row: metadata only, the token itself never leaves cutex. */
export interface ClientTokenView {
  tokenId: string;
  label: string;
  kind: "client" | "device" | string;
  deviceName?: string | null;
  platform?: string | null;
  /** cutex `client-token-rename`: the owner-given display name (null: none). */
  ownerName?: string | null;
  createdAt: string;
  lastUsedAt?: string | null;
  lastAddress?: string | null;
  /** cutex `device-scope` (absent: older host). */
  scope?: import("./users").DeviceScope;
  /** cutex `owner-local-only`: `hostCli` (issued on the host, e.g. SSH) / `pairing` / `unknown` (absent: older host). */
  issuedVia?: import("./users").TokenIssuedVia;
}

/** A boundary domain: `project:<projectId>` or `agent:<cutexSessionId of a creator-tree root>`. */
export type DomainKey = string;

/** One `agentSecurity.externalAgents` grant (cutex `agent-external-grants`). */
export interface ExternalAgentGrant {
  /** Agents in this project may see and message `agent`; it may message them back but does not see the project. */
  project: string;
  agent: string;
}

/** `/v2/settings` → `agentSecurity` (cutex docs/agent-tool-security.md §4). */
export interface AgentSecurity {
  crossProjectAccess: "isolated" | "host";
  crossProjectAccessOptions?: ("isolated" | "host")[];
  crossProjectAccessDefault?: "isolated" | "host";
  links: [DomainKey, DomainKey][];
  maxLinks?: number;
  /** cutex `agent-external-grants`; absent on older cutex. */
  externalAgents?: ExternalAgentGrant[];
  maxExternalAgents?: number;
}

/** `PATCH /v2/settings {agentSecurity}`: omitted fields keep their value; lists replace the stored list. */
export interface AgentSecurityPatch {
  crossProjectAccess?: "isolated" | "host";
  links?: [DomainKey, DomainKey][];
  externalAgents?: ExternalAgentGrant[];
}

/** cutex owner approval (`GET /v2/approvals`, feature `owner-approvals`). */
export interface ApprovalRecord {
  approvalId: string;
  kind: "managed_service" | "service_lifetime" | "static_root" | "agent_profile" | "ask_delivery" | "browser_claim" | "browser_open" | "workflow_run" | "personal_assistant_permanent_delete" | (string & {});
  /** `outside_caller_envelope`, `profile_requires_approval`, … */
  reason: string;
  requesterCutexSessionId: string;
  requesterName?: string | null;
  projectId?: string | null;
  /** One line for the owner, e.g. `register managed service web: npm run dev`. */
  summary: string;
  /** Structured request facts (no secret values). */
  details: Record<string, unknown> | null;
  requestSha256: string;
  state: "pending" | "approved" | "denied" | "consumed" | "expired";
  createdAt: string;
  decidedAt?: string | null;
  note?: string | null;
  /** cutex approval-decided-by: who decided (`client` = the deciding client's own, unverified facts). */
  decidedBy?: { by: string; connection?: "loopback" | "remote"; peer?: string; client?: Record<string, string> } | null;
  consumedAt?: string | null;
  /** cutex approval-wait: the requesting tool call holds for the decision until `until`; `end` once it stopped. */
  wait?: ApprovalWait | null;
  risk?: "low" | "medium" | "high" | null;
  matchedRuleId?: string | null;
  autoDecision?: boolean;
  ruleRevision?: number | null;
}

export type { ApprovalKind, ApprovalRule, ApprovalRuleDraft, ApprovalRuleExpiryMode } from "@cutex-desktop/cutex-client";
export interface ApprovalRuleCatalogItem { kind: ApprovalKind; risk: "medium" | "high" | "dynamic"; compositeRisk: boolean; constraints: string[] }
export interface ApprovalRulesView { contractVersion: 1; hostId: string; revision: number; catalog: ApprovalRuleCatalogItem[]; rules: ApprovalRule[] }
export interface ApprovalRuleAudit { auditId: string; at: string; action: string; ruleId?: string | null; ruleRevision?: number | null; actor: string; requesterCutexSessionId?: string | null; projectId?: string | null; kind?: ApprovalKind | null; risk?: "low" | "medium" | "high" | null; requestSha256?: string | null; approvalId?: string | null; result: string; details: unknown }
export interface ApprovalRuleAuditPage { audit: ApprovalRuleAudit[]; nextCursor: number | null }
export interface ApprovalRuleMutation { revision: number; rule?: ApprovalRule; revoked?: true; ruleId?: string }

/** One tool call holding for the owner's decision (cutex `approval-wait`). */
export interface ApprovalWait {
  id: string;
  startedAt: string;
  until: string;
  threadId?: string | null;
  turnId?: string | null;
  endedAt?: string | null;
  /** `approved` | `denied` (returned by the call) | `timeout` | `disconnected` | `turn_ended` | `runtime_changed`. */
  end?: string | null;
}

export type ApprovalDecision = "approve" | "deny";
/**
 * cutex `approval-decided-by`: where on this desktop the owner decided (main adds app / version / device
 * and sends it as the decision's `client`; cutex stores it as `decidedBy.client`).
 */
export interface ApprovalDecisionOrigin {
  /**
   * `inline` = the dock card in the requesting agent's conversation; `page` = 审批; `delegation` = a
   * delegation's owner review on its card, the target's queue row or its side detail.
   */
  surface: "inline" | "page" | "delegation";
  /** How the button was activated: a mouse / pen / touch click, or Enter / Space on the focused button. */
  input: "pointer" | "touch" | "keyboard" | "unknown";
}
export type ApprovalDecisionResult = { ok: true; approval: ApprovalRecord } | { ok: false; error: CutexRefusal };

/** Browser approval facts from cutex; identity is checked again by main/daemon, never model input. */
export interface BrowserApprovalDetails {
  version: 1;
  cutexSessionId: string;
  agentName: string;
  requestId: string;
  deviceId: string;
  hostId: string;
  connectionGeneration: string;
  threadId: string;
  runtimeGeneration: number;
  intentDigest: string;
}
export interface BrowserClaimApprovalDetails extends BrowserApprovalDetails {
  reason: string;
  urlHint?: string;
  sharesOwnerLogin: true;
}
export interface BrowserOpenApprovalDetails extends BrowserApprovalDetails {
  url: string;
  title: string;
}

// ---- runtime package upgrade (cutex `runtime-package-upgrade`, root) ----

/** A runtime bundle (native app-server + cutex-mcp facade) as cutex summarises it. */
export interface RuntimePackageSummary {
  manifest: string | null;
  nativePath: string | null;
  /** e.g. "0.160.0-r50". */
  nativeVersion: string | null;
  /** Short label, e.g. "r50". */
  nativeRelease: string | null;
  facadePath: string | null;
  /** Short label, e.g. "r209". */
  facadeRelease: string | null;
  /** False when the manifest is missing / unreadable (other fields may be null). */
  readable: boolean;
  /** Pinned files that no longer exist (an old release directory was deleted); cutex feat/runtime-packages-repair. */
  missing?: string[];
}

/** An explicit-launch agent whose pinned bundle differs from the selected one. */
export interface OutdatedRuntimeAgent {
  cutexSessionId: string;
  name: string;
  contractVersion: number;
  current: RuntimePackageSummary;
  runtimeStatus: string;
  online: boolean;
  busy: boolean;
  busyReason: "activeTurn" | "threadActive" | null;
  activeTurnId: string | null;
  threadStatus: string | null;
  /** Its pinned package files were deleted: the upgrade is a repair (cutex feat/runtime-packages-repair). */
  repair?: boolean;
  /** cutex runtime-upgrade-archived-v1: an archived agent; moved offline, without an undo record. */
  archived?: boolean;
  /** Archived, and its history is in the archive location: cutex skips it (`historyArchived`) until it is restored. */
  historyArchived?: boolean;
}

export type RuntimePackageItemState = "pending" | "running" | "moved" | "skipped" | "failed";
export type RuntimePackageStep = "offline" | "reconcile" | "review" | "apply" | "revert" | "online";

export interface RuntimePackageRunItem {
  cutexSessionId: string;
  name: string;
  state: RuntimePackageItemState;
  step: RuntimePackageStep | null;
  /** skipped: busy | alreadyCurrent | notFound | contractChanged | notEligible; failed: offlineFailed | reviewRefused |
   *  targetMismatch | selectedChanged | applyFailed | revertFailed | interrupted; moved but not back online: onlineFailed. */
  code: string | null;
  reason: string | null;
  wasOnline: boolean | null;
  backOnline: boolean | null;
  previousRuntimeVersion: string | null;
  targetRuntimeVersion: string | null;
  /** Desktop-only (Claude batch): what to show for the two versions above when they are release identities. */
  previousRuntimeLabel?: string | null;
  targetRuntimeLabel?: string | null;
  previousFacadeRelease: string | null;
  targetFacadeRelease: string | null;
  actionId: string | null;
  committedAt: string | null;
  previousContract: Record<string, unknown> | null;
  targetContract: Record<string, unknown> | null;
  /** The pinned package was gone: moved as a repair, never reverted. */
  repair?: boolean;
}

export interface RuntimePackageRun {
  runId: string;
  kind: "upgrade" | "revert";
  revertOf: string | null;
  revertedBy: string[];
  state: "running" | "completed" | "interrupted";
  startedAt: string;
  finishedAt: string | null;
  selected: RuntimePackageSummary;
  counts: { total: number; pending: number; moved: number; skipped: number; failed: number };
  currentAgentId: string | null;
  items: RuntimePackageRunItem[];
}

/** `GET /v2/runtime-packages`. */
export interface RuntimePackagesView {
  hostId: string;
  selected: RuntimePackageSummary | null;
  selectedError: string | null;
  agents: OutdatedRuntimeAgent[];
  activeRun: RuntimePackageRun | null;
  lastRun: RuntimePackageRun | null;
  /** The newest finished upgrade run while it has agents no revert has moved back yet (cutex 3b1b8c8+;
   *  absent from older daemons). A revert of it takes only those agents. */
  revertable?: { runId: string; agentIds: string[] } | null;
}

/**
 * `cutex/runtimePackages/runUpdated` host event params: the run header plus at most the one item
 * that changed (no `items` / `selected` / `revertedBy`; `status` = the run's `state`). Clients
 * fetch the full run (`GET /v2/runtime-packages/runs/{id}`) for a run they have not seen.
 */
export interface RuntimePackageRunEvent {
  runId: string;
  kind: RuntimePackageRun["kind"];
  status: RuntimePackageRun["state"];
  revertOf: string | null;
  startedAt: string;
  finishedAt: string | null;
  currentAgentId: string | null;
  counts: RuntimePackageRun["counts"];
  item?: RuntimePackageRunItem;
}

export type RuntimePackageRunResult = { ok: true; run: RuntimePackageRun } | { ok: false; error: CutexRefusal };

// ---------- owner-initiated Director rotation (cutex `owner-rotation`, schema owner-rotation.json) ----------

export type DirectorRotationState =
  | "requested"
  | "handoff_requested"
  | "handoff_written"
  | "timeout"
  | "successor_created"
  | "authority_rebound"
  | "predecessor_disposed"
  | "done"
  | "cancelled"
  | "failed";
/** What the old Director becomes once the successor holds the seat. */
export type PredecessorDisposition = "archive" | "member" | "operator";

/** `POST /v2/director-rotations` (the desktop's `requestId` makes a retry idempotent). Omitted
 *  successor fields follow the Director (model / effort only while the profile stays the same). */
export interface DirectorRotationStart {
  requestId: string;
  projectId: string;
  expectedDirectorCutexSessionId: string;
  expectedAuthorityEpoch: number;
  predecessor: PredecessorDisposition;
  /** 60–86400; cutex default 600. */
  handoffTimeoutSecs?: number;
  successor: { name?: string; profile?: string; model?: string; reasoningEffort?: string; cwd?: string };
  /**
   * An existing member as the successor (cutex `owner-rotation-existing-v1`): the old Director writes its handoff note,
   * then this member takes the seat; nothing is created and `successor` stays empty.
   */
  successorCutexSessionId?: string;
}

export interface DirectorRotation {
  rotationId: string;
  requestId: string;
  projectId: string;
  projectName: string;
  state: DirectorRotationState;
  predecessor: { cutexSessionId: string; name: string };
  expectedAuthorityEpoch: number;
  disposition: PredecessorDisposition;
  successorSpec: { name: string; profile: string | null; model: string | null; reasoningEffort: string | null; cwd: string; sandbox: string | null; approvalPolicy: string | null };
  handoff: { path: string; timeoutSecs: number; requestedAt: string | null; deadline: string | null; writtenAt: string | null; skipped: boolean };
  successorCutexSessionId: string | null;
  successorCreateStartedAt: string | null;
  authorityEpoch: number | null;
  /** Open delegations of the old Director: they stay with it (archive cancels / fails them). */
  predecessorDelegations: { requested: number; handling: number };
  attempts: number;
  error: { code: string; message: string } | null;
  warnings: string[];
  history: { state: DirectorRotationState; at: string; note?: string }[];
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  revision: number;
}

export type DirectorRotationResult = { ok: true; rotation: DirectorRotation } | { ok: false; error: CutexRefusal };

// ---------- stuck Agent Bus messages (cutex `agent-bus-stuck-messages`, root; shared/agentBusStuck.ts adapts the wire) ----------

/** A session named on a stuck message (`name` null for an id cutex cannot resolve). */
export interface StuckBusParty {
  id: string;
  name: string | null;
}

export type MessageSettlementCloseResult = { ok: true; result: import("@cutex-desktop/protocol").MessageSettlementCloseResponse } | { ok: false; error: CutexRefusal & { status: number } };
export type MessageSettlementEvidenceResult = { ok: true; result: import("@cutex-desktop/cutex-client").MessageSettlementEvidenceResponse } | { ok: false; error: CutexRefusal & { status: number } };

/** One undelivered message: a durable `pending` / `stale_held` record, or an entry only the bus's in-memory queue still holds (`durable` false, state `live_only`). */
export interface StuckBusMessage {
  settlement?: import("@cutex-desktop/protocol").MessageSettlement;
  messageId: string;
  state: string;
  durable: boolean;
  to: StuckBusParty | null;
  from: StuckBusParty | null;
  ageSecs: number | null;
  createdAtEpochSecs: number | null;
  /** The sender's label (`agent`, `owner`, `job_service`, …); null when cutex does not say. */
  senderKind: string | null;
  /** Task / Job / control message: discarding needs an explicit allow, and the list says so. */
  protectedControl: boolean;
  /** The native runtime may already hold a copy: a discard quarantines instead of dropping. */
  nativeSubmissionPresent: boolean;
  /** Makes a discard apply only to this exact message. */
  semanticSha256: string | null;
  /** Code / text of the last delivery error, if any. */
  errorCode: string | null;
  errorMessage: string | null;
  /** Why cutex thinks it is stuck, one line each (English, cutex's words). */
  reasons: string[];
  /** First 200 characters of the content. */
  contentPreview: string;
}

export interface StuckBusView {
  messages: StuckBusMessage[];
  /** Messages cutex found; more than `messages.length` when its list limit cut the list. */
  total: number;
  /** False when the live bus could not be read: messages held only in memory are then missing. */
  liveQueueAvailable: boolean;
  liveQueueError: string | null;
  minAgeSecs: number;
}

export interface StuckBusDiscardRequest {
  messageId: string;
  /** Digest from the list: the discard is refused (message_digest_mismatch) if the message changed. */
  expectedSemanticSha256?: string | null;
  /** Needed for a Task / Job / control message (`protectedControl`). */
  allowProtected?: boolean;
}

export interface StuckBusDiscarded {
  messageId: string;
  /** False when it was already discarded (or already gone from every queue). */
  changed: boolean;
  /** The live bus could not be told to drop it. With a durable terminal record the runtime ACKs it on its next poll;
   *  for a message only in memory the removal stays unconfirmed (it may still be delivered). */
  liveWithdrawError: string | null;
  /** cutex `durable`: true = a durable record is now terminal; false = the message was only in memory (`liveOnly` / null);
   *  null = the host did not say (an older reply): the row's own `durable` decides. */
  durableRecord: boolean | null;
  /** cutex r323+: the in-memory withdrawal failed and nothing durable stops delivery (null: an older host — decided from
   *  `liveWithdrawError` and `durableRecord`). */
  withdrawUnconfirmed: boolean | null;
}

export type StuckBusDiscardResult = { ok: true; discarded: StuckBusDiscarded } | { ok: false; error: CutexRefusal };

export type ServerRequestReply = { result: unknown } | { error: { code: number; message: string } };

/** Host list / SSH tunnel calls (main `HostManager`; shared/hosts.ts). Tokens never cross IPC. */
export interface HostApi {
  profileLinkState(): Promise<import("./profileLink").ProfileLinkState>;
  syncProfileLinks(): Promise<import("./profileLink").ProfileLinkState>;
  resetProfileLinks(): Promise<import("./profileLink").ProfileLinkState>;
  hosts(): Promise<HostsState>;
  /** Host aliases from ~/.ssh/config (names only), offered by 添加 SSH 主机. */
  sshConfigHosts(): Promise<string[]>;
  /** Pair (ssh → `cutex management client-token issue`) and store the host; failures as a result. */
  addSshHost(request: AddSshHostRequest): Promise<HostResult>;
  importSshHostToken(request: import("./hosts").ImportSshHostTokenRequest): Promise<HostResult>;
  /** Issue a fresh client token for a stored host (token revoked / lost); keeps its `connectAs`. */
  pairSshHost(hostId: string): Promise<HostResult>;
  /**
   * 改为以成员 / 主人身份连接 (host ownership §2.1): issue a token of that kind (member = `--pending`),
   * store it, revoke the old one (best effort) and reconnect. Failures as a result.
   */
  setSshConnectAs(hostId: string, mode: import("./hosts").SshConnectAs): Promise<HostResult>;
  updateSshHost(hostId: string, patch: SshHostPatch): Promise<HostResult>;
  /** Forget the host and its token; best-effort revoke on the remote. */
  removeSshHost(hostId: string): Promise<{ revoked: boolean }>;
  /**
   * Scope = this one host (connected on the way; the switcher). Already the scope: reconnect it.
   * Other connected hosts stay connected when they auto-connect (multi-host RFC §3).
   */
  switchHost(hostId: string): Promise<void>;
  /** Set the view scope (connects its hosts; persisted in hosts.json). Renderer: lib/hostScope `setViewScope`. */
  setScope(scope: ViewScope): Promise<void>;
  /** Retry a host's connection now (default: the focus host). */
  reconnectHost(hostId?: string): Promise<void>;
  /** Connect / disconnect one host (does not change the scope; the scope's hosts stay connected). */
  connectHost(hostId: string, on: boolean): Promise<void>;
  /** Connect this host at launch and keep it connected outside the scope (★ default on). */
  setHostAutoConnect(hostId: string, on: boolean): Promise<HostsState>;
  /** Desktop-local look of a host (color; hosts.json). */
  setHostAppearance(hostId: string, patch: HostAppearancePatch): Promise<HostsState>;
  /**
   * Replace the host groups (Settings → 主机 → 分组; whole list, order = switcher order). Validated by
   * shared `normalizeHostGroups` (throws `bad groups: <HostGroupError>`); new drafts get ids. A group
   * scope whose group is gone or left without members falls back (★ RFC Q20).
   */
  saveHostGroups(groups: HostGroupDraft[]): Promise<HostsState>;
  testHost(hostId: string): Promise<HostTestResult>;
  setHostStartOn(value: HostStartOn): Promise<HostsState>;
  /** SSH questions waiting for the user (key passphrase, password, unknown host key …; event `sshPrompts`). */
  sshPrompts(): Promise<import("./sshPrompt").SshPromptView[]>;
  /** Answer one (null = cancel). The answer goes only to the ssh process that asked; main keeps no copy beyond that operation. */
  answerSshPrompt(id: string, answer: import("./sshPrompt").SshPromptAnswer): Promise<boolean>;
  // P2 person identity (main/personIdentity.ts; the private key never crosses IPC).
  /** This desktop's public key / fingerprint and each connected host's claim state. */
  identityState(): Promise<import("./personIdentity").PersonIdentityView>;
  /** 导出身份: main's save dialog writes the identity file. */
  exportIdentity(title: string): Promise<import("./personIdentity").IdentityFileResult>;
  /** 导入身份: main's open dialog, then a confirm dialog (these texts), then every host is claimed again. */
  importIdentity(texts: import("./personIdentity").IdentityImportTexts): Promise<import("./personIdentity").IdentityFileResult>;
  /** 复制身份密钥: main writes the identity key string to the clipboard (it never reaches the renderer) and clears it after a minute if unchanged. */
  copyIdentityKey(): Promise<import("./personIdentity").IdentityKeyCopyResult>;
  /** 粘贴身份密钥: the pasted string is checked by main; a different identity replaces this one after the same confirm dialog as importIdentity. */
  importIdentityKey(text: string, texts: import("./personIdentity").IdentityImportTexts): Promise<import("./personIdentity").IdentityFileResult>;
  /** 「你」's name, sent with identity claims (null: none set); pending devices are claimed again with it. */
  setIdentityName(name: string | null): Promise<void>;
  /**
   * 复制到其他主机 (cutex `profile-transfer` on both hosts): main exports the profile on the source host
   * and imports it on the target; the bundle (maybe with an API key) never reaches the renderer. Failures
   * are a result, not a throw.
   */
  copyProfileToHost(request: import("./profileTransfer").ProfileTransferRequest): Promise<import("./profileTransfer").ProfileTransferResult>;
  /** 项目 table: one batch at a time across every window (main/projectBatchLease). */
  projectBatchLease(request: import("./projectBatchOutcome").ProjectBatchLeaseRequest): Promise<import("./projectBatchOutcome").ProjectBatchLeaseResult>;
}

/** HostApi method names: served by main `HostManager`, never routed to a daemon (main + preload). */
export const HOST_METHOD_NAMES = ["profileLinkState", "syncProfileLinks", "resetProfileLinks", "hosts", "sshConfigHosts", "addSshHost", "importSshHostToken", "pairSshHost", "setSshConnectAs", "updateSshHost", "removeSshHost", "switchHost", "setScope", "reconnectHost", "connectHost", "setHostAutoConnect", "setHostAppearance", "saveHostGroups", "testHost", "setHostStartOn", "sshPrompts", "answerSshPrompt", "identityState", "exportIdentity", "importIdentity", "copyIdentityKey", "importIdentityKey", "setIdentityName", "copyProfileToHost", "projectBatchLease"] as const satisfies readonly (keyof HostApi)[];

/** Request/response calls (renderer → main). */
/** Native Windows sandbox readiness (`windowsSandbox/readiness`; cutex windows-sandbox-readiness). */
export type WindowsSandboxReadiness = "ready" | "notConfigured" | "updateRequired";

export interface DesktopApi extends DaemonApi, HostApi {}

/** Daemon calls (main `DaemonService`, against the active host). */
/** One message hit of native `thread/searchOccurrences`; `snippetMatchRange` is in UTF-16 code units of `snippet`. */
export interface ThreadSearchHit {
  turnId: string;
  itemId: string;
  snippet: string;
  snippetMatchRange: { start: number; end: number };
  turnCursor: string;
}
export interface ThreadSearchPage {
  data: ThreadSearchHit[];
  nextCursor: string | null;
}

import type { StorageOverview, StorageRefresh, StorageItemsPage, StorageItemQuery } from "./storage";
import type { StorageCleanupApi } from "./storageCleanup";
import type { StorageLocationsApi } from "./storageLocations";
import type { ArchivedWorkspacesApi } from "./archivedWorkspaces";
import type { SearchTurnPreview, SessionSearchQuery, SessionSearchResponse } from "./sessionSearch";
import type { MemberScopeList, MemberScopeRow } from "./memberScope";

export interface HistoryMediaExpected { mime: string; size: number }
export type HistoryMediaPayload = { bytes: Uint8Array; mime: string; size: number } | { dataUrl: string };
export type ImageActionInput = { kind: "media" | "blob"; sessionId: string; sha256: string; mime?: string; size?: number }
  | { kind: "inline"; dataUrl: string };
export type ImageActionResult = { status: "copied" | "saved" | "cancelled" };

/**
 * What thread/settings/update answered. `appliesOn: "nextTurn"` (r324 Claude runtime): a model / effort switch during a
 * running turn waits for the next turn — the running turn keeps its pair. Absent (older hosts / runtimes): applied now.
 */
export interface ThreadSettingsUpdateResult {
  appliesOn?: "now" | "nextTurn";
}

import type { SameServiceApi } from "./sameService";
export interface DaemonApi extends IncomingReviewApi, StorageCleanupApi, StorageLocationsApi, ArchivedWorkspacesApi, Omit<PersonalAssistantsApi, "paOverview">, PaContactsApi, SameServiceApi {
  storage(): Promise<StorageOverview | null>;
  storageRefresh(stores?: string[]): Promise<StorageRefresh>;
  storageItems(storeId: string, query?: StorageItemQuery): Promise<StorageItemsPage>;
  notesList(query?: NotesQuery): Promise<NotesResult>;
  notesGet(id: string): Promise<Note>;
  notesCreate(input: NoteCreate): Promise<Note>;
  notesUpdate(id: string, patch: NoteUpdate): Promise<Note>;
  notesDelete(id: string, expectedRevision: number): Promise<{ deleted: true }>;
  sideOpen(sessionId: string, input?: SideOpenInput): Promise<SideOpenResult>;
  sideList(sessionId: string): Promise<{ chats: SideChat[] }>;
  sideRead(sessionId: string, chatId: string, afterRevision?: number, waitMs?: number): Promise<{ chat: SideChat }>;
  sideSend(sessionId: string, chatId: string, input: SideMessageInput): Promise<{ chat: SideChat; turnId: string }>;
  sideInterrupt(sessionId: string, chatId: string): Promise<{ chat: SideChat }>;
  sideRespond(sessionId: string, chatId: string, requestId: string | number, reply: SideReply): Promise<{ chat: SideChat }>;
  sideClose(sessionId: string, chatId: string): Promise<{ closed: true }>;
  /** `GET /v2/sessions/search` (session-search-v1): the sidebar's directory filter and 查找旧任务, one page, background read. */
  sessionSearch(query: SessionSearchQuery): Promise<SessionSearchResponse>;
  /** history-turn-read: one search result's turn as plain text with its times (the search page's preview); null = no such turn. */
  sessionSearchTurn(sessionId: string, turnId: string): Promise<SearchTurnPreview | null>;
  daemonState(): Promise<DaemonState>;
  /** `GET /v2/fs/dirs` (fs-dir-browse): the in-app folder browser on a remote host; null on older cutex. */
  browseDirs(path?: string): Promise<DirBrowse | null>;
  sidebar(): Promise<SidebarSnapshot>;
  /** Archived agents are read from now on; `sidebarChanged` follows when a read is needed. */
  sidebarLoadArchived(): Promise<void>;
  /** During the host's first sidebar read: the agents read so far; null otherwise. */
  sidebarPeek(): Promise<SidebarSnapshot | null>;
  /** Single-session Management evidence when output predates the live subscription. */
  sessionWork(sessionId: string, generation: number, turnId: string): Promise<"generating" | "toolExecuting" | "held" | null>;
  /**
   * `turnLimit` (history-pages): newest turns only + `historyPage`; ignored by older cutex.
   * `opts.boundedBus` (ordinary page opens only): `bus=bounded` when the host offers bootstrap-bounded-bus.
   */
  bootstrap(sessionId: string, turnLimit?: number, opts?: { boundedBus?: boolean }): Promise<SessionBootstrap>;
  /** bootstrap-bounded-bus: a page of the agent's bus messages linked to turns / items; null on a host without it. */
  busMessages(sessionId: string, request: import("./boundedBus").BusMessagesRequest): Promise<import("@cutex-desktop/protocol").BusMessagesPage | null>;
  /** session-interaction-history-v1: a page of the agent's saved answered questions / approvals; null on a host without it. */
  interactionHistoryPage(sessionId: string, request: import("./interactionHistory").InteractionHistoryRequest): Promise<import("@cutex-desktop/protocol").InteractionHistoryPage | null>;
  /**
   * A page of turns (offline-history; with history-pages also while live): the newest `limit`
   * (default 20) older than `cursor`. Null if unsupported.
   */
  history(sessionId: string, cursor?: string | null, limit?: number): Promise<SessionHistory | null>;
  /**
   * An image a history read replaced by `cutex-media:<session>/<sha256>` (history-media-refs, design
   * 025; main asks for references whenever the host offers them). Null when the host no longer has it.
   */
  historyMedia(sessionId: string, sha256: string, expected?: HistoryMediaExpected): Promise<HistoryMediaPayload | null>;
  /** r258 durable event blob. Separate from the older owner-only history-media route. */
  eventBlob(sessionId: string, sha256: string, expected?: HistoryMediaExpected): Promise<HistoryMediaPayload | null>;
  /**
   * owner-attachment-history-read-v1: an owner image forwarded to the agent `sessionId` (the recipient), by its
   * `cutex:attachment/<uuid>` reference. Only a canonical lowercase UUID is accepted; null on 404 / no image.
   */
  receivedImage(sessionId: string, ref: string): Promise<HistoryMediaPayload | null>;
  /** Explicit owner image actions. Main chooses save paths and reads only authenticated session media. */
  imageAction(input: ImageActionInput, action: "copy" | "save"): Promise<ImageActionResult>;
  /** Start streaming events for a session from the bootstrap checkpoint. */
  subscribe(sessionId: string, from: { streamId: string; after: string | null; ownerAdmissionReplay?: { after: string | null; throughSequence: number; ids: string[] } }): Promise<void>;
  unsubscribe(sessionId: string): Promise<void>;
  /**
   * `options.extra`: image / skill / mention input items sent after the text item (cute-codex
   * UserInput). `clientUserMessageId` keys the optimistic "pending steer" bubble.
   */
  submit(sessionId: string, text: string, strategy: SubmitStrategy, startIfOffline?: boolean, options?: SubmitOptions): Promise<UserInputSubmitResult>;
  /**
   * Native image chooser: selected paths plus short-lived preview tickets.
   * `maxBytes`: the agent's per-image limit (Claude: 5 MB), never above MAX_IMAGE_BYTES.
   */
  pickImages(maxBytes?: number): Promise<PickedImage[]>;
  readPickedImage(ticket: string): Promise<Uint8Array<ArrayBuffer>>;
  releasePickedImages(tickets: string[]): Promise<void>;
  interrupt(sessionId: string, threadId: string, turnId: string): Promise<void>;
  /** cute-codex `model/list` (forwarded through cutex). */
  listModels(sessionId: string): Promise<ModelOption[]>;
  /** cute-codex `thread/settings/update` (model, effort, approvalPolicy, sandboxPolicy, …); `appliesOn` when the runtime says when it applies. */
  updateThreadSettings(sessionId: string, threadId: string, patch: Record<string, unknown>): Promise<ThreadSettingsUpdateResult>;
  /** cute-codex `thread/compact/start`. */
  compactThread(sessionId: string, threadId: string): Promise<void>;
  /** Profile quota gauges from cutex; [] when unconfigured or the daemon predates the route. */
  profileQuota(profile: string, refresh?: boolean): Promise<QuotaGauge[]>;
  /** Usage-limit reset credits of the profile's account (cutex `profile-reset-credits`); null when the route is missing. */
  profileResetCredits(profile: string, refresh?: boolean): Promise<ResetCreditsView | null>;
  /** Use one reset credit (owner click after the confirm dialog only); the same key never uses a second one. */
  consumeResetCredit(profile: string, body: { idempotencyKey: string; creditId?: string | null }): Promise<ResetConsumeResult>;
  /** Automatic use of reset credits before expiry (cutex `profile-reset-credit-schedule`, Root only); null when the route is missing. */
  profileResetSchedule(profile: string): Promise<ResetScheduleView | null>;
  /** Save the policy against the revision shown (409: changed elsewhere; 400: invalid). */
  saveProfileResetSchedule(profile: string, body: { expectedRevision: number; policy: ResetSchedulePolicy }): Promise<ResetScheduleView | null>;
  /**
   * Mention grants v1 (cutex-client mentions/grants, management feature `mention-grants-v1`; the renderer calls none of these
   * without it). Refusals come back as `ok: false` with the host's `{code, retryable, chipId?, messageId?}`.
   * resolve: a pure preview of one chip on the recipient's host.
   */
  mentionGrantResolve(body: { recipient: import("@cutex-desktop/cutex-client/mentions").GrantAgent; resource: import("@cutex-desktop/cutex-client/mentions").GrantResource; actionId?: string }): Promise<import("@cutex-desktop/cutex-client/mentions").MentionGrantAnswer<import("@cutex-desktop/cutex-client/mentions").GrantPreview>>;
  /** On the resource's host when it is not the recipient's: a preparation the send then names (confers no right). */
  mentionGrantPrepare(body: { clientMessageId: string; actionId: string; intent: import("@cutex-desktop/cutex-client/mentions").GrantIntent }): Promise<import("@cutex-desktop/cutex-client/mentions").MentionGrantAnswer<import("@cutex-desktop/cutex-client/mentions").GrantPreparation>>;
  /** Roots (no parentId) or one root's children; `cursor` from the previous page. */
  mentionGrantList(query: { parentId?: string; state?: import("@cutex-desktop/cutex-client/mentions").GrantState; cursor?: string }): Promise<import("@cutex-desktop/cutex-client/mentions").MentionGrantAnswer<import("@cutex-desktop/cutex-client/mentions").GrantPage>>;
  mentionGrantGet(grantId: string): Promise<import("@cutex-desktop/cutex-client/mentions").MentionGrantAnswer<import("@cutex-desktop/cutex-client/mentions").Grant>>;
  mentionGrantRevoke(grantId: string, body: { actionId: string; expectedRevision: number }): Promise<import("@cutex-desktop/cutex-client/mentions").MentionGrantAnswer<import("@cutex-desktop/cutex-client/mentions").GrantRevokeResult>>;
  /** The durable receipt of a grant-bearing message (after an uncertain send; the timeline's record). */
  mentionGrantSubmission(messageId: string, recipientSessionId?: string): Promise<import("@cutex-desktop/cutex-client/mentions").MentionGrantAnswer<import("@cutex-desktop/cutex-client/mentions").GrantReceipt>>;
  /**
   * Stop-gap: native `account/rateLimits/read` on this agent's runtime (the `rateLimits` snapshot),
   * used only while cutex lacks `profile-quota-native`. null on any error.
   */
  readRateLimits(sessionId: string): Promise<Record<string, unknown> | null>;
  /**
   * cutex windows-sandbox-readiness: native `windowsSandbox/readiness` on this agent's runtime (its
   * native home's config as the runtime started with it). null on any error (older cutex, Claude
   * runtime, offline).
   */
  windowsSandboxReadiness(sessionId: string): Promise<WindowsSandboxReadiness | null>;
  /**
   * Native `windowsSandbox/setupStart {mode: "unelevated"}` on this agent's runtime (owner only; no
   * administrator rights; writes `[windows] sandbox = "unelevated"` to that agent's native home).
   * Answers `{started}`; the outcome arrives as the session's native `windowsSandbox/setupCompleted`.
   * The running thread keeps its sandbox level until the agent is relaunched.
   */
  setupWindowsSandbox(sessionId: string): Promise<{ started: boolean }>;
  quotaConfig(profile: string): Promise<QuotaConfigView>;
  putQuotaConfig(profile: string, patch: { preset?: QuotaConfigView["preset"]; primary?: QuotaReaderConfig; extras?: QuotaReaderConfig[] }): Promise<QuotaConfigView>;
  /** `/v2/capabilities`; null when the daemon predates it. */
  capabilities(): Promise<CapabilitiesView | null>;
  usage(query: { from?: string; to?: string; groupBy: UsageDimension[]; source?: UsageSourceFilter }): Promise<UsageReport | null>;
  /** `GET /v2/usage/sources` (usage-external-sources): extra usage directories with scan status; null on an older cutex. */
  usageSources(): Promise<UsageSourcesView | null>;
  /** `POST /v2/usage/sources`: add one (cutex starts a scan). 409 usage_source_overlaps_cutex when the directory holds runs cutex records itself. */
  addUsageSource(source: UsageSourceCreate): Promise<UsageSourceResult>;
  /** `PATCH /v2/usage/sources/{id}`. */
  patchUsageSource(id: string, patch: UsageSourcePatch): Promise<UsageSourceResult>;
  /** `DELETE /v2/usage/sources/{id}[?purge=true]`: purge also drops its imported rows. */
  deleteUsageSource(id: string, purge: boolean): Promise<UsageSourceDeleteResult>;
  /** `POST /v2/usage/sources/{id}/rescan` (202; the scan runs in the background). */
  rescanUsageSource(id: string): Promise<UsageSourceResult>;
  usagePrices(): Promise<UsagePrices>;
  /** cutex `usage-price-periods`: the price period now (DeepSeek off-peak) for a profile / model; null without the route. */
  usagePricePeriods(query: { profile?: string | null; model?: string | null }): Promise<import("./pricePeriods").PricePeriods | null>;
  putUsagePrices(prices: UsagePrices): Promise<UsagePrices>;
  /** `GET /v2/usage/quota-history` (capability `usage-ledger`): a profile's quota snapshots by local day; null when the route is missing. */
  quotaHistory(query: { profile: string; from: string; to: string }): Promise<QuotaHistory | null>;
  /** `GET /v2/usage/quota-attribution` (capability `quota-attribution`, design 052): who used a window; null when the route is missing. */
  quotaAttribution(query: { profile: string; window: string }): Promise<QuotaAttribution | null>;
  /** `GET /v2/human/preferences/guides` (guides.preferences): the owner's 全部跳过, shared across their devices. */
  guidesPreferences(): Promise<GuidesPreferences>;
  /** `PUT /v2/human/preferences/guides` (owner-full): `skippedThrough` null resets it. */
  putGuidesPreferences(skippedThrough: string | null): Promise<GuidesPreferences>;
  fsDir(scope: WorkspaceScope, path: string): Promise<FsDir>;
  fsFile(scope: WorkspaceScope, path: string, maxBytes?: number, offset?: number): Promise<FsFile>;
  /** `GET /v2/fs/file` (fs-file-read): any absolute path on the active host (owner-only), same body as `fsFile`. */
  hostFile(path: string, maxBytes?: number, offset?: number): Promise<FsFile>;
  fsSearch(scope: WorkspaceScope, q: string, limit?: number): Promise<{ query: string; results: { path: string; score: number }[] }>;
  gitStatus(scope: WorkspaceScope): Promise<GitStatus>;
  gitDiff(scope: WorkspaceScope, path?: string, staged?: boolean): Promise<{ path: string | null; staged: boolean; diff: string; truncated: boolean }>;
  /** Start watching a workspace root; changes arrive as `workspaceChanged`. Returns a watch id. */
  watchWorkspace(scope: WorkspaceScope): Promise<string>;
  unwatchWorkspace(watchId: string): Promise<void>;
  terminalList(scope: WorkspaceScope): Promise<TerminalSummary[]>;
  terminalCreate(scope: WorkspaceScope, cols: number, rows: number): Promise<TerminalSummary>;
  /** Stream output as `terminalOutput` events, replaying the scrollback first. */
  terminalAttach(terminalId: string): Promise<void>;
  terminalDetach(terminalId: string): Promise<void>;
  terminalInput(terminalId: string, data: string): Promise<void>;
  terminalResize(terminalId: string, cols: number, rows: number): Promise<void>;
  terminalKill(terminalId: string): Promise<void>;
  /** cutex `POST /v2/codex/requests`: allowlisted global codex config / MCP / skills / hooks methods on the shared CODEX_HOME. Throws on native errors. */
  codexRequest(method: string, params?: unknown): Promise<unknown>;
  /** `GET /v2/codex/skills/archive` (skills-archive): archived user skills, newest first; null on an older cutex. */
  skillArchives(): Promise<SkillArchiveList | null>;
  /** `POST /v2/codex/skills/archive`: move a user skill (its `path` from skills/list) into the archive. Refusals (409 skill_not_archivable …) come back as `ok: false`. */
  archiveSkill(path: string): Promise<SkillArchiveResult>;
  /** `POST /v2/codex/skills/archive/{id}/restore`: move it back (409 skill_name_taken when its place is taken). */
  restoreSkill(archiveId: string): Promise<SkillArchiveResult>;
  /** `GET /v2/runtime-skills?runtime=` (runtime-skills; dsh / kimi behind their own flags): the host's skills of one runtime, owner only. */
  runtimeSkills(runtime: SkillRuntime): Promise<RuntimeSkillsAnswer>;
  /** `POST /v2/runtime-skills/copy/preview` (runtime-skill-copy): what copying a personal skill to the other runtime would do. */
  previewSkillCopy(selection: SkillCopySelection): Promise<SkillCopyPreviewAnswer>;
  /** `POST /v2/runtime-skills/copy`: apply a preview (its token, a stable action id, the confirm phrase for writes). */
  copySkill(request: SkillCopyRequest): Promise<SkillCopyAnswer>;
  /** `GET /v2/codex/managed-mcp`: MCP servers cutex injects at launch, with tool lists. null on older cutex. */
  managedMcp(): Promise<{ servers: { name: string; configured?: boolean; approvalMode: string; toolsSource: string; tools: { name: string; description: string }[] | null }[] } | null>;
  /** `POST /v2/human/agents` (human-create-agent): new agent, optionally in a project and started. */
  /** `effortFallback` (cutex agent-create-effort-fallback): the profile default effort the model does not offer was replaced. */
  /** `profile: "auto:<providerFamily>"` (cutex profile-auto-pick): cutex picks the profile; `profilePick` says which and why. */
  /** `avatarMode` (cutex human-agent-avatar-mode, r318): inherit = 跟随 Profile, fixed = the face written right after; omitted = the old default. */
  createAgent(request: { name: string; avatarMode?: "inherit" | "fixed"; projectId?: string; cwd?: string; profile?: string; variantId?: string; start: boolean; launch?: LaunchOverrides; /** cutex agent-memory-injection: false = no project memory (sent only when false). */ memoryInjection?: boolean; /** managed-worktrees-create-v1: a new linked worktree at this committed base (cutex-client/worktrees). */ worktree?: { baseSha: string }; /** The operation's identity: the renderer keeps it across retries of the same payload (cutex-client RequestIdentity). Absent: a new one. */ requestId?: string }): Promise<{ cutexSessionId: string; effortFallback?: EffortFallback | null; profilePick?: import("./profileAutoPick").ProfilePick | null; /** runtime-create-permissions-v1: what the runtime does instead of the resolved sandbox / approval. */ permissionFallback?: string | null }>;
  /** `GET /v2/profile-auto-pick` (cutex profile-auto-pick): per-provider ranking of the opted-in profiles, nothing created. */
  profileAutoPick(query: { provider?: string | null; model?: string | null; effort?: string | null }): Promise<import("./profileAutoPick").AutoPickPreview>;
  /** Owner abandon of an unfinished agent_create (cutex agent-create-abandon); `dryRun` lists what would be removed. */
  abandonAgentCreate(actionId: string, dryRun: boolean): Promise<CreateAbandonResult>;
  /** `POST /v2/human/sessions` (human-create-session): quick chat; without cwd cutex makes a scratch dir. */
  createHumanSession(request: { cwd?: string; profile?: string; variantId?: string; displayName?: string; start: boolean; launch?: LaunchOverrides }): Promise<{ cutexSessionId: string }>;
  /** `POST /v2/human/agents/{id}/rename` (formal-agent-name-rename-v1): the agent's own name; refusals and transport errors come back as `ok: false`. */
  renameFormalAgent(cutexSessionId: string, request: import("./agentRename").FormalRenameRequest): Promise<import("./agentRename").FormalRenameResult>;
  /** `POST /v2/human/sessions/{id}/promote` (quick-chat-promote-v1): quick chat → agent; refusals and transport errors come back as `ok: false`. */
  promoteQuickChat(cutexSessionId: string, request: import("./quickChatPromote").PromoteRequest): Promise<import("./quickChatPromote").PromoteResult>;
  /** `GET /v2/worktrees` (managed-worktrees-ownership-v1): this daemon's registered checkouts of a project or a session. */
  worktrees(filter: import("@cutex-desktop/cutex-client/worktrees").WorktreeFilter): Promise<import("@cutex-desktop/cutex-client/worktrees").WorktreeRow[]>;
  /** `POST /v2/worktrees/external`: register a member's own checkout (external ownership, no removal rights). */
  registerExternalWorktree(request: import("@cutex-desktop/cutex-client/worktrees").ExternalWorktreeRequest): Promise<import("@cutex-desktop/cutex-client/worktrees").WorktreeRow>;
  /** `GET /v2/human/agents/{id}/name-history`: permanent rename log, newest first. */
  formalNameHistory(cutexSessionId: string, before: number | null): Promise<import("./agentRename").NameHistoryPage>;
  /** Per-native-thread attention level (cutex /v2/notifications/session; the TUI's Alt+N). */
  notificationLevel(threadId: string): Promise<NotificationLevel>;
  setNotificationLevel(threadId: string, level: NotificationLevel): Promise<NotificationLevel>;
  /** cutex `services`: registry of web services agents started. */
  services(): Promise<ServicesList>;
  /** services-eligible-owners: candidates of this service’s own daemon, including hidden sessions. */
  serviceEligibleOwners(slug: string): Promise<import("./serviceOwners").EligibleServiceOwners>;
  registerService(request: ServiceRegisterRequest): Promise<ServiceView>;
  patchService(slug: string, patch: ServicePatch): Promise<ServiceView>;
  deleteService(slug: string): Promise<void>;
  serviceAction(slug: string, action: "start" | "stop" | "restart" | "archive" | "restore"): Promise<ServiceView>;
  /** Starts an on-demand service if needed; returns the URL to open. */
  openService(slug: string): Promise<{ url: string; localUrl: string }>;
  serviceLogs(slug: string, tail?: number): Promise<{ text: string }>;
  /** service-notifications-v1 (owner): one service's notification settings (shared/serviceNotifications.ts). */
  serviceNotificationSettings(slug: string): Promise<import("./serviceNotifications").ServiceNotificationConfiguration>;
  setServiceNotificationSettings(slug: string, settings: import("./serviceNotifications").ServiceNotificationSettings): Promise<import("./serviceNotifications").ServiceNotificationConfiguration>;
  /** service-notifications-v1 (owner): the host's short history, newest first (`before` pages older). */
  serviceNotificationHistory(query: import("./serviceNotificationQueries").ServiceNotificationHistoryQuery): Promise<import("./serviceNotifications").ServiceNotificationPage>;
  /** `PATCH /v2/services` (root): registry settings (shared/servicesSettings.ts); returns the resulting settings. */
  patchServicesSettings(patch: ServicesSettingsPatch): Promise<ServicesSettings>;
  /** profile-login: account state of a Codex profile; null when unsupported (Claude, older cutex). */
  profileAccount(profile: string): Promise<ProfileAccountView | null>;
  /** ChatGPT: returns a pending login with authUrl (open it in the browser). API key: final status. */
  profileLogin(profile: string, request: { type: "chatgpt" } | { type: "apiKey"; apiKey: string }): Promise<ProfileLogin>;
  profileLoginStatus(profile: string, loginId: string): Promise<ProfileLogin>;
  profileLoginCancel(profile: string, loginId: string): Promise<ProfileLogin>;
  profileLogout(profile: string): Promise<ProfileAccountView>;
  listProfiles(): Promise<{ defaultProfile: string | null; profiles: ProfileItem[] } | null>;
  getProfile(profile: string): Promise<ProfileDetail>;
  patchProfile(profile: string, patch: ProfilePatch): Promise<ProfilePatchResult>;
  /** cutex `profile-avatar`: a profile's picture / intro portrait as a data: URL (null: none / older cutex). */
  profileImage(profileId: string, kind: ProfileImageKind): Promise<{ dataUrl: string; etag: string | null } | null>;
  /** cutex `profile-avatar`: upload (data: URL) / remove (null) → the stored ETag; refusals throw. */
  putProfileImage(profileId: string, kind: ProfileImageKind, dataUrl: string | null): Promise<{ etag: string | null }>;
  /**
   * Profile lifecycle. The UI only calls these when cutex advertises `profile-create` /
   * `profile-duplicate` / `profile-delete`. A duplicate carries no credentials.
   */
  createProfile(request: ProfileCreateBody): Promise<ProfileDetail>;
  /** `POST /v2/profiles/{p}/variants` (profile-runtime-variants); 409 variant_runtime_unsupported / variant_exists come back as a refusal. */
  addProfileVariant(profile: string, request: VariantAddRequest): Promise<VariantResult>;
  /** `PATCH /v2/profiles/{p}/variants/{v} {defaults}`: new agents only. */
  patchProfileVariant(profile: string, variantId: string, defaults: Partial<VariantDefaults>): Promise<VariantResult>;
  /** `DELETE /v2/profiles/{p}/variants/{v}`; 409 variant_in_use (count) / primary_variant_not_removable come back as a refusal. */
  deleteProfileVariant(profile: string, variantId: string): Promise<{ ok: true; defaultVariant: string | null; profile?: ProfileDetail } | { ok: false; error: CutexRefusal }>;
  /** `GET /v2/profile-presets` (feature profile-create): API-key providers; null when the host has no such route. */
  profilePresets(): Promise<ProfilePreset[] | null>;
  /** Resolves on CLI exit, not spawn. Confirm account status before creating a profile. */
  startDefaultClaudeLogin(): Promise<boolean | "timeout" | "backendRootConflict">;
  cancelDefaultClaudeLogin(): Promise<void>;
  profileLoginHints(): Promise<import("./firstChat").LoginHints | null>;
  checkProfileKey(request: import("./firstChat").KeyCheckRequest): Promise<import("./firstChat").KeyCheck | null>;
  duplicateProfile(profile: string, name: string): Promise<ProfileDetail>;
  /** cutex `profile-import-cc-switch` (owner): CC Switch's providers on the host, without keys; null when the host has no such route. */
  ccSwitchImportList(): Promise<CcSwitchImportList | null>;
  /** cutex `profile-import-cc-switch` (owner): make profiles from CC Switch providers (cutex copies their keys; at most 50). */
  ccSwitchImport(items: CcSwitchImportItem[]): Promise<CcSwitchImportResult>;
  /**
   * Refusals (`profile_in_use` with the agents, `profile_is_default`) come back as a result.
   * `archived: "detach"` (cutex profile-delete-detach-archived): archived agents no longer refuse;
   * cutex clears their profile (a restore uses the default profile). Active ones still refuse.
   */
  deleteProfile(profile: string, options?: { archived?: "detach" }): Promise<MutationResult>;
  accountCleanup(request: import("./accountCleanup").CleanupRequest): Promise<import("./accountCleanup").CleanupReply>;
  profileModels(profile: string): Promise<ProfileModelsView>;
  discoverModels(profile: string): Promise<ProfileModelsView>;
  patchModel(profile: string, modelId: string, patch: CatalogModelPatch): Promise<ProfileModelsView>;
  deleteModel(profile: string, modelId: string): Promise<ProfileModelsView>;
  resetModel(profile: string, modelId: string): Promise<ProfileModelsView>;
  getSettings(): Promise<GlobalSettings>;
  /** `PATCH /v2/settings {agentSecurity}` (features agent-project-boundary / agent-external-grants). */
  patchAgentSecurity(patch: AgentSecurityPatch): Promise<GlobalSettings>;
  /** `GET /v2/approvals?state=` (feature owner-approvals); null when the daemon predates it. */
  approvals(state: "pending" | "all"): Promise<ApprovalRecord[] | null>;
  /** S10: one bounded page; older hosts keep their original list behavior. */
  approvalsPage(state: "pending" | "all", query?: OwnerStorePageQuery): Promise<ApprovalPage<ApprovalRecord> | null>;
  /** `POST /v2/approvals/{id}/approve|deny`; `approval_not_found` / `approval_not_pending` come back as a refusal. */
  /** `projectCreation`: r307 the owner's selection approving a personal assistant's project creation (approve only). */
  decideApproval(approvalId: string, decision: ApprovalDecision, note?: string, origin?: ApprovalDecisionOrigin, projectCreation?: PaProjectCreationSelection): Promise<ApprovalDecisionResult>;
  /** Root-only design 047 API. Null on older daemons; callers must capability-gate every use. */
  approvalRules(): Promise<ApprovalRulesView | null>;
  confirmApprovalRule(rule: ApprovalRuleDraft, typedPhrase: string): Promise<{ confirmationToken: string; requiredPhrase: string; expiresInSeconds: number }>;
  createApprovalRule(expectedRevision: number, rule: ApprovalRuleDraft, confirmationToken?: string): Promise<ApprovalRuleMutation>;
  patchApprovalRule(ruleId: string, expectedRevision: number, rule: ApprovalRuleDraft, confirmationToken?: string): Promise<ApprovalRuleMutation>;
  deleteApprovalRule(ruleId: string, expectedRevision: number): Promise<ApprovalRuleMutation>;
  approvalRuleAudit(cursor?: number, limit?: number): Promise<ApprovalRuleAuditPage>;
  /** `GET /v2/runtime-packages` (feature runtime-package-upgrade, root); null when the daemon predates it.
   *  `includeArchived`: archived agents too (only where the host has runtime-upgrade-archived-v1). */
  runtimePackages(includeArchived?: boolean): Promise<RuntimePackagesView | null>;
  /** `GET /v2/runtime-packages/runs/{runId}`; null when unknown or the daemon predates it. */
  runtimePackageRun(runId: string): Promise<RuntimePackageRun | null>;
  /** `POST /v2/runtime-packages/runs {all: true}` (or the explicitly retried agentIds) (busy agents are skipped by cutex); 4xx (run_in_progress, …) come back as a refusal. */
  startRuntimePackageRun(agentIds?: string[], includeArchived?: boolean): Promise<RuntimePackageRunResult>;
  /** `POST /v2/runtime-packages/runs/{runId}/revert {}` (all moved items); 4xx come back as a refusal. */
  revertRuntimePackageRun(runId: string, agentIds?: string[]): Promise<RuntimePackageRunResult>;
  /** `GET /v2/director-rotations?projectId=` newest first (feature owner-rotation, root); null when the daemon predates it. */
  directorRotations(projectId: string): Promise<DirectorRotation[] | null>;
  /** `GET /v2/director-rotations/{id}`; null when unknown or the daemon predates it. */
  directorRotation(rotationId: string): Promise<DirectorRotation | null>;
  /** `POST /v2/director-rotations`; 4xx (rotation_in_progress, stale_project_authority, …) come back as a refusal. */
  startDirectorRotation(request: DirectorRotationStart): Promise<DirectorRotationResult>;
  /** `POST /v2/director-rotations/{id}/cancel` (only before the successor is created). */
  cancelDirectorRotation(rotationId: string): Promise<DirectorRotationResult>;
  /** `POST /v2/director-rotations/{id}/continue`: stop waiting for the handoff note. */
  continueDirectorRotation(rotationId: string): Promise<DirectorRotationResult>;
  /** agent-bus-message-settlement-v1: owner follow-up close. Never auto-retry an uncertain write. */
  delegationUpgradeSnapshot(projectId: string, cursor?: string): Promise<import("./delegationUpgradePreview").UpgradeSnapshot>;
  delegationUpgradeAction(projectId: string, action: import("./delegationUpgradePreview").UpgradeAction): Promise<import("./delegationUpgradePreview").UpgradeResult>;
  delegationUpgradeApproval(approvalId: string): Promise<import("./delegationUpgradePreview").UpgradeApprovalRead>;
  /** One delegation's 允许继续 permission (tree node rooted at it); null when this host cannot say. */
  delegationContinuationResume(projectId: string | null, askId: string): Promise<import("./delegationUpgradePreview").ContinuationResumeRead | null>;
  /** r296 pending continuation approvals of a project (null: project-less); [] on hosts without delegation-continuation-approval-v1. */
  delegationContinuationApprovals(projectId: string | null): Promise<import("./delegationUpgradePreview").ContinuationApprovalRead[]>;
  /** r296 owner decision (approve / deny with reason) on one continuation approval; main re-reads it first. */
  delegationContinuationDecision(projectId: string | null, request: import("./delegationUpgradePreview").ContinuationDecisionRequest): Promise<Pick<import("./delegationUpgradePreview").UpgradeResult, "effectState" | "receipt">>;
  delegationRoutingApprovals(projectId: string): Promise<import("./delegationUpgradePreview").UpgradeApprovalRead[]>;
  delegationUpgradeOperation(actionId: string): Promise<import("./delegationUpgradePreview").UpgradeOperationLookup>;
  delegationRetirementReview(projectId: string, request: import("./delegationUpgradePreview").PermanentRetirementReviewRequest): Promise<import("./delegationUpgradePreview").PermanentRetirementReview>;
  closeBusMessage(request: import("@cutex-desktop/protocol").MessageSettlementCloseRequest): Promise<MessageSettlementCloseResult>;
  /** New-cap owner discovery: collect current server evidence for this exact ID; never resends. */
  busMessageEvidence(request: { messageId: string }): Promise<MessageSettlementEvidenceResult>;
  /** `GET /v2/agent-bus/stuck-messages?minAgeSecs=`; null on older daemons. */
  stuckBusMessages(minAgeSecs: number): Promise<StuckBusView | null>;
  /** `POST /v2/agent-bus/stuck-messages/discard` (the reason is fixed in main); 4xx (message_not_found, message_protected, message_not_discardable, …) come back as a refusal. */
  discardStuckBusMessage(request: StuckBusDiscardRequest): Promise<StuckBusDiscardResult>;
  /** agent-bus-owner-end-followup-v1 `POST /v2/agent-bus/stuck-messages/end-follow-up`: 结束跟进 without evidence
   *  (settlement outcome unconfirmed, by owner). Older hosts refuse (owner_disposition_unsupported). Never auto-retried. */
  messageEndFollowUp(request: import("./ownerDispositions").MessageEndFollowUpRequest): Promise<import("./ownerDispositions").MessageEndFollowUpResult>;
  /** `GET /v2/runtimes` (feature runtimes-view) as cutex sends it (shared/runtimes.ts adapts it); null when the daemon predates it. */
  runtimes(): Promise<RuntimesWire | null>;
  runtimePrunePlan(): Promise<RuntimePrunePlan>;
  /** Drops this host's plan reads still waiting (Settings closed, or the renderer gave up). */
  cancelRuntimePrunePlan(): void;
  /** 提示词增强: `POST /v2/text-rewrite` (feature text-rewrite-v1, shared/textRewrite.ts). Never retried; failures come back as a result. */
  textRewrite(request: import("./textRewrite").TextRewriteRequest): Promise<import("./textRewrite").TextRewriteResult>;
  /** Drops that call: main aborts the request, which closes the connection and cancels it in cutex. */
  cancelTextRewrite(requestId: string): void;
  /** 输入优化 v2 (feature text-rewrite-v2, shared/textRewriteV2.ts): one template call; cancelled by cancelTextRewrite. */
  structuredTextRewrite(request: import("./textRewriteV2").StructuredRewriteRequest): Promise<import("./textRewriteV2").StructuredRewriteResult>;
  /** The host's rewrite templates (built-ins first). Owner only; errors throw like other Management calls. */
  textRewriteTemplates(): Promise<import("./textRewriteV2").RewriteTemplate[]>;
  createTextRewriteTemplate(input: import("./textRewriteV2").RewriteTemplateCreate): Promise<import("./textRewriteV2").RewriteTemplate>;
  /** Built-ins accept only `route` (null restores the default; r298: follow the global order). */
  patchTextRewriteTemplate(id: string, patch: import("./textRewriteV2").RewriteTemplatePatch): Promise<import("./textRewriteV2").RewriteTemplate>;
  deleteTextRewriteTemplate(id: string): Promise<void>;
  /** r298 (text-rewrite-global-route): the global Profile order that templates without their own route follow. */
  textRewriteRoute(): Promise<import("./textRewriteV2").RewriteTemplateRoute>;
  patchTextRewriteRoute(route: import("./textRewriteV2").RewriteTemplateRoute): Promise<import("./textRewriteV2").RewriteTemplateRoute>;
  /** 功能 Profile (cutex feature-profiles, shared/featureProfiles.ts): app-feature endpoints, never agents'. Owner only.
   *  The key is write-only: sent on create / replace, never returned (rows carry `keyPresent`). */
  featureProfiles(): Promise<import("./featureProfiles").FeatureProfileListView>;
  createFeatureProfile(input: import("./featureProfiles").FeatureProfileCreate): Promise<import("./featureProfiles").FeatureProfile>;
  patchFeatureProfile(id: string, patch: import("./featureProfiles").FeatureProfilePatch): Promise<import("./featureProfiles").FeatureProfile>;
  deleteFeatureProfile(id: string): Promise<void>;
  /** 测试连接 (feature-profile-test-v1): a saved row by ID, or an unsaved draft with the typed key (never saved or
   *  returned). Resolves with the result of a completed test; HTTP errors throw like other Management calls. */
  testFeatureProfile(request: import("./featureProfiles").FeatureProfileTestRequest): Promise<import("./featureProfiles").FeatureProfileTestResult>;
  /** `discardUndo` (runtime-prune-undo-v1): give up the undo records that alone keep these versions, then delete. */
  pruneRuntimes(ids: string[], options?: { discardUndo?: boolean }): Promise<RuntimePruneResult>;
  /** `GET /v2/claude/accounts` (feature claude-accounts); null when the daemon predates it. */
  claudeAccounts(): Promise<ClaudeAccountList | null>;
  /** `POST /v2/claude/accounts` (validated in main; an API account may carry the write-only `apiKey`); 4xx come back as a refusal. */
  createClaudeAccount(request: ClaudeAccountCreate): Promise<ClaudeAccountResult>;
  /** `PATCH /v2/claude/accounts/{id} {label}`; 4xx (label taken, default, not found) come back as a refusal. */
  renameClaudeAccount(id: string, label: string): Promise<ClaudeAccountResult>;
  /** `PATCH /v2/claude/accounts/{id} {apiKey}`: set / replace an API account's key (write-only, never read back). */
  setClaudeAccountKey(id: string, apiKey: string): Promise<ClaudeAccountResult>;
  /** `DELETE /v2/claude/accounts/{id}` (home kept); 409 claude_account_in_use etc. come back as a refusal. */
  deleteClaudeAccount(id: string): Promise<ClaudeAccountRemoveResult>;
  /** `POST /v2/claude/accounts/{id}/status`: cutex runs `claude auth status` (subscription) or checks the stored key (api). */
  checkClaudeAccount(id: string): Promise<ClaudeAccountResult>;
  /** `GET /v2/antigravity/status` (feature antigravity-runtime-profiles, owner-only); null when the daemon predates it. */
  antigravityStatus(): Promise<import("./antigravity").AntigravityStatus | null>;
  /** `POST /v2/antigravity/status/refresh {}`: cutex runs the official CLI check on the host (no login prompt). */
  refreshAntigravityStatus(): Promise<import("./antigravity").AntigravityRefreshResult>;
  /** `GET /v2/kimi/accounts` (feature kimi-accounts); null when the daemon predates it. */
  kimiAccounts(): Promise<KimiAccountList | null>;
  /** `POST /v2/kimi/accounts {label, region?}`; 4xx (label taken…) come back as a refusal. */
  createKimiAccount(request: { label: string; region?: KimiRegion }): Promise<KimiAccountResult>;
  /** `PATCH /v2/kimi/accounts/{id} {label}`. */
  renameKimiAccount(id: string, label: string): Promise<KimiAccountResult>;
  /** `DELETE /v2/kimi/accounts/{id}` (home kept); 409 kimi_account_in_use comes back as a refusal. */
  deleteKimiAccount(id: string): Promise<KimiAccountRemoveResult>;
  /** `POST /v2/kimi/accounts/{id}/status`: cutex re-reads the local credential metadata (no network). */
  checkKimiAccount(id: string): Promise<KimiAccountResult>;
  /** `POST /v2/kimi/accounts/{id}/logout`: cutex writes Kimi's revoked tombstone (running agents stop at their next request). */
  logoutKimiAccount(id: string): Promise<KimiAccountResult>;
  /** `POST /v2/kimi/accounts/{id}/login`: cutex starts `kimi login` (device code) and answers with the URL / code. */
  startKimiLogin(id: string): Promise<KimiLoginResult>;
  /** `GET /v2/kimi/accounts/{id}/login/{loginId}` (poll). */
  kimiLogin(id: string, loginId: string): Promise<KimiLoginResult>;
  /** `DELETE /v2/kimi/accounts/{id}/login/{loginId}`. */
  cancelKimiLogin(id: string, loginId: string): Promise<KimiLoginResult>;
  /** `GET /v2/profiles/{p}/quota` with `source` + `nativeQuota` (Claude account windows / API usage); null when the route is missing. */
  profileQuotaDetail(profile: string, options?: { cacheOnly?: boolean }): Promise<ProfileQuotaDetail | null>;
  patchSettings(patch: Partial<GlobalSettings>): Promise<GlobalSettings & { restartRequired: string[] }>;
  /** `PATCH /v2/settings {proxy}` (cutex `proxy-modes`; 403 `proxy_owner_credential_required` on a paired device). */
  patchProxySettings(patch: HostProxyPatch): Promise<GlobalSettings>;
  /** `GET /v2/settings/project-workspace-root` (feature project-workspace-root). */
  projectWorkspaceRoot(): Promise<ProjectWorkspaceRootView>;
  /** `PUT /v2/settings/project-workspace-root {root}`, owner only; null = back to the default. */
  setProjectWorkspaceRoot(root: string | null): Promise<ProjectWorkspaceRootView>;
  /** `PATCH /v2/settings {newThreadDefaults}` (feature new-thread-defaults); a null field = back to built-in. */
  patchNewThreadDefaults(patch: NewThreadDefaultsPatch): Promise<GlobalSettings & { restartRequired: string[] }>;
  /**
   * `POST /v2/pairing-codes` (feature device-pairing; loopback, which includes the SSH tunnel). `scope`
   * (cutex `device-scope`; omitted = full). Throws; owner-local-only hosts refuse a paired device's
   * token with `owner_local_only` (shared/users.ts accessRefusalOf(error, {action: "pairingCode"})).
   */
  /** `includeTailnet` (r327): also put this host's Tailscale addresses in the QR; omitted = none. */
  createPairingCode(label?: string, userId?: string, scope?: import("./users").DeviceScope, includeTailnet?: boolean): Promise<PairingCodeView>;
  /** Pairing v2 owner list (`GET /v2/pairing/invites`, owner-local). Refusals as values. */
  pairingInvites(): Promise<import("./users").UsersResult<PairingInviteView[]>>;
  /** Pairing v2: a 5-minute invite for this user / scope (owner-local). */
  createPairingInvite(options: { userId?: string; scope?: import("./users").DeviceScope; label?: string; deviceId?: string; includeTailnet?: boolean }): Promise<import("./users").UsersResult<CreatedPairingInviteView>>;
  /** 中继开通: pending enrollments (`GET /v2/relay/enrollments`; owner). Refusals as values. */
  relayEnrollments(): Promise<import("./users").UsersResult<RelayEnrollmentView[]>>;
  /** 中继开通: native confirm with code + fingerprints, a second read, then `POST /v2/relay/certificates` for exactly that row. */
  approveRelayEnrollment(shown: RelayEnrollmentPick, texts: RelayApproveTexts): Promise<RelayApproveResult>;
  /** Issued relay certificates (`GET /v2/relay/certificates`, no PEM). */
  relayCertificates(): Promise<import("./users").UsersResult<RelayCertificateView[]>>;
  /** Native confirm, then `DELETE /v2/relay/certificates/{id}`. */
  revokeRelayCertificate(certificateId: string, texts: RelayRevokeTexts): Promise<RelayRevokeResult>;
  /** 公网扫码配对 (`relay-pairing-switch-v1`, owner-local): `GET /v2/relay/pairing`. Refusals as values. */
  relayPairing(): Promise<import("./users").UsersResult<RelayPairingStatusView>>;
  /** 公网扫码配对 on / off (`POST /v2/relay/pairing` {enabled}); no restart. Refusals (bootstrap_not_configured, bootstrap_bind_unavailable, bootstrap_unavailable, owner_local_only) as values. */
  setRelayPairing(enabled: boolean): Promise<import("./users").UsersResult<RelayPairingStatusView>>;
  /** Pairing v2: cancel an invite that is not approved yet. */
  cancelPairingInvite(inviteId: string): Promise<import("./users").UsersResult<null>>;
  /**
   * Pairing v2: allow the device that applied to this invite. Main re-reads the host's list, checks it is still
   * `requestId`, and for a full-control device asks the owner in a native dialog showing the 6-digit code; then
   * approves with the code the host listed (the renderer never sends one).
   */
  approvePairingRequest(inviteId: string, requestId: string, texts: PairingApproveTexts): Promise<PairingApproveResult>;
  /** Pairing v2: refuse it. */
  denyPairingRequest(inviteId: string, requestId: string): Promise<import("./users").UsersResult<null>>;
  /** `GET /v2/client-tokens` (client + device tokens, metadata only). */
  clientTokens(): Promise<ClientTokenView[]>;
  /** `DELETE /v2/client-tokens/{id}`. */
  revokeClientToken(tokenId: string): Promise<void>;
  /** `PATCH /v2/client-tokens/{id}` `{name}` (cutex `client-token-rename`, owner): null / blank clears the name. */
  renameClientToken(tokenId: string, name: string | null): Promise<{ tokenId: string; ownerName: string | null }>;
  /**
   * `PATCH /v2/client-tokens/{id}` `{name?, scope?}` (cutex `client-token-rename` / `device-scope`, full
   * owner): refusals (invalid_scope, invalid_client_token_name, client_token_not_found, device_scope_denied) as values.
   */
  updateClientToken(tokenId: string, patch: import("./users").ClientTokenUpdate): Promise<UsersResult<import("./users").ClientTokenUpdated>>;
  /** cutex `owner-device-notice`: `GET /v2/users/owner/new-devices` (unacknowledged owner devices); null: older cutex. */
  ownerNewDevices(): Promise<UsersResult<import("./users").OwnerNewDevice[] | null>>;
  /** cutex `owner-device-notice`: `POST /v2/users/owner/new-devices/{tokenId}/ack` (full owner; idempotent). */
  ackOwnerNewDevice(tokenId: string): Promise<UsersResult<import("./users").OwnerDeviceAck>>;
  /** Design 061 (cutex `attention-state-v1`): `GET /v2/attention`, the owner person's read / 需要你 state; main then forwards its `attentionChanged` events. */
  attention(): Promise<import("./attention").AttentionResult<import("./attention").AttentionSnapshot>>;
  /** `POST /v2/attention/read`: exactly these replies were on screen (snapshot tokens, ≤ 100). */
  attentionRead(reads: readonly { agentId: string; through: string }[]): Promise<import("./attention").AttentionResult<{ changed: number }>>;
  /** `POST /v2/attention/dismiss`: hide these 需要你 items for the person on every device (snapshot keys, ≤ 100). */
  attentionDismiss(items: readonly { agentId: string; itemKey: string }[]): Promise<import("./attention").AttentionResult<{ changed: number }>>;
  /**
   * cutex `client-remote-close`: `GET /v2/clients` — the desktops registered on this host (the owner sees
   * all, other users their own); `self` marks this desktop instance. Refusals as values.
   */
  onlineClients(): Promise<import("./remoteClose").RemoteCloseResult<import("./remoteClose").OnlineClientView[]>>;
  /** cutex `client-remote-close`: `POST /v2/clients/{instanceId}/close`; client_close_forbidden / remote_close_disabled / client_not_found as values. */
  closeOnlineClient(instanceId: string): Promise<import("./remoteClose").RemoteCloseResult<{ instanceId: string; state: import("./remoteClose").ClientState }>>;
  userInstructions(): Promise<UserInstructions>;
  /** `GET /v2/sessions/{id}/harness` (feature agent-harness, root token). */
  agentHarness(sessionId: string): Promise<AgentHarnessPreview>;
  /** `GET /v2/sessions/{id}/claude-code` (feature claude-code-sources, root token; Claude agents). */
  claudeCodeSources(sessionId: string): Promise<ClaudeCodeSources>;
  /** `GET /v2/sessions/{id}/claude-runtime` (cutex `claude-runtime-repin`, root; Claude agents): pin, selected runtime, dry run. */
  claudeRuntime(sessionId: string): Promise<ClaudeRuntimeView>;
  /**
   * `POST /v2/sessions/{id}/claude-runtime/repin` `{target}` (owner): move a Claude agent to the selected runtime
   * (`target` = the release the dialog showed); a refusal (409 claude_repin_refused, claude_runtime_changed, …) as `ok: false`.
   */
  repinClaudeRuntime(sessionId: string, target: string): Promise<ClaudeRepinResult>;
  /** `GET /v2/sessions/{id}/acp-runtime` (cutex r329 `acp-runtime-repin`; Antigravity / Kimi / DSH agents). */
  acpRuntime(sessionId: string): Promise<AcpRuntimeView>;
  /** `POST /v2/sessions/{id}/acp-runtime/repin` `{target, requestId?}` (owner); a refusal (409 acp_runtime_changed, acp_repin_refused, …) as `ok: false`. */
  repinAcpRuntime(sessionId: string, target: string, requestId?: string): Promise<AcpRepinResult>;
  /**
   * `GET /v2/sessions/{id}/skills` (cutex `claude-session-skills`, root): a Claude agent's managed skills in
   * the Codex `skills/list` shape (works while its runtime is offline).
   */
  sessionSkills(sessionId: string): Promise<unknown>;
  /** Claude adapter `claude/model/status` (modelObservation): the model that actually answered; null when offline. */
  claudeModelStatus(sessionId: string, threadId: string): Promise<unknown>;
  /** `GET /v2/sessions/{id}/fork-reminder` (feature session-fork-reminder, owner): shared/forkReminder ForkReminderView. */
  forkReminder(sessionId: string): Promise<unknown>;
  /** `PUT /v2/sessions/{id}/fork-reminder`: `{actionId, reminderDismissed}` → ForkReminderReceipt. */
  setForkReminder(sessionId: string, body: import("./forkReminder").ForkReminderPut): Promise<unknown>;
  /** `GET /v2/sessions/{id}/sandbox-extras` (feature session-sandbox-extras, owner). */
  sessionSandboxExtras(sessionId: string): Promise<SessionSandboxExtras>;
  /** `PATCH /v2/sessions/{id}/sandbox-extras`: store + apply to the running thread (next turn). */
  setSessionSandboxExtras(sessionId: string, patch: SessionSandboxExtrasPatch): Promise<SessionSandboxExtras>;
  /** `GET /v2/sessions/{id}/claude-permission-rules` (feature claude-permission-rules, owner). */
  claudePermissionRules(sessionId: string): Promise<ClaudePermissionRules>;
  /** `PUT /v2/sessions/{id}/claude-permission-rules`: replace the workspace's list (CAS on `expectedRevision`). */
  setClaudePermissionRules(sessionId: string, allow: string[], expectedRevision?: number): Promise<ClaudePermissionRules>;
  /** `GET /v2/claude/skills/import` (cutex `claude-skills-import`, owner): skills in `source` (default: the host user's ~/.claude/skills). */
  claudeSkillsImportList(source?: string): Promise<ClaudeSkillsImportList>;
  /** `POST /v2/claude/skills/import`: copy the named skills into the host's ~/.cutex/claude-skills. */
  importClaudeSkills(names: string[], options?: { source?: string; overwrite?: boolean }): Promise<ClaudeSkillsImportResult>;
  putUserInstructions(content: string, expectedRevision: string): Promise<UserInstructions>;
  /** Allowlisted cutex session mutations for menus: metadata/update, retire, restore, visibility/*, runtime/offline|online. */
  sessionAction(sessionId: string, method: SessionActionMethod, params: Record<string, unknown>): Promise<unknown>;
  /** `POST /v2/sessions/{id}/reapprove-paths` (cutex session-path-reapproval): approve a child agent's moved folders (shared/creatorPaths). */
  reapproveSessionPaths(sessionId: string): Promise<import("./creatorPaths").ReapprovePathsResult>;
  /**
   * `cutex/session/fork` (feature session-fork): a new agent (same project; optional compatible profile) whose thread
   * is this one up to `afterTurnId` (null = the latest turn).
   */
  forkSession(sessionId: string, request: SessionForkRequest): Promise<SessionForkResult>;
  forkPreview(sessionId: string, request?: SessionForkPreviewRequest): Promise<SessionForkPreview>;
  /**
   * `cutex/session/delete` (feature session-delete); refusals (`session_referenced`, `session_busy`) as a result.
   * Without `expectedRevision` it applies to the current revision (agents the desktop doesn't list).
   */
  deleteSession(sessionId: string, expectedRevision?: number): Promise<MutationResult>;
  /**
   * `cutex/session/history/revert`: drop turns from `beforeTurnId` on, on the live runtime (no restart).
   * `rewindFiles` (Claude agents, cutex `claude-rewind-files`): also restore files from Claude Code's checkpoint.
   */
  /** The owner undoes a Director's member-settings change (`eventId`: the changed event's envelope id). */
  revertMemberSettings(sessionId: string, eventId: string): Promise<import("./memberSettings").MemberSettingsRevertResult>;
  revertHistory(sessionId: string, beforeTurnId: string, expectedRevision: number, options?: { rewindFiles?: boolean }): Promise<unknown>;
  /** `cutex/session/files/revert` (Codex agents, feature `session-files-revert`): a turn's file changes only, never history. */
  filesRevert(sessionId: string, turnId: string, request: FilesRevertRequest): Promise<FilesRevertResult>;
  /** cute-codex `thread/backgroundTerminals/list` (long-running commands of this thread). */
  backgroundTerminals(sessionId: string, threadId: string): Promise<BackgroundTerminal[]>;
  /** cute-codex `thread/backgroundTerminals/terminate` (needs the cutex allowlist entry). */
  terminateBackgroundTerminal(sessionId: string, threadId: string, processId: string): Promise<void>;
  /** Claude adapter `claude/tasks/stop` (cutex `claude-background-tasks`): stop a running background subagent of the
   *  agent's thread `threadId` (task id = the `claude:<session>:task:<id>` suffix). */
  stopClaudeTask(sessionId: string, threadId: string, taskId: string): Promise<void>;
  /** Director address / handover (r254, design 044); gated by the host capabilities. */
  directorScopeCandidates(projectId: string): Promise<import("./projectEvents").ProjectEventsResult<{items: import("@cutex-desktop/cutex-client").DirectorScopeCandidate[]}>>;
  directorReviewContent(projectId: string, id: string): Promise<import("./projectEvents").ProjectEventsResult<import("@cutex-desktop/cutex-client").DirectorReviewContent>>;
  projectDirector(projectId: string): Promise<import("./projectEvents").ProjectEventsResult<import("@cutex-desktop/cutex-client").ProjectDirector>>;
  directorHandovers(projectId: string): Promise<import("./projectEvents").ProjectEventsResult<{items: import("@cutex-desktop/cutex-client").DirectorHandover[]}>>;
  directorStartReviews(projectId: string): Promise<import("./projectEvents").ProjectEventsResult<{items: import("@cutex-desktop/cutex-client").DirectorStartReview[]}>>;
  decideDirectorItem(projectId: string, kind: "handover" | "start-reviews", id: string, decision: "accept" | "discard", fence: import("@cutex-desktop/cutex-client").DirectorFence): Promise<import("./projectEvents").ProjectEventsResult<unknown>>;
  approveDirectorScope(projectId: string, scope: import("@cutex-desktop/cutex-client").DirectorScope): Promise<import("./projectEvents").ProjectEventsResult<unknown>>;
  /** `GET /v2/projects/{id}/events` (project-events, design 022): newest first; `after` = oldest first. */
  projectEvents(projectId: string, query: import("./projectEvents").ProjectEventsQuery): Promise<import("./projectEvents").ProjectEventsResult<import("./projectEvents").ProjectEventPage>>;
  /** `GET /v2/projects/{id}/background`: what runs now, per agent (stop requests for the owner). */
  projectBackground(projectId: string): Promise<import("./projectEvents").ProjectEventsResult<import("./projectEvents").ProjectBackground>>;
  /** Follow `…/events/stream` (resumes, catches up after `lagged`); rows arrive as `projectEvents`. Returns a watch id. */
  watchProjectEvents(projectId: string, watch: import("./projectEvents").ProjectEventsWatch): Promise<string>;
  unwatchProjectEvents(watchId: string): Promise<void>;
  // 百度网盘 (capability baidu-pan, main/panApi.ts): this host's Baidu account, browse / search, downloads on this host.
  panConnection(): Promise<import("./baiduPan").PanResult<import("./baiduPan").PanConnection>>;
  /** PUT the app (AppId / AppKey / SecretKey, write-only); the connection becomes needsAuth. */
  panConfigure(input: import("./baiduPan").PanAppInput): Promise<import("./baiduPan").PanResult<import("./baiduPan").PanConnection>>;
  /** Stops this host's pan downloads and forgets its tokens (Baidu's own grant is not revoked). */
  panDisconnect(): Promise<import("./baiduPan").PanResult<{ disconnected: true }>>;
  panAuthStart(): Promise<import("./baiduPan").PanResult<import("./baiduPan").PanAuthStart>>;
  /** At most once per the start's intervalSeconds. */
  panAuthPoll(authId: string): Promise<import("./baiduPan").PanResult<import("./baiduPan").PanAuthPoll>>;
  /** POST /v2/pan/auth/code: the authorization-code / OOB fallback (redirectUri "oob" or the app's registered URL). */
  panAuthCode(code: string, redirectUri: string): Promise<import("./baiduPan").PanResult<import("./baiduPan").PanConnection>>;
  panFiles(dir: string, start?: number, limit?: number): Promise<import("./baiduPan").PanResult<import("./baiduPan").PanFilesPage>>;
  panSearch(key: string, dir: string): Promise<import("./baiduPan").PanResult<import("./baiduPan").PanSearchResult>>;
  panMeta(path: string): Promise<import("./baiduPan").PanResult<{ file: import("./baiduPan").PanFile }>>;
  panDownloads(limit?: number): Promise<import("./baiduPan").PanResult<{ downloads: import("./baiduPan").PanDownload[] }>>;
  panStartDownload(req: import("./baiduPan").PanDownloadRequest): Promise<import("./baiduPan").PanResult<{ download: import("./baiduPan").PanDownload }>>;
  panDownloadAction(downloadId: string, action: import("./baiduPan").PanDownloadAction): Promise<import("./baiduPan").PanResult<{ download: import("./baiduPan").PanDownload }>>;
  /** Follow GET /v2/pan/events until unwatchPan; updates arrive as panEvents. Returns a watch id. */
  watchPan(): Promise<string>;
  unwatchPan(watchId: string): Promise<void>;
  /** A sub-agent thread spawned by this agent (cutex `subagent-threads`), shaped like native `thread/read` (shared/subagentRead).
   *  `mode`: "full" (default) = the latest turns with items; "settle" = the last turn without items; "light" = the thread only. */
  subAgentThread(sessionId: string, threadId: string, opts?: { mode?: import("./subagentRead").SubAgentReadMode }): Promise<unknown>;
  /** Native `thread/searchOccurrences` on the agent's own thread (cutex `thread-search-occurrences`): visible user and final
   *  assistant messages containing `term` (case-insensitive), oldest first, one page. */
  searchThread(sessionId: string, threadId: string, term: string, cursor?: string | null): Promise<ThreadSearchPage>;
  /** cutex project mutation (add_member / detach_member / set_workspace_root / archive / restore). */
  projectRead(projectId: string): Promise<OperatorProjectWorkspace>;
  operatorRuntimeNotice(projectId: string, sessionId: string): Promise<{ state: "required" | "offline" }>;
  operatorAction(request: OperatorActionRequest): Promise<OperatorActionReceipt>;
  /** `opts.actionId`: one id for a confirm and its retries (shared/projectMutationAction PROJECT_ACTION_ID); absent = a fresh one. */
  projectMutation(projectId: string, expected: { authorityEpoch: number; projectRevision: number }, operation: ProjectMutationOperation, opts?: { actionId?: string }): Promise<unknown>;
  /** project-permanent-delete-v1: the read-only preview (what goes, what stays, what blocks it); shared/projectDelete. */
  projectDeletePreview(projectId: string): Promise<import("./projectDelete").ProjectDeletePreviewResult>;
  /** Runs blocker `blocker`'s action `action` of the last preview (`digest`), as cutex filled it in; read a fresh preview after. */
  projectDeleteAction(projectId: string, digest: string, blocker: number, action: number): Promise<import("./projectDelete").ProjectDeleteActionResult>;
  /** The permanent delete; an interrupted one continues only with the same request. */
  projectDelete(projectId: string, request: import("./projectDelete").ProjectDeleteRequest): Promise<import("./projectDelete").ProjectDeleteResult>;
  /** 项目 table batch: archive / restore answered with what it proves (a lost reply is `unknown`, shared/projectBatchOutcome). */
  projectLifecycle(projectId: string, expected: { authorityEpoch: number; projectRevision: number }, kind: "archive" | "restore"): Promise<import("./projectBatchOutcome").WriteOutcome>;
  /** The project's run control alone (cutex `project-run-control-v1`). */
  projectBatchRunControl(projectId: string): Promise<import("@cutex-desktop/protocol").ProjectRunControl>;
  /** 项目 table batch: pause / resume every member, answered with what the receipt proves. */
  projectBatchControl(projectId: string, action: import("./projectBatchOutcome").RunControlWrite): Promise<import("./projectBatchOutcome").WriteOutcome>;
  /** cutex project presentation update (name / badge / color; `icon` on cutex `project-icon`: omitted keeps it, null clears it). */
  projectIconPicture(projectId: string, version: string): Promise<{ dataUrl: string } | null>;
  putProjectIconPicture(projectId: string, write: import("@cutex-desktop/cutex-client").ProjectPictureWrite): Promise<void>;
  projectPresentation(projectId: string, expected: { authorityEpoch: number; presentationRevision: number }, presentation: ProjectPresentationUpdate): Promise<unknown>;
  /** Members' 职责 (cutex `project-member-scope-v1`, owner only): the local memberships that have one. */
  memberScopes(): Promise<MemberScopeList>;
  /** Sets one member's 职责 (one line, at most 80 characters); null or "" clears it. Answers the updated row. */
  memberScopeSet(projectId: string, sessionId: string, scope: string | null): Promise<MemberScopeRow>;
  /** `GET /v2/projects/{id}/memory`; null on older cutex. */
  projectMemory(projectId: string): Promise<ProjectMemoryView | null>;
  projectMemoryFile(projectId: string, file: string): Promise<{ file: string; content: string; bytes: number; updatedAt: string | null; revision?: string }>;
  /** `PUT /v2/projects/{id}/memory/{file}` (cutex `project-memory`, root). `expectedRevision`: the revision the edit started
   *  from; null = create only (the file must not exist). `updateIndex` false leaves MEMORY.md alone (the caller writes it). */
  projectMemoryWrite(projectId: string, file: string, content: string, expectedRevision: string | null, updateIndex: boolean): Promise<ProjectMemoryMutation>;
  /** `DELETE /v2/projects/{id}/memory/{file}?expectedRevision=`: removes the file and its MEMORY.md line(s). */
  projectMemoryDelete(projectId: string, file: string, expectedRevision: string): Promise<ProjectMemoryMutation>;
  /** cutex memory-revert-v1 (owner): recorded versions, newest first, deleted topics included (`file`: one topic). */
  projectMemoryVersions(projectId: string, query?: import("./memoryRevert").MemoryVersionQuery): Promise<import("./memoryRevert").MemoryVersionPage>;
  /** One version with the text before and after it (null = absent). */
  projectMemoryVersion(projectId: string, versionId: string): Promise<import("./memoryRevert").MemoryVersionDetail>;
  /** Undo a topic's head version (back to its before-image) or forget the topic (irreversible: the current text and every
   *  recoverable version go; a body-free record stays). `actionId`: the same on a retry of the same choice. */
  projectMemoryVersionAction(projectId: string, versionId: string, action: "undo" | "forget", actionId: string): Promise<import("./memoryRevert").MemoryVersionResult>;
  /** memory-rewind-release-v1 (root): release a held Claude rewind's memory write protection; confirmSdkStopped is fixed true. */
  projectMemoryRewindRelease(projectId: string, actionId: string, acknowledgeUnverifiedWriter?: boolean): Promise<import("./memoryRevert").MemoryRewindRelease>;
  /** `GET /v2/projects/{id}/mcp` (project layer of scoped MCP); null on older cutex. */
  projectMcp(projectId: string): Promise<{ servers: Record<string, unknown>; revision: number; updatedAt: string | null } | null>;
  setProjectMcp(projectId: string, servers: Record<string, unknown>, expectedRevision: number): Promise<ProjectMcpResult>;
  /** cutex `scoped-mcp`: the MCP servers this agent launches with (merged layers) and its own on / off list. */
  agentMcp(sessionId: string): Promise<AgentMcpResult>;
  /** cutex `scoped-mcp`: this agent's `disabled` names (inherited servers it turns off); applies at its next launch. */
  setAgentMcpDisabled(sessionId: string, disabled: string[], expectedRevision: number): Promise<AgentMcpResult>;
  /** 外部 MCP (cutex `registered-mcp`): the host's registered services and the owner's grants. */
  registeredMcp(): Promise<import("./registeredMcp").RegisteredMcpResult<import("./registeredMcp").RegisteredMcpState>>;
  /** Register or change a service. Main shows the owner its own review dialog first; `canceled` when the owner declines. */
  registerMcpService(id: string, definition: import("./registeredMcp").RegisteredMcpDefinition, expectedRevision: number, editing: boolean): Promise<import("./registeredMcp").RegisteredMcpResult<import("./registeredMcp").RegisteredMcpService>>;
  /** Delete a registered service; `registered_mcp_service_attached` (with targetSessionIds) while agents still use it. */
  deleteMcpService(id: string, expectedRevision: number): Promise<import("./registeredMcp").RegisteredMcpResult<{ revision: number }>>;
  /** One page of the registered-MCP audit, newest first; `unsupported` on a host before r311. */
  registeredMcpAudit(cursor: string | null, limit?: number): Promise<import("./registeredMcp").RegisteredMcpResult<import("./registeredMcp").RegisteredMcpAuditPage>>;
  /** Replace the whole grant list (revoke = leave it out). */
  setRegisteredMcpGrants(grants: import("./registeredMcp").RegisteredMcpGrant[], expectedRevision: number): Promise<import("./registeredMcp").RegisteredMcpResult<{ revision: number }>>;
  /** The owner adds / removes a registered service on this agent (agent scope revision); applies at its next launch. */
  setAgentRegisteredMcp(sessionId: string, change: { serviceId: string; definitionSha256: string; enabled: boolean }, expectedRevision: number): Promise<AgentMcpResult>;
  /** Delegations (`GET /v2/asks`, feature agent-asks), newest first; null when the daemon predates it. */
  asks(filter: AskFilter): Promise<AskSummary[] | null>;
  /** One delegation (`GET /v2/asks/{id}`); null when unknown (purged after 30 days). */
  ask(askId: string): Promise<AskDetail | null>;
  /** cutex r296 `asks-short-id-lookup-v1`: delegations by a short id (prefix / …suffix / full); null without the route. */
  askIdLookup(idPrefix: string, limit?: number): Promise<AskIdLookup | null>;
  /** A page of a delegation's answer (`GET /v2/asks/{id}/answer?cursor=`); null when there is none. */
  askAnswer(askId: string, cursor?: number): Promise<AskAnswerPage | null>;
  /** `GET /v2/artifacts/{id}` (a delegation's full brief, …); null when unknown. */
  artifact(artifactId: string): Promise<ArtifactView | null>;
  // Artifact store (成果, capability `artifacts`, docs/research/artifacts-api-v1.md). Reads: null on a
  // 404 (unknown artifact / version, or a daemon without the route); mutations return refusals.
  /** `GET /v2/artifact-store` (one page, newest `updatedAt` first). */
  artifactStoreList(query: ArtifactListQuery): Promise<ArtifactList | null>;
  /** `GET /v2/artifact-store/{id}` (summary + versions, newest first). */
  artifactStoreGet(artifactId: string): Promise<ArtifactDetail | null>;
  /** `GET /v2/artifact-store/{id}/versions/{n|latest}/content`. */
  artifactStoreContent(artifactId: string, version: number | "latest", opts?: { offset?: number; maxBytes?: number; imagePreview?: boolean }): Promise<ArtifactContent | null>;
  /** `GET /v2/artifact-store/{id}/diff?from&to`. */
  artifactStoreDiff(artifactId: string, from: number, to: number): Promise<ArtifactDiff | null>;
  /** artifact-version-notices: `GET /v2/artifact-store/{id}/readers` (one page of 200, newest first). */
  artifactStoreReaders(artifactId: string, cursor?: number | null): Promise<ArtifactReadersPage | null>;
  /** artifact-version-notices: `POST /v2/artifact-store/{id}/versions/{n}/notify-readers` (body `{}`). */
  artifactStoreNotifyReaders(artifactId: string, version: number): Promise<ArtifactNotifyReadersResult>;
  /** `POST /v2/artifact-store/resolve` (≤ 200 refs). */
  artifactStoreResolve(refs: string[]): Promise<ArtifactResolveItem[] | null>;
  /** `GET /v2/artifact-store/usage`. */
  artifactStoreUsage(): Promise<ArtifactUsage | null>;
  /** `POST /v2/artifact-store` (owner publish). */
  artifactStorePublish(request: ArtifactPublishRequest): Promise<ArtifactPublishResult>;
  /** `PATCH /v2/artifact-store/{id}` (CAS on `expectedRevision`). */
  artifactStorePatch(artifactId: string, patch: ArtifactPatch): Promise<ArtifactPatchResult>;
  /** `DELETE /v2/artifact-store/{id}` (all versions). */
  artifactStoreDelete(artifactId: string): Promise<ArtifactDeleteResult>;
  /** Agent alarms (`GET /v2/alarms?sessionId=&state=`, cutex alarms-api): set by or waking that agent; null on an older cutex. */
  alarms(query: { sessionId?: string; state?: "pending" | "all"; limit?: number }): Promise<AlarmList | null>;
  /** `DELETE /v2/alarms/{id}`: the owner cancels a scheduled alarm (409 alarm_already_queued once sent). */
  cancelAlarm(alarmId: string): Promise<AlarmCancelResult>;
  /** 备忘 · 要处理 (`GET /v2/owner-pins?state=&agentId=&limit=`, cutex owner-pins): what agents pinned for the owner; null on an older cutex. */
  ownerPins(query: { state?: "open" | "all"; agentId?: string; limit?: number }): Promise<OwnerPinList | null>;
  /** `PATCH /v2/owner-pins/{id}` (state) or `DELETE` (`{delete: true}`): the owner resolves, reopens or removes a pin. */
  ownerPinUpdate(pinId: string, change: OwnerPinChange): Promise<OwnerPinUpdateResult>;
  /** `POST /v2/owner-pins/{id}/answer` (r336 owner-pin-answers): the owner answers a decision pin (option or own text, optional note). */
  ownerPinAnswer(pinId: string, req: OwnerPinAnswerRequest): Promise<OwnerPinUpdateResult>;
  /** `GET /v2/workflows/runs` (cutex workflows): runs, newest first; null on an older cutex. */
  workflowRuns(query: { state?: "open" | "closed" | "all"; sessionId?: string; projectId?: string; limit?: number }): Promise<WorkflowRunList | null>;
  /** `GET /v2/workflows/runs/{id}?include=`: phases, steps, log tail (more with include). */
  workflowRun(runId: string, include: ("steps" | "log" | "result" | "script")[]): Promise<WorkflowRunView>;
  /** Owner stop / resume (a new run reusing finished steps) / delete (finished runs). */
  workflowRunAction(runId: string, action: WorkflowRunAction): Promise<{ ok: true } | { ok: false; error: CutexRefusal }>;
  /** Agents online before an unclean stop (`GET /v2/runtimes/restore-candidates`, cutex runtime-restore-candidates); null on an older cutex. */
  restoreCandidates(): Promise<RestoreCandidates | null>;
  /** Online agents with an idle verdict (`GET /v2/runtimes/idle`, cutex stop-idle-agents, design 031); null on an older cutex. */
  idleRuntimes(query: { minIdleSecs: number; projectId?: string }): Promise<import("./stopIdle").IdleRuntimes | null>;
  /** `POST /v2/runtimes/stop-idle`: stop the chosen agents (each checked again by cutex). */
  stopIdle(body: import("./stopIdle").StopIdleRequest): Promise<import("./stopIdle").StopIdleResult>;
  /** `DELETE /v2/runtimes/restore-candidates`: the owner dismisses the restore prompt. */
  dismissRestoreCandidates(): Promise<MutationResult>;
  /** Claude quota auto-continue of an agent (`GET /v2/quota-auto-continue?sessionId=`); null on an older cutex. */
  quotaAutoContinue(sessionId: string): Promise<QuotaContinueView | null>;
  /** `PATCH /v2/quota-auto-continue/{sessionId} {enabled}` (per agent, default on). */
  setQuotaAutoContinue(sessionId: string, enabled: boolean): Promise<QuotaContinueResult>;
  /** `DELETE /v2/quota-auto-continue/{sessionId}/pending`: cancel the pending continuation. */
  cancelQuotaAutoContinue(sessionId: string): Promise<QuotaContinueResult>;
  /** `PATCH /v2/quota-auto-continue/{sessionId} {setting}` (quota-auto-continue-layers-v1): the agent's own switch. */
  setQuotaAutoContinueSetting(sessionId: string, setting: QuotaSetting): Promise<QuotaContinueResult>;
  /** `GET /v2/quota-auto-continue/defaults`: the global and account switches; null on an older cutex. */
  quotaAutoContinueDefaults(): Promise<QuotaDefaults | null>;
  /** `PUT /v2/quota-auto-continue/defaults {global}`. */
  setQuotaAutoContinueGlobal(global: boolean): Promise<QuotaDefaultsResult>;
  /** `PUT /v2/quota-auto-continue/accounts/{accountId} {setting}` (account = profile id). */
  setQuotaAutoContinueAccount(accountId: string, setting: QuotaSetting): Promise<QuotaDefaultsResult>;
  /** Quota guard (cutex quota-guard, shared/quotaGuard): `GET /v2/quota-guard[?sessionId=]`; null on an older cutex. */
  quotaGuards(sessionId?: string): Promise<QuotaGuardView[] | null>;
  /** `PUT` (set) / `DELETE` (clear) `/v2/quota-guard/{sessionId}`, `POST …/resume` (resume now): the new view or the refusal. */
  changeQuotaGuard(sessionId: string, change: QuotaGuardChange): Promise<QuotaGuardResult>;
  // Cross-host peers (cutex peers-v2, shared/peers.ts). Root only; writes refuse with loopback_only off loopback.
  /** `GET /v2/peers`; null on a cutex without the route. */
  peers(): Promise<PeerList | null>;
  /** `POST /v2/peers/invites`: a one-time code (10 min) + this host's peer URLs. */
  createPeerInvite(request: { label?: string; sameOwnerInstanceId?: string }): Promise<PeerResult<PeerInvite>>;
  /** `POST /v2/peers {url, code, label?}`: pair with the host that issued the code. */
  addPeer(request: { url: string; code: string; label?: string; sameOwnerInstanceId?: string }): Promise<PeerResult<PeerView>>;
  /** The owner-to-owner preset on this host's side of the peer (owner-local, full scope; else owner_local_only). */
  applyPeerOwnHost(peerId: string, source?: OwnHostSource): Promise<PeerResult<{ peer: PeerView; ownHost: OwnHostApplied }>>;
  /** cutex r338: put back what this host's own-host preset replaced (owner only; 428 `peerOwnHostRevert` answered once). */
  revertPeerOwnHost(peerId: string, request: import("./peers").OwnHostRevertBody): Promise<PeerResult<{ peer: PeerView; revert: import("./peers").OwnHostRevert }>>;
  /** Same-owner enrollment: confirm `epoch` for this peer on this host (full owner). */
  confirmOwnerPair(peerId: string, epoch: string): Promise<PeerResult<{ confirmed: boolean; epoch: string }>>;
  /** Upgrade an existing peer to same-owner (OWNER_PAIR_UPGRADE_PEER_FEATURE): prepare on B → `upgradeToken`, commit on
   *  A → `confirmed` (A completes B over the peer link). A 428 owner_confirm_required is answered once with its token. */
  upgradeOwnerPair(peerId: string, body: import("./peers").OwnerPairUpgradeBody): Promise<PeerResult<{ epoch: string; upgradeToken?: string; confirmed?: boolean }>>;
  /** `PATCH /v2/peers/{id}` (label, urls, enabled, policy: merged per field, exports replaced whole). */
  patchPeer(peerId: string, patch: PeerPatch): Promise<PeerResult<PeerView>>;
  /** `DELETE /v2/peers/{id}` (best-effort remote unpair; open asks are interrupted / stopped). */
  deletePeer(peerId: string): Promise<PeerResult<{ removed: boolean }>>;
  /** `GET /v2/peers/{id}/inflight`: open outgoing / incoming asks (owner views) that a delete would end. */
  peerInflight(peerId: string): Promise<AskDetail[]>;
  /** `GET /v2/peers/{id}/tell-rate-limit`: usage for one sender or one page. */
  peerTellUsage(peerId: string, query?: PeerUsageQuery): Promise<PeerUsage | PeerUsagePage | null>;
  /** `GET /v2/peers/{id}/agents`: the remote directory (or the last cached one). */
  peerAgents(peerId: string): Promise<PeerAgents>;
  /** `GET /v2/peers/{id}/audit?limit=`: newest first, no bodies / tokens. */
  peerAudit(peerId: string, limit?: number): Promise<PeerAuditEntry[]>;
  /** `PATCH /v2/settings {peers}` (loopback-only on the daemon side). */
  patchPeersSettings(patch: PeersSettingsPatch): Promise<PeerResult<GlobalSettings>>;
  // Users and grants (cutex `users`, shared/users.ts). Owner only (403 owner_required otherwise).
  /** `GET /v2/users`; null on a cutex without the route. */
  users(): Promise<UsersList | null>;
  // 项目议程 (cutex project-agendas-v1, shared/agendas.ts; module agenda). Fixed routes under
  // /v2/projects/{projectId}/agendas and /agenda-settings; main checks every request and parses every reply.
  agendaSettings(projectId: string): Promise<JobResult<import("./agendas").AgendaSettings>>;
  /** Owner only; revision-checked (a stale write is the host's conflict code). */
  setAgendaSettings(projectId: string, patch: { actionId: string; choice: import("./agendas").AgendaChoice; expectedRevision: number }): Promise<JobResult<import("./agendas").AgendaSettings>>;
  agendas(projectId: string, query?: { state?: import("./agendas").AgendaState | "all"; cursor?: string; limit?: number }): Promise<JobResult<import("./agendas").AgendaList>>;
  agenda(projectId: string, agendaId: string): Promise<JobResult<import("./agendas").AgendaDetail>>;
  /** An agenda's history, most recent first (`GET /{agendaId}/events`; opaque cursor). */
  agendaEvents(projectId: string, agendaId: string, cursor?: string | null): Promise<JobResult<import("./agendas").AgendaEvents>>;
  agendaAction(projectId: string, action: import("./agendas").AgendaAction): Promise<JobResult<import("./agendas").AgendaActionResult>>;
  /** Each delegation's agenda in one read (the cards of a list share it; at most 100 askRefs). */
  agendaLookup(projectId: string, askRefs: import("./agendas").AgendaAskRef[]): Promise<JobResult<import("./agendas").AgendaLookupItem[]>>;
  // 成员请示 (cutex project-member-requests; module member-requests, main/memberRequestsApi.ts). Owner only on the host.
  /** A project's requests: `pending` (default: still open) or `all` (with recent closed ones); opaque cursor, 50 a page. */
  memberRequests(projectId: string, query?: { state?: "pending" | "all"; cursor?: string | null }): Promise<JobResult<import("@cutex-desktop/cutex-client/memberRequests").MemberRequestPage>>;
  /** The project's trial switch; revision-checked (a stale write is the host's `revision_conflict`). */
  setMemberRequestsEnabled(projectId: string, patch: { enabled: boolean; expectedRevision: number }): Promise<JobResult<import("@cutex-desktop/cutex-client/memberRequests").MemberRequestSettings>>;
  // 构筑 (Loadout; cutex workModesV1, G management v1 — shared/workModes.ts, main/workModesApi.ts, module work-modes).
  // Owner on the host (management root, full device scope, active project grant). Main refuses every call with
  // `work_modes_unsupported` while the host does not advertise the capability, so no request leaves this desktop.
  /** The project's head and saved loadouts (each folded to its latest saved version). */
  workModesList(projectId: string, query?: import("./workModes").ListQuery): Promise<JobResult<import("./workModes").WorkModesList>>;
  /** Command receipts, newest first; `before` is an exclusive revision. */
  workModesHistory(projectId: string, query?: import("./workModes").HistoryQuery): Promise<JobResult<import("./workModes").WorkModesHistory>>;
  workModesDetail(projectId: string, revision: number): Promise<JobResult<import("./workModes").WorkModesDetail>>;
  /** Save / activate / disable, fenced; a lost reply is replayed with the same actionId and body. */
  workModesChange(projectId: string, command: import("./workModes").Command): Promise<JobResult<import("./workModes").WorkModesChangeResult>>;
  /** Computes only: sends nothing, starts nothing, creates no approval or reservation. */
  workModesPreview(projectId: string, preview: import("./workModes").Preview): Promise<JobResult<import("./workModes").PreviewResult>>;
  workModesIsolation(projectId: string, query?: import("./workModes").IsolationQuery): Promise<JobResult<import("./workModes").Isolation>>;
  workModesResolve(projectId: string, resolve: import("./workModes").Resolve): Promise<JobResult<import("./workModes").Resolved>>;
  workModesTraffic(projectId: string, query?: import("./workModes").TrafficQuery): Promise<JobResult<import("./workModes").Traffic>>;
  workModesReason(projectId: string, eventId: string): Promise<JobResult<import("./workModes").Reason>>;
  workModesCards(projectId: string, query?: import("./workModes").CardsQuery): Promise<JobResult<import("./workModes").Page<import("./workModes").Card>>>;
  workModesAct(projectId: string, cardId: string, act: import("./workModes").Act): Promise<JobResult<import("./workModes").ActResult>>;
  // 额度提醒发送方式 (cutex profile-quota-alert-mode-v1; module quota-alerts, lib/quotaAlerts, main/quotaAlertsApi.ts).
  // Owner Management rights on the host.
  /** The host-wide mode: always / thisCycle / off (default), or a newer host's code. */
  quotaAlertMode(): Promise<JobResult<import("@cutex-desktop/cutex-client/quotaAlerts").QuotaAlertMode>>;
  /** Change it (a real change clears every 本周期提醒; the same value keeps them). */
  setQuotaAlertMode(mode: import("@cutex-desktop/cutex-client/quotaAlerts").QuotaAlertKnownMode): Promise<JobResult<import("@cutex-desktop/cutex-client/quotaAlerts").QuotaAlertMode>>;
  /** A Profile's windows with their 本周期提醒 (shared by the Profiles of the same quota pool). */
  profileQuotaAlerts(profile: string): Promise<JobResult<import("@cutex-desktop/cutex-client/quotaAlerts").ProfileQuotaAlerts>>;
  /** Turn 本周期提醒 on / off for the cycle read (`resetAt` from the last read; 409 quota_alert_cycle_changed / quota_alert_mode_changed). */
  setProfileQuotaAlert(profile: string, patch: { windowId: string; resetAt: number; armed: boolean }): Promise<JobResult<import("@cutex-desktop/cutex-client/quotaAlerts").ProfileQuotaAlerts>>;
  // 项目可用 Profile (cutex project-profile-scope-v1; lib/profileScope, main/profileScopeApi.ts). Owner only on the host.
  /** The project's Profile list (empty: no limit), its default and the members outside it. */
  projectProfileScope(projectId: string): Promise<JobResult<import("@cutex-desktop/cutex-client/profileScope").ProjectProfileScope>>;
  /** The whole setting, revision-checked (a stale write: the host's project_profile_scope_revision_conflict). */
  setProjectProfileScope(projectId: string, write: import("@cutex-desktop/cutex-client/profileScope").ProjectProfileScopeWrite): Promise<JobResult<import("@cutex-desktop/cutex-client/profileScope").ProjectProfileScope>>;
  /** One fixed, local owner route. */
  externalSubagent(request: ExternalRequest): Promise<JobResult<ExternalResponse>>;

  // 主人变量 (cutex ownerVariables; module owner-variables, main/ownerVariablesApi.ts). Owner only on the host; every write
  // is revision-checked (a stale one is the host's `owner_variable_revision_conflict`) and answers with the whole store.
  ownerVariables(): Promise<JobResult<import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariablesView>>;
  /** The whole host's switch, or a project's (`projectId`). */
  ownerVariablesSettings(patch: import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariablesSettingsPatch): Promise<JobResult<import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariablesView>>;
  /** A new variable (its key is fixed once made). */
  ownerVariableDefine(def: import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariableDefine): Promise<JobResult<import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariablesView>>;
  /** Edit a variable's name, purpose or (单选) options; removing an option a saved value uses is the host's 409
   *  `owner_variable_option_in_use` (details: the uses). */
  ownerVariableEdit(key: string, edit: import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariableEdit): Promise<JobResult<import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariablesView>>;
  /** Delete a variable with all its values (kept for undo); the answer's revision is the restore's deletedRevision. */
  ownerVariableDelete(key: string, expectedRevision: number): Promise<JobResult<import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariablesView>>;
  /** Undo a deletion: the variable, its values and their expiry come back. */
  ownerVariableRestore(key: string, restore: import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariableRestore): Promise<JobResult<import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariablesView>>;
  /** Set / clear a value at one scope, or remove that scope's record (`inherit`). */
  ownerVariableWrite(write: import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariableWrite): Promise<JobResult<import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariablesView>>;
  /** The reminders queued for one agent, newest first (50 a page; `before`: the page's nextBefore). */
  ownerVariableNotices(sessionId: string, before?: string | null): Promise<JobResult<import("@cutex-desktop/cutex-client/ownerVariables").OwnerVariableNoticePage>>;
  // 聊天气泡 (cutex chat-bubbles-v1, shared/chatBubbles.ts; module chat-bubbles). A pack's bytes are the
  // `.cutexbubble` file; the renderer opens and checks it again before drawing.
  chatBubbles(): Promise<JobResult<import("./chatBubbles").BubbleLibraryEntry[]>>;
  chatBubbleBytes(sha256: string): Promise<JobResult<Uint8Array>>;
  /** main's open dialog → the shared check → upload. `cancelled` when nothing was picked; the renderer never sees the file. */
  importChatBubble(): Promise<import("./chatBubbles").BubbleImportResult>;
  /** main's open dialog with several files: one-use tokens and file names (`cancelled` when none); never the paths. */
  pickChatBubbleFiles(): Promise<JobResult<import("./chatBubbles").BubblePickedFile[]>>;
  /** One picked file: the shared check, then (when the host lacks that sha256) the upload. A token works once. */
  importChatBubbleFile(token: string): Promise<import("./chatBubbles").BubbleFileImport>;
  deleteChatBubble(sha256: string): Promise<JobResult<{ deleted: true }>>;
  userAppearance(user: import("./chatBubbles").AppearanceUser): Promise<JobResult<import("./chatBubbles").UserAppearance>>;
  setUserAppearance(user: import("./chatBubbles").AppearanceUser, patch: import("./chatBubbles").UserAppearancePatch): Promise<JobResult<import("./chatBubbles").UserAppearance>>;
  /** The caller's own colours for a pack (chat-bubble-colors-v1; revision 0 and nulls when untouched). */
  bubbleColors(sha256: string): Promise<JobResult<import("./chatBubbles").BubbleColors>>;
  /** Revision-checked; a stale write is `bubble_colors_revision_conflict` with the host's current record. */
  setBubbleColors(sha256: string, patch: import("./chatBubbles").BubbleColorsPatch): Promise<import("./chatBubbles").BubbleColorsWrite>;
  /** `POST /v2/users`. */
  createUser(request: UserCreate): Promise<UsersResult<UserWriteResult>>;
  /** `PATCH /v2/users/{id}`. */
  patchUser(userId: string, patch: UserPatch): Promise<UsersResult<UserWriteResult>>;
  /** `DELETE /v2/users/{id}`; `user_in_use` lists the bound tokens / peers. */
  deleteUser(userId: string): Promise<UsersResult<{ userId: string; deleted: boolean }>>;
  /** `PUT /v2/users/token-bindings/{tokenId}` (null = pending). */
  bindUserToken(tokenId: string, userId: string | null): Promise<UsersResult<TokenBindingResult>>;
  /** `PUT /v2/users/peer-bindings/{peerId}`. */
  bindUserPeer(peerId: string, userId: string): Promise<UsersResult<PeerBindingResult>>;
  /** `PATCH /v2/users/settings`. */
  patchUsersSettings(patch: UsersSettings): Promise<UsersResult<{ settings: UsersSettings }>>;
  // Self-service profile (cutex `users-self-profile`): any assigned connection, its own user only.
  /** `GET /v2/users/me`; null on a cutex without the route. */
  usersMe(): Promise<SelfProfile | null>;
  /** `PATCH /v2/users/me` (null = clear); refusals (invalid_avatar, avatar_too_large, access_pending) as values. */
  patchUsersMe(patch: SelfProfilePatch): Promise<UsersResult<SelfProfile>>;
  /** cutex `user-own-devices`: the caller's own devices (null: older cutex); `user_pending` / `access_pending` as values. */
  usersMeDevices(): Promise<UsersResult<import("./users").OwnDevices | null>>;
  /** cutex `user-own-devices`: remove one of the caller's own devices (`client_token_not_found` for anyone else's). */
  usersMeRemoveDevice(tokenId: string): Promise<UsersResult<import("./users").OwnDeviceRevoked>>;
  /** cutex `session-avatar-pictures`: an agent's picture avatar (by version) as a data: URL, cached in main by host + version. */
  agentAvatarPicture(sessionId: string, version: string): Promise<{ dataUrl: string } | null>;
  /** cutex `peer-agent-avatar-pictures`: a peer agent's picture (directory avatarPicture.version) through this host; null = the letter. */
  peerAgentAvatarPicture(peerId: string, sessionId: string, version: string): Promise<{ dataUrl: string } | null>;
  /** cutex `session-avatar-pictures`: upload an agent's picture (owner; square PNG / JPEG / WebP 16–128 px, ≤ 64 KiB). */
  putAgentAvatar(sessionId: string, upload: import("@cutex-desktop/cutex-client").SessionAvatarUpload): Promise<import("@cutex-desktop/cutex-client").SessionAvatarUploadResult>;
  /** `GET /v2/users/{id}/avatar` as a data: URL (null: none / not visible / older cutex). */
  userAvatar(userId: string): Promise<{ dataUrl: string; etag: string | null } | null>;
  /** person-identity: `PUT /v2/users/{id}/person-keys` (owner only; the whole list). */
  putUserPersonKeys(userId: string, personKeys: import("./users").PersonKeyInput[]): Promise<UsersResult<import("./users").PersonKeysResult>>;
  /** person-identity-ack, owner only: acknowledge a device's key change (clears `person.previousPublicKey`). */
  ackTokenPersonChange(tokenId: string): Promise<UsersResult<import("./users").TokenPersonAckResult>>;
  // Home page (cutex `user-home`, shared/home.ts): the caller's own settings + cover; refusals as values.
  /** `GET /v2/users/me/home`; null on a cutex without the route. */
  userLayout(): Promise<HomeResult<import("@cutex-desktop/cutex-client").UserLayout>>;
  putUserLayout(section: string, revision: number, data: Record<string, unknown> | null): Promise<HomeResult<import("@cutex-desktop/cutex-client").LayoutWritten>>;
  putLayoutPointer(pointer: import("@cutex-desktop/cutex-client").MemoryHost): Promise<HomeResult<import("@cutex-desktop/cutex-client").LayoutPointer>>;
  userHome(): Promise<HomeResult<import("./home").HomeView | null>>;
  /** `PUT /v2/users/me/home`; `home_revision_conflict` carries the host's current revision. */
  putUserHome(revision: number, home: import("./home").HomeDoc | null): Promise<HomeResult<import("./home").HomeView>>;
  /** `GET /v2/users/me/home/cover` as a data: URL (null: none / older cutex). */
  homeCover(): Promise<import("./home").HomeImage | null>;
  /** `PUT /v2/users/me/home/cover` (PNG / JPEG / WebP ≤ 2 MiB, base64). */
  putHomeCover(upload: import("./home").HomeCoverUpload): Promise<HomeResult<import("./home").HomeView>>;
  /** `DELETE /v2/users/me/home/cover`. */
  deleteHomeCover(): Promise<HomeResult<import("./home").HomeView>>;
  /** cutex `service-tiles`: `GET /v2/services/{slug}/tile` (template sanitised; null: older cutex). */
  serviceTile(slug: string): Promise<import("./home").ServiceTileAnswer | null>;
  /** cutex `service-tiles`: the tile's image as a data: URL (null: none / unsupported / unavailable). */
  serviceTileImage(slug: string): Promise<import("./home").HomeImage | null>;
  // Backend upgrade (cutex `backend-upgrade`, shared/backendUpgrade.ts). Owner only; refusals as values.
  /** `GET /v2/upgrade`; null on a cutex without the route. */
  upgradeStatus(): Promise<UpgradeStatus | null>;
  /** `POST /v2/upgrade/check`. */
  upgradeCheck(): Promise<UpgradeResult<UpgradeStatus>>;
  /** `POST /v2/upgrade/stage` (default: the available release). */
  upgradeStage(release?: string | null): Promise<UpgradeResult<UpgradeStaging>>;
  /** `POST /v2/upgrade/apply`. */
  upgradeApply(request: UpgradeApplyRequest): Promise<UpgradeResult<UpgradeRun>>;
  /** `POST /v2/upgrade/cancel`. */
  upgradeCancel(): Promise<UpgradeResult<UpgradeRun>>;
  /** `POST /v2/upgrade/rollback` (`dryRun`: the preview only). */
  upgradeRollback(request: UpgradeRollbackRequest): Promise<UpgradeResult<UpgradeRollbackResult>>;
  /** `GET /v2/upgrade/runs?limit=`. */
  upgradeRuns(limit?: number): Promise<UpgradeResult<UpgradeRun[]>>;
  /** `GET /v2/upgrade/runs/{runId}`. */
  upgradeRun(runId: string): Promise<UpgradeResult<UpgradeRun>>;
  /** `PATCH /v2/upgrade/settings` (never `source`). */
  patchUpgradeSettings(patch: UpgradeSettingsPatch): Promise<UpgradeResult<UpgradeSettings>>;
  /** `GET /v2/host` `serviceManager` / `runtimes`. */
  hostServiceInfo(): Promise<HostServiceInfo>;
  /** `GET /v2/host` `owner` (cutex `host-owner-person`; every principal may read it); null = absent (older cutex). */
  hostOwner(): Promise<import("./hosts").HostOwner | null>;
  /**
   * `PUT /v2/users/owner-person {publicKey}` → the new owner. Only the root credential on loopback
   * (= this machine's own desktop connection); elsewhere 403 `owner_person_local_only` (as a value).
   */
  setOwnerPerson(publicKey: string): Promise<import("./users").UsersResult<import("./hosts").HostOwner | null>>;
  /** `DELETE /v2/users/owner-person` (back to unconfirmed); same rule as setOwnerPerson. */
  clearOwnerPerson(): Promise<import("./users").UsersResult<import("./hosts").HostOwner | null>>;
  // Optional components (cutex `components`, shared/components.ts). Owner only; refusals as values.
  /** `GET /v2/components`; null on a cutex without the route. */
  components(): Promise<ComponentsList | null>;
  /** `POST /v2/components/{name}/install|remove|check` (empty body; install `{version}` on component-index hosts) → 202 `{operation}`; progress via `cutex/components/updated`. */
  componentAction(name: string, action: ComponentAction, opts?: { version?: string }): Promise<ComponentResult>;
  /** r269 owner action `POST /v2/components/{name}/configure` (external npm prefix / Node / rg; Moth's route, mocked until it lands); cutex re-runs the probe. */
  componentConfigure(name: string, req: import("./components").ComponentConfigureRequest): Promise<ComponentResult>;
  /** r269 `POST /v2/components/index/check` → 202 `{operation}` (GET's `indexOperation`; event `cutex/components/indexUpdated`). */
  componentIndexCheck(): Promise<ComponentResult>;
  // Host maintenance (cutex maintenance-mode-v1, shared/hostMaintenance.ts). Refusals as values.
  /** `GET /v2/host/maintenance`; null on a cutex without the route. */
  hostMaintenance(): Promise<import("./hostMaintenance").HostMaintenance | null>;
  /** Start an operation on a verified plan (owner). */
  hostMaintenanceStart(request: import("./hostMaintenance").MaintenanceStart): Promise<import("./hostMaintenance").MaintenanceResult<import("./hostMaintenance").MaintenanceReceipt>>;
  /** extendWait / interruptAgent / cancel on the current operation. */
  hostMaintenanceCommand(operationId: string, command: import("./hostMaintenance").MaintenanceCommand): Promise<import("./hostMaintenance").MaintenanceResult<import("./hostMaintenance").MaintenanceReceipt>>;
  /** Grant (or with no permissions revoke) one session's maintenance permissions (owner). */
  hostMaintenanceGrant(sessionId: string, change: import("./hostMaintenance").MaintenanceGrantChange): Promise<import("./hostMaintenance").MaintenanceResult<import("./hostMaintenance").MaintenanceGrant>>;
  // 升级主机 (cutex host-upgrade-v1 DRAFT, shared/hostUpgrade.ts). Refusals as values.
  /** `GET /v2/host/upgrade`; null on a cutex without the route. */
  hostUpgrade(): Promise<import("./hostUpgrade").HostUpgradeView | null>;
  /** `POST /v2/host/upgrade/check`: check (and prepare) again now. */
  hostUpgradeCheck(): Promise<import("./hostUpgrade").HostUpgradeResultValue<import("./hostUpgrade").HostUpgradeView>>;
  /** Start the operation on the shown plan (owner; the same request id is the same operation). */
  hostUpgradeStart(request: import("./hostUpgrade").HostUpgradeStart): Promise<import("./hostUpgrade").HostUpgradeResultValue<import("./hostUpgrade").HostUpgradeReceipt>>;
  /** One operation by id, or by the request id of a start whose answer did not arrive (404 `operation_not_found` as a value). */
  hostUpgradeOperation(lookup: import("./hostUpgrade").HostUpgradeLookup): Promise<import("./hostUpgrade").HostUpgradeResultValue<import("./hostUpgrade").HostUpgradeOperation>>;
  /** Cancel before the switch (`cancellable`). */
  hostUpgradeCancel(operationId: string, requestId: string): Promise<import("./hostUpgrade").HostUpgradeResultValue<import("./hostUpgrade").HostUpgradeOperation>>;
  /** cutex `runtime-setup-v1`: what each way of signing in still needs on this host (shared/runtimeSetup); null on a cutex without the route. A malformed query is refused here. */
  runtimeSetup(query?: import("./runtimeSetup").SetupQuery | null): Promise<import("./runtimeSetup").RuntimeSetup | null>;
  /** `POST …/runtime-setup/refresh` (signed index) | `install` `{name, version}` | `uninstall` `{name, version}` (runtime-setup-uninstall-v1; a 409 carries `uninstall`) | `detect` `{name, paths?}` (paths only on runtime-setup-antigravity-v1) → 202 `{operation}`; refusals as values. */
  runtimeSetupAction(action: "refresh" | "install" | "uninstall" | "detect", body?: import("./runtimeSetup").SetupRequest): Promise<ComponentResult>;
  /**
   * Owner command on a delegation (`cutex/ask/stop|close|retry`), sent on the target agent's
   * session. Not via sessionAction: cutex rejects extra fields like expectedRevision.
   */
  askCommand(sessionId: string, method: AskCommandMethod, params: { askId: string; outcome?: "accepted" | "abandoned" }): Promise<MutationResult>;
  /**
   * r289 owner disposition of a delegation (shared/ownerDispositions.ts): `POST /v2/asks/{askId}/close` when the host has
   * owner-ask-disposition-v1 (works for archived / deleted targets), else `cutex/ask/stop|close` on `sessionId` (the
   * target). `followUpEnded` (结束跟进) needs the new route: older hosts refuse it (owner_disposition_unsupported).
   */
  askDispose(sessionId: string, askId: string, outcome: import("./ownerDispositions").AskDisposeOutcome, actionId: string): Promise<import("./ownerDispositions").AskDisposeResult>;
  /** Which r289 owner-disposition routes / fields this host offers (capability probe; all false on older hosts). */
  ownerDispositionSupport(): Promise<import("./ownerDispositions").OwnerDispositionSupport>;
  /** Job Service 结束跟进 (`POST /v2/job-service/close-follow-up`, humanOperations closeFollowUp): terminal unconfirmed. */
  jobCloseFollowUp(jobId: string, expectedRevision: number, reason: string): Promise<JobResult<unknown>>;
  /**
   * Job Service jobs (`POST /v2/job-service/management-query`, root; feature job-service): one page,
   * newest first. `query` matches job id, action id or session id (substring).
   */
  jobs(params: JobListParams): Promise<JobResult<JobListPage>>;
  /** `GET /v2/job-service/capabilities`: what the running Job Service offers humans (`humanOperations`). */
  jobServiceCapabilities(): Promise<JobResult<JobServiceCapabilities>>;
  /** `POST /v2/job-service/cancel` (revision-guarded). */
  cancelJob(jobId: string, expectedRevision: number): Promise<JobResult<unknown>>;
  /** `POST /v2/job-service/output`: one page (<= 8 KiB) of a job's stdout / stderr; `"tail"` (r296 humanOperations
   *  readOutputTail): the newest retained page, with its real byte offsets. */
  jobOutput(jobId: string, stream: JobStream, offset: number | "tail"): Promise<JobResult<JobOutputPage>>;
  /** `POST /v2/job-service/mark-external` (feature job-external): the owner settles an external job. */
  markExternalJob(input: MarkExternalInput): Promise<JobResult<unknown>>;
  /** `GET /v2/inbound-mail` (feature inbound-mail): the owner mailbox for PBS mail; never a password. */
  inboundMail(): Promise<JobResult<InboundMailStatus>>;
  /** `PUT /v2/inbound-mail/config`. The password is write-only (sent once, never read back). */
  putInboundMail(input: InboundMailInput): Promise<JobResult<InboundMailStatus>>;
  /** `POST /v2/inbound-mail/test`: null = the saved configuration, else a draft (not saved). */
  testInboundMail(input: InboundMailInput | null): Promise<JobResult<{ ok: boolean }>>;
  /** `DELETE /v2/inbound-mail/config`: removes the mailbox configuration and its password. */
  deleteInboundMail(): Promise<JobResult<InboundMailStatus>>;
  /** `GET /v2/nci-verification` (feature nci-verification): public parts only. */
  nciVerification(): Promise<JobResult<NciVerificationStatus>>;
  /**
   * `PUT /v2/nci-verification/config`. With `pickPrivateKey` main asks for the key file on this machine
   * and sends it; the renderer never sees it. A cancelled chooser answers `{ ok: false, code: "cancelled" }`.
   */
  putNciVerification(input: NciVerificationInput): Promise<JobResult<NciVerificationStatus>>;
  /** `DELETE /v2/nci-verification/config`: removes the configuration, the stored key and a pending generated key. */
  deleteNciVerification(): Promise<JobResult<NciVerificationStatus>>;
  /**
   * `POST /v2/nci-verification/key` (feature nci-host-keygen): cutex generates the dedicated Gadi key on
   * the host (the private half never leaves cutex). `replace` swaps an existing key (409
   * `qstat_key_exists` without it). Answers the full status.
   */
  generateNciKey(replace: boolean): Promise<JobResult<NciVerificationStatus>>;
  /** `GET /v2/nci-verification/helper` (feature nci-host-keygen): the qstat-only helper script for Gadi. */
  nciHelper(): Promise<JobResult<NciHelper>>;
  /** Fetches the helper in main and writes it where the owner picks (save dialog); `cancelled` when dismissed. */
  saveNciHelper(): Promise<JobResult<{ path: string }>>;
  /** Open an http(s) URL in the OS browser. */
  openExternal(url: string): Promise<void>;
  /** 在系统浏览器打开 for a service tab: main opens the service's own http://127.0.0.1:<port><path> on this machine only. */
  openServiceExternal(slug: string, path: string): Promise<void>;
  /** Native folder chooser (local host only); null when cancelled. */
  pickFolder(defaultPath?: string): Promise<string | null>;
  /** Show a file in the OS file manager (local host only; never opens or runs it). */
  revealPath(path: string): Promise<void>;
  /** `cutex/session/profile/switch` (gated per profile; same native thread). */
  switchProfile(sessionId: string, profile: string, when: "now" | "afterTurn", expectedRevision: number): Promise<{ status: "switched" | "scheduled"; from: string; to: string }>;
  inputGet(sessionId: string, inputIds: readonly string[]): Promise<import("@cutex-desktop/protocol").InputGetResult>;
  inputList(sessionId: string, query?: import("@cutex-desktop/protocol").InputListParams): Promise<import("@cutex-desktop/protocol").InputListResult>;
  inputInterruptSend(sessionId: string, params: import("@cutex-desktop/protocol").InputInterruptSendParams, requestId?: string): Promise<import("@cutex-desktop/protocol").InputInterruptSendResult | import("@cutex-desktop/protocol").InputInterruptReceipt>;
  inputInterruptStatus(sessionId: string, interruptRequestId: string): Promise<import("@cutex-desktop/protocol").InputInterruptStatus>;
  inputHold(sessionId: string, params: import("@cutex-desktop/protocol").InputHoldParams): Promise<import("@cutex-desktop/protocol").InputHoldResult>;
  /** input-skip-wait-v1 (`cutex/input/skipWait`): end one waiting wake's busy wait now. */
  inputSkipWait(sessionId: string, params: import("@cutex-desktop/protocol").InputSkipWaitParams): Promise<import("@cutex-desktop/protocol").InputSkipWaitResult>;
  inputRetry(sessionId: string, inputId: string, expectedRev: number): Promise<unknown>;
  inputDismiss(sessionId: string, inputId: string, expectedRev: number): Promise<import("@cutex-desktop/protocol").InputDismissResult>;
  /** input-disposal-v1 (`cutex/input/dispose`): id-only durable owner decision; returns its receipt. */
  inputDispose(sessionId: string, inputId: string): Promise<import("@cutex-desktop/protocol").InputDisposeResult>;
  queueMerge(sessionId: string, params: import("@cutex-desktop/protocol").UserInputQueueMergeParams): Promise<import("@cutex-desktop/protocol").UserInputQueueMergeResult>;
  inputLeaseRelease(sessionId: string, expectedLease: import("@cutex-desktop/protocol").InputLease): Promise<unknown>;
  queueList(sessionId: string): Promise<QueueListResult>;
  /** queue-pause: resume a paused queue (cutex sends the next item when the thread is idle). */
  queueResume(sessionId: string): Promise<QueueResumeResult>;
  /** asks-pause-v2: pause / resume delegation (å§æ) for this session. */
  asksPause(sessionId: string): Promise<AsksPauseResult>;
  asksResume(sessionId: string): Promise<AsksPauseResult>;
  /** agent-pause (shared/agentPause): pause the whole agent (its current turn may finish) / lift that pause. */
  agentPause(sessionId: string): Promise<AgentPauseResult>;
  agentResume(sessionId: string): Promise<AgentPauseResult>;
  /** queue-pause "停止": cutex pauses the queue (if non-empty), then interrupts the active turn. */
  stopTurn(sessionId: string): Promise<TurnStopResult>;
  queueUpdate(sessionId: string, queueId: string, expectedRevision: number, text: string): Promise<void>;
  queueRemove(sessionId: string, queueId: string, expectedRevision: number): Promise<void>;
  /**
   * Queue item → steer into the running turn (idle: start it). `steer` (the host has queue-steer):
   * atomic `cutex/userInput/queue/steer`, a refusal keeps the item queued; otherwise CAS remove +
   * submit `auto` with the item's own id. `options.ifIdle` "fail" (queue-steer only): never start a turn
   * with it — no turn running = `noActiveTurn`, it stays queued (a draft queued then steered, r264).
   */
  queuePromote(sessionId: string, queueId: string, expectedRevision: number, steer?: boolean, joinDelegation?: OwnerJoinDelegation, options?: { ifIdle?: "fail" }): Promise<QueuePromoteResult>;
  /**
   * 「全部合并插入」 (shared/queueMerge): the queued owner messages `items` (queue order, at their
   * revisions) merged into ONE input and steered into the running turn under the first one's id.
   * Refusals arrive as `queue_merge_failed:<kind>` (merged-but-unsent text stays one queued item).
   */
  queueMergeInsert(sessionId: string, items: { queueId: string; revision: number }[], steer?: boolean, joinDelegation?: OwnerJoinDelegation): Promise<QueueMergeResult>;
  /**
   * admission-order: move an owner queued item in front of `before` (any kind; null = to the end),
   * CAS on the admission revision. Refusals arrive as `queue_move_refused:<kind>` (shared/queueMove).
   */
  queueMove(sessionId: string, queueId: string, expectedRevision: number, before: AdmissionRef | null): Promise<QueueMoveResult>;
  /** admission-owner-yield: waiting ride-alongs go before the owner's queued input once. */
  queueYield(sessionId: string): Promise<QueueYieldResult>;
  respond(sessionId: string, runtimeGeneration: number, requestId: string | number, reply: ServerRequestReply): Promise<void>;
  // ---------- composer slash commands (cute-codex native, forwarded by cutex) ----------
  /** `thread/goal/get`; null when the thread has no goal. */
  threadGoal(sessionId: string, threadId: string): Promise<ThreadGoal | null>;
  /** `thread/goal/set` (objective / status / token budget; omitted fields unchanged). */
  setThreadGoal(sessionId: string, threadId: string, patch: { objective?: string; status?: ThreadGoalStatus; tokenBudget?: number | null }): Promise<ThreadGoal>;
  /** `thread/goal/clear`. */
  clearThreadGoal(sessionId: string, threadId: string): Promise<boolean>;
  /** `review/start` inline on the agent's own thread; the review streams in as a normal turn. */
  startReview(sessionId: string, threadId: string, target: ReviewTarget): Promise<{ turnId: string }>;
  /** `collaborationMode/list` (presets: default, plan, …). */
  collaborationModes(sessionId: string): Promise<CollaborationModeMask[]>;
  /** `thread/memoryMode/set`. */
  setMemoryMode(sessionId: string, threadId: string, mode: ThreadMemoryMode): Promise<void>;
  /** `memory/reset` (wipes the native memory store). Not forwarded by cutex yet → throws a gap error. */
  resetMemory(sessionId: string): Promise<void>;
  /** `experimentalFeature/list`; falls back to the `[features]` table of the shared config.toml when cutex does not forward it. */
  experimentalFeatures(sessionId: string, threadId: string | null): Promise<ExperimentalFeaturesView>;
  /** Writes `features.<name>` in the shared config.toml (`config/value/write`); agents pick it up on next launch. */
  setExperimentalFeature(name: string, enabled: boolean): Promise<void>;
  /** Native save dialog + write (local host only); returns the path or null when cancelled. */
  saveMarkdown(defaultName: string, content: string): Promise<string | null>;
  // ---------- owner notify (capability owner-notify) ----------
  /** `GET /v2/owner-notifications` (newest first); [] on a cutex without the route. */
  ownerNotifications(query: { filter?: OwnerNotifyFilter; agentId?: string; limit?: number }): Promise<OwnerNotification[]>;
  /** S10: notification and safety-notice history, with an opaque continuation. */
  ownerNotificationsPage(query: { filter?: OwnerNotifyFilter; agentId?: string; limit?: number; cursor?: string }): Promise<OwnerNotificationList>;
  /** `cutex/ownerNotify/ack|reply|dismiss|delete` on the sender's session (`text` only for reply; delete needs owner-notify-delete). */
  ownerNotifyAction(agentId: string, action: OwnerNotifyAction, notificationId: string, text?: string): Promise<OwnerNotifyResult>;
  /** `PATCH /v2/settings {ownerNotify}` (only the writable fields are forwarded). */
  patchOwnerNotify(patch: OwnerNotifySettingsPatch): Promise<GlobalSettings>;
  /** cutex owner-notify-agent-allowlist: one agent's 可以通知你 / delivery (owner only; shared/ownerNotifyAgent). */
  ownerNotifyAgent(cutexSessionId: string): Promise<import("./ownerNotifyAgent").OwnerNotifyAgentView>;
  /** Fenced by `expectedRevision` (409 stale_revision: read again). */
  patchOwnerNotifyAgent(cutexSessionId: string, patch: import("./ownerNotifyAgent").OwnerNotifyAgentPatch): Promise<import("./ownerNotifyAgent").OwnerNotifyAgentView>;
  /**
   * claude-safety-grants: 批准一次 / 不批准 on a safety block of that agent (`cutex/safetyCheck/grant|dismiss`).
   * `notificationId`: the notice carrying the block (its own id: cutex makes it apart from the runtime's `blockId`),
   * for the direct 不批准 route.
   */
  safetyCheckDecide(agentId: string, blockId: string, decision: SafetyCheckDecision, notificationId: string): Promise<SafetyCheckResult>;
  // ---------- notification levels (capability notification-levels; shared/notificationLevels.ts) ----------
  /** `GET /v2/notification-levels`: registry, stored settings, effective tables; null on a cutex without the route. */
  notificationLevels(): Promise<NotificationLevelsView | null>;
  /** `PATCH /v2/notification-levels` (only the writable fields are forwarded); the new view. */
  patchNotificationLevels(patch: NotificationLevelsPatch): Promise<NotificationLevelsView>;
  /** `POST /v2/notification-levels/evaluate`: the level + methods cutex decides for these events. */
  evaluateNotification(request: NotificationEvaluateRequest): Promise<NotificationDecision>;
}

/** Largest image the composer attaches (cute-codex / providers reject much bigger payloads). */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** Claude agents: Claude rejects images over 5 MB (claude-adapter docs/DESKTOP_PARITY.md). */
export const CLAUDE_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Message prefix of the error main throws for a native JSON-RPC `-32601` carrying
 * `data.unsupported` (a Claude agent lacking that Codex feature): `<prefix>: <feature or method>`.
 */
export const UNSUPPORTED_ERROR_PREFIX = "agent_feature_unsupported";

export interface ExperimentalFeatureView {
  name: string;
  displayName: string | null;
  description: string | null;
  stage: string | null;
  enabled: boolean;
  defaultEnabled: boolean | null;
}

export interface ExperimentalFeaturesView {
  /** "native": app-server catalogue; "config": only flags set in config.toml (cutex gap). */
  source: "native" | "config";
  features: ExperimentalFeatureView[];
}

/** Push channels (main → renderer). */
/** A cutex PTY terminal (`terminal` capability): lives in the daemon, survives window close. */
/** cutex profile-login: an in-flight or finished login for one profile (never carries secrets). */
export interface ProfileLogin {
  loginId: string;
  profileId: string;
  type: "chatgpt" | "apiKey";
  status: "pending" | "succeeded" | "failed" | "canceled";
  error: string | null;
  warning: string | null;
  authUrl?: string | null;
  startedAt: string;
  expiresAt?: string | null;
  finishedAt?: string | null;
}

export interface ProfileAccountView {
  account: { loggedIn: boolean; authMode: "chatgpt" | "apiKey" | "other" | "none"; email: string | null; planType: string | null; lastRefresh: string | null; authFilePresent: boolean };
  supportedLoginTypes: ("chatgpt" | "apiKey")[];
  activeLogin: ProfileLogin | null;
}

export type NotificationLevel = "important" | "normal" | "off";

export interface TerminalSummary {
  terminalId: string;
  scope: string;
  rootId: string;
  cwd: string;
  shell: string;
  pid: number | null;
  cols: number;
  rows: number;
  createdAt: string;
  exited: boolean;
  exitCode: number | null;
}

/** Events one daemon connection (main `DaemonService`) emits; main tags them with their host (`DesktopEvents`). */
export interface DaemonEvents {
  daemonState: DaemonState;
  /** Host-wide event; renderer uses it to refresh the sidebar. */
  hostEvent: EventEnvelope;
  /** The host feed restarted without replaying the missed events. */
  /** Only a new stream starting at the tail can have skipped durable list changes. */
  hostResync: { reason: string; refreshLists?: ("approvals" | "services")[] };
  /** The host's sidebar changed after the last read handed out (changes arrived during it): read it again. */
  sidebarChanged: { reason: string };
  /** The host's first sidebar read progresses (`sidebarPeek` shows the rows so far). */
  sidebarProgress: { loaded: number; total: number };
  sessionEvent: { sessionId: string; envelope: EventEnvelope };
  sessionLiveDelta: { sessionId: string; frame: import("@cutex-desktop/cutex-client").LiveDeltaFrame };
  sessionLiveReset: { sessionId: string };
  /** Validated asynchronous completion hydration; never a second durable feed advance. */
  sessionFullText: { sessionId: string; envelope: EventEnvelope };
  sessionResync: { sessionId: string; reason: string };
  sessionStatus: { sessionId: string; status: "connecting" | "live" | "retrying" };
  workspaceChanged: { watchId: string; paths: string[]; gitChanged: boolean; overflow: boolean };
  /** PTY output (base64). `reset`: the scrollback ring dropped bytes — clear before writing. */
  terminalOutput: { terminalId: string; data: string; replay: boolean; reset: boolean };
  terminalExit: { terminalId: string; exitCode: number | null };
  /** Live rows / state of a `watchProjectEvents` watch. */
  projectEvents: import("./projectEvents").ProjectEventsMessage;
  /** Download updates / feed state of a watchPan watch. */
  panEvents: import("./baiduPan").PanEventsMessage;
  /** cutex `users`: this connection's user or grant changed (the host feed ended with `cutex/access/changed`). */
  accessChanged: { changedAt: string | null };
  /** Design 061: `cutex/summary/attentionChanged` (after the renderer read an attention snapshot): read it again. */
  attentionChanged: import("./attention").AttentionChange;
  /** Design 061: main's attentionChanged feed of this host is live / not (refused, away, reconnecting). */
  attentionFeed: import("./attention").AttentionFeedState;
}

/** Which host connection an event came from: the desktop host id and that connection's routing epoch. */
export interface HostTag {
  hostId: string;
  epoch: string;
}

export interface DesktopEvents {
  /** Plain file attachments: every draft upload (main is the authority; the renderer shows its session's). */
  fileUploads: import("./fileUploads").FileUploadView[];
  portraitCollections: { view: import("./portraitCollections").PortraitCollectionsView; packsChanged: boolean };
  debug: import("./debug").DebugEvent;
  profileLinkState: import("./profileLink").ProfileLinkState;
  browserEvent: HostTag & import("./browser").BrowserEvent;
  /** 浏览器身份: identity list, history, saved-password prompts / fill offers (not host-tagged; payloads name their host). */
  browserIdentityEvent: import("./browserIdentity").BrowserIdentityEvent;
  /** One host's connection state (every connected host, not only the focus host). */
  daemonState: HostTag & { state: DaemonState };
  /** Host list / scope / focus host / connections changed (a changed `active` = the focus host changed). */
  hostsState: HostsState;
  /** Host-wide event of one host (its session events, approvals, owner notes …). */
  hostEvent: HostTag & { envelope: EventEnvelope };
  hostResync: HostTag & DaemonEvents["hostResync"];
  sidebarChanged: HostTag & DaemonEvents["sidebarChanged"];
  sidebarProgress: HostTag & DaemonEvents["sidebarProgress"];
  sessionEvent: HostTag & DaemonEvents["sessionEvent"];
  sessionLiveDelta: HostTag & DaemonEvents["sessionLiveDelta"];
  sessionLiveReset: HostTag & DaemonEvents["sessionLiveReset"];
  sessionFullText: HostTag & DaemonEvents["sessionFullText"];
  sessionResync: HostTag & DaemonEvents["sessionResync"];
  sessionStatus: HostTag & DaemonEvents["sessionStatus"];
  workspaceChanged: HostTag & DaemonEvents["workspaceChanged"];
  terminalOutput: HostTag & DaemonEvents["terminalOutput"];
  terminalExit: HostTag & DaemonEvents["terminalExit"];
  projectEvents: HostTag & DaemonEvents["projectEvents"];
  panEvents: HostTag & DaemonEvents["panEvents"];
  accessChanged: HostTag & DaemonEvents["accessChanged"];
  attentionChanged: HostTag & DaemonEvents["attentionChanged"];
  attentionFeed: HostTag & DaemonEvents["attentionFeed"];
  /** From the main process (tray menu): "newChat" = the window was shown; start a quick chat. */
  shellCommand: { command: ShellCommand; /** notifySettings: the alert's host and event (lib/notifySettingsNav). */ target?: NotifySettingsShellTarget };
  /** A desk window closed / took the focus / changed its state (main/deskShell.ts). */
  deskWindow: DeskWindowEvent;
  /** The main window was maximised / restored / put in or out of full screen (its drawn buttons). */
  windowState: WindowState;
  /** System suspend / resume (main/mainStall), for the renderer's freeze heartbeat (lib/freezeReport). */
  powerState: { state: "suspend" | "resume" };
  /** 后台页面保留: memory pressure or 离开 changed (main/keepAliveSignals.ts; the whole state). */
  keepAliveSignals: import("./keepAlive").KeepAliveSignals;
  updateStatus: UpdateStatus;
  /** 打开 on a big alert (main/ownerAlert.ts): the window was shown; open this agent (of that host) at that message. */
  ownerNotifyOpen: { hostId: string; agentId: string; notificationId: string };
  /** A desktop notification / event big alert the renderer raised was clicked (the window was shown). */
  notifyClick: { key: string };
  serviceNotificationOpen: ServiceNotificationOpen;
  /** P2 person identity: key or per-host claim state changed (main/personIdentity.ts). */
  identityState: import("./personIdentity").PersonIdentityView;
  /** The open SSH questions changed (main/sshAskpass.ts; the whole list, oldest first). */
  sshPrompts: { prompts: import("./sshPrompt").SshPromptView[] };
  /** Signed module packs: the whole view after any change (check / install progress / remove; main/modulePacks.ts, §23). */
  modulePacks: import("./modulePacks").ModulePacksView;
  /** 中文字体包 download progress (main/fontPack.ts). */
  fontPack: import("./fontCatalog").FontPackState;
  /** 显卡加速: the GPU status after a change (main/gpuStatus.ts). */
  gpuStatus: import("./gpuStatus").GpuStatusView;
  /** Modules loaded from a folder: the whole view after any change (main/moduleDev.ts, §30.5). */
  moduleDev: import("./moduleDev").ModuleDevView;
  /** The desk pet window service (main/deskPet.ts, §29): its whole view after any change, and 设置 in its menu. */
  deskPet: import("./deskPet").DeskPetView;
  deskPetOpenSettings: Record<string, never>;
  /** The voice call (main/voice): its whole view after any change. No SDP, ICE or credentials in it. */
  voice: import("./voice").VoiceView;
  /** A host asked this desktop to close (cutex `client-remote-close`, main/clientPresence.ts): the countdown, null when it ended. */
  remoteClose: { view: import("./remoteClose").RemoteCloseView | null };
}

/** `DesktopEvents` keys whose payload carries a `HostTag` (daemon events and main-side per-host events such as the browser's). */
export type HostTaggedEvent = { [K in keyof DesktopEvents]: DesktopEvents[K] extends HostTag ? K : never }[keyof DesktopEvents];

/** Events that carry a `HostTag` (preload drops the ones of a replaced connection). */
export const HOST_TAGGED_EVENTS = ["daemonState", "hostEvent", "hostResync", "sidebarChanged", "sidebarProgress", "sessionEvent", "sessionLiveDelta", "sessionLiveReset", "sessionFullText", "sessionResync", "sessionStatus", "workspaceChanged", "terminalOutput", "terminalExit", "accessChanged", "attentionChanged", "attentionFeed", "browserEvent", "projectEvents", "panEvents"] as const satisfies readonly HostTaggedEvent[];

export const INVOKE_CHANNEL = "cutex-desktop:invoke";
export const EVENT_CHANNEL = "cutex-desktop:event";

export type InvokeMethod = keyof DesktopApi;

export interface PreloadBridge {
  uninstall: UninstallBridge;
  imageCache?: import("./imageCache").ImageCacheBridge;
  debug?: import("./debug").DebugBridge;
  browser?: import("./browser").BrowserBridge;
  /** Calls to the focus host (`HostsState.active`); host-list calls go to main. */
  api: DesktopApi;
  /**
   * Daemon calls to one connected host (multi-host RFC §5), bound to its current connection: a
   * call made before that host reconnects is refused (C-011 per host). Unknown / unconnected host:
   * every call rejects.
   */
  apiFor?(hostId: string): DaemonApi;
  /** Agent pages: one-use opaque frame documents of HTML artifacts (shared/frames.ts, §10.2). */
  frames?: import("./frames").FramesBridge;
  /** Signed first-party module packs (shared/modulePacks.ts, docs/desktop-modules.md §23). Absent in plain browser previews unless mocked. */
  modulePacks?: import("./modulePacks").ModulePacksBridge;
  /** Developer mode for modules (shared/moduleDev.ts, docs/desktop-modules.md §30.5). Absent in plain browser previews unless mocked. */
  moduleDev?: import("./moduleDev").ModuleDevBridge;
  /** A module's own data folder and the native file pick / save (shared/moduleData.ts, §30.6). Absent in plain browser previews unless mocked. */
  moduleData?: import("./moduleData").ModuleDataBridge;
  /** The desk pet window service (shared/deskPet.ts, §29). Absent in plain browser previews unless mocked. */
  deskPet?: import("./deskPet").DeskPetBridge;
  /** The one voice call (shared/voice.ts). Absent in plain browser previews unless mocked. */
  voice?: import("./voice").VoiceBridge;
  on<K extends keyof DesktopEvents>(event: K, listener: (payload: DesktopEvents[K]) => void): () => void;
  /** Event delivery timing for freeze records (shared/eventTiming): counts and durations only. Absent in the browser preview. */
  eventTiming?: import("./eventTiming").EventTimingBridge;
  platform: NodeJS.Platform;
  /** Window chrome (custom title bar). Absent in the browser preview. */
  window?: WindowBridge;
  /** Desktop shell (tray, close behaviour, attention badge). Absent in the browser preview. */
  shell?: ShellBridge;
  /** Self-update (portable installs). Absent in the browser preview unless mocked. */
  update?: UpdateBridge;
  /** Settings → 关于 → 已知问题 from the release branch (shared/knownIssues.ts). Absent in the browser preview. */
  knownIssues?: import("./knownIssues").KnownIssuesBridge;
  /** 显卡加速 (shared/gpuStatus.ts): Settings → 关于 and the one-time notice. Absent in the browser preview unless mocked. */
  gpuStatus?: import("./gpuStatus").GpuStatusBridge;
  /** 「Director 头像」 personal portrait folder in userData (shared/directorAvatars.ts). Absent in a plain browser. */
  directorAvatars?: import("./directorAvatars").DirectorAvatarsBridge;
  /** 中文字体包 in userData (shared/fontCatalog.ts, main/fontPack.ts). Absent in a plain browser. */
  fontPack?: import("./fontCatalog").FontPackBridge;
  /** 拟人头像包 in the owner's folder in userData (shared/portraitPacks.ts). Absent in a plain browser. */
  iconPacks?: import("./iconPacks").IconPacksBridge;
  portraitPacks?: import("./portraitPacks").PortraitPacksBridge;
  portraitCollections?: import("./portraitCollections").PortraitCollectionsBridge;
}

export const WINDOW_CHANNEL = "cutex-desktop:window";
export const TITLEBAR_HEIGHT = 40;
export type WindowAction = "minimize" | "toggleMaximize" | "close";
/** A desk window (multi-window, main/deskShell.ts) changed: the owner closed it, it took the focus, or (`state`) it was maximised / restored / put in full screen. */
export interface DeskWindowEvent {
  deskId: string;
  kind: "closed" | "focus" | "state";
  /** `state`: the window now. */
  maximized?: boolean;
  fullscreen?: boolean;
  /** `state` of a message popout: 置顶 (its bar's pin, main/popoutOnTop.ts). */
  onTop?: boolean;
}
/** A window's state for its drawn buttons (components/WindowControls): □ or the restore icon; none in full screen. */
export interface WindowState {
  maximized: boolean;
  fullscreen: boolean;
  /** A message popout's 置顶 (absent: not a popout, or an older main). */
  onTop?: boolean;
}
/** Main's answer to a desk request: the desk id and the one-use window.open name. */
export interface DeskTicket {
  deskId: string;
  name: string;
}
/** Desk windows (multi-window P1): main admits a window.open only with a ticket it issued. */
export interface DeskBridge {
  /** A ticket for one window.open("about:blank", ticket.name); `deskId` reopens a remembered desk. Null: too many desks. */
  ticket(deskId?: string): Promise<DeskTicket | null>;
  /**
   * A ticket for a message popout (在浮窗中打开, owner 2026-12-12): the same one-use window.open name, not behind 多窗口, its
   * own cap; the window opens where DesktopPrefs.messagePopoutDisplay says. Null: too many popouts. Absent: older preloads.
   */
  popoutTicket?(): Promise<DeskTicket | null>;
  /** Bring a desk window (null: the main window) to the front. False: no such desk. */
  focus(deskId: string | null): Promise<boolean>;
  close(deskId: string): Promise<void>;
  /**
   * 置顶 on / off for a message popout (its bar's pin, owner 2026-12-14); the next popout opens the same way. False: no
   * such popout. Absent: older preloads.
   */
  setOnTop?(deskId: string, on: boolean): Promise<boolean>;
}
export interface WindowBridge {
  /** `deskId`: a desk window's own controls (main checks it opened that desk); absent = the main window. */
  control(action: WindowAction, deskId?: string): Promise<void>;
  /** Desk windows; absent in a plain browser and older preloads. */
  desk?: DeskBridge;
  /** Recolor the native Windows caption buttons to match the app theme. */
  setChrome(colors: { color: string; symbolColor: string }): Promise<void>;
  /**
   * The window colour (theme + palette, `--win`): main paints the window with it now and at the next
   * start before the page draws, so a 宣纸 / 暮色 window does not flash white / grey first. Optional:
   * older preloads and the browser preview lack it.
   */
  setBackground?(color: string): Promise<void>;
  /**
   * The app's light / dark as the theme setting resolves it: cutex's own pages in the in-app browser (service
   * tabs) are told it; other sites keep the OS preference. Optional like setBackground.
   */
  setScheme?(scheme: "light" | "dark"): Promise<void>;
  /**
   * Native caption buttons drawn by the OS and their side: macOS' traffic lights ("left"). Windows and Linux: null —
   * the app draws them (components/WindowControls; Windows' overlay "right" until 2026-12-02).
   */
  nativeControls: "right" | "left" | null;
  /** The window's (`deskId`: one of its desks') maximised / full-screen state; null: no such window. Optional: older preloads. */
  state?(deskId?: string): Promise<WindowState | null>;
}

export const SHELL_CHANNEL = "cutex-desktop:shell";
/** `newChat`: start a quick chat (tray); `notifySettings`: open Settings › 通知 at 通知方式 (the 置顶提醒窗's 全部设置). */
export type ShellCommand = "newChat" | "notifySettings";
/** What the window close button does: hide to the tray (default) or quit the app. */
export type CloseBehavior = "tray" | "quit";
export type ShellLocale = AppLocale;
/** One term's singular / plural (zh: the same word) — the shape of the renderer's lib/terms TermSet entry. */
export interface ShellTermForms {
  one: string;
  many: string;
}
/**
 * The resolved display terms (Settings → 通用 → 称呼) for the current UI locale, mirrored to main so
 * the tray / taskbar text follows them. The renderer's localStorage stays the only store; this is a
 * transport copy the renderer re-pushes on every change (owner 2026-10-13: the tray must not
 * hard-code 「agent」 and must follow a custom word).
 */
export interface ShellTerms {
  agent: ShellTermForms;
  subagent: ShellTermForms;
  director: ShellTermForms;
  owner: ShellTermForms;
}
/**
 * The mirror carries the UI locale the terms were resolved for: main uses them only while
 * `locale` matches the current prefs locale, so a language switch (or a lost / reordered push)
 * can never render a new sentence with the previous language's words (review 2026-10-13).
 */
export interface ShellTermsPref {
  locale: ShellLocale;
  terms: ShellTerms;
}
/** Desktop-local prefs the main process needs (stored by main in userData/desktop-prefs.json). */
export interface DesktopPrefs {
  memoryHost?: import("@cutex-desktop/cutex-client").MemoryHost;
  /** 外观 → 应用图标 on this device (shared/appIcons.ts); absent = the default style (螺钿). Main applies it to the tray,
   *  windows, notifications and (Windows) the shortcuts it owns; the renderer syncs the choice. */
  appIcon?: string;
  /** Owner-enabled desktop diagnostics; absent is off. */
  debugMode?: boolean;
  closeBehavior: CloseBehavior;
  /** True once the owner picked 关闭窗口时 (Settings or the first-close notice). Until then Linux may
   *  fall back to quitting (no StatusNotifier host) or asks once (shared/shell.ts closeAction). */
  closeBehaviorChosen?: boolean;
  /** macOS 开机时自动打开 → 启动后最小化到托盘 (no launch arguments there; Windows / Linux keep it in the login item). */
  loginStartHiddenMac?: boolean;
  /** The one-time Linux first-close notice was shown. */
  trayNoticeShown?: boolean;
  /** Last UI locale reported by the renderer (tray labels before the renderer has loaded). */
  locale: ShellLocale | null;
  /** Mirrored resolved terms with their locale tag (see ShellTermsPref); null until first push. */
  terms?: ShellTermsPref | null;
  /** Minutes between update checks; 0 = never (only for portable installs, see UpdateStatus). */
  updateCheckMinutes: number;
  /** Git URL / path fetched for updates instead of the source checkout's origin (no UI yet; the env
   *  `CUTEX_DESKTOP_UPDATE_REMOTE` wins). Absent = origin. */
  updateRemote?: string;
  /** Per-channel update remotes (no UI; resolveUpdateRemote in shared/update.ts): `main` (开发版) /
   *  `release` (正式版) fetch from these instead of `updateRemote` / origin. The env still wins. */
  updateRemotes?: { main?: string; release?: string };
  /** Device methods this device turned off for itself (Settings → 通知 → 本设备); main skips them too (big alert). */
  notifyOff: DeviceOff;
  /** This desktop's update proxy (shared/proxy.ts); absent = follow the system. Credentials are kept by main. */
  updateProxy?: UpdateProxyPref;
  /** Main only (never in ShellState): the manual update proxy's `user:password`, safeStorage-encrypted, base64. */
  updateProxyAuth?: string;
  /** Settings → 通用 → 允许远程关闭这个桌面 (cutex `client-remote-close`); absent = allowed. Sent in every presence. */
  allowRemoteClose?: boolean;
  /** Settings → 通用 → 窗口 → 多窗口 (multi-window, docs/desktop-modules.md §24.17); absent = off. Main refuses desk
   *  tickets while off (main/deskWindows.ts). Changed only by the setting (`setMultiWindow`) or the one-time migration. */
  multiWindow?: boolean;
  /** The one-time migration of the renderer's old 多窗口 value is used up (shared/shell.ts multiWindowChange). */
  multiWindowMigrated?: boolean;
  /** Where the 置顶提醒窗 shows (shared/alertDisplay.ts); absent = 跟随当前窗口. */
  ownerAlertDisplay?: import("./alertDisplay").AlertDisplayPref;
  /** Where a message popout (在浮窗中打开) opens (shared/popoutDisplay.ts); absent = 跟随当前窗口. */
  messagePopoutDisplay?: import("./popoutDisplay").PopoutDisplayPref;
}
export interface ShellState {
  prefs: DesktopPrefs;
  /** False when the tray couldn't be created (closing then quits regardless of the pref). */
  trayAvailable: boolean;
  /** Linux: no StatusNotifier host on the session bus, so the tray icon is likely invisible (closing
   *  quits until the owner explicitly picks 隐藏到托盘). */
  trayHostMissing?: boolean;
  /** Electron `Notification.isSupported()` (desktop notifications from main). */
  notificationsSupported?: boolean;
  /**
   * false: this run may not alert outside its window (a side instance: shared/osAlerts.ts) — no desktop notification,
   * sound or 置顶提醒窗; in-app marks still work. Absent (older main) = allowed.
   */
  osAlerts?: boolean;
  /** The OS account name (`os.userInfo().username`): the default 「你的名字」 of the identity menu. Never sent anywhere. */
  osUserName?: string | null;
  /** Help & docs can open the README: a local copy (source checkout, release package, dev repo) or, on a packaged app, the published page. */
  quickstart?: boolean;
  /** 外观 → 应用图标 as applied here. `shortcuts`: Windows shortcuts of this install now showing it (Start menu,
   *  desktop, taskbar pins); null where this install has none main manages (macOS / Linux / a dev or side run). */
  appIcon?: { id: string; shortcuts: number | null };
}
/** A desktop notification raised through main (Electron `Notification`, works while hidden to the tray). */
export type { ServiceNotificationOpen } from "./serviceNotifications";
export interface ShellNotification {
  /** Click → `notifyClick` with this key; also the replace tag. */
  key: string;
  title: string;
  body: string;
  /** Urgent (notification level 紧急): on Windows 11 an important notification, shown during Do Not Disturb when allowed (shared/toastXml.ts). */
  urgent?: boolean;
}
/** A big alert for any urgent event (not an owner_notify record): the alert window with 打开 / 知道了. */
export interface ShellEventAlert {
  key: string;
  agentId: string | null;
  agentName: string;
  /** What happened (event title). */
  title: string;
  text: string;
  sound: boolean;
}
/**
 * Take back what no longer needs the owner (handled in the app): event big alerts and desktop
 * notifications by occurrence key (`keys`) or key prefix (`prefixes`, e.g. `req:<agent>:`), and
 * owner_notify big alerts the renderer saw closed (`notes`, in case main missed the host event).
 */
export interface ShellRetract {
  keys?: string[];
  prefixes?: string[];
  notes?: { hostId: string; notificationId: string }[];
}
export type ShellRequest =
  | { op: "remoteCopies"; request: import("./remoteCopyRequests").CopyRequest }
  /** Plain file attachments (shared file transfer 1C); `addPaths` only from preload's addFiles. */
  | { op: "fileUploads"; request: import("./fileUploads").FileUploadRequest | { kind: "addPaths"; hostId: string; sessionId: string; paths: string[] } }
  | { op: "filePathInfo"; hostId: string; path: string }
  | { op: "filePath"; hostId: string; path: string; action: "reveal" | "open" | "run" }
  | { op: "state" }
  /** 后台页面保留: memory / pressure / 离开 now (main/keepAliveSignals.ts; then the keepAliveSignals event). */
  | { op: "keepAliveSignals" }
  | { op: "setCloseBehavior"; value: CloseBehavior }
  /** 开机时自动打开 (shared/loginItem.ts): read back from the system / change it (refused for side instances). */
  | { op: "loginItem" }
  | { op: "setLoginItem"; enabled: boolean; startHidden: boolean }
  | { op: "setAppIcon"; id: string }
  | { op: "ensureAppearance"; id: string }
  | { op: "setLocale"; value: ShellLocale }
  | { op: "setTerms"; value: ShellTermsPref | null }
  | { op: "setAttention"; count: number }
  | { op: "setUpdateCheckMinutes"; value: number }
  | { op: "setUpdateProxy"; value: UpdateProxyRequest }
  | { op: "logError"; kind: "error" | "unhandledrejection" | "reported"; message: string; stack?: string }
  | { op: "openLogs" }
  | { op: "openUpdateLog" }
  | { op: "openQuickstart" }
  | { op: "quit" }
  | { op: "rendererReady" }
  | { op: "setZoom"; factor: number }
  | { op: "setNotifyOff"; value: DeviceOff }
  | { op: "alertDisplays" }
  | { op: "setAlertDisplay"; value: import("./alertDisplay").AlertDisplayPref }
  | { op: "popoutDisplays" }
  | { op: "setPopoutDisplay"; value: import("./popoutDisplay").PopoutDisplayPref }
  | { op: "notify"; notification: ShellNotification }
  | { op: "eventAlert"; alert: ShellEventAlert }
  | { op: "retractAlerts"; retract: ShellRetract }
  | { op: "setAllowRemoteClose"; value: boolean }
  | { op: "setMemoryHost"; value: import("@cutex-desktop/cutex-client").MemoryHost }
  | { op: "setMultiWindow"; value: boolean }
  | { op: "migrateMultiWindow"; value: boolean }
  | { op: "remoteClose" }
  | { op: "answerRemoteClose"; action: import("./remoteClose").RemoteCloseAction }
  | { op: "boardWasUsed" };
export interface ShellBridge {
  remoteCopies?<T = import("./remoteCopies").CopyState>(request: import("./remoteCopyRequests").CopyRequest): Promise<T>;
  /** Plain file attachments of a draft: list / pick (main's dialog) / retry / discard / remove a committed one. */
  fileUploads?<T = unknown>(request: import("./fileUploads").FileUploadRequest): Promise<T>;
  /** Dropped or pasted files: preload resolves each File's own path (none for in-memory data: those are skipped). */
  addFiles?(hostId: string, sessionId: string, files: File[]): Promise<import("./fileUploads").FileUploadView[]>;
  /** Eligibility only; main revalidates immediately before opening. `runnable`: a script / program (打开 refuses it; 运行… may). */
  filePathInfo?(hostId: string, path: string): Promise<{ canOpen: boolean; runnable?: "script" | "program" }>;
  /** User-selected local filesystem actions, independent of daemon connectivity. `run`: main asks in its own native dialog first. */
  filePath?(hostId: string, path: string, action: "reveal" | "open" | "run"): Promise<void>;
  state(): Promise<ShellState>;
  /** 后台页面保留: this machine's memory, pressure and 离开 now (then the keepAliveSignals event). */
  keepAliveSignals?(): Promise<import("./keepAlive").KeepAliveSignals>;
  setCloseBehavior(value: CloseBehavior): Promise<ShellState>;
  loginItem(): Promise<import("./loginItem").LoginItemState>;
  setLoginItem(enabled: boolean, startHidden: boolean): Promise<import("./loginItem").LoginItemState>;
  /** 外观 → 应用图标: a style id of shared/appIcons.ts (main refuses others); resolves once main applied it. */
  setAppIcon?(id: string): Promise<ShellState>;
  ensureAppearance?(id: string): Promise<void>;
  setLocale(value: ShellLocale): Promise<void>;
  /** The resolved terms of the current UI locale (Settings → 通用 → 称呼); null = back to defaults. */
  setTerms?(value: ShellTermsPref | null): Promise<void>;
  /** Number of agents waiting for the user (approval / question); sent only on change. */
  setAttention(count: number): Promise<void>;
  setUpdateCheckMinutes(value: number): Promise<ShellState>;
  /** This desktop's update proxy (updater requests only); throws on an invalid URL or, with credentials, no keyring. */
  setUpdateProxy?(value: UpdateProxyRequest): Promise<ShellState>;
  /** Append to the desktop error log (userData/logs/errors.jsonl). */
  logError(entry: { kind: "error" | "unhandledrejection" | "reported"; message: string; stack?: string }): Promise<void>;
  /** Open the log folder in the file manager. */
  openLogs(): Promise<void>;
  openUpdateLog(): Promise<void>;
  /** Open the README in the UI's language: the local copy, or the published page on a packaged app or when the file cannot be opened (only when `ShellState.quickstart`). */
  openQuickstart?(): Promise<void>;
  /** Quit the app for real (not hide to the tray): the tray menu's 退出. */
  quit?(): Promise<void>;
  /** The UI rendered (confirms a just-installed update; see main/updater.ts). */
  rendererReady(): Promise<void>;
  /** Window zoom factor (Settings → 外观 → 界面缩放), 0.5–2.5. */
  setZoom?(factor: number): Promise<void>;
  /** This device's off switches for device methods (persisted by main). */
  setNotifyOff?(value: DeviceOff): Promise<ShellState>;
  /** The connected displays and where the 置顶提醒窗 shows (shared/alertDisplay.ts). */
  alertDisplays?(): Promise<{ displays: import("./alertDisplay").DisplayInfo[]; pref: import("./alertDisplay").AlertDisplayPref }>;
  /** Where the 置顶提醒窗 shows on this device (main checks it). */
  setAlertDisplay?(value: import("./alertDisplay").AlertDisplayPref): Promise<ShellState>;
  /** The connected displays and where a message popout opens (shared/popoutDisplay.ts). */
  popoutDisplays?(): Promise<{ displays: import("./alertDisplay").DisplayInfo[]; pref: import("./popoutDisplay").PopoutDisplayPref }>;
  /** Where a message popout opens on this device (main checks it). */
  setPopoutDisplay?(value: import("./popoutDisplay").PopoutDisplayPref): Promise<ShellState>;
  /** Show a desktop notification from main (silent: sound is its own method). */
  notify?(notification: ShellNotification): Promise<void>;
  /** Show an event in the big alert window. */
  eventAlert?(alert: ShellEventAlert): Promise<void>;
  /** Close event big alerts / desktop notifications / owner_notify big alerts that were handled. */
  retractAlerts?(retract: ShellRetract): Promise<void>;
  /** Settings → 通用 → 允许远程关闭这个桌面: stored by main, re-sent to every host's presence at once. */
  setAllowRemoteClose?(value: boolean): Promise<ShellState>;
  /** Settings → 通用 → 窗口 → 多窗口: the owner's switch, stored by main (which refuses desk tickets while off). */
  setMemoryHost?(value: import("@cutex-desktop/cutex-client").MemoryHost): Promise<ShellState>;
  setMultiWindow?(value: boolean): Promise<ShellState>;
  /** The renderer's old 多窗口 value (P6 pref / P1–P3.5 flag): main adopts it at most once (shared/shell.ts multiWindowChange). */
  migrateMultiWindow?(value: boolean): Promise<ShellState>;
  /** The running remote-close countdown (null: none); the `remoteClose` event follows changes. */
  remoteClose?(): Promise<import("./remoteClose").RemoteCloseView | null>;
  /** The countdown's 取消 / 立即关闭. */
  answerRemoteClose?(action: import("./remoteClose").RemoteCloseAction): Promise<void>;
  /** 项目看板 retired (owner 2026-12-21): whether this device used the old window (its prefs file exists), read once for
   *  the one-time note (lib/boardRetired). */
  boardWasUsed?(): Promise<boolean>;
}

export const UPDATE_CHANNEL = "cutex-desktop:update";
/** Self-update of a portable install (scripts/package-portable.mjs): git fetch the source checkout,
 *  and on request pull → pnpm install → build → package a new release → switch `current` → relaunch.
 *  A release package (binary install): download → verify (minisign + SHA256SUMS) → unpack → switch. */
export type UpdateStep = "pull" | "install" | "build" | "package" | "download" | "verify" | "unpack" | "switch";
export interface UpdateStatus {
  /** unsupported: this install cannot update itself right now (`code` says why, `reason` has the detail
   *  for the tooltip / update.log). Never shown as an error: no sidebar button, a quiet line in Settings. */
  state: "unsupported" | "idle" | "checking" | "available" | "updating" | "ready" | "error";
  reason?: string;
  code?: UpdateUnsupportedCode;
  /** unsupported only: a later check may succeed (the remote was unreachable); Settings offers a retry. */
  retryable?: boolean;
  /** The branch this install follows (resolveChannel in shared/update.ts); absent for dev runs. */
  channel?: string;
  /** Settings may switch the channel (开发版 main / 正式版 release): a portable install with a source checkout. */
  canSwitchChannel?: boolean;
  /** Where updates come from, credentials stripped (displayRemote): the channel's remote or origin's URL. */
  source?: string;
  /** The page new packages are downloaded from (https; the package's recorded `releasePage`): unsupported
   *  `releasePackage` installs and binary self-updating ones. Settings opens it in the system browser. */
  releasePage?: string;
  /** A release package that updates itself from GitHub releases (download + verify + unpack; no git). */
  binary?: boolean;
  /** `version`: the package version (binary installs). */
  current: { commit: string; committedAt: string | null; version?: string } | null;
  /** Newest commit on the update source's channel branch when it is ahead of the running build.
   *  `offMain`: a comparable source commit actually diverges from the channel; `count` is 0.
   *  Missing build/source objects use `sourceComparison: unknown`, never `offMain`.
   *  `switchChannel`: the channel was switched and its head is older
   *  than the running build — offered (never installed silently) as the switch to that channel.
   *  Binary installs: `version` of the newest release (commit "", count 0, subject = release name). */
  latest: { commit: string; committedAt: string; subject: string; count: number; offMain?: boolean; switchChannel?: boolean; version?: string;
    /** Source updates build locally; unknown provenance must not be described as a fork. */
    sourceBuild?: boolean; sourceComparison?: "ahead" | "unknown" | "diverged" | "switch"; installedReleaseVersion?: string;
  } | null;
  step?: UpdateStep;
  /** Last lines of the failing step (state "error"). */
  error?: string;
  /** Only a local AppArmor policy check may flag its error as actionable installation guidance. */
  appArmorBlocked?: boolean;
  /** An unfinished switch this process cannot recover: the next start resumes it (finishes or restores the previous
   *  release), so Settings says to restart the app instead of offering a retry that cannot act. */
  restartToRecover?: boolean;
  /** The start's own recovery failed (a restart already did not help): the owner resolves it from the update log. */
  manualRecovery?: boolean;
  checkedAt?: string;
  /** Releases moved out of `<base>/releases` into `dir` (`<base>/old-releases`, shared/releases.ts);
   *  deleted automatically `autoDeleteDays` after the move, or now via deleteOldReleases. Absent until
   *  Settings requests it or resource preservation fails (portable installs only). */
  oldReleases?: { count: number; bytes: number; autoDeleteDays: number; dir: string; partialCode?: "EPERM" | "EACCES" };
  /** The archive could not be measured. Never retain a previous total or expose a filesystem message. */
  oldReleasesIssue?: { code?: string; deleteFailed: boolean };
}
export type UpdateRequest = { op: "state" } | { op: "check" } | { op: "apply" } | { op: "restartToRecover" } | { op: "setChannel"; channel: string } | { op: "requestOldReleases" } | { op: "deleteOldReleases" };
export interface UpdateBridge {
  state(): Promise<UpdateStatus>;
  check(): Promise<UpdateStatus>;
  /** Starts the update; progress arrives as updateStatus events; ends with a relaunch. */
  apply(): Promise<UpdateStatus>;
  /** status.restartToRecover: quit completely and reopen through `current`, which resumes the unfinished switch. */
  restartToRecover?(): Promise<UpdateStatus>;
  /** Follow another channel (`main` / `release`): writes `<base>/channel`, then checks again. */
  setChannel?(channel: string): Promise<UpdateStatus>;
  requestOldReleases?(): Promise<void>;
  /** Delete everything in `<base>/old-releases` now (Settings → 更新与诊断 → 删除旧版本). */
  deleteOldReleases?(): Promise<UpdateStatus>;
}

/**
 * Owner 唤醒 (agent-messages-v2, docs/research/agent-messaging.md §6.2a): queue an owner input that
 * makes the agent read its pending notes (a turn at once when idle). params {}; result
 * {pendingNotes, started}. Sent on the session-requests route like the other session actions.
 */
export const MESSAGES_WAKE_METHOD = "cutex/agentBus/wake";
import { GEMINI_AUTHORITY_METHOD } from "./geminiAuthority";
import { AUTO_ONLINE_METHOD } from "./autoOnline";
import { OWNER_START_LOCK_METHOD } from "./ownerStartLock";

export const SESSION_ACTION_METHODS = [
  "cutex/session/metadata/update",
  "cutex/session/retire",
  "cutex/session/restore",
  "cutex/session/fork",
  "cutex/session/delete",
  "cutex/session/visibility/hide",
  "cutex/session/visibility/show",
  "cutex/runtime/offline",
  "cutex/runtime/online",
  // Only the Claude tool switches, memoryInjection and an offline agent's model / effort (`patch` checked in main: shared/sessionDefaults).
  "cutex/session/defaults/update",
  MESSAGES_WAKE_METHOD,
  // Gemini 「Cutex 接管 / agy 原生」 (owner-only; keys checked in main: shared/geminiAuthority).
  GEMINI_AUTHORITY_METHOD,
  // 开机自动上线 (owner-only; `{ enabled }` checked in main: shared/autoOnline).
  AUTO_ONLINE_METHOD,
  // 主人启动锁 (owner-only; `{ enabled }` checked in main: shared/ownerStartLock).
  OWNER_START_LOCK_METHOD,
] as const;
/** The `cutex/session/defaults/update` patch keys the renderer may send (boolean values; memoryInjection: cutex agent-memory-injection). */
export const SESSION_DEFAULTS_KEYS = ["claudeAllowWrite", "claudeAllowExec", "memoryInjection"] as const;
/** `cutex/session/defaults/update` text keys (批量换模型: an offline agent's model / effort for its next start). */
export const SESSION_DEFAULTS_MODEL_KEYS = ["model", "reasoningEffort"] as const;
export type SessionActionMethod = (typeof SESSION_ACTION_METHODS)[number];

/** cute-codex ThreadBackgroundTerminal (rssKb narrowed to number for IPC). */
export interface BackgroundTerminal {
  itemId: string;
  processId: string;
  command: string;
  cwd: string;
  osPid: number | null;
  cpuPercent: number | null;
  rssKb: number | null;
}

export type ProjectMutationOperation =
  | { kind: "add_member"; cutex_session_id: string }
  | { kind: "detach_member"; cutex_session_id: string }
  | { kind: "set_workspace_root"; workspace_root: string | null }
  // project-archive-members (cutex): archive the members with it (skipped ones listed in `member_changes`); omitted = only the project.
  | { kind: "archive"; archive_members?: true }
  | { kind: "restore" }
  | { kind: "create"; director_cutex_session_id: string; presentation: { display_name: string; badge_label: string; color: string } }
  // project-optional-director (cutex): the Director is optional and can be assigned / cleared later.
  // project-create-workspace-root: `create_workspace_root` creates a missing directory on the host.
  | { kind: "create_project"; presentation: { display_name: string; badge_label: string; color: string }; workspace_root?: string | null; director_cutex_session_id?: string | null; create_workspace_root?: boolean }
  | { kind: "assign_director"; cutex_session_id: string }
  | { kind: "clear_director" }
  // owner-rotation (cutex): replace the Director with an existing agent in one commit (the former one
  // stays a member, Operator grants are kept); the authority epoch fence is required.
  | { kind: "rotate_director"; successor_cutex_session_id: string }
  // project-member-settings-v1: whether this project's Director may turn Ultrafast on for members (default off).
  | { kind: "set_director_ultrafast"; allowed: boolean };

export interface ProjectMemoryView {
  dir: string;
  /** MEMORY.md (index) content, if present. */
  index?: string | null;
  /** Content hash of MEMORY.md (`sha256:…`); null / absent when there is no index. */
  indexRevision?: string | null;
  entries: ProjectMemoryEntryView[];
  /** project-memory-index-v2: the project's allowed area slugs, in its order (empty when unconfigured). */
  areaVocabulary?: string[];
  /** project-memory-index-v2 (optional, if cutex sends it): display names of the slugs. */
  areaLabels?: Record<string, string>;
  /** project-memory-index-v2: problems of the generated MEMORY.md / the project's memory configuration. */
  indexProblems?: MemoryCheck[];
  [k: string]: unknown;
}

export interface ProjectMemoryEntryView {
  file: string; name: string; description?: string | null; type?: string | null; bytes?: number | null; updatedAt?: string | null; revision?: string;
  /** project-memory-index-v2: area slugs, review date (YYYY-MM-DD) and the date cutex first saw the file. */
  areas?: string[];
  review?: string | null;
  createdAt?: string;
  problems?: MemoryCheck[];
  [k: string]: unknown;
}

/** cutex project-memory-index-v2 MemoryProblem: a warning by code (labels by code, a generic one for future codes).
 *  Entry codes: invalid_frontmatter, missing_description, description_too_long, name_mismatch, invalid_areas, unknown_area
 *  (value = slug), invalid_review, review_due (value = date), body_too_large, missing_local_path (value = path). Index
 *  codes: index_lines_near_limit, index_bytes_near_limit, index_disk_limit, invalid_area_vocabulary, index_header_too_long. */
export interface MemoryCheck { code: string; value?: string; actual?: number; limit?: number }

/** A project memory write / delete. Refusals come back as data (codes are cutex's), not as thrown errors, so a
 *  conflict's revision survives IPC. `currentRevision` on `revision_conflict`: the file's revision now (null = gone). */
export type ProjectMemoryMutation =
  /** `createdVersionId` (memory-revert hosts that report it): the version this write / delete recorded; absent when it
   *  recorded none, or on an older host. */
  | { ok: true; file: string; revision: string | null; indexUpdated: boolean; createdVersionId?: string }
  | { ok: false; code: "revision_conflict"; currentRevision: string | null; message: string }
  | { ok: false; code: "invalid_memory_file" | "invalid_memory_content" | "memory_not_found" | "memory_index_read_only" | "other"; message: string };

/** `GET /v2/artifacts/{id}`. */
export interface ArtifactView {
  artifact: Record<string, unknown>;
  encoding: "utf8" | "base64";
  content: string;
}

/** Owner commands on a delegation (`POST /v2/sessions/{id}/cutex/requests`). */
export type AskCommandMethod = "cutex/ask/stop" | "cutex/ask/close" | "cutex/ask/retry" | "cutex/ask/resume";
export const ASK_COMMAND_METHODS: readonly AskCommandMethod[] = ["cutex/ask/stop", "cutex/ask/close", "cutex/ask/retry", "cutex/ask/resume"];
