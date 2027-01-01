// The mock bridge's /v2/capabilities featureList (shared with test/modules.test.ts, which snapshots
// module gating under both lists). Remote-only features are added by mockBridge itself. A new
// module adds its capability names in its own modules/<id>/mock.ts `features` (appended here), not
// in these lists.
import { MODULE_MOCKS } from "./mockModules";
import { NOTE_DELIVERY_FEATURES } from "./mockNoteDelivery";
import { INTERRUPT_MANY_FEATURES } from "./mockInterruptMany";
import { SKIP_WAIT_FEATURES } from "./mockSkipWait";
import { GEMINI_AUTHORITY_FEATURE } from "../lib/geminiAuthority";
import { OWNER_IDLE_BUSY_TIMELINE_FEATURE } from "@cutex-desktop/protocol";
import { MEMBER_SCOPE_FEATURE } from "../../../shared/memberScope";

/** Every mock cutex reports these. */
const CORE_BASE_FEATURES: readonly string[] = [
  "queue-pause",
  "include-hidden",
  "session-metadata",
  "project-workspace-root",
  "human-create-agent",
  "profile-quota",
  "offline-history",
  "offline-submit",
  "services",
  "workspace-fs",
];

/** Newer cutex only (absent under `?legacy`). */
const CORE_NEW_FEATURES: readonly string[] = [
  // codex-voice-webrtc-v2: 语音对话 in the composer (dev/mockVoice.ts).
  "codex-voice-webrtc-v2",
  // Host project workspace root (dev/mockBridge.ts mockProjectRoot; PA create carries projectCreation).
  "project-workspace-root",
  // managed-worktrees-create-v1: 独立工作树 for a new agent or fork (dev/mockWorktrees; ?worktreeFail, ?worktreeClean).
  "managed-worktrees-create-v1",
  // managed-worktrees-ownership-v1: 成员工作树 and the header's ownership (dev/mockWorktrees; ?worktreeOffline, ?worktreeInspect).
  "managed-worktrees-ownership-v1",
  // project-permanent-delete-v1: 永久删除项目 (dev/mockProjectDelete; ?projectDeleteBlocked, ?projectDeleteInterrupt, ?projectDeleteRetry).
  "project-permanent-delete-v1",
  // runtime-setup-v1 + onboarding extension: 开始使用 「你想用什么」 (modules/runtimes/mock.setup).
  "runtime-setup-v1",
  "runtime-setup-onboarding-v1",
  // runtime-setup-uninstall-v1: 撤销安装 for a component installed from 开始使用 (?setupUninstall=<code>, ?setupInstalled=<names>).
  "runtime-setup-uninstall-v1",
  // r318 members' 职责 (dev/mockMemberScope).
  MEMBER_SCOPE_FEATURE,
  "session-background-work",
  // r295 Claude launch / runtime diagnostics (data only under `?claudeDiag`: dev/mockClaudeDiagnostics).
  "claude-runtime-diagnostics-v1",
  // r289: owner notices / safety blocks close by their own id (archived agents too; main/daemon ownerNotifyAction).
  "owner-notify-direct-v1",
  "user-layout",
  // r295 sidebar 工作目录 filter and 查找旧任务 (GET /v2/sessions/search); `?searchlegacy` drops it on workstation.
  "session-search-v1",
  // r297 search v2 (order / time / project / kind / sender, turn times); `?nofeat=session-search-v2` drops it.
  "session-search-v2",
  // design 052 「谁在用」 (GET /v2/usage/quota-attribution); `?nofeat=quota-attribution` drops it.
  "quota-attribution",
  "user-input-options-v1",
  "dsh-runtime",
  // Create-time sandbox / approval for every runtime, inheriting the saved defaults, + permissionFallback
  // (lib/acpPermissions); `?nofeat=runtime-create-permissions-v1` = an older host.
  "runtime-create-permissions-v1",
  // Shared file transfer v1 (plain file attachments, binary downloads; dev/mockFileUploads): `?nofeat=session-file-attachments-v1`
  // = a host without plain files.
  "file-transfer-binary-v1",
  "session-file-attachments-v1",
  "artifact-binary-download-v1",
  // r264 images in steers; `?noimagesteer` drops it (dev/mockBridge IMAGE_STEER).
  "image-input-steering",
  // Owner image references and forwarded images (owner-attachment-forward-v1); `?nofeat=owner-attachment-forward-v1` hides them.
  "owner-attachment-forward-v1",
  // Structured refs on the owner's history message and the recipient's received-images read; `?nofeat=owner-attachment-history-read-v1`.
  "owner-attachment-history-read-v1",
  "profile-account-link",
  "host-owner-person",
  "profile-avatar",
  "profile-avatar-style",
  "profile-avatar-style-import-if-unset",
  "session-avatar-mode",
  "windows-sandbox-readiness",
  "session-conversation-activity",
  "session-sandbox-extras",
  // r338 fork provenance and its reminder (`?nofeat=session-fork-reminder`: a host before it).
  "session-fork-reminder",
  "claude-permission-rules",
  // audit56-1b F4: a 对话和查看 device answers single commands and file changes (`?scope=chat`; `?nofeat=chat-scope-session-approvals` = an older host).
  "chat-scope-session-approvals",
  "agent-avatar-color",
  // r318 appearance contract: hex project colours, hex badge tints, avatarMode on POST /v2/human/agents.
  "project-color-hex",
  "agent-badge-tint-hex",
  "human-agent-avatar-mode",
  "session-fast-mode",
  "runtime-restore-candidates",
  "stop-idle-agents",
  "history-pages",
  "queue-steer",
  "owner-join-delegation",
  "admission-order",
  "admission-owner-yield",
  "admission-ridealong-detail",
  "stop-holds-ridealongs",
  "human-create-session",
  "human-agent-claude",
  "claude-tool-defaults",
  "new-thread-defaults",
  "fresh-agent-auto-permissions",
  "launch-approvals-reviewer",
  "profile-quota-native",
  "quota-display-label",
  "session-history-revert",
  "session-fork",
  "session-fork-options",
  "session-delete",
  "session-delete-empty-on-archive",
  "profile-create",
  "profile-login-hints",
  "profile-key-check-v2",
  "profile-duplicate",
  "profile-transfer",
  "profile-model-variants",
  "profile-model-display-names",
  // Placeholder name until cutex ships catalogue visibility (lib/modelVisibility).
  "profile-model-visibility",
  "profile-delete",
  "profile-delete-detach-archived",
  "profile-import-cc-switch",
  "profile-switch-family",
  "same-service-profile-switch-v1",
  "quick-chat-default-profile",
  "auto-thread-titles",
  "owner-approvals",
  "agent-project-boundary",
  "agent-external-grants",
  "profile-native-subagents",
  "profile-agent-approval",
  "profile-plan-label",
  "profile-plan-label-override",
  "profile-plan-label-claude",
  "claude-profile-default-model",
  "profile-generic-switches",
  "profile-tool-schema-compat",
  "profile-image-history-trim",
  "claude-runtime-features",
  "claude-session-skills",
  "claude-rewind-files",
  "delegation-tools",
  "fs-file-read",
  "agent-messages-v2",
  "agent-asks",
  "asks-pause-v2",
  "delegation-views",
  "owner-messages",
  "owner-notify-delete",
  "codex-plugins",
  "listen-settings",
  "device-pairing",
  "remote-listeners",
  "job-service",
  "runtime-package-upgrade",
  "task-service-removed",
  "runtime-gate-pause",
  "claude-quota-auto-continue",
  "native-quota-auto-continue",
  "quota-auto-continue-layers-v1",
  "profile-reset-credits",
  "profile-reset-credit-schedule",
  "agent-create-effort-fallback",
  "agent-create-abandon",
  "profile-auto-pick",
  "session-created-by",
  "session-path-reapproval",
  "guides.preferences",
];

export const MOCK_BASE_FEATURES: readonly string[] = [...CORE_BASE_FEATURES, ...MODULE_MOCKS.flatMap(({ mock }) => mock.features?.base ?? [])];
export const MOCK_NEW_FEATURES: readonly string[] = [...CORE_NEW_FEATURES, ...MODULE_MOCKS.flatMap(({ mock }) => mock.features?.new ?? [])];

/** Explicit preview scenarios only; ordinary and legacy mocks keep durable text deltas. */
export function mockScenarioFeatures(search: string): string[] {
  const q = new URLSearchParams(search);
  if (q.has("legacy")) return [];
  // ?agyAuthority (with ?variants&agy): the proposed Gemini 「Cutex 接管 / agy 原生」 feature (dev/mockGeminiAuthority).
  if (q.has("agyAuthority")) return [...mockScenarioFeaturesBase(q), GEMINI_AUTHORITY_FEATURE];
  // ?autoOnline: cutex r331 runtime-auto-online-on-boot (shared/autoOnline; the agents carry autoOnlineOnBoot).
  // ?startLock[=slow|denied|unknown|lost]: cutex runtime-owner-start-lock (shared/ownerStartLock; eva and mika are locked; the
  // value delays the update and makes it fail with a known / unknown code, or lose its answer). Both can be on together.
  if (q.has("autoOnline") || q.has("startLock")) return [...mockScenarioFeaturesBase(q), ...(q.has("autoOnline") ? ["runtime-auto-online-on-boot"] : []), ...(q.has("startLock") ? ["runtime-owner-start-lock"] : [])];
  if (q.has("fresh")) return [...mockScenarioFeaturesBase(q), "human-agent-scratch-cwd"];
  return mockScenarioFeaturesBase(q);
}

function mockScenarioFeaturesBase(q: URLSearchParams): string[] {
  // ?interruptMany (with ?inputLedger): cutex interrupt-send-many-v1 + SYNTHETIC unread 插话 (dev/mockInterruptMany).
  // ?noteDelivery (with ?inputLedger): cutex fix/nextup-delivery capabilities + SYNTHETIC note rows (dev/mockNoteDelivery).
  // ?skipWait (with ?inputLedger): proposed input-skip-wait-v1 (「立即插入」) + a SYNTHETIC counting wake (dev/mockSkipWait).
  // ?inputDisposal (with ?inputLedger): cutex input-disposal-v1 — id-only dispose (dev/mockInputLedger inputDispose).
  const ledgerFeatures = q.has("inputLedger") ? ["input-ledger-v1", OWNER_IDLE_BUSY_TIMELINE_FEATURE, ...(q.has("inputDisposal") ? ["input-disposal-v1"] : []), ...(q.has("noteDelivery") ? NOTE_DELIVERY_FEATURES : []), ...(q.has("interruptMany") ? INTERRUPT_MANY_FEATURES : []), ...(q.has("skipWait") ? SKIP_WAIT_FEATURES : [])] : [];
  if (q.has("overloadretry") && !q.has("no-retry-visible")) return ["model-overload-retry-visible", ...ledgerFeatures];
  // ?turnerror: cutex turn-error-surface (dev/mockTurnError.ts). ?variants: cutex profile-runtime-variants (r265; dev/mockProfileVariants.ts).
  // ?rename: cutex formal-agent-name-rename-v1 (dev/mockAgentRename.ts); without it the host lacks it, as today.
  // ?promote: cutex quick-chat-promote-v1 (dev/mockQuickChatPromote.ts).
  // ?readstate: cutex attention-state-v1, cross-device read state (dev/mockAttention).
  return [...(q.has("readstate") ? ["attention-state-v1"] : []), ...(q.has("readstate") && q.has("origin") ? ["attention-turn-origin-v1"] : []), ...(q.has("rename") ? ["formal-agent-name-rename-v1"] : []), ...(q.has("promote") ? ["quick-chat-promote-v1"] : []), ...(q.has("turnerror") && !q.has("no-turn-error-surface") ? ["turn-error-surface"] : []), ...ledgerFeatures, ...(q.has("live-deltas") ? ["live-text-deltas"] : []), ...(q.has("variants") ? ["profile-runtime-variants"] : []), ...(q.has("relay") ? ["profile-relay-runtimes"] : [])];
}
