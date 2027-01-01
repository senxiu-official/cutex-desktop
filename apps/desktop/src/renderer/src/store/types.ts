import type { NewProfileStart } from "../lib/newProfileModel";
import type { InputLedgerSession } from "../lib/inputLedger/alignment";
import type { InputDisposeResult, EventCheckpoint, OwnerAdmission, OwnerJoinDelegation, AdmissionRef, AsksPause, QueueAdmission, QueueItem, QueuePause, SessionResource, SubmitStrategy, UserInputSubmitResult, SessionHistory } from "@cutex-desktop/protocol";
import type { LedgerOwnerOutbox } from "../lib/inputLedger/owner";
import type { InputActionResult } from "../lib/inputLedger/actionResult";
import type { ThreadSettingsUpdateResult, ApprovalDecision, ApprovalDecisionOrigin, ApprovalDecisionResult, ApprovalRecord, DaemonState, ExtraInput, HostsState, ModelOption, MutationResult, QuotaGauge, ServerRequestReply, SessionActionMethod, SidebarSnapshot, ServiceView } from "../../../shared/ipc";
import type { ConfirmRevert } from "../../../shared/incomingReview";
import type { ApprovalsReviewer, CollaborationModeMask, ThreadGoalStatus } from "@cutex-desktop/protocol/codex/v2";
import type { PermissionMode } from "@cutex-desktop/cutex-client/permissions";
import type { PaProjectCreationSelection } from "../../../shared/personalAssistants";
import type { ClaudeLaunchMode, LaunchOverrides } from "../../../shared/launch";
import type { ActivityPreview } from "../lib/activity";
import type { PendingSteer } from "../lib/legacyDelivery/pendingSteers";
import type { OutboxEntry } from "../lib/legacyDelivery/outbox";
import type { ThreadSettingsView, TimelineState } from "../lib/timeline";
import type { PendingChatState, PendingDraft } from "../lib/pendingChat";
import type { OlderHistory } from "../lib/historyPages";
import type { ItemId, PageParams } from "../modules/types";
import type { CustomizeRegion } from "../lib/customize";
import type { ViewKey } from "../lib/viewKey";
import type { ReadIssue } from "../lib/transientError";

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

export type ProjectTab = "overview" | "agents" | "tasks" | "memory" | "settings";

export type ProfilePage = { kind: "profile"; name: string } | { kind: "new" };
/**
 * What the main area shows (docs/desktop-modules.md §3.2): the selected agent's conversation, or a
 * `main.page` item (modules/<id>/) with its in-memory params. Settings is not a view: it is the global
 * Settings Shelf beside it (lib/settingsShelf, owner 2026-10-21); the shell's page `shell.settings`
 * (params: tab, profile, create) opened with openPage lands there.
 */
export type MainView = { kind: "conversation" } | { kind: "page"; page: ItemId; params: PageParams };

export type SettingsTab =
  // 快捷导航: what the user wants to do (lib/settingsIntents)
  | "quicknav"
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

/** Options for opening an agent. */
export interface AutoOpen {
  keepUnread?: boolean;
  signal?: AbortSignal;
  /** The link identifies a specific host. Open only if that host still lists the agent. */
  requireListedHost?: boolean;
}

export interface AppState {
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
  /** `delegationRefusal: "throw"`: a delegationTurn refusal throws DelegationTurnRefused (lib/queueSteer) for the caller to offer 加入此委托. */
  queueSendNow(item: QueueItem, sessionId?: string, hostId?: string, joinDelegation?: OwnerJoinDelegation, options?: { ifIdle?: "fail"; delegationRefusal?: "throw" }): Promise<void>;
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
  forkSession(sessionId: string, afterTurnId: string | null, hostId?: string, profile?: string, fork?: Omit<import("../../../shared/sessionFork").SessionForkRequest, "afterTurnId" | "profile">): Promise<void>;
  /**
   * Roll the thread back so the turn before `beforeTurnId` is the last (history, live). `rewindFiles`
   * (Claude agents with file rewind): also restore the files from Claude Code's checkpoint.
   */
  revertTo(sessionId: string, beforeTurnId: string, options?: { rewindFiles?: boolean; hostId?: string }): Promise<void>;
  confirmHistoryReview(sessionId: string, host: string, beforeTurnId: string, request: ConfirmRevert, drafts: { text: string; extra?: unknown[] }[]): Promise<void>;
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
  /** Incomplete reads by host. A failed refresh keeps its previous list and only records the error code. */
  approvalReads: Record<string, "loading" | Pick<ReadIssue, "code">>;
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

export type HostReadSource = Pick<AppState, "hosts" | "sidebar" | "features" | "byHost">;
