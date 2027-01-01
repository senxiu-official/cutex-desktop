import type * as PA from "./personalAssistants";
import { paOverviewQuery, readPaOverview, type PaOverviewQuery, type PaOverviewResult } from "./paOverview";
import type * as Phase1 from "./personalAssistantsPhase1";
import { paRemoteOverviewQuery, paRemoteProjectsPath, paRemoteProjectsQuery, readPaRemoteOverview, readPaRemoteSource, type PaRemoteOverview, type PaRemoteOverviewQuery, type PaRemoteProjectsQuery, type PaRemoteSource } from "./paCrossHost";
import { PA_REMOTE_EXPIRED_DECISION_PATH, PA_REMOTE_REQUEST_DECISION_PATH, paRemoteExpiredDecisionBody, paRemoteRequestDecisionBody, readPaRemoteExpiredDecisionReply, readPaRemoteRequestDecisionReply, type PaRemoteExpiredDecision, type PaRemoteExpiredDecisionReply, type PaRemoteRequestDecision, type PaRemoteRequestDecisionReply } from "./paCrossHost";
import type { OwnerPin } from "./ownerPins";
import type { CutexClient } from "./client";
import { CutexApiError } from "./errors";
import { projectAssistantsPath, readProjectAssistants, type ProjectAssistant } from "./projectAssistants";
import {
  PA_PATH, paAgendaQuery, paCalendarBody, paCalendarSubscriptionBody, paCalendarSubscriptionRemoveBody, readPaCalendarSubscription, paCalendarClearBody, paCancelBody, paConfirmBody, paCreateBody, paId, paListQuery, paNotesQuery, paNoteDeleteBody, readPaNoteDeleted,
  paOwnerRequestsQuery, paRequestsQuery, paRunsQuery, paSeqQuery, paTemplateBody, paTemplateStopBody, paTemplatesQuery, paUpdateBody,
  readPaCreateOptions, readPaAgenda, readPaAudit, readPaCalendar, readPaList, readPaNotes, readPaRequestDetail, readPaRequestPage, readPaRequestReply, readPaRuns,
  readPaTemplateReply, readPaTemplates, readPaView, paLifecycleBody, readPaLifecycleReceipt,
  paOwnSchedulesQuery, paOwnScheduleUpdateBody, paOwnScheduleDeleteBody, readPaOwnSchedules, readPaOwnScheduleReply, readPaScheduleRuns,
} from "./personalAssistants";

import { paProjectRulesBody, paProjectRulesPreviewBody, paProjectRulesRestoreBody, paResolutionQuery, readPaProjectRules, readPaProjectRulesPreview, readPaResolutionPage, readPaRestorePreview, readPaProjectRulesRestoreResult } from "./personalAssistantsPhase1";
import { paProjectScopeBody, readPaProjectScope, paProjectFoldersBody, readPaProjectFolders, paProjectActionsQuery, readPaProjectActions, readPaOwnerSettings, paOwnerSettingsBody, paEffectiveQuery, readPaProjectScopeEffective, paScopeRulesBody, readPaScopeRules, paBriefScheduleBody, readPaBrief, paReminderCreateBody, readPaReminder, ownerPinCreateBody, readCreatedOwnerPin } from "./personalAssistantsPhase1";

const one = (id: string) => `${PA_PATH}/${encodeURIComponent(paId(id))}`;
const request = (id: string, requestId: string) => `${one(id)}/requests/${encodeURIComponent(paId(requestId))}`;
const template = (id: string, key: string) => `${one(id)}/templates/${encodeURIComponent(paId(key))}`;
const SCHEDULE_ID = /^schedule-[0-9a-f-]{32,36}$/i;
const schedule = (id: string) => {
  if (!SCHEDULE_ID.test(id)) throw new Error("invalid schedule id");
  return `/v2/schedules/${id}`;
};

export interface PersonalAssistantsApi {
  paOverview(query?: PaOverviewQuery): Promise<PaOverviewResult>;
  paScopeRules(id: string): Promise<Phase1.PaScopeRuleSet>;
  paScopeRulesSave(id: string, body: Phase1.PaScopeSaveInput): Promise<Phase1.PaScopeRuleSet>;
  /** 项目范围 (proposed r301 `personal-assistants-project-scope-v1`). */
  paProjectScope(id: string): Promise<Phase1.PaProjectScope>;
  /** The PAs helping a project (r311 owner view); null when the host has no such route (older cutex) or this device may not read it (403). */
  projectAssistingAssistants(projectId: string): Promise<ProjectAssistant[] | null>;
  paProjectScopeSave(id: string, body: Phase1.PaProjectScopeSaveInput): Promise<Phase1.PaProjectScope>;
  paProjectFolders(): Promise<Phase1.PaProjectFolders>;
  paProjectActions(id: string, cursor: string | null): Promise<Phase1.PaProjectActionsPage>;
  paOwnerSettings(): Promise<Phase1.PaOwnerSettings>;
  paOwnerSettingsSave(body: Phase1.PaOwnerSettingsSaveInput): Promise<Phase1.PaOwnerSettings>;
  paProjectScopeEffective(id: string, cursor: string): Promise<Phase1.PaProjectScopeEffectivePage>;
  /** r306 unified project rules (Phase1.PA_PROJECT_RULES_FEATURE). GET may convert an equivalent assistant itself. */
  paProjectRules(id: string): Promise<Phase1.PaProjectRulesView>;
  paProjectRulesSave(id: string, body: Phase1.PaProjectRulesWrite): Promise<Phase1.PaProjectRulesView>;
  /** Read-only simulation: `rules` null = the saved rules (unified) or cutex's proposed conversion (reviewRequired). */
  paProjectRulesPreview(id: string, rules: Phase1.PaProjectRule[] | null): Promise<Phase1.PaProjectRulesPreview>;
  paProjectRulesConfirmMigration(id: string, body: Phase1.PaProjectRulesWrite): Promise<Phase1.PaProjectRulesView>;
  paProjectRulesResolution(id: string, query: Phase1.PaResolutionQuery): Promise<Phase1.PaResolutionPage>;
  paProjectRulesRestorePreview(id: string): Promise<Phase1.PaRestorePreview>;
  paProjectRulesRestore(id: string, body: Phase1.PaProjectRulesRestore): Promise<Phase1.PaProjectRulesRestoreResult>;
  /** r308 cross-host scope (PA_CROSS_HOST_SCOPE_FEATURE): the remote parts of the owner overview (per-host sources, remote cards). */
  paRemoteOverview(query: PaRemoteOverviewQuery): Promise<PaRemoteOverview>;
  /** The next page of one source host's projects (409 revision_conflict: read its first page again). */
  paRemoteProjects(id: string, query: PaRemoteProjectsQuery): Promise<PaRemoteSource>;
  /** The owner approves / declines a remote request awaiting them (sent to the home host, which forwards it). */
  paRemoteRequestDecision(body: PaRemoteRequestDecision): Promise<PaRemoteRequestDecisionReply>;
  /** Send again / drop a remote delivery that waited 24 h (expiredNeedsOwner). */
  paRemoteExpiredDecision(body: PaRemoteExpiredDecision): Promise<PaRemoteExpiredDecisionReply>;
  paProjectFoldersSave(body: Phase1.PaProjectFoldersSaveInput): Promise<Phase1.PaProjectFolders>;
  paBrief(id: string): Promise<Phase1.PaBriefView>;
  paBriefSchedule(id: string, body: Phase1.PaBriefScheduleInput): Promise<Phase1.PaBriefView>;
  paReminderCreate(id: string, body: Phase1.PaReminderCreateInput): Promise<PA.PaReminder>;
  ownerPinCreate(body: Phase1.OwnerPinCreateInput): Promise<OwnerPin>;
  paCreateOptions(): Promise<PA.PaCreateOptions>;
  paList(query?: { cursor?: string | null; limit?: number }): Promise<PA.PaList>;
  paGet(id: string): Promise<PA.PaView>;
  paCreate(input: PA.PaCreateInput): Promise<PA.PaView>;
  paUpdate(id: string, input: PA.PaUpdateInput): Promise<PA.PaView>;
  paArchive(id: string, input: PA.PaLifecycleInput): Promise<PA.PaLifecycleReceipt>;
  paRestore(id: string, input: PA.PaLifecycleInput): Promise<PA.PaLifecycleReceipt>;
  paAgenda(id: string, query?: PA.PaAgendaQuery): Promise<PA.PaAgenda>;
  paAudit(id: string, query?: { cursor?: number | null; limit?: number }): Promise<PA.PaAuditPage>;
  paRequests(id: string, query?: PA.PaRequestsQuery): Promise<PA.PaRequestPage>;
  paRequest(id: string, requestId: string): Promise<PA.PaRequestDetail>;
  paConfirm(id: string, requestId: string, input: PA.PaConfirmInput): Promise<PA.PaRequest>;
  paCancel(id: string, requestId: string, input: PA.PaCancelInput): Promise<PA.PaRequest>;
  /** r296 owner query: requests of every assistant for a project and/or a Director seat (newest first). */
  paOwnerRequests(query: PA.PaOwnerRequestsQuery): Promise<PA.PaRequestPage>;
  paNotes(id: string, query?: PA.PaNotesQuery): Promise<PA.PaNotePage>;
  /** personal-assistants-notes-delete-v1: one memory entry at the revision the owner saw. */
  paNoteDelete(id: string, input: PA.PaNoteDelete): Promise<PA.PaNoteDeleted>;
  paTemplates(id: string, query?: { cursor?: string | null; limit?: number }): Promise<PA.PaTemplatePage>;
  /** A new 定期任务 (`key` null) or the re-confirmation of one (resume, change, after the assistant / Director changed). */
  paTemplateConfirm(id: string, key: string | null, input: PA.PaTemplateConfirmInput): Promise<PA.PaTemplate>;
  paTemplateStop(id: string, key: string, how: "pause" | "cancel", input: PA.PaTemplateStopInput): Promise<PA.PaTemplate>;
  paTemplateRuns(id: string, key: string, query?: { cursor?: string | null; limit?: number }): Promise<PA.PaRunPage>;
  /** An assistant's own 定期任务 (schedules that wake its session; owner schedules, recurring-schedules-v1). */
  paOwnSchedules(sessionId: string, query?: { cursor?: string | null; limit?: number }): Promise<PA.PaOwnSchedulePage>;
  paOwnScheduleUpdate(scheduleId: string, input: PA.PaOwnScheduleUpdate): Promise<PA.PaOwnSchedule>;
  paOwnScheduleDelete(scheduleId: string, input: PA.PaOwnScheduleDelete): Promise<PA.PaOwnSchedule>;
  paOwnScheduleRuns(scheduleId: string, query?: { cursor?: string | null; limit?: number }): Promise<PA.PaRunPage>;
  paCalendar(id: string): Promise<PA.PaCalendarInfo>;
  paCalendarImport(id: string, input: PA.PaCalendarImport): Promise<PA.PaCalendarInfo>;
  paCalendarClear(id: string, input: PA.PaCalendarClear): Promise<PA.PaCalendarInfo>;
  /** Calendar subscription (`pa-calendar-subscription`): read, set the link (write-only), sync now (202, coalesced), remove. */
  paCalendarSubscription(id: string): Promise<PA.PaCalendarSubscription>;
  paCalendarSubscriptionSet(id: string, input: PA.PaCalendarSubscriptionSet): Promise<PA.PaCalendarSubscription>;
  paCalendarSubscriptionSync(id: string): Promise<PA.PaCalendarSubscription>;
  paCalendarSubscriptionRemove(id: string, input: PA.PaCalendarSubscriptionRemove): Promise<PA.PaCalendarSubscription>;
}

/** Reads require an owner identity. Owner actions require full scope; CutexApiError preserves
 * the daemon's HTTP 403 and assistant_owner_required code for the paired client. */
export function personalAssistantsApi(client: Pick<CutexClient, "request">): PersonalAssistantsApi {
  return {
    async paOverview(q) {
      return readPaOverview(await client.request("GET", `${PA_PATH}/overview`, { query: paOverviewQuery(q), background: true }));
    },
    async paScopeRules(id) { return readPaScopeRules(await client.request("GET", `${one(id)}/scope-rules`, { background: true })); },
    async paScopeRulesSave(id, body) { return readPaScopeRules(await client.request("PUT", `${one(id)}/scope-rules`, { body: paScopeRulesBody(body) })); },
    async paProjectScope(id) { return readPaProjectScope(await client.request("GET", `${one(id)}/project-scope`, { background: true })); },
    async projectAssistingAssistants(projectId) {
      try {
        return readProjectAssistants(await client.request("GET", projectAssistantsPath(projectId), { background: true }));
      } catch (e) {
        // 404 / 405: an older host; 403: this device may not read the owner view (not a failure to retry).
        if (e instanceof CutexApiError && (e.status === 403 || e.status === 404 || e.status === 405)) return null;
        throw e;
      }
    },
    async paProjectScopeSave(id, body) { return readPaProjectScope(await client.request("PUT", `${one(id)}/project-scope`, { body: paProjectScopeBody(body) })); },
    async paProjectRules(id) { return readPaProjectRules(await client.request("GET", `${one(id)}/project-rules`, { background: true })); },
    async paProjectRulesSave(id, body) { return readPaProjectRules(await client.request("PUT", `${one(id)}/project-rules`, { body: paProjectRulesBody(body) })); },
    async paProjectRulesPreview(id, rules) { return readPaProjectRulesPreview(await client.request("POST", `${one(id)}/project-rules/preview`, { body: paProjectRulesPreviewBody(rules), background: true })); },
    async paProjectRulesConfirmMigration(id, body) { return readPaProjectRules(await client.request("POST", `${one(id)}/project-rules/migration/confirm`, { body: paProjectRulesBody(body) })); },
    async paProjectRulesResolution(id, query) { return readPaResolutionPage(await client.request("GET", `${one(id)}/project-rules/resolution`, { query: paResolutionQuery(query), background: true })); },
    async paProjectRulesRestorePreview(id) { return readPaRestorePreview(await client.request("GET", `${one(id)}/project-rules/migration/rollback/preview`, { background: true })); },
    async paProjectRulesRestore(id, body) { return readPaProjectRulesRestoreResult(await client.request("POST", `${one(id)}/project-rules/migration/rollback`, { body: paProjectRulesRestoreBody(body) })); },
    async paRemoteOverview(q) { return readPaRemoteOverview(await client.request("GET", `${PA_PATH}/overview`, { query: paRemoteOverviewQuery(q), background: true })); },
    async paRemoteProjects(id, q) { return readPaRemoteSource(await client.request("GET", paRemoteProjectsPath(id), { query: paRemoteProjectsQuery(q), background: true })); },
    async paRemoteRequestDecision(body) { return readPaRemoteRequestDecisionReply(await client.request("POST", PA_REMOTE_REQUEST_DECISION_PATH, { body: paRemoteRequestDecisionBody(body) })); },
    async paRemoteExpiredDecision(body) { return readPaRemoteExpiredDecisionReply(await client.request("POST", PA_REMOTE_EXPIRED_DECISION_PATH, { body: paRemoteExpiredDecisionBody(body) })); },
    async paProjectScopeEffective(id, cursor) { return readPaProjectScopeEffective(await client.request("GET", `${one(id)}/project-scope/effective`, { query: paEffectiveQuery(cursor), background: true })); },
    async paProjectActions(id, cursor) { return readPaProjectActions(await client.request("GET", `${one(id)}/project-actions`, { query: paProjectActionsQuery(cursor), background: true })); },
    async paOwnerSettings() { return readPaOwnerSettings(await client.request("GET", `${PA_PATH}/owner-settings`, { background: true })); },
    async paOwnerSettingsSave(body) { return readPaOwnerSettings(await client.request("PATCH", `${PA_PATH}/owner-settings`, { body: paOwnerSettingsBody(body) })); },
    async paProjectFolders() { return readPaProjectFolders(await client.request("GET", `${PA_PATH}/project-folders`, { background: true })); },
    async paProjectFoldersSave(body) { return readPaProjectFolders(await client.request("PUT", `${PA_PATH}/project-folders`, { body: paProjectFoldersBody(body) })); },
    async paBrief(id) { return readPaBrief(await client.request("GET", `${one(id)}/brief`, { background: true })); },
    async paBriefSchedule(id, body) { return readPaBrief(await client.request("PUT", `${one(id)}/brief`, { body: paBriefScheduleBody(body) })); },
    async paReminderCreate(id, body) { return readPaReminder(await client.request("POST", `${one(id)}/reminders`, { body: paReminderCreateBody(body) })); },
    async ownerPinCreate(body) { return readCreatedOwnerPin(await client.request("POST", "/v2/owner-pins", { body: ownerPinCreateBody(body) })); },
    async paCreateOptions() {
      return readPaCreateOptions(await client.request("GET", `${PA_PATH}/create-options`, { background: true }));
    },
    async paList(q) {
      return readPaList(await client.request("GET", PA_PATH, { query: paListQuery(q), background: true }));
    },
    async paGet(id) {
      return readPaView(await client.request("GET", one(id), { background: true }));
    },
    async paCreate(input) {
      return readPaView(await client.request("POST", PA_PATH, { body: paCreateBody(input) }));
    },
    async paArchive(id, input) {
      return readPaLifecycleReceipt(await client.request("POST", `${one(id)}/archive`, { body: paLifecycleBody(input) }));
    },
    async paRestore(id, input) {
      return readPaLifecycleReceipt(await client.request("POST", `${one(id)}/restore`, { body: paLifecycleBody(input) }));
    },
    async paUpdate(id, input) {
      return readPaView(await client.request("PATCH", one(id), { body: paUpdateBody(input) }));
    },
    async paAgenda(id, q) {
      return readPaAgenda(await client.request("GET", `${one(id)}/agenda`, { query: paAgendaQuery(q), background: true }));
    },
    async paAudit(id, q) {
      return readPaAudit(await client.request("GET", `${one(id)}/audit`, { query: paSeqQuery(q), background: true }));
    },
    async paRequests(id, q) {
      return readPaRequestPage(await client.request("GET", `${one(id)}/requests`, { query: paRequestsQuery(q), background: true }));
    },
    async paRequest(id, requestId) {
      return readPaRequestDetail(await client.request("GET", request(id, requestId), { background: true }));
    },
    async paConfirm(id, requestId, input) {
      return readPaRequestReply(await client.request("POST", `${request(id, requestId)}/confirm`, { body: paConfirmBody(input) }));
    },
    async paCancel(id, requestId, input) {
      return readPaRequestReply(await client.request("POST", `${request(id, requestId)}/cancel`, { body: paCancelBody(input) }));
    },
    async paOwnerRequests(q) {
      return readPaRequestPage(await client.request("GET", `${PA_PATH}/requests`, { query: paOwnerRequestsQuery(q), background: true }));
    },
    async paNotes(id, q) {
      return readPaNotes(await client.request("GET", `${one(id)}/notes`, { query: paNotesQuery(q), background: true }));
    },
    async paNoteDelete(id, input) {
      return readPaNoteDeleted(await client.request("DELETE", `${one(id)}/notes`, { body: paNoteDeleteBody(input) }));
    },
    async paTemplates(id, q) {
      return readPaTemplates(await client.request("GET", `${one(id)}/templates`, { query: paTemplatesQuery(q), background: true }));
    },
    async paTemplateConfirm(id, key, input) {
      // A new template is POSTed; re-confirming (resume / change / after the assistant or Director changed) is a PUT.
      return key === null
        ? readPaTemplateReply(await client.request("POST", `${one(id)}/templates`, { body: paTemplateBody(input, false) }))
        : readPaTemplateReply(await client.request("PUT", template(id, key), { body: paTemplateBody(input, true) }));
    },
    async paTemplateStop(id, key, how, input) {
      if (how !== "pause" && how !== "cancel") throw new Error("invalid template action");
      return readPaTemplateReply(await client.request("POST", `${template(id, key)}/${how}`, { body: paTemplateStopBody(input) }));
    },
    async paTemplateRuns(id, key, q) {
      return readPaRuns(await client.request("GET", `${template(id, key)}/runs`, { query: paRunsQuery(q), background: true }));
    },
    async paOwnSchedules(sessionId, q) {
      return readPaOwnSchedules(await client.request("GET", "/v2/schedules", { query: paOwnSchedulesQuery(sessionId, q), background: true }));
    },
    async paOwnScheduleUpdate(scheduleId, input) {
      return readPaOwnScheduleReply(await client.request("PUT", schedule(scheduleId), { body: paOwnScheduleUpdateBody(input) }));
    },
    async paOwnScheduleDelete(scheduleId, input) {
      return readPaOwnScheduleReply(await client.request("DELETE", schedule(scheduleId), { body: paOwnScheduleDeleteBody(input) }));
    },
    async paOwnScheduleRuns(scheduleId, q) {
      return readPaScheduleRuns(await client.request("GET", `${schedule(scheduleId)}/runs`, { query: paRunsQuery(q), background: true }));
    },
    async paCalendar(id) {
      return readPaCalendar(await client.request("GET", `${one(id)}/calendar`, { background: true }));
    },
    async paCalendarImport(id, input) {
      return readPaCalendar(await client.request("PUT", `${one(id)}/calendar`, { body: paCalendarBody(input) }));
    },
    async paCalendarClear(id, input) {
      return readPaCalendar(await client.request("DELETE", `${one(id)}/calendar`, { body: paCalendarClearBody(input) }));
    },
    async paCalendarSubscription(id) {
      return readPaCalendarSubscription(await client.request("GET", `${one(id)}/calendar/subscription`, { background: true }));
    },
    async paCalendarSubscriptionSet(id, input) {
      return readPaCalendarSubscription(await client.request("PUT", `${one(id)}/calendar/subscription`, { body: paCalendarSubscriptionBody(input) }));
    },
    async paCalendarSubscriptionSync(id) {
      return readPaCalendarSubscription(await client.request("POST", `${one(id)}/calendar/subscription/sync`, { body: {} }));
    },
    async paCalendarSubscriptionRemove(id, input) {
      return readPaCalendarSubscription(await client.request("DELETE", `${one(id)}/calendar/subscription`, { body: paCalendarSubscriptionRemoveBody(input) }));
    },
  };
}
