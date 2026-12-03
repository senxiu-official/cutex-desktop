// The host calls of 个人助理 phase 1 (the bridge's fixed routes: /v2/personal-assistants/{id}/scope-rules · /brief ·
// /reminders and POST /v2/owner-pins; main checks bodies and replies with shared/personalAssistantsPhase1.ts). Nothing
// else in the module calls the host for these; each read is gated by its feature (no feature → null, the host is not
// asked).
import { hostApi } from "../../lib/hostLists";
import { PA_CROSS_HOST_SCOPE_FEATURE, PA_PROJECT_RULES_FEATURE, type PaRemoteExpiredDecision, type PaRemoteRequestDecision, type PaProjectRule, type PaProjectRulesRestore, type PaProjectRulesWrite, type PaResolutionQuery } from "./phase1Contract";
import { PA_BRIEF_FEATURE, PA_PROJECT_ADMIN_FEATURE, PA_PROJECT_SCOPE_FEATURE, PA_SCOPE_RULES_FEATURE, type OwnerPinCreateInput, type PaProjectScopeSaveInput, type PaProjectFoldersSaveInput, type PaBriefScheduleInput, type PaReminderCreateInput, type PaScopeSaveInput } from "./phase1Contract";

/** A host's features as a set (the module's host rows carry them; tests pass plain sets). */
export type FeatureSet = ReadonlySet<string> | null | undefined;

export const phase1 = {
  scopeRules: (hostId: string, features: FeatureSet, id: string) => (features?.has(PA_SCOPE_RULES_FEATURE) ? hostApi(hostId).paScopeRules(id) : Promise.resolve(null)),
  saveScopeRules: (hostId: string, id: string, body: PaScopeSaveInput) => hostApi(hostId).paScopeRulesSave(id, body),
  /** 项目范围 (r301): null on a host without the feature (every released one). */
  projectScope: (hostId: string, features: FeatureSet, id: string) => (features?.has(PA_PROJECT_SCOPE_FEATURE) ? hostApi(hostId).paProjectScope(id) : Promise.resolve(null)),
  saveProjectScope: (hostId: string, id: string, body: PaProjectScopeSaveInput) => hostApi(hostId).paProjectScopeSave(id, body),
  projectFolders: (hostId: string) => hostApi(hostId).paProjectFolders(),
  /** r302 项目操作 (read-only): null on a host without project admin (every released one). */
  projectActions: (hostId: string, features: FeatureSet, id: string, cursor: string | null) => (features?.has(PA_PROJECT_ADMIN_FEATURE) ? hostApi(hostId).paProjectActions(id, cursor) : Promise.resolve(null)),
  /** The next page of a saved scope's `effective` list (`cursor`: the last reply's nextCursor). */
  projectScopeEffective: (hostId: string, id: string, cursor: string) => hostApi(hostId).paProjectScopeEffective(id, cursor),
  saveProjectFolders: (hostId: string, body: PaProjectFoldersSaveInput) => hostApi(hostId).paProjectFoldersSave(body),
  brief: (hostId: string, features: FeatureSet, id: string) => (features?.has(PA_BRIEF_FEATURE) ? hostApi(hostId).paBrief(id) : Promise.resolve(null)),
  saveBriefSchedule: (hostId: string, id: string, body: PaBriefScheduleInput) => hostApi(hostId).paBriefSchedule(id, body),
  addReminder: (hostId: string, id: string, body: PaReminderCreateInput) => hostApi(hostId).paReminderCreate(id, body),
  captureMemo: (hostId: string, body: OwnerPinCreateInput) => hostApi(hostId).ownerPinCreate(body),
  /** r306 unified project rules: null on a host without them (it keeps 项目范围 + 各项目的角色). */
  projectRules: (hostId: string, features: FeatureSet, id: string) => (features?.has(PA_PROJECT_RULES_FEATURE) ? hostApi(hostId).paProjectRules(id) : Promise.resolve(null)),
  saveProjectRules: (hostId: string, id: string, body: PaProjectRulesWrite) => hostApi(hostId).paProjectRulesSave(id, body),
  /** `rules` null: the saved rules, or cutex's proposed conversion while the assistant awaits its migration. */
  previewProjectRules: (hostId: string, id: string, rules: PaProjectRule[] | null) => hostApi(hostId).paProjectRulesPreview(id, rules),
  confirmRulesMigration: (hostId: string, id: string, body: PaProjectRulesWrite) => hostApi(hostId).paProjectRulesConfirmMigration(id, body),
  rulesResolution: (hostId: string, id: string, query: PaResolutionQuery) => hostApi(hostId).paProjectRulesResolution(id, query),
  restorePreview: (hostId: string, id: string) => hostApi(hostId).paProjectRulesRestorePreview(id),
  restoreRules: (hostId: string, id: string, body: PaProjectRulesRestore) => hostApi(hostId).paProjectRulesRestore(id, body),
  /** r308 cross-host scope: the assistant's source hosts and remote cards; null on a host without it (nothing asked). */
  remoteOverview: (hostId: string, features: FeatureSet, id: string | undefined, cursors: { remoteOwnerCursor?: number | null; remoteInProgressCursor?: number | null } = {}) =>
    (features?.has(PA_CROSS_HOST_SCOPE_FEATURE) ? hostApi(hostId).paRemoteOverview({ assistantId: id, ...cursors }) : Promise.resolve(null)),
  /** The next page of one source host's projects (`cursor`: that host row's nextCursor). */
  remoteProjects: (hostId: string, id: string, instanceId: string, cursor: string | null) => hostApi(hostId).paRemoteProjects(id, { instanceId, cursor, limit: 50 }),
  /** The owner's decision on a remote request awaiting them, sent to the assistant's host (it forwards it). */
  remoteRequestDecision: (hostId: string, body: PaRemoteRequestDecision) => hostApi(hostId).paRemoteRequestDecision(body),
  /** Send again / drop a remote delivery that waited 24 h. */
  remoteExpiredDecision: (hostId: string, body: PaRemoteExpiredDecision) => hostApi(hostId).paRemoteExpiredDecision(body),
};
