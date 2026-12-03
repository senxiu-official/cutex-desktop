// 个人助理 phase 1 (owner 2026-11-27): 范围规则, 简报时间, adding a reminder and 记一下 (an owner note in 备忘). The
// contract is cutex's (shared/personalAssistantsPhase1.ts: types, feature names and the strict parsers main applies);
// this file re-exports it for the module and adds what only the UI needs. Each call is gated by its host feature: a
// host without it says "unsupported" (null) without being asked (./phase1Api).
import type { PaRole, PaScope } from "../../../../shared/personalAssistantsPhase1";

export {
  OWNER_PINS_CREATE_FEATURE, PA_BRIEF_FEATURE, PA_PROJECT_SCOPE_FEATURE, PA_REMINDERS_WRITE_FEATURE, PA_SCOPE_RULES_FEATURE,
  type PaProjectScope, type PaProjectScopeRule, type PaProjectScopeSaveInput, type PaProjectScopeTarget, type PaScopeEffect, type PaProjectFolder, type PaProjectFolders, type PaProjectFoldersSaveInput, PA_PROJECT_SCOPE_RULES_MAX, PA_PROJECT_ADMIN_FEATURE, type PaProjectAction, type PaProjectActionsPage,
  type OwnerPinCreateInput, type PaBriefPending, type PaBriefScheduleInput, type PaBriefView, type PaProjectRole, type PaReminderCreateInput,
  type PaRole, type PaScope, type PaScopeRule, type PaScopeRuleSet, type PaScopeSaveInput,
  PA_PROJECT_RULES_FEATURE, PA_PROJECT_RULES_MAX, PA_RESOLUTION_PAGE_MAX, type PaProjectRule, type PaRuleScope, type PaRuleEffect, type PaRulesSnapshot, type PaProjectRulesView, type PaRuleDecision, type PaRuleSide, type PaRuleChange, type PaRuleFutureChange,
  type PaProjectRulesPreview, type PaProjectRulesWrite, type PaResolutionItem, type PaResolutionPage, type PaResolutionQuery, type PaRestoreDifference, type PaRestorePreview, type PaProjectRulesRestore, type PaProjectRulesRestoreResult, ruleChangeSides,
  PA_CROSS_HOST_SCOPE_FEATURE, PA_REMOTE_PROJECTS_PAGE_MAX, type PaRemoteProject, type PaRemoteSource, type PaRemoteSources, type PaRemoteCard, type PaRemoteCardPage, type PaRemoteOverview, type PaRemoteRequestDecision, type PaRemoteExpiredDecision,
} from "../../../../shared/personalAssistantsPhase1";

/** 只看 / 协调 / 代你确认, in that order. `confirmForYou` = requests it drafts go straight to the project Director unless it marks them needsOwner (default off). */
export const PA_ROLES: readonly PaRole[] = ["observe", "coordinate", "confirmForYou"];
/** The role of a project no rule covers. */
export const PA_DEFAULT_ROLE: PaRole = "coordinate";
export type PaScopeKind = PaScope["kind"];

/** cutex's limits on an owner note (ownerPinCreateBody): longer text is cut here rather than refused there. */
export const OWNER_NOTE_TITLE_MAX = 120;
export const OWNER_NOTE_DETAIL_MAX = 2000;
