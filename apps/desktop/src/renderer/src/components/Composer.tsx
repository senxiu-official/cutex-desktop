import { effectiveModelOf, modalitiesAllowImages } from "../lib/modelModalities";
import { ClaudeTokenHintLine } from "./ClaudeTokenHint";
import { useClaudeTokenHints } from "../lib/claudeTokenHint";
import { FirstConversationHint, chooseAgentFolder } from "./FirstConversationHint";
import { sessionCwd } from "../lib/sessionCwd";
import { usesInputLedger } from "../lib/deliveryMode";
import { knownOr } from "../lib/unknownCode";
import { captureHostAction } from "../lib/hostSwitch";
import { connectionProblem } from "../lib/runtimeConnection";
import { composerWork, workBusy } from "../lib/workState";
import { effortAppliesNextTurn, isEffortChange, turnRunning } from "../lib/effortNextTurn";
import { ConversationModelControls } from "./ConversationModelControls";
import { ProfileSwitch, useWarmProfileSwitch } from "./ProfileSwitch";
import { FirstChatHints } from "./FirstChatHints";
import { useFirstChatSessions } from "../lib/firstChatSession";
import { ComposerNotice } from "./ComposerNotice";
import { cachedProfileList, loadProfileList } from "../lib/profileSnapshot";
export { ConversationModelControls, EffortPicker, type FastModeControl } from "./ConversationModelControls";
export { ProfileSwitch } from "./ProfileSwitch";
import { isImeComposing } from "../lib/ime";
// Composer in the Claude desktop style: a clean input box (queued items, image thumbnails, text,
// stop + send) and a thin settings row beneath it.
//   left:  `+` (ComposerTools) · permission mode · plan chip · background-terminal count
//   right: quota rings (cutex per-profile gauges + codex rate limits) · "profile / model" chip (one
//          menu: profile switch on top, models below) · reasoning effort · context-window ring
// Quota and context are deliberately separate (unlike Claude, which merges them).
// `/` opens the command palette (lib/slashCommands), `@` the workspace file search (DESIGN §4.3).
import { IncomingStrip } from "./IncomingStrip";
import { useRevertPause, useReviewActive } from "../lib/incomingReview";
import { deliveryPaused } from "../lib/queueResume";
import { viewKey } from "../lib/viewKey";
import { requestFork } from "../lib/requestFork";
import { AgentPausedSection, AgentPausedSendHint } from "./AgentPauseParts";
import { ProjectPausedSection } from "./ProjectPauseParts";
import { useProjectPause } from "../lib/projectPause";
import { resumeAgentAndQueue, useAgentPause } from "../lib/agentPause";
import { mentionText, parseDraggedPaths, WORKSPACE_PATHS_MIME } from "../lib/workspaceDrag";
import { DROP_TINT, dropTint } from "../lib/dropTint";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useId, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Square, X } from "lucide-react";
import type { AdmissionNextStep, QueueItem } from "@cutex-desktop/protocol";
import type { SkillMetadata, SkillsListResponse } from "@cutex-desktop/protocol/codex/v2";
import type { ExtraInput, ModelOption, ProfileItem } from "../../../shared/ipc";
import { useAgentServiceTier } from "../lib/agentSpeed";
import { currentSpeedTier, fastModePatch, isFastTier, SESSION_FAST_MODE_FEATURE, speedPatch } from "../../../shared/fastMode";
import { draftMessageImage, imageInputItems, MAX_EXTRA_INPUTS } from "../../../shared/input";
import { api, bridge } from "../bridge";
import { useEnglishCatalog, useI18n, type MessageKey } from "../i18n";
import { zhCN } from "../i18n/zh-CN";
import { imageFileToDataUrl } from "../lib/images";
import { pickHostImagesForDraft } from "../lib/draftImagePicker";
import { useP2Access } from "../lib/p2Access";
import { senderLabel } from "../lib/systemSenders";
import { useRegisterRevertSender } from "../lib/revertDraft";
import { useComposerDraft } from "../lib/composerDrafts";
import { changedEnd, undoKeyOf, useHistoryBeforeInput } from "../lib/draftUndo";
import { candidateIndex, composerCandidateKey, literalMentionFirst, mentionPathsFor, startMentionSearch, type MentionResults, agentMentionCandidates, agentMentionInsert, mentionRecentKey, composerMentionTokens, atCategories, atCategoryStep, atEntries, atStripEnter, stepCategory, type AtCategory, PROJECT_RECENT_CONTEXT, projectMentionCandidates, projectMentionInsert, projectRecentKey, mentionGrantFailureOf, isQuickChat, insertMention, mentionAt } from "@cutex-desktop/cutex-client/mentions";
import { recentAgentPicks, rememberAgentPick } from "../lib/agentPickerOptions";
import { isPeerMention, peerMentionCandidates, peerMentionRow } from "../lib/peerMentions";
import { readPeerAgentPresentation } from "../../../shared/peers";
import { useMentionPinyin } from "../lib/useMentionPinyin";
import { AgentProfileChip } from "./AgentProfileChip";
import { usePeerDirectories } from "../lib/usePeerDirectories";
import { peerHostIn } from "../lib/crossHost";
import { useProfileMentions } from "../lib/useProfileMentions";
import { paHostKeys, usePaAgentsVersion } from "../lib/paNames";
import { isMacPlatform } from "../lib/keybindingCore";
import { useArtifactCandidates, useMentionGrantsComposer } from "../lib/useMentionGrantsComposer";
import { checkChip, clearSendState, noteSent as noteGrantsSent, referenceOnly, restoreDraftGrants, setSendFailure, useMentionGrants } from "../lib/mentionGrantStore";
import { clearSubmitRefusal, logDowngrade as logGrantDowngrade, noteSubmitRefusal } from "../lib/mentionGrantReasons";
import { MentionGrantNotice } from "./MentionGrantNotice";
import { compareNames, useNameOrderKey } from "../lib/rosterOrder";
import { hostKey } from "../lib/hostKeys";
import { MentionAgentAvatar } from "./MentionAgentAvatar";
import { PeerAccountChip, PeerDirectoryAvatar } from "./PeerAvatar";
import { AgentMentionInput, type AgentMentionInputHandle } from "./AgentMentionInput";
import { createComposerEnterTrace, type EnterDecision } from "../lib/composerEnterTrace";
import { archiveAgent, renameAgent } from "../lib/menus";
import { PERMISSION_MODES, effectivePermissionLines, effectivePermissions, liveExtrasApply, permissionModeOf, permissionPatch } from "@cutex-desktop/cutex-client/permissions";
import { claudeModeOf, claudeModePatch, claudeModesOf, claudeToolSwitches, type ClaudeMode } from "@cutex-desktop/cutex-client/permissions";
import { RulesChip } from "./ClaudeRulesChip";
import { useSizeFlags, widthBelow } from "../lib/sizeFlags";
import { ComposerToolbarRow } from "./ComposerToolbarRow";
import { DraftFiles } from "./DraftFiles";
import { addFiles, draftFilesReady, useFileUsage, fileInputItems, FILE_ATTACHMENTS_PER_MESSAGE, hostTakesFiles, markFilesSent, pickFiles, useDraftFiles } from "../lib/fileUploads";
import type { FileUploadView } from "../../../shared/fileUploads";
import { attachmentFailure } from "../lib/attachmentFailure";
import { ClaudeSkillsImportDialog } from "./ClaudeSkillsImportDialog";
import { CLAUDE_SKILLS_IMPORT_FEATURE } from "../lib/claudeSkillsImport";
import { CLAUDE_PERMISSION_RULES_FEATURE } from "../../../shared/ipc";
import { SESSION_SANDBOX_EXTRAS_FEATURE } from "../../../shared/ipc";
import { LiveSandboxExtras } from "./LiveSandboxExtras";
import { PermissionDetail } from "./PermissionDetail";
import { ClaudeCodeSourcesNote } from "./ClaudeCodeSourcesNote";
import { folderPickBlockedOn, useImagePickBlocked } from "../lib/remoteMode";
import { composerGauges, formatBalance, gaugeChoiceName, gaugeName, gaugesFromRateLimits, latestObservedAt, mergeGauges, resetsIn, resetsInCompact, quotaFill, quotaPercent, quotaTextKey, wantsNativeQuotaFallback, windowName, type ComposerGauge, type GaugeChoice, type QuotaGauge, type RateLimitsLike } from "../lib/quota";
import { appendToken } from "../lib/composerTools";
import { useModelName } from "../lib/modelDisplay";
import { setUiPref, useUiPrefs } from "../lib/prefs";
import { agentFeaturesOf, changesSettingsLive, CLAUDE_SESSION_SKILLS_CAPABILITY, claudeFastMode, isAcpAgent, lacks, maxImageBytes, skillSource, steerAction, type AgentFeatures } from "../lib/agentFeatures";
import { useClaudeModelStatus } from "../lib/observedModelView";
import { observedModelOf } from "../lib/observedModel";
import { shownPending } from "../lib/pendingSettings";
import { answeringModelShown, shownContext, shownEffort, shownModelName } from "../lib/composerShown";
import { structuralErrorText } from "../lib/structuralGateView";
import { boundSkills, skillToken, paletteQuery, parseSlash, rankEntries, runSlash, SLASH_COMMANDS, slashSpec, slashUnavailable, type PaletteEntry, type SlashContext } from "../lib/slashCommands";
import { anyOverlayOpen } from "../lib/openOverlays";
import { sideLayersActive } from "../lib/sideLayoutStore";
import { openChanges, openSide } from "../lib/sideOpen";
import { SIDE_CHAT_COMPONENT } from "../lib/sideKinds";
import { useConversationEsc } from "../lib/useConversationEsc";
import { insertUndoable } from "../lib/undoableInsert";
import { useComposerActions } from "../lib/composerActions";
import { ComposerActions } from "../modules/ComposerActions";
import { pausedSection } from "../lib/queuePause";
import { composerKeyAction, isMultilineDraft, multilineHint, strategyFor } from "../lib/sendKeys";
import { displayKey } from "../lib/shortcuts";
import { draftSteerPlan, hasImageInput, IMAGE_INPUT_STEERING_FEATURE, imageSteerMode } from "../lib/imageSteer";
import { queueActionNotice } from "../lib/queueSteer";
import { insertWithDelegationCheck, joinForInsert, type InsertContext } from "../lib/delegationInsert";
import { orderedEntries, type TimelineState } from "../lib/timeline";
import { hasUnlandedTurn, outboxAt, visiblePendingSteers, visibleQueue } from "../lib/legacyDelivery/outbox";
import { insertFeedbackOf, useQueueInsertFeedback } from "../lib/queueInsertFeedback";
import { useHeldBusy } from "../lib/legacyDelivery/busyHold";
import { lastAssistantText, timelineToMarkdown } from "../lib/transcript";
import { agentState, featuresOf, hostApi, interruptDraftLimit, interruptWithFeedback, queueItemText, sidebarOf, useApp, viewOf, type AgentAddress } from "../store";
import { escSteerCount, sendsManyAtOnce, unreadSteers, SUBMIT_SELECTION_MAX } from "../lib/inputLedger/interruptSelection";
import { useConvFeatures, useConvHost, useConvScope } from "../lib/conversationScope";
import { formatAutoRetryWait } from "../lib/modelOverloadRetry";
import { useModelOverloadRetry } from "../lib/modelOverloadRetryView";
import { meantHere } from "../lib/uiSignal";
import { offlineRuntime } from "../lib/runtimeStart";
import { hostPageParam, useComposerHost, useHostLoadQuota, useHostQuotas } from "../lib/targetHost";
import { services } from "../modules/app";
import { setSettingsHost } from "../lib/settingsHost";
import { ExperimentalPanel, MemoriesPanel, ProjectMemoryPanel, StatusPanel, type StatusRow } from "./ComposerPanels";
import { ComposerTools } from "./ComposerTools";
import { GaugeBar } from "./GaugeBar";
import { WhoUses } from "./QuotaInsight";
import { QuotaPanelBody } from "./QuotaPanel";
import { forecastGauge, forecastText, quotaBarColor, useQuotaHistory, type ForecastGauge, type QuotaForecast } from "../lib/quotaForecast";
import { attributionForecast, attributionWindow, useAttributionVersion, useQuotaAttribution } from "../lib/quotaAttribution";
import { ProfileAvatar, type AvatarProfile } from "./ProfileAvatar";
import { InfoTip } from "./settings/Form";
import { usePending } from "../lib/usePending";
import { Ring } from "./Ring";
import { Menu, Popover } from "./Menu";
import { AcpPermissionMenu, acpPermissionLabelKey, GeminiApprovalMenu } from "./AcpPermissionMenu";
import { GeminiAuthorityPanel, GeminiAuthorityPrompt } from "./GeminiAuthority";
import { geminiApprovalOf, geminiAuthorityPromptDue, geminiAuthorityShown, geminiChoiceWaiting, geminiEffective, nativeChipText } from "../lib/geminiAuthority";
import { useAuthorityNow, useNativeModeLabel } from "../lib/geminiAuthorityWords";
import { acpPermissionFields, acpPresetOf, acpSessionPair, acpSessionPermissionsEditable } from "../lib/acpPermissions";
import { WindowsSandboxMenuNote } from "./WindowsSandboxNotice";
import { useSessionWindowsSandbox } from "../lib/windowsSandboxView";
import { useHostPlatform } from "../lib/codeBlockActions";
import { WINDOWS_SANDBOX_FEATURE, windowsSandboxWarns } from "../../../shared/windowsSandbox";
import { QueuePanel } from "./QueuePanel";
import { ImageThumb } from "./ImageThumbs";
import { ImageEditor } from "./ImageEditor";
import { ComposerActionLayer } from "./ComposerActionLayer";
import { applyEdit, editableSrc, restoreOriginal } from "../lib/imageEdit";
import { PendingMessagesSection } from "./PendingMessagesSection";
import { useSettled } from "../lib/steadyTray";
import { usePendingMessages } from "../lib/agentMessageStore";
import { lastFinishedTurnStart } from "../lib/legacyDelivery/agentMessages";
import { AsksPausedSection, DelegationQueueSection, PauseAsksButton } from "./DelegationQueue";
import { stopHeld } from "../lib/stopHold";
import { APPROVAL_AUTO_RULES_FEATURE } from "../lib/approvals";
import { useAgentCutexRules } from "../lib/agentCutexRules";
import { ADMISSION_ORDER_FEATURE, OWNER_YIELD_FEATURE, admittedAskIds, currentTurnOf, pendingSectionMessages, turnGroups } from "../lib/legacyDelivery/admissionOrder";
import { useUnreadNextStep } from "../lib/legacyDelivery/readInRideAlongs";
import { reloadOwnerMayPassAsks, useOwnerMayPassAsks } from "../lib/admissionOrderView";
import { loadSessionDelegations, useHostRecords } from "../lib/delegationStore";
import { useAwaitingDelegation, useDelegationTurn, usePendingDelegations } from "../lib/delegationsView";
import { delegationJoinIntent, delegationTurnUnconfirmed, OWNER_JOIN_FEATURE, delegationKeyAction, delegationSendChoices, queueSendNowMode, sendHowFor } from "../lib/delegationTurn";
import { confirmDialog, contextMenu } from "../lib/contextMenu";
import { fileActions } from "../lib/fileActions";
import { LOCAL_HOST_ID } from "../../../shared/hosts";
import { noteSent } from "../lib/jump";
import { followAfterSend } from "../lib/stickToBottom";
import { ComposerTriggers } from "./gutter/ComposerTriggers";
import { ASKS_PAUSE_FEATURE } from "../lib/asksPause";
import { QUOTA_ATTRIBUTION_FEATURE } from "../../../shared/quotaAttribution";
import { RESET_CREDITS_FEATURE } from "../../../shared/resetCredits";
import { quotaExhausted, ResetCreditsLine, ResetOfferSection } from "./ResetCredits";
import { useResetOffer } from "../lib/resetCredits";
import { quotaContinueSupport, useQuotaContinue, useQuotaStrip } from "../lib/quotaContinue";
import { pinInSession, repinApplies, useClaudeRuntimePreload } from "../lib/claudeRepin";
import { runtimeOf } from "../lib/agentList";
import { voiceHostFeature } from "../../../shared/voice";
import { VoiceBar, VoiceButton } from "./VoiceCall";
import { chatModelAndEffort } from "../lib/dshModels";
import { formatTokens } from "../lib/usage";
import { QuotaContinueSection } from "./QuotaContinueSection";
import { queueAutoCompact, useShortWindow } from "../lib/queueChips";
import { DelegationAwaitLine, DelegationSendMenu, DelegationTurnHint, DelegationTurnOverlay } from "./DelegationComposer";
import { SlashPalette, type PaletteRow } from "./SlashPalette";
import { unlistedModel, composerEfforts } from "../lib/models";
import { catalogRowFor, claudeIdInfo, claudePickerItems, claudeShortName, observedVersionFor, pinnedName, aliasFieldsOf, aliasResolutionOf, sessionAliasFields, sessionReasoningResolution, withSessionAlias } from "@cutex-desktop/cutex-client/models";
import { effortName, effortText } from "../lib/effortDisplay";
import { NextTurnSettings } from "./NextTurnSettings";
import { sharedResizeObserver } from "../lib/resizeHub";
import { NoSteerSendHint } from "./NoSteerSendHint";
import { noSteerHintShown } from "../lib/noSteerHint";
import { composerPlaceholder, TEXTAREA_PLACEHOLDER_CLASS } from "../lib/composerPlaceholder";
import { COMPOSER_EDITOR, COMPOSER_TEXTAREA } from "../lib/composerInput";
import { SEND_ROW_BUTTON } from "./Button";
import { useOwnerWindow } from "../lib/ownerContext";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";

const Bar = GaugeBar;

const QUOTA_REFRESH_MS = 60_000;

/**
 * 「接下来」 and the input box (owner 2026-10-26, replacing design 040 step 9's one wrapping card): 「接下来」
 * (QueuePanel `data-queue-tray`) is a block of its own right above the input box — the same width and edges, its
 * bottom corners square and its bottom edge the input box's top border, so the two read as one piece — but it never
 * wraps the input box. The input box has the same position and size with or without it (no inset that comes and
 * goes): opening, folding or a row coming and going changes only the history's height. CSS only (`:has()`): the
 * DOM, the drop target and the keys are the same either way.
 */
const INPUT_IN_CARD = "group-has-[[data-queue-tray]]/inputcard:rounded-t-none";
/** The input box's drop tint under 框线+底色 (lib/dropTint): over its own --surface, so it stays opaque. */
const INPUT_DROP_TINT = dropTint("var(--accent)", 13, "var(--surface)");

/** Profile chip: the profile name with its quota rings; the popover has the profile switch list
 *  and the quota details. `sessionId` null = new-chat draft: no native fallback, and `switcher` (the
 *  draft's own profile picker) replaces the session switch section. */
export function ProfileQuota({ profile, rateLimits, rateLimitsAt, sessionId, busy, openSignal, switcher }: { profile: string | null; rateLimits: TimelineState["rateLimits"]; rateLimitsAt: number | null; sessionId: string | null; busy: boolean; openSignal?: number; switcher?: (close: () => void) => ReactNode }) {
  const { t } = useI18n();
  // The composer's host: the open agent's, or the quick-chat draft's (TargetHostContext).
  const quotaHost = useComposerHost();
  const quotas = useHostQuotas(quotaHost);
  const cutexGauges = profile ? quotas[profile] : undefined;
  const loadQuota = useHostLoadQuota(quotaHost);
  // ↻ shows the request running (press-feedback audit 2026-11-18); the gauges stay readable meanwhile.
  const refresh = usePending(`${quotaHost}\u0000${profile ?? ""}`);
  const features = useApp((s) => featuresOf(s, quotaHost));
  const resetsOn = features.has(RESET_CREDITS_FEATURE);
  const convHost = useConvHost();
  const online = useApp((s) => sidebarOf(s, convHost)?.active.find((x) => x.cutexSessionId === sessionId)?.runtime.status === "online");
  const prefs = useUiPrefs();
  useEffect(() => {
    if (!profile) return;
    void loadQuota(profile);
    const timer = setInterval(() => void loadQuota(profile), QUOTA_REFRESH_MS);
    return () => clearInterval(timer);
  }, [profile, loadQuota]);
  // Warm the profile list so the popover's switch section is there in its first paint; the chip's
  // picture comes from it too.
  // The list of THE COMPOSER'S host (quotaHost), not the focus host's: an agent of another host (host02's Ceobe seen from
  // remote) names a Profile the focus host does not have, and the chip then lost its avatar.
  const [items, setItems] = useState<ProfileItem[] | null>(() => cachedProfileList(quotaHost)?.profiles ?? null);
  useEffect(() => {
    const cached = cachedProfileList(quotaHost);
    setItems(cached?.profiles ?? null);
    if (!cached) void loadProfileList(quotaHost).then((r) => setItems(r?.profiles ?? null), () => {});
  }, [quotaHost]);
  // 切换账号's same-service targets, read before the popover opens (its section keeps one shape from the first paint).
  useWarmProfileSwitch(convHost, sessionId, items?.find((p) => p.name === profile));
  // Known by name but not (yet) in the list: still a face — the initial on the name's colour, never nothing.
  const item: AvatarProfile | undefined = profile ? (items?.find((p) => p.name === profile) ?? { id: profile, name: profile, authKind: "none", cliKind: "", baseUrl: null, appearance: { color: null, effectiveColor: null, providerCategory: null } }) : undefined;
  // cutex has no gauges for this profile (older cutex, or a Claude profile: r202 reads ChatGPT
  // only): ask the agent's own runtime.
  const fallback = !!sessionId && wantsNativeQuotaFallback(cutexGauges, online);
  const [nativeQuota, setNativeQuota] = useState<{ limits: RateLimitsLike; at: number } | null>(null);
  useEffect(() => {
    setNativeQuota(null);
    if (!fallback || !sessionId) return;
    let alive = true;
    const read = () =>
      void hostApi(quotaHost).readRateLimits(sessionId).then((limits) => {
        if (alive && limits) setNativeQuota({ limits: limits as RateLimitsLike, at: Math.round(Date.now() / 1000) });
      });
    read();
    const timer = setInterval(read, QUOTA_REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [fallback, sessionId]);
  const base = mergeGauges(cutexGauges ?? [], nativeQuota ? gaugesFromRateLimits(nativeQuota.limits, nativeQuota.at) : []);
  const gauges = mergeGauges(base, gaugesFromRateLimits(rateLimits, rateLimitsAt));
  const observed = latestObservedAt(gauges);
  // Per window: when it runs out at the current pace (design 052 §5; the quota curve, cutex `usage-ledger`).
  const history = useQuotaHistory(quotaHost, profile, observed);
  // cutex's own forecast wins (on the gauge, or from the window's attribution answer: design 052 §6); the
  // desktop's estimate from the curve is only the fallback for older cutex.
  useAttributionVersion();
  const forecastOf = (g: QuotaGauge): QuotaForecast | null => {
    const wire = (g as ForecastGauge).forecast ?? attributionForecast(quotaHost, profile, g);
    if (wire) return forecastGauge({ ...g, forecast: wire }, history ?? []);
    return history ? forecastGauge(g, history) : null;
  };
  const title = (g: QuotaGauge) => (g.windowLabel && g.windowLabel !== g.label ? `${gaugeName(g)} · ${windowName(g.windowLabel)}` : gaugeName(g));
  // With no gauge yet, a dim ring keeps the chip's size, so nothing shifts when quota lands.
  const view = prefs.quotaView;
  const visible = gauges.some((g) => g.kind === "balance" || quotaFill(g, view) !== null);
  // The row's rings after the per-gauge choices and same-reset merging (lib/quota composerGauges).
  const rings = composerGauges(gauges, prefs.quotaGauges, prefs.quotaResetDefault, prefs.quotaMerge);
  // 「谁在用」 sits under the first 5h window (052 §5 item 2; capability `quota-attribution`).
  const whoGauge = gauges.find((g) => g.kind === "window" && attributionWindow(g.windowLabel) === "5h");
  const choiceOf = (g: QuotaGauge) => prefs.quotaGauges[gaugeChoiceName(g)];
  const setChoice = (g: QuotaGauge, patch: GaugeChoice) => setUiPref("quotaGauges", { ...prefs.quotaGauges, [gaugeChoiceName(g)]: { ...choiceOf(g), ...patch } });
  const toggleChoice = (g: QuotaGauge, field: "ring" | "reset") =>
    setChoice(g, { [field]: !(field === "ring" ? choiceOf(g)?.ring !== false : choiceOf(g)?.reset ?? prefs.quotaResetDefault) });
  const percentOf = (g: QuotaGauge) => {
    const percent = quotaPercent(g, view);
    return percent === null ? "" : t(quotaTextKey(view), { percent });
  };
  // A merged ring's hover names every window it stands for and their shared reset.
  const ringTitle = (r: ComposerGauge) => {
    const forecastLine = (g: QuotaGauge) => {
      const f = forecastOf(g);
      return f && f.kind !== "unknown" ? forecastText(f) : "";
    };
    if (r.members.length === 1) {
      const g = r.members[0]!;
      return [g.resetAt ? `${title(g)} · ${t("composer.quota.resets", { in: resetsIn(g.resetAt) })}` : title(g), forecastLine(g)].filter(Boolean).join("\n");
    }
    const members = r.members.map((m) => [title(m), percentOf(m), forecastLine(m)].filter(Boolean).join(" · "));
    return [...members, r.resetAt !== null ? t("composer.quota.mergedResets", { in: resetsIn(r.resetAt) }) : ""].filter(Boolean).join("\n");
  };
  return (
    <Popover
      triggerTitle={profile ? `${profile} · ${t("composer.quota.title")}` : t("composer.quota.title")}
      // Widens to its rows so gauge names (「Claude · Fable 7d」) stay whole, up to 28rem / the window. The
      // 352 px floor (popover-style 340–380) is on QuotaPanel: fitViewport sets an inline min-width here.
      width="w-max max-w-[min(28rem,calc(100vw-2rem))]"
      // As tall as the room above it (owner 2026-12-17): scrolls only when the window is too short.
      fillAbove
      align="right"
      openSignal={openSignal}
      trigger={
        <span className="flex min-w-0 items-center gap-2">
          {item && prefs.composerProfileAvatar && <ProfileAvatar profile={item} size={18} host={quotaHost} />}
          <span className="trim-cap max-w-28 truncate" data-quota-name="" data-tip={profile ?? undefined}>{profile ?? t("composer.quota.noProfile")}</span>
          {/* No gauge (yet, or ever: API-key profiles have none): no placeholder ring — a dim empty ring read as a loading spinner (owner 2026-11-18). */}
          {rings.map((r) => {
            const g = r.draw;
            const fill = quotaFill(g, view);
            const segments = r.members.flatMap((member) => {
              const ratio = quotaFill(member, view);
              return ratio === null ? [] : [{ id: member.id, ratio, label: [title(member), percentOf(member)].filter(Boolean).join(" · "), stale: member.stale, color: quotaBarColor(ratio, view, forecastOf(member)) }];
            });
            return r.balance ? (
              <span key={g.id} className={`trim-cap text-subtle tabular-nums ${g.stale ? "opacity-60" : ""}`} data-tip={g.balance ?? undefined}>{formatBalance(g.balance, true)}</span>
            ) : fill === null ? null : (
              // The ring's hover names the reset too: a narrow composer row hides the countdown text (lib/toolbarFit).
              <span key={g.id} data-quota-ring={g.id} data-merged={r.members.length > 1 ? "" : undefined} className={`flex shrink-0 items-center gap-1 ${g.stale && segments.length < 2 ? "opacity-50" : ""}`} data-tip={ringTitle(r)} aria-label={ringTitle(r)} role="img">
                {/* The same colour as the popover's bar and forecast line (owner 2026-12-21). */}
                <Ring ratio={fill} view={view} color={quotaBarColor(fill, view, forecastOf(g))} segments={segments} />
                {r.showReset && r.resetAt !== null && <span className="trim-cap text-subtle tabular-nums" data-quota-reset="">{resetsInCompact(r.resetAt)}</span>}
              </span>
            );
          })}
        </span>
      }
    >
      {(close) => (
        <QuotaPanelBody
          top={switcher ? switcher(close) : sessionId ? <ProfileSwitch profile={profile} sessionId={sessionId} busy={busy} /> : null}
          profile={profile}
          item={item}
          hostId={quotaHost}
          gauges={gauges}
          observed={observed}
          view={view}
          merge={prefs.quotaMerge}
          runOutAlert={prefs.quotaRunOutAlert}
          resetDefault={prefs.quotaResetDefault}
          choices={prefs.quotaGauges}
          title={title}
          forecastOf={forecastOf}
          refreshing={refresh.pending}
          onRefresh={profile ? () => refresh.run(() => loadQuota(profile, true)) : undefined}
          who={(g) => (profile && g.id === whoGauge?.id ? <WhoUsesFor hostId={quotaHost} profile={profile} gauge={g} refreshKey={observed} close={close} /> : null)}
          hint={profile && item?.cliKind === "claude" && (!cutexGauges?.length || cutexGauges.some((g) => g.stale)) ? <ComposerTokenHint hostId={quotaHost} profile={profile} /> : null}
          credits={profile && resetsOn ? <ResetCreditsLine hostId={quotaHost} profile={profile} afterReset={() => void loadQuota(profile, true)} /> : null}
          setView={(v) => setUiPref("quotaView", v)}
          setMerge={(v) => setUiPref("quotaMerge", v)}
          setRunOutAlert={(v) => setUiPref("quotaRunOutAlert", v)}
          toggle={toggleChoice}
          openAccount={profile ? () => { close(); useApp.getState().openSettings("profiles", { profile }); } : undefined}
          openAll={() => { close(); useApp.getState().openSettings("usage"); }}
        />
      )}
    </Popover>
  );
}

/** 「谁在用」 of one window, read while the popover is open (mounted with it); a click opens the agent. */
/** A Claude profile without a fresh reading: why, when it is the access token (read while the popover is open). */
function ComposerTokenHint({ hostId, profile }: { hostId: string; profile: string }) {
  const hint = useClaudeTokenHints(hostId, [profile])[profile];
  return hint ? <ClaudeTokenHintLine hint={hint} /> : null;
}

function WhoUsesFor({ hostId, profile, gauge, refreshKey, close }: { hostId: string; profile: string; gauge: QuotaGauge; refreshKey: number | null; close(): void }) {
  const attribution = useQuotaAttribution(hostId, profile, attributionWindow(gauge.windowLabel), true, refreshKey);
  const openAgent = useApp((s) => s.openAgent);
  const offered = useApp((s) => featuresOf(s, hostId).has(QUOTA_ATTRIBUTION_FEATURE));
  if (!offered) return null;
  return (
    <WhoUses
      folded
      attribution={attribution}
      hostId={hostId}
      onOpenAgent={(sessionId) => {
        close();
        void openAgent(sessionId, hostId);
      }}
    />
  );
}

/** Divider between the profile chip (name + quota) and the model group (model · reasoning · context). */
export function ChipDivider() {
  return <span aria-hidden className="mx-1 h-3.5 w-px shrink-0 bg-border" />;
}

function ContextMeter({ usage, onCompact, billingUnavailable = false, canCompact = true }: { usage: TimelineState["contextUsage"]; onCompact(): void; billingUnavailable?: boolean; canCompact?: boolean }) {
  const { t } = useI18n();
  // Before the first token report (fresh agent, or reopened: thread/read carries none) the ring is
  // dim but still opens the popover, so 压缩会话 stays reachable.
  const window = usage?.window ?? null;
  const ratio = usage && window ? usage.used / window : null;
  // k / M like 用量 (lib/usage): a 1,048,576 window (DSH) reads 1.0M, not 1048.6k; the exact figures are the tooltip.
  const k = formatTokens;
  // Same size as the quota rings, so the row's rings share their top and bottom edges too.
  const trigger =
    ratio === null ? (
      <span className="opacity-40">
        <Ring ratio={0} />
      </span>
    ) : (
      <Ring ratio={ratio} />
    );
  return (
    <Popover align="right" width="w-72" triggerTitle={t("composer.context.title")} trigger={trigger}>
      {(close) => (
        <div className="space-y-2.5 p-2.5">
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-subtle">{t("composer.context.title")}</span>
            <span data-context-figures="" data-tip={usage ? `${usage.used.toLocaleString()}${window ? ` / ${window.toLocaleString()}` : ""}` : undefined}>
              {usage && window ? `${k(usage.used)} / ${k(window)} (${Math.round((ratio ?? 0) * 100)}%)` : usage ? `${k(usage.used)} / —` : "—"}
            </span>
          </div>
          {ratio !== null ? <Bar ratio={ratio} /> : <p className="text-xs text-subtle">{usage ? t("composer.context.noWindow") : t("composer.context.none")}</p>}
          {billingUnavailable && <p className="text-xs text-subtle">{t("dsh.billingUnavailable")}</p>}
          {usage?.dsh && <p className="text-xs text-subtle" data-tip={usage.dsh.observedAt}>{t("dsh.contextObserved", { at: new Date(usage.dsh.observedAt).toLocaleString() })}</p>}
          <div className="flex items-center justify-between">
            <span className="text-xs text-subtle">{ratio !== null && ratio > 0.85 ? t("composer.context.soon") : ""}</span>
            {canCompact && <button
              onClick={() => {
                onCompact();
                close();
              }}
              className="press rounded-md bg-surface-2 px-2 py-1 text-xs hover:text-foreground"
            >
              {t("composer.context.compact")}
            </button>}
          </div>
        </div>
      )}
    </Popover>
  );
}

type PaletteItem = PaletteEntry & { skill?: SkillMetadata };
type PanelKind = "status" | "memories" | "experimental" | "projectMemory";
type PopoverKind = "model" | "permissions" | "quota";

const PANELS = new Set<string>(["status", "memories", "experimental"]);
const POPOVERS = new Set<string>(["model", "permissions", "quota"]);
/** The settings row below the input: narrow = the Claude rules chip shows its icon only (lib/sizeFlags). */
const TOOLBAR_SIZES = { narrow: widthBelow(34) } as const;

/** Command entries with both locales' descriptions as search keywords (zh and en both match; en once loaded). */
function commandEntries(t: (k: MessageKey, v?: Record<string, string | number>) => string, features: ReadonlySet<string>, agent: AgentFeatures, busy: boolean, en: Readonly<Partial<Record<MessageKey, string>>> | undefined): PaletteItem[] {
  return SLASH_COMMANDS.map((c) => {
    const key = `slash.cmd.${c.id}` as MessageKey;
    const unavailable = slashUnavailable(c, features, agent, busy);
    return {
      key: `cmd:${c.id}`,
      kind: "command",
      name: c.id,
      description: t(key),
      keywords: [zhCN[key], ...(en?.[key] ? [en[key]] : []), ...(c.aliases ?? [])],
      disabledReason: unavailable ? t(`slash.unavailable.${unavailable}` as MessageKey) : undefined,
    };
  });
}

let imageSeq = 0;
const NO_NEXT_STEP: AdmissionNextStep[] = [];

export function Composer({
  name,
  busy: legacyBusy,
  queue,
  timeline,
  timelineRev,
  sessionId,
  profile,
}: {
  name: string;
  busy: boolean;
  queue: QueueItem[];
  timeline: TimelineState | null;
  /** Moves when what the composer reads from `timeline` (updated in place) changed (lib/timelineShape); lets a memo'd composer skip streamed text. */
  timelineRev?: number;
  sessionId: string;
  profile: string | null;
}) {
  const win = useOwnerWindow();
  const { t } = useI18n();
  const modelName = useModelName();
  // The conversation's host (lib/conversationScope): per-agent state and actions are keyed by host + id.
  const hostId = useConvHost();
  const overloadRetry = useModelOverloadRetry(sessionId, hostId);
  const submit = useApp((s) => s.submit);
  const queueRemove = useApp((s) => s.queueRemove);
  const queueTakeForEdit = useApp((s) => s.queueTakeForEdit);
  const queueSendNow = useApp((s) => s.queueSendNow);
  const pendingDelegations = usePendingDelegations(sessionId);
  const models = useApp((s) => agentState(s.models, hostId, sessionId));
  const modelsReady = useApp((s) => agentState(s.modelsReady ?? {}, hostId, sessionId));
  const loadModels = useApp((s) => s.loadModels);
  const collabModes = useApp((s) => agentState(s.collabModes, hostId, sessionId));
  const loadCollabModes = useApp((s) => s.loadCollabModes);
  const setCollabMode = useApp((s) => s.setCollabMode);
  const updateSettings = useApp((s) => s.updateSettings);
  const compact = useApp((s) => s.compact);
  // The conversation's host and its capabilities (lib/conversationScope).
  const features = useConvFeatures();
  const ledgerMode = usesInputLedger([...features]);
  const ledger = useApp(s => agentState(s.inputs, hostId, sessionId));
  const session = useApp((s) => [...(sidebarOf(s, hostId)?.active ?? []), ...(sidebarOf(s, hostId)?.retired ?? [])].find((r) => r.cutexSessionId === sessionId));
  const { busy, held } = composerWork(session, ledgerMode ? ledger?.delivery : undefined, !ledgerMode && legacyBusy);
  const running = !connectionProblem(session) && turnRunning(ledgerMode, ledger?.delivery, legacyBusy);
  const approvalRulesFeature = features.has(APPROVAL_AUTO_RULES_FEATURE);
  const runtimeGeneration = useApp((s) => viewOf(s, hostId, sessionId)?.runtimeGeneration ?? 0);
  const uiSignal = useApp((s) => s.uiSignal);
  const notice = useApp((s) => s.notice);
  const shortWindow = useShortWindow();
  // Notices and open requests about this conversation go to its own composer (panes step 2: two
  // conversations side by side each have one); see `shownHere`.
  const scope = useConvScope();
  const here = useMemo<AgentAddress>(() => ({ hostId, sessionId }), [hostId, sessionId]);
  const notifyHere = (text: string, tone?: "info" | "error") => useApp.getState().notify(text, tone, here);
  /** A 接下来 action failed: one plain sentence, or nothing when its row already says it (lib/queueSteer). */
  const notifyAction = (e: unknown) => {
    const text = queueActionNotice(e, t);
    if (text) notifyHere(text, "error");
  };
  const signalHere = (target: string, arg?: string) => useApp.getState().signal(target, arg, here);
  const { reverted, text, setText, images, setImages, pickedSkills, setPickedSkills, clearDraft, captureDraft, undoDraft, redoDraft, groupDraft, markDraftStep, endDraftHistory, endDraftComposition } = useComposerDraft(hostId, sessionId);
  // Set only while the owner's own input (typing, IME) is being applied: that text change coalesces into undo bursts;
  // every other text change (picks, inserts, commands) is an undo step of its own (lib/composerDrafts).
  const typing = useRef<{ composing: boolean } | null>(null);
  const typed = (apply: () => void, composing = false) => {
    typing.current = { composing };
    try { apply(); } finally { typing.current = null; }
  };
  const { sendKeys, delegationSteerKeys, queueSectionStrip, queuePanelFold, multilineEnterNewline, atMentionOrder: atOrder } = useUiPrefs();
  // The running turn handles a delegation (agent-asks): hint, guarded shortcuts, send menu.
  // Input ledger: the host's running turn decides (lib/delegationTurn currentDelegationTurn), not the timeline's ASK row.
  const runningDelegation = useDelegationTurn(timeline, ledgerMode ? (ledger?.delivery?.turn ?? null) : undefined, sessionId);
  // Idle on purpose: the handler ended its turn with delegation_await (say so, never a plain idle or working look).
  const awaitingAsk = useAwaitingDelegation(sessionId);
  const delegation = busy ? runningDelegation : null;
  // The host runs a turn the composer cannot classify yet (lib/delegationTurn delegationTurnUnconfirmed): say so, and
  // keep steer keys from sending a plain 插话 the host would refuse; 插入 re-reads first (confirmDelegationThen).
  const delegationUnconfirmed = busy && ledgerMode && delegationTurnUnconfirmed(ledger?.delivery, runningDelegation);
  const guardKeys = { delegation: !!delegation || delegationUnconfirmed, allowSteerKeys: delegationSteerKeys };
  // 「多行时 Enter 换行」 (lib/sendKeys): on, and the draft already has a line break.
  const multilineNewline = multilineEnterNewline && isMultilineDraft(text);
  const ctrlEnter = displayKey("Ctrl+Enter", bridge.platform === "darwin");
  const multilineHintText = t(`composer.multilineHint.${multilineHint(sendKeys, busy, !!delegation && !delegationSteerKeys)}` as MessageKey, { key: ctrlEnter });
  // The send button's key: Enter, or Ctrl/Cmd+Enter in a multi-line draft — none where the button queues and no key does.
  const sendButtonKey = !multilineNewline ? "Enter" : !busy || (sendKeys === "cli" && !delegation) ? ctrlEnter : null;
  // The host's turn id and runtime generation when it reports them: the timeline's may lag (a compaction, a reload).
  const joinIntent = delegationJoinIntent(delegation, ledger?.delivery?.turn?.turnId ?? timeline?.activeTurnId, ledger?.delivery?.runtimeGeneration ?? runtimeGeneration, features);
  const canJoin = features.has(OWNER_JOIN_FEATURE) && !!joinIntent;
  const unconfirmedTurn = delegationUnconfirmed ? ledger?.delivery?.turn?.turnId ?? null : null;
  useEffect(() => {
    if (unconfirmedTurn) void loadSessionDelegations(sessionId, true, hostId).catch(() => {});
  }, [unconfirmedTurn, sessionId, hostId]);
  const pendingSteers = useApp((s) => agentState(s.pendingSteers, hostId, sessionId));
  // Input ledger: the unread 插话 are ledger records (the old pendingSteers list stays empty). A cli-preset Esc sends
  // them (all on a host that sends several at once, one alone on any host; several on an older host: Esc just stops).
  const ledgerSteers = useApp((s) => {
    if (!ledgerMode) return 0;
    const ledger = agentState(s.inputs, hostId, sessionId);
    return ledger ? escSteerCount(unreadSteers(ledger.records.values(), ledger.delivery?.turn?.turnId).length, sendsManyAtOnce(features)) : 0;
  });
  const steersWaiting = ledgerMode ? ledgerSteers : pendingSteers?.length ?? 0;
  const queuePause = useApp((s) => viewOf(s, hostId, sessionId)?.queuePause ?? null);
  const asksPaused = useApp((s) => featuresOf(s, hostId).has(ASKS_PAUSE_FEATURE) && !!viewOf(s, hostId, sessionId)?.asksPaused);
  // stop-holds-ridealongs: the owner's stop holds everything until 继续发送 (lib/stopHold).
  const stopHold = useApp((s) => stopHeld(viewOf(s, hostId, sessionId)?.asksPaused));
  const queueHandoff = useApp((s) => !!agentState(s.queueHandoff, hostId, sessionId));
  // Optimistic sends and queue rows being removed (lib/outbox): the tray shows what will be.
  const outbox = useApp((s) => agentState(s.outbox, hostId, sessionId));
  const queueHidden = useApp((s) => agentState(s.queueHidden, hostId, sessionId));
  // The timeline's size stands in for its (mutated in place) entries: a flushed message landing hides its queue row.
  const entryCount = timeline?.entries.size ?? 0;
  // Preserve an idle send's timeline placement when a background input starts
  // a turn before its steered acceptance. Store still owns the pending lifecycle.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shownSteers = useMemo(() => ledgerMode ? [] : visiblePendingSteers(outbox, pendingSteers, timeline), [ledgerMode, outbox, pendingSteers, timeline, timelineRev, entryCount]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shownQueue = useMemo(() => ledgerMode ? queue : visibleQueue(queue, queueHidden, outbox, timeline), [ledgerMode, queue, queueHidden, outbox, timeline, entryCount]);
  // A send that is starting a turn counts as busy: the next Enter queues behind it.
  const insertPending = useQueueInsertFeedback((s) => insertFeedbackOf(hostId, sessionId)(s).some((f) => f.state === "requesting"));
  const sendBusy = ledgerMode ? busy : busy || hasUnlandedTurn(outbox) || insertPending;
  const paused = useMemo(() => pausedSection(shownSteers, shownQueue, queuePause, queueHandoff), [shownSteers, shownQueue, queuePause, queueHandoff]);
  // admission-order: one list in the order cutex admits owner messages, delegations and deliveries.
  const admission = useApp((s) => (featuresOf(s, hostId).has(ADMISSION_ORDER_FEATURE) ? (viewOf(s, hostId, sessionId)?.admission ?? null) : null));
  // The open agent's host's records (a peers delegation has one per host).
  const askById = useHostRecords(hostId);
  const mayPass = useOwnerMayPassAsks(!!admission);
  const groups = useMemo(() => (!ledgerMode && admission ? turnGroups(admission, shownQueue, askById) : null), [ledgerMode, admission, shownQueue, askById]);
  // Ride-alongs already in the timeline leave at once, before cutex's receipt (a Claude turn's comes at its end; lib/readInRideAlongs).
  const nextStep = useUnreadNextStep(groups?.nextStep ?? NO_NEXT_STEP, ledgerMode ? null : timeline, timelineRev ?? entryCount);
  const admittedAsks = useMemo(() => admittedAskIds(admission), [admission]);
  // Pending delegations the admission list does not have (e.g. awaiting the owner's review) keep their section.
  const otherDelegations = useMemo(() => (admission ? pendingDelegations.filter((d) => !admittedAsks.has(d.askId)) : pendingDelegations), [admission, pendingDelegations, admittedAsks]);
  const orderedAsks = !!groups?.turns.some((r) => r.kind === "ask");
  const activeTurnStart = busy ? (timeline?.turns.find((x) => x.id === timeline.activeTurnId)?.startedAt ?? null) : null;
  // 待读留言 (agent-messages-v2): a message whose item is in the timeline is read in already.
  // A Claude agent's notes read in by a later turn leave too (lib/agentMessages pendingMessagesFor).
  const claudeRecipient = useApp((s) => {
    const row = [...(sidebarOf(s, hostId)?.active ?? []), ...(sidebarOf(s, hostId)?.retired ?? [])].find((r) => r.cutexSessionId === sessionId);
    return !!row && runtimeOf(row) === "claude";
  });
  const pendingMessages = usePendingMessages(hostId, sessionId, (id) => !!timeline?.entries.has(id), timeline?.entries.size ?? 0, timeline?.turns, claudeRecipient);
  // The 待读留言 section's rows: with admission-order those the turn frame (nextStep) does not list (notes).
  const allSectionMessages = useMemo(() => pendingSectionMessages(features, pendingMessages, admission?.nextStep), [features, pendingMessages, admission]);
  // 待读留言 the agent reads at its next step usually go within a moment: they show once they have stayed, so a quick one
  // never moves the conversation (lib/steadyTray); a failure shows at once.
  const settledMessages = useSettled(allSectionMessages.map((m) => m.messageId), undefined, (id) => {
    const sentAt = allSectionMessages.find((m) => m.messageId === id)?.sentAt;
    return typeof sentAt === "number" ? sentAt * 1000 : null;
  });
  const sectionMessages = useMemo(() => allSectionMessages.filter((m) => m.state === "failed" || settledMessages.has(m.messageId)), [allSectionMessages, settledMessages]);
  // A stop's hold (origin ownerStop) only matters while something waits behind it: with nothing held the
  // 「委托已随停止暂停」 strip stays out of the way (the owner's own 暂停委托 always shows).
  const pauseOrigin = useApp((s) => viewOf(s, hostId, sessionId)?.asksPaused?.origin ?? null);
  const stopHoldsSomething = !!admission?.items.some((i) => i.kind !== "owner") || nextStep.length > 0 || otherDelegations.length > 0 || pendingMessages.length > 0;
  const showAsksPaused = asksPaused && (pauseOrigin !== "ownerStop" || stopHoldsSomething);
  // Something will start the next turn as soon as this one ends (a queued message cutex flushes, an
  // admitted delegation, a send in flight) — not after the owner's stop. The stop button and the busy
  // placeholder then stay through the gap between turn/completed and the next turn/started (lib/busyHold).
  const lastTurn = timeline?.turns[timeline.turns.length - 1];
  const followUp = lastTurn?.status !== "interrupted" && (hasUnlandedTurn(outbox) || shownQueue.length > paused.items.length || (!asksPaused && !!groups?.turns.some((r) => r.kind === "ask")));
  const legacyBusyLook = useHeldBusy(ledgerMode ? false : busy, ledgerMode ? false : followUp);
  const busyLook = ledgerMode ? busy : workBusy(session, legacyBusyLook);
  // A stalled delegation listed in 接下来 (r357, registry 2.24) is not repeated over the input.
  const awaiting = !busyLook && !delegation && !(awaitingAsk && pendingDelegations.some((p) => p.askId === awaitingAsk.askId)) ? awaitingAsk : null;
  const [caret, setCaret] = useState(0);
  const [sending, setSending] = useState(false);
  const [traceEnter] = useState(() => createComposerEnterTrace(sessionId,
    (record) => bridge.shell?.logError({ kind: "reported", message: JSON.stringify(record) })));
  // All skills (enabled + disabled) for the agent's cwd; the palette lists the enabled ones.
  const [allSkills, setAllSkills] = useState<SkillMetadata[] | null>(null);
  /** 从 ~/.claude/skills 导入… open (Claude agents, cutex claude-skills-import). */
  const [importingSkills, setImportingSkills] = useState(false);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  // Esc hides the palette for exactly this draft; typing on reopens it.
  const [paletteDismissed, setPaletteDismissed] = useState<string | null>(null);
  const [mentionDismissed, setMentionDismissed] = useState<number | null>(null);
  const [mentionResults, setMentionResults] = useState<MentionResults | null>(null);
  const mentionListId = useId();
  const [panel, setPanel] = useState<PanelKind | null>(null);
  const [popoverSignal, setPopoverSignal] = useState<{ kind: PopoverKind; nonce: number } | null>(null);
  const [shownNotice, setShownNotice] = useState<typeof notice>(null);
  const [dragOver, setDragOver] = useState(false);
  const textarea = useRef<HTMLTextAreaElement | AgentMentionInputHandle>(null);
  const [richInput, setRichInput] = useState(false);
  // 提及共享 (mention-grants-v1): chips that carry access, artifact chips, pasted links; nothing on older hosts.
  const grants = useMentionGrantsComposer({ hostId, sessionId, text });
  const hasMentionAtoms = useMemo(() => composerMentionTokens(text, grants.on).length > 0, [text, grants.on]);
  const useRichInput = richInput || hasMentionAtoms;
  useEffect(() => { if (hasMentionAtoms) setRichInput(true); }, [hasMentionAtoms]);
  useEffect(() => setRichInput(false), [sessionId, hostId]);
  // The input grows with its wrapped text (not only its line breaks) up to max-h-60, then scrolls (owner 2026-10-18).
  // In a short pane the cap is lower (`--composer-input-max`, set by Conversation; lib/shortPane composerInputMax).
  // The browser does the growing (lib/composerInput COMPOSER_TEXTAREA, `field-sizing: content`; the rich input is a
  // block that is as tall as its text): no height is written here, so the box never collapses for a moment on a key
  // and typing does no layout in script (typing flicker study, 2026-12-24).
  // Typing at the end of a draft taller than the cap keeps the caret line in view, also after a change that was not
  // typed (a pick, an insert) and when the cap itself changes (the pane resized, 「接下来」 folded): no input event then
  // for the browser to scroll to the caret.
  const followCaret = useCallback(() => {
    const control = textarea.current;
    const el = control && "element" in control ? control.element : control;
    if (!control || !el || el.ownerDocument.activeElement !== el || control.selectionEnd < control.value.length) return;
    if (el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight;
  }, []);
  // Also after typed changes: the browser's own caret reveal stops at the last line and leaves the bottom padding
  // hidden, so the box would sit 0 or 6 px from its end depending on what changed it last (probe 2026-12-24). Reading
  // scrollHeight here adds no layout: the browser lays out the grown box before the paint anyway.
  useLayoutEffect(followCaret, [text, followCaret]);
  useLayoutEffect(() => {
    const control = textarea.current;
    const el = control && "element" in control ? control.element : control;
    if (!el) return;
    let height = el.clientHeight;
    const ro = sharedResizeObserver(() => {
      if (el.clientHeight !== height) followCaret();
      height = el.clientHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [useRichInput, followCaret]);

  const online = !!timeline?.threadId;
  // The runtime itself (a thread id also comes from the offline history reader): models are asked
  // again when it comes up, and an offline agent's chips say "start it first" instead of loading.
  const runtimeStatus = useApp((s) => sidebarOf(s, hostId)?.active.find((r) => r.cutexSessionId === sessionId)?.runtime.status ?? null);
  const runtimeDown = runtimeStatus !== "starting" && (!!connectionProblem(session) || offlineRuntime(runtimeStatus));
  useEffect(() => {
    if (!online || runtimeDown) return;
    void loadModels(false, sessionId, hostId);
    void loadCollabModes(sessionId, hostId);
  }, [hostId, sessionId, runtimeGeneration, online, runtimeDown, loadModels, loadCollabModes]);

  // Notices from commands / store actions: visible for a few seconds — those about this agent, and
  // those about none in particular while this conversation has the focus (lib/uiSignal meantHere).
  const focused = scope?.focused ?? true;
  const noticeHere = !!shownNotice && meantHere(shownNotice.agent, here, focused);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!notice || Date.now() - notice.nonce > 5000) return; // nonce is a timestamp; skip stale ones on remount
    if (!meantHere(notice.agent, here, focused)) return;
    setShownNotice(notice);
    const timer = setTimeout(() => setShownNotice((n) => (n?.nonce === notice.nonce ? null : n)), notice.tone === "error" ? 8000 : 3500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a focus change alone must not re-show an old notice
  }, [notice]);

  // Open requests from elsewhere (signal) for the composer's own popovers / panels (this agent's, or
  // the focused conversation's).
  const lastSignal = useRef(uiSignal?.nonce ?? 0);
  useEffect(() => {
    if (!uiSignal || uiSignal.nonce === lastSignal.current) return;
    lastSignal.current = uiSignal.nonce;
    if (!meantHere(uiSignal.agent, here, focused)) return;
    if (POPOVERS.has(uiSignal.target)) setPopoverSignal({ kind: uiSignal.target as PopoverKind, nonce: uiSignal.nonce });
    else if (PANELS.has(uiSignal.target)) setPanel(uiSignal.target as PanelKind);
  }, [uiSignal]);

  const settings = timeline?.settings ?? null;
  const mode = permissionModeOf(settings);
  const effective = effectivePermissions(settings);
  const collabMode = settings?.collaborationMode?.mode ?? "default";
  const { serviceTier: agentServiceTier } = useAgentServiceTier(hostId, session);
  // Claude agents (claude-runtime-features): hide what the adapter reports as unsupported.
  const agent = useMemo(() => agentFeaturesOf(session), [session]);
  // The Claude adapter's model status: the answering model, and a model / effort switch pending for the next turn.
  const modelStatus = useClaudeModelStatus(sessionId, agent, online, timeline);
  // A switch the runtime deferred to the next turn (lib/pendingSettings): the pickers keep the pair the running turn
  // uses — the effective fields the status reports, else the thread settings (kept at the effective pair on a
  // nextTurn answer) — and the pending pair shows beside them.
  const pendingShown = shownPending(timeline?.pendingSettings, modelStatus);
  const liveSettings = pendingShown?.effective ? { ...(settings ?? {}), ...(pendingShown.effective.model ? { model: pendingShown.effective.model } : {}), ...(pendingShown.effective.effort ? { effort: pendingShown.effective.effort } : {}) } : settings;
  // The chat's live model (threadSettings). DSH: else the session's model default (cutex model_defaults, where a
  // change on the chat lands too) — never the creation value of its launch binding.
  const { model: currentModel, effort: currentEffort } = chatModelAndEffort(liveSettings, session ? runtimeOf(session) : null, session?.runtimeDefaults);
  const modelUnavailable = !runtimeDown && unlistedModel(models, currentModel, modelsReady === runtimeGeneration);
  const modelInfo = models?.find((m) => m.model === currentModel || m.id === currentModel);
  // Claude (docs/design/024-model-list.md): one row per real model, aliases folded in.
  const claudeList = !!session && runtimeOf(session) === "claude";
  // Kimi / DSH: the session's own sandbox / approval, used from its next start (lib/acpPermissions).
  const acpPermissionsEditable = isAcpAgent(agent) && acpSessionPermissionsEditable(agent.runtime === "kimi" || agent.runtime === "dsh" ? agent.runtime : null, features);
  // Gemini's session approval (cutex runtime-create-permissions-v1: the session's approvalPolicy reaches its adapter).
  const geminiApprovalEditable = agent?.runtime === "antigravity" && !!acpPermissionFields("antigravity", features)?.approval;
  // Who approves Gemini's own tools (owner 2026-12-10, lib/geminiAuthority): only on a host that offers the choice.
  const geminiState = geminiApprovalOf(session);
  const geminiAuthority = geminiAuthorityShown(agent?.runtime, features, geminiState) ? geminiState : null;
  // The chip names what the running agy applied; a saved change waiting for the turn's end is said in its hover.
  const geminiNative = geminiAuthority && geminiEffective(geminiAuthority).authority === "native" ? geminiAuthority : null;
  const authorityNow = useAuthorityNow();
  const nativeModeLabel = useNativeModeLabel();
  const geminiChipTip = geminiNative ? [
    t("antigravity.authority.chipTip", { mode: nativeModeLabel(geminiEffective(geminiNative).nativeMode, geminiNative.nativeModeNames) }),
    ...(geminiChoiceWaiting(geminiNative) === "turn" ? [t("antigravity.authority.chipNext", { next: authorityNow(geminiNative, { authority: geminiNative.authority, nativeMode: geminiNative.nativeMode ?? "default" }) })] : []),
  ].join("\n") : undefined;
  const ownerHasWritten = useMemo(() => !!geminiAuthority && !geminiAuthority.authorityChosen && !!timeline && [...timeline.entries.values()].some((e) => e.kind === "user"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geminiAuthority?.authorityChosen, !!geminiAuthority, timeline, entryCount]);
  const geminiPromptDue = geminiAuthorityPromptDue(geminiAuthority, ownerHasWritten);
  const [rulesOpen, setRulesOpen] = useState(0);
  /** /status: 「Gemini 工具许可 · 询问」, the raw value when unknown. */
  const geminiApprovalStatus = () => {
    const raw = (session?.runtimeDefaults as Record<string, unknown> | null | undefined)?.approvalPolicy;
    const value = raw === "never" ? t("antigravity.approval.never") : raw === "on-request" ? t("antigravity.approval.onRequest") : typeof raw === "string" && raw ? raw : null;
    return geminiApprovalEditable && value ? `${t("antigravity.permission.chip")} · ${value}` : t("antigravity.permission.chip");
  };
  // The model that actually answered (Claude adapters with modelObservation).
  const observedModel = modelStatus ? observedModelOf(modelStatus, currentModel) : null;
  // Alias names (owner 2026-11-23: 「Opus 5.5」): the version from the SDK handshake — the session's own evidence for its
  // current model (replacing the row's alias fields as a whole), else the model/list row's (cutex-client models/modelResolution) —
  // else from the catalog name of the model that last answered, else 「Opus」.
  const sessionAlias = sessionAliasFields(session?.runtimeDefaults, currentModel);
  const currentInfo = currentModel ? claudeIdInfo(currentModel) : null;
  const listRows = models?.map((m) => ({ id: m.model, displayName: m.displayName })) ?? [];
  const withCurrent = <M extends object>(own: M, id: string): M => {
    if (id !== currentModel) return own;
    const merged = withSessionAlias(own, sessionAlias);
    const version = claudeList && currentInfo?.kind === "alias" && !aliasResolutionOf(merged)?.version ? observedVersionFor(observedModel, currentInfo.family, listRows) : null;
    return version ? { ...merged, observedVersion: version } : merged;
  };
  const claudeIds = models?.map((m) => withCurrent({ id: m.model, displayName: m.displayName, ...aliasFieldsOf(m) }, m.model));
  const claudeName = claudeList && claudeIds ? claudeShortName(claudeIds, currentModel, t) : null;
  const currentAlias = claudeList && currentInfo?.kind === "alias" ? aliasResolutionOf(claudeIds?.find((m) => m.id === currentModel) ?? sessionAlias) : null;
  // The profile's entry name, else the catalog name (lib/modelDisplay); "" = no model yet.
  const modelShown = modelName(currentModel, claudeName ?? modelInfo?.displayName, profile);
  const { efforts, empty: effortsEmpty } = composerEfforts(models, currentModel);
  const fastFeature = useApp((s) => featuresOf(s, hostId).has(SESSION_FAST_MODE_FEATURE));
  const modelItems: (Pick<ModelOption, "model" | "displayName" | "description"> & { primary?: boolean; tag?: string })[] =
    models ? (claudeList ? claudePickerItems(models.map((m) => withCurrent(m, m.model)), currentModel, t) : models) : [];
  const claudeAgent = !!session && runtimeOf(session) === "claude";
  // Claude r56: a change during a running turn — the effort applies from the next turn (lib/effortNextTurn).
  const effortNextTurn = effortAppliesNextTurn(claudeAgent ? "claude" : null, running) ? t("composer.effort.nextTurn") : undefined;
  // Fast mode where the model offers a Fast tier and the choice survives restarts: Codex through cutex
  // `session-fast-mode`, Claude through its adapter (`fastMode`: Claude Code fast mode, kept per thread).
  const fastTier = (claudeAgent ? claudeFastMode(agent) : fastFeature) ? (modelInfo?.fastTier ?? null) : null;
  // Owner 2026-12-02: a Codex model whose catalog lists Ultrafast gets the 速度 menu (标准 / 快速 / 极速, only listed tiers).
  const speedTiers = !claudeAgent && fastFeature && modelInfo?.speedTiers?.some((tier) => tier.kind === "ultrafast") ? modelInfo.speedTiers : null;
  // Owner 2026-11-23: the answering model only in the chip's tooltip / menu note, only when it is not the family /
  // version the chip shows, by its catalog name (lib/composerShown answeringModelShown).
  const observedRow = observedModel && claudeList ? catalogRowFor(listRows, observedModel) : undefined;
  const observedShown = answeringModelShown(observedModel, currentModel, claudeList ? currentAlias : null)
    ? modelName(observedModel, observedRow ? pinnedName(observedRow.id, observedRow.displayName) : null, profile) : null;
  // Never a 「…」 or 「默认」: the live level, else the host's resolution, else the runtime's default for this model, else
  // the last one seen, else 「—」 with 未上报 / 不支持 (lib/composerShown).
  const effortShown = shownEffort(hostId, sessionId, currentModel, currentEffort, effortsEmpty === "unlisted" ? null : modelInfo, { resolution: sessionReasoningResolution(session?.runtimeDefaults), claude: claudeList });
  const defaultRow = !modelShown ? models?.find((m) => m.isDefault) : undefined;
  const modelLabel = shownModelName(hostId, sessionId, modelShown, defaultRow && {
    model: defaultRow.model, displayName: modelName(defaultRow.model, defaultRow.displayName, profile),
  });
  const modelText = modelLabel || (runtimeStatus === "starting" ? "…" : runtimeDown ? "—" : t("composer.model.default"));
  // A switch the runtime deferred to the next turn (lib/pendingSettings): the pickers keep the running turn's pair, the
  // pending one shows beside them (only the fields that change).
  const pendingSettings = pendingShown?.pending ?? null;
  const pendingModelName = (id: string | null | undefined) => (id ? modelName(id, (claudeList && claudeIds ? claudeShortName(claudeIds, id, t) : null) ?? models?.find((m) => m.model === id || m.id === id)?.displayName, profile) || id : t("composer.model.default"));
  const pendingEffortName = (e: string | null | undefined) => (e && !(claudeAgent && e === "none") ? effortName(t, e) : "—");
  const pendingPair = pendingSettings ? {
    pending: [...("model" in pendingSettings ? [pendingModelName(pendingSettings.model)] : []), ...("effort" in pendingSettings ? [pendingEffortName(pendingSettings.effort)] : [])].join(" · "),
    current: [...("model" in pendingSettings ? [modelLabel || "—"] : []), ...("effort" in pendingSettings ? [effortShown.level ? effortName(t, effortShown.level) : "—"] : [])].join(" · "),
  } : null;
  const pendingLine = pendingPair ? t("composer.settings.nextTurnLabel", { pair: pendingPair.pending }) : undefined;
  // 额度用完 · HH:MM 自动继续 · 取消 (claude-quota-auto-continue, lib/quotaContinue).
  const quotaApplies = useApp((s) => !!session && quotaContinueSupport(session, featuresOf(s, hostId)) === "ok");
  const quotaView = useQuotaContinue(hostId, sessionId, quotaApplies);
  const quotaStrip = useQuotaStrip(hostId, quotaView);
  // 额度用完 · 有 N 张重置券 · 用一张 (profile-reset-credits): read only once a window is used up.
  const composerQuotas = useHostQuotas(hostId);
  const loadComposerQuota = useHostLoadQuota(hostId);
  const resetsFeature = useApp((s) => featuresOf(s, hostId).has(RESET_CREDITS_FEATURE));
  const showResetOffer = useResetOffer(hostId, profile, resetsFeature && !!profile && (quotaExhausted(profile ? composerQuotas[profile] : undefined) || !!quotaView?.pending));
  // 升级运行时 (claude-runtime-repin, lib/claudeRepin): keep the open Claude agent's runtime view cached for the agent menu.
  // Not needed when the agent list carries the pin (cutex session-claude-runtime).
  const repinOn = useApp((s) => repinApplies(featuresOf(s, hostId), session) && !pinInSession(session, sidebarOf(s, hostId)?.claudeRuntime));
  useClaudeRuntimePreload(() => hostApi(hostId), hostId, sessionId, repinOn, session?.runtime.status);
  // Windows sandbox readiness (windows-sandbox-readiness): asked when the permission menu opens.
  const hostPlatform = useHostPlatform(hostId);
  const winSandboxApplies = useApp((s) => featuresOf(s, hostId).has(WINDOWS_SANDBOX_FEATURE)) && hostPlatform === "windows" && !!session && runtimeOf(session) === "codex" && online;
  const winSandbox = useSessionWindowsSandbox(sessionId, winSandboxApplies, timeline?.windowsSandboxSetup);
  // Network / extra writable directories of this running agent (session-sandbox-extras).
  const liveExtrasFeature = useApp((s) => featuresOf(s, hostId).has(SESSION_SANDBOX_EXTRAS_FEATURE));
  const liveExtras = !isAcpAgent(agent) && liveExtrasApply({ feature: liveExtrasFeature, claude: !!session && runtimeOf(session) === "claude", online, settings });
  const noSteer = lacks(agent, "turnSteer");
  const cannotInsert = noSteer || (!!delegation && !canJoin);
  const firstChat = useFirstChatSessions(s => s[hostId]?.id === sessionId ? s[hostId] : undefined);
  const greeting = !!firstChat && !timeline?.turns.length && !busyLook && !delegation && !awaiting;
  const greeted = useRef(false);
  useEffect(() => {
    if (!greeting || !focused || greeted.current) return;
    const frame = win.requestAnimationFrame(() => {
      greeted.current = true;
      if (win.document.activeElement === win.document.body) textarea.current?.focus();
    });
    return () => win.cancelAnimationFrame(frame);
  }, [greeting, focused, win]);
  const placeholder = greeting ? t("firstChat.prompt") : composerPlaceholder(t, { delegation: !!delegation, awaiting: !!awaiting, busy: busyLook, noSteer, name });
  // image-input-steering (lib/imageSteer): what an explicit 插话 with images does on this agent.
  const imageSteerFeature = features.has(IMAGE_INPUT_STEERING_FEATURE);
  const imageSteering = imageSteerMode(features, session);
  // Claude agents whose adapter offers Claude Code's own modes (lib/claudePermissionModes).
  const claudeModes = useMemo(() => claudeModesOf(agent), [agent]);
  const claudeMode = claudeModes ? claudeModeOf(settings) : null;
  const claudeRulesFeature = useApp((s) => featuresOf(s, hostId).has(CLAUDE_PERMISSION_RULES_FEATURE)) && agent.map?.permissionRules === true;
  const [toolbarRef, toolbarFlags] = useSizeFlags(TOOLBAR_SIZES);
  // Skill picker source: Codex catalog, the Claude agent's own managed catalog (cutex claude-session-skills), or none.
  const sessionSkillsCap = useApp((s) => featuresOf(s, hostId).has(CLAUDE_SESSION_SKILLS_CAPABILITY));
  const skillsFrom = skillSource(agent, { has: (f) => f === CLAUDE_SESSION_SKILLS_CAPABILITY && sessionSkillsCap });
  const noSkills = skillsFrom === null;
  const skillsImport = useApp((s) => featuresOf(s, hostId).has(CLAUDE_SKILLS_IMPORT_FEATURE)) && skillsFrom === "claude";
  const unsupportedHint = t("composer.tools.agentUnsupported");
  // A model missing from the list, or listed without its modalities, is unknown, not text-only: allow images and
  // let the native refuse them (lib/modelModalities). Only an explicit list without "image" blocks. The model is the
  // one the Native reported running (r331 runtime.effectiveModel), else the chat's.
  const imageModel = effectiveModelOf(session) ?? currentModel;
  const imageModelInfo = imageModel === currentModel ? modelInfo : models?.find((m) => m.model === imageModel || m.id === imageModel);
  const canImages = modalitiesAllowImages(imageModelInfo?.inputModalities) && !lacks(agent, "imageInput");
  // The images go to the composer's host (the open agent's), not the focus host.
  const imagePickBlocked = useImagePickBlocked(hostId);
  // users-p2-access: a non-owner attaches images only with send (main uploads them, cutex refuses any
  // other image input of a non-owner); an older host refuses them all.
  const imagesAllowed = useP2Access(hostId).attachments;
  const hostRow = useApp((s) => sidebarOf(s, hostId)?.hostRows[sessionId]);
  const projectSummary = useApp((s) => (hostRow?.projectId ? sidebarOf(s, hostId)?.projects?.projects.find((p) => p.project_id === hostRow.projectId) : undefined));
  const project = hostRow?.projectId ? { id: hostRow.projectId, name: projectSummary?.presentation.display_name ?? hostRow.projectId } : null;
  // The Cutex rules panel's facts (identity, project, declared tools): shared with the agent page's 权限 (lib/agentCutexRules).
  const cutexRulesProps = useAgentCutexRules(hostId, sessionId, { displayName: name, profile, turnId: timeline?.activeTurnId ?? null }) ?? undefined;

  // ---------- palette / mention state ----------
  const query = paletteDismissed === text ? null : paletteQuery(text);
  const paletteOpen = query !== null;
  const loadSkills = () => {
    const cwd = sessionCwd(session);
    const request = skillsFrom === "claude" ? hostApi(hostId).sessionSkills(sessionId) : hostApi(hostId).codexRequest("skills/list", cwd ? { cwds: [cwd] } : {});
    request.then(
      (r) => {
        setSkillsError(null);
        setAllSkills((r as SkillsListResponse).data.flatMap((e) => e.skills));
      },
      (e: unknown) => {
        setSkillsError(e instanceof Error ? e.message : String(e));
        setAllSkills((prev) => prev ?? []);
      },
    );
  };
  useEffect(() => {
    if (!paletteOpen || allSkills) return;
    loadSkills();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteOpen, allSkills, sessionCwd(session)]);
  const skills = useMemo(() => allSkills?.filter((s) => s.enabled) ?? null, [allSkills]);
  // English keywords: the en catalog loads when the palette first opens (i18n); the list ranks again when it arrives.
  const enCatalog = useEnglishCatalog(paletteOpen);
  const paletteItems = useMemo<PaletteItem[]>(() => {
    if (query === null) return [];
    const skillItems: PaletteItem[] = noSkills ? [] : (skills ?? []).map((s) => ({ key: `skill:${s.path}`, kind: "skill", name: s.name, description: s.interface?.shortDescription ?? s.shortDescription ?? s.description, skill: s }));
    return rankEntries(query, [...commandEntries(t, features, agent, busy, enCatalog), ...skillItems]);
  }, [query, skills, t, features, agent, busy, noSkills, enCatalog]);

  const profileMentionFocus = useRef<number | null>(null);
  const mention = mentionAt(text, caret);
  const profileMention = useProfileMentions({
    // A plain `@` also lists this host's profiles (a group after the agents); `p@` / `m@` stay the narrow shortcuts.
    at: mention && !paletteOpen && mentionDismissed !== mention.start ? mention : null,
    text, caret, hostId, sessionId, currentProfile: profile ?? null,
    runtime: session ? runtimeOf(session) : null, features, enabled: !paletteOpen,
    onChange: (value, at) => { setText(value, typing.current ? { history: "typing", composing: typing.current.composing } : undefined); setCaret(at); },
    focusAt: at => { profileMentionFocus.current = at; },
  });
  useLayoutEffect(() => {
    const at = profileMentionFocus.current;
    if (at === null) return;
    profileMentionFocus.current = null;
    textarea.current?.focus();
    textarea.current?.setSelectionRange(at, at);
  }, [text, useRichInput]);
  const mentionOpen = !!mention && !paletteOpen && !profileMention.open && mentionDismissed !== mention.start;
  const mentionSidebar = useApp(s => s.sidebar);
  const mentionByHost = useApp(s => s.byHost);
  const mentionHosts = useApp(s => s.hosts);
  const mentionDaemon = useApp(s => s.daemon);
  const mentionNameOrder = useNameOrderKey();
  // Agents of hosts this desktop is not connected to, from this host's peer directory (lib/peerMentions): searched only.
  const connectedPeer = useCallback((instanceId: string) => !!peerHostIn({ hosts: mentionHosts, byHost: mentionByHost, daemon: mentionDaemon }, instanceId), [mentionHosts, mentionByHost, mentionDaemon]);
  const peerDirs = usePeerDirectories(hostId, mentionOpen && !!mention?.query, connectedPeer);
  const pinyinMatch = useMentionPinyin(mentionOpen ? mention?.query ?? "" : "");
  const connectedAgents = useMemo(() => {
    if (!mentionOpen) return [];
    const focus = mentionHosts?.active ?? "local";
    const ids = new Set([focus, ...(mentionHosts?.hosts?.map(host => host.id) ?? Object.keys(mentionByHost ?? {}))]);
    return agentMentionCandidates([...ids].map(id => {
      const daemon = id === focus ? mentionDaemon : mentionByHost?.[id]?.daemon;
      return { id, label: mentionHosts?.hosts.find(host => host.id === id)?.label ?? id,
        connected: daemon?.kind === "connected", instanceId: daemon?.kind === "connected" ? daemon.instanceId : null,
        sidebar: id === focus ? mentionSidebar : mentionByHost?.[id]?.sidebar ?? null };
    }), hostId, sessionId, mention?.query ?? "", 50, recentAgentPicks("mention", "*"), compareNames, pinyinMatch);
  }, [mentionOpen, mention?.query, mentionSidebar, mentionByHost, mentionHosts, mentionDaemon, hostId, sessionId, mentionNameOrder, pinyinMatch]);
  const mentionAgents = useMemo(() => {
    if (!mentionOpen || !mention?.query || !peerDirs.length) return connectedAgents;
    const peers = peerMentionCandidates(peerDirs, mention.query, recentAgentPicks("mention", "*"), compareNames, 20, pinyinMatch);
    return [...connectedAgents, ...peers].sort(literalMentionFirst);
  }, [connectedAgents, peerDirs, mentionOpen, mention?.query, mentionNameOrder, pinyinMatch]);
  useEffect(() => {
    setMentionResults(null);
    if (!mentionOpen || !mention?.query || !features.has("workspace-fs")) return;
    return startMentionSearch(mention.query,
      (q) => hostApi(hostId).fsSearch({ kind: "session", id: sessionId }, q, 20).then((r) => r.results.map((x) => x.path)),
      setMentionResults);
  }, [mentionOpen, mention?.query, sessionId, hostId, features]);
  const mentionPaths = mentionPathsFor(mentionResults, mentionOpen ? mention?.query ?? null : null);
  // 项目 (owner 2026-11-29): the projects of the owner's host snapshots, PA coordination projects left out (cutex-client mentions/projectMentions).
  const paVersion = usePaAgentsVersion((s) => s.version);
  const mentionProjects = useMemo(() => {
    if (!mentionOpen) return [];
    const focus = mentionHosts?.active ?? "local";
    const ids = new Set([focus, ...(mentionHosts?.hosts?.map(host => host.id) ?? Object.keys(mentionByHost ?? {}))]);
    const paProjects = paHostKeys().projects;
    return projectMentionCandidates([...ids].map(id => ({ id, label: mentionHosts?.hosts.find(host => host.id === id)?.label ?? id,
      sidebar: id === focus ? mentionSidebar : mentionByHost?.[id]?.sidebar ?? null })),
    hostId, sessionId, mention?.query ?? "", recentAgentPicks(PROJECT_RECENT_CONTEXT, "*"), (h, p) => paProjects.has(hostKey(h, p)), 100, compareNames);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paVersion: the PA lists changed
  }, [mentionOpen, mention?.query, mentionSidebar, mentionByHost, mentionHosts, hostId, sessionId, mentionNameOrder, paVersion]);
  // The @ list's categories (owner 2026-11-28/29, cutex-client mentions/atCategories): 全部 is the list as before plus 项目; Ctrl+←/→ (⌘⌥←/→),
  // ↑ from the first result into the strip, or a click picks one. Kept per @ (its start), reset by a new one.
  const [atCategoryPick, setAtCategory] = useState<{ start: number; category: AtCategory } | null>(null);
  // A picked category stays while the query narrows it to nothing (its empty state shows), until a new @.
  const atKept = mentionOpen && atCategoryPick?.start === mention?.start ? atCategoryPick.category : null;
  // 成果 (mention-grants-v1 with artifacts): a pick shares the artifact with the recipient (lib/useMentionGrantsComposer).
  const atCats = atCategories(atOrder, { profiles: profileMention.atTotal > 0 || atKept === "profiles", projects: mentionProjects.length > 0 || atKept === "projects", artifacts: grants.on && features.has("artifacts"), files: features.has("workspace-fs") });
  const atCategory: AtCategory = mentionOpen && atCategoryPick?.start === mention?.start && atCats.includes(atCategoryPick.category) ? atCategoryPick.category : "all";
  const artifactCandidates = useArtifactCandidates(hostId, hostRow?.projectId ?? null, mention?.query ?? "", mentionOpen && atCategory === "artifacts");
  // One flat list per category: rows, the keyboard index and the pick all read it (「@ 列表顺序」 included).
  const atList = atEntries(atCategory, atOrder, { agents: mentionAgents, profilesPreview: mentionOpen ? profileMention.atRows : [], profilesAll: mentionOpen ? profileMention.atAllRows : [], projects: mentionProjects, artifacts: artifactCandidates.rows, files: mentionPaths });
  const mentionPopupOpen = mentionOpen || profileMention.open;
  const popupCount = paletteOpen ? paletteItems.length : profileMention.open ? profileMention.rows.length : mentionOpen ? atList.entries.length : 0;
  const selectedCandidate = candidateIndex(selected, popupCount) ?? 0;
  const atEntryKey = (e: (typeof atList.entries)[number]) => e.kind === "agent" ? `agent:${encodeURIComponent(e.agent.hostId)}:${e.agent.id}` : e.kind === "profile" ? e.profile.key : e.kind === "project" ? `project:${e.project.hostId}:${e.project.id}` : e.kind === "artifact" ? `artifact:${e.artifact.artifactId}` : `file:${e.path}`;
  // Reset on a changed list, not on an unrelated sidebar refresh returning equivalent entries.
  const candidateListKey = JSON.stringify(paletteOpen ? paletteItems.map((item) => item.key) : profileMention.open ? profileMention.rows.map(row => row.key) : atList.entries.map(atEntryKey));
  useEffect(() => setSelected(0), [query, mention?.query, profileMention.query, candidateListKey]);
  // ↑ from the first result into the category strip; back (↓ / Enter / Tab / Esc) to the editor at the same selection.
  const atStripRef = useRef<HTMLDivElement>(null);
  const atStripReturn = useRef<{ start: number; end: number } | null>(null);
  const focusAtTab = (category: AtCategory) => win.requestAnimationFrame(() => atStripRef.current?.querySelector<HTMLElement>(`[data-at-category="${category}"]`)?.focus());
  const enterAtStrip = () => {
    const el = textarea.current;
    atStripReturn.current = { start: el?.selectionStart ?? caret, end: el?.selectionEnd ?? caret };
    focusAtTab(atCategory);
  };
  const leaveAtStrip = (firstResult: boolean) => {
    const back = atStripReturn.current ?? { start: caret, end: caret };
    atStripReturn.current = null;
    if (firstResult) setSelected(0);
    textarea.current?.focus();
    textarea.current?.setSelectionRange(back.start, back.end);
  };

  // ---------- slash dispatch ----------
  const ctx: SlashContext = {
    online,
    hasGoal: !!timeline?.goal,
    planActive: collabMode === "plan",
    features,
    agent,
    busy,
    open(target) {
      if (POPOVERS.has(target)) setPopoverSignal({ kind: target as PopoverKind, nonce: Date.now() });
      else if (PANELS.has(target)) setPanel(target as PanelKind);
      else signalHere(target);
    },
    insert: (value) => {
      setText(value);
      win.requestAnimationFrame(() => textarea.current?.focus());
    },
    notify: (key, vars) => notifyHere(t(key, vars)),
    submitText: async (value) => void (await submit(value, busy ? "queue" : "auto", [], { sessionId, hostId })),
    compact: () => compact(sessionId, hostId),
    // Like the TUI: a new objective over an unfinished goal asks first (in the goal card); over a
    // finished one it just starts fresh.
    setGoal: async (objective) => {
      const goal = timeline?.goal;
      if (goal && goal.status !== "complete") signalHere("goal", `replace:${objective}`);
      else await useApp.getState().replaceGoal(objective, sessionId, hostId);
    },
    goalVerb: async (verb) => {
      if (verb === "edit") return signalHere("goal", "edit");
      if (verb === "clear") return useApp.getState().clearGoal(sessionId, hostId);
      return useApp.getState().setGoal({ status: verb === "pause" ? "paused" : "active" }, sessionId, hostId);
    },
    review: (instructions) => useApp.getState().startReview(instructions, sessionId, hostId),
    setPlan: (on) => setCollabMode(on ? "plan" : "default", sessionId, hostId),
    rename: async (value) => void (session && (await renameAgent(session, t, value))),
    archive: async () => void (session && (await archiveAgent(session, t))),
    fork: () => requestFork(sessionId, null, hostId),
    side: (text) => void openSide(SIDE_CHAT_COMPONENT, { text }, { focus: true }),
    newAgent: () => services.ui.openPage("agent-config.newAgent", hostRow?.projectId ? { project: hostRow.projectId, host: hostId } : { host: hostId }),
    openDiff: () => void openChanges(),
    stopBackground: () => useApp.getState().stopBackgroundTerminals(sessionId, hostId),
    copyLast: async () => {
      const last = timeline ? lastAssistantText(orderedEntries(timeline)) : null;
      if (!last) return false;
      await navigator.clipboard.writeText(last);
      return true;
    },
    exportMarkdown: async () => {
      if (!timeline) return;
      const names = new Map([...(sidebarOf(useApp.getState(), hostId)?.active ?? []), ...(sidebarOf(useApp.getState(), hostId)?.retired ?? [])].map((s) => [s.cutexSessionId, s.displayName]));
      // History pages: export the whole thread, not just the turns loaded so far.
      const full = (await useApp.getState().completeTimeline(sessionId, hostId)) ?? timeline;
      const md = timelineToMarkdown(name, orderedEntries(full), {
        user: t("export.user"),
        assistant: name,
        from: (n, sender) => t("export.from", { name: senderLabel(t, sender?.id, sender?.sourceKind, (sender?.id && names.get(sender.id)) || n) }),
        to: (n) => t("export.to", { name: n }),
        review: t("export.review"),
        reviewTarget: t("export.reviewTarget"),
        plan: t("export.plan"),
      }, (id) => names.get(id) ?? id);
      const path = await api.saveMarkdown(`${name}.md`, md);
      if (path) notifyHere(t("slash.notice.exported", { path }));
    },
    openSettings: (tab) => {
      // Host pages open on the agent's host (the settings host picker; reset when Settings closes).
      if (hostId !== (useApp.getState().hosts?.active ?? "local")) setSettingsHost(hostId);
      if (tab === "logout") useApp.getState().openSettings("profiles", { profile: profile ?? undefined, anchor: "account" });
      else useApp.getState().openSettings(tab);
    },
  };

  const run = async (id: Parameters<typeof runSlash>[0], args: string) => {
    try {
      await runSlash(id, args, ctx);
    } catch (e) {
      // A busy Claude agent's refusal of /fork (lib/structuralGate) is information, not a failure.
      const { text, refused } = structuralErrorText(e);
      notifyHere(text, refused ? "info" : "error");
    }
  };

  const focusEnd = () =>
    win.requestAnimationFrame(() => {
      const el = textarea.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      setCaret(el.value.length);
    });

  // ---------- composer.action (docs/desktop-modules.md §31; lib/composerActions.ts): module actions in this box ----------
  // They read the draft and its selection and replace a part as one undo step.
  const draftNow = useRef(text);
  draftNow.current = text;
  const actions = useComposerActions(sessionId, hostId, {
    read: () => {
      const el = textarea.current;
      const value = draftNow.current;
      return { text: value, selectionStart: el?.selectionStart ?? value.length, selectionEnd: el?.selectionEnd ?? value.length };
    },
    replace: (start, end, insert, expected) => {
      const cur = draftNow.current;
      if (start < 0 || end > cur.length || start > end || cur.slice(start, end) !== expected) return false;
      const next = cur.slice(0, start) + insert + cur.slice(end);
      const caret = start + insert.length;
      // One undo step (it arrives through the textarea as input; the rich input's history otherwise).
      markDraftStep();
      const el = textarea.current;
      if (!useRichInput && el && "tagName" in el && insertUndoable(el, start, end, insert, next)) {
        draftNow.current = next;
        setCaret(caret);
        return true;
      }
      draftNow.current = next;
      setText(next);
      setCaret(caret);
      win.requestAnimationFrame(() => {
        textarea.current?.focus();
        textarea.current?.setSelectionRange(caret, caret);
      });
      return true;
    },
    focus: () => textarea.current?.focus(),
  });
  const [actionButtons, setActionButtons] = useState<HTMLElement | null>(null);
  const [actionPanel, setActionPanel] = useState<HTMLElement | null>(null);

  /** Put `$name` in the draft and bind it as a skill input (palette: replaces the `/query`; "+": appends). */
  const pickSkill = (skill: SkillMetadata, mode: "replace" | "append") => {
    const token = skillToken(skill.name);
    groupDraft(() => {
      setPickedSkills((prev) => [...prev, { name: skill.name, path: skill.path }]);
      if (mode === "replace") setText(token);
      else setText((prev) => appendToken(prev, token));
    });
    if (mode !== "replace") focusEnd();
  };

  const pickPalette = (index: number, viaTab = false) => {
    const item = paletteItems[index];
    if (!item) return;
    if (item.kind === "skill" && item.skill) return pickSkill(item.skill, "replace");
    const spec = slashSpec(item.name)!;
    if (viaTab || spec.pick === "insert") {
      setText(`/${spec.id} `);
      return;
    }
    setText("", { history: "none" });
    endDraftHistory();
    void run(spec.id, "");
  };

  const pickMention = (index: number) => {
    if (!mention) return;
    const entry = atList.entries[index];
    if (!entry) return;
    if (entry.kind === "profile") {
      // A profile row: the same model / effort cascade as `p@` (lib/useProfileMentions).
      profileMention.pickAt(entry.index, atCategory === "profiles");
      return;
    }
    if (entry.kind === "artifact") {
      const inserted = grants.pickedArtifact(entry.artifact);
      const after = text.slice(mention.end), separator = after.startsWith(" ") ? "" : " ";
      const caretAt = mention.start + inserted.length + separator.length;
      setText(text.slice(0, mention.start) + inserted + separator + after);
      setCaret(caretAt);
      profileMentionFocus.current = caretAt;
      return;
    }
    // A peer-directory agent is a reference only: sharing needs its own host, which this desktop does not reach.
    if (entry.kind === "agent" && !isPeerMention(entry.agent)) grants.pickedAgent(entry.agent);
    const atom = entry.kind === "agent" ? (() => {
      rememberAgentPick("mention", "*", mentionRecentKey(entry.agent.hostId, entry.agent.id));
      return agentMentionInsert(entry.agent, hostId);
    })() : entry.kind === "project" ? (() => {
      rememberAgentPick(PROJECT_RECENT_CONTEXT, "*", projectRecentKey(entry.project.hostId, entry.project.id));
      return projectMentionInsert(entry.project, hostId);
    })() : null;
    const next = atom !== null ? (() => {
      const after = text.slice(mention.end);
      const separator = after.startsWith(" ") ? "" : " ";
      return { text: text.slice(0, mention.start) + atom + separator + after, caret: mention.start + atom.length + separator.length };
    })() : insertMention(text, mention, (entry as { path: string }).path);
    setText(next.text);
    setCaret(next.caret);
    win.requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  // ---------- images ----------
  // 上传文件 (shared file transfer 1C): plain files go to the agent's host as they are added; the message carries them.
  const draftFiles = useDraftFiles(hostId, sessionId);
  const takesFiles = hostTakesFiles(features);
  const fileUsage = useFileUsage(hostId, sessionId, draftFiles, takesFiles && draftFiles.length > 0);
  const reportAdded = (added: FileUploadView[]) => {
    for (const f of added) {
      if (f.errorCode === "tooLarge") notifyHere(t("fileUpload.tooLarge", { name: f.name }), "error");
      else if (f.errorCode === "unreadable") notifyHere(t("fileUpload.unreadableNamed", { name: f.name }), "error");
    }
    if (added.some(f => f.errorCode === "tooMany")) {
      notifyHere(t("fileUpload.tooMany", { n: FILE_ATTACHMENTS_PER_MESSAGE }), "error");
    }
  };
  const uploadFiles = async (files?: File[]) => {
    if (!takesFiles) { notifyHere(t("fileUpload.unsupportedHost"), "error"); return; }
    const room = FILE_ATTACHMENTS_PER_MESSAGE - draftFiles.length;
    if (room <= 0) { notifyHere(t("fileUpload.tooMany", { n: FILE_ATTACHMENTS_PER_MESSAGE }), "error"); return; }
    try {
      const added = files ? await addFiles(hostId, sessionId, files) : await pickFiles(hostId, sessionId);
      if (files && added.length < files.length) notifyHere(t("fileUpload.noPath"), "error");
      reportAdded(added);
    } catch (e) {
      notifyHere(attachmentFailure("file", e), "error");
    }
  };
  const addImageFiles = async (files: File[]) => {
    const target = captureDraft();
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (imgs.length === 0) return false;
    if (!imagesAllowed) {
      notifyHere(t("users.access.noImages"), "error");
      return true;
    }
    if (!canImages) {
      notifyHere(t("composer.image.unsupported"), "error");
      return true;
    }
    for (const file of imgs) {
      const url = await imageFileToDataUrl(file, maxImageBytes(agent));
      if (!url) {
        notifyHere(t("composer.image.tooLarge", { name: file.name || "image" }), "error");
        continue;
      }
      target.setImages((prev) => [...prev, { id: `img-${++imageSeq}`, name: file.name || "image", preview: url, source: { kind: "data", url } }]);
    }
    return true;
  };
  // 图片编辑: the attachment being edited, in the draft it belongs to (saved into that draft even if the view moved on).
  const [editingImage, setEditingImage] = useState<{ id: string; target: ReturnType<typeof captureDraft> } | null>(null);
  const editImage = (id: string) => {
    const img = images.find((x) => x.id === id);
    if (!img) return;
    if (!editableSrc(img)) { notifyHere(t("imageEdit.unavailable"), "error"); return; }
    setEditingImage({ id, target: captureDraft() });
  };
  const restoreImage = (id: string, target = captureDraft()) => {
    target.setImages((prev) => prev.map((x) => (x.id === id ? restoreOriginal(x) : x)));
    notifyHere(t("imageEdit.restored"));
  };
  const editing = editingImage ? images.find((x) => x.id === editingImage.id) : undefined;
  const editingSrc = editing ? editableSrc(editing) : null;
  const pickImages = async () => {
    const target = captureDraft();
    try {
      // Picked on the agent's host's connection (a remote host uploads only the files it handed out).
      for (const p of await pickHostImagesForDraft(hostId, hostApi(hostId), target.signal, maxImageBytes(agent))) {
        if (p.error) notifyHere(t(p.error === "tooLarge" ? "composer.image.tooLarge" : "composer.image.unreadable", { name: p.name }), "error");
        else if (p.shrunk && p.preview) { const url = p.preview; target.setImages((prev) => [...prev, { id: `img-${++imageSeq}`, name: p.name, preview: url, source: { kind: "data", url } }]); }
        else target.setImages((prev) => [...prev, { id: `img-${++imageSeq}`, name: p.name, preview: p.preview, pickedLocally: true, source: { kind: "path", path: p.path } }]);
      }
    } catch (e) {
      notifyHere(e instanceof Error ? e.message : String(e), "error");
    }
  };
  const onPaste = (e: ClipboardEvent<HTMLElement>) => {
    const files = [...e.clipboardData.files];
    const others = files.filter((f) => !f.type.startsWith("image/"));
    if (others.length) {
      e.preventDefault();
      void uploadFiles(others);
      if (others.length < files.length) void addImageFiles(files);
      return;
    }
    if (files.some((f) => f.type.startsWith("image/"))) {
      e.preventDefault();
      void addImageFiles(files);
      return;
    }
    const el = textarea.current;
    const start = el?.selectionStart ?? text.length, end = el?.selectionEnd ?? start;
    if (grants.paste(e, (insert) => {
      const cur = draftNow.current;
      const next = cur.slice(0, start) + insert + cur.slice(Math.min(end, cur.length));
      markDraftStep();
      draftNow.current = next;
      setText(next);
      setCaret(start + insert.length);
      profileMentionFocus.current = start + insert.length;
    })) return;
    markDraftStep();
  };

  /** Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (and the edit menu's 撤销 / 重做): one step of the whole draft, the caret where it changed. */
  const travelDraft = (redo: boolean) => {
    const before = text;
    const restored = redo ? redoDraft() : undoDraft();
    if (!restored || restored.text === before) return;
    const at = changedEnd(before, restored.text);
    setCaret(at);
    profileMentionFocus.current = at;
  };
  useHistoryBeforeInput(textarea as React.RefObject<HTMLElement | null>, travelDraft, !useRichInput);
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    setDragOver(false);
    // Rows of the 文件 explorer: their paths as mentions (lib/workspaceDrag).
    if (e.dataTransfer.types.includes(WORKSPACE_PATHS_MIME)) {
      e.preventDefault();
      const paths = parseDraggedPaths(e.dataTransfer.getData(WORKSPACE_PATHS_MIME));
      if (paths.length) useApp.getState().insertIntoComposer(sessionId, mentionText(paths), "append", undefined, hostId);
      return;
    }
    const files = [...e.dataTransfer.files];
    if (files.length === 0) return;
    e.preventDefault();
    // Images keep the image path (the model sees them); other files are uploaded as plain attachments.
    const others = files.filter((f) => !f.type.startsWith("image/"));
    if (others.length) void uploadFiles(others);
    if (others.length < files.length) void addImageFiles(files);
  };

  // ---------- send ----------
  // Idle → "auto" (start), busy → "queue" (after current turn). cutex with queue-idle-start would
  // also start an idle "queue" submit (unless the queue is paused); older cutex would leave it
  // queued. "auto" while busy = steer into the running turn; "interrupt" stops the turn and sends
  // this instead (Ctrl+Shift+Enter).
  const interruptAndSendSteers = async () => {
    try {
      await useApp.getState().interruptAndSendSteers(sessionId, hostId);
    } catch (e) {
      notifyAction(e);
    }
  };

  // Esc elsewhere in the conversation (not in the textarea, whose onKeyDown below handles it):
  // same actions; a delegation turn wants a second Esc (lib/escInterrupt.ts).
  useConversationEsc(
    {
      preset: sendKeys,
      turnId: busy ? (timeline?.activeTurnId ?? null) : null,
      pendingSteers: steersWaiting,
      delegation: !!delegation,
      blocked: !!panel || popupCount > 0 || (timeline?.pending.size ?? 0) > 0 || actions.open,
      focused,
    },
    {
      arm: () => notifyHere(t("composer.escAgainDelegation")),
      act: (action) => void (action === "interrupt" ? interruptWithFeedback(t, sessionId, hostId) : interruptAndSendSteers()),
    },
  );

  // 插入 / 全部合并插入 while the agent may run a delegation turn (lib/delegationInsert): 加入此委托 / 保持排队, a re-read
  // while the composer cannot tell, and 加入此委托 on the spot after a host delegationTurn refusal (owner 2026-12-17).
  const insertContext = (): InsertContext => ({
    hostId, sessionId, delegation, joinIntent, unconfirmed: delegationUnconfirmed, allowSteerKeys: delegationSteerKeys,
    notify: (text) => notifyHere(text),
    confirmJoin: (preview) => confirmDialog(t("delegationTurn.joinQueuedConfirm", { text: preview.slice(0, 80) }), false, { ok: t("delegationTurn.choice.join"), cancel: t("delegationTurn.keepQueued") }),
  });
  const sendQueuedNow = async (item: QueueItem) => {
    // This agent, as of the click: the confirm may stay open while the owner switches agents.
    const agentId = sessionId;
    await insertWithDelegationCheck(insertContext(), queueItemText(item), (join, refusal) => queueSendNow(item, agentId, hostId, join, refusal ? { delegationRefusal: refusal } : undefined));
  };

  // 「全部合并插入」: the same delegation-turn guard as 插入, then one merged insert.
  const mergeQueuedNow = async (list: QueueItem[]) => {
    const agentId = sessionId;
    const joinDelegation = await joinForInsert(insertContext(), list.map(queueItemText).join(" / "));
    if (joinDelegation === null) return;
    await useApp.getState().queueMergeInsert(list, agentId, hostId, joinDelegation);
  };

  const pausedAction = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (e) {
      notifyAction(e);
    }
  };

  /** `explicit`: an explicit 插话 (Ctrl+Enter), not the 插话优先 preset's plain Enter (lib/imageSteer draftSteerPlan). */
  const send = async (how: "send" | "steer" | "join" | "queue" | "interruptSend", enterDecision?: (decision: EnterDecision) => void, explicit = false) => {
    const trimmed = text.trim();
    if (!trimmed && images.length === 0 && draftFiles.length === 0) { enterDecision?.("no-content"); return; }
    if (draftFiles.length > FILE_ATTACHMENTS_PER_MESSAGE) {
      notifyHere(t("fileUpload.tooMany", { n: FILE_ATTACHMENTS_PER_MESSAGE }), "error");
      enterDecision?.("unhandled");
      return;
    }
    // Files still on their way (or failed) hold the message: it goes once every file is on the host.
    if (!draftFilesReady(draftFiles)) {
      notifyHere(t(draftFiles.some((f) => f.state === "failed") ? "fileUpload.failedHoldsSend" : "fileUpload.waitForUploads"), "error");
      enterDecision?.("unhandled");
      return;
    }
    if (sending) { enterDecision?.("interrupt-busy"); return; }
    const command = images.length === 0 && draftFiles.length === 0 ? parseSlash(trimmed) : null;
    if (command) {
      enterDecision?.("command");
      setText("", { history: "none" });
      endDraftHistory();
      await run(command.id, command.args);
      return;
    }
    // Images in the draft, then the chat moved to a model that takes none (e.g. DSH Flash → Pro): say so and keep the
    // draft (remove the images, or switch back) instead of a turn the runtime refuses.
    if (images.length > 0 && !canImages) {
      notifyHere(t("composer.image.unsupported"), "error");
      enterDecision?.("unhandled");
      return;
    }
    const extra: ExtraInput[] = [...imageInputItems(images), ...fileInputItems(draftFiles), ...(noSkills ? [] : boundSkills(text, pickedSkills)).map((s) => ({ type: "skill" as const, name: s.name, path: s.path }))];
    if (extra.length > MAX_EXTRA_INPUTS) {
      notifyHere(t("composer.extraLimit", { n: MAX_EXTRA_INPUTS }), "error");
      enterDecision?.("unhandled");
      return;
    }
    const draft = profileMention.sendText();
    lastSend.current = how;
    if (grants.on && useMentionGrants.getState().sending[grants.draft]?.phase === "preparing") { enterDecision?.("interrupt-busy"); return; }
    // 提及共享: nothing leaves until every chip that adds access is checked (a remote resource prepared on its host).
    const grantPlan = grants.hasChips ? await grants.plan() : { kind: "none" as const };
    if (grantPlan.kind === "blocked") { enterDecision?.("interrupt-busy"); return; }
    if (grants.on) clearSendState(grants.draft);
    // A message sent after a jump: 回到 goes away (§19.7).
    noteSent(sessionId);
    // The timeline goes to the bottom and follows the new bubble / queue entry (lib/stickToBottom).
    followAfterSend(sessionId);
    // No same-turn steering (Claude): a steer waits in the queue instead (cutex would queue it too).
    const wantsJoin = how === "join" || (how === "steer" && !!delegation);
    const joinDelegation = wantsJoin && canJoin && !noSteer ? joinIntent : undefined;
    const strategy = wantsJoin
      ? (joinDelegation && !noSteer ? "auto" : "queue")
      : strategyFor(steerAction(how, agent), sendBusy);
    if (wantsJoin && !joinDelegation) notifyHere(t(noSteer ? "queue.steer.runtimeNoSteer" : "queue.steer.joinChanged"), "error");
    // Images while a turn runs (image-input-steering): cutex queues an ordinary send by default; an explicit
    // 插话 steers the queued item at once, or — the runtime cannot insert images — stays queued and says so.
    const imagePlan = how === "steer" && explicit && !wantsJoin && strategy === "auto"
      ? draftSteerPlan({ feature: imageSteerFeature, busy: sendBusy, images: hasImageInput(extra), mode: imageSteering })
      : "plain";
    if (imagePlan === "refuse") notifyHere(t("queue.steer.imageUnsupported"));
    // Ctrl+Shift+Enter would take more unread 插话 along than the host accepts with a draft: refused whole, the draft
    // stays here (one interrupt would drop the ones left out).
    if (strategy === "interrupt" && ledgerMode && sendsManyAtOnce(features) && ledgerSteers > SUBMIT_SELECTION_MAX) {
      notifyHere(t("interruptSend.tooMany", { max: SUBMIT_SELECTION_MAX }), "error");
      enterDecision?.("interrupt-busy");
      return;
    }
    const merge = grantPlan.kind !== "ready" && strategy === "interrupt" && features.has("queue-pause") && pendingSteers?.some(p => (p.state ?? "waiting") === "waiting");
    if (merge) {
      const limit = interruptDraftLimit(useApp.getState(), hostId, sessionId, extra);
      if (limit) {
        notifyHere(limit, "error");
        enterDecision?.("interrupt-busy");
        return;
      }
    }
    // Optimistic (lib/outbox): the draft leaves the composer at once and shows up where it will land
    // (queue tray / steers / timeline) as 发送中…; a failure stays there with retry / edit / discard.
    markFilesSent(hostId, sessionId, draftFiles.map(f => f.id));
    clearDraft();
    // Ctrl+Shift+Enter with steers waiting: they and this text go out as one message (no pause).
    if (merge) {
      setSending(true);
      try {
        enterDecision?.("dispatched");
        await useApp.getState().interruptAndSend(draft, extra, sessionId, hostId);
      } catch (e) {
        // Not stopped: the store put the text back into the composer.
        notifyAction(e);
      } finally {
        setSending(false);
      }
      return;
    }
    enterDecision?.("dispatched");
    if (grantPlan.kind === "ready") {
      // The draft left the composer; a grant refusal brings it back whole (text and chips) with the reason beside the chip.
      const grantBinding = captureHostAction(hostId);
      const grantDraft = grants.draft;
      grants.clear();
      void submit(draft, imagePlan === "refuse" ? "queue" : strategy, extra, { sessionId, hostId, joinDelegation, keepFailed: false, clientUserMessageId: grantPlan.messageId, mentionGrants: grantPlan.mentionGrants })
        .then(result => {
          if (!result || !grantBinding()) return;
          const messageId = grantPlan.messageId;
          const receipt = result.mentionGrantReceipt?.messageId === messageId ? result.mentionGrantReceipt : null;
          if (result.disposition === "received") {
            // The host has the message. The grant may still be awaiting dispatch.
            noteGrantsSent({ hostId, recipientSessionId: sessionId, messageId, items: grantPlan.items,
              receipt: { messageId, state: "pending", grantIds: [] } });
          } else noteGrantsSent({ hostId, messageId, items: grantPlan.items, receipt });
        }, error => {
          const refusal = mentionGrantFailureOf(error);
          if (!refusal) return;
          if (!draftNow.current.trim()) { setText(draft); setCaret(draft.length); }
          restoreDraftGrants(grantDraft, grantPlan.snapshot);
          noteSubmitRefusal(grantDraft);
          setSendFailure(grantDraft, refusal);
        });
      return;
    }
    if (grants.on) grants.clear();
    void submit(draft, imagePlan === "refuse" ? "queue" : strategy, extra, { sessionId, hostId, joinDelegation, ...(imagePlan === "queueThenSteer" ? { steerImages: true } : {}) }).catch(() => {});
  };
  const lastSend = useRef<"send" | "steer" | "join" | "queue" | "interruptSend">("send");
  /** 重试: the refused / unchecked chips are checked again, then the same send. */
  const retryGrantSend = async () => {
    const chips = useMentionGrants.getState().drafts[grants.draft] ?? {};
    clearSendState(grants.draft);
    clearSubmitRefusal(grants.draft);
    await Promise.all(Object.values(chips).filter(chip => grants.cited.has(chip.key) && (chip.failure || chip.check.state !== "ready" && chip.check.state !== "sufficient")).map(chip => checkChip(grants.draft, grants.recipient, chip.key)));
    void send(lastSend.current);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const eventLagMs = e.key === "Enter" ? performance.now() - e.timeStamp : 0;
    const report = (decision: EnterDecision) => {
      if (e.key === "Enter") traceEnter({ decision, composing: isImeComposing(e),
        ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey,
        hasContent: !!text.trim() || images.length > 0, eventLagMs });
    };
    const candidate = composerCandidateKey({ key: e.key, shift: e.shiftKey, isComposing: isImeComposing(e) }, popupCount, selected);
    if (candidate === "composing") { report("ime-confirm"); return; }
    const undoKey = undoKeyOf(e);
    if (undoKey) {
      // The draft's own history (text, attachments, skills); the native one would miss everything but typed text.
      e.preventDefault();
      travelDraft(undoKey === "redo");
      return;
    }
    // A composer.action's own command (lib/composerActions.ts), before the popups.
    if (actions.commandKey(e)) return;
    if (e.key === "F2" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && grants.menuAtCaret(composerMentionTokens(text, grants.on), caret)) { e.preventDefault(); return; }
    if (mentionOpen && mention) {
      const el = textarea.current;
      const keyEvent = { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey, isComposing: isImeComposing(e), keyCode: (e.nativeEvent as globalThis.KeyboardEvent | undefined)?.keyCode };
      const step = atCategoryStep(keyEvent, isMacPlatform(), { open: true, categories: atCats.length, collapsed: !el || el.selectionStart === el.selectionEnd });
      if (step) { e.preventDefault(); setAtCategory({ start: mention.start, category: stepCategory(atCats, atCategory, step) }); return; }
      if (atStripEnter(keyEvent, { strip: atStripShown, selected: popupCount ? selectedCandidate : 0 })) { e.preventDefault(); enterAtStrip(); return; }
    }
    if (profileMention.open && (e.key === "Escape" || (profileMention.cascade && e.key === " "))) {
      e.preventDefault();
      profileMention.exit(e.key === " ");
      return;
    }
    if (profileMention.open && popupCount === 0 && (e.key === "Enter" || e.key === "Tab")) {
      e.preventDefault();
      report("mention-pick");
      return;
    }
    if (popupCount > 0 || paletteOpen || mentionPopupOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (popupCount > 0) setSelected((i) => ((candidateIndex(i, popupCount) ?? 0) + (e.key === "ArrowDown" ? 1 : popupCount - 1)) % popupCount);
        return;
      }
      if (candidate) {
        e.preventDefault();
        report(paletteOpen ? "palette-pick" : "mention-pick");
        if (paletteOpen) pickPalette(candidate.index, e.key === "Tab");
        else if (profileMention.open) profileMention.pick(candidate.index);
        else pickMention(candidate.index);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (paletteOpen) setPaletteDismissed(text);
        else if (mention) setMentionDismissed(mention.start);
        return;
      }
    }
    // An open composer.action takes the keys first (its Esc / Enter); send, steer and queue keys are held meanwhile.
    if (actions.openKey(e)) {
      if (e.key === "Enter") report("unhandled");
      return;
    }
    // A right-side layer in front (maximised / full screen / narrow drawer) takes this Esc first (App).
    if (e.key === "Escape" && (panel || anyOverlayOpen() || sideLayersActive())) return;
    const el = textarea.current;
    if (!el) return;
    const keyAction = composerKeyAction(
      sendKeys,
      { key: e.key, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey },
      { busy, held, hasContent: !!text.trim() || images.length > 0, pendingSteers: steersWaiting, collapsedSelection: el.selectionStart === el.selectionEnd, multilineNewline },
    );
    if (!keyAction) { report((e.shiftKey || multilineNewline) && !e.ctrlKey && !e.metaKey && !e.altKey ? "newline" : "unhandled"); return; }
    const action = delegationKeyAction(keyAction, guardKeys);
    e.preventDefault();
    if (action === "interrupt") { report("dispatched"); void interruptWithFeedback(t, sessionId, hostId); }
    else if (action === "interruptSendSteers") { report("dispatched"); void interruptAndSendSteers(); }
    else void send(action, report, action === "steer" && (e.ctrlKey || e.metaKey));
  };

  const paletteRows: PaletteRow[] = paletteItems.map((item) => ({
    key: item.key,
    label: `${item.kind === "skill" ? "$" : "/"}${item.name}`,
    description: item.disabledReason ? `${item.description} · ${item.disabledReason}` : item.description,
    disabled: !!item.disabledReason,
    tag: item.kind === "skill" ? t("slash.skillTag") : undefined,
  }));
  const groupLabel = (group: string, g: { shown: readonly unknown[]; total: number; cut: boolean }) => g.cut ? t("mention.groupMore", { group, shown: g.shown.length, total: g.total }) : group;
  const agentGroupLabel = groupLabel(t("mention.agents"), atList.agents);
  const profileTotal = atCategory === "profiles" ? atList.profiles.length : profileMention.atTotal;
  const profileGroup = groupLabel(t("mention.profileGroup"), { shown: atList.profiles, total: profileTotal, cut: profileTotal > atList.profiles.length });
  const projectGroup = groupLabel(t("mention.projects"), atList.projects);
  // 提及共享: an agent outside this project or host is reached only through a grant (the chip offers one).
  const unreachable = (agent: { sameProject: boolean; hostId: string }) => grants.on && !isPeerMention(agent) && (!agent.sameProject || agent.hostId !== hostId);
  const mentionRows: PaletteRow[] = atList.entries.map((e): PaletteRow => {
    if (e.kind === "agent") {
      const agent = e.agent;
      const presence = t(`mention.${agent.presence}`);
      const peer = isPeerMention(agent);
      const directoryAgent = peer ? peerMentionRow(agent) : null;
      const presentation = readPeerAgentPresentation(directoryAgent?.presentation);
      const account = presentation?.accountDisplayName;
      const meta = peer ? (account ? <PeerAccountChip name={account} badgeColor={presentation?.badgeColor} /> : undefined)
        : agent.session.profile ? <AgentProfileChip profile={agent.session.profile} hostId={agent.hostId} /> : undefined;
      return { key: atEntryKey(e), label: agent.label, group: agentGroupLabel,
        description: peer ? t("mention.peerDirectory", { host: mentionHosts?.hosts.find(h => h.id === hostId)?.label ?? hostId, presence }) : `${agent.sameProject ? t("mention.sameProject") + " · " : ""}${presence}`,
        tag: unreachable(agent) ? t("mention-grants.at.unreachable") : undefined,
        ariaLabel: [unreachable(agent) ? t("mention-grants.at.unreachableLabel", { name: agent.label }) : t("mention.agentMention", { name: agent.label }), presence, account].filter(Boolean).join(" · "),
        meta,
        icon: peer ? <PeerDirectoryAvatar hostId={hostId} peerId={agent.hostInstanceId} agent={directoryAgent} name={agent.name} size={20} />
          : <MentionAgentAvatar hostId={agent.hostId} session={agent.session} name={agent.name} size={20} status={{ presence: agent.presence }} /> };
    }
    if (e.kind === "profile") {
      const row = e.profile;
      return { key: row.key, label: row.label, description: row.description, group: profileGroup,
        ariaLabel: t("mention.profileMention", { name: row.label }),
        icon: <ProfileAvatar profile={row.profile} size={20} host={hostId} /> };
    }
    if (e.kind === "project") {
      const p = e.project;
      const label = p.hostId === hostId ? p.name : `${p.name}@${p.hostLabel}`;
      const director = p.director ? t("mention.projectDirector", { name: p.director }) : t("mention.projectNoDirector");
      return { key: atEntryKey(e), label, group: projectGroup,
        description: `${p.current ? t("mention.currentProject") + " · " : ""}${director}`,
        ariaLabel: t("mention.projectMention", { name: label }) + ` · ${director}`,
        icon: <Icon name="project" size="md" className="text-subtle" /> };
    }
    if (e.kind === "artifact") {
      const a = e.artifact;
      return { key: atEntryKey(e), label: `${a.name} v${a.version}`, description: a.projectName, group: t("mention-grants.at.cat.artifacts"),
        tag: a.unreachable ? t("mention-grants.at.unreachable") : undefined,
        ariaLabel: a.unreachable ? t("mention-grants.at.unreachableLabel", { name: a.name }) : a.name,
        icon: <Icon name="artifact" size="md" className="text-subtle" /> };
    }
    const p = e.path, slash = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
    return { key: atEntryKey(e), group: t("mention.title"), label: slash >= 0 ? p.slice(slash + 1) : p, description: slash >= 0 ? p.slice(0, slash) : undefined };
  });
  const catLabel = (c: AtCategory) => t(c === "artifacts" ? "mention-grants.at.cat.artifacts" : `mention.cat.${c}` as MessageKey);
  // The strip sits outside the listbox (W3C tabs): roving focus, ←/→ switch, ↓ / Enter back to the editor at its caret
  // with the first result, Esc back to the same caret.
  const atStripShown = mentionOpen && atCats.length > 1;
  const atCategoryStrip = atStripShown ? (
    <div ref={atStripRef} role="tablist" aria-label={t("mention.categories")} aria-controls={mentionListId} className="flex flex-wrap gap-1 px-2 pt-0.5 pb-1" data-at-categories=""
      onKeyDown={(e) => {
        if (isImeComposing(e)) return;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          const next = stepCategory(atCats, atCategory, e.key === "ArrowLeft" ? -1 : 1);
          if (mention) setAtCategory({ start: mention.start, category: next });
          focusAtTab(next);
        } else if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          leaveAtStrip(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          leaveAtStrip(false);
        } else if (e.key === "Tab") {
          leaveAtStrip(true);
          e.preventDefault();
        }
      }}>
      {atCats.map(c => <button key={c} type="button" role="tab" id={`${mentionListId}-cat-${c}`} tabIndex={c === atCategory ? 0 : -1} aria-selected={c === atCategory} data-at-category={c}
        onClick={() => { if (mention) setAtCategory({ start: mention.start, category: c }); }}
        className={`rounded-md px-2 py-0.5 text-xs focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none ${c === atCategory ? "bg-surface-2 text-foreground" : "text-subtle hover:text-foreground"}`}>{catLabel(c)}</button>)}
      <span className="sr-only" aria-live="polite">{t("mention.catAnnounce", { category: catLabel(atCategory), n: popupCount })}</span>
    </div>
  ) : null;

  const statusRows = (): StatusRow[] => {
    const usage = timeline?.contextUsage;
    const k = formatTokens;
    return [
      { label: t("slash.status.model"), value: modelShown ? (currentModel && modelShown !== currentModel ? `${modelShown} (${currentModel})` : modelShown) : "—" },
      { label: t("slash.status.effort"), value: effortText(t, effortShown) },
      acpPermissionsEditable
        ? { label: t("slash.status.permissions"), value: t(acpPermissionLabelKey(acpPresetOf(acpSessionPair(session?.runtimeDefaults as Record<string, unknown> | null | undefined)))) }
        : { label: t("slash.status.permissions"), value: agent.runtime === "kimi" ? t("kimi.permission.chip") : agent.runtime === "antigravity" ? geminiApprovalStatus() : mode ? t(`composer.mode.${mode}` as MessageKey) : "—", tone: agent.runtime !== "kimi" && agent.runtime !== "antigravity" && mode === "full" ? "warn" : undefined },
      { label: t("slash.status.collab"), value: t(collabMode === "plan" ? "composer.collab.plan" : "composer.collab.default"), tone: collabMode === "plan" ? "accent" : undefined },
      { label: t("slash.status.profile"), value: profile ?? t("composer.quota.noProfile") },
      { label: t("slash.status.cwd"), value: settings?.cwd ?? sessionCwd(session) ?? "—" },
      { label: t("slash.status.context"), value: usage?.window ? `${k(usage.used)} / ${k(usage.window)} (${Math.round((usage.used / usage.window) * 100)}%)` : "—" },
      { label: t("slash.status.goal"), value: timeline?.goal ? `${timeline.goal.objective} · ${knownOr(t, "goal.status", timeline.goal.status, "goal.status.other")}` : "—" },
      { label: t("slash.status.runtime"), value: session ? `${session.runtime.status}${busy ? ` · ${t("slash.status.busy")}` : ""}` : "—" },
      { label: t("slash.status.thread"), value: timeline?.threadId ?? "—" },
    ];
  };

  const planAvailable = !!collabModes?.some((m) => m.mode === "plan");
  const setPlan = async (on: boolean) => {
    try {
      // null = stale (selection / host changed meanwhile): nothing to report.
      if ((await setCollabMode(on ? "plan" : "default", sessionId, hostId)) === false) notifyHere(t("slash.notice.planUnavailable"), "error");
    } catch (e) {
      notifyHere(e instanceof Error ? e.message : String(e), "error");
    }
  };

  const sig = (kind: PopoverKind) => (popoverSignal?.kind === kind ? popoverSignal.nonce : 0);
  const hasContent = !!text.trim() || images.length > 0 || draftFiles.length > 0;
  // 暂停智能体 (agent-pause): a send queues; 继续并发送 resumes first.
  const agentPause = useAgentPause(hostId, sessionId);
  const revertPause = useRevertPause(hostId, sessionId);
  // A project pause holds the member too (lib/projectPause): its row with 恢复项目, and the queue's resume says why it can't help.
  const projectPause = useProjectPause(hostId, sessionId);
  const reviewing = useReviewActive(hostId, sessionId);
  const sendingPaused = ledgerMode ? stopHold || deliveryPaused(ledger?.delivery)
    : !queueHandoff && !paused.steers.length && (stopHold || queuePause?.reason === "interrupted");
  const resumeWithAgent = !!agentPause && !projectPause && !reviewing && sendingPaused;
  const [resumingQueue, setResumingQueue] = useState<string | null>(null);
  const resumeKey = viewKey(hostId, sessionId);
  const hideSendingResume = resumeWithAgent || resumingQueue === resumeKey;
  const resumeBoth = async () => {
    setResumingQueue(resumeKey);
    try {
      await resumeAgentAndQueue(hostId, sessionId);
    } finally {
      setResumingQueue(key => key === resumeKey ? null : key);
    }
  };
  const projectBlock = projectPause ? t("projectPause.blocked", { project: projectPause.name }) : null;
  useRegisterRevertSender(hostId, sessionId, { reverted, text, images, pickedSkills },
    projectBlock || (agentPause ? t("conversation.incoming.afterResume") : sending ? t("conversation.incoming.busy") : ""),
    () => void send("send"));
  return (
    <div ref={rootRef} className="side-col side-col-composer relative flex min-h-0 w-full flex-col px-4 pb-3">
      <FirstConversationHint hostId={hostId} sessionId={sessionId} timeline={timeline} timelineRev={timelineRev}
        records={ledgerMode ? ledger?.records : undefined} draft={text} cwd={sessionCwd(session)} inProject={!!hostRow?.projectId} canCreate={features.has("human-create-agent")} />
      {importingSkills && <ClaudeSkillsImportDialog hostId={hostId} onClose={() => setImportingSkills(false)} onImported={loadSkills} />}
      {/* 在主界面调整: the input card is the 输入区 region (its panel opens above it, components/CustomizeHost). */}
      <div className="group/inputcard relative flex min-h-0 flex-col rounded-inner" data-customize-region="composer">
        {paletteOpen && (
          <SlashPalette
            title={t("slash.title")}
            rows={paletteRows}
            selected={selectedCandidate}
            empty={t("slash.empty")}
            footer={t("slash.footer")}
            onHover={setSelected}
            onPick={(i) => pickPalette(i)}
          />
        )}
        {profileMention.open && <SlashPalette
          title={profileMention.title} listId={mentionListId} rows={profileMention.rows}
          selected={selectedCandidate} empty={profileMention.empty} footer={profileMention.footer}
          onHover={setSelected} onPick={profileMention.pick}
        />}
        {mentionOpen && (
          <SlashPalette
            title={t("mention.menuTitle")}
            header={atCategoryStrip}
            listId={mentionListId}
            rows={mentionRows}
            selected={selectedCandidate}
            empty={atCategory === "artifacts" ? (artifactCandidates.loading ? t("common.loading") : t("mention-grants.at.noArtifacts")) : (atCategory === "all" || atCategory === "files") && mention?.query && features.has("workspace-fs") && mentionResults?.query !== mention.query ? t("common.loading") : atCategory === "projects" ? t("mention.noProjects") : atCategory === "profiles" ? t("mention.noProfiles") : t("mention.empty")}
            footer={atStripShown ? `${t("mention.footer")} · ${t(isMacPlatform() ? "mention.catFooterMac" : "mention.catFooter")}` : t("mention.footer")}
            onHover={setSelected}
            onPick={pickMention}
          />
        )}
        {panel === "status" && <StatusPanel rows={statusRows()} onClose={() => setPanel(null)} />}
        {panel === "memories" && timeline?.threadId && <MemoriesPanel sessionId={sessionId} threadId={timeline.threadId} onClose={() => setPanel(null)} />}
        {panel === "projectMemory" && project && <ProjectMemoryPanel projectId={project.id} projectName={project.name} onClose={() => setPanel(null)} />}
        {panel === "experimental" &&<ExperimentalPanel sessionId={sessionId} threadId={timeline?.threadId ?? null} onClose={() => setPanel(null)} />}
        {/* Once, after the owner's first message to a Gemini agent that has no choice recorded (owner 2026-12-10). */}
        {geminiPromptDue && <GeminiAuthorityPrompt hostId={hostId} sessionId={sessionId} onOpenPanel={() => setRulesOpen((n) => n + 1)} />}
        {/* Queue tray: a card stacked on the input box (the box overlaps its bottom edge), outside the input. */}
        <IncomingStrip hostId={hostId} sessionId={sessionId} />
        {/* A revert can outlive the Shelf page and a folded queue. Keep its pause and return action in view. */}
        {agentPause && !projectPause && revertPause && <AgentPausedSection hostId={hostId} sessionId={sessionId} revertPause={revertPause} />}
        <QueuePanel
          sessionId={sessionId}
          hostId={hostId}
          runtime={claudeRecipient ? "claude" : "codex"}
          imageSteering={imageSteering}
          steers={shownSteers}
          sendingSteers={outboxAt(outbox, "steer")}
          sendingQueue={outboxAt(outbox, "queue")}
          timelineSends={outboxAt(outbox, "turn")}
          outbox={{
            onRetry: (id) => useApp.getState().retrySend(sessionId, id, hostId),
            onEdit: (id) => useApp.getState().editSend(sessionId, id, hostId),
            onDiscard: (id) => useApp.getState().discardSend(sessionId, id, hostId),
          }}
          onInterruptSendSteers={() => void interruptAndSendSteers()}
          onDismissSteer={(id) => useApp.getState().dismissSteer(id, sessionId, hostId)}
          onRecheckSteer={(id) => void useApp.getState().recheckSteer(id, sessionId, hostId)}
          paused={paused}
          pausedHint={hasContent ? t(busy && sendKeys !== "cli" && paused.items.length > 0 ? "paused.composerHintQueue" : "paused.composerHint", { n: paused.count }) : null}
          onResumePaused={() => void pausedAction(() => useApp.getState().resumePaused(sessionId, hostId))}
          resumeBlocked={projectBlock}
          resumeWithAgent={hideSendingResume}
          onRestorePaused={() => void pausedAction(() => useApp.getState().restorePaused(sessionId, hostId))}
          onClearPaused={() => void pausedAction(() => useApp.getState().discardPaused(sessionId, hostId))}
          items={shownQueue}
          canEdit={!text.trim()}
          onSendNow={cannotInsert && sendBusy ? undefined : (item) => void sendQueuedNow(item).catch((e: unknown) => notifyAction(e))}
          onMergeInsert={ledgerMode && !(cannotInsert && sendBusy) ? (list) => mergeQueuedNow(list).catch((e: unknown) => notifyAction(e)) : undefined}
          sendNowStartsTurn={!sendBusy}
          onDelete={(item) => void queueRemove(item, sessionId, hostId).catch((e: unknown) => notifyAction(e))}
          onEdit={(item) => void queueTakeForEdit(item, sessionId, hostId)}
          stripEnabled={queueSectionStrip}
          autoCompact={queueAutoCompact(queuePanelFold, shortWindow)}
          stopHold={stopHold}
          running={busy}
          ordered={
            groups && admission
              ? {
                  turns: groups.turns,
                  nextStep,
                  ridealongsHeld: admission.ridealongsHeld,
                  ownerYielded: admission.ownerYielded,
                  onYield: features.has(OWNER_YIELD_FEATURE) ? () => void useApp.getState().queueYield(sessionId, hostId).catch((e: unknown) => notifyAction(e)) : undefined,
                  running: busy,
                  runningSince: activeTurnStart === null ? null : activeTurnStart * 1000,
                  currentTurn: currentTurnOf(busy, admission.currentTurn, delegation?.askId ?? null),
                  sessionId,
                  // Dropping onto 「下个工具边界」 = 插入 (the same path as the row's button).
                  onInsert: cannotInsert && sendBusy ? undefined : (item: QueueItem) => void sendQueuedNow(item).catch((e: unknown) => notifyAction(e)),
                  onMergeInsert: cannotInsert && sendBusy ? undefined : (list: QueueItem[]) => void mergeQueuedNow(list).catch((e: unknown) => notifyAction(e)),
                  mayPass,
                  onMove: (item, before) =>
                    void useApp
                      .getState()
                      .queueMove(item, before, sessionId, hostId)
                      .catch((e: unknown) => {
                        if ((e as { moveRefusal?: string } | null)?.moveRefusal === "passingNotAllowed") reloadOwnerMayPassAsks();
                        notifyAction(e);
                      }),
                  actions: orderedAsks ? <PauseAsksButton sessionId={sessionId} /> : null,
                }
              : undefined
          }
          sections={[
            // Slot 0: 待读留言 (agent messages v2). With admission-order the turn-starting ones are the turn
            // frame's ride-along items (admission.nextStep); passive notes (never there) stay here.
            !ledgerMode && sectionMessages.length > 0 ? { node: <PendingMessagesSection sessionId={sessionId} messages={sectionMessages} busy={busy} runtime={agent.runtime} features={agent.map} readSince={lastFinishedTurnStart(timeline?.turns)} />, chip: { kind: "messages", n: sectionMessages.length } } : null,
            // Slot 1: 待处理委托 (delegations; with admission-order only those the merged list does not have).
            !ledgerMode && otherDelegations.length > 0 ? { node: <DelegationQueueSection rows={otherDelegations} sessionId={sessionId} pauseButton={!orderedAsks} railed={!!groups} />, chip: { kind: "delegations", n: otherDelegations.length } } : null,
            // 项目已暂停 · 恢复项目 (project run control): holds everything, like the agent's own pause.
            // It also says the agent's own pause (owner 2026-12-02): 继续 cannot help while the project holds it, so the
            // agent's row with 继续 waits until the project resumes instead of resuming and bouncing back.
            projectPause ? { node: <ProjectPausedSection hostId={hostId} sessionId={sessionId} railed={!!groups} />, chip: { kind: "projectPaused", warn: true } } : null,
            // 智能体已暂停 · 继续 (agent-pause): before everything else that waits, since it holds all of it.
            agentPause && !projectPause && !revertPause ? { node: <AgentPausedSection hostId={hostId} sessionId={sessionId} railed={!!groups} resumeBoth={resumeWithAgent ? resumeBoth : undefined} />, chip: { kind: "agentPaused", warn: true }, control: "agentPaused" } : null,
            // Slot 2: 委托已暂停 · 继续 (asks-pause-v2).
            !ledgerMode && showAsksPaused && !(hideSendingResume && pauseOrigin === "ownerStop") ? { node: <AsksPausedSection sessionId={sessionId} railed={!!groups} />, chip: { kind: "asksPaused", warn: true } } : null,
            // Slot 3: 额度用完 · HH:MM 自动继续 · 取消 (claude-quota-auto-continue).
            quotaStrip ? { node: <QuotaContinueSection hostId={hostId} sessionId={sessionId} view={quotaView!} focusInput={() => textarea.current?.focus()} />, chip: { kind: "quota", warn: true }, control: "scheduledContinue" } : null,
            // Slot 4: 额度用完 · 有 N 张重置券 · 用一张 (profile-reset-credits; confirm dialog first).
            showResetOffer && profile ? { node: <ResetOfferSection hostId={hostId} profile={profile} afterReset={() => void loadComposerQuota(profile, true)} />, chip: { kind: "quota", warn: true }, control: "resetCredit" } : null,
          ]}
        />
        {/* 语音对话: the call on this agent (phase, 直连/经代理, mute, microphone, captions) or why it just ended. */}
        <VoiceBar sessionId={sessionId} />
        <div
          // A file / workspace path over it: the accent border; 框线+底色 also tints it (lib/dropTint).
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes(WORKSPACE_PATHS_MIME)) {
              e.preventDefault();
              setDragOver(true);
            }
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          data-gutter-anchor="composer"
          className={`relative rounded-inner border bg-surface px-3 py-2 focus-within:border-accent/60 ${INPUT_IN_CARD} ${dragOver ? `border-accent ${DROP_TINT}` : "border-border"}`}
          style={dragOver ? INPUT_DROP_TINT : undefined}
        >
          <DraftFiles files={draftFiles} usage={fileUsage} />
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1 pb-1.5">
              {images.map((img) => {
                const editEntries = () => [
                  { label: t("imageEdit.edit"), onSelect: () => editImage(img.id) },
                  ...(img.original ? [{ label: t("imageEdit.restore"), onSelect: () => restoreImage(img.id) }] : []),
                ];
                return (
                <div key={img.id} className="group relative h-14 w-14 overflow-hidden rounded-lg border border-border bg-surface-2" data-tip={img.name} data-composer-image={img.id} data-edited={img.original ? "" : undefined}
                  onContextMenuCapture={img.source.kind === "path" ? contextMenu(() => [...editEntries(), "separator" as const, ...fileActions({ hostId: img.pickedLocally ? LOCAL_HOST_ID : hostId, path: img.source.kind === "path" ? img.source.path : "", knownLocal: img.pickedLocally }, t)]) : undefined}>
                  {/* Click → full size, as for a sent image; a restored host path is read through cutex. */}
                  <ImageThumb
                    image={draftMessageImage(img)}
                    hostId={hostId}
                    title={img.name}
                    className="block h-full w-full"
                    imgClassName="h-full w-full object-cover"
                    fallback={<span className="flex h-full items-center justify-center text-caption/[inherit] text-subtle">{img.name}</span>}
                    editAttach={false}
                    menuExtra={editEntries}
                  />
                  <button
                    type="button"
                    onClick={() => editImage(img.id)}
                    data-composer-image-edit=""
                    data-tip={t("imageEdit.editShort")} aria-label={t("imageEdit.editShort")}
                    className="press-solid reveal-focus absolute top-0.5 left-0.5 rounded-full bg-black/60 p-0.5 text-white opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                  >
                    <ICONS.edit size={10} />
                  </button>
                  {img.original && <span data-tip={t("imageEdit.edited")} aria-label={t("imageEdit.edited")} className="pointer-events-none absolute bottom-0.5 left-0.5 rounded-full bg-black/60 p-0.5 text-white group-hover:opacity-0"><ICONS.edit size={8} aria-hidden /></span>}
                  <button
                    onClick={() => setImages((prev) => prev.filter((x) => x.id !== img.id))}
                    data-tip={t("composer.image.remove")} aria-label={t("composer.image.remove")}
                    className="press-solid reveal-focus absolute top-0.5 right-0.5 rounded-full bg-black/60 p-0.5 text-white opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                  >
                    <X size={10} />
                  </button>
                </div>
                );
              })}
            </div>
          )}
          {editingImage && editing && editingSrc && <ImageEditor
            key={editingImage.id}
            src={editingSrc}
            maxBytes={maxImageBytes(agent)}
            onCancel={() => setEditingImage(null)}
            onSave={(r) => {
              editingImage.target.setImages((prev) => prev.map((x) => (x.id === editingImage.id ? applyEdit(x, r) : x)));
              setEditingImage(null);
            }}
            onRestore={editing.original ? () => { restoreImage(editingImage.id, editingImage.target); setEditingImage(null); } : undefined}
          />}
          {/* Unconfirmed (the record not loaded: no attempt, requester unknown): only the checking line, no guessed requester. */}
          {delegation && !delegationUnconfirmed && <DelegationTurnHint turn={delegation} draft={hasContent} />}
          {/* The host runs a turn the composer cannot classify yet (owner 2026-12-17): never a silent plain 插话. */}
          {delegationUnconfirmed && <p data-delegation-checking="" role="status" className="px-3 pt-1.5 text-xs text-muted">{t("delegationTurn.checking")}</p>}
          {awaiting && hasContent && <DelegationAwaitLine d={awaiting} host={hostId} draft />}
          {overloadRetry?.phase === "pending" && <div role="status" className="pb-1.5 text-caption text-muted group-has-[[data-auto-retry-explained]]/inputcard:hidden" data-testid="composer-auto-retry-owner-order">
            {formatAutoRetryWait(t, overloadRetry, "queue.autoRetryOwnerOrder")}
          </div>}
          {agentPause && !projectPause && hasContent && <AgentPausedSendHint hostId={hostId} sessionId={sessionId} send={() => send("send")} />}
          {noSteerHintShown({ busy: busyLook, noSteer, hasContent, delegation: !!delegation, paused: !!agentPause }) && <NoSteerSendHint />}
          {grants.on && <MentionGrantNotice draft={grants.draft} recipientHost={grants.recipient.hostId} offers={grants.offers}
            onRetry={() => void retryGrantSend()}
            onReferenceOnly={() => { logGrantDowngrade(useMentionGrants.getState(), grants.draft, bridge.shell?.logError); referenceOnly(grants.draft); void send(lastSend.current); }}
            onShare={(link) => void grants.shareOffered(link, () => draftNow.current, (next, at) => { markDraftStep(); draftNow.current = next; setText(next); setCaret(at); profileMentionFocus.current = at; })} />}
          <ComposerActionLayer layerRef={setActionPanel} />
          <ComposerActions host={actions} sessionId={sessionId} hostId={hostId} button={actionButtons} panel={actionPanel} />
          <div data-input-row="" className="relative flex flex-col gap-1">
            {delegation && !delegationUnconfirmed && !hasContent && <DelegationTurnOverlay turn={delegation} />}
            {awaiting && !hasContent && <DelegationAwaitLine d={awaiting} host={hostId} draft={false} />}
            {useRichInput ? <AgentMentionInput
              data-composer-input
              ref={textarea as React.Ref<AgentMentionInputHandle>}
              value={text}
              hostId={hostId}
              artifactChips={grants.on}
              chipExtra={grants.on ? grants.chipExtra : undefined}
              onChange={(value, at) => typed(() => profileMention.change(value, at))}
              onHistory={travelDraft}
              onCompositionEnd={endDraftComposition}
              onSelect={setCaret}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              aria-label={t("mention.inputLabel")}
              role={mentionPopupOpen ? "combobox" : "textbox"}
              aria-autocomplete={mentionPopupOpen ? "list" : undefined}
              aria-expanded={mentionPopupOpen ? true : undefined}
              aria-controls={mentionPopupOpen ? mentionListId : undefined}
              aria-activedescendant={mentionPopupOpen && popupCount > 0 ? `${mentionListId}-${selectedCandidate}` : undefined}
              placeholder={placeholder}
              className={COMPOSER_EDITOR}
            /> : <textarea
              data-composer-input
              aria-label={t("mention.inputLabel")}
              role={mentionPopupOpen ? "combobox" : undefined}
              aria-autocomplete={mentionPopupOpen ? "list" : undefined}
              aria-expanded={mentionPopupOpen ? true : undefined}
              aria-controls={mentionPopupOpen ? mentionListId : undefined}
              aria-activedescendant={mentionPopupOpen && popupCount > 0 ? `${mentionListId}-${selectedCandidate}` : undefined}
              ref={textarea as React.Ref<HTMLTextAreaElement>}
              value={text}
              onChange={(e) => {
                const { value, selectionStart } = e.target;
                typed(() => profileMention.change(value, selectionStart), (e.nativeEvent as InputEvent).isComposing);
              }}
              onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
              onCompositionEnd={endDraftComposition}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              rows={1}
              placeholder={placeholder}
              className={`${COMPOSER_TEXTAREA} ${TEXTAREA_PLACEHOLDER_CLASS}`}
            />}
            {/* 发送区 A (owner 2026-12-24): the buttons have their own row at the bottom of the box, so the text uses the whole
                width and never runs beside them; nothing is reserved for ■ while idle (the row's width no longer moves the
                text). 语音 · ⌄ · ■ · ↑ (review 2026-12-24): one shape (SEND_ROW_BUTTON), 4 px apart; the send menu's chevron (a
                delegation turn) sits with the send buttons, ■ and ↑ stay adjacent (owner 2026-12-03). The row's free left part
                is part of the input: a press there focuses it (and keeps the caret), as the box's padding does. */}
            <div
              data-send-row=""
              className="flex items-center justify-end gap-1"
              onMouseDown={(e) => {
                if (e.target !== e.currentTarget || e.button !== 0) return;
                e.preventDefault();
                textarea.current?.focus();
              }}
            >
              {/* 语音对话: always there (off with the reason on hover when this agent / host cannot). */}
              <VoiceButton hostId={hostId} sessionId={sessionId} agentName={name} runtime={session ? runtimeOf(session) : null} feature={voiceHostFeature(features)} online={online} runtimeGeneration={runtimeGeneration} />
              {delegation && hasContent && (
                <span className="flex w-6.5 shrink-0 justify-center" data-delegation-menu-slot="">
                  <DelegationSendMenu choices={delegationSendChoices(!noSteer && canJoin)} disabled={sending} onPick={(c) => void send(sendHowFor(c))} />
                </span>
              )}
              {(busyLook || held) && (
                <button
                  onClick={() => void interruptWithFeedback(t, sessionId, hostId)}
                  // Held through a turn boundary (no turn to stop for a moment): inert, looks the same.
                  disabled={!busy && !held}
                  data-tip={t("composer.stopHint")}
                  aria-label={t("composer.stop")}
                  data-stop-button=""
                  className={`${SEND_ROW_BUTTON} bg-foreground text-background hover:bg-foreground/85 disabled:opacity-40`}
                >
                  <Square size={12} fill="currentColor" strokeWidth={0} aria-hidden />
                </button>
              )}
              {/* Send: the primary button; with nothing to send only a faint arrow (no dark disc). Enter sends in both key
                  presets (lib/sendKeys), the tooltip names it. Always there, also while a turn runs. */}
              <button
                onClick={() => void send(busy && sendKeys === "cli" ? (delegation && !delegationSteerKeys ? "queue" : "steer") : "send")}
                disabled={!hasContent || sending}
                data-tip={`${delegation ? t("delegationTurn.choice.queue") : busy ? (sendKeys === "cli" && !noSteer ? t("composer.steerSend") : t("composer.queueSend")) : t("composer.send")}${sendButtonKey ? ` · ${sendButtonKey}` : ""}`}
                aria-label={delegation ? t("delegationTurn.choice.queue") : busy ? (sendKeys === "cli" && !noSteer ? t("composer.steerSend") : t("composer.queueSend")) : t("composer.send")}
                data-send-button=""
                className={`${SEND_ROW_BUTTON} bg-accent text-on-accent hover:bg-accent/85 disabled:bg-transparent disabled:text-subtle`}
              >
                <ArrowUp size={16} strokeWidth={2.25} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {firstChat && <FirstChatHints onOpen={signalHere} session={firstChat} profile={profile} model={currentModel}
        sandbox={settings?.sandboxPolicy?.type} approval={settings?.approvalPolicy}
        extraRoots={!!effective?.writableRoots.length || !!effective?.profile} claudeMode={claudeMode} />}
      <ComposerToolbarRow sizeRef={toolbarRef} left={<>
        {/* Gutter items when the gutters are too narrow for them (§19.2). */}
        <ComposerTriggers hostId={hostId} sessionId={sessionId} side="left" />
        <ComposerTools
          canImages={canImages}
          imagePickBlocked={!imagesAllowed ? t("users.access.noImages") : imagePickBlocked ? t("remote.noAttachments") : null}
          canFiles={features.has("workspace-fs")}
          onPickImages={() => void pickImages()}
          onOpenFolder={features.has("human-create-agent") && !folderPickBlockedOn(hostId) ? () => void chooseAgentFolder(hostId, t) : undefined}
          uploadFiles={{ disabledReason: takesFiles ? null : t("fileUpload.unsupportedHost"), onClick: () => void uploadFiles() }}
          onMention={() => {
            setText((prev) => appendToken(prev, "@"));
            focusEnd();
          }}
          skills={allSkills}
          skillsError={skillsError}
          onLoadSkills={loadSkills}
          skillRefDisabledReason={noSkills ? unsupportedHint : null}
          skillsManaged={skillsFrom === "claude"}
          onImportSkills={skillsImport ? () => setImportingSkills(true) : undefined}
          onInsertSkill={(s) => pickSkill(s, "append")}
          plan={{ available: planAvailable, on: collabMode === "plan", disabledReason: online ? null : t("composer.tools.needsOnline"), set: (on) => void setPlan(on) }}
          goal={{
            label: timeline?.goal ? knownOr(t, "goal.status", timeline.goal.status, "goal.status.other") : t("composer.tools.goal.unset"),
            disabledReason: lacks(agent, "goals") ? unsupportedHint : online ? null : t("composer.tools.needsOnline"),
            onClick: () => {
              if (timeline?.goal) return signalHere("goal");
              // Like `/goal` alone: put the command in the composer; an existing draft becomes the objective.
              setText((prev) => `/goal ${prev.trimStart()}`);
              focusEnd();
            },
          }}
          memory={{
            project,
            agentDisabledReason: lacks(agent, "memoryMode") ? unsupportedHint : online ? null : t("composer.tools.needsOnline"),
            onProject: () => setPanel("projectMemory"),
            onAgent: () => setPanel("memories"),
            onManage: () => {
              // The open agent's project: on its host.
              if (project) services.ui.openPage("projects.page", { project: project.id, tab: "memory", ...hostPageParam(hostId) });
              else if (online) setPanel("memories");
              else services.ui.openPage("projects.page", { tab: "memory" });
            },
          }}
          onManage={(tab) => useApp.getState().openSettings(tab)}
        />
        <span ref={setActionButtons} className="contents" data-composer-action-buttons="" />
        {isAcpAgent(agent) ? (
          acpPermissionsEditable && (agent.runtime === "kimi" || agent.runtime === "dsh") ? (
            <AcpPermissionMenu hostId={hostId} sessionId={sessionId} session={session} runtime={agent.runtime} openSignal={sig("permissions")} />
          ) : agent.runtime === "antigravity" && geminiNative ? (
            // agy native: agy's own mode decides; the chip names it (「agy · auto」) and 规则 changes it.
            <span data-acp-permission="antigravity" data-gemini-native-chip="" data-guide-target="composer-mode" data-tip={geminiChipTip} className="trim-cap whitespace-nowrap">{nativeChipText(geminiNative)}</span>
          ) : agent.runtime === "antigravity" && geminiApprovalEditable ? (
            // Gemini: only its tool approval (no workspace sandbox), from its next start (owner 2026-12-10).
            <GeminiApprovalMenu hostId={hostId} sessionId={sessionId} session={session} noSandbox={agent.map?.osSandbox === false} openSignal={sig("permissions")} />
          ) : // Gemini (and Kimi / DSH on a host that cannot change them): the runtime's own tool approval decides; say so here.
          agent.runtime === "kimi" || agent.runtime === "antigravity" ? (
            // runtime-create-permissions-v1: no OS / workspace sandbox is said in the hover, not as an orange suffix (owner 2026-12-10).
            <span data-acp-permission={agent.runtime} data-acp-no-sandbox={agent.map?.osSandbox === false ? "" : undefined} data-tip={agent.map?.osSandbox === false ? t("acpPermission.noWorkspaceSandbox") : undefined} className="trim-cap inline-flex items-center gap-1 whitespace-nowrap text-subtle">
              {t(agent.runtime === "kimi" ? "kimi.permission.chip" : "antigravity.permission.chip")}
              <InfoTip id={`composer-${agent.runtime}-permission`}>{t(agent.runtime === "kimi" ? "kimi.permission.info" : "antigravity.permission.info")}</InfoTip>
            </span>
          ) : null
        ) : claudeModes ? (
          <Menu<ClaudeMode>
            title={t("composer.permissionTitle")}
            openSignal={sig("permissions")}
            trigger={<span data-guide-target="composer-mode" className={`trim-cap whitespace-nowrap ${claudeMode === "bypassPermissions" ? "text-warn" : ""}`}>{claudeMode ? t(`composer.claudeMode.${claudeMode}` as MessageKey) : runtimeDown ? "—" : "…"}</span>}
            items={claudeModes.map((m) => ({ value: m, label: t(`composer.claudeMode.${m}` as MessageKey), description: t(`composer.claudeModeHint.${m}` as MessageKey) }))}
            selected={claudeMode}
            onSelect={(m) => m !== claudeMode && void updateSettings(claudeModePatch(m, settings), sessionId, hostId)}
          />
        ) : (
        <Menu
          title={t("composer.permissionTitle")}
          openSignal={sig("permissions")}
          // nowrap: the chip never gives up width to a crowded toolbar by breaking 完全访问 mid-word; the model
          // name (truncate) and the right-hand group give way first.
          trigger={<span data-guide-target="composer-mode" className={`trim-cap whitespace-nowrap ${mode === "full" ? "text-warn" : ""}`}>{mode ? t(`composer.mode.${mode}` as MessageKey) : runtimeDown ? "—" : "…"}</span>}
          // What the mode name does not say: reviewer, network, extra directories (lib/permissionModes).
          triggerTitle={effective ? [t("composer.permissionTitle"), ...effectivePermissionLines(effective).map((line) => t(line.key, line.params)), ...effective.writableRoots].join("\n") : undefined}
          items={PERMISSION_MODES.map((m) => ({ value: m, label: t(`composer.mode.${m}` as MessageKey), description: t(`composer.modeHint.${m}` as MessageKey) }))}
          selected={mode}
          onSelect={(m) => m !== "custom" && void updateSettings(permissionPatch(m, settings), sessionId, hostId)}
          onOpen={winSandbox.load}
          footer={
            <>
              {effective && (
                <div className="mt-1 border-t border-border px-2.5 pt-1.5 pb-1">
                  <PermissionDetail effective={effective} editable={liveExtras} />
                </div>
              )}
              <ClaudeCodeSourcesNote hostId={hostId} sessionId={sessionId} />
              {liveExtras && effective && (
                <LiveSandboxExtras hostId={hostId} sessionId={sessionId} network={effective.network ?? false} roots={effective.writableRoots} />
              )}
              {winSandboxApplies && winSandbox.readiness && windowsSandboxWarns(hostPlatform, winSandbox.readiness, mode) && (
                <WindowsSandboxMenuNote readiness={winSandbox.readiness} phase={winSandbox.phase} onSetup={() => void winSandbox.setup()} />
              )}
            </>
          }
        />
        )}
        {/* One rules entry: Claude permissions beside Cutex rules, or Cutex alone for Codex. */}
        {(claudeAgent || approvalRulesFeature || !!geminiAuthority) && (
          <RulesChip
            hostId={hostId}
            sessionId={sessionId}
            claude={claudeAgent}
            {...(claudeAgent ? claudeToolSwitches(session?.runtimeDefaults as Record<string, unknown> | null | undefined) : { write: null, exec: null })}
            rulesFeature={claudeRulesFeature}
            cutex={cutexRulesProps}
            iconOnly={toolbarFlags.narrow}
            extra={geminiAuthority ? <GeminiAuthorityPanel hostId={hostId} sessionId={sessionId} state={geminiAuthority} /> : undefined}
            openSignal={rulesOpen}
          />
        )}
        {!isAcpAgent(agent) && collabMode === "plan" && (
          <button
            onClick={() => void setPlan(false)}
            data-tip={t("composer.tools.planOff")}
            className="press-solid ml-0.5 flex items-center gap-1 rounded-md bg-accent/15 px-1.5 py-0.5 text-xs text-accent hover:bg-accent/25"
          >
            {t("composer.collab.plan")}
            <Icon name="close" size="xs" />
          </button>
        )}
      </>} right={<>
          <ProfileQuota profile={profile} rateLimits={timeline?.rateLimits ?? null} rateLimitsAt={timeline?.rateLimitsObservedAt ?? null} sessionId={sessionId} busy={busy} openSignal={sig("quota")} />
          <ChipDivider />
          <ConversationModelControls runtime={agent.runtime} live={changesSettingsLive(agent)}
            model={{
              profile, models: modelItems, current: currentModel, unavailable: modelUnavailable,
              label: modelText,
              trigger: <span className="flex min-w-0 items-center gap-1">
                <span className="trim-cap max-w-40 truncate">{modelText}</span>
              </span>,
              // No alias / model id lines (owner 2026-11-18); a different answering model is the one exception.
              triggerTitle: [runtimeDown ? `${t("composer.modelTitle")} · ${t("composer.model.offline")}` : t("composer.modelTitle"), observedShown ? t("composer.model.observed", { model: observedShown }) : null].filter(Boolean).join("\n"),
              note: runtimeDown ? t("composer.model.offline") : [observedShown ? t("composer.model.observed", { model: observedShown }) : null, pendingLine ?? effortNextTurn].filter(Boolean).join(" · ") || undefined,
              onOpen: () => void loadModels(true, sessionId, hostId),
              onSelect: model => void updateSettings({ model }, sessionId, hostId),
              openSignal: sig("model"),
            }}
            effort={{
              effort: effortShown.level, none: effortShown.none, skipped: effortShown.skipped, efforts, claude: claudeAgent,
              // A running Claude turn keeps its effort: said in the panel and once more after the change.
              onChange: effort => { if (isEffortChange(effort, currentEffort)) void updateSettings({ effort }, sessionId, hostId).then(ok => { if (ok && effortNextTurn) notifyHere(effortNextTurn, "info"); }); },
              nextTurn: pendingLine ?? effortNextTurn,
              offline: runtimeDown ? t("composer.model.offline") : undefined,
              empty: effortsEmpty === "none" ? t("composer.effort.noneOffered") : effortsEmpty === "unlisted" ? t("composer.effort.unlisted") : undefined,
              onOpen: effortsEmpty === "unlisted" && !runtimeDown ? () => void loadModels(true, sessionId, hostId) : undefined,
              speed: speedTiers && session ? { tiers: speedTiers, current: currentSpeedTier(agentServiceTier, speedTiers), onSelect: tier => void updateSettings(speedPatch(tier), sessionId, hostId) } : undefined,
              fast: fastTier && session ? { on: isFastTier(settings?.serviceTier, fastTier), onToggle: on => void updateSettings(fastModePatch(on, fastTier), sessionId, hostId) } : undefined,
            }} />
          {pendingPair && !runtimeDown && <NextTurnSettings pending={pendingPair.pending} current={pendingPair.current} compact={toolbarFlags.narrow} />}
          <ContextMeter usage={shownContext(hostId, sessionId, timeline?.contextUsage ?? null)} billingUnavailable={lacks(agent, "billingUsage")} canCompact={!lacks(agent, "compact")} onCompact={() => void compact(sessionId, hostId)} />
      </>} tail={<ComposerTriggers hostId={hostId} sessionId={sessionId} side="right" />} />
      {/* A notice (已中断, 已复制, an error) or, in 「多行时 Enter 换行」, what Ctrl/Cmd+Enter does now: a float above the
          composer that takes no room (components/ComposerNotice; owner 2026-12-04: no blank row, no jump). */}
      <ComposerNotice anchor={rootRef} notice={noticeHere ? shownNotice : null} hint={multilineNewline ? multilineHintText : null} />
    </div>
  );
}
