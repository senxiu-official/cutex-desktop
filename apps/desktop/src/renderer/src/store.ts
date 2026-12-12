import { noteOwnerMessage } from "./lib/activityFeed";
import { recordWorktree } from "./lib/worktreeRecords";
import type { NewProfileStart } from "./lib/newProfileModel";
import { BACKGROUND_WORK_METHOD, BackgroundWorkProjection, backgroundWorkChange } from "../../shared/backgroundWork";
import { CLAUDE_DIAGNOSTICS_METHOD, claudeDiagnosticsChange, withoutClaudeDiagnostics } from "../../shared/claudeDiagnostics";
import { runtimeUnreachableWire } from "../../shared/runtimeUnreachable";
import { projectPauseReasons } from "../../shared/projectPause";
import { usesInputLedger, usesOwnerCarries, usesInputDisposal } from "./lib/deliveryMode";
import { applyInputLedgerNotification, applyInputLedgerSnapshot, bootstrapSnapshot, emptyInputLedgerSession, inputGetSnapshot, inputListSnapshot, inputLedgerReconnected, inputLedgerStreamReset, queueListSnapshot, type InputLedgerSession, type InputLedgerStep, type InputLedgerFetch, type InputLedgerSnapshot } from "./lib/inputLedger/alignment";
import type { InputAction, InputDisposeResult, InputRecord, SessionBootstrap } from "@cutex-desktop/protocol";
import { INPUT_SKIP_WAIT_FEATURE, OWNER_IDLE_BUSY_TIMELINE_FEATURE } from "@cutex-desktop/protocol";
import { predictedOwnerSurface, retryRefusal, type LedgerOwnerOutbox } from "./lib/inputLedger/owner";
import { acknowledgeLedgerOutbox, loadLedgerOutbox, persistLedgerOutbox } from "./lib/inputLedger/outbox";
import { mentionGrantFailureOf } from "@cutex-desktop/cutex-client/mentions";
import { addTombstone, hasTombstone, listTombstones, LOCAL_SEND_WHAT, pruneTombstones, tombstoneKey } from "./lib/inputLedger/nextUpTombstones";
import type { InputActionResult } from "./lib/inputLedger/actionResult";
import { projectNextUp, rowIdentity, shownInNextUp } from "./lib/inputLedger/nextUpRegistry";
import { migrateLegacyDelivery } from "./lib/inputLedger/migration";
import { interruptSelection, selectionParams, sendsManyAtOnce, unreadSteers, SUBMIT_SELECTION_MAX, INTERRUPT_SEND_MAX, TooManyToInterrupt } from "./lib/inputLedger/interruptSelection";
import { captureDebugError } from "./lib/debugState";
import type { EventCheckpoint, OwnerAdmission, OwnerJoinDelegation } from "@cutex-desktop/protocol";
import type { DesktopEvents, ThreadSettingsUpdateResult } from "../../shared/ipc";
import { appliesNextTurn, pairOf, settledBy, withoutFields, withPending } from "./lib/pendingSettings";
import { mentionRichText, wireForSend } from "./lib/mentionWire";
import { CutexApiError, LIVE_DELTAS_FEATURE } from "@cutex-desktop/cutex-client";
import { applyLiveDelta, invalidateLiveDeltas, fullTextItemTerminalOf } from "./lib/liveDeltas";
import { dshOnlyLaunch } from "./lib/dshLaunch";
import { forkCompletionNotice } from "./lib/forkProfile";
import { AGENT_PAUSE_CHANGED, parseAgentPause } from "../../shared/agentPause";
import { noteAgentPause } from "./lib/agentPause";
import { composerDrafts, insertComposerDraft } from "./lib/composerDrafts";
import { isFoldedConversation } from "./lib/foldedTest";
import { selectionAware, shownInActiveWindow } from "./lib/windowScope";
import { appHasFocus, appLookWindow } from "./lib/appFocus";
import { traceSendStage, type SendTraceRecord } from "../../shared/sendTrace";
import { layoutStore } from "./lib/userLayout";
import { create } from "zustand";
import { eventMediaNotice } from "../../shared/mediaBlobs";
import type { AdmissionRef, AsksPause, EventEnvelope, QueueAdmission, QueueItem, QueuePause, SessionResource, SubmitStrategy, UserInputSubmitResult } from "@cutex-desktop/protocol";
import { snapshotWithHeld } from "./lib/pendingMetadata";
import { paHostKeys, paShownName, usePaAgentsVersion } from "./lib/paNames";
import type { ApprovalsReviewer, CollaborationModeMask, ThreadGoalStatus } from "@cutex-desktop/protocol/codex/v2";
import { LAUNCH_REVIEWER_FEATURE, reviewerForCreate, type PermissionMode } from "@cutex-desktop/cutex-client/permissions";
import { claudeOnlyLaunch, codexOnlyLaunch } from "./lib/newAgentClaude";
import type { ApprovalDecision, ApprovalDecisionOrigin, ApprovalDecisionResult, ApprovalRecord, DaemonApi, DaemonState, ExtraInput, HostsState, ModelOption, MutationResult, QuotaGauge, ServerRequestReply, SessionActionMethod, SidebarSnapshot, ServiceView } from "../../shared/ipc";
import type { PaProjectCreationSelection } from "../../shared/personalAssistants";
import type { ClaudeLaunchMode, LaunchOverrides } from "../../shared/launch";
import { api, apiFor, bridge } from "./bridge";
import { hostEpoch as connEpochOf, scopeHosts } from "../../shared/hosts";
import { routeAgentHost } from "./lib/agentHostRoute";
import { activityTimes, nextPreview, plainPreview, previewFromResource, type ActivityPreview } from "./lib/activity";
import { markReverted, previewOfKept } from "./lib/revertedPreview";
import { emitNotify, retractNotify } from "./lib/notifyEvents";
import { retractionOfApproval, retractionOfHostEvent, startLookRetract } from "./lib/notifyRetract";
import { applyTurnEvent, endTurn, serverRequestEventOf, turnEventOf, turnOwnerOf, type TurnTriggerState } from "./lib/turnTriggers";
import { markSeenOn, recordTurnEndOn, recordTurnStartOn, turnEndOf, turnStartOf } from "./lib/turnUnread";
import { agentFeaturesOf, lacks, isAcpAgent } from "./lib/agentFeatures";
import { applyApprovalChange, approvalChangeOf, approvalOfToolEvent, APPROVALS_FEATURE, APPROVALS_LIVE_FEATURE, noteApprovalState, sortApprovals, withoutApproval } from "./lib/approvals";
import { approvalHeading } from "./lib/approvalTitle";
import { parseUnsupported } from "../../shared/unsupported";
import { QUEUE_STEER_FEATURE, markShownInRow, queueActionNotice, queueMergeNotice, queueSteerNotice, queueSteerRaw } from "./lib/queueSteer";
import { beginQueueInsert, clearQueueInsert, releaseQueueInsert, dismissQueueInsert, finishQueueInsert, hasQueueInsertRequest, insertFeedbackOf, linkQueueInsertDelivery, markQueueInsertDelivered, noteQueueInsertImageDelivery, queueInsertByToken, reconcileQueueInsert, setQueueInsertChecking, useQueueInsertFeedback } from "./lib/queueInsertFeedback";
import { withoutDeliveredOwnerItems } from "./lib/legacyDelivery/ownerInputDelivery";
import { OUTCOME_CHECK_DELAYS_MS, OUTCOME_EVENT_MIN_GAP_MS, OUTCOME_SLOW_POLLS_MS, rawErrorText, steerOutcome } from "./lib/legacyDelivery/steerOutcome";
import { hasImageInput, imageDeliveryOf, imageSteerMode, refusesImageSteer } from "./lib/imageSteer";
import { parseQueueSteerError } from "../../shared/queueSteer";
import { SteerRetryCancelled } from "@cutex-desktop/cutex-client";
import { runSteerRetry } from "./lib/steerRetries";
import { carrierHasImages, mergedText, planQueueMerge, queueItemText } from "../../shared/queueMerge";
import { withCode } from "./lib/unknownCode";
import { QUOTA_NATIVE_FEATURE, QUOTA_UPDATED_EVENT, quotaEventProfiles } from "./lib/quota";
import { newPendingSteer, recordedSteers, resolveChecked, settlePendingSteers, steerTurnIsLive, type PendingSteer, type SettleOptions, type SteerSettlement } from "./lib/legacyDelivery/pendingSteers";
import { runtimeOf } from "./lib/agentList";
import { loadPendingSteers, savePendingSteers } from "./lib/legacyDelivery/pendingSteerStore";
import { hasClientId, confirmOutbox, consumedOutboxIds, failOutbox, flushedOutboxEntry, flushOutbox, hasUnlandedTurn, markOutboxDispatched, markOutboxWaiting, newOutboxEntry, setOutboxStage, predictPlacement, pruneHidden, reconcileOutbox, removeOutbox, retryOutbox, sendErrorText, sendOutcomeUnknown, submitLandedPaused, updateOutbox, type OutboxEntry } from "./lib/legacyDelivery/outbox";
import { collaborationModeOf, seedThreadSettings } from "./lib/threadSettings";
import { applyEvent, settleStaleTurns, contextUsageFromLatest, contextUsageOf, emptyTimeline, insertInteraction, isChildThreadEvent, isDockEvent, planFromLatest, planSnapshotOf, seedContextUsage, seedInteractions, seedPlan, timelineFromThreadRead, type ThreadSettingsView, type TimelineState } from "./lib/timeline";
import { answeredRecord, elsewhereRecord, putRecord, recordsOf, requestTurnId, retainSessions, savedRecord, type InteractionRecord } from "./lib/interactionLog";
import { INTERACTION_HISTORY_FEATURE, INTERACTION_MAX_PAGES, INTERACTION_PAGE_LIMIT, INTERACTION_TURN_CHUNK, interactionKey } from "../../shared/interactionHistory";
import { USER_INPUT_OPTIONS_FEATURE } from "./lib/interactions";
import type { InteractionHistoryRecord } from "@cutex-desktop/protocol";
import { bootPlan, dismissPlan as dismissedPlan, restorePlan as restoredPlan, nextPlan, planTurnGone, revertDropsPlan } from "./lib/planState";
import { forgetFreshPlans, getCachedPlan, isPlanFresh, setCachedPlan } from "./lib/planCache";
import type { LatestPlan, SessionHistory } from "@cutex-desktop/protocol";
import { answerFailureOf } from "./lib/interactions";
import { childStatusFromEvent, claudeTaskApprovalFromEvent, claudeTaskStatusFromEvent, forgetSubAgents, subAgentsOf } from "./lib/subagents";
import { forgetClaudeTaskApprovals, noteClaudeTaskApproval, resetClaudeTaskApprovals } from "./lib/claudeTaskApprovals";
import { interruptSendText, pausedSection, restorePlan } from "./lib/queuePause";
import { OUTBOX_STUCK_MS, outboxLingerRecord } from "./lib/outboxDiagnostics";
import { ADMISSION_ORDER_FEATURE, applyMove } from "./lib/legacyDelivery/admissionOrder";
import { stopHeld } from "./lib/stopHold";
import { parseQueueMoveError, type QueueMoveErrorKind } from "../../shared/queueMove";
import { SIDEBAR_GROUP_IDS, untitledChatName } from "./lib/sidebar";
import { withRetiredDefaults } from "./lib/retiredSession";
import { isArchived, lifecycleFlip, listedIn } from "./lib/archivedAgent";
import { cachedSidebar, dropCachedSidebar, keepCachedSidebars, saveSidebar } from "./lib/sidebarCache";
import { emptyPendingChat, hasDraftContent, pendingChatSteps, type PendingChatState, type PendingDraft } from "./lib/pendingChat";
import { translate, type MessageKey } from "./i18n";
import { beginRuntimeStart, failedStartStatus, offlineRuntime } from "./lib/runtimeStart";
import { captureHostAction, fireHostReset, fireHostSwitch } from "./lib/hostSwitch";
import { componentEventOf } from "../../shared/components";
import { noteHostAccess } from "./lib/hostAccess";
import { hostData } from "./lib/hostScope";
import { hostFeatureSet, isOwnerFeatures, userAccessOf } from "../../shared/users";
import { claimHostIds, claimList, dropLegacy, hostKey, keyFocus, projectList, registerHostKeyed, setKeyFocus, writeList } from "./lib/hostKeys";
import { startDelegationSync, useDelegations } from "./lib/delegationStore";
import { recordRuntimeStop } from "./lib/runtimeStops";
import { startJobSync, useJobs } from "./lib/jobStore";
import { startRuntimePackageSync } from "./lib/runtimePackageStore";
import { hostBusyActionError } from "../../shared/hostBusyAction";
import { CREATOR_PATHS_CODE, creatorPathsBlock, creatorPathsWire } from "../../shared/creatorPaths";
import { pinnedModelBlock, pinnedModelWire, wireOf as pinnedModelWireOf } from "../../shared/pinnedModel";
import { directoryRootBlock, directoryRootWire, wireOf as directoryRootWireOf } from "../../shared/directoryRootBlock";
import { hostBusyActionKey, hostBusyActionShown, isHostBusyActionPending, runHostBusyAction } from "./lib/hostBusyActions";
import { useAgentMessages } from "./lib/agentMessageStore";
import { BOUNDED_BUS_FEATURE, BUS_PAGE_LIMIT, boundedBusPage, busHydrationTasks, busLinksOf, readLinkedBusMessages, type BusHydrationTask } from "./lib/boundedBus";
import { refreshPendingOwnerNotes, seedOwnerNotes, startOwnerNotifySync } from "./lib/ownerNotifyStore";
import { startBoardLink } from "./lib/boardLink";
import { noteCatalogNames } from "./lib/modelDisplay";
import { MESSAGES_WAKE_METHOD } from "../../shared/ipc";
import { GEMINI_AUTHORITY_METHOD } from "../../shared/geminiAuthority";
import { AUTO_ONLINE_METHOD } from "../../shared/autoOnline";
import { cloneTimeline, keepPagedTurns, historyPageSize, MAX_PAGE_TURNS, olderAfterPage, olderFromPage, prependHistory, INTERRUPT_STEER_CHECK_TURNS, STEER_CHECK_TURNS, type OlderHistory } from "./lib/historyPages";
import { getUiPrefs, setUiPref } from "./lib/prefs";
import { shareSidebar } from "./lib/sidebarShare";
import { agentManagementToolCompleted, coalescedRefresh, sidebarRefreshesForMethod, type CoalescedRefresh } from "./lib/coalescedRefresh";
import type { ItemId, PageParams } from "./modules/types";
import type { CustomizeRegion } from "./lib/customize";
import { openPageElsewhere, pageInShelfShown } from "./lib/pageOpener";
import { closeSettingsShelf, openSettingsShelf, resetSettingsSubPage, setSettingsShelfMaximized, useSettingsShelf } from "./lib/settingsShelf";
import { movedSettingsRoute } from "./lib/settingsNav";
import { boundedAdd, cacheMiss, hostIdentityChanged, idleViews, keepRecent, keptStale, OpenStats, sessionTag, viewCacheMissRecord, type CacheMissReason, type OpenSource } from "./lib/warmViews";
import { keepAliveNow } from "./lib/keepAliveState";
import { isViewOf, viewKey, viewKeyParts, type ViewKey } from "./lib/viewKey";
import { FrameBatch, isStreamDelta } from "./lib/streamBatch";
import { forgetAgentPicture } from "./lib/agentPicture";
import { readIssue, type ReadIssue } from "./lib/transientError";
import { withEffectiveAvatar } from "./lib/sessionAvatarShape";
import { agentUsageChanged } from "./lib/usageSignal";

/** Notices of the move refusals cutex names (shared/queueMove). */
const QUEUE_MOVE_NOTICES: Record<QueueMoveErrorKind, MessageKey> = {
  conflict: "queue.move.conflict",
  passingNotAllowed: "queue.move.passingNotAllowed",
  gone: "queue.move.gone",
};

export interface SessionView {
  loading: boolean;
  error: string | null;
  resyncing: boolean;
  connection: "connecting" | "live" | "retrying";
  runtimeGeneration: number;
  timeline: TimelineState;
  /** cutex-held user input queue (survives window close, shared with the TUI). */
  queue: QueueItem[];
  /** Positive queueId/clientId correlations retained while this view is loaded (not a second queue). */
  deliveredOwnerQueueIds?: ReadonlySet<string>;
  /** cutex queue pause after a plain stop (queue-pause): nothing is auto-sent while set. */
  queuePause: QueuePause | null;
  /** cutex asks pause (asks-pause-v2): only an explicit owner 暂停委托 sets it; resume or the owner's next message clears it. */
  asksPaused: AsksPause | null;
  /** admission-order: owner items, asks and deliveries in admission order (null: older cutex / not listed yet). */
  admission?: QueueAdmission | null;
  ownerAdmission?: OwnerAdmission | null;
  admissionFresh?: boolean;
  ownerInputCheckpoint?: EventCheckpoint;
  /** Bumped on every mutation so React re-renders (timeline is mutated in place). */
  version: number;
  /** The part of `version` that came from streamed text deltas only (lib/streamBatch): readers that
   *  ignore reply / reasoning text (status items) follow `version - textVersion`. */
  textVersion?: number;
  /** "offline": timeline came from stored history (runtime not running); re-bootstrapped on online. */
  /** "archived": a retired agent, read-only from GET /history (no bootstrap, no feed; lib/archivedAgent). */
  historySource: "live" | "offline" | "archived";
  /** Last failed offline start, valid only while its inputs still wait for a runtime. */
  startError: string | null;
  startErrorQueueIds?: string[];
  /** History pages: older turns still on the host (lib/historyPages); null = all loaded. */
  older: OlderHistory | null;
  /** bootstrap-bounded-bus: bus messages of paged-in turns being read, or some not read (failed / budget): 继续读取. */
  busHydration?: "reading" | "incomplete" | null;
  /** history-media-refs: replaced media payloads seen while loading this conversation. */
  mediaRefs?: number;
}

/** An agent of a host: what per-agent actions, signals and notices address (panes step 2). */
export interface AgentAddress {
  hostId: string;
  sessionId: string;
}

/** An agent's entry in a per-agent map of the store (outbox, steers, queue rows, models …: keyed by view key). */
export function agentState<T>(map: Readonly<Record<ViewKey, T>>, hostId: string, sessionId: string): T | undefined {
  return map[viewKey(hostId, sessionId)];
}

export { queueItemText };

export type ProjectTab = "overview" | "agents" | "tasks" | "memory" | "settings";

export type ProfilePage = { kind: "profile"; name: string } | { kind: "new" };
/**
 * What the main area shows (docs/desktop-modules.md §3.2): the selected agent's conversation, or a
 * `main.page` item (modules/<id>/) with its in-memory params. Settings is not a view: it is the global
 * Settings Shelf beside it (lib/settingsShelf, owner 2026-10-21); the shell's page `shell.settings`
 * (params: tab, profile, create) opened with openPage lands there.
 */
export type MainView = { kind: "conversation" } | { kind: "page"; page: ItemId; params: PageParams };
export const SETTINGS_PAGE: ItemId = "shell.settings";
/** The draft page of 新工作 (quick-chats module); newQuickChat opens it. */
export const DRAFT_CHAT_PAGE: ItemId = "quick-chats.draft";
/** 新建{{agent}} (agent-config module): like 新工作 it covers the conversation column, never a Shelf pane (design 038). */
export const NEW_AGENT_PAGE: ItemId = "agent-config.newAgent";
/** Pages that take the focused conversation column (design 038) whatever 页面打开位置 says. */
export const isColumnPage = (page: string): boolean => page === DRAFT_CHAT_PAGE || page === NEW_AGENT_PAGE;
/** The open page's id, or null in the conversation. */
export const pageOf = (view: MainView): ItemId | null => (view.kind === "page" ? view.page : null);
/** Settings → Profiles sub-page from the settings page params. */
export function profilePageOf(params: PageParams): ProfilePage | undefined {
  if (params.tab !== "profiles") return undefined;
  return params.create ? { kind: "new" } : params.profile ? { kind: "profile", name: params.profile } : undefined;
}
export type SettingsTab =
  // 应用
  | "general"
  | "appearance"
  | "conversation"
  | "sidebar"
  | "sides"
  | "composer"
  | "status"
  // 面板 (design 006 v1; also sidebar / conversation / status / sides above)
  | "tray"
  | "desktop"
  | "notifications"
  // 连接
  | "me"
  | "hosts"
  | "access"
  | "remote"
  | "proxy"
  | "peers"
  | "users"
  // Agent
  | "profiles"
  | "defaults"
  | "instructions"
  | "collab"
  | "runtime"
  // 工具
  | "browser"
  | "plugins"
  | "mcp"
  | "skills"
  | "hooks"
  | "nci"
  // 数据
  | "usage"
  | "storage"
  | "archive"
  // 系统
  | "modules"
  | "shortcuts"
  | "backend"
  | "updates"
  | "about"
  | "whats-new"
  | "help"
  // A module's own page: its `settings.page` item names it (a pack's page is not listed here).
  | (string & {});

/**
 * What the app keeps of a connected host it does not show (multi-host RFC §6.2 / §10, P0: every
 * connected host but the focus): enough for the attention count, notifications and approvals of hosts
 * outside the scope. The focus host's own state is the top-level fields (daemon, sidebar, features, …).
 */
export interface HostSlice {
  /** The connection (routing epoch) this slice belongs to. */
  epoch: string;
  daemon: DaemonState;
  features: ReadonlySet<string>;
  featuresKnown: boolean;
  sidebar: SidebarSnapshot | null;
  approvals: ApprovalRecord[] | null;
  services: ServiceView[] | null;
  /** Agents waiting for the owner (native requests seen on the host feed, not resolved yet) → request ids. */
  waiting: Record<string, string[]>;
}

interface AppState {
  /** The focus host's connection state (the host the app shows). */
  daemon: DaemonState;
  /** Host list + scope + focus host (`active`) + its SSH tunnel (main HostManager); null until loaded. */
  hosts: HostsState | null;
  /** Show another host (local or SSH; P0: the scope = that one host); the shown host's state is reset. */
  switchHost(hostId: string): Promise<void>;
  /** Connected hosts other than the focus, by host id (their counts / notifications keep working). */
  byHost: Record<string, HostSlice>;
  sidebar: SidebarSnapshot | null;
  selectedId: string | null;
  /**
   * The host of the selected agent (multi-host P1: an agent of any host in the scope can be open; its
   * calls go to that host, see `sessionApi`); null when none is selected.
   */
  selectedHost: string | null;
  /**
   * Agent views (timeline, queue, …) by view key `<host>\n<session id>` (lib/viewKey; panes step 1c):
   * the selected agent's, the recently viewed ones' (cached) and the retained ones'. Read them with
   * `viewOf(s, hostId, sessionId)`; never by a bare session id (the same id may exist on two hosts).
   */
  sessions: Record<ViewKey, SessionView>;
  /**
   * Views kept live by a pane (retainView): the main conversation pane and the 「智能体」 side page
   * (docs/research/side-agent-view-20261018.md), by view key → host, agent and whether a side page shows it
   * on screen. They are loaded and subscribed like the selected agent's (N live feeds); `select` keeps
   * them live when the owner moves on.
   */
  views: Record<ViewKey, { hostId: string; sessionId: string; visible: boolean }>;
  /**
   * A pane shows this agent live: load + subscribe it (ref-counted; the selected agent is live already,
   * its retain only registers it); returns the release.
   */
  retainView(hostId: string, sessionId: string): () => void;
  /** A side page showing this agent is on screen (notifications treat it as looked at). */
  setViewVisible(hostId: string, sessionId: string, visible: boolean): void;
  pinned: Set<string>;
  /** Sidebar "latest activity" line per agent. */
  activity: Record<string, ActivityPreview>;
  view: MainView;

  init(): void;
  refreshSidebar(): Promise<void>;
  /** Reload a host's sidebar snapshot: the focus host's (`refreshSidebar`) or another followed host's slice. */
  refreshHostSidebar(hostId: string): Promise<void>;
  /** Open an agent; `hostId`: its host (default: the selected agent's when it is the same id, else the focus host). */
  /**
   * `keepUnread`: opened for the owner by the app (no caller since lib/services stopped switching agents for a service, 2026-12-05), not read by them: its unread mark stays.
   * `signal`: once aborted the selection is not made (a switch given up while the host's scope was still coming).
   */
  select(sessionId: string, hostId?: string, opts?: AutoOpen): Promise<void>;
  /**
   * Open an agent of any host (lists, notifications): in the scope → at once (`select` with its host);
   * outside it → 所有设备 first (RFC §10, ★ Q14), then the agent.
   */
  openAgent(sessionId: string, hostId: string, opts?: AutoOpen): Promise<void>;
  /**
   * Read the open agent again (its view's 重新加载 after a failed load): from the host that lists it now
   * (lib/agentHostRoute; a view opened on the wrong host moves to its own), else from the same host.
   */
  reloadSession(sessionId: string, hostId?: string): Promise<void>;
  /** The agent the window will open (the restored one): read its bootstrap now, for its load to use. */
  prefetchAgent(sessionId: string, hostId: string): Promise<unknown> | null;
  /**
   * Reads an agent's conversation into memory ahead of its open (lib/conversationPrefetch: idle time, agents the owner
   * is likely to open next): kept among the recent views while there is room or it outranks one (Directors first), its
   * feed closed until it is opened. False: nothing read (already in memory, offline, archived, no room).
   */
  warmAgent(sessionId: string, hostId: string): Promise<boolean>;
  refreshAdmission(sessionId: string, hostId: string): Promise<void>;
  /**
   * `extra`: image / skill input items. Optimistic (lib/outbox): the message shows up at once where
   * it will land, marked as sending, and is replaced by cutex's item; sends of one agent go out in
   * order. Rejects on failure (the entry stays, failed). `keepFailed: false` drops it instead (the
   * new-chat draft keeps its own copy).
   */
  /*
   * `steerImages` (image-input-steering, an explicit 插话 of a draft with images while a turn runs): when
   * cutex queues it (its default for images), that queue item is steered at once (queueSendNow, same
   * clientUserMessageId, never starting a turn); a refusal leaves it queued and says why.
   */
  submit(text: string, strategy: SubmitStrategy, extra?: ExtraInput[], opts?: { keepFailed?: boolean; sessionId?: string; hostId?: string; joinDelegation?: OwnerJoinDelegation; steerImages?: boolean; startIfOffline?: boolean;
    /** mention-grants-v1: the message id the grants were prepared for, and the grants. A grant refusal rejects with
     *  the host's reason (cutex-client mentions/grants mentionGrantFailureOf) and leaves no failed row: the composer keeps the draft. */
    clientUserMessageId?: string; mentionGrants?: import("@cutex-desktop/cutex-client/mentions").MentionGrantsSubmit }): Promise<UserInputSubmitResult | null>;
  /*
   * PER-AGENT STATE (panes step 2): every map below is keyed by view key `<host>\n<session id>`
   * (lib/viewKey `viewKey(hostId, sessionId)`), so the same session id on two hosts never shares sends,
   * steers, queue rows, models or modes. Read them with `agentState(map, hostId, sessionId)`.
   * PER-AGENT ACTIONS: `sessionId` + `hostId` name the agent to act on — a conversation passes its
   * scope's (lib/conversationScope); without `sessionId` the selected agent (and its host); a bare id
   * without `hostId` means the host of its latest view (COMPATIBILITY, `viewHostOf`).
   */
  /** Optimistic sends per agent not yet visible as cutex items (lib/outbox). */
  inputs: Record<ViewKey, InputLedgerSession>;
  ledgerOutbox: Record<ViewKey, LedgerOwnerOutbox[]>;
  ledgerOwnerDrafts: Record<ViewKey, Record<string, LedgerOwnerOutbox>>;
  /** input-disposal-v1: the owner's disposes the host accepted but has not applied yet (receipt `appliedAt` null), by
   *  input id. The row shows its buttons grey ("working on it") until the host applies it or the row leaves Next Up. */
  inputDisposals: Record<ViewKey, Record<string, InputDisposeResult>>;
  /** The host record's answer when the send already has one (then this is its Resend), else undefined. */
  retryLedgerOutbox(sessionId: string, inputId: string, host?: string): Promise<InputActionResult | undefined>;
  /** 「不再显示」 a local pending send: a durable local mark first; false = not stored (the row stays). Never withdraws. */
  discardLedgerOutbox(sessionId: string, inputId: string, host?: string): boolean;
  refreshInputs(sessionId: string, host?: string): Promise<void>;
  /** Keeps these sessions' input ledgers (delivery included) read and live although they are not open — e.g. while the
   *  batch model dialog lists them. Returns the release. No-op off ledger hosts. */
  watchInputs(sessionIds: readonly string[], host: string): () => void;
  // Next Up registry: every guard answers (lib/inputLedger/actionResult), never a silent no-op.
  interruptSendInput(sessionId: string, inputId: string, host?: string): Promise<InputActionResult>;
  holdInput(sessionId: string, inputId: string, held: boolean, host?: string): Promise<InputActionResult>;
  /** 立即插入 (input-skip-wait-v1): end another sender's wake wait now; the agent reads it at its next tool call. */
  skipWaitInput(sessionId: string, inputId: string, host?: string): Promise<InputActionResult>;
  retryInput(sessionId: string, inputId: string, host?: string): Promise<InputActionResult>;
  dismissInput(sessionId: string, inputId: string, host?: string): Promise<InputActionResult>;
  releaseInputLease(sessionId: string, host?: string): Promise<void>;
  /** Re-read the owner queue (QueueItems) soon: a Next Up owner row whose item has not loaded asks for it. */
  hydrateQueue(sessionId: string, host?: string): void;
  outbox: Record<ViewKey, OutboxEntry[]>;
  /** Queue rows hidden while their removal / edit / "立即" is in flight (queue ids per agent). */
  queueHidden: Record<ViewKey, string[]>;
  /** Failed send: again under the same clientUserMessageId (cutex dedupes it). */
  retrySend(sessionId: string, id: string, hostId?: string): void;
  /** Failed send: back into the composer (appended), removed from the outbox. */
  editSend(sessionId: string, id: string, hostId?: string): void;
  discardSend(sessionId: string, id: string, hostId?: string): void;
  /** `sessionId`: default the selected agent (the side view passes its own). */
  interrupt(sessionId?: string, hostId?: string): Promise<void>;
  /** Steered messages not yet recorded by the native, per agent (lib/pendingSteers; queue area). */
  pendingSteers: Record<ViewKey, PendingSteer[]>;
  /** Native item ids of this agent's live background terminals (lib/background; tool rows). */
  backgroundItems: Record<ViewKey, string[]>;
  setBackgroundItems(sessionId: string, itemIds: string[], hostId?: string): void;
  /** Re-send an undelivered steer of the selected agent (same clientUserMessageId: no duplicates). */
  resendSteer(id: string, sessionId?: string, hostId?: string): Promise<void>;
  /** Re-read uncertain delivery evidence; never resends the input. */
  recheckSteer(id: string, sessionId?: string, hostId?: string): Promise<void>;
  /** Remove an undelivered steer from the queue panel. */
  dismissSteer(id: string, sessionId?: string, hostId?: string): void;
  /** collaborationMode/list presets per agent (`/plan`, composer mode chip). */
  collabModes: Record<ViewKey, CollaborationModeMask[]>;
  loadCollabModes(sessionId?: string, hostId?: string): Promise<void>;
  /**
   * Switch the selected agent's collaboration mode (`thread/settings/update`); false if the mode is
   * unknown or the native did not take it; null (stale, nothing applied, say nothing) when the host
   * or the selection changed while the mode list loaded.
   */
  setCollabMode(mode: string, sessionId?: string, hostId?: string): Promise<boolean | null>;
  /** `/goal`: set objective / status of the selected agent's thread goal. */
  setGoal(patch: { objective?: string; status?: ThreadGoalStatus; tokenBudget?: number | null }, sessionId?: string, hostId?: string): Promise<void>;
  /** A fresh goal in place of the current one (clear + set, so usage counters restart) — TUI `/goal <new>`. */
  replaceGoal(objective: string, sessionId?: string, hostId?: string): Promise<void>;
  clearGoal(sessionId?: string, hostId?: string): Promise<void>;
  /** `/review`: inline review of uncommitted changes (or custom instructions). */
  startReview(instructions: string | null, sessionId?: string, hostId?: string): Promise<void>;
  /** `/stop`: terminate every background terminal of the selected agent; returns how many. */
  stopBackgroundTerminals(sessionId?: string, hostId?: string): Promise<number>;
  /**
   * One-shot "open this UI" request ("open the model picker", "open /ps"); `arg` carries a mode/payload
   * (e.g. the goal card's edit / replace). `agent`: the conversation it is meant for (view key; panes
   * step 2) — only that conversation reacts; none = the focused conversation (lib/uiSignal).
   */
  uiSignal: { target: string; nonce: number; arg?: string; agent?: ViewKey } | null;
  signal(target: string, arg?: string, agent?: AgentAddress): void;
  /** Short line above the composer (command feedback, errors); `agent`: the conversation whose composer shows it (none = the focused one). */
  notice: { text: string; tone: "info" | "error"; nonce: number; agent?: ViewKey } | null;
  notify(text: string, tone?: "info" | "error", agent?: AgentAddress): void;
  /** Where Settings should land (e.g. `/logout` → this profile's account section). */
  /** `kimiAccount`: the new-Profile form opens on that Kimi account (Kimi accounts → 用这个账户新建 Profile). */
  /** `createPreset`: the new-Profile form opens on that API-key preset (开始使用 「你想用什么」 → API key → a provider). */
  settingsFocus: { profile?: string; anchor?: string; kimiAccount?: string; createKind?: NewProfileStart; createPreset?: string } | null;
  /**
   * 在主界面调整 (components/CustomizeHost; owner 2026-10-21): the region of the real UI in edit state while
   * the Settings Shelf shows its settings page (`page`) beside it, or null. `back`: the Settings Shelf
   * before the edit started — finishing returns to it (closed again, maximised again, the page it was on).
   */
  customize: { region: CustomizeRegion; page?: SettingsTab; back: { open: boolean; maximized: boolean; params: PageParams } } | null;
  /**
   * Puts `region` into edit state (= services.ui.customize; an open page closes first) with the Settings
   * Shelf on `page` beside it (un-maximised so the region is seen); already editing it: finishes.
   */
  openCustomize(region: CustomizeRegion, page?: SettingsTab): void;
  /** Finishes the edit (完成 / Esc): back to how the Settings Shelf was before. */
  closeCustomize(): void;
  /** Answer a pending server request (approval / question / elicitation) of the selected agent. */
  respond(requestId: string | number, reply: ServerRequestReply, sessionId?: string, hostId?: string): Promise<void>;
  /** Models available to the selected agent (cached per agent and runtime generation). */
  models: Record<ViewKey, ModelOption[]>;
  /** Runtime generation of the last successful list; null when unknown or after a refresh failure. */
  modelsReady: Record<ViewKey, number | null>;
  /** Load the selected agent's models; `refresh` refetches even when cached (the list stays shown). */
  loadModels(refresh?: boolean, sessionId?: string, hostId?: string): Promise<void>;
  /** Optimistically apply + send a `thread/settings/update` patch for the selected agent. */
  updateSettings(patch: Record<string, unknown>, sessionId?: string, hostId?: string): Promise<boolean>;
  /**
   * What thread/settings/update answered for `patch` (lib/pendingSettings): `appliesOn: "nextTurn"` keeps the effective
   * model / effort shown (`effective`, default the shown settings) and records the pending pair; a switch applied now
   * replaces the pending choice of the same fields. Older hosts (no `appliesOn`): nothing changes.
   */
  noteSettingsResult(patch: Record<string, unknown>, result: ThreadSettingsUpdateResult | void, sessionId: string, hostId?: string, effective?: ThreadSettingsView | null): void;
  /** Start a native context compaction for the selected agent. */
  compact(sessionId?: string, hostId?: string): Promise<void>;
  /** cutex quota gauges per profile name (refreshed on select + every minute while shown). */
  quotas: Record<string, QuotaGauge[]>;
  loadQuota(profile: string, refresh?: boolean): Promise<void>;
  /** `sessionId`: the agent whose queue row was clicked (default: the selected one, read at call time). */
  queueRemove(item: QueueItem, sessionId?: string, hostId?: string): Promise<void>;
  /** Remove from the queue and return its text so the composer can edit it. */
  /** 放回输入框编辑: the item's text, images and skills go into the agent's composer draft; the item leaves the queue. */
  queueTakeForEdit(item: QueueItem, sessionId?: string, hostId?: string): Promise<void>;
  /**
   * "Steer" a queued item into the running turn (main: queuePromote): with queue-steer cutex's
   * atomic `queue/steer` (a refusal keeps it queued and throws a readable notice); older cutex:
   * CAS-remove + submit `auto` under the item's own clientUserMessageId/origin, so it can't be sent twice.
   */
  queueSendNow(item: QueueItem, sessionId?: string, hostId?: string, joinDelegation?: OwnerJoinDelegation, options?: { ifIdle?: "fail" }): Promise<void>;
  /**
   * An unsure 插话 (its outcome unknown, the resync could not tell; lib/steerOutcome), the owner's choice:
   * `resend` = 再发一次, a NEW message (new clientUserMessageId, strategy auto) unless cutex's queue still
   * lists it; `delivered` = 已送达 (local); `forget` = 删除 the receipt (local). Never automatic.
   */
  queueInsertDecide(token: object, choice: "resend" | "delivered" | "forget", sessionId: string, hostId: string): Promise<void>;
  /**
   * 「全部合并插入」 (shared/queueMerge, main queueMergeInsert): the queued owner messages `items`
   * (queue order; delegations never) merged into ONE insert under the first one's id. Optimistic like
   * 插入; a refusal throws a readable notice (merged-but-unsent text stays ONE queued item).
   */
  queueMergeInsert(items: QueueItem[], sessionId?: string, hostId?: string, joinDelegation?: OwnerJoinDelegation): Promise<void>;
  /**
   * admission-order: move an owner queued item in front of `before` (null = to the end). Optimistic:
   * the panel shows the new order at once and goes back if cutex refuses; the error is a readable
   * notice with `moveRefusal` (shared/queueMove) when cutex named the reason.
   */
  queueMove(item: QueueItem, before: AdmissionRef | null, sessionId?: string, hostId?: string): Promise<void>;
  /** admission-owner-yield: the selected agent's waiting ride-alongs go before the owner's queued turns once. */
  queueYield(sessionId?: string, hostId?: string): Promise<void>;
  /**
   * "Interrupt & send" for the steers still waiting in the queue area: stop the turn; cute-codex
   * discards unread steer input on interrupt, so exactly those it dropped are re-sent as one new
   * message (those it recorded first are not).
   */
  interruptAndSendSteers(sessionId?: string, hostId?: string): Promise<void>;
  /**
   * Ctrl+Shift+Enter with steers waiting (queue-pause): stop the turn, merge the steers it dropped
   * and `text` into one message as the new turn; the queue keeps going after it (not paused).
   * Without waiting steers or the capability: a plain submit with strategy `interrupt`.
   */
  interruptAndSend(text: string, extra: ExtraInput[], sessionId?: string, hostId?: string): Promise<boolean>;
  /** 暂停委托 (asks-pause-v2): hold new delegations to this agent until resumed. */
  pauseAsks(sessionId: string, hostId?: string): Promise<void>;
  /** 继续委托 (asks-pause-v2): release the asks pause. */
  resumeAsks(sessionId: string, hostId?: string): Promise<void>;
  /**
   * 继续发送: undelivered steers as one new message, then resume the cutex queue (also when only an
   * owner stop hold is on: queue resume releases it, stop-holds-ridealongs). Default: the selected agent.
   */
  resumePaused(sessionId?: string, hostId?: string): Promise<void>;
  /** 放回输入框: paused texts (steers, then queued items) into the composer; removed from the queue. */
  restorePaused(sessionId?: string, hostId?: string): Promise<void>;
  /** 清空: discard undelivered steers and the paused queue items (the UI confirms first). */
  discardPaused(sessionId?: string, hostId?: string): Promise<void>;
  /** Agents whose queue is transiently stopped by interrupt-and-send (not shown as paused). */
  queueHandoff: Record<ViewKey, boolean>;
  /** `focus.profile` (tab "profiles") opens that profile's detail page; `focus.create` the 添加 form. */
  /** `createKind`: the onboarding Profile card's pick, preselected in the 添加 form. */
  openSettings(tab?: SettingsTab, focus?: { profile?: string; anchor?: string; create?: boolean; kimiAccount?: string; createKind?: NewProfileStart; createPreset?: string; sub?: string; /** With `create`: the short form (开始使用, owner 2026-12-09: advanced fields hidden). */ simple?: boolean }): void;
  /** Shows a `main.page` item (= services.ui.openPage, modules/app.ts). */
  openPage(page: ItemId, params?: PageParams): void;
  /** The 审批 page for an approval of `hostId`: a host outside the view scope shows 所有设备 first (as a notification click). */
  openApprovalsOn(hostId: string): void;
  /** Back to the conversation. */
  closePage(): void;
  /** Sidebar "New chat": scratch quick chat on the default profile, started and selected (human-create-session). */
  /** `profile`: a profile id, or the default profile when omitted. */
  newQuickChat(profile?: string): Promise<void>;
  creatingChat: boolean;
  /** New chat draft: nothing exists in cutex until the first message, so profile / model / effort /
   *  permissions / plan mode / goal can be picked first. The first send creates the session (~1 s),
   *  applies plan mode and the goal, then the messages typed meanwhile go out (lib/pendingChat). */
  pendingChat: PendingChatState | null;
  queuePendingChat(draft: PendingDraft): void;
  setPendingChat(patch: { hostId?: string | null; profile?: string | null; launch?: LaunchOverrides; permissionMode?: PermissionMode | null; claude?: boolean; dsh?: boolean; claudeModes?: ClaudeLaunchMode[] | null; plan?: boolean; goal?: string | null }): void;
  /**
   * Fallback for hosts without launch-approvals-reviewer: set this reviewer on the new agent's
   * thread once it is live (applied when its view loads with a running native; lib/permissionModes).
   */
  expectApprovalsReviewer(sessionId: string, hostId: string, reviewer: ApprovalsReviewer): void;
  retryPendingChat(): void;
  /** Pin / unpin an agent of `hostId` (default: the focus host). */
  togglePin(sessionId: string, hostId?: string): void;
  /**
   * cutex session mutation from menus; fills `expectedRevision` (+ `expectedRuntimeGeneration` for
   * retire / runtime methods) from the sidebar snapshot, then refreshes the sidebar. `hostId`: the agent's
   * host (default: the host of its open view, else the focus host; menus of another host's rows pass it).
   */
  sessionAction(sessionId: string, method: SessionActionMethod, params?: Record<string, unknown>, hostId?: string): Promise<unknown>;
  /** 重新批准文件夹 (shared/creatorPaths): approve the child agent's current folders, then start it again. */
  reapprovePathsAndStart(sessionId: string, hostId: string): Promise<void>;
  /** Replaces `fields` of agent `sessionId` in host `hostId`'s sidebar snapshot at once (optimistic metadata, lib/menus). */
  patchSessionResource(sessionId: string, hostId: string, fields: Partial<SessionResource>): void;
  /**
   * Fork (session-fork): a new agent from this one's thread up to `afterTurnId` (null = latest),
   * selected afterwards with a short notice. The caller handles optional profile/cold-cache confirmation.
   */
  /** `fork`: managed-worktrees-create-v1 — a linked worktree at `worktree.baseSha`, with the operation's identity kept across retries. */
  forkSession(sessionId: string, afterTurnId: string | null, hostId?: string, profile?: string, fork?: { worktree?: { baseSha: string }; requestId?: string }): Promise<void>;
  /**
   * Roll the thread back so the turn before `beforeTurnId` is the last (history, live). `rewindFiles`
   * (Claude agents with file rewind): also restore the files from Claude Code's checkpoint.
   */
  revertTo(sessionId: string, beforeTurnId: string, options?: { rewindFiles?: boolean; hostId?: string }): Promise<void>;
  /** The owner's × on 进程: hidden until a different non-empty plan arrives (lib/planState). */
  dismissPlan(sessionId: string, hostId?: string): void;
  /** Show the plan the owner hid again. */
  restorePlan(sessionId: string, hostId?: string): void;
  /** Permanent delete (session-delete); a refusal comes back for the caller to explain. */
  deleteSession(sessionId: string, expectedRevision?: number, hostId?: string): Promise<MutationResult>;
  /** Put text into the current host/session's window-local draft ("edit & resend", "quote"). */
  /** `extra`: image / skill input items to attach to the draft (放回输入框). */
  insertIntoComposer(sessionId: string, text: string, mode?: "replace" | "append", extra?: unknown[], hostId?: string): void;
  /** Live timelines of subagent threads opened in the side pane, keyed by thread id (§4.16). */
  subTimelines: Record<string, { timeline: TimelineState; version: number }>;
  setSubTimeline(threadId: string, timeline: TimelineState): void;
  /** Sub-agent status from the child thread itself (its events on the parent stream, or
   *  `thread/read`), keyed by child thread id; overrides the parent's call-time snapshots. */
  subAgentLive: Record<string, string>;
  /** Parent `runtimeGeneration` each `subAgentLive` status was seen under (lib/subagents `liveAtGeneration`). */
  subAgentLiveGen: Record<string, number>;
  /** `generation`: the parent's runtime generation the status was seen under (omitted / 0 = unknown). */
  setSubAgentStatus(threadId: string, status: string, generation?: number): void;
  /** cutex `/v2/capabilities` featureList (empty until loaded / on older cutex). */
  features: ReadonlySet<string>;
  /** `features` reflects the connected host (false until its capabilities load; reset on host switch). */
  featuresKnown: boolean;
  /** cutex services registry (null until loaded / unsupported); patched live from host events. */
  services: ServiceView[] | null;
  /** Per host: its last services list read failed (the list keeps its last value); the 服务 page shows and retries
   *  only the hosts it displays (cross-review 2026-11-16: one global issue showed host A's on a host-B project). */
  servicesIssues: Readonly<Record<string, ReadIssue>>;
  /** Read the services list of `hostId` (default: the focus host). */
  refreshServices(hostId?: string): Promise<void>;
  /**
   * Reads the archived agents of `hostId` (default: every host whose list lacks them) and resolves once its list
   * has them (or after 20 s). They are read on demand: the archive list, the agent pages, an archived agent opened.
   */
  ensureArchived(hostId?: string): Promise<void>;
  /** Revert the thread to before `turnId` (live, no restart) and put its text back in the composer. */
  /** `extra`: the message's image / skill input items (shared/input messageInputItems), back as composer attachments. */
  editAndResend(sessionId: string, turnId: string, text: string, hostId?: string, extra?: unknown[]): Promise<void>;
  /** Pending owner approvals (cutex owner-approvals), newest first; null until loaded / unsupported. */
  approvals: ApprovalRecord[] | null;
  /**
   * The focus host's agents with native requests (approval / question) seen on its host feed and not
   * resolved yet → their methods: agents not open here (only the open agent's feed is subscribed) need
   * the owner too. The slices' `waiting` is the same for the hosts outside the scope.
   */
  hostWaiting: Record<string, string[]>;
  refreshApprovals(): Promise<void>;
  /**
   * Re-read one host's pending approvals (the focus host's list or a slice's). For a cutex without
   * approvals-live, whose Agent Bus requests never reach the host stream: a tool result names one.
   */
  refreshApprovalsOn(hostId: string): Promise<void>;
  /** Approve / deny; the record leaves the pending list at once (the host event confirms it). */
  decideApproval(approvalId: string, decision: ApprovalDecision, note?: string, origin?: ApprovalDecisionOrigin, projectCreation?: PaProjectCreationSelection): Promise<ApprovalDecisionResult>;
  /**
   * History pages: prepend the next older page of turns to the agent's timeline (scrolled to the top).
   * `opts` (jumps, lib/jump.ts): another page size, a reader that may answer from the reference cache.
   */
  /** Resume the bus-message reads of an agent's paged-in turns that did not finish (bootstrap-bounded-bus). */
  continueBusHydration(sessionId: string, hostId?: string): Promise<void>;
  loadOlder(sessionId: string, opts?: { limit?: number; read?(cursor: string): Promise<SessionHistory | null>; hostId?: string }): Promise<void>;
  /** The agent's whole thread (older pages fetched into a copy; the view is untouched), e.g. for export. */
  completeTimeline(sessionId: string, hostId?: string): Promise<TimelineState | null>;
  /** 后台页面保留: lets go the cached timelines of conversations idle past the policy's limit (24 h; every 10 min). */
  trimIdleViews(): void;
}

/** View keys (lib/viewKey) of the agents viewed recently in the main area, most recent first: 后台页面保留 keeps the
 *  policy's most recent ones (12) for its minutes after each left the main area (24 h; lib/keepAlivePolicy). */
let recentViews: ViewKey[] = [];
/** When each recent view left the main area (ms; absent: on screen, or not yet left). */
const recentLeft = new Map<ViewKey, number>();
let idleTrim: ReturnType<typeof setInterval> | undefined;
/** Reads in flight per view (load): a switch back during the first read reuses it instead of a second one. */
const loadsInFlight = new Map<ViewKey, Promise<void>>();
/** The restored agent's bootstrap, read before its open (prefetchAgent; load speed #4): its load takes it once. */
const prefetchedBoots = new Map<ViewKey, { boot: Promise<SessionBootstrap>; args: string; at: number; current: () => boolean }>();
/** A prefetched bootstrap older than this is read again (its feed would replay more than the open is worth). */
const PREFETCH_FRESH_MS = 5000;
/** Where each open came from and how long it took (lib/warmViews OpenStats; window.__cutexOpenStats for measurements). */
export const openStats = new OpenStats();
if (typeof window !== "undefined") (window as unknown as { __cutexOpenStats?: OpenStats }).__cutexOpenStats = openStats;
/** An unused prefetch (its agent was not opened) goes with the next prefetch or open. */
const dropStalePrefetches = () => {
  for (const [key, held] of prefetchedBoots) if (Date.now() - held.at >= PREFETCH_FRESH_MS) prefetchedBoots.delete(key);
};
const bootArgs = (pageSize: number | undefined, opts: { boundedBus?: boolean } | undefined) => JSON.stringify([pageSize ?? null, !!opts?.boundedBus]);
/** Views that left the cache, by why (the miss log, lib/warmViews cacheMiss): pushed out of the recent ones, or gone with
 *  their host's connection (still loading then, or the host removed / now another identity). Bounded. */
const evictedViews = new Set<ViewKey>();
const hostResetViews = new Set<ViewKey>();
/** Hosts whose cached views go on this host notification instead of being kept stale (lib/warmViews hostIdentityChanged). */
let identityDrops = new Set<string>();
/** Views opened with a bounded bus bootstrap whose host holds more finished bus messages (per direction): older turns page theirs in. */
const boundedBusViews = new Map<ViewKey, { received: boolean; sent: boolean }>();
/** Bus-message reads of those views not finished (failed, stalled cursor, page budget): 继续读取 resumes them. */
const busHydrationRest = new Map<ViewKey, BusHydrationTask[]>();
/** Bus-message reads running per view (several may: each paged-in history page starts one). */
const busHydrationActive = new Map<ViewKey, number>();
/** Bumped when the reads above are dropped (host switch / reset): a read from before applies nothing. */
let busHydrationGeneration = 0;
/** Cached ids re-checked on a bounded re-open, at most (a few filtered reads). */
const MAX_OMITTED_RECHECK = 2_000;
/**
 * Cached messages of `sessionId` (to or from it) not final here — waiting, or an open settlement — that a bounded
 * bootstrap did not list. That snapshot lists every unresolved message, so the host has settled them since; their
 * absence proves nothing, so they are read again by id (bus-messages `itemIds`).
 */
function omittedUnresolved(sessionId: string, received: unknown[] | null | undefined, sent: unknown[] | null | undefined): string[] {
  const listed = new Set([...(received ?? []), ...(sent ?? [])].map((r) => (r as { messageId?: unknown } | null)?.messageId));
  const out: string[] = [];
  for (const m of Object.values(useAgentMessages.getState().byId)) {
    if (out.length >= MAX_OMITTED_RECHECK) break;
    if ((m.to !== sessionId && m.from !== sessionId) || listed.has(m.messageId)) continue;
    const open = m.state === "pending" || (!!m.settlement && m.settlement.state !== "closed");
    if (open) out.push(m.messageId);
  }
  return out;
}
/** Drop the bounded-bus state of one host's views (all hosts without one). */
function dropBusHydration(hostId?: string): void {
  if (hostId === undefined) {
    busHydrationGeneration++;
    boundedBusViews.clear();
    busHydrationRest.clear();
    busHydrationActive.clear();
    return;
  }
  const prefix = viewKey(hostId, "");
  for (const map of [boundedBusViews, busHydrationRest, busHydrationActive] as Map<ViewKey, unknown>[])
    for (const key of [...map.keys()]) if (key.startsWith(prefix)) map.delete(key);
}
/** Panes holding an agent live (retainView), by view key. */
const viewRefs = new Map<ViewKey, number>();
/** Runtime generation each cached model list was fetched for (by view key). */
const modelsGeneration = new Map<ViewKey, number>();
const modelsRequests = new Map<ViewKey, number>();

/** Whether a Claude revert receipt (`native.result.filesRewound`, cutex claude-rewind-files) restored the files. */
function filesRewound(result: unknown): boolean {
  const native = (result as { native?: { result?: { filesRewound?: unknown } } } | null)?.native;
  return native?.result?.filesRewound === true;
}

function newView(): SessionView {
  return {
    loading: true,
    error: null,
    resyncing: false,
    connection: "connecting",
    runtimeGeneration: 0,
    timeline: emptyTimeline(),
    queue: [],
    queuePause: null,
    asksPaused: null,
    admission: null,
    version: 0,
    historySource: "live",
    startError: null,
    older: null,
    mediaRefs: 0,
  };
}

/** Coalesced queue re-reads per agent (by view key). */
const queueTimers = new Map<ViewKey, ReturnType<typeof setTimeout>>();
/** The idle check of carried steers (lib/pendingSteers `recheckAt`), per agent (by view key). */
const steerTimers = new Map<ViewKey, ReturnType<typeof setTimeout>>();
/** Fence history checks per input, including a later explicit recheck. */
const steerChecks = new Map<string, object>();
const steerCheckKey = (host: string, session: string, id: string) => JSON.stringify([host, session, id]);
/** Last collaboration mode seen per agent (AgentKey; lib/threadSettings: fills cutex's resume snapshot gap). */
const lastCollabMode = new Map<string, NonNullable<ThreadSettingsView["collaborationMode"]>>();
/** expectApprovalsReviewer: reviewer still to set on a new thread (hostKey → reviewer). */
const pendingReviewers = new Map<string, ApprovalsReviewer>();
/**
 * Last context usage (`thread/tokenUsage/updated`) per agent (AgentKey) seen on its host's feed, so a
 * re-bootstrap keeps the composer's context ring: thread/read has none and runtimes only report it
 * after a model request. In memory only (the kept 进程 snapshot is lib/planCache).
 */
const lastContext = new Map<string, NonNullable<ReturnType<typeof contextUsageOf>>>();
/** Entries of one host in a map keyed by AgentKey (lib/hostKeys hostKey). */
function dropHostEntries(map: Map<string, unknown>, hostId: string): void {
  const prefix = JSON.stringify([hostId]).slice(0, -1) + ",";
  for (const key of map.keys()) if (key.startsWith(prefix)) map.delete(key);
}
/** Turns interrupted by "interrupt & send": their unread steers are re-sent, not restored. */
const resendTurns = new Map<string, object>();
const resendTurnKey = (host: string, session: string, turn: string) => JSON.stringify([host, session, turn]);
/**
 * 插话 requests with an unknown outcome being resolved (lib/steerOutcome), by their feedback token: the
 * steer as sent (for the history match), the next slow poll and when it was last checked.
 */
const unknownInserts = new Map<object, { sessionId: string; host: string; probe: PendingSteer; queueId: string; slow: number; checkedAt: number; running?: boolean; timer?: ReturnType<typeof setTimeout> }>();
/** Order stamps for outbox confirmations vs. queue lists (lib/outbox). */
let outboxTick = 0;
/** Per-agent chain of submits (by view key), so optimistic sends reach cutex in the order they were made. */
const sendChains = new Map<ViewKey, Promise<unknown>>();
// Consent fences for this desktop's offline sends, not a second copy of the queue.
// A late failure must never adopt the generation after an owner stop/restart.
const offlineStartIntents = new Map<ViewKey, Map<string, { generation: number; current(): boolean }>>();
/** Sends already reported by the outbox-linger diagnostic (bounded). */
const lingerReported = new Set<string>();
const logSendTrace = (record: SendTraceRecord) => bridge.shell?.logError({ kind: "reported", message: JSON.stringify(record) });
/**
 * Sends whose request had left when their host was switched away and that then failed: host →
 * agent → failed entries. Shown again on that host (failed, same clientUserMessageId: retry is
 * deduped by cutex, and reconcileOutbox drops the row if the message did land). Never re-sent or
 * turned into a new-id draft automatically. Small and bounded; removed hosts are forgotten.
 */
const orphanedSends = new Map<string, Map<string, OutboxEntry[]>>();
const ORPHANED_SENDS_PER_HOST = 20;
function stashOrphanedSend(host: string, sessionId: string, entry: OutboxEntry): void {
  const byAgent = orphanedSends.get(host) ?? new Map<string, OutboxEntry[]>();
  orphanedSends.set(host, byAgent);
  byAgent.set(sessionId, [...(byAgent.get(sessionId) ?? []).filter((e) => e.id !== entry.id), entry]);
  let count = [...byAgent.values()].reduce((n, list) => n + list.length, 0);
  for (const [agent, list] of byAgent) {
    if (count <= ORPHANED_SENDS_PER_HOST) break;
    const keep = list.slice(Math.min(list.length, count - ORPHANED_SENDS_PER_HOST));
    count -= list.length - keep.length;
    if (keep.length) byAgent.set(agent, keep);
    else byAgent.delete(agent);
  }
}
function mergeOrphans(outbox: Record<string, OutboxEntry[]>, restored: Record<string, OutboxEntry[]>): Record<string, OutboxEntry[]> {
  const next = { ...outbox };
  for (const [agent, list] of Object.entries(restored)) next[agent] = [...(next[agent] ?? []).filter((e) => !list.some((r) => r.id === e.id)), ...list];
  return next;
}
/** A host's stashed failed sends, keyed for the outbox (view keys). */
function takeOrphanedSends(host: string): Record<ViewKey, OutboxEntry[]> {
  const byAgent = orphanedSends.get(host);
  orphanedSends.delete(host);
  return byAgent ? Object.fromEntries([...byAgent].map(([agent, list]) => [viewKey(host, agent), list])) : {};
}

// Host-event driven sidebar reloads: first 400 ms after an event, then at most every 2 s.
let sidebarRefresh: CoalescedRefresh | null = null;
/** The same for the connected hosts outside the scope (their slices). */
const backgroundRefresh = new Map<string, CoalescedRefresh>();
/** Per host: running turns and whether the owner wrote into them (notification events turn.owner.* / turn.other.*). */
const turnTriggers = new Map<string, TurnTriggerState>();
/** Agent and project ids of a sidebar snapshot (lib/hostKeys claims), plus the sidebar's own group ids. */
function snapshotIds(snapshot: SidebarSnapshot): Set<string> {
  // 独立智能体 / 快速对话 / 其他项目 folds etc. stored before host keys: the first host that loads
  // claims them (otherwise never claimed, they would be dropped with the legacy entries).
  const ids = new Set<string>(SIDEBAR_GROUP_IDS);
  for (const s of [...snapshot.active, ...snapshot.retired]) ids.add(s.cutexSessionId);
  for (const p of snapshot.projects?.projects ?? []) ids.add(p.project_id);
  return ids;
}
/** A sidebar snapshot as the app keeps it (archived defaults, untitled quick chats named). */
function preparedSidebar(snapshot: SidebarSnapshot, hostId: string): SidebarSnapshot {
  // Note / badge writes still in flight stay drawn (lib/pendingMetadata).
  // One avatar shape for every session resource the store keeps (lib/sessionAvatarShape; main does it too).
  const sidebar = snapshotWithHeld({ ...snapshot, active: snapshot.active.map(withEffectiveAvatar), retired: snapshot.retired.map((s) => withRetiredDefaults(withEffectiveAvatar(s))) });
  for (const s of [...sidebar.active, ...sidebar.retired]) {
    const untitled = untitledChatName(s, translate("chat.untitled"));
    if (untitled) s.displayName = untitled;
    // A 个人助理's agent still named by cutex's placeholder (r299 `pa-<id>`): the PA's name (lib/paNames).
    const pa = paShownName(hostId, s);
    if (pa) s.displayName = pa;
  }
  return sidebar;
}
/**
 * COMPATIBILITY (panes steps 1c, 2): the host a bare session id means — the host of the latest view
 * opened for that id (select / retainView; multi-host P1: an agent of any host in the scope can be
 * open). Views, per-agent state (outbox, steers, queue rows, models …) and actions are keyed by host +
 * id, so the same id on two hosts keeps two of each and both can be live; this only routes callers
 * that name no host (outside a conversation: menus, older paths). Missing = the focus host.
 */
const sessionHosts = new Map<string, string>();
function sessionHostOf(sessionId: string, focus: string): string {
  return sessionHosts.get(sessionId) ?? focus;
}
let lastProjectKey: string | null = null;
let initialized = false;
// Activity updates arrive per streamed delta across all agents; batch them per animation frame.
let pendingActivity: Record<string, ActivityPreview> | null = null;

/**
 * Where an open goes (multi-window P3, lib/windowRoute): true = it was handled elsewhere (the agent shows in another
 * window's column, which took the focus), so this window's selection stays.
 */
let openRouter: ((hostId: string, sessionId: string, opts?: AutoOpen) => boolean) | null = null;
/** An open made by the app for the owner, not by the owner's own click. */
export interface AutoOpen {
  keepUnread?: boolean;
  signal?: AbortSignal;
}
export function setOpenRouter(route: typeof openRouter): void {
  openRouter = route;
}
/** Whether an open of this agent went to another window (lib/paneStore openAgentBeside asks too). */
export function routedElsewhere(hostId: string, sessionId: string): boolean {
  return !!openRouter?.(hostId, sessionId);
}

// Each app window sees its own selection through the hook (lib/windowScope, multi-window P3); getState / setState
// are the active window's.
export const useApp = selectionAware(create<AppState>((set, get) => {
  const restoredLedgerEntries = loadLedgerOutbox();
  const restoredLedgerOutbox: Record<ViewKey, LedgerOwnerOutbox[]> = {};
  const restoredLedgerDrafts: Record<ViewKey, Record<string, LedgerOwnerOutbox>> = {};
  for (const entry of restoredLedgerEntries) {
    // 「不再显示」 is durable even if removing the stored send failed.
    if (hasTombstone(tombstoneKey(entry.hostId, entry.sessionId, entry.inputId, LOCAL_SEND_WHAT))) { acknowledgeLedgerOutbox(entry.hostId, entry.sessionId, entry.inputId); continue; }
    const key = viewKey(entry.hostId, entry.sessionId);
    (restoredLedgerOutbox[key] ??= []).push(entry);
    (restoredLedgerDrafts[key] ??= {})[entry.inputId] = entry;
  }
  // A 「不再显示」 mark goes once its stored send is gone (never by age).
  const storedSends = new Set(restoredLedgerEntries.map(entry => tombstoneKey(entry.hostId, entry.sessionId, entry.inputId, LOCAL_SEND_WHAT)));
  pruneTombstones((hostId, sessionId, inputId, what) => what === LOCAL_SEND_WHAT && !storedSends.has(tombstoneKey(hostId, sessionId, inputId, what)));
  // A → B → A is still a different operation lifetime. Host IDs alone cannot fence it.
  let hostEpoch = 0;
  let pendingChatRun: object | null = null;
  // Operations on the focus host's state (select / send / steer / queue / revert …): they end with the
  // focus (another host shown, or its connection replaced). Hosts outside the scope reconnecting do not
  // matter (multi-host RFC §6.2; their slices have their own epoch).
  // An agent of another host in the scope (multi-host P1) is that host's: its operations also end
  // when that host's connection is replaced or closed.
  const captureHost = (hostId?: string) => {
    const focus = focusHost();
    const host = hostId ?? focus;
    const epoch = hostEpoch;
    const conn = host === focus ? null : connEpochOf(get().hosts, host);
    return { host, current: () => epoch === hostEpoch && focus === focusHost() && (host === focus || (conn !== null && connEpochOf(get().hosts, host) === conn)) };
  };
  const focusHost = () => get().hosts?.active ?? "local";
  // All capability reads share an ordering fence: a component event can supersede a
  // connect/bootstrap read, including while that host moves between focus and slice.
  const capabilityReads = new Map<string, object>();
  const capabilityTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const beginCapabilitiesRead = (hostId: string) => {
    const token = {};
    capabilityReads.set(hostId, token);
    const current = captureHostAction(hostId);
    return () => current() && capabilityReads.get(hostId) === token;
  };
  const scheduleCapabilitiesReload = (hostId: string) => {
    const current = beginCapabilitiesRead(hostId);
    clearTimeout(capabilityTimers.get(hostId));
    capabilityTimers.set(hostId, setTimeout(() => {
      capabilityTimers.delete(hostId);
      if (!current()) return;
      void apiFor(hostId).capabilities().then((caps) => {
        if (!current()) return;
        const features = hostFeatureSet(caps);
        if (hostId === focusHost()) {
          if (get().daemon.kind !== "connected") return;
          noteHostAccess(hostId, caps);
          set({ features, featuresKnown: true });
          // This read may have superseded the initial connect read: complete its
          // owner-only bootstrap too, without reloading already-known lists on progress.
          if (userAccessOf(caps).isOwner) {
            if (get().services === null) void get().refreshServices();
            if (get().approvals === null) void get().refreshApprovals();
          }
        } else {
          const slice = get().byHost[hostId];
          if (!slice || slice.daemon.kind !== "connected") return;
          noteHostAccess(hostId, caps);
          patchSlice(hostId, slice.epoch, { features, featuresKnown: true });
        }
      }, () => {});
    }, 300));
  };
  /** The host of an agent's view (the focus host unless it was opened from another host). */
  const hostOf = (sessionId: string) => sessionHostOf(sessionId, focusHost());
  /** An agent's view on `host` (default: `hostOf`). */
  const viewOn = (sessionId: string, host = hostOf(sessionId)): SessionView | undefined => get().sessions[viewKey(host, sessionId)];
  const apiOn = (hostId: string): DaemonApi => (hostId === focusHost() ? api : apiFor(hostId));
  /** The agent's own operation fence (its host's connection). */
  const captureSession = (sessionId: string) => captureHost(hostOf(sessionId));
  const sidebarOn = (hostId: string) => sidebarOf(get(), hostId);
  const featuresOn = (hostId: string) => featuresOf(get(), hostId);
  const resourceOf = (sessionId: string, host = hostOf(sessionId)) => {
    const sidebar = sidebarOn(host);
    return [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((r) => r.cutexSessionId === sessionId);
  };
  /** Whether a host's sidebar snapshot lists an agent (active or archived); null = no snapshot of it. */
  const listsAgent = (hostId: string, sessionId: string): boolean | null => listedIn(sidebarOn(hostId), sessionId);
  /** Puts a not-yet-whole list (a peek, a kept one) on `hostId`, the shown host's or a slice's. */
  const showSidebar = (hostId: string, sidebar: SidebarSnapshot) => {
    if (hostId === focusHost()) set((state) => ({ sidebar, activity: activityOf(sidebar, state.activity) }));
    else { const epoch = get().byHost[hostId]?.epoch; if (epoch) patchSlice(hostId, epoch, { sidebar }); }
  };
  /** The host's list kept from an earlier run, once its capabilities confirm who the connection is, before its own list. */
  const showCached = async (hostId: string, capabilities: Parameters<typeof cachedSidebar>[1], current: () => boolean) => {
    const kept = await cachedSidebar(hostId, capabilities);
    if (!current()) return;
    // Its whole list came before who it is was known: keep that one now.
    const shown = sidebarOn(hostId);
    if (shown) return saveSidebar(hostId, shown);
    if (!kept) return;
    showSidebar(hostId, preparedSidebar(backgroundWorkOn(hostId).project(kept), hostId));
  };
  const archivedAsked = new Map<string, Promise<void>>();
  /** The host to open an agent on (lib/agentHostRoute): `preferred` unless only another host of the scope lists it. */
  const agentHostFor = (sessionId: string, preferred: string, tieBreak?: string): string => {
    const hosts = get().hosts;
    return routeAgentHost(preferred, [focusHost(), ...(hosts?.scope ? scopeHosts(hosts) : [])], (h) => listsAgent(h, sessionId), tieBreak);
  };
  /** Re-read the sidebar of a host (the focus host's, or a followed host's slice). */
  const refreshHostSidebar = (hostId: string) => (hostId === focusHost() ? get().refreshSidebar() : refreshSliceSidebar(hostId));
  // Per-host event overlays survive focus changes, and end with a connection or feed gap.
  const backgroundWorkByHost = new Map<string, BackgroundWorkProjection>();
  const backgroundWorkOn = (host: string) => {
    let projection = backgroundWorkByHost.get(host);
    if (!projection) backgroundWorkByHost.set(host, (projection = new BackgroundWorkProjection()));
    return projection;
  };
  const resetBackgroundWork = (host: string) => {
    backgroundWorkByHost.delete(host);
    sidebarReads.delete(host);
  };
  /** A lost connection: Claude diagnostics already on the shown rows are no longer known (r295); the reconnect read decides. */
  const forgetShownDiagnostics = (host: string, epoch?: string) => {
    if (host === focusHost()) {
      const sidebar = get().sidebar;
      const next = sidebar && withoutClaudeDiagnostics(sidebar);
      if (next !== sidebar) set({ sidebar: next });
      return;
    }
    const slice = get().byHost[host];
    const next = slice?.sidebar && withoutClaudeDiagnostics(slice.sidebar);
    if (slice && next !== slice.sidebar) patchSlice(host, epoch ?? slice.epoch, { sidebar: next });
  };
  // Sidebar requests can overlap during reconnect and runtime events. A late, older reply must
  // not put an already-online agent back into the offline group.
  const sidebarReads = new Map<string, { issued: number; applied: number }>();
  const beginSidebarRead = (host: string) => {
    let reads = sidebarReads.get(host);
    if (!reads) sidebarReads.set(host, (reads = { issued: 0, applied: 0 }));
    const state = reads;
    const read = ++state.issued;
    return () => {
      if (sidebarReads.get(host) !== state || read < state.applied) return false;
      // Accept progress while a newer read is pending (or fails), even on a slow host.
      state.applied = read;
      return true;
    };
  };
  const reconcileStartErrors = (host: string, sidebar: SidebarSnapshot) => {
    for (const resource of sidebar.active) {
      const id = resource.cutexSessionId;
      const view = viewOn(id, host);
      if (!view?.startError) continue;
      const runtime = resource.runtime;
      if (runtime.status === "online" && runtime.appServerConnected !== false && runtime.runtimeGeneration >= view.runtimeGeneration)
        patchSession(id, { startError: null, startErrorQueueIds: undefined }, host);
    }
  };
  /**
   * A turn that still shows as running after its runtime went offline or was replaced (restart) was
   * cut off without its turn/completed (older Claude adapters never send one): it reads interrupted.
   */
  const reconcileStaleTurns = (host: string, sidebar: SidebarSnapshot) => {
    for (const resource of sidebar.active) {
      const id = resource.cutexSessionId;
      const view = viewOn(id, host);
      if (!view || view.loading) continue;
      const runtime = resource.runtime;
      // A snapshot older than what this view saw live (a read that raced a restart) proves nothing.
      const offline = runtime.status === "offline" && runtime.appServerConnected === false && runtime.runtimeGeneration >= view.runtimeGeneration;
      // A generation is an action fence, not a terminal event. In particular a
      // sidebar may see a post-upgrade generation before the open view does.
      if (!offline) continue;
      if (settleStaleTurns(view.timeline, null)) patchSession(id, (v) => ({ version: v.version + 1 }), host);
    }
  };
  const startPendingChat = () => {
    const scope = captureHost();
    const run = {};
    pendingChatRun = run;
    void createPendingChat(
      () => scope.current() && pendingChatRun === run,
      () => { if (pendingChatRun === run) pendingChatRun = null; },
    );
  };
  type HostOperation = ReturnType<typeof captureHost>;
  const staleHost = () => new DOMException("Host changed before this operation completed", "AbortError");
  const restoreUnsent = (scope: HostOperation, sessionId: string, text: string, extra: unknown[]) => {
    let restored = false;
    return () => {
      if (restored) return;
      restored = true;
      if (text.trim() || extra.length) insertComposerDraft(scope.host, sessionId, text, "append", extra);
    };
  };
  /** Patch an agent's view on `host` (default: `hostOf`); nothing without one. */
  const patchSession = (id: string, patch: Partial<SessionView> | ((v: SessionView) => Partial<SessionView>), host = hostOf(id)) =>
    set((state) => {
      const key = viewKey(host, id);
      const current = state.sessions[key];
      if (!current) return state;
      const next = typeof patch === "function" ? patch(current) : patch;
      return { sessions: { ...state.sessions, [key]: { ...current, ...next } } };
    });

  // Streamed text deltas re-render once per frame (lib/streamBatch): the timeline already holds them,
  // only the version bump of their views waits; any other event of a view bumps it at once.
  const streamBumps = new FrameBatch<ViewKey>((keys) =>
    set((state) => {
      let sessions: typeof state.sessions | null = null;
      for (const key of keys) {
        const current = state.sessions[key];
        if (!current) continue;
        sessions ??= { ...state.sessions };
        sessions[key] = { ...current, version: current.version + 1, textVersion: (current.textVersion ?? 0) + 1 };
      }
      return sessions ? { sessions } : state;
    }),
  );

  const liveSubBumps = new FrameBatch<ViewKey>(keys => set(state => {
    let subTimelines: typeof state.subTimelines | null = null;
    for (const key of keys) {
      const { hostId, sessionId: threadId } = viewKeyParts(key);
      const current = state.subTimelines[threadId];
      if (!current || current.timeline.liveDeltas?.routeHost !== hostId) continue;
      subTimelines ??= { ...state.subTimelines };
      subTimelines[threadId] = { ...current, version: current.version + 1 };
    }
    return subTimelines ? { subTimelines } : state;
  }));

  /** An agent on `hostId` held live by a pane (retainView). */
  const viewLive = (sessionId: string, hostId = hostOf(sessionId)) => !!get().views[viewKey(hostId, sessionId)];
  const isSelected = (sessionId: string, hostId: string) => get().selectedId === sessionId && (get().selectedHost ?? focusHost()) === hostId;
  /** Views the store keeps: the recently viewed agents and the retained ones. */
  const viewKeys = () => [...new Set([...recentViews, ...Object.keys(get().views)])];
  /** A recent view's keep rank (lib/warmViews keepRecent): 2 the Director of the owner's current project (the selected
   *  agent's), 1 another Director, 0 any other agent. */
  const recentRank = (key: ViewKey): number => {
    const { hostId, sessionId } = viewKeyParts(key);
    const sidebar = sidebarOn(hostId);
    const led = sidebar?.projects?.projects.find((p) => p.director_cutex_session_id === sessionId);
    if (!led) return 0;
    const selected = get().selectedId;
    const current = selected && (get().selectedHost ?? focusHost()) === hostId ? sidebar?.hostRows[selected]?.projectId : undefined;
    return current && led.project_id === current ? 2 : 1;
  };
  /**
   * `key` joins the recent views (the main area's agent, one a pane let go, or one read ahead at the back) within the
   * policy's limits; views no longer kept leave the cache (their feeds are closed already).
   */
  const rememberRecent = (key: ViewKey, how: "left" | "ahead"): boolean => {
    const keepConv = keepAliveNow().policy.conversations, at = Date.now();
    recentLeft.set(key, at);
    const idle = new Set(idleViews(recentViews, recentLeft, at, keepConv.idleMin));
    const selected = get().selectedId ? viewKey(get().selectedHost ?? focusHost(), get().selectedId!) : null;
    if (selected) idle.delete(selected);
    // The main area's agent is never the one to go.
    const rank = (k: ViewKey) => (k === selected ? Infinity : recentRank(k));
    recentViews = keepRecent(recentViews, key, keepConv.count, rank, idle, how === "left" ? "front" : "back");
    for (const k of [...recentLeft.keys()]) if (!recentViews.includes(k)) recentLeft.delete(k);
    const keep = viewKeys();
    const gone = Object.keys(get().sessions).filter((k) => !keep.includes(k));
    if (gone.length) {
      for (const k of gone) {
        const { hostId: h, sessionId: id } = viewKeyParts(k);
        if (sessionHosts.get(id) === h) sessionHosts.delete(id);
        clearTimeout(queueTimers.get(k));
      }
      boundedAdd(evictedViews, gone);
      set((state) => {
        const sessions: Record<ViewKey, SessionView> = {};
        for (const k of keep) if (state.sessions[k]) sessions[k] = state.sessions[k]!;
        return { sessions };
      });
      retainSessions(keep);
    }
    return recentViews.includes(key);
  };
  /**
   * Starts timing an open (lib/warmViews OpenStats): a loaded copy in memory counts at once; else call the result when
   * its read landed — a read started ahead (a bootstrap prefetched, or a read into memory still running) is a prefetch.
   */
  const noteOpen = (sessionId: string, key: ViewKey, cached: { loading: boolean } | undefined, reusable: boolean): (() => void) => {
    const t0 = performance.now();
    const held = prefetchedBoots.get(key);
    const fromMemory = reusable && !!cached && !cached.loading;
    const ahead = (reusable && !!cached?.loading) || (!!held && held.current() && Date.now() - held.at < PREFETCH_FRESH_MS);
    const source: OpenSource = fromMemory ? "memory" : ahead ? "prefetch" : "fresh";
    const record = () => openStats.add({ source, session: sessionTag(sessionId), ms: Math.round(performance.now() - t0), at: Date.now() });
    if (fromMemory) { record(); return () => {}; }
    return record;
  };
  /**
   * The agent a per-agent action addresses (panes step 2): `sessionId` on `hostId`; without `sessionId`
   * the selected agent on its host; a bare id without `hostId` on the host of its latest view (`hostOf`).
   */
  const agentRef = (sessionId?: string | null, hostId?: string): { id: string; host: string; key: ViewKey } | null => {
    const id = sessionId ?? get().selectedId;
    if (!id) return null;
    const host = hostId ?? (sessionId == null ? (get().selectedHost ?? focusHost()) : hostOf(id));
    return { id, host, key: viewKey(host, id) };
  };
  /** A notice about an agent: shown by the composer of the conversation showing it (else the focused one's). */
  const notifyAgent = (sessionId: string, host: string, text: string, tone: "info" | "error" = "info") => get().notify(text, tone, { hostId: host, sessionId });
  const openView = (sessionId: string, hostId: string) => {
    // Views, per-agent state and actions are keyed by host + id (panes step 2): the same id live on two
    // hosts keeps two feeds, two outboxes, two queues.
    const key = viewKey(hostId, sessionId);
    set((state) => ({ views: { ...state.views, [key]: { hostId, sessionId, visible: false } } }));
    // On screen: not idle while a pane shows it.
    recentLeft.delete(key);
    // The selected agent is live already.
    if (isSelected(sessionId, hostId)) return;
    sessionHosts.set(sessionId, hostId);
    const cached = get().sessions[key];
    const inFlight = loadsInFlight.get(key);
    const miss = cacheMiss(cached, { loadInFlight: !!inFlight, evicted: evictedViews.has(key), hostReset: hostResetViews.has(key) });
    evictedViews.delete(key);
    hostResetViews.delete(key);
    const done = noteOpen(sessionId, key, cached, miss === null);
    if (miss !== null) {
      reportCacheMiss(sessionId, miss);
      set((state) => ({ sessions: { ...state.sessions, [key]: newView() } }));
    }
    retainSessions(viewKeys());
    // The first read still in flight (a warm read): the same read, no second one.
    if (inFlight && cached?.loading) { void inFlight.finally(done).catch(() => {}); return; }
    void load(sessionId, hostId).finally(done).catch(() => {});
  };
  const closeView = (sessionId: string, hostId: string) => {
    if (!viewLive(sessionId, hostId)) return;
    const key = viewKey(hostId, sessionId);
    set((state) => ({ views: withoutKey(state.views, key) }));
    pruneLedgers();
    // Still the main area's agent: its feed stays.
    if (isSelected(sessionId, hostId)) return;
    void apiOn(hostId).unsubscribe(sessionId).catch(() => {});
    // Kept in memory like an agent the main area left (owner 2026-12-10 「切回来立即显示」): a pane showing it again
    // shows this copy at once and refreshes it; it goes with the recent views' limits (Directors kept first).
    if (!get().sessions[key]?.error) rememberRecent(key, "left");
    if (recentViews.includes(key)) return;
    if (sessionHosts.get(sessionId) === hostId) {
      // The bare id now means another live view of it, if any (COMPATIBILITY routing).
      const other = Object.values(get().views).find((v) => v.sessionId === sessionId);
      if (other) sessionHosts.set(sessionId, other.hostId);
      else sessionHosts.delete(sessionId);
    }
    clearTimeout(queueTimers.get(key));
    set((state) => ({ sessions: withoutKey(state.sessions, key) }));
    retainSessions(viewKeys());
  };

  /**
   * Keep one handled-interaction row in the timeline (lib/interactionLog): the record store first
   * (upsert rules there), then the row into the live view's timeline. No view (agent not open):
   * the record alone; load() seeds it when the agent is opened again this run.
   */
  const putInteraction = (sessionId: string, record: InteractionRecord, host = hostOf(sessionId)) => {
    const stored = putRecord(viewKey(host, sessionId), record);
    if (!stored) return;
    const view = viewOn(sessionId, host);
    if (view && insertInteraction(view.timeline, stored)) patchSession(sessionId, (v) => ({ version: v.version + 1 }), host);
  };

  /**
   * session-interaction-history-v1: the answered questions / approvals cutex saved for these native 回合 of the
   * shown timeline (load: the shown window; loadOlder: the turns paged in), 50 turn ids a read, every cursor
   * followed. Each 回合 is read once per timeline (no reads while scrolling within it; `force`: a refresh after a
   * reply). A result applies only to the same host, agent and timeline it was asked for: a host switch, reload or
   * revert meanwhile drops it. A failed read leaves the history as it is (the next rebuild reads again). Hosts
   * without the feature: nothing is read; this run's live rows are all there is, as before.
   */
  const interactionTurnsRead = new WeakMap<TimelineState, Set<string>>();
  /** Replies in flight, by view key + interaction identity (respond). */
  const answeringKeys = new Set<string>();
  const hydrateInteractions = async (sessionId: string, host: string, timeline: TimelineState, turnIds: readonly string[], force = false) => {
    if (!featuresOn(host).has(INTERACTION_HISTORY_FEATURE)) return;
    const scope = captureHost(host);
    const read = interactionTurnsRead.get(timeline) ?? new Set<string>();
    interactionTurnsRead.set(timeline, read);
    const ids = [...new Set(turnIds)].filter((id) => typeof id === "string" && id && (force || !read.has(id)));
    if (!ids.length) return;
    for (const id of ids) read.add(id);
    const current = () => scope.current() && viewOn(sessionId, host)?.timeline === timeline;
    const daemon = apiOn(host);
    const rows: InteractionHistoryRecord[] = [];
    try {
      for (let at = 0; at < ids.length; at += INTERACTION_TURN_CHUNK) {
        const chunk = ids.slice(at, at + INTERACTION_TURN_CHUNK);
        let cursor: string | null = null;
        for (let pages = 0; pages < INTERACTION_MAX_PAGES; pages++) {
          const page = await daemon.interactionHistoryPage(sessionId, { turnIds: chunk, cursor, limit: INTERACTION_PAGE_LIMIT });
          if (!current() || !page) return;
          if (Array.isArray(page.interactions)) rows.push(...page.interactions);
          cursor = typeof page.nextCursor === "string" && page.nextCursor ? page.nextCursor : null;
          if (!cursor) break;
        }
      }
    } catch (error) {
      if (current()) for (const id of ids) read.delete(id);
      captureDebugError(error, "renderer.interactionHistory");
      return;
    }
    if (!current()) return;
    const sidebar = sidebarOn(host);
    const agentName = (id: string) => [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === id)?.displayName ?? null;
    const optionsV1 = featuresOn(host).has(USER_INPUT_OPTIONS_FEATURE);
    const wanted = new Set(ids);
    // Oldest first, so rows of one 回合 keep their order.
    const records = rows.map((row) => savedRecord(row, optionsV1, agentName)).filter((r): r is InteractionRecord => !!r && !!r.turnId && wanted.has(r.turnId)).sort((a, b) => a.at - b.at);
    const key = viewKey(host, sessionId);
    let changed = false;
    const generation = viewOn(sessionId, host)?.runtimeGeneration ?? 0;
    const waiting = new Set([...timeline.pending.values()].map((request) => interactionKey(generation, request.id)));
    for (const record of records) {
      // The same request still in the dock here, or a reply to it in flight (same generation and typed id): the
      // live row comes first; the refresh that reply schedules upgrades it. Another generation's request with the
      // same id is a different request.
      if (waiting.has(record.key) || answeringKeys.has(`${key}\u0000${record.key}`)) continue;
      // Already stored (an earlier read of this agent): still put it into this timeline.
      const stored = putRecord(key, record) ?? recordsOf(key).find((r) => r.key === record.key);
      if (stored && insertInteraction(timeline, stored)) changed = true;
    }
    if (changed) patchSession(sessionId, (v) => ({ version: v.version + 1 }), host);
  };

  /**
   * After a reply here or a resolution seen from another device, read that 回合 again so the saved record upgrades
   * the provisional row (the native event can arrive before cutex commits it): a few bounded, delayed reads, one
   * pending per agent 回合. No saved record: the live row stays.
   */
  const interactionRefreshes = new Map<string, ReturnType<typeof setTimeout>>();
  const refreshInteractionTurn = (sessionId: string, host: string, turnId: string | null, delays: readonly number[]) => {
    if (!turnId || !featuresOn(host).has(INTERACTION_HISTORY_FEATURE) || !delays.length) return;
    const key = `${viewKey(host, sessionId)}\u0000${turnId}`;
    const pending = interactionRefreshes.get(key);
    if (pending) clearTimeout(pending);
    const [delay, ...rest] = delays;
    interactionRefreshes.set(key, setTimeout(() => {
      interactionRefreshes.delete(key);
      const view = viewOn(sessionId, host);
      if (!view) return;
      const before = recordsOf(viewKey(host, sessionId)).filter((r) => r.turnId === turnId && !r.saved).length;
      void hydrateInteractions(sessionId, host, view.timeline, [turnId], true).then(() => {
        const left = recordsOf(viewKey(host, sessionId)).filter((r) => r.turnId === turnId && !r.saved).length;
        if (before && left && rest.length) refreshInteractionTurn(sessionId, host, turnId, rest);
      });
    }, delay));
  };

  const ledgerOn = (host: string) => usesInputLedger([...featuresOn(host)]);
  // Only opened sessions own bodies. A fresh incarnation gets a distinct generation so an old
  // request cannot repopulate an evicted session (or overwrite its replacement).
  let ledgerGeneration = 0;
  const ledgerEmpty = new Map<ViewKey, InputLedgerSession>();
  const ledgerSession = (id: string, host: string) => {
    const key = viewKey(host, id);
    const held = get().inputs[key];
    if (held) { ledgerGeneration = Math.max(ledgerGeneration, held.generation); return held; }
    let empty = ledgerEmpty.get(key);
    if (!empty) ledgerEmpty.set(key, empty = { ...emptyInputLedgerSession(), generation: ++ledgerGeneration });
    return empty;
  };
  const ledgerVisible = (id: string, host: string) =>
    (isSelected(id, host) && get().view.kind === "conversation") || !!get().views[viewKey(host, id)]?.visible;
  const ledgerPins = new Map<ViewKey, number>();
  const ledgerIdle = new Map<ViewKey, true>();
  const ledgerDirty = new Set<ViewKey>();
  const ledgerWanted = (id: string, host: string) => ledgerVisible(id, host) ||
    !!ledgerPins.get(viewKey(host, id)) || !!get().ledgerOutbox[viewKey(host, id)]?.length;
  const pruneLedgers = () => {
    const state = get();
    for (const key of new Set([...Object.keys(state.inputs), ...ledgerEmpty.keys()])) {
      const { hostId, sessionId } = viewKeyParts(key);
      if (ledgerWanted(sessionId, hostId)) ledgerIdle.delete(key);
      else if (!ledgerIdle.has(key)) ledgerIdle.set(key, true);
    }
    let records = [...ledgerIdle.keys()].reduce((n, key) => n + (state.inputs[key]?.records.size ?? 0), 0);
    const removed: ViewKey[] = [];
    for (const key of ledgerIdle.keys()) {
      if (ledgerIdle.size <= 4 && records <= 4096) break;
      records -= state.inputs[key]?.records.size ?? 0;
      ledgerGeneration = Math.max(ledgerGeneration, state.inputs[key]?.generation ?? 0);
      ledgerIdle.delete(key); ledgerDirty.delete(key); ledgerEmpty.delete(key);
      removed.push(key);
    }
    if (removed.length) set(s => ({ inputs: withoutKeys(s.inputs, removed),
      ledgerOutbox: withoutKeys(s.ledgerOutbox, removed.filter(key => !s.ledgerOutbox[key]?.length)) }));
  };
  const pinLedger = (id: string, host: string) => {
    const key = viewKey(host, id);
    ledgerPins.set(key, (ledgerPins.get(key) ?? 0) + 1);
    return () => {
      const left = (ledgerPins.get(key) ?? 1) - 1;
      if (left) ledgerPins.set(key, left); else ledgerPins.delete(key);
      pruneLedgers();
    };
  };
  const ledgerReads = new Map<string, Promise<void>>();
  // watchInputs: at most WATCH_READS ledger reads at once across all watchers, in order; a released watcher's
  // queued reads never start.
  const WATCH_READS = 6;
  const watchQueue: { id: string; host: string; dropped: () => boolean }[] = [];
  let watchRunning = 0;
  const pumpWatchReads = () => {
    while (watchRunning < WATCH_READS && watchQueue.length) {
      const task = watchQueue.shift()!;
      if (task.dropped()) continue;
      watchRunning++;
      void get().refreshInputs(task.id, task.host)
        .catch(error => captureDebugError(error, "renderer.inputLedger.watch"))
        .finally(() => { watchRunning--; pumpWatchReads(); });
    }
  };
  const ledgerInterrupts = new Map<string, Promise<void>>();
  const applyLedger = (id: string, host: string, step: InputLedgerStep) => {
    const key = viewKey(host, id);
    for (const entry of get().ledgerOutbox[key] ?? []) if (step.session.records.has(entry.inputId)) acknowledgeLedgerOutbox(host, id, entry.inputId);
    set(state => ({ inputs: { ...state.inputs, [key]: step.session },
      ...(state.ledgerOutbox[key]?.length ? { ledgerOutbox: { ...state.ledgerOutbox,
        [key]: state.ledgerOutbox[key].filter(item => !step.session.records.has(item.inputId)) } } : {}) }));
    for (const fetch of step.fetches) void readLedger(id, host, fetch).catch(error => captureDebugError(error, "renderer.inputLedger"));
    ledgerEmpty.delete(key);
    pruneLedgers();
  };
  const readLedger = (id: string, host: string, fetch: InputLedgerFetch): Promise<void> => {
    const key = JSON.stringify([host, id, fetch.generation, fetch.params]);
    const pending = ledgerReads.get(key);
    if (pending) return pending;
    const current = captureHostAction(host);
    const release = pinLedger(id, host);
    const request = apiOn(host).inputList(id, fetch.params).then(result => {
      ledgerReads.delete(key);
      if (current() && ledgerOn(host)) {
        const snapshot = inputListSnapshot(result, fetch.params, fetch.generation);
        applyLedger(id, host, applyInputLedgerSnapshot(ledgerSession(id, host), snapshot));
        if (snapshot) reclaimFinished(host, id, snapshot);
      }
    }).finally(() => { if (ledgerReads.get(key) === request) ledgerReads.delete(key); release(); });
    ledgerReads.set(key, request);
    return request;
  };
  /** The stored marks of these rows now (a later answer may reclaim only marks that existed when it was asked). */
  const clearMarksOf = (host: string, id: string, rowIds: ReadonlySet<string>) => new Set(listTombstones().filter(mark => {
    try { const [h, s, rowId] = JSON.parse(mark) as string[]; return h === host && s === id && rowIds.has(rowId!); } catch { return false; }
  }));
  const reclaimClearMarks = (host: string, id: string, rowIds: ReadonlySet<string>, only?: ReadonlySet<string>) =>
    pruneTombstones((h, s, rowId, what) => h === host && s === id && what.startsWith("unknown:") && rowIds.has(rowId) &&
      (!only || only.has(tombstoneKey(h, s, rowId, what))));
  /** Whether an answer belongs to what the session holds now (same epoch and generation): a stale answer never
   *  reclaims a mark. */
  const answerIsCurrent = (id: string, host: string, epoch: string, generation: number | undefined) => {
    const session = ledgerSession(id, host);
    return session.epoch === epoch && (generation === undefined || generation === session.generation);
  };
  /** Positive evidence only: records the registry no longer shows in Next Up (a known finished state). A record it
   *  still renders (unknown included) keeps its mark. Only an answer of the current epoch / generation counts, and
   *  the record the session holds wins over the answer's (a newer delivery keeps its mark). */
  const reclaimFinished = (host: string, id: string, snapshot: InputLedgerSnapshot) => {
    if (!answerIsCurrent(id, host, snapshot.ledgerEpoch, snapshot.generation)) return;
    const held = ledgerSession(id, host).records;
    const finished = new Set(snapshot.records.map(record => held.get(record.inputId) ?? record).filter(record => !shownInNextUp(record)).map(record => rowIdentity(record)));
    if (finished.size) reclaimClearMarks(host, id, finished);
  };
  const mergeLedgerSnapshot = (id: string, host: string, snapshot: InputLedgerSnapshot | null) => {
    if (snapshot && ledgerOn(host)) {
      applyLedger(id, host, applyInputLedgerSnapshot(ledgerSession(id, host), snapshot));
      // A 「清除此提示」 mark goes only on positive evidence that its input left Next Up for good (registry
      // shownInNextUp is false). Absence from a list (a history window, a partial page) never counts.
      reclaimFinished(host, id, snapshot);
      if (snapshot.coverage.kind === "full" && snapshot.ledgerEpoch === ledgerSession(id, host).epoch &&
          !snapshot.resyncRequired && snapshot.stateRevision >= ledgerSession(id, host).rev)
        ledgerDirty.delete(viewKey(host, id));
    }
  };
  const ledgerPointReads = new Map<string, Promise<void>>();
  const getLedgerInput = (id: string, host: string, inputId: string): Promise<void> => {
    const current = captureHostAction(host);
    const generation = ledgerSession(id, host).generation;
    const held = ledgerSession(id, host).records.get(inputId);
    const key = JSON.stringify([host, id, inputId, generation, held?.rev]);
    // The marks a "missing" answer may reclaim: only those already there when this read started (a mark made later is
    // about a newer delivery the answer knows nothing about).
    const rowIds = new Set([inputId, ...(held ? [rowIdentity(held)] : [])]);
    const marksBefore = clearMarksOf(host, id, rowIds);
    const pending = ledgerPointReads.get(key);
    if (pending) return pending;
    const release = pinLedger(id, host);
    const request = (async () => {
      const result = await apiOn(host).inputGet(id, [inputId]);
      if (current()) {
        mergeLedgerSnapshot(id, host, inputGetSnapshot(result, generation));
        // Positive evidence: the host answered this id is gone — counted only when the answer is current (same epoch
        // and generation) and the session still holds nothing newer for it than when the read started.
        if (result.missing.includes(inputId) && marksBefore.size && answerIsCurrent(id, host, result.ledgerEpoch, generation) &&
            ledgerSession(id, host).records.get(inputId)?.rev === held?.rev)
          reclaimClearMarks(host, id, rowIds, marksBefore);
        if (result.missing.includes(inputId)) set(state => ({ ledgerOutbox: { ...state.ledgerOutbox,
          [viewKey(host, id)]: (state.ledgerOutbox[viewKey(host, id)] ?? []).map(item => item.inputId === inputId ? { ...item, phase: "unconfirmed", error: "input_not_found" } : item) } }));
      }
    })().finally(() => { if (ledgerPointReads.get(key) === request) ledgerPointReads.delete(key); release(); });
    ledgerPointReads.set(key, request);
    return request;
  };
  const ledgerEvent = (id: string, host: string, method: string, params: unknown, trimmed = false) => {
    if (method !== "cutex/stream/reset" && method !== "cutex/input/stateChanged" && method !== "cutex/session/deliveryChanged") return;
    const key = viewKey(host, id);
    if (!ledgerWanted(id, host)) {
      // Unopened sessions have no ledger cache. Their counts/alerts continue through the host
      // sidebar and waiting projections below; a retained idle cache is refreshed on its next open.
      if (get().inputs[key]) ledgerDirty.add(key);
      return;
    }
    if (method === "cutex/stream/reset") applyLedger(id, host, inputLedgerStreamReset(ledgerSession(id, host)));
    else if (method === "cutex/input/stateChanged" || method === "cutex/session/deliveryChanged") {
      applyLedger(id, host, applyInputLedgerNotification(ledgerSession(id, host), method, params));
      const record = (params as { record?: InputRecord }).record;
      const held = record && ledgerSession(id, host).records.get(record.inputId);
      if (trimmed && record && held && held.rev === record.rev && (!held.actions || held.preview === undefined))
        void getLedgerInput(id, host, record.inputId).catch(error => captureDebugError(error, "renderer.inputLedger.hostGet"));
    }
  };
  const mergeLedgerReply = async (id: string, host: string, input?: InputRecord, generation?: number) => {
    const session = ledgerSession(id, host);
    if (input && session.epoch && generation === session.generation) mergeLedgerSnapshot(id, host, { ledgerEpoch: session.epoch, stateRevision: input.stateRevision, records: [input], coverage: { kind: "partial" }, generation: session.generation });
    else if (input) await getLedgerInput(id, host, input.inputId);
    else await get().refreshInputs(id, host);
  };

  const sendLedgerOwner = async (entry: LedgerOwnerOutbox, joinDelegation = entry.joinDelegation): Promise<UserInputSubmitResult | null> => {
    const { sessionId: id, hostId: host } = entry;
    const key = viewKey(host, id);
    const generation = ledgerSession(id, host).generation;
    const current = captureHostAction(host);
    persistLedgerOutbox(entry);

    try {
      const result = await apiOn(host).submit(id, wireForSend(host, id, entry.text), entry.strategy, true, { clientUserMessageId: entry.inputId, extra: entry.extra, ...(joinDelegation ? { joinDelegation } : {}), ...(entry.interruptSend ? { interruptSend: entry.interruptSend } : {}), ...(entry.mentionGrants ? { mentionGrants: entry.mentionGrants } : {}) });
      if (current()) {
        if (result.input) await mergeLedgerReply(id, host, result.input, generation);
        else await getLedgerInput(id, host, entry.inputId);
        // The 插话 it took along move by their own records (state events, or this read).
        if (entry.interruptSend) await readLedgerInputs(id, host, entry.interruptSend.inputIds).catch(readError => captureDebugError(readError, "renderer.inputLedger.get"));
      }
      return result;
    } catch (error) {
      // A grant refusal is definite (nothing admitted): the row goes, the composer gets the draft back with the reason.
      if (entry.mentionGrants && mentionGrantFailureOf(error)) {
        acknowledgeLedgerOutbox(host, id, entry.inputId);
        set(state => {
          const bodies = { ...state.ledgerOwnerDrafts[key] };
          delete bodies[entry.inputId];
          return { ledgerOutbox: { ...state.ledgerOutbox, [key]: (state.ledgerOutbox[key] ?? []).filter(item => item.inputId !== entry.inputId) }, ledgerOwnerDrafts: { ...state.ledgerOwnerDrafts, [key]: bodies } };
        });
        throw error;
      }
      if (current()) {
        set(state => ({ ledgerOutbox: { ...state.ledgerOutbox, [key]: (state.ledgerOutbox[key] ?? []).map(item => item.inputId === entry.inputId ? { ...item, phase: "unconfirmed", error: error instanceof Error ? error.message : String(error) } : item) } }));
        // An older runtime pin refuses the batch before interrupting (the draft was not sent either): said plainly.
        const message = error instanceof Error ? error.message : String(error);
        if (entry.interruptSend && /(^|[^_\w])interrupt_send_many_unsupported\b/.test(message))
          notifyAgent(id, host, translate("interruptSend.manyUnsupported"), "error");
        // Definitely not admitted and stopped (history unavailable, recovery required, hook …): each row says why and
        // offers the host's Retry when it applies.
        else if (entry.interruptSend && /(^|[^_\w])owner_batch_not_submitted\b/.test(message))
          notifyAgent(id, host, translate("interruptSend.notSubmitted"), "error");
        // The POST may have succeeded. Read this exact id; never infer absence from native history or resend.
        await getLedgerInput(id, host, entry.inputId).catch(readError => captureDebugError(readError, "renderer.inputLedger.get"));
        if (entry.interruptSend) await readLedgerInputs(id, host, entry.interruptSend.inputIds).catch(readError => captureDebugError(readError, "renderer.inputLedger.get"));
      }
      return null;
    }
  };

  /** One input/get of several ids (at most 100 per read), merged; no reclaim / outbox side effects. */
  const readLedgerInputs = async (id: string, host: string, inputIds: readonly string[]): Promise<void> => {
    const current = captureHostAction(host);
    const generation = ledgerSession(id, host).generation;
    for (let i = 0; i < inputIds.length; i += 100) {
      const result = await apiOn(host).inputGet(id, inputIds.slice(i, i + 100));
      if (!current()) return;
      mergeLedgerSnapshot(id, host, inputGetSnapshot(result, generation));
    }
  };

  /**
   * interrupt-send-many-v1: ONE interrupt for the list (ordered, each under its rev). The host keeps those the stopped
   * turn read and starts the next turn with the rest, each under its own id. A lost answer reads the ids back and is
   * never repeated; an older runtime pin refuses before interrupting (interrupt_send_many_unsupported), and the desktop
   * never falls back to one-at-a-time.
   */
  const interruptSendMany = async (sessionId: string, host: string, list: readonly InputRecord[]): Promise<InputActionResult> => {
    const session = ledgerSession(sessionId, host);
    const params = selectionParams(list, session.delivery);
    if (!params) throw new Error(translate("queue.insert.unknown"));
    const key = JSON.stringify([host, sessionId, session.generation, params]);
    const pending = ledgerInterrupts.get(key);
    if (pending) { await pending; return { ok: true }; }
    const current = captureHostAction(host);
    const release = pinLedger(sessionId, host);
    const run = (async () => {
      try {
        const result = await apiOn(host).inputInterruptSend(sessionId, params);
        if (current() && "records" in result && ledgerSession(sessionId, host).generation === session.generation) mergeLedgerSnapshot(sessionId, host, {
          ledgerEpoch: result.ledgerEpoch, stateRevision: result.stateRevision, records: result.records, coverage: { kind: "partial" }, generation: session.generation,
        });
      } catch (error) {
        if (current()) await readLedgerInputs(sessionId, host, params.inputIds).catch(() => {});
        throw error;
      }
      if (current()) await readLedgerInputs(sessionId, host, params.inputIds);
    })().finally(() => { if (ledgerInterrupts.get(key) === run) ledgerInterrupts.delete(key); release(); });
    ledgerInterrupts.set(key, run);
    await run;
    return { ok: true };
  };

  const ledgerRecoveries = new Map<string, Promise<void>>();
  const recoverLedgerOwner = (id: string, host: string): Promise<void> => {
    const key = viewKey(host, id);
    const pending = ledgerRecoveries.get(key);
    if (pending) return pending;
    const current = captureHostAction(host);
    const run = async () => {
      let target: Storage | null = null;
      try { target = typeof localStorage === "undefined" ? null : localStorage; } catch { /* unavailable */ }
      // A running desktop can encounter the capability after an upgrade. Carry its failed sends too.
      const oldOutbox = [...(get().outbox[key] ?? []), ...(orphanedSends.get(host)?.get(id) ?? [])];
      const oldSteers = get().pendingSteers[key] ?? [];
      const oldDrafts = new Map<string, LedgerOwnerOutbox>();
      for (const item of oldOutbox) oldDrafts.set(item.id, { inputId: item.id, sessionId: id, hostId: host, text: item.text, extra: (item.extra ?? []) as ExtraInput[],
        strategy: item.strategy, ...(item.joinDelegation ? { joinDelegation: item.joinDelegation } : {}), createdAt: new Date(item.createdAt ?? Date.now()).toISOString(), phase: "unconfirmed" });
      for (const item of oldSteers) if (!oldDrafts.has(item.id)) oldDrafts.set(item.id, { inputId: item.id, sessionId: id, hostId: host, text: item.text,
        extra: (item.extra ?? []) as ExtraInput[], strategy: "auto", createdAt: new Date().toISOString(), phase: "unconfirmed" });
      const addDrafts = (drafts: readonly LedgerOwnerOutbox[]) => {
        const existing = new Map((get().ledgerOutbox[key] ?? []).map(item => [item.inputId, item]));
        const shown = drafts.map(draft => {
          const kept = existing.get(draft.inputId) ?? draft;
          return kept.predictedSurface ? kept : { ...kept, predictedSurface: predictedOwnerSurface(kept, ledgerSession(id, host).delivery, featuresOn(host).has(OWNER_IDLE_BUSY_TIMELINE_FEATURE)) };
        });
        for (const draft of shown) if (!ledgerSession(id, host).records.has(draft.inputId)) persistLedgerOutbox(draft);
        set(state => {
        const byId = new Map((state.ledgerOutbox[key] ?? []).map(item => [item.inputId, item]));
        const bodies = { ...state.ledgerOwnerDrafts[key] };
        for (const draft of shown) {
          bodies[draft.inputId] = draft;
          if (!ledgerSession(id, host).records.has(draft.inputId)) byId.set(draft.inputId, draft);
        }
        return { ledgerOutbox: { ...state.ledgerOutbox, [key]: [...byId.values()] }, ledgerOwnerDrafts: { ...state.ledgerOwnerDrafts, [key]: bodies } };
        });
      };
      // Retain the message in memory even when the browser cannot write storage.
      addDrafts([...(get().ledgerOutbox[key] ?? []), ...oldDrafts.values()]);
      const generation = ledgerSession(id, host).generation;
      const migrated = await migrateLegacyDelivery(host, id, apiOn(host), target, [...oldDrafts.values()], { disposal: disposalOn(host) });
      if (!current() || !ledgerOn(host)) return;
      addDrafts(migrated.recovered);
      set(state => ({ outbox: withoutKey(state.outbox, key), pendingSteers: withoutKey(state.pendingSteers, key) }));
      orphanedSends.get(host)?.delete(id);
      // Every recovered O0 is queried by id, including records outside input/list's settled window.
      const entries = get().ledgerOutbox[key] ?? [];
      for (let i = 0; i < entries.length; i += 100) {
        const result = await apiOn(host).inputGet(id, entries.slice(i, i + 100).map(item => item.inputId));
        if (!current()) return;
        mergeLedgerSnapshot(id, host, inputGetSnapshot(result, generation));
        const missing = new Set(result.missing);
        set(state => ({ ledgerOutbox: { ...state.ledgerOutbox, [key]: (state.ledgerOutbox[key] ?? []).map(item => missing.has(item.inputId) && item.phase === "unconfirmed" ? { ...item, error: "input_not_found" } : item) } }));
      }
      if (migrated.records.length) await get().refreshInputs(id, host);
    };
    const request = run().finally(() => { if (ledgerRecoveries.get(key) === request) ledgerRecoveries.delete(key); });
    ledgerRecoveries.set(key, request);
    return request;
  };

  const refreshQueue = (sessionId: string, host: string) => {
    const scope = captureHost(host);
    const key = viewKey(host, sessionId);
    clearTimeout(queueTimers.get(key));
    queueTimers.set(
      key,
      setTimeout(async () => {
        if (!scope.current()) return;
        try {
          const tick = ++outboxTick;
          const startError = viewOn(sessionId, scope.host)?.startError;
          const failedIds = viewOn(sessionId, scope.host)?.startErrorQueueIds;
          const ledgerGeneration = ledgerSession(sessionId, scope.host).generation;
          const listed = await apiOn(scope.host).queueList(sessionId);
          const { items, pause, asksPaused, admission, ownerAdmission, admissionFresh } = listed;
          if (!scope.current()) return;
          patchSession(sessionId, (v) => ({
            queue: [...items].sort((a, b) => a.position - b.position), queuePause: pause ?? null, asksPaused: asksPaused ?? null, admission: admission ?? null, ownerAdmission: ownerAdmission ?? null, admissionFresh,
            // Removed, sent, or replaced: never claim these inputs are still queued.
            ...(v.startError === startError && v.startErrorQueueIds === failedIds
              && (!items.length || (failedIds && !items.some((item) => failedIds.includes(item.queueId))))
              ? { startError: null, startErrorQueueIds: undefined } : {}),
          }), scope.host);
          if (ledgerOn(scope.host)) mergeLedgerSnapshot(sessionId, scope.host, queueListSnapshot(listed, ledgerGeneration));
          else settleOutbox(sessionId, admissionFresh === false ? null : tick, scope.host);
        } catch {
          // transient; next event retries
        }
      }, 100),
    );
  };

  const performSessionAction = async (sessionId: string, method: SessionActionMethod, params: Record<string, unknown> = {}, hostId?: string, initialBusy?: CutexApiError): Promise<unknown> => {
      const scope = hostId ? captureHost(hostId) : captureSession(sessionId);
      const resource = resourceOf(sessionId, scope.host);
      if (!resource) throw new Error(`unknown session ${sessionId}`);
      // Runtime methods are fenced by generation only (cutex rejects expectedRevision there);
      // retire takes both, the rest take the session revision.
      // Fork takes neither (it only reads the source session).
      const runtime = method.startsWith("cutex/runtime/");
      const fenced = runtime || method === "cutex/session/retire";
      // The Gemini approval update carries only its own four keys (main refuses anything else, shared/geminiAuthority).
      const unfenced = runtime || method === "cutex/session/fork" || method === MESSAGES_WAKE_METHOD || method === GEMINI_AUTHORITY_METHOD || method === AUTO_ONLINE_METHOD;
      // 启动运行时: cutex answers once the native is up (or the start failed) and keeps reporting
      // `offline` meanwhile, so the start is marked here (menus, title bar, conversation note read it)
      // and a failure stays visible in the conversation instead of only in a dialog (lib/runtimeStart).
      const starting = method === "cutex/runtime/online";
      const kind = starting ? "runtimeStart" as const : method === "cutex/session/retire" ? "archive" as const : method === "cutex/session/delete" ? "delete" as const : null;
      const actionKey = kind ? hostBusyActionKey(scope.host, sessionId, kind) : "";
      const command = {
        ...(unfenced ? {} : { expectedRevision: resource.revision }),
        ...(fenced ? { expectedRuntimeGeneration: resource.runtime.runtimeGeneration } : {}),
        ...(kind ? structuredClone(params) : params),
      };
      let refusal = initialBusy;
      const execute = async () => {
        if (refusal) { const error = refusal; refusal = undefined; throw error; }
      const endStart = starting && !hostBusyActionShown(actionKey) ? beginRuntimeStart(scope.host, sessionId) : null;
      let hostBusy = false;
      try {
        const result = await apiOn(scope.host).sessionAction(sessionId, method, command);
        const failed = starting ? failedStartStatus(result) : null;
        if (failed) throw new Error(translate("runtime.startNotOnline", { status: failed }));
        return result;
      } catch (error) {
        hostBusy = hostBusyActionError(error) !== null;
        if (starting && !hostBusy && scope.current() && viewOn(sessionId, scope.host)) {
          const paths = creatorPathsBlock(error);
          // A saved model / effort no longer offered keeps its typed refusal (components/PinnedModelNote).
          const pinned = paths ? null : pinnedModelBlock(error);
          const directory = paths || pinned ? null : directoryRootBlock(error);
          const message = paths ? creatorPathsWire({ code: CREATOR_PATHS_CODE, details: paths })! : pinned ? pinnedModelWireOf(pinned) : directory ? directoryRootWireOf(directory) : error instanceof Error ? error.message : String(error);
          // A failed send-start (queued inputs) keeps its own, more specific line.
          patchSession(sessionId, (v) => (v.startErrorQueueIds?.length ? {} : { startError: message, startErrorQueueIds: undefined }), scope.host);
        }
        throw error;
      } finally {
        endStart?.();
        // A generation/revision conflict also means the cached resource needs refreshing. Do not
        // retry the mutation automatically: the owner may have stopped it on another device.
        if (!hostBusy && scope.current()) await refreshHostSidebar(scope.host);
      }
      };
      return kind ? runHostBusyAction({key:actionKey,hostId:scope.host,sessionId,name:resource.displayName,kind,current:scope.current,
        onError:error => notifyAgent(sessionId,scope.host,error instanceof Error ? error.message : String(error),"error")},execute) : execute();

  };

  const setSteers = (sessionId: string, host: string, update: (list: PendingSteer[]) => PendingSteer[]) => {
    const key = viewKey(host, sessionId);
    const before = get().pendingSteers[key] ?? [];
    const next = update(before);
    // A retained timeline echo shares the pending input's lifecycle: delivery,
    // dismissal and merge/recovery must release the old representation together.
    // Failed history checks must expose the read-only retry row instead of an
    // accepted echo hiding that row. Commit both representations in one update.
    const kept = new Set(next.map(p => p.id));
    const removed = new Set(before.filter(p => !kept.has(p.id)).map(p => p.id));
    for (const p of next) if (p.state === "checking" && p.checkFailed) removed.add(p.id);
    const beforeOutbox = get().outbox[key] ?? [];
    const afterOutbox = removed.size ? beforeOutbox.filter(e => !e.acceptedAsSteer || !removed.has(e.id)) : beforeOutbox;
    set(state => ({ pendingSteers: { ...state.pendingSteers, [key]: next },
      ...(afterOutbox !== beforeOutbox ? { outbox: { ...state.outbox, [key]: afterOutbox } } : {}) }));
    if (afterOutbox !== beforeOutbox) watchOutbox(sessionId, host, beforeOutbox, afterOutbox);
  };
  const steersOf = (sessionId: string, host: string): PendingSteer[] | undefined => get().pendingSteers[viewKey(host, sessionId)];
  const outboxOf = (sessionId: string, host: string): OutboxEntry[] | undefined => get().outbox[viewKey(host, sessionId)];

  // ---------- optimistic sends (lib/outbox) ----------
  const setOutbox = (sessionId: string, host: string, update: (list: OutboxEntry[]) => OutboxEntry[]) => {
    const key = viewKey(host, sessionId);
    const before = get().outbox[key] ?? [];
    set((state) => {
      const list = state.outbox[key] ?? [];
      const next = update(list);
      return next === list ? state : { outbox: { ...state.outbox, [key]: next } };
    });
    const after = get().outbox[key] ?? [];
    if (after !== before) watchOutbox(sessionId, host, before, after);
  };

  /** Why a switch showed 正在加载 instead of the cached timeline (lib/warmViews): reason, session tag, time only. */
  const reportCacheMiss = (sessionId: string, reason: CacheMissReason) => {
    try { void Promise.resolve(bridge.shell?.logError({ kind: "reported", message: JSON.stringify(viewCacheMissRecord(sessionId, reason)) })).catch(() => {}); } catch { /* best effort */ }
  };

  /** One outbox-linger record per send visible > 3 s (lib/outboxDiagnostics): when it leaves, or at 30 s. */
  const reportLinger = (sessionId: string, host: string, entry: OutboxEntry, outcome: "left" | "visible") => {
    if (lingerReported.has(entry.id)) return;
    const record = outboxLingerRecord(sessionId, entry, viewOn(sessionId, host)?.timeline ?? null, Date.now(), outcome);
    if (!record) return;
    lingerReported.add(entry.id);
    if (lingerReported.size > 500) lingerReported.delete(lingerReported.values().next().value!);
    try { void Promise.resolve(bridge.shell?.logError({ kind: "reported", message: JSON.stringify(record) })).catch(() => {}); } catch { /* best effort */ }
  };
  const watchOutbox = (sessionId: string, host: string, before: readonly OutboxEntry[], after: readonly OutboxEntry[]) => {
    const now = new Set(after.map((e) => e.id));
    const was = new Set(before.map((e) => e.id));
    for (const e of before) if (!now.has(e.id)) reportLinger(sessionId, host, e, "left");
    for (const e of after) {
      if (was.has(e.id)) continue;
      setTimeout(() => {
        const current = outboxOf(sessionId, host)?.find((x) => x.id === e.id);
        if (current) reportLinger(sessionId, host, current, "visible");
      }, OUTBOX_STUCK_MS);
    }
  };

  /** Drop sends whose cutex item is visible now; `queueTick`: the queue list just applied (+ unhide rows it no longer has). */
  const settleOutbox = (sessionId: string, queueTick: number | null, host: string) => {
    if (ledgerOn(host)) return;
    const view = viewOn(sessionId, host);
    if (!view) return;
    const known = insertFeedbackOf(host, sessionId)(useQueueInsertFeedback.getState()).map((feedback) => feedback.item);
    // A replacement new-turn send may be consumed without an id echo. Use the same positive
    // history/turn evidence that clears its outbox; queue acceptance alone is never delivery.
    const consumed = consumedOutboxIds(outboxOf(sessionId, host) ?? [], view.timeline);
    const delivered = (id: string) => hasClientId(view.timeline, id) || consumed.has(id) || [...view.queue, ...known].some((q) => q.clientUserMessageId === id && q.state === "delivered");
    reconcileQueueInsert(host, sessionId, delivered);
    const owner = withoutDeliveredOwnerItems(view.queue, view.admission ?? null, delivered, known, view.deliveredOwnerQueueIds);
    if (owner.queue !== view.queue || owner.admission !== (view.admission ?? null) || (owner.deliveredOwnerQueueIds.size > 0 && owner.deliveredOwnerQueueIds !== view.deliveredOwnerQueueIds)) patchSession(sessionId, () => owner, host);
    setOutbox(sessionId, host, (list) => {
      const kept = list.filter((entry) => !delivered(entry.id));
      return reconcileOutbox(kept.length === list.length ? list : kept, view.timeline, owner.queue, queueTick);
    });
    const key = viewKey(host, sessionId);
    const hidden = get().queueHidden[key];
    if (queueTick !== null && hidden?.length) {
      const kept = pruneHidden(hidden, view.queue);
      if (kept !== hidden) set((state) => ({ queueHidden: { ...state.queueHidden, [key]: kept } }));
    }
  };

  const hideQueued = (sessionId: string, host: string, queueIds: string[], show = false) =>
    set((state) => {
      const key = viewKey(host, sessionId);
      const current = state.queueHidden[key] ?? [];
      const next = show ? current.filter((id) => !queueIds.includes(id)) : [...current, ...queueIds.filter((id) => !current.includes(id))];
      // A confirmed send shown from the submit response is hidden with its outbox entry gone.
      const outbox = show ? state.outbox : { ...state.outbox, [key]: (state.outbox[key] ?? []).filter((e) => !e.queueItem || !queueIds.includes(e.queueItem.queueId)) };
      return { queueHidden: { ...state.queueHidden, [key]: next }, outbox };
    });

  /** Where a send will land on this agent now (an unlanded new-turn send counts as busy). */
  const placementFor = (sessionId: string, host: string, strategy: SubmitStrategy, offlineQueued: boolean) => {
    // Held-capable owner sends keep one timeline row until their real disposition.
    const features = featuresOn(host);
    if (!offlineQueued && (features.has("owner-admission-held-v1") || features.has("ownerAdmissionHeldV1"))) return "turn";
    const view = viewOn(sessionId, host);
    const resource = sidebarOn(host)?.active.find((s) => s.cutexSessionId === sessionId);
    const busy = !!view?.timeline.activeTurnId || hasUnlandedTurn(outboxOf(sessionId, host)) || hasQueueInsertRequest(host, sessionId);
    return predictPlacement(strategy, busy, { offlineQueued, noSteer: lacks(agentFeaturesOf(resource), "turnSteer") });
  };

  /**
   * Submit an outbox entry (already shown) after the agent's earlier sends; on the response it is
   * confirmed / handed over to the pending-steer row, on failure marked failed (or dropped).
   * `scope`: the agent's host operation (its host is the agent's).
   */
  const dispatchSend = (sessionId: string, entry: OutboxEntry, keepFailed: boolean, scope: HostOperation, cancelled = restoreUnsent(scope, sessionId, entry.text, entry.extra)): Promise<UserInputSubmitResult | null> => {
    const host = scope.host;
    const chainKey = viewKey(host, sessionId);
    const trace = { hostId: host, sessionId, clientUserMessageId: entry.id };
    const previous = sendChains.get(chainKey);
    if (previous) setOutbox(sessionId, host, (list) => markOutboxWaiting(list, entry.id, true));
    const run = async () => {
      // Earlier submits may keep this callback queued past a host switch.
      if (!scope.current()) { cancelled(); throw staleHost(); }
      setOutbox(sessionId, host, (list) => markOutboxDispatched(list, entry.id));
      let answered = false;
      const probe = newPendingSteer(viewOn(sessionId, host)?.timeline ?? emptyTimeline(), entry.id, entry.text, entry.imageCount, null);
      const wireText = wireForSend(host, sessionId, entry.text);
      const submitOptions = structuredClone({ extra: entry.extra as ExtraInput[], clientUserMessageId: entry.id, joinDelegation: entry.strategy === "auto" ? entry.joinDelegation : undefined, ...(entry.mentionGrants ? { mentionGrants: entry.mentionGrants } : {}) });
      try {
        const send = async () => {
        const result = await traceSendStage({ ...trace, stage: "ipc-submit" }, logSendTrace,
          // @-mentions go out as 「@Name」 (lib/mentionWire); the chip form stays in the outbox / draft.
          () => apiOn(host).submit(sessionId, wireText, entry.strategy, entry.startIfOffline, submitOptions));
        answered = true;
        // The request already left: acceptance may be unknown. Never make a new draft copy.
        if (!scope.current()) throw staleHost();
        if (result?.disposition !== "queued") offlineStartIntents.get(chainKey)?.delete(entry.id);
        setOutbox(sessionId, host, (list) => confirmOutbox(list, entry.id, result, ++outboxTick));
        trackSteer(sessionId, host, result, entry.id, entry.text, entry.extra, probe);
        settleOutbox(sessionId, null, host);
        if (result?.disposition === "queued") refreshQueue(sessionId, host);
        if (result?.joinRefusal) notifyAgent(sessionId, host, queueSteerNotice(`queue_steer_refused:${result.joinRefusal}`, translate) ?? translate("queue.steer.joinChanged"), "error");
        // queue-idle-start: the item waits behind a stop's pause (older cutex: no `paused` field).
        if (submitLandedPaused(result)) notifyAgent(sessionId, host, translate("queue.addedToPaused"));
        return result;
        };
        // An offline send also starts a runtime. Retain its original input identity
        // through bounded admission retries and the owner's later manual retry.
        return entry.startIfOffline ? await runHostBusyAction({
          key: `${hostBusyActionKey(host, sessionId, "runtimeStart")}:${entry.id}`,
          hostId: host, sessionId, name: resourceOf(sessionId, host)?.displayName ?? sessionId,
          kind: "runtimeStart", current: () => scope.current() && !!outboxOf(sessionId, host)?.some(item => item.id === entry.id),
          onError: error => {
            const message = error instanceof Error ? error.message : String(error);
            setOutbox(sessionId, host, list => failOutbox(list, entry.id, message));
          },
        }, send) : await send();
      } catch (e) {
        // SSE acceptance can arrive before a transport failure. The durable
        // worker owns a held send; a lost HTTP response does not authorize retry.
        const accepted = outboxOf(sessionId, host)?.find(item => item.id === entry.id);
        if (scope.current() && !answered && accepted?.state === "held") return { disposition: "held" as const, heldBy: accepted.heldBy, heldSince: accepted.heldSince, heldUntil: accepted.heldUntil };
        const message = sendErrorText(e, () => translate("outbox.capacityExceeded"), (code) => code === "owner_required" ? translate("queue.steer.ownerRequired") : translate(`users.access.${code}`));
        if (!scope.current()) {
          // The text must not vanish: keep it as a failed row of its own host (same id, see
          // orphanedSends); already back on that host (A → B → A) → show it now.
          if (keepFailed && !answered) {
            stashOrphanedSend(host, sessionId, { ...entry, state: "failed", error: message, errorRaw: message === (e instanceof Error ? e.message : String(e)) || undefined, outcomeUnknown: sendOutcomeUnknown(e) || undefined, queueItem: undefined, confirmedTick: undefined });
            if ((get().hosts?.active ?? "local") === host) {
              const restored = takeOrphanedSends(host);
              set((state) => ({ outbox: mergeOrphans(state.outbox, restored) }));
            }
          }
          throw staleHost();
        }
        // No plain wording for it (a transport error, an unmapped cutex code): its own words go to 详情 only.
        // A grant refusal: nothing was admitted; the composer puts the draft back with the reason beside its chip.
        if (entry.mentionGrants && mentionGrantFailureOf(e)) { setOutbox(sessionId, host, (list) => removeOutbox(list, entry.id)); throw e; }
        const busyPending = entry.startIfOffline && isHostBusyActionPending(e);
        const raw = !busyPending && message === (e instanceof Error ? e.message : String(e));
        // No answer after it left (a reset, a timeout): 送达未确认, not 发送失败 (bugs §3). An answer is a refusal.
        const unknown = !answered && !busyPending && sendOutcomeUnknown(e);
        setOutbox(sessionId, host, (list) => (keepFailed || busyPending ? failOutbox(list, entry.id, raw ? rawErrorText(message) : message, raw, false, unknown) : removeOutbox(list, entry.id)));
        throw e;
      }
    };
    const next = traceSendStage({ ...trace, stage: "chain-wait" }, logSendTrace, () => previous ?? Promise.resolve()).then(run);
    const tail = next.then(() => {}, () => {});
    sendChains.set(chainKey, tail);
    void tail.then(() => { if (sendChains.get(chainKey) === tail) sendChains.delete(chainKey); });
    return next;
  };

  /** A "steered" submit waits in the queue panel until the native records it (lib/pendingSteers). */
  const trackSteer = (sessionId: string, host: string, result: UserInputSubmitResult | null, clientUserMessageId: string, text: string, extra: unknown[], probe?: PendingSteer) => {
    if (ledgerOn(host)) return;
    const view = viewOn(sessionId, host);
    if (result?.disposition !== "steered" || !view) return;
    const images = (extra as { type?: string }[]).filter((x) => x.type === "image" || x.type === "localImage").length;
    const imageDelivery = imageDeliveryOf(result);
    const pending = { ...newPendingSteer(view.timeline, clientUserMessageId, text, images, result.turnId ?? null), extra, ...(imageDelivery ? { imageDelivery } : {}) };
    // A native history event can beat the IPC reply. Its message must not become the baseline
    // for this send, or text/merged-history matching will wait for a second copy forever.
    if (probe?.turnId === pending.turnId && probe.text === text) {
      pending.baseline = probe.baseline;
      pending.usersBefore = probe.usersBefore;
    }
    // The item may already have arrived while the request was in flight.
    const before = (steersOf(sessionId, host) ?? []).filter((p) => p.id !== clientUserMessageId);
    const steers = [...before, pending];
    settleSteers(sessionId, host, settlePendingSteers(steers, view.timeline, steerOptions(sessionId, host)), null, steers);
  };

  /** How the agent's runtime treats a steer its turn did not read (lib/pendingSteers): a Claude adapter keeps it. */
  const steerOptions = (sessionId: string, host: string): SettleOptions => {
    const bar = sidebarOn(host);
    const row = [...(bar?.active ?? []), ...(bar?.retired ?? [])].find((r) => r.cutexSessionId === sessionId);
    return { carriesUnread: !!row && runtimeOf(row) === "claude", now: Date.now() / 1000 };
  };

  /** image-input-steering: what an explicit steer with images can do on this agent (lib/imageSteer; null = unknown / no feature). */
  const imageSteeringOn = (sessionId: string, host: string) => imageSteerMode(featuresOn(host), sidebarOn(host)?.active.find((s) => s.cutexSessionId === sessionId));

  /**
   * An explicit 插话 of a draft with images that cutex queued (submit `steerImages`): steer that queue item
   * now under the same clientUserMessageId, never starting a turn (a stop's pause is respected). Not
   * queued (steered / started already), paused, refused to join, or gone (flushed meanwhile): nothing to do.
   */
  const steerQueuedDraft = async (sessionId: string, host: string, clientUserMessageId: string, result: UserInputSubmitResult | null) => {
    if (result?.disposition !== "queued" || submitLandedPaused(result) || result.joinRefusal) return;
    const answered = result.queue && typeof result.queue === "object" ? (result.queue as QueueItem) : undefined;
    let item = answered?.queueId && answered.clientUserMessageId === clientUserMessageId && typeof answered.revision === "number" ? answered : undefined;
    if (!item) {
      const listed = await apiOn(host).queueList(sessionId).catch(() => null);
      item = listed?.items.find((q) => q.clientUserMessageId === clientUserMessageId);
    }
    if (item) await get().queueSendNow(item, sessionId, host, undefined, { ifIdle: "fail" });
  };

  /** Apply a settlement; steers whose turn ended unrecorded are re-checked against the history. */
  const settleSteers = (sessionId: string, host: string, settled: SteerSettlement, previous: PendingSteer[] | null, input: readonly PendingSteer[] = previous ?? []) => {
    if (ledgerOn(host)) return;
    const key = viewKey(host, sessionId);
    if (settled.pending !== previous) set((state) => ({ pendingSteers: { ...state.pendingSteers, [key]: settled.pending } }));
    // Steers that left as recorded (by clientId or by their text in the turn): a 「已插入当前回合」
    // receipt for one turns 已送达 and leaves like any delivered one.
    if (input.length) {
      const kept = new Set([...settled.pending, ...settled.lost].map((p) => p.id));
      const recorded = new Set(input.filter((p) => !kept.has(p.id)).map((p) => p.id));
      if (recorded.size) {
        reconcileQueueInsert(host, sessionId, (cid) => recorded.has(cid));
        // Includes positive legacy merged-text evidence when no clientId echo exists.
        setOutbox(sessionId, host, list => list.filter(e => !e.acceptedAsSteer || !recorded.has(e.id)));
      }
    }
    if (settled.lost.length) void verifyLostSteers(sessionId, host, settled.lost);
    // A carried steer of an idle Claude agent: settled again once its idle wait is over.
    clearTimeout(steerTimers.get(key));
    steerTimers.delete(key);
    if (settled.recheckAt != null) {
      steerTimers.set(key, setTimeout(() => {
        steerTimers.delete(key);
        const view = viewOn(sessionId, host);
        const steers = steersOf(sessionId, host);
        if (view && steers?.length) settleSteers(sessionId, host, settlePendingSteers(steers, view.timeline, steerOptions(sessionId, host)), steers);
      }, Math.max(0, settled.recheckAt * 1000 - Date.now()) + 50));
    }
  };

  /**
   * Safeguard for steers whose turn ended without their userMessage in the live timeline: re-read
   * the recorded history (thread/read via bootstrap; a missed event is not a lost steer). Recorded →
   * gone from the panel. Not recorded → the native dropped it: re-sent when "interrupt & send" asked
   * for that turn, else shown as undelivered with resend / dismiss. Never dropped silently.
   */
  const verifyLostSteers = async (sessionId: string, host: string, inputs: PendingSteer[]) => {
    const scope = captureHost(host), token = {};
    const threadId = viewOn(sessionId, host)?.timeline.threadId;
    const owns = (id: string) => steerChecks.get(steerCheckKey(host, sessionId, id)) === token;
    for (const p of inputs) steerChecks.set(steerCheckKey(host, sessionId, p.id), token);
    setSteers(sessionId, host, list => list.map(p => owns(p.id) && p.state === "checking" ? { ...p, checkFailed: undefined } : p));
    const failed = () => {
      if (scope.current()) setSteers(sessionId, host, list => list.map(p => owns(p.id) && p.state === "checking" ? { ...p, checkFailed: true } : p));
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      let checked: TimelineState | null = null;
      try {
        const boot = await Promise.race([apiOn(scope.host).bootstrap(sessionId, STEER_CHECK_TURNS), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("steer history check timed out")), 10_000);
        })]);
        if (!scope.current()) return;
        if (boot?.native) checked = timelineFromThreadRead(boot.native.result);
      } catch { failed(); return; }
      if (!scope.current()) return;
      const lost = inputs.filter(p => owns(p.id));
      if (!lost.length) return;
      const live = viewOn(sessionId, host)?.timeline;
      if (!threadId || (live && live.threadId !== threadId)) { failed(); return; }
      // Missing/malformed/wrong-thread/truncated history is not negative evidence.
      if (checked?.threadId !== threadId) checked = null;
      const recorded = new Set<string>();
      if (checked) for (const id of recordedSteers(lost, checked)) recorded.add(id);
      if (live) for (const id of recordedSteers(lost, live)) recorded.add(id);
      const ids = new Set(lost.map(p => p.id));
      const checking = new Set((steersOf(sessionId, host) ?? []).filter(p => p.state === "checking").map(p => p.id));
      const inFlight = new Set(lost.filter(p => (live && steerTurnIsLive(p, live)) || (checked && steerTurnIsLive(p, checked))).map(p => p.id));
      const disproved = (p: PendingSteer) => {
        const target = live?.steerReceipts?.get(p.id)?.turnId ?? p.turnId;
        return !!checked?.turns.some(t => t.id === target && t.status !== "inProgress");
      };
      const missing = lost.filter(p => checking.has(p.id) && !inFlight.has(p.id) && !recorded.has(p.id) && disproved(p));
      const resend = missing.filter(p => !!p.turnId && resendTurns.has(resendTurnKey(host, sessionId, p.turnId)));
      for (const p of resend) resendTurns.delete(resendTurnKey(host, sessionId, p.turnId!));
      const resendIds = new Set(resend.map(p => p.id));
      const missingIds = new Set(missing.map(p => p.id));
      setSteers(sessionId, host, list => resolveChecked(list, missingIds, new Set([...recorded, ...resendIds]), "undelivered")
        .filter(p => !ids.has(p.id) || !recorded.has(p.id))
        .map(p => !ids.has(p.id) ? p : inFlight.has(p.id) ? { ...p, state: "waiting" as const, checkFailed: undefined }
          : p.state === "checking" ? { ...p, checkFailed: true } : p));
      setOutbox(sessionId, host, list => list.filter(e => !e.acceptedAsSteer || !missingIds.has(e.id)));
      reconcileQueueInsert(host, sessionId, cid => recorded.has(cid));
      const undelivered = missing.length - resend.length;
      if (undelivered > 0) notifyAgent(sessionId, host, translate("steer.undeliveredNotice", { n: undelivered }), "error");
      if (resend.length) await sendMergedSteers(sessionId, host, resend);
    } finally {
      clearTimeout(timer);
      for (const p of inputs) if (owns(p.id)) steerChecks.delete(steerCheckKey(host, sessionId, p.id));
    }
  };

  const forgetUnknown = (token: object) => {
    clearTimeout(unknownInserts.get(token)?.timer);
    unknownInserts.delete(token);
  };

  /**
   * A 插话 whose outcome cutex does not know (lib/steerOutcome): resync the session — cutex's queue list
   * and the recorded history (thread/read via bootstrap, with the live timeline) — and settle it from
   * that: landed → 已送达, still queued → a plain queued row again; neither → retried with backoff
   * (OUTCOME_CHECK_DELAYS_MS), then the owner decides. Never resends anything.
   */
  const resolveUnknownInsert = async (token: object, attempt = 0): Promise<void> => {
    const pending = unknownInserts.get(token);
    if (!pending) return;
    const { sessionId, host } = pending;
    const stillUnknown = () => queueInsertByToken(host, sessionId, token)?.state === "unknown";
    if (!stillUnknown()) return forgetUnknown(token);
    pending.running = true;
    pending.checkedAt = Date.now();
    const scope = captureHost(host);
    const [listed, boot] = await Promise.allSettled([apiOn(host).queueList(sessionId), apiOn(host).bootstrap(sessionId, STEER_CHECK_TURNS)]);
    if (!scope.current() || unknownInserts.get(token) !== pending) return;
    if (!stillUnknown()) return forgetUnknown(token);
    const timelines: TimelineState[] = [];
    const live = viewOn(sessionId, host)?.timeline;
    if (live) timelines.push(live);
    // An answer without a body counts as unread (null), never as "not there".
    if (boot.status === "fulfilled" && boot.value?.native) timelines.push(timelineFromThreadRead(boot.value.native.result));
    const queue = listed.status === "fulfilled" ? (listed.value?.items ?? null) : null;
    const outcome = steerOutcome(pending.probe, { timelines, others: steersOf(sessionId, host) ?? [], queue, queueId: pending.queueId });
    if (outcome === "landed") {
      forgetUnknown(token);
      reconcileQueueInsert(host, sessionId, (cid) => cid === pending.probe.id);
      return;
    }
    if (outcome === "queued") {
      forgetUnknown(token);
      clearQueueInsert(host, sessionId, token);
      refreshQueue(sessionId, host);
      return;
    }
    const next = OUTCOME_CHECK_DELAYS_MS[attempt + 1];
    if (next !== undefined) {
      pending.timer = setTimeout(() => void resolveUnknownInsert(token, attempt + 1), next - OUTCOME_CHECK_DELAYS_MS[attempt]!);
      return;
    }
    pending.running = false;
    setQueueInsertChecking(host, sessionId, token, false);
    // Still listening: a late event rechecks it (recheckUnknownInserts), and quiet polls cover a stalled event stream.
    const poll = OUTCOME_SLOW_POLLS_MS[pending.slow++];
    if (poll !== undefined) pending.timer = setTimeout(() => void resolveUnknownInsert(token, OUTCOME_CHECK_DELAYS_MS.length - 1), poll);
  };

  /** The session moved on (a turn ended, an input was submitted, a user message was recorded): its unsure 插话 are
   *  checked once more, quietly — for as long as they are unsure (at most every OUTCOME_EVENT_MIN_GAP_MS). */
  const recheckUnknownInserts = (sessionId: string, host: string) => {
    for (const [token, pending] of unknownInserts) {
      if (pending.sessionId !== sessionId || pending.host !== host || pending.running || Date.now() - pending.checkedAt < OUTCOME_EVENT_MIN_GAP_MS) continue;
      pending.running = true;
      clearTimeout(pending.timer);
      pending.timer = setTimeout(() => void resolveUnknownInsert(token, OUTCOME_CHECK_DELAYS_MS.length - 1), 400);
    }
  };

  /**
   * "Interrupt & send" (like the TUI's Esc with pending steers): the dropped steers, merged in send
   * order into one message, start the next turn. Sent once: the turn's resend mark is consumed
   * above, and only steers the history re-check did not find are included.
   */
  const sendMergedSteers = async (sessionId: string, host: string, steers: PendingSteer[], tail: { text: string; extra: unknown[] } | null = null, outboxId?: string, scope = captureHost(host), cancelled: () => void = () => {}): Promise<boolean> => {
    if (!scope.current()) { cancelled?.(); return false; }
    const text = interruptSendText(steers, tail?.text ?? "");
    const extra = [...steers.flatMap((p) => p.extra ?? []), ...(tail?.extra ?? [])];
    if (!text && extra.length === 0) {
      if (outboxId) setOutbox(sessionId, host, (list) => removeOutbox(list, outboxId));
      return true;
    }
    // Optimistic: one pending message (lib/outbox); a failure keeps it there with retry / edit / discard.
    const shown = outboxId ? outboxOf(sessionId, host)?.find((e) => e.id === outboxId) : undefined;
    let entry: OutboxEntry;
    if (shown) {
      setOutbox(sessionId, host, (list) => updateOutbox(list, shown.id, { text, extra }));
      entry = { ...shown, text, extra };
    } else {
      entry = newOutboxEntry(viewOn(sessionId, host)?.timeline ?? null, { id: crypto.randomUUID(), text, extra, strategy: "auto", placement: placementFor(sessionId, host, "auto", false) });
      setOutbox(sessionId, host, (list) => [...list, entry]);
    }
    try {
      linkQueueInsertDelivery(host, sessionId, new Set(steers.map((p) => p.id)), entry.id);
      await dispatchSend(sessionId, entry, true, scope, cancelled);
      return true;
    } catch {
      return false;
    }
  };

  /** An agent's paused section (lib/queuePause). */
  const pausedOf = (sessionId: string, host: string) => {
    const view = viewOn(sessionId, host);
    return pausedSection(steersOf(sessionId, host) ?? [], view?.queue ?? [], view?.queuePause ?? null, !!get().queueHandoff[viewKey(host, sessionId)]);
  };

  /** Remove queued items at their revision; returns the ones actually removed. */
  const removeQueued = async (sessionId: string, host: string, items: QueueItem[]) => {
    // Rows leave the panel at once; the removals go out together (one round trip, not one each).
    hideQueued(sessionId, host, items.map((i) => i.queueId));
    const results = await Promise.allSettled(items.map((item) => apiOn(host).queueRemove(sessionId, item.queueId, item.revision)));
    const removed = items.filter((_, i) => results[i]!.status === "fulfilled");
    // Changed, flushed or already removed meanwhile: shown again until cutex's list says otherwise.
    const failed = items.filter((_, i) => results[i]!.status === "rejected");
    if (failed.length) hideQueued(sessionId, host, failed.map((i) => i.queueId), true);
    refreshQueue(sessionId, host);
    return removed;
  };

  /**
   * (Re)send a steer under its own clientUserMessageId: cutex answers "deduplicated" if the thread
   * already has it, so a text is never recorded twice. Failure → back to undelivered.
   */
  const sendSteerAgain = async (sessionId: string, host: string, p: PendingSteer) => {
    const scope = captureHost(host);
    try {
      const result = await apiOn(scope.host).submit(sessionId, wireForSend(host, sessionId, p.text), "auto", false, { extra: (p.extra ?? []) as ExtraInput[], clientUserMessageId: p.id });
      if (!scope.current()) return;
      trackSteer(sessionId, host, result, p.id, p.text, p.extra ?? []);
    } catch (e) {
      if (!scope.current()) return;
      setSteers(sessionId, host, (list) => [...list.filter((x) => x.id !== p.id), { ...p, state: "undelivered" }]);
      // One plain sentence, never cutex's raw code (lib/queueSteer queueActionNotice).
      const text = queueActionNotice(new Error(sendErrorText(e, () => translate("outbox.capacityExceeded"), (code) => code === "owner_required" ? translate("queue.steer.ownerRequired") : translate(`users.access.${code}`))), translate);
      if (text) notifyAgent(sessionId, host, text, "error");
    }
  };

  /**
   * `cutex/session/history/revert` from `beforeTurnId` on (live runtime, no restart), then re-read
   * the thread so the timeline drops the reverted turns. `after` runs once cutex accepted it.
   */
  const revertAndReload = async (sessionId: string, host: string, beforeTurnId: string, after?: () => void, options?: { rewindFiles?: boolean }) => {
    const resource = sidebarOn(host)?.active.find((r) => r.cutexSessionId === sessionId);
    if (!resource) throw new Error(`unknown session ${sessionId}`);
    const shown = viewOn(sessionId, host)?.timeline;
    // ACP runtimes (DSH, Kimi) keep no file checkpoints: cutex refuses rewindFiles (rewind_files_unsupported), so it is never sent.
    if (options?.rewindFiles !== undefined && isAcpAgent(agentFeaturesOf(resource))) options = {};
    const result = await apiOn(host).revertHistory(sessionId, beforeTurnId, resource.revision, options);
    if (options?.rewindFiles) notifyAgent(sessionId, host, translate(filesRewound(result) ? "reply.revertFilesDone" : "reply.revertFilesNot"), filesRewound(result) ? "info" : "error");
    // A kept 进程 of a reverted turn goes with it (cutex's latestPlan is trimmed the same way).
    const kept = getCachedPlan(host, sessionId);
    if (kept && shown && kept.threadId === shown.threadId && revertDropsPlan(kept.turnId, shown.turns.map((t) => t.id), beforeTurnId)) setCachedPlan(host, sessionId, null);
    after?.();
    // The row's line drops the removed reply (cutex keeps it in the session's activity projection): lib/revertedPreview.
    const live = host === focusHost() ? get().activity[sessionId] : undefined;
    const hideUpTo = Math.max(live?.at ?? 0, ...activityTimes(resource));
    const replacement = previewOfKept(shown, beforeTurnId, hideUpTo, plainPreview, shownSenderOn(host));
    markReverted(sessionId, { hideUpTo, replacement });
    if (host === focusHost()) set((state) => ({ activity: { ...state.activity, [sessionId]: replacement } }));
    await refreshHostSidebar(host);
    if (isSelected(sessionId, host) || viewLive(sessionId, host)) {
      await apiOn(host).unsubscribe(sessionId);
      const key = viewKey(host, sessionId);
      set((state) => ({ sessions: { ...state.sessions, [key]: newView() } }));
      await load(sessionId, host);
    }
  };
  /**
   * A rebuilt timeline's 进程: the kept snapshot (lib/planCache) or cutex `latestPlan`, whichever is
   * newer (lib/planState.bootPlan); a kept one whose turn is known reverted is dropped. The result is
   * kept again (it survives restarts).
   */
  const seedKeptPlan = (host: string, sessionId: string, timeline: TimelineState, previous: TimelineState | undefined, latest: LatestPlan | null | undefined, olderUnloaded: boolean) => {
    if (!timeline.threadId) return;
    const turns = timeline.turns.map((t) => t.id);
    let cached = getCachedPlan(host, sessionId);
    if (cached && previous?.threadId === timeline.threadId && planTurnGone(cached.turnId, previous.turns.map((t) => t.id), turns, olderUnloaded)) cached = null;
    const plan = bootPlan({ threadId: timeline.threadId, turns, olderUnloaded, cached, cachedFresh: isPlanFresh(host, sessionId), latest: planFromLatest(latest) });
    seedPlan(timeline, plan);
    setCachedPlan(host, sessionId, plan);
  };

  /**
   * An archived agent: cutex has no bootstrap or feed for it, only the stored thread
   * (`GET /v2/sessions/{id}/history`, offline-history). Read-only; nothing is subscribed.
   */
  const loadArchived = async (sessionId: string, pageSize: number | undefined, scope: HostOperation) => {
    const history = featuresOn(scope.host).has("offline-history") ? await apiOn(scope.host).history(sessionId, null, pageSize ?? MAX_PAGE_TURNS) : null;
    if (!scope.current()) return;
    const timeline = history ? timelineFromThreadRead(history.native.result, [], { runtimeLive: false }) : emptyTimeline();
    seedContextUsage(timeline, contextUsageFromLatest(history?.cutexState?.latestTokenUsage));
    const older = olderFromPage(history?.page);
    seedKeptPlan(scope.host, sessionId, timeline, undefined, history?.cutexState?.latestPlan, !!older?.cursor);
    // This run's handled-interaction rows (live and already read saved ones) go back in, as in load.
    seedInteractions(timeline, recordsOf(viewKey(scope.host, sessionId)));
    patchSession(sessionId, (v) => ({
      loading: false,
      error: null,
      resyncing: false,
      timeline,
      queue: [],
      queuePause: null,
      asksPaused: null,
      admission: null,
      version: v.version + 1,
      historySource: "archived",
      startError: null,
      startErrorQueueIds: undefined,
      older,
      mediaRefs: history?.mediaRefs ?? 0,
    }), scope.host);
    if (timeline.turns.length) void hydrateInteractions(sessionId, scope.host, timeline, timeline.turns.map((t) => t.id));
  };

  /**
   * A reviewer expected for this new thread (older cutex: not in the create `launch`): set once the
   * view loaded with a live native. Failure keeps it for the next load; the native's
   * thread/settings/updated refreshes the shown mode.
   */
  const applyPendingReviewer = (sessionId: string, agent: string, timeline: TimelineState | null, daemon: { updateThreadSettings(sessionId: string, threadId: string, patch: Record<string, unknown>): Promise<unknown> }) => {
    const wanted = pendingReviewers.get(agent);
    if (!wanted || !timeline?.threadId) return;
    if (timeline.settings?.approvalsReviewer === wanted) {
      pendingReviewers.delete(agent);
      return;
    }
    daemon.updateThreadSettings(sessionId, timeline.threadId, { approvalsReviewer: wanted }).then(
      () => { if (pendingReviewers.get(agent) === wanted) pendingReviewers.delete(agent); },
      () => {},
    );
  };

  /** (Re)build the agent's view on `host` (default: `hostOf`) from its bootstrap and subscribe its feed. */
  /** An input action's precondition, answered (Next Up registry: no silent no-ops). Re-reads the record when it refuses. */
  // Synchronous when the action may run (callers start their RPC in the same tick); a refusal re-reads first.
  /** The host has input-disposal-v1 (`cutex/input/dispose`). */
  const disposalOn = (host: string) => usesInputDisposal(featuresOn(host));
  const setDisposal = (id: string, host: string, inputId: string, receipt: InputDisposeResult | null) => set(state => {
    const key = viewKey(host, id);
    const list = { ...state.inputDisposals[key] };
    if (receipt) list[inputId] = receipt; else if (inputId in list) delete list[inputId]; else return {};
    return { inputDisposals: { ...state.inputDisposals, [key]: list } };
  });
  const disposeChecks = new Map<string, ReturnType<typeof setTimeout>>();
  /**
   * A receipt is the host's word about exactly this input (one occurrence). Applied: the decision is carried out, so a
   * 「清除此提示」 mark that existed when the owner asked may go (positive evidence; a mark made later stays). Not applied
   * yet: the row stays grey and the input is re-read (never re-disposed; only the owner's own click calls dispose again)
   * with backoff until the row leaves Next Up. Never a silent no-op: a failed call throws to the row (toast and details).
   */
  const noteDisposeReceipt = (id: string, host: string, receipt: InputDisposeResult, marksBefore: ReadonlySet<string>) => {
    if (receipt.appliedAt) {
      if (marksBefore.size) reclaimClearMarks(host, id, new Set([receipt.inputId]), marksBefore);
      setDisposal(id, host, receipt.inputId, null);
      return;
    }
    setDisposal(id, host, receipt.inputId, receipt);
    watchDisposal(id, host, receipt, 0);
  };
  /** Re-read a disposed input (1 s, doubling to 30 s) until the row leaves Next Up; then its grey state goes. */
  const watchDisposal = (id: string, host: string, receipt: InputDisposeResult, attempt: number) => {
    const checkKey = JSON.stringify([host, id, receipt.inputId]);
    clearTimeout(disposeChecks.get(checkKey));
    const current = captureHostAction(host);
    const left = () => { const record = ledgerSession(id, host).records.get(receipt.inputId); return !record || !shownInNextUp(record); };
    disposeChecks.set(checkKey, setTimeout(() => {
      disposeChecks.delete(checkKey);
      if (!current() || get().inputDisposals[viewKey(host, id)]?.[receipt.inputId] !== receipt) return;
      if (left()) { setDisposal(id, host, receipt.inputId, null); return; }
      void getLedgerInput(id, host, receipt.inputId).catch(() => {}).finally(() => {
        if (!current() || get().inputDisposals[viewKey(host, id)]?.[receipt.inputId] !== receipt) return;
        if (left()) setDisposal(id, host, receipt.inputId, null); else watchDisposal(id, host, receipt, attempt + 1);
      });
    }, Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5))));
  };
  /** input-disposal-v1: the owner's id-only, durable dispose (any state, any kind; no revision or offered action). */
  const disposeInput = async (id: string, host: string, inputId: string): Promise<InputActionResult> => {
    const current = captureHostAction(host);
    const marksBefore = clearMarksOf(host, id, new Set([inputId]));
    const release = pinLedger(id, host);
    try {
      const receipt = await apiOn(host).inputDispose(id, inputId);
      if (receipt?.inputId !== inputId) throw new Error(`dispose receipt does not match (${receipt?.inputId ?? "none"})`);
      if (current()) noteDisposeReceipt(id, host, receipt, marksBefore);
    } finally { try { if (current()) await getLedgerInput(id, host, inputId); } finally { release(); } }
    return { ok: true };
  };
  const guardInput = (sessionId: string, host: string, inputId: string, record: InputRecord | undefined, action: InputAction): Promise<InputActionResult> | null => {
    if (!ledgerOn(host)) return Promise.resolve({ ok: false, reason: "featureOff" });
    if (record && record.actions?.includes(action)) return null;
    return refuseInput(sessionId, host, inputId, action);
  };
  const refuseInput = async (sessionId: string, host: string, inputId: string, action: InputAction): Promise<InputActionResult> => {
    await getLedgerInput(sessionId, host, inputId).catch(() => {});
    const now = ledgerSession(sessionId, host).records.get(inputId);
    if (!now || now.surface === "none") return { ok: false, reason: "gone" };
    return now.actions?.includes(action) ? { ok: false, reason: "changed" } : { ok: false, reason: "notOffered" };
  };

  /**
   * After a bounded bus bootstrap: the finished bus messages of turns paged in later (sender names, read
   * state, sent status), merged by messageId; rows the store has stay as they are. Nothing on a full bootstrap.
   */
  /** The view's 继续读取 state from all its reads: some left → incomplete (whatever else runs), else reading / none. */
  const showBusHydration = (sessionId: string, host: string) => {
    const key = viewKey(host, sessionId);
    const busHydration = busHydrationRest.get(key)?.length ? "incomplete" : busHydrationActive.get(key) ? "reading" : null;
    if ((viewOn(sessionId, host)?.busHydration ?? null) !== busHydration) patchSession(sessionId, { busHydration }, host);
  };

  const loadLinkedBusMessages = async (sessionId: string, host: string, timeline: TimelineState, turns: TimelineState["turns"] | null, messageIds: readonly string[] = []) => {
    const scope = captureHost(host);
    const key = viewKey(host, sessionId);
    const bounded = boundedBusViews.get(key);
    if (!bounded) return;
    let tasks: BusHydrationTask[];
    if (turns) {
      const links = busLinksOf(turns, timeline.entries);
      const turnIds = links.turnIds;
      const itemIds = [...links.itemIds, ...messageIds];
      tasks = [...(busHydrationRest.get(key) ?? []), ...busHydrationTasks((["received", "sent"] as const).filter((d) => bounded[d]), turnIds, itemIds)];
    } else tasks = busHydrationRest.get(key) ?? [];
    busHydrationRest.delete(key);
    if (!tasks.length) return showBusHydration(sessionId, host);
    const generation = busHydrationGeneration;
    busHydrationActive.set(key, (busHydrationActive.get(key) ?? 0) + 1);
    showBusHydration(sessionId, host);
    const daemon = apiOn(host);
    // Each page read is numbered when it starts (agentMessageStore beginPageRead): its rows' settlement applies
    // only if no authoritative observation of that message came after that start.
    const pageSeq = new WeakMap<object, number>();
    try {
      const rows = await readLinkedBusMessages(async (q) => {
        const seq = useAgentMessages.getState().beginPageRead();
        const page = await daemon.busMessages(sessionId, { direction: q.direction, cursor: q.cursor, limit: BUS_PAGE_LIMIT, turnIds: q.turnIds, itemIds: q.itemIds });
        if (!page) throw new Error("bus-messages unsupported");
        for (const row of page.messages) if (row && typeof row === "object") pageSeq.set(row, seq);
        return page;
      }, tasks);
      // A host switch / reset since (the message store and these reads were dropped): nothing of it applies.
      if (generation !== busHydrationGeneration || !scope.current()) return;
      // Rows are merged whatever happened to the timeline meanwhile (by messageId, never backwards).
      if (rows.received.length || rows.sent.length) useAgentMessages.getState().mergePage(sessionId, rows.received, rows.sent, (row) => (row && typeof row === "object" ? pageSeq.get(row) ?? 0 : 0));
      if (rows.rest.length) busHydrationRest.set(key, [...rows.rest, ...(busHydrationRest.get(key) ?? [])]);
    } finally {
      if (generation === busHydrationGeneration) {
        const left = (busHydrationActive.get(key) ?? 1) - 1;
        if (left > 0) busHydrationActive.set(key, left);
        else busHydrationActive.delete(key);
        showBusHydration(sessionId, host);
      }
    }
  };

  /** The prefetched bootstrap of a view if it was read with these arguments on this connection, recently. */
  const takePrefetchedBoot = (key: ViewKey, args: string): Promise<SessionBootstrap> | null => {
    const held = prefetchedBoots.get(key);
    prefetchedBoots.delete(key);
    dropStalePrefetches();
    return held && held.args === args && held.current() && Date.now() - held.at < PREFETCH_FRESH_MS ? held.boot : null;
  };
  const load = (sessionId: string, host = hostOf(sessionId)): Promise<void> => {
    const key = viewKey(host, sessionId);
    const read = loadOnce(sessionId, host);
    loadsInFlight.set(key, read);
    void read.finally(() => { if (loadsInFlight.get(key) === read) loadsInFlight.delete(key); });
    return read;
  };
  const loadOnce = async (sessionId: string, host: string) => {
    const scope = captureHost(host);
    const daemon = apiOn(scope.host);
    // What was shown before (resync / re-open): tells a reverted plan turn from one not loaded yet.
    const previous = viewOn(sessionId, scope.host)?.timeline;
    const previousOlder = viewOn(sessionId, scope.host)?.older;
    const bootTick = ++outboxTick;
    try {
      // History pages: only the newest turns (a cutex without history-pages ignores turnLimit and
      // sends every turn, without historyPage); older ones as the user scrolls up (loadOlder).
      const pageSize = historyPageSize(getUiPrefs().timelineTurns);
      // Not active while the archived agents are not read: read them, then it is known which source shows it.
      if (listedIn(sidebarOn(scope.host), sessionId) === null && sidebarOn(scope.host)) {
        await get().ensureArchived(scope.host);
        if (!scope.current()) return;
      }
      if (isArchived(sidebarOn(scope.host)?.retired.find((s) => s.cutexSessionId === sessionId))) return await loadArchived(sessionId, pageSize, scope);
      const ledgerGeneration = ledgerSession(sessionId, scope.host).generation;
      // bootstrap-bounded-bus: the open needs the unresolved messages and those of the shown turns only; older
      // turns read theirs when paged in (loadOlder). Settlement recovery and steer checks keep full reads.
      const bootOpts = featuresOn(scope.host).has(BOUNDED_BUS_FEATURE) ? { boundedBus: true } : undefined;
      const prefetched = takePrefetchedBoot(viewKey(scope.host, sessionId), bootArgs(pageSize, bootOpts));
      const boot = prefetched ? await prefetched.catch(() => daemon.bootstrap(sessionId, pageSize, bootOpts)) : await daemon.bootstrap(sessionId, pageSize, bootOpts);
      if (!scope.current()) return;
      const bounded = boundedBusPage(boot.cutexState.busMessagesPage);
      if (bounded && (bounded.received || bounded.sent)) boundedBusViews.set(viewKey(scope.host, sessionId), bounded);
      else boundedBusViews.delete(viewKey(scope.host, sessionId));
      if (ledgerOn(scope.host)) {
        const snapshot = bootstrapSnapshot(boot.cutexState as Parameters<typeof bootstrapSnapshot>[0], ledgerGeneration);
        if (snapshot) mergeLedgerSnapshot(sessionId, scope.host, snapshot);
        else await get().refreshInputs(sessionId, scope.host);
        await recoverLedgerOwner(sessionId, scope.host).catch(error => captureDebugError(error, "renderer.inputLedger.migration"));
      }
      // Offline runtime: fall back to stored history (read-only reader on the daemon side).
      const history = !boot.native && featuresOn(scope.host).has("offline-history") ? await daemon.history(sessionId, null, pageSize ?? MAX_PAGE_TURNS).catch(() => null) : null;
      if (!scope.current()) return;
      const timeline = boot.native
        ? timelineFromThreadRead(boot.native.result, boot.cutexState.pendingServerRequests)
        : history
          ? timelineFromThreadRead(history.native.result, [], { runtimeLive: false })
          : emptyTimeline();
      // A re-read keeps the older turns the cached view showed in front of the fresh window (they would
      // otherwise appear on the re-open, then vanish when this read lands — lib/historyPages keepPagedTurns).
      const freshTurns = timeline.turns.length;
      const fromPage = olderFromPage(boot.native ? boot.historyPage : history?.page);
      const older = (fromPage && keepPagedTurns(timeline, previous, previousOlder)) || fromPage;
      // Seed live settings from the session resource; thread/settings/updated keeps them fresh.
      const sidebar = sidebarOn(scope.host);
      const resource = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === sessionId);
      // An agent its host's sidebar does not list yet (just created here or by another agent, its create event not seen
      // on this feed): re-read it now, else its header, avatar and name wait for an unrelated event on that host.
      if (!resource && sidebar) void refreshHostSidebar(scope.host);
      const terminalSchema = boot.schema ?? (resource?.runtime.runtimeGeneration === boot.cutexState.runtime.runtimeGeneration ? resource?.native?.schema : null);
      timeline.fullTextItemTerminal = fullTextItemTerminalOf(terminalSchema);
      timeline.fullTextItemTerminalGeneration = boot.cutexState.runtime.runtimeGeneration;
      const agent = hostKey(scope.host, sessionId);
      timeline.settings = seedThreadSettings(resource?.runtime.threadSettings as ThreadSettingsView | null | undefined, lastCollabMode.get(agent));
      const seededMode = collaborationModeOf(timeline.settings);
      if (seededMode) lastCollabMode.set(agent, seededMode);
      // What this desktop saw live is at least as new; cutex recovers the rest from the rollout.
      if (!seedContextUsage(timeline, lastContext.get(agent)))
        seedContextUsage(timeline, contextUsageFromLatest(boot.cutexState.latestTokenUsage ?? history?.cutexState?.latestTokenUsage));
      seedKeptPlan(scope.host, sessionId, timeline, previous, boot.cutexState.latestPlan ?? history?.cutexState?.latestPlan, !!older?.cursor);
      // This run's handled-interaction rows go back into the rebuilt timeline (in-memory only:
      // cutex keeps no handled server requests — lib/interactionLog).
      seedInteractions(timeline, recordsOf(viewKey(scope.host, sessionId)));
      // Its sub-agents' statuses heard on an earlier feed may be stale (lib/subagents forgetSubAgents):
      // this timeline and one settle read per active child decide again (lib/background useSettleSubAgents).
      const forgotten = forgetSubAgents(get().subAgentLive, get().subAgentLiveGen, subAgentsOf(timeline).keys());
      if (forgotten) set({ subAgentLive: forgotten.live, subAgentLiveGen: forgotten.seenAt });
      forgetClaudeTaskApprovals(scope.host, subAgentsOf(timeline).keys());
      patchSession(sessionId, (v) => ({
        loading: false,
        error: null,
        resyncing: false,
        runtimeGeneration: boot.cutexState.runtime.runtimeGeneration,
        ownerInputCheckpoint: boot.checkpoint,
        timeline,
        queue: [...boot.cutexState.userInputQueue].sort((a, b) => a.position - b.position),
        queuePause: boot.cutexState.userInputQueuePause ?? null,
        asksPaused: boot.cutexState.asksPaused ?? null,
        version: v.version + 1,
        historySource: boot.native ? "live" : history ? "offline" : "live",
        startError: null,
        startErrorQueueIds: undefined,
        older,
        mediaRefs: boot.mediaRefs ?? history?.mediaRefs ?? 0,
      }), scope.host);
      if (!scope.current()) return;
      // A bounded read of an offline agent has no turn window (cutex sends the unresolved messages only):
      // the stored history's turns read theirs like a paged-in page.
      if (!boot.native && history && timeline.turns.length) void loadLinkedBusMessages(sessionId, scope.host, timeline, timeline.turns);
      // Saved answered questions / approvals of the shown 回合 (session-interaction-history-v1), in the background.
      if (timeline.turns.length) void hydrateInteractions(sessionId, scope.host, timeline, timeline.turns.map((t) => t.id));
      applyPendingReviewer(sessionId, agent, boot.native ? timeline : null, daemon);
      if (!ledgerOn(scope.host)) {
      settleOutbox(sessionId, bootTick, scope.host);
      // Steers sent before the owner left this agent: their userMessage may have landed while its
      // feed was closed (only the open agent is subscribed), and no live event will settle them then.
      // The re-read history does: recorded → gone from 接下来; their turn ended without them → re-checked.
      const steers = steersOf(sessionId, scope.host);
      if ((boot.native || history) && steers?.length) settleSteers(sessionId, scope.host, settlePendingSteers(steers, timeline, steerOptions(sessionId, scope.host)), steers);
      const interruptedChecks = (steersOf(sessionId, scope.host) ?? []).filter(p => p.state === "checking" && !steerChecks.has(steerCheckKey(scope.host, sessionId, p.id)));
      if (interruptedChecks.length) void verifyLostSteers(sessionId, scope.host, interruptedChecks);
      }
      // admission-order: the bootstrap has the owner queue only; the merged order comes from queue/list.
      if (featuresOn(scope.host).has(ADMISSION_ORDER_FEATURE)) refreshQueue(sessionId, scope.host);
      // Agent messages v2: pending incoming messages (待读留言) + the status of its sent ones (the
      // agent-messages store follows the focus host and the open agent's host).
      // A bounded re-open: the older turns kept from the cached view (keepPagedTurns) and cached unresolved messages of
      // this agent the new snapshot left out (it lists every unresolved one, so they moved on — maybe by an event this
      // desktop missed) are read again from bus-messages, after this seed (its fence orders them), without blocking.
      const staleIds = boundedBusViews.has(viewKey(scope.host, sessionId)) ? omittedUnresolved(sessionId, boot.cutexState.agentBusMessages, boot.cutexState.agentBusSentMessages) : [];
      useAgentMessages.getState().seed(sessionId, boot.cutexState.agentBusMessages, boot.cutexState.agentBusSentMessages);
      const keptTurns = boot.native ? timeline.turns.slice(0, timeline.turns.length - freshTurns) : [];
      if (keptTurns.length || staleIds.length) void loadLinkedBusMessages(sessionId, scope.host, timeline, keptTurns, staleIds);
      // owner-notify: the agent's recent agent → owner messages (timeline cards).
      seedOwnerNotes(boot.cutexState.ownerNotifications, scope.host);
      if (!scope.current()) return;
      const held = (ledgerOn(host) ? [] : outboxOf(sessionId, host) ?? []).filter(entry => entry.state === "held" && entry.admissionCheckpoint?.streamId === boot.checkpoint.streamId);
      const earliest = held.reduce<OutboxEntry | undefined>((first, entry) => !first || entry.admissionCheckpoint!.sequence < first.admissionCheckpoint!.sequence ? entry : first, undefined);
      await daemon.subscribe(sessionId, { streamId: boot.checkpoint.streamId, after: boot.checkpoint.cursor,
        ...(earliest ? { ownerAdmissionReplay: { after: earliest.admissionCheckpoint!.cursor, throughSequence: boot.checkpoint.sequence, ids: held.map(entry => entry.id) } } : {}) });
      if (!scope.current()) return;
      if (ledgerOn(host)) {
        const step = inputLedgerReconnected(ledgerSession(sessionId, host));
        applyLedger(sessionId, host, step);
      }
      // Goal is not part of thread/read; seed it once, then thread/goal/* events keep it fresh.
      if (boot.native && timeline.threadId && !lacks(agentFeaturesOf(resource), "goals")) {
        const threadId = timeline.threadId;
        daemon.threadGoal(sessionId, threadId).then(
          (goal) => {
            if (!scope.current()) return;
            const view = viewOn(sessionId, scope.host);
            if (!view || view.timeline.threadId !== threadId) return;
            view.timeline.goal = goal;
            patchSession(sessionId, (v) => ({ version: v.version + 1 }), scope.host);
          },
          () => {}, // goals feature off / older runtime: no goal chip
        );
      }
    } catch (error) {
      if (!scope.current()) return;
      patchSession(sessionId, { loading: false, error: error instanceof Error ? error.message : String(error) }, scope.host);
    }
  };

  /**
   * The app now shows another host, or the shown host's connection was replaced (main dropped that
   * connection's session feeds / watches / terminals): forget everything the shown host's views held.
   * Desktop-local prefs (pins, theme, UI prefs) stay; Settings stays open so the user sees the new
   * host's connection page. What the app follows of every connected host — host feed caches, turn
   * triggers, owner notes, the slices of hosts outside the scope — is per host (resetHost).
   */
  const resetForHostSwitch = () => {
    const heldOutbox = Object.fromEntries(Object.entries(get().outbox)
      .map(([key, entries]) => [key, entries.filter(entry => entry.state === "held")] as const)
      .filter(([, entries]) => entries.length));
    hostEpoch++;
    pendingChatRun = null;
    for (const timer of queueTimers.values()) clearTimeout(timer);
    queueTimers.clear();
    for (const timer of steerTimers.values()) clearTimeout(timer);
    steerTimers.clear();
    steerChecks.clear();
    lastCollabMode.clear(); // seen on the shown host's session streams only
    resendTurns.clear();
    sendChains.clear();
    sidebarRefresh?.cancel();
    lastProjectKey = null;
    pendingActivity = null;
    fireHostSwitch();
    useDelegations.getState().reset();
    useJobs.getState().reset();
    useAgentMessages.getState().reset();
    dropBusHydration();
    sessionHosts.clear();
    viewRefs.clear();
    const view = get().view;
    resetClaudeTaskApprovals();
    // The recent conversations stay cached, marked stale (重新同步, cards read-only) until a fresh read replaces each
    // (owner 2026-12-05): a host whose connection was replaced or the focus moving no longer empties them. A host removed
    // or now another identity / address (identityDrops) loses its own; views still loading go (their read was the old one).
    const { kept, dropped } = keptStale(get().sessions, [...recentViews, ...Object.keys(get().views)], (key) => !identityDrops.has(viewKeyParts(key).hostId));
    boundedAdd(hostResetViews, dropped);
    recentViews = recentViews.filter((key) => key in kept);
    set(() => ({
      pinned: loadPinned(),
      sidebar: null,
      selectedId: null,
      selectedHost: null,
      sessions: kept,
      views: {},
      activity: {},
      // Any open page closes; the Settings Shelf stays open on the same tab (lib/settingsShelf, below).
      view: view.kind === "page" && view.page !== SETTINGS_PAGE ? { kind: "conversation" } : view,
      // Kept per (host, agent) (lib/pendingSteerStore): the new host's agents settle theirs on load.
      pendingSteers: loadPendingSteers(),
      outbox: mergeOrphans(heldOutbox, takeOrphanedSends(get().hosts?.active ?? "local")),
      queueHidden: {},
      backgroundItems: {},
      collabModes: {},
      uiSignal: null,
      notice: null,
      settingsFocus: null,
      models: {}, modelsReady: {},
      quotas: {},
      queueHandoff: {},
      creatingChat: false,
      pendingChat: null,
      subTimelines: {},
      subAgentLive: {},
      subAgentLiveGen: {},
      features: new Set(),
      featuresKnown: false,
      services: null,
      approvals: null,
      hostWaiting: {},
    }));
    pruneLedgers();
    resetSettingsSubPage();
    retainSessions(Object.keys(kept));
  };

  /** A host's connection was replaced or closed, or the host removed: what the app followed of it goes. */
  const resetHost = (hostId: string) => {
    dropBusHydration(hostId);
    resetBackgroundWork(hostId);
    capabilityReads.delete(hostId);
    clearTimeout(capabilityTimers.get(hostId));
    capabilityTimers.delete(hostId);
    turnTriggers.delete(hostId);
    waitingByHost.delete(hostId);
    if (hostId === focusHost() && Object.keys(get().hostWaiting).length) set({ hostWaiting: {} });
    dropHostEntries(lastContext, hostId);
    dropHostEntries(lastCollabMode, hostId);
    forgetFreshPlans(hostId);
    backgroundRefresh.get(hostId)?.cancel();
    backgroundRefresh.delete(hostId);
    if (get().byHost[hostId]) set((state) => ({ byHost: withoutKey(state.byHost, hostId) }));
    forgetHostViews(hostId);
    fireHostReset(hostId);
  };

  /**
   * Views of agents of a host that is not the focus (multi-host P1) end with that host's connection or
   * when it leaves the scope: the selection is cleared (like a host switch) and its cached timelines go.
   * `unsubscribe`: the host stays connected, so its session feed is closed (after the host notification).
   */
  const forgetHostViews = (hostId: string, unsubscribe = false) => {
    if (hostId === focusHost()) return;
    const keys = Object.keys(get().sessions).filter((key) => isViewOf(key, hostId));
    const live = Object.keys(get().views).filter((key) => isViewOf(key, hostId));
    if (!keys.length && !live.length) return;
    const selected = get().selectedHost === hostId ? get().selectedId : null;
    // Live agents of that host go too (their panes retain them again when it is back).
    for (const key of live) viewRefs.delete(key);
    for (const [id, h] of [...sessionHosts]) if (h === hostId) sessionHosts.delete(id);
    // Its loaded views stay cached, stale until re-read (owner 2026-12-05), unless the host is gone or another identity.
    const { kept, dropped } = keptStale(get().sessions, keys, () => !identityDrops.has(hostId));
    boundedAdd(hostResetViews, dropped);
    recentViews = recentViews.filter((key) => !isViewOf(key, hostId) || key in kept);
    const side = live.map((key) => viewKeyParts(key).sessionId);
    if (unsubscribe) for (const id of new Set([...(selected ? [selected] : []), ...side])) afterHostsDelivered(() => void apiFor(hostId).unsubscribe(id).catch(() => {}));
    set((state) => ({
      sessions: { ...withoutKeys(state.sessions, keys), ...kept },
      views: withoutKeys(state.views, live),
      ...(selected ? { selectedId: null, selectedHost: null } : {}),
    }));
    pruneLedgers();
    retainSessions(Object.keys(get().sessions));
  };

  /** The shown host leaves the scope but stays connected: its summary becomes a slice (counts, notifications). */
  const stashFocus = (hostId: string, epoch: string) => {
    const s = get();
    const waiting = waitingRecord(hostId);
    for (const [key, view] of Object.entries(s.sessions)) {
      if (!isViewOf(key, hostId) || !view.timeline.pending.size) continue;
      const id = viewKeyParts(key).sessionId;
      waiting[id] = [...new Set([...(waiting[id] ?? []), ...view.timeline.pending.keys()])];
    }
    set({ byHost: { ...s.byHost, [hostId]: { epoch, daemon: s.daemon, features: s.features, featuresKnown: s.featuresKnown, sidebar: s.sidebar, approvals: s.approvals, services: s.services, waiting } } });
    // Left before its capabilities arrived: load the slice (a later connect event also does).
    if (s.daemon.kind === "connected" && !s.featuresKnown) void loadSlice(hostId, epoch);
  };

  /** The shown host is now `hosts.active`: take over its slice (if it was connected outside the scope) and load it. */
  const adoptFocus = (hosts: HostsState) => {
    const id = hosts.active;
    const epoch = connEpochOf(hosts, id);
    const slice = get().byHost[id];
    if (slice) set((state) => ({ byHost: withoutKey(state.byHost, id) }));
    const kept = slice && slice.epoch === epoch ? slice : null;
    if (kept) set({ sidebar: kept.sidebar, approvals: kept.approvals, services: kept.services, activity: activityOf(kept.sidebar, {}) });
    set({ hostWaiting: waitingMethods(id) });
    const daemon = kept?.daemon ?? hosts.hosts.find((h) => h.id === id)?.conn?.daemon;
    if (!daemon) return;
    set({ daemon });
    if (!kept && !(epoch && daemon.kind === "connected")) return;
    // Taken over while connected (it was followed outside the scope): no connect event will come.
    // Its features (they start the sub-stores' loads) and the refresh wait until this host
    // notification is delivered: calls made during the delivery are refused (preload, C-011).
    afterHostsDelivered(() => {
      const now = get().hosts;
      if (now?.active !== id || connEpochOf(now, id) !== epoch) return;
      if (kept) set({ features: kept.features, featuresKnown: kept.featuresKnown });
      if (epoch && get().daemon.kind === "connected") onFocusConnected();
    });
  };

  /** The shown host is connected (again): its sidebar, capabilities, services and approvals. */
  const onFocusConnected = () => {
    void get().refreshSidebar();
    const scope = captureHost();
    const currentCapabilities = beginCapabilitiesRead(scope.host);
    api.capabilities().then((c) => {
      if (!scope.current() || !currentCapabilities()) return;
      noteHostAccess(focusHost(), c);
      void showCached(scope.host, c, scope.current);
      set({ features: hostFeatureSet(c), featuresKnown: true });
      // users: services and host approvals are owner-only (a non-owner connection gets 403).
      if (!userAccessOf(c).isOwner) return;
      void get().refreshServices();
      void get().refreshApprovals();
    }, () => {});
  };

  // ---------- connected hosts outside the scope (HostSlice) ----------

  /**
   * After the hostsState notification being handled: preload refuses daemon calls made while it
   * delivers one (bindings are set once every listener ran), so a listener's calls go out after it.
   */
  const afterHostsDelivered = (fn: () => void) => queueMicrotask(fn);

  const sliceCurrent = (hostId: string, epoch: string) => get().byHost[hostId]?.epoch === epoch;
  /** Record (or clear) why `hostId`'s services list could not be read. */
  const noteServicesIssue = (hostId: string, issue: ReadIssue | null) => {
    const issues = get().servicesIssues;
    if (issue ? issues[hostId] === issue : !(hostId in issues)) return;
    const next = { ...issues };
    if (issue) next[hostId] = issue;
    else delete next[hostId];
    set({ servicesIssues: next });
  };
  const patchSlice = (hostId: string, epoch: string, patch: Partial<HostSlice> | ((slice: HostSlice) => Partial<HostSlice>)) =>
    set((state) => {
      const slice = state.byHost[hostId];
      if (!slice || slice.epoch !== epoch) return state;
      return { byHost: { ...state.byHost, [hostId]: { ...slice, ...(typeof patch === "function" ? patch(slice) : patch) } } };
    });

  /** Follow every connected host the app does not show (new connections get a slice; gone ones lose it). */
  const syncSlices = (hosts: HostsState) => {
    const wanted = new Map(hosts.hosts.filter((h) => h.id !== hosts.active && h.conn?.epoch).map((h) => [h.id, h] as const));
    for (const id of Object.keys(get().byHost)) if (!wanted.has(id) || wanted.get(id)!.conn!.epoch !== get().byHost[id]!.epoch) set((state) => ({ byHost: withoutKey(state.byHost, id) }));
    for (const [id, host] of wanted) {
      if (get().byHost[id]) continue;
      const epoch = host.conn!.epoch!;
      set((state) => ({ byHost: { ...state.byHost, [id]: { epoch, daemon: host.conn!.daemon, features: new Set(), featuresKnown: false, sidebar: null, approvals: null, services: null, waiting: waitingRecord(id) } } }));
      // The snapshot's state may be older than the connection: ask (once the notification is delivered).
      afterHostsDelivered(() => {
        if (!sliceCurrent(id, epoch)) return;
        apiFor(id).daemonState().then((daemon) => {
          if (!sliceCurrent(id, epoch)) return;
          patchSlice(id, epoch, { daemon });
          if (daemon.kind === "connected") void loadSlice(id, epoch);
        }, () => {});
      });
    }
  };

  const loadSlice = async (hostId: string, epoch: string) => {
    // Never from inside a host notification's delivery (stashFocus): those calls are refused.
    await new Promise<void>((resolve) => afterHostsDelivered(resolve));
    if (!sliceCurrent(hostId, epoch)) return;
    const daemon = apiFor(hostId);
    const currentRead = beginSidebarRead(hostId);
    const currentCapabilities = beginCapabilitiesRead(hostId);
    try {
      // Capabilities and the catalog have independent lifetimes. A sidebar that is unavailable
      // during reconnect must not discard a successful capabilities reply (or the reverse).
      const capabilities = daemon.capabilities().then(caps => {
        if (!sliceCurrent(hostId, epoch)) return null;
        const features = hostFeatureSet(caps);
        if (currentCapabilities()) {
          noteHostAccess(hostId, caps);
          patchSlice(hostId, epoch, { features, featuresKnown: true });
          void showCached(hostId, caps, () => sliceCurrent(hostId, epoch));
        }
        return features;
      }, () => null);
      const sidebar = daemon.sidebar().then(snapshot => {
        if (!sliceCurrent(hostId, epoch) || !currentRead()) return;
        patchSlice(hostId, epoch, { sidebar: shareSidebar(get().byHost[hostId]?.sidebar, preparedSidebar(backgroundWorkOn(hostId).project(snapshot), hostId)) });
        saveSidebar(hostId, snapshot);
        reconcileStartErrors(hostId, snapshot);
        reconcileStaleTurns(hostId, snapshot);
        claimHostIds(hostId, snapshotIds(snapshot));
      }, () => {});
      const [features] = await Promise.all([capabilities, sidebar]);
      if (!sliceCurrent(hostId, epoch) || !features) return;
      // users: owner notes, host approvals and services are owner-only.
      if (!isOwnerFeatures(features)) return;
      void refreshPendingOwnerNotes(hostId);
      if (features.has(APPROVALS_FEATURE)) {
        const list = await daemon.approvals("pending");
        if (sliceCurrent(hostId, epoch)) patchSlice(hostId, epoch, { approvals: list ? sortApprovals(list.filter((a) => a.state === "pending")) : null });
      }
      if (features.has("services")) {
        try {
          const services = (await daemon.services()).services;
          if (sliceCurrent(hostId, epoch)) {
            patchSlice(hostId, epoch, { services });
            noteServicesIssue(hostId, null);
          }
        } catch (error) {
          if (sliceCurrent(hostId, epoch)) noteServicesIssue(hostId, readIssue(error));
        }
      }
    } catch {
      // unreachable meanwhile: its next connect retries
    }
  };

  const refreshSliceSidebar = async (hostId: string) => {
    const epoch = get().byHost[hostId]?.epoch;
    if (!epoch) return;
    const currentRead = beginSidebarRead(hostId);
    try {
      const snapshot = await apiFor(hostId).sidebar();
      if (!sliceCurrent(hostId, epoch) || !currentRead()) return;
      patchSlice(hostId, epoch, { sidebar: shareSidebar(get().byHost[hostId]?.sidebar, preparedSidebar(backgroundWorkOn(hostId).project(snapshot), hostId)) });
      saveSidebar(hostId, snapshot);
      reconcileStartErrors(hostId, snapshot);
      reconcileStaleTurns(hostId, snapshot);
      claimHostIds(hostId, snapshotIds(snapshot));
    } catch {
      // its daemon state reports connectivity problems
    }
  };

  const onSliceDaemon = (hostId: string, epoch: string, daemon: DaemonState) => {
    if (!sliceCurrent(hostId, epoch)) return;
    patchSlice(hostId, epoch, { daemon });
    // Its host feed restarts from the live tail on reconnect: updates in the gap are unknown.
    if (daemon.kind !== "connected") { forgetFreshPlans(hostId); resetBackgroundWork(hostId); forgetShownDiagnostics(hostId, epoch); }
    else void loadSlice(hostId, epoch);
  };

  /** Agents of `hostId` waiting for the owner, from its host feed (serverRequest → resolved / turn end). */
  const trackWaiting = (hostId: string, envelope: EventEnvelope, turnEnded: boolean): boolean => {
    const native = envelope.native;
    const agent = envelope.cutexSessionId;
    const byAgent = waitingByHost.get(hostId) ?? new Map<string, Map<string, string>>();
    waitingByHost.set(hostId, byAgent);
    const before = byAgent.get(agent)?.size ?? 0;
    if (native?.kind === "serverRequest") {
      const id = (native.message as { id?: unknown }).id;
      if (typeof id === "string" || typeof id === "number") byAgent.set(agent, new Map([...(byAgent.get(agent) ?? []), [String(id), native.message.method]]));
    } else if (native?.message.method === "serverRequest/resolved") {
      const requestId = (native.message.params as { requestId?: unknown } | undefined)?.requestId;
      byAgent.get(agent)?.delete(String(requestId));
    } else if (turnEnded) byAgent.delete(agent);
    if (byAgent.get(agent)?.size === 0) byAgent.delete(agent);
    return (byAgent.get(agent)?.size ?? 0) !== before;
  };

  /** Run `then` once the scope is 所有设备 (set here; main's host notification for it resets the view first). */
  const inAllDevices = (then: () => void) => {
    const isAll = () => get().hosts?.scope.kind === "all";
    if (isAll()) return then();
    void api.setScope({ kind: "all" }).then(() => {
      if (isAll()) return then();
      const off = useApp.subscribe(() => {
        if (!isAll()) return;
        off();
        clearTimeout(timer);
        // After that notification's delivery (and its re-selection, onHosts).
        afterHostsDelivered(then);
      });
      const timer = setTimeout(off, 5000);
    }, () => {});
  };

  /**
   * An approval of `hostId` (notification click): the 审批 page merges the scope's hosts, so a host in
   * the scope opens it at once; one outside it shows 所有设备 first (multi-host RFC §10, ★ Q14), then
   * the page (once main's host notification for the new scope arrived: it resets the view).
   */
  const openApprovalsOn = (hostId: string) => {
    const open = () => get().openPage("approvals.page");
    const hosts = get().hosts;
    if (!hosts || scopeHosts(hosts).includes(hostId)) return open();
    inAllDevices(open);
  };

  /** Host notification (main HostManager): scope / focus / connections changed, or only metadata. */
  const onHosts = (hosts: HostsState) => {
    const previous = get().hosts;
    const before = previous?.active ?? "local";
    setKeyFocus(hosts.active);
    set({ hosts });
    // Unsent drafts of a removed host go with it (lib/composerDrafts).
    const configured = [...hosts.hosts.map((h) => h.id), hosts.active];
    composerDrafts.retainHosts(configured);
    for (const host of orphanedSends.keys()) if (host !== "local" && !configured.includes(host)) orphanedSends.delete(host);
    // A host whose connection was replaced or closed (or the host removed) starts over: a fresh route for
    // the same ID (or a missed ABA observed by handshake) is a new operation lifetime. Mere metadata
    // updates with the same connection keep state intact.
    const changed = new Set<string>();
    if (previous) for (const id of new Set([...previous.hosts.map((h) => h.id), ...hosts.hosts.map((h) => h.id)])) if (connEpochOf(previous, id) !== connEpochOf(hosts, id)) changed.add(id);
    const focusMoved = before !== hosts.active || changed.has(hosts.active);
    // Hosts removed or now another identity / address lose their cached views; a new epoch alone keeps them stale.
    identityDrops = new Set([...changed].filter((id) => hostIdentityChanged(previous?.hosts.find((h) => h.id === id), hosts.hosts.find((h) => h.id === id))));
    // The open agent (multi-host P1: of any host in the scope). A scope change keeps it open while its
    // host stays connected and in the scope (Q13: a scope change only filters); one that left the scope
    // is closed (its feed too: main closes only the old focus host's views).
    const selected = get().selectedId;
    const selectedHost = get().selectedHost;
    const selectionLives = !!selected && !!selectedHost && !changed.has(selectedHost) && !!connEpochOf(hosts, selectedHost);
    const selectionShown = selectionLives && scopeHosts(hosts).includes(selectedHost!);
    if (selectionLives && !selectionShown) {
      if (!focusMoved) forgetHostViews(selectedHost!, true);
      else if (selectedHost !== before) afterHostsDelivered(() => void apiFor(selectedHost!).unsubscribe(selected!).catch(() => {}));
    }
    // Leaving a host that stays connected: keep following it outside the scope.
    const beforeEpoch = connEpochOf(hosts, before);
    if (previous && focusMoved && before !== hosts.active && beforeEpoch && !changed.has(before)) stashFocus(before, beforeEpoch);
    for (const id of changed) resetHost(id);
    if (focusMoved) {
      resetForHostSwitch();
      adoptFocus(hosts);
      // The focus moved (P0 rule) but the open agent is still in the scope: open it again, now from
      // its own host (focus api or apiFor), once the host notification is delivered.
      if (selectionShown)
        afterHostsDelivered(() => {
          const s = get();
          if (s.selectedId || s.view.kind !== "conversation" || connEpochOf(s.hosts, selectedHost!) !== connEpochOf(hosts, selectedHost!)) return;
          void s.select(selected!, selectedHost!);
        });
    }
    syncSlices(hosts);
  };

  return {
    daemon: { kind: "connecting", baseUrl: "" },
    hosts: null,
    byHost: {},
    async switchHost(hostId) {
      await api.switchHost(hostId);
    },
    sidebar: null,
    selectedId: null,
    selectedHost: null,
    sessions: {},
    views: {},
    retainView(hostId, sessionId) {
      const key = viewKey(hostId, sessionId);
      const refs = viewRefs.get(key) ?? 0;
      viewRefs.set(key, refs + 1);
      if (refs === 0) openView(sessionId, hostId);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const left = (viewRefs.get(key) ?? 1) - 1;
        if (left > 0) return void viewRefs.set(key, left);
        viewRefs.delete(key);
        closeView(sessionId, hostId);
      };
    },
    setViewVisible(hostId, sessionId, visible) {
      const key = viewKey(hostId, sessionId);
      const entry = get().views[key];
      if (entry && entry.visible !== visible) set((state) => ({ views: { ...state.views, [key]: { ...entry, visible } } }));
      if (visible && (ledgerDirty.has(key) || (!get().inputs[key] && !ledgerEmpty.has(key))))
        void get().refreshInputs(sessionId, hostId).catch(error => captureDebugError(error, "renderer.inputLedger.visible"));
      pruneLedgers();
    },
    pinned: loadPinned(),
    activity: {},
    view: { kind: "conversation" },

    togglePin(sessionId, hostId) {
      if (hostId && hostId !== focusHost()) {
        const pins = pinnedOn(hostId);
        if (!pins.delete(sessionId)) pins.add(sessionId);
        storePins(writeList(storedPins(), [...pins], hostId));
        // Other hosts' pins are read from storage (pinnedOn): a new set re-renders their rows.
        set((state) => ({ pinned: new Set(state.pinned) }));
        return;
      }
      set((state) => {
        const pinned = new Set(state.pinned);
        if (!pinned.delete(sessionId)) pinned.add(sessionId);
        savePinned(pinned);
        return { pinned };
      });
    },

    sessionAction: performSessionAction,

    async reapprovePathsAndStart(sessionId, hostId) {
      const scope = captureHost(hostId);
      await apiOn(scope.host).reapproveSessionPaths(sessionId);
      if (!scope.current()) return;
      // The refusal is answered; the start that follows reports its own outcome.
      patchSession(sessionId, (v) => (v.startError && creatorPathsBlock(v.startError) ? { startError: null, startErrorQueueIds: undefined } : {}), scope.host);
      // A failed start shows on the conversation's start line (performSessionAction), not as a re-approval failure.
      await performSessionAction(sessionId, "cutex/runtime/online", { openVisibleTerminal: false }, scope.host).catch(() => {});
    },

    patchSessionResource(sessionId, hostId, given) {
      // A metadata RPC result keeps the legacy avatar and the picture in `avatarPicture` (session-avatar-pictures): one
      // avatar shape in the store (lib/sessionAvatarShape).
      const fields = withEffectiveAvatar(given);
      const patch = (sidebar: SidebarSnapshot | null): SidebarSnapshot | null => {
        if (!sidebar) return sidebar;
        const over = (list: SessionResource[]) => (list.some((r) => r.cutexSessionId === sessionId) ? list.map((r) => (r.cutexSessionId === sessionId ? { ...r, ...fields } : r)) : list);
        const active = over(sidebar.active), retired = over(sidebar.retired);
        return active === sidebar.active && retired === sidebar.retired ? sidebar : { ...sidebar, active, retired };
      };
      set((state) => {
        if (hostId === focusOf(state)) {
          const sidebar = patch(state.sidebar);
          return sidebar === state.sidebar ? state : { sidebar };
        }
        const slice = state.byHost[hostId];
        const sidebar = slice ? patch(slice.sidebar) : null;
        return !slice || sidebar === slice.sidebar ? state : { byHost: { ...state.byHost, [hostId]: { ...slice, sidebar } } };
      });
    },

    async forkSession(sessionId, afterTurnId, hostId, profile, fork) {
      const host = hostId ?? hostOf(sessionId);
      const scope = captureHost(host);
      const result = await apiOn(host).forkSession(sessionId, { afterTurnId, ...(profile ? { profile } : {}), ...(fork?.worktree ? { worktree: fork.worktree } : {}), ...(fork?.requestId ? { requestId: fork.requestId } : {}) });
      const { cutexSessionId } = result;
      // The base is not on the session resource (cutex phase 1): remember the one this window asked for.
      if (fork?.worktree) recordWorktree(host, cutexSessionId, { baseSha: fork.worktree.baseSha, branch: null });
      if (!scope.current()) return;
      await refreshHostSidebar(host);
      if (!scope.current()) return;
      await get().select(cutexSessionId, host);
      const s = sidebarOn(host)?.active.find((r) => r.cutexSessionId === cutexSessionId);
      notifyAgent(cutexSessionId, host, forkCompletionNotice(result, s?.displayName ?? cutexSessionId, translate));
    },

    async revertTo(sessionId, beforeTurnId, options) {
      const { hostId, ...rest } = options ?? {};
      await revertAndReload(sessionId, hostId ?? hostOf(sessionId), beforeTurnId, undefined, rest);
    },
    dismissPlan(sessionId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const view = viewOn(sessionId, host);
      const plan = dismissedPlan(view?.timeline.plan);
      if (!view || !plan || plan === view.timeline.plan) return;
      view.timeline.plan = plan;
      setCachedPlan(host, sessionId, plan);
      patchSession(sessionId, (v) => ({ version: v.version + 1 }), host);
    },
    restorePlan(sessionId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const view = viewOn(sessionId, host);
      const plan = restoredPlan(view?.timeline.plan);
      if (!view || !plan || plan === view.timeline.plan) return;
      view.timeline.plan = plan;
      setCachedPlan(host, sessionId, plan);
      patchSession(sessionId, (v) => ({ version: v.version + 1 }), host);
    },

    async continueBusHydration(sessionId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const view = viewOn(sessionId, host);
      if (!view || !busHydrationRest.get(viewKey(host, sessionId))?.length) return;
      await loadLinkedBusMessages(sessionId, host, view.timeline, null);
    },

    async loadOlder(sessionId, opts) {
      const host = opts?.hostId ?? hostOf(sessionId);
      const view = viewOn(sessionId, host);
      const cursor = view?.older?.cursor;
      if (!view || !cursor || view.older?.loading) return;
      const timeline = view.timeline;
      // A reload (resync, revert, runtime online) replaces the timeline: drop a page that arrives late.
      const current = () => viewOn(sessionId, host)?.timeline === timeline;
      patchSession(sessionId, (v) => ({ older: v.older && { ...v.older, loading: true, error: null } }), host);
      try {
        const page = opts?.read ? await opts.read(cursor) : await apiOn(host).history(sessionId, cursor, opts?.limit ?? historyPageSize(getUiPrefs().timelineTurns) ?? MAX_PAGE_TURNS);
        if (!current()) return;
        if (!page) return patchSession(sessionId, (v) => ({ older: v.older && { ...v.older, loading: false, cursor: null } }), host);
        const added = prependHistory(timeline, page.native.result);
        patchSession(sessionId, (v) => ({ version: v.version + 1, mediaRefs: (v.mediaRefs ?? 0) + (page.mediaRefs ?? 0), older: olderAfterPage(v.older, page.page, added, cursor) }), host);
        if (added && !opts?.read) void loadLinkedBusMessages(sessionId, host, timeline, timeline.turns.slice(0, added));
        if (added && !opts?.read) void hydrateInteractions(sessionId, host, timeline, timeline.turns.slice(0, added).map((t) => t.id));
      } catch (e) {
        if (current()) patchSession(sessionId, (v) => ({ older: v.older && { ...v.older, loading: false, error: e instanceof Error ? e.message : String(e) } }), host);
      }
    },

    async completeTimeline(sessionId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const view = viewOn(sessionId, host);
      if (!view) return null;
      const full = cloneTimeline(view.timeline);
      let cursor = view.older?.cursor ?? null;
      for (let pages = 0; cursor && pages < 1000; pages++) {
        const page = await apiOn(host).history(sessionId, cursor, MAX_PAGE_TURNS);
        if (!page) break;
        prependHistory(full, page.native.result);
        cursor = olderAfterPage(null, page.page, 0, cursor).cursor;
      }
      return full;
    },

    async deleteSession(sessionId, expectedRevision, hostId) {
      const scope = hostId ? captureHost(hostId) : captureSession(sessionId);
      const resource = resourceOf(sessionId, scope.host);
      // An agent the desktop doesn't list (hidden / temporary, e.g. one blocking a profile delete):
      // cutex resolves it by id and applies the delete to its current revision.
      const revision = expectedRevision ?? resource?.revision;
      const key = hostBusyActionKey(scope.host,sessionId,"delete");
      return runHostBusyAction({key,hostId:scope.host,sessionId,name:resource?.displayName ?? sessionId,kind:"delete",current:scope.current,
        onError:error => notifyAgent(sessionId,scope.host,error instanceof Error ? error.message : String(error),"error"),
        onRetryResult:result => {if (!result.ok) notifyAgent(sessionId,scope.host,result.error.message,"error");}},async()=>{
      const result = await apiOn(scope.host).deleteSession(sessionId, revision);
      if (!result.ok || !scope.current()) return result;
      if (isSelected(sessionId, scope.host)) {
        void apiOn(scope.host).unsubscribe(sessionId);
        set({ selectedId: null, selectedHost: null });
      }
      await refreshHostSidebar(scope.host);
      // Its device-local picture goes with it, unless another agent still wears it (lib/agentPicture).
      forgetAgentPicture(resource?.avatar, (value) => pictureInUse(get(), value, sessionId));
      return result;
      });
    },

    features: new Set(),
    featuresKnown: false,
    approvals: null,
    hostWaiting: {},
    async refreshApprovals() {
      if (!get().features.has(APPROVALS_FEATURE)) return set({ approvals: null });
      try {
        const list = await api.approvals("pending");
        set({ approvals: list ? sortApprovals(list.filter((a) => a.state === "pending")) : null });
      } catch {
        // keep the last list
      }
    },
    async refreshApprovalsOn(hostId) {
      if (hostId === focusHost()) return get().refreshApprovals();
      const slice = get().byHost[hostId];
      if (!slice?.features.has(APPROVALS_FEATURE)) return;
      try {
        const list = await apiFor(hostId).approvals("pending");
        patchSlice(hostId, slice.epoch, { approvals: list ? sortApprovals(list.filter((a) => a.state === "pending")) : null });
      } catch {
        // keep the last list
      }
    },
    async decideApproval(approvalId, decision, note, origin, projectCreation) {
      const result = await api.decideApproval(approvalId, decision, note, origin, projectCreation);
      if (result.ok) noteApprovalState(result.approval);
      // Decided here, or already decided / gone elsewhere: either way not pending any more.
      if (result.ok || result.error.code === "approval_not_pending" || result.error.code === "approval_not_found") set({ approvals: withoutApproval(get().approvals, approvalId) });
      return result;
    },
    services: null,
    servicesIssues: {},
    ensureArchived(hostId) {
      const s = get();
      const hosts = hostId ? [hostId] : [focusHost(), ...Object.keys(s.byHost)];
      return Promise.all(hosts.map((host) => {
        if (!sidebarOn(host)?.archivedPending) return undefined;
        const asked = archivedAsked.get(host);
        if (asked) return asked;
        const done = (async () => {
          await apiOn(host).sidebarLoadArchived().catch(() => undefined);
          await new Promise<void>((resolve) => {
            const finish = () => { clearTimeout(timer); off(); resolve(); };
            const timer = setTimeout(finish, 20_000);
            const off = useApp.subscribe((now) => { if (!sidebarOf(now, host)?.archivedPending) finish(); });
            if (!sidebarOn(host)?.archivedPending) finish();
          });
        })().finally(() => archivedAsked.delete(host));
        archivedAsked.set(host, done);
        return done;
      })).then(() => undefined);
    },

    async refreshServices(hostId) {
      const focus = focusHost();
      const host = hostId ?? focus;
      // Keep the last list on failure; say why (the page stayed on 「…」 when the first read failed).
      // The list and the issue are written only while the connection that was read is still current: a reply of a
      // replaced connection must neither clear nor overwrite the current one's issue (and its retry).
      if (host === focus) {
        if (!get().features.has("services")) return;
        const { current } = captureHost(host);
        try {
          const services = (await api.services()).services;
          if (!current()) return;
          set({ services });
          noteServicesIssue(host, null);
        } catch (error) {
          if (current()) noteServicesIssue(host, readIssue(error));
        }
        return;
      }
      const slice = get().byHost[host];
      if (!slice || !slice.features.has("services")) return;
      const epoch = slice.epoch;
      try {
        const services = (await apiFor(host).services()).services;
        if (!sliceCurrent(host, epoch)) return;
        patchSlice(host, epoch, { services });
        noteServicesIssue(host, null);
      } catch (error) {
        if (sliceCurrent(host, epoch)) noteServicesIssue(host, readIssue(error));
      }
    },
    async editAndResend(sessionId, turnId, text, hostId, extra) {
      const host = hostId ?? hostOf(sessionId);
      // Its images and skills come back too, as 放回输入框 does (lib/queuePause composerAttachments).
      await revertAndReload(sessionId, host, turnId, () => insertComposerDraft(host, sessionId, text, "replace", extra));
    },

    subTimelines: {},
    setSubTimeline(threadId, timeline) {
      set((state) => ({ subTimelines: { ...state.subTimelines, [threadId]: { timeline, version: (state.subTimelines[threadId]?.version ?? 0) + 1 } } }));
    },
    subAgentLive: {},
    subAgentLiveGen: {},
    setSubAgentStatus(threadId, status, generation = 0) {
      const { subAgentLive, subAgentLiveGen } = get();
      const seen = subAgentLiveGen[threadId] ?? 0;
      // A read answered for an older runtime than the status we already have says nothing new.
      if (generation > 0 && generation < seen) return;
      const genChanged = generation > 0 && generation !== seen;
      if (subAgentLive[threadId] === status && !genChanged) return;
      set((state) => ({
        subAgentLive: state.subAgentLive[threadId] === status ? state.subAgentLive : { ...state.subAgentLive, [threadId]: status },
        ...(genChanged ? { subAgentLiveGen: { ...state.subAgentLiveGen, [threadId]: generation } } : {}),
      }));
    },
    insertIntoComposer(sessionId, text, mode = "replace", extra, hostId) {
      insertComposerDraft(hostId ?? hostOf(sessionId), sessionId, text, mode, extra);
    },

    openSettings(tabAsked = "general", focusAsked) {
      // A page that became a card of another page (功能 Profile → a card of Profile): its old links still land.
      const { tab, focus } = movedSettingsRoute(tabAsked, focusAsked);
      const sub = focus?.sub ? { sub: focus.sub } : tab !== "profiles" ? {} : focus?.create ? { create: "1", ...(focus.simple ? { simple: "1" } : {}) } : focus?.profile ? { profile: focus.profile } : {};
      // The Settings Shelf (lib/settingsShelf) beside the conversation; the view stays. Another page than
      // the one a live edit (在主界面调整) belongs to: the owner moved on, the edit ends where it is.
      const editing = get().customize;
      set({ settingsFocus: focus ?? null, ...(editing && editing.page !== tab ? { customize: null } : {}) });
      openSettingsShelf({ tab, ...sub });
    },

    settingsFocus: null,
    customize: null,
    openCustomize(region, page) {
      if (get().customize?.region === region) return get().closeCustomize();
      // The edit happens in the real UI: back to it (the conversation), the region shown. Finishing does
      // not hide the region again (lead 2026-10-18).
      if (get().view.kind !== "conversation") set({ view: { kind: "conversation" } });
      if (region === "sidebar" && !getUiPrefs().sidebarOpen) setUiPref("sidebarOpen", true);
      const shelf = useSettingsShelf.getState();
      // Switching from one region to another keeps the first edit's way back.
      const back = get().customize?.back ?? { open: shelf.open, maximized: shelf.maximized, params: shelf.params };
      set({ customize: { region, ...(page ? { page } : {}), back } });
      if (page && (!shelf.open || shelf.params.tab !== page)) openSettingsShelf({ tab: page });
      // Maximised Settings would cover the region: beside it while editing.
      setSettingsShelfMaximized(false);
    },
    closeCustomize() {
      const editing = get().customize;
      if (!editing) return;
      set({ customize: null });
      // Finishing returns: the Settings Shelf as it was (closed again when the edit opened it).
      if (!editing.back.open) return closeSettingsShelf();
      if (useSettingsShelf.getState().params.tab !== editing.back.params.tab) openSettingsShelf(editing.back.params);
      if (editing.back.maximized) setSettingsShelfMaximized(true);
    },
    uiSignal: null,
    signal(target, arg, agent) {
      set({ uiSignal: { target, nonce: Date.now() + Math.random(), arg, ...(agent ? { agent: viewKey(agent.hostId, agent.sessionId) } : {}) } });
    },
    notice: null,
    notify(text, tone = "info", agent) {
      if (tone === "error") captureDebugError(text, "renderer.toast");
      const to = agent ? { agent: viewKey(agent.hostId, agent.sessionId) } : {};
      // "Not available for this agent" (a Claude agent without that Codex feature) is information.
      const feature = parseUnsupported(text);
      if (feature !== null) return set({ notice: { text: unsupportedNotice(feature), tone: "info", nonce: Date.now() + Math.random(), ...to } });
      set({ notice: { text, tone, nonce: Date.now() + Math.random(), ...to } });
    },

    // Pending inserts survive a restart (lib/pendingSteerStore); each agent's load settles them.
    pendingSteers: loadPendingSteers(),
    inputs: {},
    ledgerOutbox: restoredLedgerOutbox,
    ledgerOwnerDrafts: restoredLedgerDrafts,
    inputDisposals: {},
    async retryLedgerOutbox(sessionId, inputId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      if (!ledgerOn(host)) return;
      const key = viewKey(host, sessionId);
      const entry = get().ledgerOutbox[key]?.find(item => item.inputId === inputId && item.phase === "unconfirmed");
      if (!entry) return;
      // Explicit owner retry still first reads by id. Existing records use cutex's revision-fenced action.
      await getLedgerInput(sessionId, host, inputId);
      if (ledgerSession(sessionId, host).records.has(inputId)) return get().retryInput(sessionId, inputId, host);
      const retry: LedgerOwnerOutbox = { ...entry, phase: "sending", error: undefined, predictedSurface: predictedOwnerSurface({ strategy: entry.strategy }, ledgerSession(sessionId, host).delivery, featuresOn(host).has(OWNER_IDLE_BUSY_TIMELINE_FEATURE)) };
      set(state => ({ ledgerOutbox: { ...state.ledgerOutbox, [key]: (state.ledgerOutbox[key] ?? []).map(item => item.inputId === inputId ? retry : item) } }));
      await sendLedgerOwner(retry);
      return undefined;
    },
    discardLedgerOutbox(sessionId, inputId, hostId) {
      const host = hostId ?? hostOf(sessionId), key = viewKey(host, sessionId);
      if (!addTombstone(tombstoneKey(host, sessionId, inputId, LOCAL_SEND_WHAT))) return false;
      acknowledgeLedgerOutbox(host, sessionId, inputId);
      set(state => ({ ledgerOutbox: { ...state.ledgerOutbox, [key]: (state.ledgerOutbox[key] ?? []).filter(item => item.inputId !== inputId) } }));
      return true;
    },
    async refreshInputs(sessionId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      if (!ledgerOn(host)) return;
      const session = ledgerSession(sessionId, host);
      const key = viewKey(host, sessionId);
      const dirty = ledgerDirty.delete(key);
      try {
        await readLedger(sessionId, host, { method: "cutex/input/list", params: session.epoch && !dirty ? { sinceRevision: session.rev } : {}, generation: session.generation, reason: "reconnect" });
      } catch (error) { if (dirty && get().inputs[key]) ledgerDirty.add(key); throw error; }
    },
    watchInputs(sessionIds, host) {
      if (!ledgerOn(host) || sessionIds.length === 0) return () => {};
      const ids = [...new Set(sessionIds)];
      // Pins first (cheap: events for these sessions apply from now on); the reads go through the shared bounded queue.
      const releases = ids.map(id => pinLedger(id, host));
      let released = false;
      for (const id of ids) {
        // Already read and live because it is shown: nothing to fetch.
        if (ledgerVisible(id, host) && get().inputs[viewKey(host, id)]?.delivery) continue;
        watchQueue.push({ id, host, dropped: () => released });
      }
      pumpWatchReads();
      return () => {
        if (released) return;
        released = true;
        // Reads not started yet are dropped; one already running finishes (its answer is still current data).
        for (let i = watchQueue.length - 1; i >= 0; i--) if (watchQueue[i]!.dropped()) watchQueue.splice(i, 1);
        for (const release of releases) release();
      };
    },
    async interruptSendInput(sessionId, inputId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const session = ledgerSession(sessionId, host);
      const record = session.records.get(inputId);
      const refused = guardInput(sessionId, host, inputId, record, "interruptSend");
      if (refused) return refused;
      if (record!.kind !== "owner") return { ok: false, reason: "notOffered" };
      // interrupt-send-many-v1: the interrupt would drop every unread 插话 of the turn, so they all go, in send order
      // (one interrupt, each under its own id). One input alone keeps the singleton form (an older pin takes it).
      if (sendsManyAtOnce(featuresOn(host))) {
        const list = interruptSelection(session.records.values(), session.delivery, inputId);
        // Over the host's limit: one interrupt would drop the ones left out, so nothing is sent at all.
        if (list.length > INTERRUPT_SEND_MAX) throw new TooManyToInterrupt(translate("interruptSend.tooMany", { max: INTERRUPT_SEND_MAX }), INTERRUPT_SEND_MAX);
        if (list.length > 1) return interruptSendMany(sessionId, host, list);
      }
      // Held / waiting inputs need not have a carrying turn yet. The expected active turn and
      // generation belong to SessionDelivery, exactly as required by the frozen daemon CAS.
      const expectedTurnId = session.delivery?.turn?.turnId;
      const expectedRuntimeGeneration = session.delivery?.runtimeGeneration;
      if (!expectedTurnId || expectedRuntimeGeneration == null) throw new Error(translate("queue.insert.unknown"));
      const key = JSON.stringify([host, sessionId, inputId, session.generation, record!.rev, expectedTurnId, expectedRuntimeGeneration]);
      const pending = ledgerInterrupts.get(key);
      if (pending) { await pending; return { ok: true }; }
      const current = captureHostAction(host);
      const release = pinLedger(sessionId, host);
      const run = (async () => {
        try {
          await apiOn(host).inputInterruptSend(sessionId, { inputId, expectedRev: record!.rev, expectedTurnId, expectedRuntimeGeneration });
        } catch (error) {
          // A lost response never permits another interrupt or a copied/new input.
          if (current()) await getLedgerInput(sessionId, host, inputId).catch(() => {});
          throw error;
        }
        if (current()) await getLedgerInput(sessionId, host, inputId);
      })().finally(() => { if (ledgerInterrupts.get(key) === run) ledgerInterrupts.delete(key); release(); });
      ledgerInterrupts.set(key, run);
      await run;
      return { ok: true };
    },
    async holdInput(sessionId, inputId, held, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const session = ledgerSession(sessionId, host);
      const current = captureHostAction(host);
      const record = session.records.get(inputId);
      if (!usesOwnerCarries([...featuresOn(host)])) return { ok: false, reason: "featureOff" };
      const refused = guardInput(sessionId, host, inputId, record, held ? "hold" : "releaseHold");
      if (refused) return refused;
      if (record!.surface !== "nextUp" || record!.kind === "owner" || record!.kind === "delegationRequest") return { ok: false, reason: "notOffered" };
      const release = pinLedger(sessionId, host);
      try {
        const result = await apiOn(host).inputHold(sessionId, { inputId, expectedRev: record!.rev, held });
        if (current() && ledgerSession(sessionId, host).generation === session.generation) mergeLedgerSnapshot(sessionId, host, {
          ledgerEpoch: result.ledgerEpoch, stateRevision: result.stateRevision, records: [result.record],
          coverage: { kind: "partial" }, generation: session.generation,
        });
      } finally { try { if (current()) await getLedgerInput(sessionId, host, inputId); } finally { release(); } }
      return { ok: true };
    },
    async skipWaitInput(sessionId, inputId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const session = ledgerSession(sessionId, host);
      const current = captureHostAction(host);
      const record = session.records.get(inputId);
      if (!ledgerOn(host) || !featuresOn(host).has(INPUT_SKIP_WAIT_FEATURE)) return { ok: false, reason: "featureOff" };
      if (!record || record.surface === "none") return { ok: false, reason: "gone" };
      if (record.kind === "owner" || record.state !== "waiting") return { ok: false, reason: "notOffered" };
      const release = pinLedger(sessionId, host);
      try {
        const result = await apiOn(host).inputSkipWait(sessionId, { inputId, expectedRev: record.rev });
        if (current() && ledgerSession(sessionId, host).generation === session.generation) mergeLedgerSnapshot(sessionId, host, {
          ledgerEpoch: result.ledgerEpoch, stateRevision: result.stateRevision, records: [result.record],
          coverage: { kind: "partial" }, generation: session.generation,
        });
      } finally { try { if (current()) await getLedgerInput(sessionId, host, inputId); } finally { release(); } }
      return { ok: true };
    },
    async retryInput(sessionId, inputId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const record = ledgerSession(sessionId, host).records.get(inputId);
      const refusedGuard = guardInput(sessionId, host, inputId, record, "retry");
      if (refusedGuard) return refusedGuard;
      const release = pinLedger(sessionId, host);
      let result: unknown;
      try { result = await apiOn(host).inputRetry(sessionId, inputId, record!.rev); }
      finally { try { await getLedgerInput(sessionId, host, inputId); } finally { release(); } }
      // The call succeeds while the resend itself was refused: the owner must hear it.
      const refused = retryRefusal(result);
      if (refused) get().notify(refused.onlyDismiss ? translate("inputLedger.retryNothingSentOnlyDismiss") : refused.offline ? translate("inputLedger.retryNothingSentOffline") : refused.nothingSent ? translate("inputLedger.retryNothingSent")
        // Not retryable (owner 2026-12-10): the real reason and 放弃后重新发送, with the host's code.
        : refused.code === "attachment_message_conflict" ? translate("inputLedger.retryAttachmentConflict", { code: refused.code })
        : refused.notRetryable ? translate("inputLedger.retryNotRetryable", { code: refused.code })
        : withCode(translate, translate("inputLedger.retryFailed"), refused.code), "error", { hostId: host, sessionId });
      if (refused && !refused.onlyDismiss && !refused.offline && !refused.nothingSent) bridge.shell?.logError({ kind: "reported", message: `input retry refused (${inputId}): ${refused.code}` });
      return refused ? { ok: false, reason: "refused" } : { ok: true };
    },
    async dismissInput(sessionId, inputId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      if (ledgerOn(host) && disposalOn(host)) return disposeInput(sessionId, host, inputId);
      const record = ledgerSession(sessionId, host).records.get(inputId);
      const refused = guardInput(sessionId, host, inputId, record, "dismiss");
      if (refused) return refused;
      const release = pinLedger(sessionId, host);
      try {
        const result = await apiOn(host).inputDismiss(sessionId, inputId, record!.rev);
        const failed = result.failed?.find(item => item.inputId === inputId);
        if (failed) throw new Error(`${failed.code}: ${failed.message}`);
      }
      finally { try { await getLedgerInput(sessionId, host, inputId); } finally { release(); } }
      return { ok: true };
    },
    hydrateQueue(sessionId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      if (ledgerOn(host)) refreshQueue(sessionId, host);
    },
    async releaseInputLease(sessionId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const lease = ledgerSession(sessionId, host).delivery?.lease;
      if (!ledgerOn(host) || !lease || lease.reconcile.state !== "stale") return;
      const release = pinLedger(sessionId, host);
      try { await apiOn(host).inputLeaseRelease(sessionId, lease); }
      finally { try { await get().refreshInputs(sessionId, host); } finally { release(); } }
    },
    outbox: {},
    queueHidden: {},
    retrySend(sessionId, id, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const entry = outboxOf(sessionId, host)?.find((e) => e.id === id && e.state === "failed");
      if (!entry) return;
      // cutex "queue" never starts a turn on an idle agent: an idle agent gets it as a new turn.
      const busy = !!viewOn(sessionId, host)?.timeline.activeTurnId;
      const heldCapable = featuresOn(host).has("owner-admission-held-v1") || featuresOn(host).has("ownerAdmissionHeldV1");
      const strategy = !heldCapable && entry.strategy === "queue" && !busy && !entry.startIfOffline ? "auto" : entry.strategy;
      const placement = placementFor(sessionId, host, strategy, entry.startIfOffline);
      const admissionCheckpoint = viewOn(sessionId, host)?.ownerInputCheckpoint;
      setOutbox(sessionId, host, (list) => retryOutbox(list, id, strategy, placement).map(item => item.id === id ? { ...item, admissionCheckpoint } : item));
      // A retry may already have been accepted under this ID; never clone it into a new draft.
      void dispatchSend(sessionId, { ...entry, strategy, placement }, true, captureHost(host), () => {}).catch(() => {});
    },
    editSend(sessionId, id, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const entry = outboxOf(sessionId, host)?.find((e) => e.id === id && e.state === "failed");
      if (!entry) return;
      setOutbox(sessionId, host, (list) => removeOutbox(list, id));
      get().insertIntoComposer(sessionId, entry.text, "append", entry.extra.length ? entry.extra : undefined, host);
    },
    discardSend(sessionId, id, hostId) {
      setOutbox(sessionId, hostId ?? hostOf(sessionId), (list) => list.some(entry => entry.id === id && entry.state === "failed") ? removeOutbox(list, id) : list);
    },
    backgroundItems: {},
    setBackgroundItems(sessionId, itemIds, hostId) {
      const key = viewKey(hostId ?? hostOf(sessionId), sessionId);
      const prev = get().backgroundItems[key] ?? [];
      if (prev.length === itemIds.length && prev.every((x, i) => x === itemIds[i])) return;
      set((state) => ({ backgroundItems: { ...state.backgroundItems, [key]: itemIds } }));
    },
    async resendSteer(id, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const p = agent ? (steersOf(agent.id, agent.host) ?? []).find((x) => x.id === id && x.state === "undelivered") : undefined;
      if (!agent || !p) return;
      setSteers(agent.id, agent.host, (list) => list.filter((x) => x.id !== id));
      await sendSteerAgain(agent.id, agent.host, p);
    },
    async recheckSteer(id, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const p = agent ? (steersOf(agent.id, agent.host) ?? []).find(p => p.id === id && p.state === "checking" && p.checkFailed) : undefined;
      if (agent && p) await verifyLostSteers(agent.id, agent.host, [p]);
    },
    dismissSteer(id, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (agent) setSteers(agent.id, agent.host, (list) => list.filter((x) => x.id !== id));
    },
    collabModes: {},
    async loadCollabModes(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent || get().collabModes[agent.key]) return;
      const scope = captureHost(agent.host);
      try {
        const modes = await apiOn(scope.host).collaborationModes(agent.id);
        if (!scope.current()) return;
        set((state) => ({ collabModes: { ...state.collabModes, [agent.key]: modes } }));
      } catch {
        // offline / older runtime: no mode chip
      }
    },
    async setCollabMode(mode, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return false;
      const { id, host } = agent;
      const scope = captureHost(host);
      const settings = viewOn(id, host)?.timeline.settings;
      // Still shown: the selected agent (no agent named) or the named agent's view on its host.
      const shown = () => (sessionId == null ? isSelected(id, host) : !!viewOn(id, host));
      await get().loadCollabModes(id, host);
      if (!scope.current() || !shown()) return null;
      const mask = (get().collabModes[agent.key] ?? []).find((m) => m.mode === mode);
      if (!mask) return false;
      // Mask fields left null keep the thread's current model / effort (like the TUI). False when the
      // native did not take it (e.g. runtime offline): "执行计划" must not then submit, or the
      // resumed native — which restores the persisted Plan mode — would just plan again.
      return get().updateSettings({
        collaborationMode: {
          mode,
          settings: { model: mask.model ?? settings?.model ?? "", reasoning_effort: mask.reasoning_effort ?? settings?.effort ?? null, developer_instructions: null },
        },
      }, id, host);
    },

    async setGoal(patch, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const view = agent ? viewOn(agent.id, agent.host) : undefined;
      const threadId = view?.timeline.threadId;
      if (!agent || !view || !threadId) return;
      const { id, host } = agent;
      const scope = captureHost(host);
      const goal = await apiOn(scope.host).setThreadGoal(id, threadId, patch);
      if (!scope.current() || viewOn(id, host)?.timeline !== view.timeline) return;
      view.timeline.goal = goal;
      patchSession(id, (v) => ({ version: v.version + 1 }), host);
    },
    async replaceGoal(objective, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      if (viewOn(agent.id, agent.host)?.timeline.goal) await get().clearGoal(agent.id, agent.host);
      await get().setGoal({ objective, status: "active" }, agent.id, agent.host);
    },
    async clearGoal(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const view = agent ? viewOn(agent.id, agent.host) : undefined;
      const threadId = view?.timeline.threadId;
      if (!agent || !view || !threadId) return;
      await apiOn(agent.host).clearThreadGoal(agent.id, threadId);
      view.timeline.goal = null;
      patchSession(agent.id, (v) => ({ version: v.version + 1 }), agent.host);
    },
    async startReview(instructions, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const threadId = agent ? viewOn(agent.id, agent.host)?.timeline.threadId : null;
      if (!agent || !threadId) return;
      await apiOn(agent.host).startReview(agent.id, threadId, instructions ? { type: "custom", instructions } : { type: "uncommittedChanges" });
    },
    async stopBackgroundTerminals(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const threadId = agent ? viewOn(agent.id, agent.host)?.timeline.threadId : null;
      if (!agent || !threadId) return 0;
      const id = agent.id;
      // cutex forwards list + terminate (not `clean`), so terminate each.
      const daemon = apiOn(agent.host);
      const terminals = await daemon.backgroundTerminals(id, threadId);
      const results = await Promise.allSettled(terminals.map((t) => daemon.terminateBackgroundTerminal(id, threadId, t.processId)));
      return results.filter((r) => r.status === "fulfilled").length;
    },
    openApprovalsOn,
    openPage(page, params = {}) {
      // Settings is the Settings Shelf, not a page of the main area (owner 2026-10-21).
      if (page === SETTINGS_PAGE) return void openSettingsShelf({ tab: params.tab ?? "general", ...params });
      // Its own pane in the focused conversation's Shelf (页面打开位置, default); else over the conversation column.
      // 新工作 / 新建{{agent}} always take the column (design 038).
      if (!isColumnPage(page) && openPageElsewhere(page, params)) return;
      set({ view: { kind: "page", page, params } });
      pruneLedgers();
    },

    creatingChat: false,
    pendingChat: null,
    setPendingChat(patch) {
      const pending = get().pendingChat;
      if (!pending || get().creatingChat) return;
      // Plan / goal can still change after a failed setup, as long as they were not applied yet.
      const next = { ...pending, ...patch };
      // The host is fixed once the session exists (retries reuse it).
      if (pending.sessionId) next.hostId = pending.hostId;
      if (pending.applied.plan) next.plan = pending.plan;
      if (pending.applied.goal) next.goal = pending.goal;
      set({ pendingChat: next });
    },
    expectApprovalsReviewer(sessionId, hostId, reviewer) {
      pendingReviewers.set(hostKey(hostId, sessionId), reviewer);
    },
    retryPendingChat() {
      if (get().pendingChat && !get().creatingChat) startPendingChat();
    },
    queuePendingChat(draft) {
      const pending = get().pendingChat;
      if (!pending || !hasDraftContent(draft)) return;
      set({ pendingChat: { ...pending, drafts: [...pending.drafts, draft], error: null } });
      if (!get().creatingChat) startPendingChat();
    },
    async newQuickChat(profile) {
      set({ view: { kind: "page", page: DRAFT_CHAT_PAGE, params: {} } });
      const pending = get().pendingChat;
      // Keep a draft that already has messages (being created, or failed); otherwise start fresh.
      if (pending && (get().creatingChat || pending.drafts.length || pending.sessionId)) return;
      // A profile picked from a menu is the focus host's; otherwise the draft page's host picker decides.
      set({ pendingChat: emptyPendingChat(profile ?? null, profile ? focusHost() : null) });
    },
    closePage() {
      set({ view: { kind: "conversation" } });
      const id = get().selectedId;
      const host = get().selectedHost ?? focusHost();
      if (id && (ledgerDirty.has(viewKey(host, id)) || !get().inputs[viewKey(host, id)]))
        void get().refreshInputs(id, host).catch(error => captureDebugError(error, "renderer.inputLedger.visible"));
      pruneLedgers();
    },

    init() {
      // Idempotent: StrictMode runs effects twice and duplicate listeners would double-apply deltas.
      if (initialized) return;
      initialized = true;
      startDelegationSync(useApp);
      startOwnerNotifySync(useApp);
      startBoardLink();
      startJobSync(useApp);
      startRuntimePackageSync(useApp);
      // Opening an agent / the approvals page takes back their alerts (lib/notifyRetract).
      // Every app window (multi-window P3): looking at an agent from a desk takes its alerts back too.
      startLookRetract(useApp, appLookWindow());
      // Main sends hostsState before a new connection starts, so the reset lands first.
      bridge.on("hostsState", onHosts);
      const hostReady = api.hosts().then((hosts) => {
        if (!get().hosts) onHosts(hosts);
      }, () => {});
      bridge.on("daemonState", ({ hostId, epoch, state: daemon }) => {
        const hosts = get().hosts;
        if (hostId !== (hosts?.active ?? "local")) return onSliceDaemon(hostId, epoch, daemon);
        const current = connEpochOf(hosts, hostId);
        if (current && current !== epoch) return;
        set({ daemon });
        // The host feed restarts from the live tail on reconnect: updates in the gap are unknown.
        if (daemon.kind !== "connected") { forgetFreshPlans(hostId); resetBackgroundWork(hostId); forgetShownDiagnostics(hostId); }
        if (daemon.kind === "connected") onFocusConnected();
      });
      bridge.on("hostEvent", ({ hostId, epoch, envelope }) => {
        // Canonical resync supplies the complete request; never show an approval for partial arguments.
        if (envelope.native?.kind === "serverRequest" && eventMediaNotice(envelope.native.message)) return;
        const state = get();
        const focus = hostId === (state.hosts?.active ?? "local");
        const slice = focus ? null : state.byHost[hostId];
        // A connection not followed (yet): its slice loads everything once it is.
        if (!focus && !slice) return;
        // Optional runtime visibility must update even when no component card is mounted.
        if (componentEventOf(envelope)) {
          scheduleCapabilitiesReload(hostId);
          return;
        }
        const sidebar = focus ? state.sidebar : slice!.sidebar;
        if (envelope.cutex) recordRuntimeStop(hostId, envelope, featuresOn(hostId));
        // Status-channel snapshots (background work; Claude diagnostics, claude-runtime-diagnostics-v1): row
        // overlays by runtime generation. They never reach the generic event path below.
        if (envelope.cutex?.method === BACKGROUND_WORK_METHOD || envelope.cutex?.method === CLAUDE_DIAGNOSTICS_METHOD) {
          const currentEpoch = connEpochOf(state.hosts, hostId);
          if (currentEpoch && currentEpoch !== epoch) return;
          const daemon = focus ? state.daemon : slice!.daemon;
          if (daemon.kind !== "connected") return;
          const work = envelope.cutex.method === BACKGROUND_WORK_METHOD ? backgroundWorkChange(envelope.cutex.params) : null;
          const diagnostics = work ? null : claudeDiagnosticsChange(envelope.cutex.params);
          if (!work && !diagnostics) return;
          const projection = backgroundWorkOn(hostId);
          if (sidebar) projection.project(sidebar); // Seed the runtime generation fence.
          if (work) projection.record(work);
          else projection.recordClaudeDiagnostics(diagnostics!);
          const next = sidebar ? projection.project(sidebar) : null;
          if (next !== sidebar) {
            if (focus) set({ sidebar: next });
            else patchSlice(hostId, slice!.epoch, { sidebar: next });
          }
          return;
        }
        const id = envelope.cutexSessionId;
        if (ledgerOn(hostId) && envelope.cutex) {
          const method = envelope.cutex.method;
          ledgerEvent(id, hostId, method, envelope.cutex.params, true);
        }
        const bound = [...(sidebar?.active ?? [])].find((s) => s.cutexSessionId === id)?.native.threadId ?? null;
        // A native request answered (here or elsewhere; subagents' too): its alert goes.
        if (envelope.native?.message.method === "serverRequest/resolved") {
          const resolved = retractionOfHostEvent(envelope, false);
          if (resolved) retractNotify(resolved);
        }
        // Subagent events: only their approvals surface here (needs-input notification).
        if (isChildThreadEvent(envelope, bound) && envelope.native?.kind !== "serverRequest") return;
        const plan = planSnapshotOf(envelope);
        if (plan) setCachedPlan(hostId, id, nextPlan(getCachedPlan(hostId, id), { ...plan, threadId: plan.threadId ?? bound }), true);
        // Agent-bus events of every agent of the shown host and of the open agent's host (both parties'
        // streams; merged idempotently; message ids are unique across hosts).
        if (focus || hostId === state.selectedHost) useAgentMessages.getState().apply(envelope);
        if (envelope.cutex?.method === "cutex/agentBus/messageSettlementUpdated") {
          const messageId = (envelope.cutex.params as { messageId?: string })?.messageId;
          for (const [key, view] of Object.entries(get().sessions)) {
            const parts = viewKeyParts(key);
            if (parts.hostId === hostId && view.admission?.nextStep?.some((item) => item.id === messageId)) refreshQueue(parts.sessionId, hostId);
          }
        }
        const context = contextUsageOf(envelope);
        if (context) lastContext.set(hostKey(hostId, id), { ...context, threadId: context.threadId ?? bound });
        const native = envelope.native;
        // Owner's turn or not (desktop approximation until cutex turn-triggers; lib/turnTriggers).
        let triggers = turnTriggers.get(hostId) ?? new Map();
        if (native && native.kind !== "serverRequest") triggers = applyTurnEvent(triggers, id, native.message);
        // Done / failed turns not seen yet (sidebar 完成 / 出错, 需要你 strip; lib/turnUnread).
        const turnEnd = native && native.kind !== "serverRequest" ? turnEndOf(native.message.method, native.message.params) : null;
        const looking = looksAt(state, hostId, id);
        // Seen while it ended: the mark goes now. Otherwise the host's tables decide (`mark` method of
        // the turn event's level, below; a host without notification levels marks every turn end).
        if (turnEnd && looking) recordTurnEndOn(hostId, id, turnEnd, true);
        // A later turn started: a failed mark no longer asks for a look (its unseen count stays).
        const turnStart = native && native.kind !== "serverRequest" ? turnStartOf(native.message.method, native.message.params) : null;
        if (turnStart !== null) recordTurnStartOn(hostId, id, turnStart);
        // Waiting agents of every host (the shown host counts its open timelines; the slices these).
        if (trackWaiting(hostId, envelope, !!turnEnd)) {
          if (focus) set({ hostWaiting: waitingMethods(hostId) });
          else patchSlice(hostId, slice!.epoch, { waiting: waitingRecord(hostId) });
        }
        // A cached view of an agent not open now gets no session events (only the open agent is
        // subscribed): a request answered elsewhere, or ended with its turn, must not keep it 需要你.
        if (!isSelected(id, hostId) && !viewLive(id, hostId)) {
          const cached = state.sessions[viewKey(hostId, id)];
          if (cached && cached.timeline.pending.size > 0 && dropEndedRequests(cached.timeline.pending, envelope, !!turnEnd)) patchSession(id, (v) => ({ version: v.version + 1 }), hostId);
        }
        // Hosts outside the scope (P0: the hosts not shown) say which host it is.
        const label = focus ? null : (state.hosts?.hosts.find((h) => h.id === hostId)?.label ?? hostId);
        const titled = (title: string) => (label ? `${label} · ${title}` : title);
        // Notifications: the notifications module asks the host's tables (cutex notification levels;
        // project / agent mutes are cutex overrides) and runs this device's methods.
        if (native && (native.kind === "serverRequest" || turnEnd)) {
          const name = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === id)?.displayName ?? id;
          const row = sidebar?.hostRows[id];
          const base = { ...(focus ? {} : { hostId }), agentId: id, agentName: name, projectId: row ? (row.projectId ?? null) : undefined, title: titled(name), looking, onClick: () => void get().openAgent(id, hostId) };
          if (native.kind === "serverRequest") {
            const event = serverRequestEventOf(native.message.method);
            const requestId = String((native.message as { id?: unknown }).id ?? Date.now());
            emitNotify({ ...base, key: `req:${id}:${requestId}`, events: [event], fallback: ["desktop"], body: translate(event === "native.question" ? "notify.question" : "notify.needsInput") });
          } else if (turnEnd) {
            // Its requests die with the turn: their alerts go.
            const ended = retractionOfHostEvent(envelope, true);
            if (ended) retractNotify(ended);
            const owner = turnOwnerOf(triggers, id, turnEnd.turnId);
            triggers = endTurn(triggers, id);
            const body = translate(turnEnd.status === "failed" ? "notify.turnFailed" : turnEnd.status === "interrupted" ? "notify.turnInterrupted" : "notify.turnCompleted");
            const endedAt = Date.now();
            // Decided asynchronously: an agent opened meanwhile was seen (no mark).
            const mark = looking || turnEnd.status === "interrupted" ? undefined : () => {
              if (!looksAt(get(), hostId, id)) recordTurnEndOn(hostId, id, turnEnd, false, endedAt);
            };
            emitNotify({ ...base, key: `turn:${id}:${turnEnd.turnId ?? endedAt}`, events: [turnEventOf(owner, turnEnd.status)], fallback: [], body, mark });
          }
        }
        turnTriggers.set(hostId, triggers);
        if (focus) {
          const current = pendingActivity?.[id] ?? get().activity[id];
          const next = nextPreview(current, envelope, shownSenderOn(hostId));
          if (next) {
            if (!pendingActivity) {
              pendingActivity = {};
              requestAnimationFrame(() => {
                const batch = pendingActivity;
                pendingActivity = null;
                if (batch) set((state) => ({ activity: { ...state.activity, ...batch } }));
              });
            }
            pendingActivity[id] = next;
          }
        }
        // Coalesce sidebar refreshes; any session/runtime/turn change may move rows.
        const m = envelope.cutex?.method ?? envelope.native?.message.method ?? "";
        if (m === "cutex/modelOverloadRetry/changed" && featuresOn(hostId).has("model-overload-retry-visible")) {
          const retrySession = envelope.cutex?.params?.cutexSessionId;
          if (typeof retrySession === "string" && viewOn(retrySession, hostId)) refreshQueue(retrySession, hostId);
        }
        // thread/name/updated: quick chats are named after the native thread title.
        // thread/settings/updated: load() seeds a re-selected agent's settings from the sidebar resource.
        // Plan/diff updates and delegation, runtime-package, service and owner-note events don't
        // move rows; their own views/stores handle them.
        // An Agent Management tool call (agent_create …) of an agent on this host: its new / moved
        // agents' own events may not reach this feed live (lib/coalescedRefresh).
        if (sidebarRefreshesForMethod(m) || agentManagementToolCompleted(envelope) ||
          (m === "cutex/modelOverloadRetry/changed" && featuresOn(hostId).has("model-overload-retry-visible"))) {
          if (focus) {
            sidebarRefresh ??= coalescedRefresh(() => void get().refreshSidebar(), { delayMs: 400, minIntervalMs: 2000 });
            sidebarRefresh.request();
          } else {
            let refresh = backgroundRefresh.get(hostId);
            if (!refresh) backgroundRefresh.set(hostId, (refresh = coalescedRefresh(() => void refreshSliceSidebar(hostId), { delayMs: 400, minIntervalMs: 2000 })));
            refresh.request();
          }
        }
        // Services registry: patch the row from the event (host-level, session id "cutex.host").
        if (m === "cutex/services/changed") {
          const p = envelope.cutex?.params as { reason?: string; slug?: string; service?: ServiceView } | undefined;
          const list = focus ? get().services : slice!.services;
          if (list && p?.slug) {
            const rest = list.filter((x) => x.slug !== p.slug);
            const services = p.reason === "removed" || !p.service ? rest : list.some((x) => x.slug === p.slug) ? list.map((x) => (x.slug === p.slug ? p.service! : x)) : [...list, p.service];
            if (focus) set({ services });
            else patchSlice(hostId, slice!.epoch, { services });
          }
        }
        // Quota pushed by cutex (profile-quota-native): re-read the named profile(s) — or all loaded ones.
        // `quotas` are the open agent's host's (any host); other hosts' gauges: lib/targetHost.
        if (hostId === agentHost(get()) && m === QUOTA_UPDATED_EVENT && featuresOn(hostId).has(QUOTA_NATIVE_FEATURE)) {
          const named = quotaEventProfiles(envelope.cutex?.params);
          const loaded = Object.keys(get().quotas);
          for (const p of named.length ? loaded.filter((k) => named.includes(k)) : loaded) void get().loadQuota(p);
        }
        // Owner approvals (host session "cutex.host"): patch the pending list; notify on new requests.
        const change = approvalChangeOf(envelope);
        if (change) {
          noteApprovalState(change.approval);
          if (focus) set({ approvals: applyApprovalChange(get().approvals, change) });
          else patchSlice(hostId, slice!.epoch, (s) => ({ approvals: applyApprovalChange(s.approvals, change) }));
          // Approved / denied (here or elsewhere): its alert goes.
          const settled = retractionOfApproval(change);
          if (settled) retractNotify(settled);
          if (change.reason === "requested" && change.approval.state === "pending") {
            const a = change.approval;
            const requester = a.requesterName ?? [...(sidebar?.active ?? [])].find((s) => s.cutexSessionId === a.requesterCutexSessionId)?.displayName ?? a.requesterCutexSessionId;
            const row = sidebar?.hostRows[a.requesterCutexSessionId];
            emitNotify({
              key: `approval:${a.approvalId}`,
              ...(focus ? {} : { hostId }),
              events: ["ownerApproval.pending"],
              fallback: ["desktop"],
              agentId: a.requesterCutexSessionId,
              agentName: requester,
              projectId: a.projectId !== undefined ? a.projectId : row ? (row.projectId ?? null) : undefined,
              title: titled(`${requester} · ${translate("notify.approval")}`),
              body: approvalHeading(a, translate).title,
              looking: focus && appHasFocus() && (pageOf(get().view) === "approvals.page" || pageInShelfShown("approvals.page")),
              // A local agent's request: its conversation shows the decision card (BrowserClaimOverlay).
              onClick: () => (row ? void get().openAgent(a.requesterCutexSessionId, hostId) : openApprovalsOn(hostId)),
            });
          }
        }
        // A cutex tool call answered approval_required. A cutex without approvals-live never puts the
        // Agent Bus's requests (services, agent profiles) on this stream: reload the host's list (the
        // agent's card) and alert like a requested event (same key: one alert either way).
        const toolApproval = approvalOfToolEvent(envelope);
        if (toolApproval?.item.code === "approval_required" && featuresOn(hostId).has(APPROVALS_FEATURE) && !featuresOn(hostId).has(APPROVALS_LIVE_FEATURE)) {
          void get().refreshApprovalsOn(hostId);
          const name = [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])].find((s) => s.cutexSessionId === id)?.displayName ?? id;
          const row = sidebar?.hostRows[id];
          emitNotify({
            key: `approval:${toolApproval.item.approvalId}`,
            ...(focus ? {} : { hostId }),
            events: ["ownerApproval.pending"],
            fallback: ["desktop"],
            agentId: id,
            agentName: name,
            projectId: row ? (row.projectId ?? null) : undefined,
            title: titled(`${name} · ${translate("notify.approval")}`),
            body: toolApproval.item.summary ?? toolApproval.item.approvalId,
            looking,
            onClick: () => void get().openAgent(id, hostId),
          });
        }
      });
      // Session streams, statuses and resyncs: of the agent views' own hosts (the focus host's, and an
      // open agent of another host in the scope; main closes a host's views when the focus leaves it).
      const shown = (hostId: string) => hostId === focusHost();
      /** A feed of an agent the store holds a view of on that host (views and per-agent state: host + id). */
      const ownView = (hostId: string, sessionId: string) => !!viewOn(sessionId, hostId);
      bridge.on("sessionLiveReset", ({ hostId, epoch, sessionId }) => {
        const current = connEpochOf(get().hosts, hostId);
        if (current && current !== epoch) return;
        const view = viewOn(sessionId, hostId);
        if (!view || !featuresOn(hostId).has(LIVE_DELTAS_FEATURE)) return;
        if (invalidateLiveDeltas(view.timeline)) streamBumps.add(viewKey(hostId, sessionId));
        // Child views share this session's stream and the same connection lifetime.
        for (const [threadId, sub] of Object.entries(get().subTimelines)) if (sub.timeline.liveDeltas?.sessionId === sessionId && sub.timeline.liveDeltas.routeHost === hostId && invalidateLiveDeltas(sub.timeline))
          liveSubBumps.add(viewKey(hostId, threadId));
      });
      bridge.on("sessionLiveDelta", ({ hostId, epoch, sessionId, frame }) => {
        const current = connEpochOf(get().hosts, hostId);
        if ((current && current !== epoch) || frame.cutexSessionId !== sessionId || !featuresOn(hostId).has(LIVE_DELTAS_FEATURE)) return;
        const view = viewOn(sessionId, hostId);
        if (!view || view.runtimeGeneration !== frame.runtimeGeneration) return;
        const subscriptionGap = frame.kind === "gap" && frame.gapScope === "subscription";
        if ((subscriptionGap || view.timeline.threadId === frame.threadId) && applyLiveDelta(view.timeline, frame, view.runtimeGeneration))
          streamBumps.add(viewKey(hostId, sessionId));
        if (subscriptionGap || view.timeline.threadId !== frame.threadId) {
          for (const [threadId, sub] of Object.entries(get().subTimelines)) {
            if ((!subscriptionGap && threadId !== frame.threadId) || sub.timeline.liveDeltas?.sessionId !== sessionId || sub.timeline.liveDeltas.routeHost !== hostId) continue;
            if (applyLiveDelta(sub.timeline, frame, view.runtimeGeneration)) liveSubBumps.add(viewKey(hostId, threadId));
          }
        }
      });
      const sessionEvent = ({ hostId, sessionId, envelope }: DesktopEvents["sessionEvent"]) => {
        const partial = eventMediaNotice(envelope.native?.message) || eventMediaNotice(envelope.cutex?.params);
        if (!partial && (shown(hostId) || hostId === get().selectedHost)) useAgentMessages.getState().apply(envelope);
        if (ledgerOn(hostId) && envelope.cutex) {
          const method = envelope.cutex.method;
          ledgerEvent(sessionId, hostId, method, envelope.cutex.params);
        }
        if (envelope.cutex) recordRuntimeStop(hostId, envelope, featuresOn(hostId));
        if (!ownView(hostId, sessionId)) return;
        const view = viewOn(sessionId, hostId);
        if (!view) return;
        if (envelope.streamId && typeof envelope.sequence === "number" && (!view.ownerInputCheckpoint || envelope.sequence >= view.ownerInputCheckpoint.sequence))
          view.ownerInputCheckpoint = { streamId: envelope.streamId, sequence: envelope.sequence, cursor: envelope.cursor };
        const generation = envelope.correlation.runtimeGeneration;
        const currentRuntime = generation != null && generation >= view.runtimeGeneration;
        // Older generations may still carry history; they must not lower action fences or clear
        // a current startup failure when replayed through this subscription.
        // New generation metadata alone does not prove a running turn stopped.
        if (currentRuntime && generation > view.runtimeGeneration) {
          const clearRetry = featuresOn(hostId).has("model-overload-retry-visible");
          if (clearRetry) patchSession(sessionId, { admission: null }, hostId);
        }
        if (currentRuntime) view.runtimeGeneration = generation;
        // Subagent threads share the parent's stream. Their approvals (and serverRequest/resolved) still
        // go to the parent's dock (the user must answer them); everything else updates that subagent's
        // own timeline.
        if (isChildThreadEvent(envelope, view.timeline.threadId) && !isDockEvent(envelope)) {
          const tid = (envelope.native?.message.params as { threadId?: string } | undefined)?.threadId ?? "";
          const child = childStatusFromEvent(envelope);
          if (child) get().setSubAgentStatus(child.threadId, child.status, envelope.correlation.runtimeGeneration ?? view.runtimeGeneration);
          const sub = get().subTimelines[tid];
          if (sub && applyEvent(sub.timeline, envelope, featuresOn(hostId).has(LIVE_DELTAS_FEATURE))) {
            if (sub.timeline.liveDeltas) sub.timeline.liveDeltas.routeHost = hostId;
            set((state) => ({ subTimelines: { ...state.subTimelines, [tid]: { ...sub, version: sub.version + 1 } } }));
          }
          return;
        }
        // A Claude background subagent outlives its turn: the parent's `claude/task/updated` (claude-r23)
        // says it still runs, or how it ended.
        const task = claudeTaskStatusFromEvent(envelope, view.timeline);
        if (task) get().setSubAgentStatus(task.threadId, task.status, envelope.correlation.runtimeGeneration ?? view.runtimeGeneration);
        // r295 declined-approval flag: the current runtime's updates only (an older generation's replay never sets it).
        const approval = generation == null || currentRuntime ? claudeTaskApprovalFromEvent(envelope, view.timeline) : null;
        if (approval) noteClaudeTaskApproval(hostId, approval.threadId, approval.denied, generation ?? 0);
        // A request this desktop saw pending, resolved without our reply in flight (respond removes
        // it from pending optimistically): answered on another device, or cancelled / timed out
        // server-side — the resolved event carries no reason. Keep a row saying what it was.
        if (envelope.native?.message.method === "serverRequest/resolved") {
          const requestId = (envelope.native.message.params as { requestId?: unknown } | undefined)?.requestId;
          const seen = requestId === undefined ? undefined : view.timeline.pending.get(String(requestId));
          if (seen) {
            const turnId = requestTurnId(view.timeline, seen);
            putInteraction(sessionId, elsewhereRecord(seen, turnId, Date.now() / 1000, envelope.correlation.runtimeGeneration ?? view.runtimeGeneration), hostId);
            // Answered on another device: cutex may commit its saved record a moment after this event.
            refreshInteractionTurn(sessionId, hostId, turnId, [1500, 6000]);
          }
        }
        if (applyEvent(view.timeline, envelope, featuresOn(hostId).has(LIVE_DELTAS_FEATURE))) {
          if (view.timeline.liveDeltas) view.timeline.liveDeltas.routeHost = hostId;
          const key = viewKey(hostId, sessionId);
          if (isStreamDelta(envelope)) streamBumps.add(key);
          else {
            streamBumps.take(key);
            patchSession(sessionId, (v) => ({ version: v.version + 1 }), hostId);
          }
          if (partial) return;
          const pending = steersOf(sessionId, hostId);
          if (pending?.length) settleSteers(sessionId, hostId, settlePendingSteers(pending, view.timeline, steerOptions(sessionId, hostId)), pending);
          // Also settle persisted queue rows/insert errors when no optimistic outbox remains.
          settleOutbox(sessionId, null, hostId);
          const receiptItem = (envelope.native?.message.params as { item?: { type?: string } } | undefined)?.item;
          if (!ledgerOn(hostId) && receiptItem?.type === "userMessage") reconcileQueueInsert(hostId, sessionId, (id) => hasClientId(view.timeline, id));
          const mode = envelope.native?.message.method === "thread/settings/updated" ? collaborationModeOf(view.timeline.settings) : null;
          if (mode) lastCollabMode.set(hostKey(hostId, sessionId), mode);
        }
        const cm = envelope.cutex?.method;
        if (cm === "cutex/modelOverloadRetry/changed" && featuresOn(hostId).has("model-overload-retry-visible")) {
          refreshQueue(sessionId, hostId);
          void refreshHostSidebar(hostId);
        }
        if (!ledgerOn(hostId)) {
        const ownerInput = envelope.cutex?.params as (UserInputSubmitResult & { error?: { code?: string; message?: string; details?: unknown } }) | undefined;
        const ownerId = ownerInput?.clientUserMessageId;
        const ownerEntry = ownerId ? outboxOf(sessionId, hostId)?.find(entry => entry.id === ownerId) : undefined;
        if (ownerId && ownerEntry && cm === "cutex/userInput/held") {
          setOutbox(sessionId, hostId, list => confirmOutbox(list, ownerId, { ...ownerInput, disposition: "held" }, ++outboxTick));
        }
        if (ownerId && ownerEntry && cm === "cutex/userInput/queued") {
          // queued events carry the QueueItem itself (not an envelope named queue).
          setOutbox(sessionId, hostId, list => confirmOutbox(list, ownerId, { disposition: "queued", queue: ownerInput }, ++outboxTick));
        }
        if (ownerId && ownerEntry && cm === "cutex/userInput/failed" && ownerInput?.error) {
          const error = CutexApiError.fromBody(503, { error: ownerInput.error });
          captureDebugError(error, "renderer.ownerAdmission");
          const timeout = ownerInput.error.code === "admission_timeout";
          const message = timeout ? translate("outbox.admissionTimeout") : sendErrorText(error, () => translate("outbox.capacityExceeded"));
          setOutbox(sessionId, hostId, list => failOutbox(list, ownerId, message, !timeout && message === error.message, true));
        }
        if (ownerId && ownerEntry && cm === "cutex/userInput/submitted" && ownerInput?.disposition === "steered") {
          setOutbox(sessionId, hostId, list => confirmOutbox(list, ownerId, ownerInput, ++outboxTick));
          trackSteer(sessionId, hostId, ownerInput, ownerId, ownerEntry.text, ownerEntry.extra);
        }
        // A queued message of this agent went to the native (the queue flush): it moves from its queue
        // row to a pending bubble at the timeline tail at once, until its userMessage lands (lib/outbox).
        if (cm === "cutex/userInput/submitted") {
          const params = envelope.cutex?.params as { clientUserMessageId?: string } | undefined;
          const id = params?.clientUserMessageId;
          // image-input-steering: the steer's receipt (how its images went in), on its pending row and its 插话 receipt.
          const imageDelivery = imageDeliveryOf(params);
          if (id && imageDelivery) {
            const steers = steersOf(sessionId, hostId);
            if (steers?.some((p) => p.id === id && !p.imageDelivery)) {
              set((state) => ({ pendingSteers: { ...state.pendingSteers, [viewKey(hostId, sessionId)]: steers.map((p) => (p.id === id ? { ...p, imageDelivery } : p)) } }));
            }
            noteQueueInsertImageDelivery(hostId, sessionId, id, imageDelivery);
          }
          if (id && outboxOf(sessionId, hostId)?.some((e) => e.id === id)) {
            // Still our optimistic queued send (cutex flushed it before its queue row was ever listed):
            // it becomes the pending new-turn bubble in place, never shown nowhere.
            setOutbox(sessionId, hostId, (list) => flushOutbox(list, viewOn(sessionId, hostId)?.timeline ?? null, params, ++outboxTick));
          } else if (id && viewOn(sessionId, hostId)?.queue.some((q) => q.clientUserMessageId === id)) {
            const entry = flushedOutboxEntry(viewOn(sessionId, hostId)?.timeline ?? null, params, ++outboxTick);
            if (entry) setOutbox(sessionId, hostId, (list) => [...list, entry]);
          }
        }
        }
        if (cm?.startsWith("cutex/userInput/")) refreshQueue(sessionId, hostId);
        // admission-order: delegations to this agent (and their pauses) are in the same list.
        // admission-order: delegations to this agent and its unread bus messages are in the same list.
        else if (cm && (cm.startsWith("cutex/ask/") || cm.startsWith("cutex/asks/") || cm.startsWith("cutex/agentBus/")) && featuresOn(hostId).has(ADMISSION_ORDER_FEATURE)) refreshQueue(sessionId, hostId);
        // …and say whose turn runs, and what rides along with it (turn groups).
        const nm = envelope.native?.message.method;
        if ((nm === "turn/started" || nm === "turn/completed") && featuresOn(hostId).has(ADMISSION_ORDER_FEATURE)) refreshQueue(sessionId, hostId);
        // 花费 (lib/spend): a finished turn is new usage; the host's reports on screen are read again, coalesced.
        if (nm === "turn/completed") agentUsageChanged(hostId);
        const userItem = (nm === "item/started" || nm === "item/completed") && (envelope.native?.message.params as { item?: { type?: string } } | undefined)?.item?.type === "userMessage";
        if (!ledgerOn(hostId) && unknownInserts.size && (nm === "turn/completed" || userItem || cm?.startsWith("cutex/userInput/"))) recheckUnknownInserts(sessionId, hostId);
        if (cm === "cutex/userInput/startFailed") {
          const failed = envelope.cutex?.params as { error?: { code?: string; message?: string; retryable?: boolean; details?: unknown }; queueIds?: string[] } | undefined;
          const error = failed?.error;
          const busy = error ? hostBusyActionError(CutexApiError.fromBody(error.code === "runtime_mutation_failed" ? 500 : 503, { error })) : null;
          if (generation == null || currentRuntime) {
            if (busy) {
              // The input is already durable in cutex's queue. Retry only online,
              // respecting this initial refusal's hint; never submit the input again.
              patchSession(sessionId, { startError: null, startErrorQueueIds: undefined }, hostId);
              const scope = captureHost(hostId);
              void (async () => {
                const queue = await apiOn(hostId).queueList(sessionId).catch(() => null);
                if (!scope.current()) return;
                if (!queue) {
                  patchSession(sessionId, { startError: translate("hostAction.exhausted"), startErrorQueueIds: failed?.queueIds }, hostId);
                  return;
                }
                const queueIds = new Set(failed?.queueIds ?? []);
                const queued = queue.items.filter(item => queueIds.has(item.queueId));
                // Already consumed/discarded, or another launch has succeeded: no new launch.
                if (!queued.length || resourceOf(sessionId, hostId)?.runtime.status === "online") return;
                const intents = offlineStartIntents.get(viewKey(hostId, sessionId));
                const intent = queued.map(item => intents?.get(item.clientUserMessageId))
                  .filter((value): value is { generation: number; current(): boolean } => !!value && value.current())
                  .sort((a, b) => b.generation - a.generation)[0];
                if (!intent) {
                  // No original desktop consent fence (e.g. another client or a reload).
                  // Keep a human start available instead of authorizing a fresh generation.
                  patchSession(sessionId, { startError: translate("hostAction.exhausted"), startErrorQueueIds: failed?.queueIds }, hostId);
                  return;
                }
                await performSessionAction(sessionId, "cutex/runtime/online", { openVisibleTerminal: false, expectedRuntimeGeneration: intent.generation }, hostId, busy);
              })().catch(() => {});
            } else {
              patchSession(sessionId, { startError: creatorPathsWire(error) ?? pinnedModelWire(error) ?? directoryRootWire(error) ?? runtimeUnreachableWire(error) ?? error?.message ?? "start failed", startErrorQueueIds: failed?.queueIds }, hostId);
            }
          }
          // The offline-start worker can lose a race to another successful launch. Its failure
          // event has no generation: ask the daemon whether the runtime and queue recovered.
          void refreshHostSidebar(hostId);
        }
        // agent-pause (lib/agentPause): 暂停中… → 已暂停 → resumed, newer than the sidebar's resource.
        if (cm === AGENT_PAUSE_CHANGED) noteAgentPause(hostId, sessionId, parseAgentPause((envelope.cutex?.params as { agentPause?: unknown } | undefined)?.agentPause));
        if (cm === "cutex/asks/pauseChanged") {
          const p = envelope.cutex?.params as { asksPaused?: AsksPause | null } | undefined;
          patchSession(sessionId, { asksPaused: p?.asksPaused ?? null }, hostId);
        }
        if (((cm === "cutex/runtime/onlineRequested" || cm === "cutex/runtime/online") && (generation == null || currentRuntime))
          || (nm === "turn/started" && currentRuntime)) {
          patchSession(sessionId, { startError: null, startErrorQueueIds: undefined }, hostId);
        }
        if (cm === "cutex/runtime/online" && (generation == null || currentRuntime)) offlineStartIntents.delete(viewKey(hostId, sessionId));
        // History came from the offline reader: rebuild from the live runtime once it is up.
        if (cm === "cutex/runtime/online" && viewOn(sessionId, hostId)?.historySource === "offline") void load(sessionId, hostId);
      };
      bridge.on("sessionEvent", sessionEvent);
      bridge.on("sessionFullText", payload => {
        const { hostId, epoch, sessionId, envelope } = payload;
        const current = connEpochOf(get().hosts, hostId);
        const view = viewOn(sessionId, hostId);
        if (!view || (current && current !== epoch) || envelope.correlation.runtimeGeneration !== view.runtimeGeneration) return;
        const params = envelope.native?.message.params as { item?: { id?: string }; threadId?: string; turnId?: string } | undefined;
        const timeline = params?.threadId && params.threadId !== view.timeline.threadId ? get().subTimelines[params.threadId]?.timeline : view.timeline;
        if (!timeline || (timeline.liveDeltas?.routeHost && timeline.liveDeltas.routeHost !== hostId)) return;
        const existing = params?.item?.id ? timeline.entries.get(params.item.id) : undefined;
        if (!existing || (existing.kind !== "agent" && existing.kind !== "reasoning")) return;
        const pending = existing.fullTextPending;
        if (!pending || pending.streamId !== envelope.streamId || pending.sequence !== envelope.sequence || pending.eventId !== envelope.eventId ||
            (params?.turnId && existing.turnId !== params.turnId)) return;
        sessionEvent(payload);
      });
      // users: this connection's user or grant changed (the host feed ended with cutex/access/changed):
      // read its capabilities and lists again (the session feeds re-bootstrap on their own resync).
      bridge.on("hostResync", ({ hostId, epoch, reason }) => {
        const current = connEpochOf(get().hosts, hostId);
        if (current && current !== epoch) return;
        // Main emits accessChanged first; do not invalidate that recovery's new read.
        if (reason === "access_changed") return;
        resetBackgroundWork(hostId);
        void refreshHostSidebar(hostId);
      });
      // Every configured host's kept list only (lib/sidebarCache): a removed host's goes.
      let cacheHosts = "";
      useApp.subscribe((s) => {
        const ids = s.hosts?.hosts?.map((h) => h.id) ?? null;
        if (!ids?.length || ids.join() === cacheHosts) return;
        cacheHosts = ids.join();
        void keepCachedSidebars(ids);
      });
      // A host's first read: show the agents read so far (main sidebarPeek), never over a whole list.
      const peekedAt = new Map<string, number>();
      const peekSidebar = async (hostId: string) => {
        const scope = captureHost(hostId);
        const snapshot = await apiOn(hostId).sidebarPeek().catch(() => null);
        if (!snapshot || !scope.current()) return;
        const shown = sidebarOn(hostId);
        if (shown && !shown.loading) return;
        showSidebar(hostId, shareSidebar(shown, preparedSidebar(backgroundWorkOn(hostId).project(snapshot), hostId)));
      };
      bridge.on("sidebarProgress", ({ hostId, epoch, loaded, total }) => {
        const current = connEpochOf(get().hosts, hostId);
        if (current && current !== epoch) return;
        const shown = sidebarOn(hostId);
        if (shown?.cached) return showSidebar(hostId, { ...shown, loading: { loaded, total } });
        if (shown && !shown.loading) return;
        if (loaded < total && Date.now() - (peekedAt.get(hostId) ?? 0) < 1000) return;
        peekedAt.set(hostId, Date.now());
        void peekSidebar(hostId);
      });
      bridge.on("sidebarChanged", ({ hostId, epoch }) => {
        const current = connEpochOf(get().hosts, hostId);
        if (current && current !== epoch) return;
        void refreshHostSidebar(hostId);
      });
      bridge.on("accessChanged", ({ hostId, epoch }) => {
        void dropCachedSidebar(hostId);
        const hosts = get().hosts;
        if (hostId === (hosts?.active ?? "local")) {
          const current = connEpochOf(hosts, hostId);
          if (!current || current === epoch) { resetBackgroundWork(hostId); onFocusConnected(); }
        } else if (sliceCurrent(hostId, epoch)) { resetBackgroundWork(hostId); void loadSlice(hostId, epoch); }
      });
      bridge.on("sessionStatus", ({ hostId, sessionId, status }) => {
        if (ownView(hostId, sessionId)) {
          patchSession(sessionId, { connection: status }, hostId);
          if (status === "live" && ledgerOn(hostId)) applyLedger(sessionId, hostId, inputLedgerReconnected(ledgerSession(sessionId, hostId)));
        }
      });
      bridge.on("sessionResync", ({ hostId, sessionId }) => {
        if (!ownView(hostId, sessionId)) return;
        if (ledgerOn(hostId)) applyLedger(sessionId, hostId, inputLedgerStreamReset(ledgerSession(sessionId, hostId)));
        patchSession(sessionId, { resyncing: true }, hostId);
        void load(sessionId, hostId);
      });
      // No host at all (macOS without a local cutex, lib/hosts hasNoHost): there is no connection to ask.
      void hostReady.then(() => (get().hosts?.hosts.length === 0 ? null : api.daemonState())).then((daemon) => {
        if (!daemon) return;
        set({ daemon });
        if (daemon.kind === "connected") onFocusConnected();
      }, () => {});
    },

    refreshHostSidebar(hostId) {
      return refreshHostSidebar(hostId);
    },

    async refreshSidebar() {
      const scope = captureHost();
      const currentRead = beginSidebarRead(scope.host);
      try {
        const snapshot = await api.sidebar();
        if (!scope.current() || !currentRead()) return;
        const before = get().sidebar;
        // Archived agents come as cutex's reduced projection (see retiredSession.ts).
        // Unchanged sessions keep their objects (lib/sidebarShare; perf §9): nothing re-renders for an identical refresh.
        const sidebar = shareSidebar(before, preparedSidebar(backgroundWorkOn(scope.host).project(snapshot), scope.host));
        if (sidebar !== before) set((state) => ({ sidebar, activity: activityOf(sidebar, state.activity) }));
        saveSidebar(scope.host, sidebar);
        reconcileStartErrors(scope.host, sidebar);
        reconcileStaleTurns(scope.host, sidebar);
        // Legacy prefs naming these agents / projects are this host's (lib/hostKeys).
        claimHostIds(scope.host, snapshotIds(snapshot));
        if (!scope.current()) return;
        // The selected agent was archived or restored: it now reads from another source (history only
        // vs bootstrap + feed), so reload it.
        const focusSelected = (get().selectedHost ?? scope.host) === scope.host ? get().selectedId : null;
        // …and so does a live agent of this host in another pane.
        const side = Object.values(get().views).filter((v) => v.hostId === scope.host && v.sessionId !== focusSelected).map((v) => v.sessionId);
        for (const id of [focusSelected, ...side]) {
          const flip = lifecycleFlip(before, sidebar, id);
          if (!flip) continue;
          if (flip === "archived") void api.unsubscribe(id!);
          void load(id!, scope.host);
        }
        const projectKey = (sidebar.projects?.projects ?? []).map((p) => p.project_id).join(",");
        if (projectKey !== lastProjectKey) {
          lastProjectKey = projectKey;
          void get().refreshServices();
        }
      } catch {
        // daemon state listener reports connectivity problems
      }
    },

    async openAgent(sessionId, hostId, opts) {
      // One copy per agent (multi-window P3): open in another window's column → that window and column take the focus.
      // An app-made open (keepUnread) never jumps windows: the router only says the agent is elsewhere (lib/windowRoute).
      if (opts ? openRouter?.(hostId, sessionId, opts) : openRouter?.(hostId, sessionId)) return;
      const hosts = get().hosts;
      // Without options the call is as before (select(id, host)). Given up (`signal`) before it is made: nothing.
      const pick = () => (opts?.signal?.aborted ? Promise.resolve() : opts ? get().select(sessionId, hostId, opts) : get().select(sessionId, hostId));
      if (!hosts || hostId === focusHost() || scopeHosts(hosts).includes(hostId)) return pick();
      await new Promise<void>((resolve) => {
        inAllDevices(() => void pick().then(resolve, resolve));
        setTimeout(resolve, 5000);
      });
    },

    async refreshAdmission(sessionId, hostId) {
      const scope = captureHost(hostId);
      const tick = ++outboxTick;
      const ledgerGeneration = ledgerSession(sessionId, hostId).generation;
      const listed = await apiOn(hostId).queueList(sessionId);
      const { items, pause, asksPaused, admission, ownerAdmission, admissionFresh } = listed;
      if (scope.current()) {
        patchSession(sessionId, { queue: items, queuePause: pause ?? null, asksPaused: asksPaused ?? null, admission: admission ?? null, ownerAdmission: ownerAdmission ?? null, admissionFresh }, hostId);
        if (ledgerOn(hostId)) mergeLedgerSnapshot(sessionId, hostId, queueListSnapshot(listed, ledgerGeneration));
        else settleOutbox(sessionId, admissionFresh === false ? null : tick, hostId);
      }
    },

    trimIdleViews() {
      const idle = new Set(idleViews(recentViews, recentLeft, Date.now(), keepAliveNow().policy.conversations.idleMin));
      const selected = get().selectedId;
      if (selected) idle.delete(viewKey(get().selectedHost ?? focusHost(), selected));
      if (!idle.size) return;
      recentViews = recentViews.filter((k) => !idle.has(k));
      for (const k of idle) recentLeft.delete(k);
      const keep = viewKeys();
      set((state) => {
        const sessions: Record<ViewKey, SessionView> = {};
        for (const k of keep) if (state.sessions[k]) sessions[k] = state.sessions[k]!;
        boundedAdd(evictedViews, Object.keys(state.sessions).filter((k) => !keep.includes(k)));
        return { sessions };
      });
      retainSessions(viewKeys());
    },

    async reloadSession(sessionId, hostId) {
      const host = hostId ?? hostOf(sessionId);
      const selected = isSelected(sessionId, host);
      if (!selected && !viewLive(sessionId, host)) return;
      // A pane's view reloads from its own host (no re-route: the pane names it); the selected agent
      // may move to the host that lists it.
      const target = selected ? agentHostFor(sessionId, host) : host;
      if (target !== host) return get().select(sessionId, target);
      void apiOn(host).unsubscribe(sessionId).catch(() => {});
      patchSession(sessionId, { loading: true, error: null }, host);
      await load(sessionId, host);
    },

    prefetchAgent(sessionId, hostId) {
      const key = viewKey(hostId, sessionId);
      dropStalePrefetches();
      const held = prefetchedBoots.get(key);
      if (held) return held.boot;
      if (loadsInFlight.has(key)) return loadsInFlight.get(key)!;
      if (get().sessions[key]) return null;
      const data = hostData(get(), hostId);
      // Its features decide the read (bounded bus); an archived agent opens from its history instead.
      if (!data || data.daemon.kind !== "connected" || !data.featuresKnown || isArchived(data.sidebar?.retired.find((r) => r.cutexSessionId === sessionId))) return null;
      const pageSize = historyPageSize(getUiPrefs().timelineTurns);
      const opts = data.features.has(BOUNDED_BUS_FEATURE) ? { boundedBus: true } : undefined;
      const scope = captureHost(hostId);
      const boot = apiOn(hostId).bootstrap(sessionId, pageSize, opts);
      // Unused or failed: its load reads again.
      boot.catch(() => {});
      prefetchedBoots.set(key, { boot, args: bootArgs(pageSize, opts), at: Date.now(), current: scope.current });
      return boot;
    },

    async warmAgent(sessionId, hostId) {
      const key = viewKey(hostId, sessionId);
      if (get().sessions[key] || loadsInFlight.has(key) || isSelected(sessionId, hostId) || viewLive(sessionId, hostId)) return false;
      const data = hostData(get(), hostId);
      if (!data || data.daemon.kind !== "connected" || !data.featuresKnown || isArchived(data.sidebar?.retired.find((r) => r.cutexSessionId === sessionId))) return false;
      if (!rememberRecent(key, "ahead")) return false;
      if (!sessionHosts.has(sessionId)) sessionHosts.set(sessionId, hostId);
      evictedViews.delete(key);
      set((state) => ({ sessions: { ...state.sessions, [key]: newView() } }));
      retainSessions(viewKeys());
      await load(sessionId, hostId).catch(() => {});
      // Not opened meanwhile: its feed closes like a view the owner left (the open refreshes it).
      if (!isSelected(sessionId, hostId) && !viewLive(sessionId, hostId)) void apiOn(hostId).unsubscribe(sessionId).catch(() => {});
      // A failed read is not kept (the open reads again).
      if (get().sessions[key]?.error && !isSelected(sessionId, hostId) && !viewLive(sessionId, hostId)) {
        recentViews = recentViews.filter((k) => k !== key);
        recentLeft.delete(key);
        set((state) => ({ sessions: withoutKey(state.sessions, key) }));
        retainSessions(viewKeys());
        return false;
      }
      return true;
    },

    async select(sessionId, hostId, opts) {
      if (opts?.signal?.aborted) return;
      const previous = get().selectedId;
      const previousHost = get().selectedHost ?? focusHost();
      // The agent's own host: the given one (or, without one, the open agent's for the same id, else the
      // focus host) unless only another host of the scope lists this id (lib/agentHostRoute).
      const host = agentHostFor(sessionId, hostId ?? (previous === sessionId ? previousHost : focusHost()), previousHost);
      set({ view: { kind: "conversation" } });
      if (!opts?.keepUnread) markSeenOn(host, sessionId);
      if (previous === sessionId && previousHost === host) {
        if (ledgerDirty.has(viewKey(host, sessionId)) || !get().inputs[viewKey(host, sessionId)]) await get().refreshInputs(sessionId, host);
        return;
      }
      const key = viewKey(host, sessionId);
      // Coming back to a recently viewed agent: show its cached timeline at once and refresh it in
      // the background (load replaces it from a fresh bootstrap) instead of "loading history".
      // Also a loaded view without a thread id, and one whose first read is still in flight (the same view, the same read);
      // a view kept stale across a host reset shows with 重新同步 until its read lands (lib/warmViews).
      const cached = get().sessions[key];
      const inFlight = loadsInFlight.get(key);
      const miss = cacheMiss(cached, { loadInFlight: !!inFlight, evicted: evictedViews.has(key), hostReset: hostResetViews.has(key) });
      const reusable = miss === null;
      evictedViews.delete(key);
      hostResetViews.delete(key);
      if (miss) reportCacheMiss(sessionId, miss);
      const opened = noteOpen(sessionId, key, cached, reusable);
      const keepConv = keepAliveNow().policy.conversations, at = Date.now();
      if (previous) recentLeft.set(viewKey(previousHost, previous), at);
      recentLeft.delete(key);
      const idle = new Set(idleViews(recentViews, recentLeft, at, keepConv.idleMin));
      recentViews = keepRecent(recentViews, key, keepConv.count, recentRank, idle);
      for (const k of [...recentLeft.keys()]) if (!recentViews.includes(k)) recentLeft.delete(k);
      idleTrim ??= setInterval(() => get().trimIdleViews(), 10 * 60_000);
      for (const [id, h] of [...sessionHosts]) if (!recentViews.includes(viewKey(h, id)) && !get().views[viewKey(h, id)]) sessionHosts.delete(id);
      sessionHosts.set(sessionId, host);
      // Live in another pane already: its view is current (no re-bootstrap).
      const live = reusable && viewLive(sessionId, host);
      // Sends of this host that failed while it was not shown (orphanedSends) are shown again.
      const restored = host !== focusHost() ? takeOrphanedSends(host) : {};
      set((state) => {
        const sessions: Record<ViewKey, SessionView> = {};
        const keep = viewKeys();
        for (const k of keep) {
          const view = k === key ? (reusable ? cached : newView()) : state.sessions[k];
          if (view) sessions[k] = view;
        }
        boundedAdd(evictedViews, Object.keys(state.sessions).filter((k) => !keep.includes(k)));
        // Quota gauges are per profile name of one host.
        return { selectedId: sessionId, selectedHost: host, sessions, ...(host !== previousHost ? { quotas: {} } : {}), ...(Object.keys(restored).length ? { outbox: mergeOrphans(state.outbox, restored) } : {}) };
      });
      ledgerIdle.delete(key);
      pruneLedgers();
      // Interaction rows live exactly as long as the cached timeline views (lib/interactionLog).
      retainSessions(viewKeys());
      // The previous agent's feed closes unless another pane still shows it.
      if (previous && (previous !== sessionId || previousHost !== host) && !viewLive(previous, previousHost)) void apiOn(previousHost).unsubscribe(previous).catch(() => {});
      if (live) return;
      // The first read still in flight: wait for it, no second one.
      // Timed off to the side: the open awaits its read exactly as before (no extra tick before callers go on).
      if (inFlight && cached?.loading) { void inFlight.finally(opened).catch(() => {}); return await inFlight; }
      const read = load(sessionId, host);
      void read.finally(opened).catch(() => {});
      await read;
    },

    async submit(text, strategy, extra = [], opts = {}) {
      const agent = agentRef(opts.sessionId, opts.hostId);
      if (!agent || (!text.trim() && extra.length === 0)) return null;
      const { id, host } = agent;
      const sidebar = sidebarOn(host);
      // Archived: read-only until restored (the composer is replaced by the archived banner).
      if (isArchived(sidebar?.retired.find((s) => s.cutexSessionId === id))) return null;
      noteOwnerMessage(host);
      if (ledgerOn(host)) {
        const key = viewKey(host, id);
        // An interrupt drops the 插话 the turn has not read; a host that sends several at once takes them along, in
        // send order before this draft (interrupt-send-many-v1). An older host keeps the draft-only interrupt.
        const session = ledgerSession(id, host);
        const steers = strategy === "interrupt" && !opts.joinDelegation && sendsManyAtOnce(featuresOn(host)) ? unreadSteers(session.records.values(), session.delivery?.turn?.turnId) : [];
        // Over the limit: refused whole (never the draft alone, never a cut selection); the composer keeps the draft.
        if (steers.length > SUBMIT_SELECTION_MAX) {
          notifyAgent(id, host, translate("interruptSend.tooMany", { max: SUBMIT_SELECTION_MAX }), "error");
          return null;
        }
        const interruptSend = steers.length ? selectionParams(steers, session.delivery) : null;
        const entry: LedgerOwnerOutbox = { inputId: opts.clientUserMessageId ?? crypto.randomUUID(), sessionId: id, hostId: host, text, extra, strategy, ...(opts.mentionGrants ? { mentionGrants: opts.mentionGrants } : {}), predictedSurface: predictedOwnerSurface({ strategy }, ledgerSession(id, host).delivery, featuresOn(host).has(OWNER_IDLE_BUSY_TIMELINE_FEATURE)), ...(opts.joinDelegation ? { joinDelegation: opts.joinDelegation } : {}), ...(interruptSend ? { interruptSend } : {}), createdAt: new Date().toISOString(), phase: "sending" };
        set(state => ({ ledgerOutbox: { ...state.ledgerOutbox, [key]: [...(state.ledgerOutbox[key] ?? []), entry] }, ledgerOwnerDrafts: { ...state.ledgerOwnerDrafts, [key]: { ...state.ledgerOwnerDrafts[key], [entry.inputId]: entry } } }));
        return sendLedgerOwner(entry, opts.joinDelegation);
      }
      // Offline agent: cutex queues the message and starts the runtime (offline-submit).
      const resource = sidebar?.active.find((s) => s.cutexSessionId === id);
      const offline = resource ? resource.runtime.status !== "online" : false;
      const startIfOffline = opts.startIfOffline !== false && !opts.joinDelegation && offline && featuresOn(host).has("offline-submit");
      const entry = newOutboxEntry(viewOn(id, host)?.timeline ?? null, { id: opts.clientUserMessageId ?? crypto.randomUUID(), text, extra, strategy, startIfOffline, joinDelegation: opts.joinDelegation, placement: placementFor(id, host, strategy, startIfOffline) });
      entry.admissionCheckpoint = viewOn(id, host)?.ownerInputCheckpoint;
      if (opts.mentionGrants) entry.mentionGrants = opts.mentionGrants;
      const scope = captureHost(host);
      if (startIfOffline && resource) {
        const key = viewKey(host, id);
        const intents = offlineStartIntents.get(key) ?? new Map();
        intents.set(entry.id, { generation: resource.runtime.runtimeGeneration, current: scope.current });
        offlineStartIntents.set(key, intents);
      }
      setOutbox(id, host, (list) => [...list, entry]);
      const sent = dispatchSend(id, entry, opts.keepFailed ?? true, scope);
      if (!opts.steerImages) return sent;
      return sent.then((result) => {
        void steerQueuedDraft(id, host, entry.id, result).catch(() => {});
        return result;
      });
    },

    async respond(requestId, reply, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const view = agent ? viewOn(agent.id, agent.host) : undefined;
      if (!agent || !view) return;
      // A stale view (kept across a host reset, or resyncing): its cards are read-only until the fresh read lands —
      // the request may be gone or belong to another runtime generation by now.
      if (view.resyncing) return;
      const { id, host } = agent;
      // Optimistic: the dock advances at once (serverRequest/resolved confirms it); the request waits
      // in `answering` and comes back only if the reply fails for a reason a retry can fix.
      const { timeline } = view;
      const key = String(requestId);
      const request = timeline.pending.get(key);
      // The identity of its row: the generation it is answered in, captured before sending.
      const generation = view.runtimeGeneration;
      const inFlight = request ? `${viewKey(host, id)}\u0000${interactionKey(generation, request.id)}` : null;
      if (inFlight) answeringKeys.add(inFlight);
      if (request) {
        timeline.pending.delete(key);
        timeline.answering.add(key);
        patchSession(id, (v) => ({ version: v.version + 1 }), host);
      }
      try {
        await apiOn(host).respond(id, view.runtimeGeneration, requestId, reply);
        // Timeline row: answered here. Upgrades an 已在别处处理 row that a resolved event wrote
        // while the reply was in flight but the reply landed anyway (event order is not guaranteed).
        if (request) {
          const turnId = requestTurnId(timeline, request);
          putInteraction(id, answeredRecord(request, reply, turnId, Date.now() / 1000, generation), host);
          refreshInteractionTurn(id, host, turnId, [800, 4000]);
        }
      } catch (e) {
        // Settled elsewhere — another client (phone, second desktop) answered first, it is gone, or
        // serverRequest/resolved arrived while the reply was in flight: never put it back.
        const failure = answerFailureOf(e);
        const resolvedMeanwhile = !!request && !timeline.answering.has(key);
        const current = viewOn(id, host)?.timeline === timeline;
        if (failure === "retry" && !resolvedMeanwhile && request && current && !timeline.pending.has(key)) {
          timeline.pending.set(key, request);
          patchSession(id, (v) => ({ version: v.version + 1 }), host);
        }
        if (failure === "stale" && current) {
          // The runtime restarted: re-read the agent (the request returns if it is still pending).
          patchSession(id, { resyncing: true }, host);
          void load(id, host);
        }
        // Another client answered first, or the request left without our reply: keep a row saying so.
        if ((failure === "resolved" || failure === "gone") && request) {
          const turnId = requestTurnId(timeline, request);
          putInteraction(id, elsewhereRecord(request, turnId, Date.now() / 1000, generation), host);
          // Answered by another client first: its saved record upgrades this row once cutex has committed it.
          refreshInteractionTurn(id, host, turnId, [1500, 6000]);
        }
        if (failure !== "retry") notifyAgent(id, host, translate(`interaction.err.${failure}`));
        else if (!resolvedMeanwhile) notifyAgent(id, host, e instanceof Error ? e.message : String(e), "error");
      } finally {
        timeline.answering.delete(key);
        if (inFlight) answeringKeys.delete(inFlight);
      }
    },

    models: {}, modelsReady: {},

    async loadModels(refresh = false, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host, key } = agent;
      // A relaunch (profile switch, native update) can change the list: key the cache by generation.
      const generation = viewOn(id, host)?.runtimeGeneration ?? 0;
      if (!refresh && get().models[key] && modelsGeneration.get(key) === generation && get().modelsReady[key] === generation) return;
      const request = (modelsRequests.get(key) ?? 0) + 1;
      modelsRequests.set(key, request);
      if (get().modelsReady[key] !== generation) set(state => ({ modelsReady: { ...state.modelsReady, [key]: null } }));
      try {
        const models = await apiOn(host).listModels(id);
        if (modelsRequests.get(key) !== request || (viewOn(id, host)?.runtimeGeneration ?? 0) !== generation) return;
        modelsGeneration.set(key, generation);
        noteCatalogNames(models.map((m) => ({ id: m.model, displayName: m.displayName })));
        set((state) => ({ models: { ...state.models, [key]: models }, modelsReady: { ...state.modelsReady, [key]: generation } }));
      } catch {
        // Cached rows may still be displayed, but cannot establish that an unlisted model is invalid.
        if (modelsRequests.get(key) === request) set(state => ({ modelsReady: { ...state.modelsReady, [key]: null } }));
      }
    },

    async updateSettings(patch, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const view = agent ? viewOn(agent.id, agent.host) : undefined;
      const threadId = view?.timeline.threadId;
      if (!agent || !view || !threadId) return false;
      const { id, host } = agent;
      const scope = captureHost(host);
      const previous = view.timeline.settings;
      view.timeline.settings = { ...(previous ?? {}), ...patch };
      patchSession(id, (v) => ({ version: v.version + 1 }), host);
      try {
        if (!scope.current()) return false;
        const result = await apiOn(scope.host).updateThreadSettings(id, threadId, patch);
        // A deferred switch (r324 Claude runtime): the running turn keeps its pair, shown until the next turn starts.
        if (scope.current() && viewOn(id, host)?.timeline === view.timeline) get().noteSettingsResult(patch, result, id, host, previous);
        // A model change on the live chat: what the list says of the models (image input above all) may follow the
        // chat's model (DSH / Kimi read it from the running runtime), so read it again — the image switch, effort
        // menu and window follow the new model at once. The runtime generation is unchanged, so nothing else would.
        if (typeof patch.model === "string" && patch.model !== previous?.model && scope.current()) void get().loadModels(true, id, host);
        return scope.current();
      } catch (error) {
        if (!scope.current() || viewOn(id, host)?.timeline !== view.timeline) return false;
        view.timeline.settings = previous;
        const message = error instanceof Error ? error.message : String(error);
        // Not available for this agent: a notice above the composer, not a broken conversation.
        if (parseUnsupported(message) !== null) {
          notifyAgent(id, host, message);
          patchSession(id, (v) => ({ version: v.version + 1 }), host);
        } else if (offlineRuntime(resourceOf(id, scope.host)?.runtime.status)) {
          // Thread settings live in the running native: with the runtime offline the change had nowhere
          // to go. A notice that says so, not an error box over the conversation.
          notifyAgent(id, host, translate("composer.offlineSettings"), "error");
          patchSession(id, (v) => ({ version: v.version + 1 }), host);
        } else {
          // A refused change (e.g. an effort the model does not offer) is a notice: the conversation
          // itself loaded fine, so no 「从「host」加载失败」 box over it (owner 2026-10-18).
          notifyAgent(id, host, translate("composer.settingsFailed", { error: message }), "error");
          patchSession(id, (v) => ({ version: v.version + 1 }), host);
        }
        return false;
      }
    },

    noteSettingsResult(patch, result, sessionId, hostId, effective) {
      const agent = agentRef(sessionId, hostId);
      const view = agent ? viewOn(agent.id, agent.host) : undefined;
      const pair = pairOf(patch);
      if (!agent || !view || !pair) return;
      const timeline = view.timeline;
      if (appliesNextTurn(result)) {
        // The effective pair stays (the optimistic values go); the asked one waits for the next turn.
        const base = effective !== undefined ? effective : timeline.settings;
        const shown: ThreadSettingsView = { ...(timeline.settings ?? {}) };
        for (const key of ["model", "effort"] as const) {
          if (!(key in pair)) continue;
          if (base && key in base) shown[key] = base[key];
          else delete shown[key];
        }
        timeline.settings = shown;
        timeline.pendingSettings = settledBy(withPending(timeline.pendingSettings, pair, timeline.activeTurnId), shown);
      } else if (timeline.pendingSettings) {
        timeline.pendingSettings = withoutFields(timeline.pendingSettings, pair);
      } else return;
      patchSession(agent.id, (v) => ({ version: v.version + 1 }), agent.host);
    },

    quotas: {},

    async loadQuota(profile, refresh = false) {
      try {
        const gauges = await apiOn(get().selectedHost ?? focusHost()).profileQuota(profile, refresh);
        set((state) => ({ quotas: { ...state.quotas, [profile]: gauges } }));
      } catch {
        // keep last known gauges
      }
    },

    async compact(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const threadId = agent ? viewOn(agent.id, agent.host)?.timeline.threadId : null;
      if (!agent || !threadId) return;
      await apiOn(agent.host).compactThread(agent.id, threadId);
    },

    async queueRemove(item, sessionId, hostId) {
      // Agent and host as of the click (a confirm dialog or a slow round trip may outlive the selection).
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host } = agent;
      // Optimistic: the row leaves at once; back (with the error) if cutex refuses.
      hideQueued(id, host, [item.queueId]);
      try {
        await apiOn(host).queueRemove(id, item.queueId, item.revision);
      } catch (e) {
        hideQueued(id, host, [item.queueId], true);
        throw e;
      } finally {
        refreshQueue(id, host);
      }
    },

    async queueTakeForEdit(item, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host } = agent;
      // As 放回输入框 (lib/queuePause): images and skills come back as composer attachments, the
      // same input items (data URL / host path cutex already holds), so a resend sends them again.
      const plan = restorePlan([], [item]);
      if (plan.keep.length) {
        notifyAgent(id, host, translate("paused.restoreKept", { n: plan.keep.length }), "error");
        return;
      }
      // The content goes to the composer at once; the removal follows. If it fails (sent or changed
      // meanwhile) the row comes back and a notice says the draft is a copy.
      insertComposerDraft(host, id, mentionRichText(host, id, plan.text), "append", plan.extra);
      void get()
        .queueRemove(item, id, host)
        .catch(() => notifyAgent(id, host, translate("queue.editFailed"), "error"));
    },

    async queueSendNow(item, sessionId, hostId, joinDelegation, options) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host } = agent;
      if (ledgerOn(host)) {
        const current = captureHostAction(host);
        const generation = ledgerSession(id, host).generation;
        const release = pinLedger(id, host);
        try {
          // A busy host is asked again quietly (lib/steerRetries): same item, same revision — never sent twice.
          const result = await runSteerRetry(host, id, item.clientUserMessageId, () => apiOn(host).queuePromote(id, item.queueId, item.revision, true, joinDelegation, options?.ifIdle ? { ifIdle: options.ifIdle } : undefined), current);
          if (current()) await mergeLedgerReply(id, host, result.result.input, generation);
        } catch (error) {
          // 取消: nothing more was sent; the message stays queued.
          if (error instanceof SteerRetryCancelled) { if (current()) notifyAgent(id, host, translate("queue.steer.retryCancelled")); return; }
          const read = current() ? await getLedgerInput(id, host, item.clientUserMessageId).then(() => true, () => false) : false;
          // Already sent, or no longer queued (404 queue_item_not_found): its state is read again above; a calm note, no error.
          const refusal = parseQueueSteerError(error instanceof Error ? error.message : String(error))?.kind;
          if (refusal === "gone") { if (current()) notifyAgent(id, host, translate("queue.steer.gone")); return; }
          // A delegation turn: the message simply waits its turn (no retry, no error).
          if (refusal === "delegationTurn") { if (current()) notifyAgent(id, host, translate("queue.steer.delegationTurn")); return; }
          // The composer stays quiet about an unknown outcome only when its 接下来 row now says so itself
          // (不确定是否送达 · 重新发送 / 放弃); an unreadable record leaves the row as it was → the notice speaks.
          const held = read && current() ? ledgerSession(id, host).records.get(item.clientUserMessageId) : undefined;
          const shown = held ? projectNextUp(held) : null;
          if (shown?.kind === "state" && shown.state === "unconfirmed") markShownInRow(error);
          throw error;
        } finally { refreshQueue(id, host); release(); }
        return;
      }
      // Keep the original row while management responds. Feedback is shared by host/session so
      // another pane cannot issue the same insert while its outcome is unknown.
      const token = beginQueueInsert(host, id, item);
      if (!token) return;
      const current = viewOn(id, host);
      const delivered = (cid: string) => (item.state === "delivered" && cid === item.clientUserMessageId) || (!!current && hasClientId(current.timeline, cid));
      reconcileQueueInsert(host, id, delivered);
      if (queueInsertByToken(host, id, token)?.state === "delivered") { settleOutbox(id, null, host); return; }
      // image-input-steering: a runtime that declares it cannot insert images refuses before any request
      // (only while a turn runs: idle, 立即发送 starts a turn with the original image).
      const imageSteering = imageSteeringOn(id, host);
      const images = hasImageInput(item.input);
      if (refusesImageSteer(imageSteering, item.input) && viewOn(id, host)?.timeline.activeTurnId) {
        finishQueueInsert(host, id, token, "rejected", translate("queue.steer.imageUnsupported"));
        return;
      }
      const input = item.input as { type: string }[];
      const entry = newOutboxEntry(viewOn(id, host)?.timeline ?? null, { id: item.clientUserMessageId, text: queueItemText({ ...item, input: input.filter((x) => x.type === "text") }), extra: input.filter((x) => x.type !== "text"), strategy: "auto", placement: placementFor(id, host, "auto", false), promoted: true });
      // The steer as sent, should cutex not know whether it landed (lib/steerOutcome: the history match).
      const probe = newPendingSteer(viewOn(id, host)?.timeline ?? emptyTimeline(), item.clientUserMessageId, entry.text, input.filter((x) => x.type === "image" || x.type === "localImage").length, null);
      // Unknown outcomes never claim that the item stayed queued, nor offer a resend at once: the
      // desktop resyncs first (resolveUnknownInsert), 再发一次 only if that cannot tell.
      const unknown = (detail: string) => {
        finishQueueInsert(host, id, token, "unknown", undefined, undefined, undefined, { detail: detail || undefined, checking: true });
        unknownInserts.set(token, { sessionId: id, host, probe, queueId: item.queueId, slow: 0, checkedAt: 0 });
        void resolveUnknownInsert(token);
      };
      try {
        const steer = featuresOn(host).has(QUEUE_STEER_FEATURE);
        const promote = () => apiOn(host).queuePromote(id, item.queueId, item.revision, steer, joinDelegation, options?.ifIdle ? { ifIdle: options.ifIdle } : undefined);
        const scope = captureHost(host);
        const promoted = steer ? await runSteerRetry(host, id, item.clientUserMessageId, promote, () => scope.current()) : await promote();
        const acceptedInput = (promoted.input ?? item.input) as { type: string }[];
        const text = queueItemText({ ...item, input: acceptedInput.filter((x) => x.type === "text") });
        const extra = acceptedInput.filter((x) => x.type !== "text");
        if (promoted.result?.disposition === "started") {
          setOutbox(id, host, (list) => confirmOutbox([...list.filter((e) => e.id !== entry.id), entry], entry.id, promoted.result, ++outboxTick));
        }
        if (promoted.result?.disposition !== "queued") hideQueued(id, host, [item.queueId]);
        const disposition = promoted.result?.disposition;
        const state = disposition === "steered" ? "inserted" : disposition === "started" ? "started" : disposition === "queued" ? "queued" : disposition === "deduplicated" ? "changed" : null;
        if (state) finishQueueInsert(host, id, token, state, undefined, promoted.clientUserMessageId, imageDeliveryOf(promoted.result));
        else unknown(`disposition: ${String(disposition)}`);
        // Install the sent id before settlement can report text-matched delivery under that id.
        trackSteer(id, host, promoted.result, promoted.clientUserMessageId, text, extra, probe);
        settleOutbox(id, null, host);
        // Its history row may have arrived while the request was in flight, under the id cutex sent.
        const sent = viewOn(id, host);
        if (sent) reconcileQueueInsert(host, id, (cid) => hasClientId(sent.timeline, cid));
      } catch (e) {
        // 取消 while a busy host was asked again: the row is a plain queued message again.
        if (e instanceof SteerRetryCancelled) { releaseQueueInsert(host, id, token); notifyAgent(id, host, translate("queue.steer.retryCancelled")); return; }
        const message = e instanceof Error ? e.message : String(e);
        const parsed = parseQueueSteerError(message);
        // A draft steered after cutex queued it (`ifIdle` fail): the turn ended first, so it simply waits
        // in the queue for its turn (cutex sends it, original image included), not a refusal.
        if (options?.ifIdle === "fail" && parsed?.kind === "noActiveTurn") {
          finishQueueInsert(host, id, token, "queued");
          return;
        }
        // A transport failure (no cutex answer) or cutex's own outcome-unknown: resynced, never resent.
        if (!parsed || parsed.kind === "outcomeUnknown" || parsed.kind === "unrecognized") return unknown(parsed ? parsed.detail : rawErrorText(message));
        const state = parsed.kind === "changed" || parsed.kind === "gone" ? "changed" : "rejected";
        // The row says it plainly; a native refusal's own words go to its 详情 tooltip.
        finishQueueInsert(host, id, token, state, state === "changed" ? undefined : queueSteerNotice(message, translate, { images, imageSteering }) ?? translate("queue.insert.rejected"), undefined, undefined, { detail: queueSteerRaw(message) || undefined });
      } finally {
        // History may have arrived before this attempt began or while a refusal was in flight.
        // A proven delivery must never leave a stale "insert rejected / delegation busy" receipt.
        settleOutbox(id, null, host);
        refreshQueue(id, host);
      }
    },

    async queueInsertDecide(token, choice, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host } = agent;
      const feedback = queueInsertByToken(host, id, token);
      if (feedback?.state !== "unknown") return;
      if (choice === "delivered" || choice === "forget") {
        forgetUnknown(token);
        if (choice === "delivered") markQueueInsertDelivered(host, id, token);
        // Hidden, not forgotten: the same message still cannot be 插话 again from this desktop by accident.
        else dismissQueueInsert(host, id, token);
        return;
      }
      // 再发一次: still listed in cutex's queue = it never went (a plain queued row again, no second copy);
      // an unreadable queue sends nothing (it may still be there).
      const scope = captureHost(host);
      const listed = await apiOn(host).queueList(id).catch(() => null);
      if (!scope.current() || queueInsertByToken(host, id, token)?.state !== "unknown") return;
      if (!listed?.items) {
        notifyAgent(id, host, translate("queue.insert.resendUnreadable"), "error");
        return;
      }
      forgetUnknown(token);
      clearQueueInsert(host, id, token);
      if (listed.items.some((q) => q.clientUserMessageId === feedback.item.clientUserMessageId)) {
        refreshQueue(id, host);
        return;
      }
      // A NEW message (new clientUserMessageId): the first one's fate stays its own.
      const input = feedback.item.input as { type: string }[];
      const entry = newOutboxEntry(viewOn(id, host)?.timeline ?? null, { id: crypto.randomUUID(), text: mentionRichText(host, id, queueItemText({ ...feedback.item, input: input.filter((x) => x.type === "text") })), extra: input.filter((x) => x.type !== "text"), strategy: "auto", placement: placementFor(id, host, "auto", false) });
      setOutbox(id, host, (list) => [...list, entry]);
      await dispatchSend(id, entry, true, scope).catch(() => {});
    },

    async queueMergeInsert(items, sessionId, hostId, joinDelegation) {
      const agent = agentRef(sessionId, hostId);
      const plan = planQueueMerge(items);
      if (!agent || !plan) return;
      const { id, host } = agent;
      if (ledgerOn(host)) {
        // Never merge behind an image-carrying first message: cutex could not send the result (shared/queueMerge).
        if (carrierHasImages(plan.items)) return;
        const current = captureHostAction(host);
        const initial = ledgerSession(id, host);
        const release = pinLedger(id, host);
        try {
          const merged = await apiOn(host).queueMerge(id, { items: plan.items.slice(0, 20).map(item => ({ queueId: item.queueId, expectedRevision: item.revision })) });
          if (!current()) return;
          const session = ledgerSession(id, host);
          if (initial.generation !== session.generation || initial.epoch !== session.epoch) return;
          // A merge retains the carrier id, but its full body/attachments have changed. Preview
          // can still contain only the old first message until the native echo arrives.
          const key = viewKey(host, id);
          const carrierId = merged.item.clientUserMessageId;
          const body: LedgerOwnerOutbox = { inputId: carrierId, sessionId: id, hostId: host,
            text: mergedText(merged.item.input), extra: merged.item.input.filter(part => (part as { type?: string }).type !== "text") as ExtraInput[],
            strategy: "queue", createdAt: merged.item.createdAt, phase: "sending" };
          set(state => {
            const drafts = { ...state.ledgerOwnerDrafts[key], [carrierId]: body };
            for (const record of merged.inputs) if (record.state === "superseded" && record.supersededBy === carrierId) delete drafts[record.inputId];
            return { ledgerOwnerDrafts: { ...state.ledgerOwnerDrafts, [key]: drafts } };
          });
          if (initial.epoch && initial.epoch === session.epoch && initial.generation === session.generation && merged.inputs.length) {
            mergeLedgerSnapshot(id, host, { ledgerEpoch: initial.epoch, stateRevision: Math.max(...merged.inputs.map(input => input.stateRevision)), records: merged.inputs, coverage: { kind: "partial" }, generation: initial.generation });
          } else await get().refreshInputs(id, host);
          if (current() && ledgerSession(id, host).generation === initial.generation) await get().queueSendNow(merged.item, id, host, joinDelegation);
        } catch (error) {
          // A lost merge reply cannot authorize another merge or insert. Reconcile only.
          if (current()) await Promise.all(plan.items.map(item => getLedgerInput(id, host, item.clientUserMessageId).catch(() => {})));
          throw error;
        } finally { refreshQueue(id, host); release(); }
        return;
      }
      const carrier = plan.items[0]!;
      const ids = plan.items.map((i) => i.queueId);
      // Optimistic: the merged rows leave the queue and one insert shows (the first item's id).
      const extra = plan.input.filter((x) => (x as { type?: string }).type !== "text");
      const entry = newOutboxEntry(viewOn(id, host)?.timeline ?? null, { id: carrier.clientUserMessageId, text: mergedText(plan.input), extra, strategy: "auto", placement: placementFor(id, host, "auto", false), promoted: true });
      hideQueued(id, host, ids);
      setOutbox(id, host, (list) => [...list.filter((e) => e.id !== entry.id), entry]);
      try {
        const merged = await apiOn(host).queueMergeInsert(id, plan.items.map((i) => ({ queueId: i.queueId, revision: i.revision })), featuresOn(host).has(QUEUE_STEER_FEATURE), joinDelegation);
        const text = mergedText(merged.input);
        const sent = merged.input.filter((x) => (x as { type?: string }).type !== "text");
        setOutbox(id, host, (list) => confirmOutbox(list, entry.id, merged.result, ++outboxTick));
        trackSteer(id, host, merged.result, merged.clientUserMessageId, text, sent);
        settleOutbox(id, null, host);
        // Items that changed meanwhile were left out: shown again (they are still queued).
        if (merged.skipped.length) hideQueued(id, host, merged.skipped, true);
        notifyAgent(id, host, translate("queue.merge.toast", { n: merged.merged.length }));
        if (merged.skipped.length) notifyAgent(id, host, translate("queue.merge.skipped", { n: merged.skipped.length }));
      } catch (e) {
        setOutbox(id, host, (list) => removeOutbox(list, entry.id));
        hideQueued(id, host, ids, true);
        throw new Error(queueMergeNotice(e instanceof Error ? e.message : String(e), translate, { images: hasImageInput(plan.input), imageSteering: imageSteeringOn(id, host) }));
      } finally {
        refreshQueue(id, host);
      }
    },

    async queueMove(item, before, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const admission = agent ? viewOn(agent.id, agent.host)?.admission : null;
      if (!agent || !admission) return;
      const { id, host } = agent;
      const next = applyMove(admission, item.queueId, before);
      if (next === admission) return;
      // Optimistic: the row takes its new place at once; back to the old order if cutex refuses.
      patchSession(id, { admission: next }, host);
      try {
        const result = await apiOn(host).queueMove(id, item.queueId, admission.orderRevision ?? admission.revision, before);
        if (result?.admission && viewOn(id, host)?.admission === next) patchSession(id, { admission: result.admission }, host);
      } catch (e) {
        if (viewOn(id, host)?.admission === next) patchSession(id, { admission }, host);
        const kind = parseQueueMoveError(e instanceof Error ? e.message : String(e));
        if (kind === null) throw e;
        throw Object.assign(new Error(translate(QUEUE_MOVE_NOTICES[kind])), { moveRefusal: kind });
      } finally {
        refreshQueue(id, host);
      }
    },

    async queueYield(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host } = agent;
      try {
        const result = await apiOn(host).queueYield(id);
        if (result?.admission) patchSession(id, { admission: result.admission }, host);
      } finally {
        if (ledgerOn(host)) await get().refreshInputs(id, host);
        refreshQueue(id, host);
      }
    },

    async interruptAndSendSteers(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host } = agent;
      if (ledgerOn(host)) {
        const session = ledgerSession(id, host);
        // The unread 插话 of the running turn: all of them on a host that sends several at once (the row action
        // expands from the first), one alone on any host. Several on an older host: it cannot take them in one
        // interrupt, and one at a time would interrupt the turn the first one started — said, nothing is sent.
        const steers = unreadSteers(session.records.values(), session.delivery?.turn?.turnId);
        if (steers.length > 1 && !sendsManyAtOnce(featuresOn(host))) throw new Error(translate("interruptSend.oneAtATime"));
        const eligible = steers.length ? steers : [...session.records.values()].filter(record => record.kind === "owner" && record.actions?.includes("interruptSend"));
        // Without an unread 插话, a grouped shortcut must not guess which of several offered inputs to interrupt, or
        // silently perform only the stop half.
        if (!steers.length && eligible.length !== 1) throw new Error(translate("queue.insert.unknown"));
        await get().interruptSendInput(id, eligible[0]!.inputId, host);
        return;
      }
      const view = viewOn(id, host);
      const turnId = view?.timeline.activeTurnId;
      if (!view?.timeline.threadId || !turnId) return;
      if (!(steersOf(id, host) ?? []).some((p) => p.turnId === turnId && p.state === "waiting")) return;
      // With queue-pause: stop + merge (interruptAndSend), for any pane showing this agent.
      if (featuresOn(host).has("queue-pause")) return void (await get().interruptAndSend("", [], id, host));
      const consentKey = resendTurnKey(host, id, turnId), consent = {};
      resendTurns.set(consentKey, consent);
      try {
        await apiOn(host).interrupt(id, view.timeline.threadId, turnId);
      } catch (e) {
        if (resendTurns.get(consentKey) === consent) resendTurns.delete(consentKey);
        throw e;
      }
    },

    queueHandoff: {},

    async interruptAndSend(text, extra, sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const view = agent ? viewOn(agent.id, agent.host) : undefined;
      const turnId = view?.timeline.activeTurnId ?? null;
      if (!agent || !view) return false;
      const { id, host, key } = agent;
      const scope = captureHost(host);
      const daemon = apiOn(scope.host);
      const restoreTail = restoreUnsent(scope, id, text, extra);
      // The daemon owns interrupt + admission as one operation. While held it
      // must retain stop/delegation protection; a client-side stop/resume would
      // open a gap for other inputs and could duplicate accepted steers.
      if (ledgerOn(host)) {
        if (!text.trim() && !extra.length) return false;
        await get().submit(text, "interrupt", extra, { sessionId: id, hostId: host });
        // The draft has transferred to either O0 or cutex even when the POST reply was lost.
        return true;
      }
      const features = featuresOn(host);
      const waiting = (steersOf(id, host) ?? []).filter((p) => p.turnId === turnId && (p.state ?? "waiting") === "waiting");
      const heldAdmission = features.has("owner-admission-held-v1") || features.has("ownerAdmissionHeldV1");
      const existingOnly = heldAdmission && !text.trim() && extra.length === 0 && !!turnId && waiting.length > 0;
      // LEGACY(input-ledger-v1): held admission owns NEW drafts. The pending-row action has no
      // new draft, so it must stop/check the existing inputs instead of returning without an RPC.
      if (heldAdmission && !existingOnly) {
        if (text.trim() || extra.length) void get().submit(text, turnId ? "interrupt" : "auto", extra, { sessionId: id, hostId: host }).catch(() => {});
        return true;
      }
      if (!turnId || waiting.length === 0 || !featuresOn(scope.host).has("queue-pause")) {
        // Optimistic send: a failure stays visible on the message itself (retry / edit / discard).
        if (text.trim() || extra.length) void get().submit(text, turnId ? "interrupt" : "auto", extra, { sessionId: id, hostId: host }).catch(() => {});
        return true;
      }
      // Take the steers out of the panel first so the turn's end does not report them undelivered.
      // They show up at once as one pending message (merged with `text`) at the end of the timeline;
      // its text is corrected below if the native recorded some of them before the stop.
      const ids = new Set(waiting.map((p) => p.id));
      setSteers(id, host, (list) => list.filter((p) => !ids.has(p.id)));
      const outboxId = crypto.randomUUID();
      // Not sent yet: 正在停止当前回合… until the stop returns, then 正在核对… (lib/outbox stage).
      const merged = newOutboxEntry(view.timeline, { id: outboxId, text: interruptSendText(waiting, text), extra: [...waiting.flatMap((p) => p.extra ?? []), ...extra], strategy: "auto", placement: "turn", stage: "stopping" });
      setOutbox(id, host, (list) => [...list, merged]);
      const wasPaused = !!view.queuePause;
      set((state) => ({ queueHandoff: { ...state.queueHandoff, [key]: true } }));
      // A non-focus host's connection replaced meanwhile (the focus did not change, so nothing reset
      // this agent's send state): take back what this operation put there instead of leaving the merged
      // message at 正在停止… forever (hasUnlandedTurn would read the agent as busy) and its steers gone.
      // Never dispatched: the message leaves; its steers go back to their section while the store
      // still holds this agent's view on that host (they settle against the new connection), else their
      // text goes back into the composer draft of that host's agent. Dispatched with unknown acceptance:
      // a failed row (retry is deduped by its id) — or, the view gone, dispatchSend's stashed copy alone.
      // A focus change resets that state itself (left untouched, as before).
      const focusAtStart = focusHost();
      /** `restore`: puts the unsent tail back into the composer (after the steers, in their order). */
      const stale = (restore: () => void = () => {}) => {
        if (scope.host === focusAtStart || focusHost() !== focusAtStart) { restore(); return false; }
        const ours = !!viewOn(id, scope.host);
        const entry = outboxOf(id, host)?.find((e) => e.id === outboxId);
        const unsent = !!entry && entry.dispatchedAt === undefined;
        if (unsent) {
          setOutbox(id, host, (list) => removeOutbox(list, outboxId));
          if (ours) setSteers(id, host, (list) => [...waiting.filter((p) => !list.some((q) => q.id === p.id)), ...list]);
          else {
            const steerText = interruptSendText(waiting, "");
            const steerExtra = waiting.flatMap((p) => p.extra ?? []);
            if (steerText || steerExtra.length) insertComposerDraft(scope.host, id, steerText, "append", steerExtra);
          }
        }
        restore();
        if (!unsent && entry?.state === "sending") setOutbox(id, host, (list) => (ours ? failOutbox(list, outboxId, staleHost().message, true) : removeOutbox(list, outboxId)));
        set((state) => ({ queueHandoff: { ...state.queueHandoff, [key]: false } }));
        return false;
      };
      try {
        // cutex pauses the queue before interrupting, so nothing queued can start in between.
        let stop;
        try {
          stop = await daemon.stopTurn(id);
          if (!scope.current()) return stale(restoreTail);
          if (existingOnly && stop.interruptedTurnId !== turnId) throw new Error(translate("queue.insert.unknown"));
        } catch (e) {
          if (!scope.current()) return stale(restoreTail);
          setSteers(id, host, (list) => [...waiting, ...list]);
          // Not stopped: the steers are back in their section, the new text back in the composer.
          setOutbox(id, host, (list) => removeOutbox(list, outboxId));
          restoreTail();
          throw e;
        }
        setOutbox(id, host, (list) => setOutboxStage(list, outboxId, "checking"));
        // Exactly the steers the native dropped (those it recorded first are not re-sent). They all
        // belong to the stopped turn, the newest one: a short page is enough (a 10-turn read took
        // seconds right after an abort, docs/research/send-latency-r233-20261014.md).
        let recorded = new Set<string>();
        try {
          const boot = await daemon.bootstrap(id, INTERRUPT_STEER_CHECK_TURNS);
          if (!scope.current()) return stale(restoreTail);
          const checked = boot?.native ? timelineFromThreadRead(boot.native.result) : null;
          const thread = (boot?.native?.result as { thread?: { id?: string; turns?: { id: string; items?: unknown[]; itemsView?: string }[] } } | undefined)?.thread;
          const stopped = thread?.turns?.find(turn => turn.id === turnId);
          if (existingOnly && (thread?.id !== view.timeline.threadId || !Array.isArray(stopped?.items)
            || (stopped.itemsView !== undefined && stopped.itemsView !== "full")
            || !checked?.turns.some(turn => turn.id === turnId && turn.status !== "inProgress"))) throw new Error("stopped turn history unavailable");
          if (checked) recorded = recordedSteers(waiting, checked);
        } catch {
          if (existingOnly) {
            // No history proof means no permission to copy an accepted/offered input. Keep the
            // originals visible for read-only recheck, including when the read omits this turn.
            setOutbox(id, host, list => removeOutbox(list, outboxId));
            setSteers(id, host, list => [...waiting.map(p => ({ ...p, state: "checking" as const, checkFailed: true })), ...list.filter(p => !ids.has(p.id))]);
            restoreTail();
            notifyAgent(id, host, translate("queue.insert.unknown"), "error");
            return false;
          }
          // Older compatibility behavior outside the held-admission pending-row correction.
        }
        if (!scope.current()) return stale(restoreTail);
        reconcileQueueInsert(host, id, (cid) => recorded.has(cid));
        const dropped = waiting.filter((p) => !recorded.has(p.id));
        const sent = await sendMergedSteers(id, host, dropped, { text, extra }, outboxId, scope, restoreTail);
        if (!scope.current()) return stale();
        // Interrupt-and-send does not pause: continue the queue after the new turn.
        // Only the owner queue: with asks-pause-v2 a stop never pauses delegations (and the new message
        // would clear an owner asks pause anyway); older daemons resume both here, as before.
        if (sent && stop.paused && !stop.alreadyPaused && !wasPaused) await daemon.queueResume(id);
        return sent;
      } finally {
        if (scope.current()) {
          set((state) => ({ queueHandoff: { ...state.queueHandoff, [key]: false } }));
          refreshQueue(id, host);
        }
      }
    },

    async resumePaused(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const view = agent ? viewOn(agent.id, agent.host) : undefined;
      if (!agent || !view) return;
      const { id, host } = agent;
      // A project pause holds the member: cutex ignores a queue resume, so say why instead of doing nothing.
      projectHoldCheck(get(), host, id);

      const scope = captureHost(host);
      if (ledgerOn(host)) { await apiOn(host).queueResume(id); await get().refreshInputs(id, host); refreshQueue(id, host); return; }
      const { steers } = pausedOf(id, host);
      if (steers.length) {
        const ids = new Set(steers.map((p) => p.id));
        setSteers(id, host, (list) => list.filter((p) => !ids.has(p.id)));
        if (!(await sendMergedSteers(id, host, steers))) return;
      }
      // Owner queue only on asks-pause-v2 (delegations have their own 继续委托); older daemons
      // resume the asks together with it, as before.
      if (!scope.current()) return;
      // A stop hold (stop-holds-ridealongs) is released by a queue resume too, even with nothing queued.
      if (view.queuePause || stopHeld(view.asksPaused)) await apiOn(scope.host).queueResume(id);
      if (scope.current()) refreshQueue(id, host);
    },

    async pauseAsks(id, hostId) {
      const host = hostId ?? hostOf(id);
      if (!featuresOn(host).has("asks-pause-v2")) return;
      const { asksPaused } = await apiOn(host).asksPause(id);
      patchSession(id, { asksPaused }, host);
    },

    async resumeAsks(id, hostId) {
      const host = hostId ?? hostOf(id);
      if (!featuresOn(host).has("asks-pause-v2")) return;
      projectHoldCheck(get(), host, id);
      const { asksPaused } = await apiOn(host).asksResume(id);
      patchSession(id, { asksPaused }, host);
    },

    async restorePaused(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host } = agent;
      const paused = pausedOf(id, host);
      const planned = restorePlan(paused.steers, paused.items);
      const removed = await removeQueued(id, host, planned.take);
      const plan = restorePlan(paused.steers, removed);
      const ids = new Set(plan.steerIds);
      setSteers(id, host, (list) => list.filter((p) => !ids.has(p.id)));
      if (plan.text || plan.extra.length) insertComposerDraft(host, id, plan.text, "append", plan.extra);
      const failed = planned.take.length - removed.length;
      if (planned.keep.length) notifyAgent(id, host, translate("paused.restoreKept", { n: planned.keep.length }), "error");
      else if (failed > 0) notifyAgent(id, host, translate("paused.restoreFailed", { n: failed }), "error");
    },

    async discardPaused(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      if (!agent) return;
      const { id, host } = agent;
      const paused = pausedOf(id, host);
      const ids = new Set(paused.steers.map((p) => p.id));
      setSteers(id, host, (list) => list.filter((p) => !ids.has(p.id)));
      await removeQueued(id, host, paused.items);
    },

    async interrupt(sessionId, hostId) {
      const agent = agentRef(sessionId, hostId);
      const view = agent ? viewOn(agent.id, agent.host) : undefined;
      const turnId = view?.timeline.activeTurnId;
      if (!agent || !view?.timeline.threadId || !turnId) return;
      const { id, host } = agent;
      // 停止 = 全部暂停: cutex pauses the queue, then interrupts (no auto-send afterwards).
      if (featuresOn(host).has("queue-pause")) {
        await apiOn(host).stopTurn(id);
        refreshQueue(id, host);
        return;
      }
      await apiOn(host).interrupt(id, view.timeline.threadId, turnId);
    },
  };
}));
// 个人助理 names (lib/paNames): when a host's PA list changes, its agents still under cutex's placeholder name (or the
// name this app showed for the PA before it was renamed) show the PA's name at once, without waiting for the next list.
usePaAgentsVersion.subscribe(() => {
  const app = useApp.getState();
  for (const { hostId, sessionId } of paHostKeys().agents.values()) {
    const session = sessionId ? sidebarOf(app, hostId)?.active.find((x) => x.cutexSessionId === sessionId) : undefined;
    const name = session && paShownName(hostId, session);
    if (name) app.patchSessionResource(session.cutexSessionId, hostId, { displayName: name });
  }
});

// Pending inserts are kept across restarts (lib/pendingSteerStore).
useApp.subscribe((s, prev) => {
  if (s.pendingSteers !== prev.pendingSteers) savePendingSteers(s.pendingSteers);
});

// Closing the Settings Shelf ends a live edit (在主界面调整) where it is.
useSettingsShelf.subscribe((s, prev) => {
  if (prev.open && !s.open && useApp.getState().customize) useApp.setState({ customize: null });
});

/**
 * The owner is looking at this agent now (notifications stay quiet, a turn end leaves no unread mark):
 * a focused window showing it — the focused conversation (the selection), any other conversation pane
 * on screen (panes step 2: 「在看」 is a set) or its side page on screen (`views[…].visible`).
 */
export function looksAt(s: Pick<AppState, "selectedId" | "selectedHost" | "hosts" | "view" | "views">, hostId: string, id: string): boolean {
  if (!appHasFocus() || s.view.kind !== "conversation") return false;
  // Folded to its strip / 只看 Shelf (docs/design/002, owner 2026-10-22): not looked at, even when selected.
  if (isFoldedConversation(hostId, id)) return false;
  if (s.selectedId === id && hostId === (s.selectedHost ?? s.hosts?.active ?? "local")) return true;
  const key = viewKey(hostId, id);
  // On screen in the window the owner is in (multi-window P3), not only in another one.
  return !!s.views[key]?.visible && shownInActiveWindow(key);
}

/** Interrupt + brief "interrupted" feedback (stop button, Esc in the composer). */
export async function interruptWithFeedback(t: (key: "composer.interrupted" | "composer.interrupting") => string, sessionId?: string, hostId?: string): Promise<void> {
  const app = useApp.getState();
  // The notices go to the conversation showing that agent (panes step 2).
  const agent = sessionId && hostId ? { hostId, sessionId } : undefined;
  // Feedback at once; the stop takes a round trip (slow over SSH).
  app.notify(t("composer.interrupting"), "info", agent);
  try {
    await app.interrupt(sessionId, hostId);
    app.notify(t("composer.interrupted"), "info", agent);
  } catch (e) {
    app.notify(e instanceof Error ? e.message : String(e), "error", agent);
  }
}

// Pins are a per-device view preference (DESIGN §4.12), not cutex state. Stored per host (host keys,
// lib/hostKeys; legacy bare ids until a host claims them); `pinned` is the shown host's.
const PIN_KEY = "cutex-desktop.pinned";
export function localPinnedKeys(): string[] { return readLocalPins(); }
export function refreshLayoutPins(): void {
  const pinned = loadPinned();
  const prev = useApp.getState().pinned;
  if (pinned.size !== prev.size || [...pinned].some(p => !prev.has(p))) useApp.setState({ pinned });
}
function storedPins(): string[] { return layoutStore()?.local()?.pinned ?? readLocalPins(); }
function readLocalPins(): string[] {
  try {
    const raw = localStorage.getItem(PIN_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function storePins(list: readonly string[]): void {
  const layout = layoutStore(); const local = layout?.local();
  if (local) layout?.edit(local, { ...local, pinned: [...list] });
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify(list));
  } catch {
    // storage unavailable: pins last for this window only
  }
}
function loadPinned(): Set<string> {
  return new Set(projectList(storedPins(), keyFocus()));
}
/** Pinned agents of any host (the store's `pinned` is the focus host's; re-read when it changes). */
export function pinnedOn(hostId: string): Set<string> {
  return new Set(projectList(storedPins(), hostId));
}

// ---------- per-host reads (multi-host P1) ----------

type HostReadSource = Pick<AppState, "hosts" | "sidebar" | "features" | "byHost">;
const focusOf = (s: Pick<AppState, "hosts">) => s.hosts?.active ?? "local";

/** The sidebar snapshot of a host: the focus host's top-level one, else its slice's (null: not followed). */
/**
 * Whether any listed agent (any host, active or retired) other than `except` wears avatar `value`; true when a
 * host's list is not loaded (unknown counts as in use: a picture is never removed on a guess).
 */
export function pictureInUse(s: AppState, value: string, except: string): boolean {
  const hosts = s.hosts?.hosts.map((h) => h.id) ?? [];
  const ids = hosts.length ? hosts : [focusOf(s)];
  for (const hostId of ids) {
    const sidebar = sidebarOf(s, hostId);
    if (!sidebar) return true;
    for (const row of [...sidebar.active, ...sidebar.retired]) if (row.cutexSessionId !== except && row.avatar?.kind === "icon" && row.avatar.value === value) return true;
  }
  return false;
}

/**
 * Throws 「项目已暂停」 when a project pause holds the member (shared/projectPause): the queue's and the delegations'
 * resume cannot lift it — only 恢复项目 can (lib/projectPause) — so the caller's error path says so.
 */
function projectHoldCheck(s: HostReadSource, hostId: string, sessionId: string): void {
  const snapshot = sidebarOf(s, hostId);
  const first = projectPauseReasons(snapshot?.active.find((r) => r.cutexSessionId === sessionId))[0];
  if (!first) return;
  const name = (snapshot?.projects?.projects ?? []).find((p) => p.project_id === first.projectId)?.presentation?.display_name || first.projectId;
  throw new Error(translate("projectPause.blocked", { project: name }));
}

export function sidebarOf(s: HostReadSource, hostId: string | null | undefined): SidebarSnapshot | null {
  if (!hostId || hostId === focusOf(s)) return s.sidebar;
  return s.byHost[hostId]?.sidebar ?? null;
}

/** The name the owner knows a sender id by on `hostId` (undefined: the sidebar does not hold it; lib/activity). */
function shownSenderOn(hostId: string): (id: string) => string | undefined {
  return (id) => {
    const sidebar = sidebarOf(useApp.getState(), hostId);
    return (sidebar?.active.find((r) => r.cutexSessionId === id) ?? sidebar?.retired.find((r) => r.cutexSessionId === id))?.displayName;
  };
}

/** The cutex capabilities of a host (empty when not followed / not loaded). */
export function featuresOf(s: HostReadSource, hostId: string | null | undefined): ReadonlySet<string> {
  if (!hostId || hostId === focusOf(s)) return s.features;
  return s.byHost[hostId]?.features ?? EMPTY_FEATURES;
}
const EMPTY_FEATURES: ReadonlySet<string> = new Set();

/** The host of the selected agent (the focus host when none is selected). */
/** The agent of `hostId` the owner viewed last (this run; null = none viewed). */
export function recentAgentOn(hostId: string): string | null {
  const key = recentViews.find((k) => isViewOf(k, hostId));
  return key ? viewKeyParts(key).sessionId : null;
}

export function agentHost(s: Pick<AppState, "hosts" | "selectedHost">): string {
  return s.selectedHost ?? focusOf(s);
}

/** The selected agent's host's sidebar snapshot (its resource, project, host row). */
export function selectedSidebar(s: HostReadSource & Pick<AppState, "selectedHost">): SidebarSnapshot | null {
  return sidebarOf(s, agentHost(s));
}

/** The selected agent's host's capabilities. */
export function selectedFeatures(s: HostReadSource & Pick<AppState, "selectedHost">): ReadonlySet<string> {
  return featuresOf(s, agentHost(s));
}

/**
 * COMPATIBILITY (panes step 1c): the host a bare session id means — the host of its latest view the
 * store holds (the focus host when none). Prefer passing the host you know (a conversation scope's,
 * a side page's) to `viewOf`.
 */
export function viewHostOf(sessionId: string): string {
  return viewHostIn(useApp.getState(), sessionId);
}

/** `viewHostOf` for a selector's state. */
export function viewHostIn(s: Pick<AppState, "hosts">, sessionId: string): string {
  return sessionHostOf(sessionId, focusOf(s));
}

/** An agent's view on a host (views are keyed by host + id, lib/viewKey); undefined when the store holds none. */
export function viewOf(s: Pick<AppState, "sessions">, hostId: string, sessionId: string): SessionView | undefined {
  return s.sessions[viewKey(hostId, sessionId)];
}

/** COMPATIBILITY: the view a bare session id means now (on `viewHostOf`'s host). Prefer `viewOf` with the host. */
export function sessionViewOf(s: Pick<AppState, "sessions" | "hosts">, sessionId: string): SessionView | undefined {
  return s.sessions[viewKey(viewHostIn(s, sessionId), sessionId)];
}

/** The store's agent views of one host, by session id (`sessions` holds the views of every host). */
export function hostSessionViews(sessions: Readonly<Record<ViewKey, SessionView>>, hostId: string): Record<string, SessionView> {
  const out: Record<string, SessionView> = {};
  for (const [key, view] of Object.entries(sessions)) if (isViewOf(key, hostId)) out[viewKeyParts(key).sessionId] = view;
  return out;
}

/** The store's agent views of the focus host only, by session id (`sessions` may also hold agents of other hosts). */
export function focusSessionViews(s: Pick<AppState, "hosts" | "sessions">): Record<string, SessionView> {
  return hostSessionViews(s.sessions, focusOf(s));
}

/**
 * Daemon calls about an agent the store holds a view of: its own host (the focus host's `api`, or
 * `apiFor` for an agent opened from another host in the scope). Components calling cutex for the open
 * agent use this instead of `api`.
 */
export function sessionApi(sessionId: string): DaemonApi {
  const focus = focusOf(useApp.getState());
  const host = sessionHostOf(sessionId, focus);
  return host === focus ? api : apiFor(host);
}

/** Daemon calls of a host: the focus host's `api` (focus-fenced), another host's `apiFor`. */
export function hostApi(hostId: string): DaemonApi {
  return hostId === focusOf(useApp.getState()) ? api : apiFor(hostId);
}
function savePinned(pinned: Set<string>): void {
  storePins(writeList(storedPins(), [...pinned], keyFocus()));
}
/** Stored pins changed by a claim / expiry: the shown ones follow (a legacy pin another host claimed leaves). */
function storeClaimedPins(list: readonly string[]): void {
  storePins(list);
  useApp.setState({ pinned: loadPinned() });
}
registerHostKeyed({
  claim(hostId, ids) {
    const list = storedPins();
    const next = claimList(list, hostId, (id) => ids.has(id));
    if (next !== list) storeClaimedPins(next);
  },
  dropLegacy() {
    const list = storedPins();
    const next = dropLegacy(list);
    if (next !== list) storeClaimedPins(next);
  },
});
/** Agents waiting for the owner per host (the focus host and those outside the scope), from their host feeds (trackWaiting): agent → request id → method. */
const waitingByHost = new Map<string, Map<string, Map<string, string>>>();
function waitingRecord(hostId: string): Record<string, string[]> {
  return Object.fromEntries([...(waitingByHost.get(hostId) ?? [])].map(([agent, ids]) => [agent, [...ids.keys()]]));
}
/** A host-feed event ended pending requests of a timeline (serverRequest/resolved, or its turn ended): drop them. */
function dropEndedRequests(pending: Map<string, unknown>, envelope: EventEnvelope, turnEnded: boolean): boolean {
  if (turnEnded) {
    pending.clear();
    return true;
  }
  if (envelope.native?.message.method !== "serverRequest/resolved") return false;
  const requestId = (envelope.native.message.params as { requestId?: unknown } | undefined)?.requestId;
  return requestId !== undefined && pending.delete(String(requestId));
}
/** The same agents → the methods of their pending requests (store `hostWaiting`). */
function waitingMethods(hostId: string): Record<string, string[]> {
  return Object.fromEntries([...(waitingByHost.get(hostId) ?? [])].map(([agent, ids]) => [agent, [...ids.values()]]));
}
function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}
function withoutKeys<T>(record: Record<string, T>, keys: readonly string[]): Record<string, T> {
  if (!keys.some((key) => key in record)) return record;
  const next = { ...record };
  for (const key of keys) delete next[key];
  return next;
}
/** Seed / refresh previews from the server-side projection unless something newer was seen live. */
function activityOf(sidebar: SidebarSnapshot | null, current: Record<string, ActivityPreview>): Record<string, ActivityPreview> {
  const activity = { ...current };
  for (const s of [...(sidebar?.active ?? []), ...(sidebar?.retired ?? [])]) {
    const seeded = previewFromResource(s);
    const live = activity[s.cutexSessionId];
    if (seeded && (!live || seeded.at > live.at)) activity[s.cutexSessionId] = seeded;
  }
  return activity;
}

/** Resolves with the session's native thread id once known (plan mode / goal need it), or null after `ms`. */
function waitForThread(hostId: string, sessionId: string, ms = 15_000): Promise<string | null> {
  const current = () => viewOf(useApp.getState(), hostId, sessionId)?.timeline.threadId ?? null;
  if (current()) return Promise.resolve(current());
  return new Promise((resolve) => {
    let finished = false;
    const done = (value: string | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      unsubscribe();
      resolve(value);
    };
    const timer = setTimeout(() => done(current()), ms);
    const unsubscribe = useApp.subscribe(() => {
      const id = current();
      if (id) done(id);
    });
  });
}

/**
 * First message of a draft chat: create the session with the draft's choices, set plan mode and the
 * goal, then send the drafts in order (lib/pendingChat). Messages typed meanwhile are picked up by
 * the loop. A failure keeps what is left (a created session is reused by the retry) and brings the
 * draft page back so the error and retry are visible.
 */
async function createPendingChat(current: () => boolean, finish: () => void): Promise<void> {
  if (!current() || !useApp.getState().pendingChat) return;
  useApp.setState({ creatingChat: true });
  const patch = (fn: (p: PendingChatState) => Partial<PendingChatState>) =>
    useApp.setState((state) => ({ pendingChat: state.pendingChat && { ...state.pendingChat, ...fn(state.pendingChat) } }));
  let selected = false;
  try {
    for (;;) {
      if (!current()) return;
      const pending = useApp.getState().pendingChat;
      if (!pending) return;
      const step = pendingChatSteps(pending)[0];
      if (!step) {
        useApp.setState({ pendingChat: null });
        return;
      }
      const app = useApp.getState();
      // The draft's host (null: the focus host); everything below acts on that host's daemon.
      const host = pending.hostId ?? focusOf(app);
      if (step.kind === "create") {
        const { profile } = pending;
        // Claude profiles: model / effort and the Claude starting mode only (cutex refuses Codex fields).
        // Codex: 自动 = auto reviewer, in `launch` where cutex takes it, else set once the thread runs.
        const reviewer = pending.dsh
          ? { launch: dshOnlyLaunch(pending.launch), fallback: null }
          : pending.claude
          ? { launch: claudeOnlyLaunch(pending.launch, pending.claudeModes ?? null), fallback: null }
          : reviewerForCreate(codexOnlyLaunch(pending.launch), pending.permissionMode ?? "custom", featuresOf(app, host).has(LAUNCH_REVIEWER_FEATURE));
        const launch = reviewer.launch ?? {};
        // Keep creation and launch separate: admission retries must reuse the
        // created identity, never create a second session after a launch refusal.
        const { cutexSessionId } = await hostApi(host).createHumanSession({ start: false, ...(profile ? { profile } : {}), ...(Object.keys(launch).length ? { launch } : {}) });
        if (reviewer.fallback) app.expectApprovalsReviewer(cutexSessionId, host, reviewer.fallback);
        if (!current()) return;
        patch(() => ({ sessionId: cutexSessionId, hostId: host }));
        if (!current()) return;
        await app.refreshHostSidebar(host);
        continue;
      }
      const sessionId = pending.sessionId!;
      if (!pending.applied.runtime) {
        if (sidebarOf(app, host)?.active.find(row => row.cutexSessionId === sessionId)?.runtime.status !== "online") {
          await app.sessionAction(sessionId, "cutex/runtime/online", { openVisibleTerminal: false }, host);
        }
        if (!current()) return;
        patch(p => ({ applied: { ...p.applied, runtime: true } }));
      }
      // Go there once per run: plan mode / goal act on the selected session, and the drafts then
      // appear in the conversation as they are sent.
      if (!selected) {
        selected = true;
        await app.select(sessionId, host);
        if (!current()) return;
      }
      if ((step.kind === "plan" || step.kind === "goal") && !(await waitForThread(host, sessionId))) throw new Error(translate("chat.draft.noThread"));
      if (!current()) return;
      if (step.kind === "plan") {
        const applied = await app.setCollabMode("plan");
        // Stale (the owner moved to another agent / host meanwhile): stop quietly; the draft keeps
        // its remaining steps and the next send resumes (no misleading "plan unavailable").
        if (!current() || applied === null) return;
        if (!applied) throw new Error(translate("slash.notice.planUnavailable"));
        patch((p) => ({ applied: { ...p.applied, plan: true } }));
      } else if (step.kind === "goal") {
        await app.setGoal({ objective: step.objective, status: "active" });
        if (!current()) return;
        patch((p) => ({ applied: { ...p.applied, goal: true } }));
      } else {
        await app.submit(step.text, "auto", step.extra, { keepFailed: false, startIfOffline: false });
        if (!current()) return;
        patch((p) => ({ drafts: p.drafts.slice(1) }));
      }
    }
  } catch (error) {
    if (!current()) return;
    patch(() => ({ error: isHostBusyActionPending(error) ? null : error instanceof Error ? error.message : String(error) }));
    if (useApp.getState().pendingChat?.sessionId) useApp.setState({ view: { kind: "page", page: DRAFT_CHAT_PAGE, params: {} } });
  } finally {
    if (current()) useApp.setState({ creatingChat: false });
    finish();
  }
}

/** Friendly text for a "not available for this agent" error (lib/agentFeatures). */
export function unsupportedNotice(feature: string): string {
  const key = `agentFeature.${feature}` as Parameters<typeof translate>[0];
  const label = translate(key);
  return translate("unsupported.notice", { feature: label === key ? feature || translate("unsupported.thisFeature") : label });
}
