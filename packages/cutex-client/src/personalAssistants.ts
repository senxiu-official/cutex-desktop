import type { ApprovalRule } from "./approvalRules";
import type { RecurringHealth } from "@cutex-desktop/protocol";

// 个人助理 (Personal Assistants, cutex r295 `personal-assistants-local-v1`; compatible recurring templates, qualified project
// refs and owner views; r299 readiness): the owner's Management contract (cutex src/management/v2/personal_assistants.rs, contract v4).
// Shared by main (paths, request bodies checked before they leave the app, replies checked before the renderer sees
// them) and the renderer (types). The routes:
//   GET  /v2/personal-assistants                       list (cursor = last id, limit 1–100; compatible rows carry availability)
//   GET  /v2/personal-assistants/create-options        r299 Profile/pin readiness, host capabilities
//   POST /v2/personal-assistants                       create {actionId, config}
//   GET  /v2/personal-assistants/{id}                  detail view
//   PATCH /v2/personal-assistants/{id}                 {actionId, expectedRevision, change}
//   GET  /v2/personal-assistants/{id}/agenda           date, one cursor per source, limit
//   GET  /v2/personal-assistants/{id}/audit            newest first (cursor = seq)
//   GET  /v2/personal-assistants/{id}/requests[/{rid}] r295 oldest first; compatible newest first, `state` (cursor = seq)
//   POST …/requests/{rid}/confirm | cancel
//   GET  /v2/personal-assistants/requests              compatible owner query: instanceId+projectId and/or Director seat
//   GET  …/{id}/notes                                  compatible coordination notes (q, cursor = last key)
//   GET|POST …/{id}/templates, GET|PUT …/templates/{k}  compatible 定期任务 (create / re-confirm, resume, change)
//   POST …/templates/{k}/pause | cancel, GET …/templates/{k}/runs (newest first, cursor = sequence)
//   GET|PUT|DELETE …/{id}/calendar                     compatible read-only calendar snapshot the owner imports
// compatible announces each committed change as the host event `cutex/personalAssistant/changed` {assistantId, areas,
// requestId?}; r295 announces nothing (the renderer reads again on focus, reconnection and while a page is open).

/** cutex capability (features: `personalAssistantsLocalV1`). */
export const PERSONAL_ASSISTANTS_FEATURE = "personal-assistants-local-v1";
/** compatible recurring Director templates (定期任务) and the calendar snapshot. */
export const PA_RECURRING_FEATURE = "personal-assistants-recurring-v1";
/** compatible `projectRefs` / `scopedSettings` ({instanceId, projectId}). */
export const PA_QUALIFIED_REFS_FEATURE = "personal-assistants-qualified-project-refs-v1";
/** compatible notes, list rows with availability, newest-first requests, the owner request query and change events. */
export const PA_OWNER_VIEWS_FEATURE = "personal-assistants-owner-views-v1";
/** The owner can delete one memory entry (`DELETE …/{id}/notes`; owner 2026-12-31). */
export const PA_NOTES_DELETE_FEATURE = "personal-assistants-notes-delete-v1";
/**
 * cutex r305 (`personalAssistantsAttentionV1`): requests waiting for the owner are host 需要你 items of the assistant's
 * agent (summary needs / attention, kind `personalAssistantRequest`, summary.ts PA_REQUEST_NEED). A client counts them
 * from there once and does not add its own card per assistant on top.
 */
export const PA_ATTENTION_FEATURE = "personal-assistants-attention-v1";
/** r299 create preflight, evaluated authority and agenda source metadata. */
export const PA_READINESS_FEATURE = "personal-assistants-readiness-v1";
export const PA_AGENT_FEATURE = "personal-assistants-agent-v1";
export const PA_PARITY_FEATURE = "pa-parity-v1";

/** First-batch defaults applied by the host to new and existing assistants. */
export const PA_PARITY_DEFAULTS = Object.freeze({
  memberContact: true,
  memberRuntime: false,
  memberPause: false,
  memberSettings: false,
  memberRename: false,
  agendaRead: true,
  agendaWrite: false,
  memoRead: true,
  memoWrite: false,
  scheduleRead: true,
  scheduleWrite: false,
  upgradeRead: false,
});
export type PaParityKey = keyof typeof PA_PARITY_DEFAULTS;
export type PaParity = Record<PaParityKey, boolean>;
export const PA_PARITY_KEYS: readonly PaParityKey[] = Object.keys(PA_PARITY_DEFAULTS) as PaParityKey[];
export type PaPermissionMode = "auto" | "fullAccess";
export interface PaRuntimePolicy {
  version: 1;
  initialPermissionMode: PaPermissionMode;
  checkInFullAccess: boolean;
  authorizedWriteProjects: PaProjectRef[];
}
export interface PaRuntime {
  behavior: "agent" | "legacyRestricted";
  permissionMode: PaPermissionMode | "custom" | null;
  policy: PaRuntimePolicy | null;
  workspace: string | null;
}
/**
 * Projects of other hosts in an assistant's set. Not advertised yet: compatible sends only the boolean map entry
 * `personalAssistantsCrossHostScopeV1: false`; this list name follows the other features (to be confirmed with cutex).
 */
export const PA_CROSS_HOST_FEATURE = "personal-assistants-cross-host-scope-v1";
/** compatible host event after a committed change. */
export const PA_CHANGED_EVENT = "cutex/personalAssistant/changed";
/**
 * Host-level invalidation of ordinary schedules (definition `{scheduleId, targetSessionId, revision}` or run
 * `{scheduleId, targetSessionId, runId, outcome}`). A schedule moved from assistant A to B names only B, so every
 * assistant of the host reads its agenda again (nextup-delivery-study 2026-11-28).
 */
export const SCHEDULES_CHANGED_EVENT = "cutex/schedules/changed";
export const PA_PATH = "/v2/personal-assistants";
/** cutex page bounds. */
export const PA_PAGE_MAX = 100;
export const PA_NAME_MAX = 80;
export const PA_PROJECTS_MAX = 256;
/** cutex refuses request bodies above this (`body_too_large`) … */
export const PA_BODY_MAX = 64 * 1024;
/** … except a calendar import (compatible review addendum: up to 1 MiB and 1,000 events). */
export const PA_CALENDAR_BODY_MAX = 1024 * 1024;
export const PA_CALENDAR_EVENTS_MAX = 1000;
/** Byte limits of a snapshot's texts (cutex counts UTF-8 bytes). */
export const PA_CALENDAR_LIMITS = { source: 160, id: 100, title: 512 } as const;
export const PA_NOTE_QUERY_MAX = 256;

export type PaTier = "inbox" | "coordinator" | "projectAdmin" | "operational";
export const PA_TIERS: readonly PaTier[] = ["inbox", "coordinator", "projectAdmin", "operational"];
export type PaOperation = "liveServices" | "kitActivation" | "publishing" | "destructive";
export const PA_OPERATIONS: readonly PaOperation[] = ["liveServices", "kitActivation", "publishing", "destructive"];

export interface PaGrants {
  tier: PaTier;
  operations: PaOperation[];
  fullOwner: boolean;
}
/** A project of some host, the way an assistant refers to it. */
export interface PaProjectRef {
  instanceId: string;
  projectId: string;
}
export interface PaConfig {
  name: string;
  /** chat-bubbles-v1: the assistant's chat bubble (absent on older hosts, null = default). */
  chatBubble?: { id: string; sha256: string } | null;
  /** The Profile (or provider selector) chosen at creation; the session's current one is `activeProfile`. */
  profile: string;
  homeInstanceId: string;
  projectIds: string[];
  /** compatible: the same set as {instance, project} (sent only to hosts with qualified refs; must match `projectIds`). */
  projectRefs?: PaProjectRef[];
}
export interface PaAssistant {
  id: string;
  revision: number;
  config: PaConfig;
  grants: PaGrants;
  coordinationProjectId: string;
  /** null while provisioning. */
  sessionId: string | null;
  enabled: boolean;
  /**
   * r301 whole-assistant lifecycle (absent on older hosts, which cannot archive an assistant): archive/restore move the
   * record, its agent and its project together (POST /{id}/archive | /restore).
   */
  lifecycle?: PaLifecycle;
  /**
   * r301: the agent's name follows the assistant's; `null` = in step. `conflict`: another agent holds the name (cutex
   * kept the agent's current name; the owner picks another), `pending`: not applied yet.
   */
  nameSync?: PaNameSync | null;
  /** r307: where the assistant may create projects (omitted until the owner saves it). */
  projectCreation?: PaProjectCreationPolicy;
  /** r318 project roles: a Director change or 副主管 grant / revoke goes ahead without the owner's card (omitted = false). */
  autoConfirmProjectRoleChanges?: boolean;
  /**
   * Whose quota the assistant may read (pa_profile_quota and the other account tools). On a host with
   * `personal-assistants-profile-access-all-v1`, omitted = every local account; older hosts read omitted as none.
   */
  profileAccess?: PaProfileAccess;
  /** paParityV1 owner settings, including defaults. Absent on older hosts. */
  parity?: PaParity;
}
/**
 * `all`: every local account except `excludedProfileIds` (accounts added later are included). `selected`: exactly these
 * accounts (an explicit list, at most 32; cutex pins each to the account it was saved for).
 */
export type PaProfileAccess = { mode: "all"; excludedProfileIds: string[] } | { mode: "selected"; profileIds: string[] };
export type PaLifecycle = "active" | "archiving" | "archived" | "restoring";
export interface PaNameSync { state: "pending" | "conflict"; code: string | null; message: string | null; holders: { cutexSessionId: string; name: string }[] }
/** r301 POST /v2/personal-assistants/{id}/archive | /restore. */
export interface PaLifecycleInput { actionId: string; expectedRevision: number }
export interface PaLifecycleReceipt {
  assistantId: string;
  sessionId: string | null;
  actionId: string;
  state: "archived" | "active";
  revision: number;
  /** `assistantArchived`: a desktop whose default assistant is this one (same host) clears it. */
  defaultInvalidationReason: "assistantArchived" | null;
}
export interface PaOverlap {
  assistantId: string;
  name: string;
  projectId: string;
}
export type PaAvailability = "ready" | "provisioning" | "runtimeUnsupported" | "disabled" | "sessionMissing" | "sessionInactive";
export interface PaCapabilities {
  localDirectorRequests?: boolean;
  agenda?: boolean;
  requiresHandoffConfirmation?: boolean;
  ownerOperationDelegation?: boolean;
  recurringDirectorTemplates?: boolean;
  readOnlyCalendarSnapshot?: boolean;
  qualifiedProjectRefs?: boolean;
  crossHostProjectScope?: boolean;
  /** r303: requests carry the passive markers (`reportOverdue`, `notPickedUp`, `staleSince`). */
  passiveRequestMarkers?: boolean;
  /** r303 request results (cutex feat/r303-pa-request-results): acceptance criteria / evidence to return, the
   *  Director's report outcome, the assistant's own check, explicit stops with receipts, follow-up notes. */
  requestAcceptanceEvidence?: boolean;
  requestReportOutcomes?: boolean;
  requestVerification?: boolean;
  requestStopReceipts?: boolean;
  requestFollowup?: boolean;
  /** r318: the assistant may ask to replace a project's Director or grant / revoke 副主管 (`pa_project_roles`). */
  projectRoleAdministration?: boolean;
  paParityV1?: boolean;
}
export interface PaCapabilityDetail {
  configured: boolean;
  effective: boolean;
  unsupported: boolean;
  reason: string | null;
}
export type PaCapabilityDetails = Record<string, PaCapabilityDetail>;
export interface PaProfileReadiness {
  id: string;
  name: string;
  runtime: string;
  eligible: boolean;
  reason: string | null;
  runtimePin: string | null;
}
/** r303: the approval-rule kinds a new assistant can start with (auto-approved until revoked, all its projects). */
export const PA_DEFAULT_RULE_KINDS = ["browser_open", "ask_delivery", "managed_service", "service_lifetime", "workflow_run", "browser_claim", "static_root"] as const;
export type PaDefaultRuleKind = (typeof PA_DEFAULT_RULE_KINDS)[number];
/** r303 create-options `approvalRules`: the host's defaults for a new assistant's rules (written before it is bound,
 *  source `paCreationDefault`). Absent on older hosts. */
export interface PaApprovalRulesOptions {
  defaults: Record<PaDefaultRuleKind, boolean>;
  expiry: { mode: string };
  onlyCurrentProject: boolean;
  includeHighRiskVariants: boolean;
}
export interface PaCreateOptions {
  approvalRules?: PaApprovalRulesOptions;
  /** r303: the role a new assistant takes for its projects (`confirmForYou`: requests go to the Director directly). */
  defaultProjectRole?: string;
  permissionModes?: PaPermissionMode[];
  defaultPermissionMode?: PaPermissionMode;
  homeInstanceId: string;
  profiles: PaProfileReadiness[];
  capabilities: PaCapabilities;
  observedAt: string;
  hostTimezone: string | null;
}
/** A source observation. Calendar is an imported snapshot, not a live read. */
export interface PaAgendaSource {
  instanceId: string;
  timezone: string | null;
  observedAt: string | null;
  status: "ready" | "unknown" | "snapshot" | "disconnected" | string;
  reason: string | null;
}
export type PaAgendaSources = Record<string, PaAgendaSource>;
/** Detail / create / update reply. */
export interface PaView {
  runtime?: PaRuntime | null;
  assistant: PaAssistant;
  overlaps: PaOverlap[];
  moreOverlaps: boolean;
  /** An availability this app does not know yet is kept as text. */
  availability: PaAvailability | string;
  /** r306: why it is not ready (`assistant_permission_mode_missing`, …); absent / null on older hosts and when ready. */
  availabilityReason?: string | null;
  activeProfile: string | null;
  capabilities: PaCapabilities;
  capabilityDetails?: PaCapabilityDetails | null;
  /** r303 create reply (201): the rules written for the new assistant and the host's rules revision; null on 202 (not
   *  bound yet); absent on other replies and older hosts. */
  approvalRules?: { revision: number; rules: ApprovalRule[] } | null;
  /** Renderer only: built from an compatible list row (no overlaps; capabilities from the host's features) until the detail is read. */
  fromList?: boolean;
}
/** compatible list rows also carry the availability and the session's current Profile. */
export interface PaRowStatus {
  runtime?: PaRuntime | null;
  capabilityDetails?: PaCapabilityDetails | null;
  availability: PaAvailability | string;
  availabilityReason?: string | null;
  activeProfile: string | null;
}
export interface PaList {
  homeInstanceId: string;
  items: PaAssistant[];
  /** id → status, only when the host's rows carry it (compatible). */
  status: Record<string, PaRowStatus> | null;
  nextCursor: string | null;
}

export type PaRequestState = "awaitingOwner" | "queued" | "accepted" | "clarification" | "declined" | "completed" | "cancelled";
export const PA_REQUEST_STATES: readonly PaRequestState[] = ["awaitingOwner", "queued", "accepted", "clarification", "declined", "completed", "cancelled"];
export interface PaSeat {
  sessionId: string | null;
  epoch: number;
}
export interface PaOccurrence {
  scheduleId: string;
  templateRevision: number;
  scheduledAt: string;
  occurrenceKey: string;
}
export interface PaRequest {
  id: string;
  assistantId: string;
  projectId: string;
  outcome: string;
  constraints: string;
  /** Written by the assistant: an explanation only, never a proof of who asked. */
  sourceRef: string;
  director: PaSeat;
  assistantRevision: number;
  state: PaRequestState | string;
  revision: number;
  updatedAt: string;
  detail: string | null;
  /** compatible. */
  projectRef?: PaProjectRef | null;
  /** compatible: when it is due (a 定期任务 occurrence: its slot). */
  dueAt?: string | null;
  /** compatible: made by a 定期任务 run. */
  occurrence?: PaOccurrence | null;
  /** r303: who sent it to the Director — the owner (a confirm button), the owner's reply in the assistant's
   *  conversation, or the project's 代你确认 rule. Absent on older hosts and while it waits. */
  confirmedBy?: PaConfirmedBy | null;
  /** r303: when it was sent. */
  confirmedAt?: string | null;
  /** r303 passive markers (owner and assistant reads only; not the Director's). They change neither `revision` nor
   *  `updatedAt` and send no event: a fresh read is compared whole. Cleared by the Director's next real action. */
  /** Since when nothing has happened. */
  staleSince?: string;
  /** Accepted, no real progress for 24 h and past `dueAt`. */
  reportOverdue?: true;
  /** Queued 24 h without being taken and past `dueAt`. */
  notPickedUp?: true;
  /** r303 results — all optional; older records acquire nothing inferred. What the request asks to be checked
   *  against and to bring back (each ≤ 2048 bytes). */
  acceptanceCriteria?: string;
  evidenceToReturn?: string;
  /** The Director's report: `completed` only means it reported; the outcome says how it went (absent: unknown). */
  reportOutcome?: PaReportOutcome;
  reportedAt?: string;
  /** The assistant's own stated check of a completed request (not a daemon attestation). */
  verification?: PaVerification;
  /** A stop asked of the Director (accepted or possibly accepted requests); pending until `stopReceipt`. */
  stopRequested?: PaStopRequest;
  stopReceipt?: PaStopReceipt;
  /** The assistant's notes: who it waits on, when it checks next (no reminder is implied). */
  waitingOn?: string;
  nextCheckAt?: string;
}
export type PaReportOutcome = "succeeded" | "failed" | "partial";
export interface PaVerification {
  check: { method: "returnedEvidence" | "filesArtifacts" | string; outcome: "passed" | "failed" | "partial" | string; detail: string; sources: string[] };
  checkedAt: string;
  checkedBy: string;
}
export interface PaStopRequest {
  requestedAt: string;
  source: { origin: "owner" | "assistant" | "ownerInstruction" | string; actor: string; actionId: string };
  /** Absent: the project has no Director yet (the stop waits for one). */
  recipient?: PaSeat;
}
export interface PaStopReceipt {
  outcome: "stopped" | "partiallyOccurred" | string;
  detail: string;
  acknowledgedAt: string;
  acknowledgedBy: string;
}
const REPORT_OUTCOMES: ReadonlySet<string> = new Set<PaReportOutcome>(["succeeded", "failed", "partial"]);
export type PaConfirmedBy = "owner" | "ownerMessage" | "rule";
const CONFIRMED_BY: ReadonlySet<string> = new Set<PaConfirmedBy>(["owner", "ownerMessage", "rule"]);
export interface PaRequestPage {
  items: PaRequest[];
  nextCursor: number | null;
}
export interface PaRequestDetail {
  request: PaRequest;
  /** null: the project has no readable seat now (`projectIssue` says why). */
  currentDirector: PaSeat | null;
  currentAssistantRevision: number;
  projectIssue: string | null;
  /** The seat, scope, assistant revision or state changed since it was prepared: review before sending. */
  needsReview: boolean;
}
export interface PaReminder {
  alarmId: string;
  at: string;
  message: string;
  state: string;
}
export interface PaSchedule {
  id?: string;
  scheduleId?: string;
  name?: string;
  title?: string;
  nextRunAt?: string | null;
  [key: string]: unknown;
}
/** compatible agenda: one project of the set with its Director now, or why it could not be read. */
export interface PaAgendaProject {
  projectRef: PaProjectRef;
  director: PaSeat | null;
  lifecycle: string | null;
  issue: string | null;
}
export interface PaCalendarEvent {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
}
export interface PaCalendarInfo {
  revision: number;
  status: "ready" | "disconnected" | string;
  source: string | null;
  observedAt: string | null;
}
export interface PaAgendaCalendar extends PaCalendarInfo {
  items: PaCalendarEvent[];
  nextCursor: string | null;
}
export interface PaAgenda {
  /** r299 metadata; absent/null on older hosts. */
  displayTimezone?: string | null;
  hostTimezone?: string | null;
  observedAt?: string | null;
  sources?: PaAgendaSources | null;
  date: string;
  timezone: string;
  items: PaRequest[];
  nextCursor: number | null;
  reminders: PaReminder[];
  nextReminderCursor: string | null;
  schedules: PaSchedule[];
  nextScheduleCursor: string | null;
  /** compatible (null: this host does not send them). */
  projects: PaAgendaProject[] | null;
  nextProjectCursor: string | null;
  dueRequests: PaRequest[] | null;
  nextDueCursor: string | null;
  calendar: PaAgendaCalendar | null;
}
export interface PaAuditRow {
  seq: number;
  actor: string;
  actionId: string;
  verb: string;
  at: string;
  detail: unknown;
}
export interface PaAuditPage {
  items: PaAuditRow[];
  nextCursor: number | null;
}

export type PaChange =
  | { kind: "runtime"; policy: PaRuntimePolicy }
  | { kind: "settings"; name: string; projectIds: string[] }
  | { kind: "scopedSettings"; name: string; projectRefs: PaProjectRef[] }
  | { kind: "grants"; grants: PaGrants }
  | { kind: "enabled"; enabled: boolean }
  | { kind: "parity"; parity: PaParity }
  /** r301: the name only (its agent follows; the dynamic project scope is left alone). */
  | { kind: "name"; name: string }
  /** r307: the complete project creation policy (`personal-assistants-project-creation-v1`). */
  | { kind: "projectCreation"; policy: PaProjectCreationPolicyInput }
  /** r318: Director changes and 副主管 grants without the owner's card (independent of projectCreation's autoConfirm). */
  | { kind: "projectRoles"; autoConfirm: boolean }
  /** chat-bubbles-v1: the assistant's chat bubble (null = default); a pack in the host's library, by sha256. */
  | { kind: "chatBubble"; chatBubble: { id: string; sha256: string } | null }
  /** personal-assistants-profile-access-v1: exactly these accounts (replaces any exclusions). */
  | { kind: "profileAccess"; policy: { profileIds: string[] } }
  /** personal-assistants-profile-access-all-v1: every local account except these (clears an explicit list). */
  | { kind: "profileAccessAll"; excludedProfileIds: string[] };

export interface PaCreateInput {
  permissionMode?: PaPermissionMode;
  /** r303: only the kinds the owner changed from create-options `approvalRules.defaults` (omitted = the defaults). */
  approvalRules?: Partial<Record<PaDefaultRuleKind, boolean>>;
  actionId: string;
  config: PaConfig;
  /** Feature project-workspace-root: the project creation policy set at create time (same shape as the projectCreation change). */
  projectCreation?: PaProjectCreationPolicyInput;
}
export interface PaUpdateInput {
  actionId: string;
  expectedRevision: number;
  change: PaChange;
}
export interface PaConfirmInput {
  actionId: string;
  expectedRevision: number;
  expectedAssistantRevision: number;
  director: PaSeat;
}
export interface PaCancelInput {
  actionId: string;
  expectedRevision: number;
}
export interface PaAgendaQuery {
  /** IANA zone used for all day filters; only send to readiness-capable hosts. */
  displayTimezone?: string;
  date?: string;
  cursor?: number;
  reminderCursor?: string;
  scheduleCursor?: string;
  projectCursor?: string;
  dueCursor?: string;
  calendarCursor?: string;
  limit?: number;
}
/** One assistant's requests (compatible: newest first, optionally one state). */
export interface PaRequestsQuery {
  state?: string;
  cursor?: number | null;
  limit?: number;
}
/** compatible owner query over every assistant of the host: a project and/or a Director (seat). */
export interface PaOwnerRequestsQuery {
  project?: PaProjectRef;
  directorSessionId?: string;
  /** Only with `directorSessionId`. */
  directorEpoch?: number;
  state?: string;
  cursor?: number | null;
  limit?: number;
}

// ---- compatible notes ----
export interface PaNote {
  key: string;
  revision: number;
  content: string;
  /** Written by the assistant. */
  sourceRef: string;
}
export interface PaNotePage {
  items: PaNote[];
  nextCursor: string | null;
}
export interface PaNotesQuery {
  q?: string;
  cursor?: string | null;
  limit?: number;
}
/** Deletes one entry of the assistant's memory at the revision the owner saw. */
export interface PaNoteDelete {
  actionId: string;
  key: string;
  expectedRevision: number;
}
export interface PaNoteDeleted {
  key: string;
  revision: number;
  deleted: boolean;
}

// ---- compatible recurring templates (定期任务) ----
export type PaTask = "projectStatus" | "dueRequests" | "calendarSummary";
export const PA_TASKS: readonly PaTask[] = ["projectStatus", "dueRequests", "calendarSummary"];
/** In host local time; weekday Mon=1 … Sun=7. */
export type PaRule = { kind: "daily"; time: string } | { kind: "weekly"; weekday: number; time: string } | { kind: "interval"; hours: number };
export interface PaConfirmedSeat {
  sessionId: string;
  epoch: number;
}
/** The confirmed template a schedule carries. */
export interface PaTemplateInfo {
  assistantId: string;
  assistantRevision: number;
  projectRef: PaProjectRef;
  templateRevision: number;
  confirmedSeat: PaSeat;
  task: PaTask | string;
}
export type PaRunOutcome = "pending" | "held" | "retrying" | "dispatching" | "handedOff" | "refused" | "cancelled";
export interface PaRun {
  id: string;
  sequence: number;
  scheduleRevision: number;
  scheduledAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  outcome: PaRunOutcome | string;
  attempts: number;
  lastError: string | null;
  /** The request it made (handedOff). */
  requestId: string | null;
  /** Later slots folded into this open run, up to then (合并). */
  coalescedUntil: string | null;
  /** The slot in host local time with its offset (RFC 3339). */
  slotLocal: string | null;
}
export interface PaTemplate {
  id: string;
  revision: number;
  /** null: a rule this app does not know (shown as text from cutex's timezone only). */
  rule: PaRule | null;
  enabled: boolean;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  lastRun: PaRun | null;
  template: PaTemplateInfo | null;
}
export interface PaTemplatePage {
  items: PaTemplate[];
  nextCursor: string | null;
}
export interface PaRunPage {
  items: PaRun[];
  nextCursor: string | null;
}
/** Create (no `expectedRevision`) or re-confirm / resume / change (`expectedRevision` = the template's revision). */
export interface PaTemplateConfirmInput {
  actionId: string;
  expectedRevision?: number;
  expectedAssistantRevision: number;
  projectRef: PaProjectRef;
  confirmedSeat: PaConfirmedSeat;
  task: PaTask;
  rule: PaRule;
}
export interface PaTemplateStopInput {
  actionId: string;
  expectedRevision: number;
}

// ---- compatible calendar snapshot ----
export interface PaCalendarSnapshot {
  source: string;
  observedAt: string;
  events: PaCalendarEvent[];
}
export interface PaCalendarImport {
  actionId: string;
  expectedRevision: number;
  snapshot: PaCalendarSnapshot;
}
export interface PaCalendarClear {
  actionId: string;
  expectedRevision: number;
}

// ---- calendar subscription (owner 2026-12-02; cutex docs/management/pa-calendar-subscription.md) ----
// One read-only iCalendar feed per assistant, synced by its host (recurring events expanded over 60 days). The link is a
// credential: write-only — sent once in PUT, absent from every answer, which names its server (`host`) only.
export const PA_CALENDAR_SUBSCRIPTION_FEATURE = "pa-calendar-subscription";
export const PA_CALENDAR_SUBSCRIPTION_URL_MAX = 2048;
export const PA_CALENDAR_SUBSCRIPTION_SOURCE_MAX = 140;
export type PaCalendarSyncCategory = "network" | "http" | "parse" | "limit";
export interface PaCalendarSubscription {
  configured: boolean;
  sourceName: string | null;
  /** The feed's server name (never any part of its path or query). */
  host: string | null;
  /** Optional: eight hex digits of the link's SHA-256, to tell two links apart (not part of the link). */
  fingerprint: string | null;
  /** A requested or running sync: read again while true. */
  syncPending: boolean;
  /** Changes only when the feed is set or disconnected (CAS for PUT / DELETE). */
  revision: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  nextSyncAt: string | null;
  lastError: { category: PaCalendarSyncCategory | string; httpStatus: number | null } | null;
  eventCount: number;
  skippedCount: number;
}
export interface PaCalendarSubscriptionSet {
  url: string;
  sourceName: string;
  expectedRevision: number;
}
export interface PaCalendarSubscriptionRemove {
  expectedRevision: number;
}
/** The link as sent: trimmed; `webcal://` (what calendar apps also publish) is the same feed over HTTPS. */
export function paCalendarLink(url: string): string {
  const s = url.trim();
  return /^webcals?:\/\//i.test(s) ? s.replace(/^webcals?:/i, "https:") : s;
}
/** Why a link cannot be sent (null: it can). The host checks the rest (public destination, TLS, no redirects). */
export function paCalendarLinkProblem(url: unknown): "empty" | "scheme" | "tooLong" | "invalid" | null {
  if (typeof url !== "string" || !url.trim()) return "empty";
  const s = paCalendarLink(url);
  if (s.length > PA_CALENDAR_SUBSCRIPTION_URL_MAX) return "tooLong";
  // eslint-disable-next-line no-control-regex -- no whitespace or control characters inside a link
  if (/[\s\u0000-\u001f\u007f]/.test(s)) return "invalid";
  let parsed: URL;
  try { parsed = new URL(s); } catch { return "invalid"; }
  if (parsed.protocol !== "https:") return "scheme";
  if (parsed.username || parsed.password || !parsed.hostname) return "invalid";
  return null;
}

// ---- checks (main runs them on what the renderer sends and what cutex answers) ----

const ID = /^[A-Za-z0-9._:-]{1,200}$/;
export function paId(value: unknown): string {
  if (typeof value !== "string" || !ID.test(value) || value === "." || value === "..") throw new Error("invalid personal assistant id");
  return value;
}
function text(value: unknown, max: number, what: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw new Error(`invalid ${what}`);
  return value;
}
function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("invalid revision");
  return value;
}
function limit(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > PA_PAGE_MAX) throw new Error("invalid limit");
  return value;
}
function seqCursor(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("invalid cursor");
  return String(value);
}
function textCursor(value: unknown, max: number): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > max || /[\u0000-\u001f]/.test(value)) throw new Error("invalid cursor");
  return value;
}
function projectIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > PA_PROJECTS_MAX) throw new Error("invalid project set");
  return [...new Set(value.map((id) => paId(id)))];
}
function projectRef(value: unknown): PaProjectRef {
  const r = value as Partial<PaProjectRef> | null;
  if (!r || typeof r !== "object") throw new Error("invalid project ref");
  return { instanceId: text(r.instanceId, 100, "project ref"), projectId: paId(r.projectId) };
}
function projectRefs(value: unknown): PaProjectRef[] {
  if (!Array.isArray(value) || value.length > PA_PROJECTS_MAX) throw new Error("invalid project set");
  const seen = new Set<string>();
  const out: PaProjectRef[] = [];
  for (const v of value) {
    const r = projectRef(v);
    const key = `${r.instanceId}\n${r.projectId}`;
    if (!seen.has(key)) (seen.add(key), out.push(r));
  }
  return out;
}
function grants(value: unknown): PaGrants {
  const g = value as Partial<PaGrants> | null;
  if (!g || !PA_TIERS.includes(g.tier as PaTier)) throw new Error("invalid grants");
  if (!Array.isArray(g.operations) || g.operations.some((op) => !PA_OPERATIONS.includes(op))) throw new Error("invalid grants");
  if (typeof g.fullOwner !== "boolean") throw new Error("invalid grants");
  return { tier: g.tier as PaTier, operations: [...new Set(g.operations)], fullOwner: g.fullOwner };
}
function seat(value: unknown): PaSeat {
  const s = value as Partial<PaSeat> | null;
  if (!s || (s.sessionId !== null && typeof s.sessionId !== "string") || typeof s.epoch !== "number" || !Number.isSafeInteger(s.epoch) || s.epoch < 0) throw new Error("invalid director seat");
  return { sessionId: s.sessionId === null ? null : paId(s.sessionId), epoch: s.epoch };
}
function state(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (!PA_REQUEST_STATES.includes(value as PaRequestState)) throw new Error("invalid request state");
  return value as string;
}

export function paListQuery(q: { cursor?: string | null; limit?: number } = {}): Record<string, string | number | undefined> {
  return { cursor: textCursor(q.cursor, 160), limit: limit(q.limit) };
}
export function paCreateBody(input: PaCreateInput): PaCreateInput {
  const c = input?.config;
  const config: PaConfig = { name: text(c?.name, PA_NAME_MAX * 4, "name"), profile: text(c?.profile, 256, "profile"), homeInstanceId: text(c?.homeInstanceId, 100, "home"), projectIds: projectIds(c?.projectIds) };
  if (c?.projectRefs !== undefined) {
    const refs = projectRefs(c.projectRefs);
    // cutex requires both to name the same home projects; refs of other hosts are cutex's to accept (cross-host scope).
    const home = refs.filter((r) => r.instanceId === config.homeInstanceId).map((r) => r.projectId);
    if (home.length !== config.projectIds.length || home.some((p) => !config.projectIds.includes(p))) throw new Error("invalid project set");
    config.projectRefs = refs;
  }
  return { actionId: text(input?.actionId, 128, "action id"), config,
    ...(input.permissionMode === undefined ? {} : { permissionMode: permissionMode(input.permissionMode) }),
    ...(input.approvalRules === undefined ? {} : { approvalRules: approvalRules(input.approvalRules) }),
    ...(input.projectCreation === undefined ? {} : { projectCreation: creationPolicyInput(input.projectCreation) }) };
}
function approvalRules(value: unknown): Partial<Record<PaDefaultRuleKind, boolean>> {
  if (!obj(value)) throw new Error("invalid approval rules");
  const entries = Object.entries(value);
  if (entries.some(([k, v]) => !(PA_DEFAULT_RULE_KINDS as readonly string[]).includes(k) || typeof v !== "boolean")) throw new Error("invalid approval rules");
  return Object.fromEntries(entries) as Partial<Record<PaDefaultRuleKind, boolean>>;
}
function readApprovalRulesOptions(v: unknown): PaApprovalRulesOptions {
  if (!obj(v) || !obj(v.defaults) || !obj(v.expiry) || typeof v.expiry.mode !== "string") bad("approval rules");
  const raw = v.defaults as Record<string, unknown>;
  // Kinds this build does not know are left out; a known kind the host did not name starts off.
  const defaults = Object.fromEntries(PA_DEFAULT_RULE_KINDS.map((k) => [k, raw[k] === true])) as Record<PaDefaultRuleKind, boolean>;
  return { defaults, expiry: { mode: v.expiry.mode }, onlyCurrentProject: v.onlyCurrentProject === true, includeHighRiskVariants: v.includeHighRiskVariants === true };
}
function permissionMode(value: unknown): PaPermissionMode {
  if (value !== "auto" && value !== "fullAccess") throw new Error("invalid permission mode");
  return value;
}
function runtimePolicy(value: PaRuntimePolicy): PaRuntimePolicy {
  if (!value || value.version !== 1 || typeof value.checkInFullAccess !== "boolean") throw new Error("invalid runtime policy");
  return { version: 1, initialPermissionMode: permissionMode(value.initialPermissionMode),
    checkInFullAccess: value.checkInFullAccess, authorizedWriteProjects: projectRefs(value.authorizedWriteProjects) };
}
export function paChange(change: PaChange): PaChange {
  switch (change?.kind) {
    case "runtime":
      return { kind: "runtime", policy: runtimePolicy(change.policy) };
    case "settings":
      return { kind: "settings", name: text(change.name, PA_NAME_MAX * 4, "name"), projectIds: projectIds(change.projectIds) };
    case "scopedSettings":
      return { kind: "scopedSettings", name: text(change.name, PA_NAME_MAX * 4, "name"), projectRefs: projectRefs(change.projectRefs) };
    case "grants":
      return { kind: "grants", grants: grants(change.grants) };
    case "name":
      return { kind: "name", name: text(change.name, PA_NAME_MAX * 4, "name") };
    case "projectCreation":
      return { kind: "projectCreation", policy: creationPolicyInput(change.policy) };
    case "projectRoles":
      if (typeof change.autoConfirm !== "boolean") throw new Error("invalid change");
      return { kind: "projectRoles", autoConfirm: change.autoConfirm };
    case "enabled":
      if (typeof change.enabled !== "boolean") throw new Error("invalid change");
      return { kind: "enabled", enabled: change.enabled };
    case "profileAccess":
      if (!obj(change.policy) || Object.keys(change.policy).some((k) => k !== "profileIds")) throw new Error("invalid change");
      return { kind: "profileAccess", policy: { profileIds: profileIdList(change.policy.profileIds, PA_PROFILE_ACCESS_MAX) } };
    case "profileAccessAll":
      return { kind: "profileAccessAll", excludedProfileIds: profileIdList(change.excludedProfileIds, PA_PROFILE_EXCLUDED_MAX) };
    case "parity": {
      const settings = readParity(change.parity);
      if (!settings || Object.keys(change.parity).length !== PA_PARITY_KEYS.length) throw new Error("invalid parity");
      return { kind: "parity", parity: settings };
    }
    case "chatBubble": {
      const b = change.chatBubble;
      if (b === null) return { kind: "chatBubble", chatBubble: null };
      if (!b || typeof b.id !== "string" || !b.id || b.id.length > 64 || typeof b.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(b.sha256)) throw new Error("invalid change");
      return { kind: "chatBubble", chatBubble: { id: b.id, sha256: b.sha256 } };
    }
    default:
      throw new Error("invalid change");
  }
}
/** cutex's limits: an explicit list holds at most 32 accounts, the exclusions at most 512; IDs are 1–256 bytes. */
export const PA_PROFILE_ACCESS_MAX = 32;
export const PA_PROFILE_EXCLUDED_MAX = 512;
function profileIdList(v: unknown, max: number): string[] {
  if (!Array.isArray(v) || v.length > max) throw new Error("invalid change");
  const ids = v.map((id) => text(id, 256, "account id"));
  if (new Set(ids).size !== ids.length) throw new Error("invalid change");
  return ids;
}
export function paUpdateBody(input: PaUpdateInput): PaUpdateInput {
  return { actionId: text(input?.actionId, 128, "action id"), expectedRevision: revision(input?.expectedRevision), change: paChange(input?.change) };
}
export function paConfirmBody(input: PaConfirmInput): PaConfirmInput {
  return { actionId: text(input?.actionId, 128, "action id"), expectedRevision: revision(input?.expectedRevision), expectedAssistantRevision: revision(input?.expectedAssistantRevision), director: seat(input?.director) };
}
export function paLifecycleBody(input: PaLifecycleInput): PaLifecycleInput {
  return { actionId: text(input?.actionId, 128, "action id"), expectedRevision: revision(input?.expectedRevision) };
}
export function paCancelBody(input: PaCancelInput): PaCancelInput {
  return { actionId: text(input?.actionId, 128, "action id"), expectedRevision: revision(input?.expectedRevision) };
}
export function paAgendaQuery(q: PaAgendaQuery = {}): Record<string, string | number | undefined> {
  if (q.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(q.date)) throw new Error("invalid date");
  return {
    date: q.date,
    displayTimezone: q.displayTimezone === undefined ? undefined : text(q.displayTimezone, 128, "display timezone"),
    cursor: seqCursor(q.cursor),
    reminderCursor: textCursor(q.reminderCursor, 160),
    scheduleCursor: textCursor(q.scheduleCursor, 100),
    projectCursor: textCursor(q.projectCursor, 160),
    dueCursor: textCursor(q.dueCursor, 160),
    calendarCursor: textCursor(q.calendarCursor, 160),
    limit: limit(q.limit),
  };
}
export function paSeqQuery(q: { cursor?: number | null; limit?: number } = {}): Record<string, string | number | undefined> {
  return { cursor: seqCursor(q.cursor), limit: limit(q.limit) };
}
/** One assistant's requests; `state` only goes to hosts with owner views (r295 ignores it). */
export function paRequestsQuery(q: PaRequestsQuery = {}): Record<string, string | number | undefined> {
  const s = state(q.state);
  return { cursor: seqCursor(q.cursor), limit: limit(q.limit), ...(s ? { state: s } : {}) };
}
export function paOwnerRequestsQuery(q: PaOwnerRequestsQuery): Record<string, string | number | undefined> {
  const project = q?.project ? projectRef(q.project) : undefined;
  const director = q?.directorSessionId !== undefined ? paId(q.directorSessionId) : undefined;
  if (q?.directorEpoch !== undefined && (director === undefined || !Number.isSafeInteger(q.directorEpoch) || q.directorEpoch < 0)) throw new Error("invalid director seat");
  if (!project && !director) throw new Error("invalid request scope");
  return {
    instanceId: project?.instanceId,
    projectId: project?.projectId,
    directorSessionId: director,
    directorEpoch: q.directorEpoch,
    state: state(q.state),
    cursor: seqCursor(q.cursor),
    limit: limit(q.limit),
  };
}
export function paNotesQuery(q: PaNotesQuery = {}): Record<string, string | number | undefined> {
  if (q.q !== undefined && (typeof q.q !== "string" || new TextEncoder().encode(q.q).length > PA_NOTE_QUERY_MAX)) throw new Error("invalid note query");
  return { q: q.q || undefined, cursor: textCursor(q.cursor, 400), limit: limit(q.limit) };
}
export function paTemplatesQuery(q: { cursor?: string | null; limit?: number } = {}): Record<string, string | number | undefined> {
  return { cursor: textCursor(q.cursor, 200), limit: limit(q.limit) };
}
export function paRunsQuery(q: { cursor?: string | null; limit?: number } = {}): Record<string, string | number | undefined> {
  if (q.cursor != null && q.cursor !== "" && !/^\d{1,19}$/.test(q.cursor)) throw new Error("invalid cursor");
  return { cursor: q.cursor || undefined, limit: limit(q.limit) };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export function paRule(value: unknown): PaRule {
  const r = value as Record<string, unknown> | null;
  switch (r?.kind) {
    case "daily":
      if (typeof r.time !== "string" || !TIME.test(r.time)) throw new Error("invalid rule");
      return { kind: "daily", time: r.time };
    case "weekly":
      if (typeof r.time !== "string" || !TIME.test(r.time) || typeof r.weekday !== "number" || !Number.isInteger(r.weekday) || r.weekday < 1 || r.weekday > 7) throw new Error("invalid rule");
      return { kind: "weekly", weekday: r.weekday, time: r.time };
    case "interval":
      if (typeof r.hours !== "number" || !Number.isInteger(r.hours) || r.hours < 1 || r.hours > 24 * 366) throw new Error("invalid rule");
      return { kind: "interval", hours: r.hours };
    default:
      throw new Error("invalid rule");
  }
}
export function paTemplateBody(input: PaTemplateConfirmInput, update: boolean): PaTemplateConfirmInput {
  if (!PA_TASKS.includes(input?.task)) throw new Error("invalid task");
  const s = seat(input?.confirmedSeat);
  if (!s.sessionId) throw new Error("invalid director seat");
  const body: PaTemplateConfirmInput = {
    actionId: text(input?.actionId, 128, "action id"),
    expectedAssistantRevision: revision(input?.expectedAssistantRevision),
    projectRef: projectRef(input?.projectRef),
    confirmedSeat: { sessionId: s.sessionId, epoch: s.epoch },
    task: input.task,
    rule: paRule(input?.rule),
  };
  // cutex: a new template has no revision; a re-confirmation names the template's current one.
  if (update) return { ...body, expectedRevision: revision(input?.expectedRevision) };
  if (input?.expectedRevision !== undefined) throw new Error("invalid revision");
  return body;
}
export function paTemplateStopBody(input: PaTemplateStopInput): PaTemplateStopInput {
  return { actionId: text(input?.actionId, 128, "action id"), expectedRevision: revision(input?.expectedRevision) };
}

/** UTF-8 bytes of a text (cutex's limits count bytes). */
export const utf8Bytes = (value: string) => new TextEncoder().encode(value).length;
/** Cuts a text to at most `max` UTF-8 bytes (whole characters). */
export function cutBytes(text: string, max: number): string {
  if (utf8Bytes(text) <= max) return text;
  let out = "";
  for (const ch of text) {
    if (utf8Bytes(out + ch) > max) break;
    out += ch;
  }
  return out;
}
const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const instant = (value: unknown): number => (typeof value === "string" && RFC3339.test(value) ? Date.parse(value) : NaN);
/** Why a snapshot is refused (`code` + the event's index when one event is at fault); null when it fits. */
export interface PaCalendarProblem {
  code: "source" | "observedAt" | "tooMany" | "eventId" | "eventTitle" | "eventTime" | "duplicateId" | "tooLarge" | "shape";
  index?: number;
}
function bounded(value: unknown, max: number): value is string {
  return typeof value === "string" && !!value.trim() && utf8Bytes(value) <= max;
}
/** The snapshot as cutex checks it (texts, counts, times, unique ids). */
export function paCalendarProblem(snapshot: unknown): PaCalendarProblem | null {
  const s = snapshot as Partial<PaCalendarSnapshot> | null;
  if (!s || typeof s !== "object" || !Array.isArray(s.events)) return { code: "shape" };
  if (!bounded(s.source, PA_CALENDAR_LIMITS.source)) return { code: "source" };
  if (!Number.isFinite(instant(s.observedAt))) return { code: "observedAt" };
  if (s.events.length > PA_CALENDAR_EVENTS_MAX) return { code: "tooMany" };
  const ids = new Set<string>();
  for (let index = 0; index < s.events.length; index++) {
    const e = s.events[index] as Partial<PaCalendarEvent> | null;
    if (!e || typeof e !== "object") return { code: "shape", index };
    if (!bounded(e.id, PA_CALENDAR_LIMITS.id)) return { code: "eventId", index };
    if (!bounded(e.title, PA_CALENDAR_LIMITS.title)) return { code: "eventTitle", index };
    const start = instant(e.startsAt);
    const end = instant(e.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return { code: "eventTime", index };
    if (ids.has(e.id)) return { code: "duplicateId", index };
    ids.add(e.id);
  }
  return null;
}
/** The import body as sent: checked fields only, and within cutex's body limit. */
export function paCalendarBody(input: PaCalendarImport): PaCalendarImport {
  const problem = paCalendarProblem(input?.snapshot);
  if (problem) throw new Error(`invalid calendar (${problem.code}${problem.index !== undefined ? ` #${problem.index + 1}` : ""})`);
  const s = input.snapshot;
  const body: PaCalendarImport = {
    actionId: text(input?.actionId, 128, "action id"),
    expectedRevision: revision(input?.expectedRevision),
    snapshot: { source: s.source, observedAt: s.observedAt, events: s.events.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt })) },
  };
  if (utf8Bytes(JSON.stringify(body)) > PA_CALENDAR_BODY_MAX) throw new Error("invalid calendar (tooLarge)");
  return body;
}
export function paNoteDeleteBody(input: PaNoteDelete): PaNoteDelete {
  return { actionId: text(input?.actionId, 128, "action id"), key: text(input?.key, 160, "memory key"), expectedRevision: revision(input?.expectedRevision) };
}
export function readPaNoteDeleted(v: unknown): PaNoteDeleted {
  if (!obj(v) || typeof v.key !== "string") bad("note delete");
  return { key: v.key, revision: Number(v.revision ?? 0), deleted: v.deleted === true };
}
export function paCalendarClearBody(input: PaCalendarClear): PaCalendarClear {
  return { actionId: text(input?.actionId, 128, "action id"), expectedRevision: revision(input?.expectedRevision) };
}

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function bad(what: string): never {
  throw new Error(`unexpected personal assistant reply (${what})`);
}
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const readRef = (v: unknown): PaProjectRef | null => (obj(v) && typeof v.instanceId === "string" && typeof v.projectId === "string" ? { instanceId: v.instanceId, projectId: v.projectId } : null);
const readSeat = (v: unknown): PaSeat | null => (obj(v) ? { sessionId: str(v.sessionId), epoch: typeof v.epoch === "number" ? v.epoch : 0 } : null);
/** chat-bubbles-v1 `config.chatBubble`: kept when well-formed (null = default); absent otherwise. */
function readChatBubble(v: unknown): { chatBubble?: { id: string; sha256: string } | null } {
  if (v === null) return { chatBubble: null };
  return obj(v) && typeof v.id === "string" && typeof v.sha256 === "string" && /^[0-9a-f]{64}$/.test(v.sha256) ? { chatBubble: { id: v.id, sha256: v.sha256 } } : {};
}
function readParity(v: unknown): PaParity | undefined {
  if (!obj(v) || PA_PARITY_KEYS.some((key) => !Object.hasOwn(v, key) || typeof v[key] !== "boolean")) return undefined;
  return Object.fromEntries(PA_PARITY_KEYS.map((key) => [key, v[key]])) as PaParity;
}
function readAssistant(v: unknown): PaAssistant {
  if (!obj(v) || typeof v.id !== "string" || typeof v.revision !== "number" || !obj(v.config) || !obj(v.grants) || typeof v.enabled !== "boolean") bad("assistant");
  const c = v.config as Record<string, unknown>;
  const g = v.grants as Record<string, unknown>;
  const parity = readParity(v.parity);
  const refs = Array.isArray(c.projectRefs) ? c.projectRefs.map(readRef).filter((r): r is PaProjectRef => !!r) : null;
  return {
    id: v.id,
    revision: v.revision,
    config: { name: String(c.name ?? ""), profile: String(c.profile ?? ""), homeInstanceId: String(c.homeInstanceId ?? ""), projectIds: Array.isArray(c.projectIds) ? c.projectIds.map(String) : [], ...(refs ? { projectRefs: refs } : {}), ...readChatBubble(c.chatBubble) },
    grants: { tier: (PA_TIERS.includes(g.tier as PaTier) ? g.tier : "coordinator") as PaTier, operations: Array.isArray(g.operations) ? (g.operations.filter((op) => PA_OPERATIONS.includes(op as PaOperation)) as PaOperation[]) : [], fullOwner: g.fullOwner === true },
    coordinationProjectId: String(v.coordinationProjectId ?? ""),
    sessionId: typeof v.sessionId === "string" ? v.sessionId : null,
    enabled: v.enabled,
    ...(v.lifecycle === undefined ? {} : { lifecycle: readLifecycle(v.lifecycle) }),
    ...(v.nameSync === undefined ? {} : { nameSync: readNameSync(v.nameSync) }),
    ...(obj(v.projectCreation) ? { projectCreation: readCreationPolicy(v.projectCreation) } : {}),
    ...(v.autoConfirmProjectRoleChanges === true ? { autoConfirmProjectRoleChanges: true } : {}),
    ...readProfileAccess(v),
    ...(parity ? { parity } : {}),
  };
}
/** `profileAccess.profiles` (ID → opaque binding) is an explicit list; otherwise `profileAccessExcluded` (omitted = none). */
function readProfileAccess(v: Record<string, unknown>): { profileAccess?: PaProfileAccess } {
  const explicit = v.profileAccess;
  if (obj(explicit) && obj(explicit.profiles)) return { profileAccess: { mode: "selected", profileIds: Object.keys(explicit.profiles) } };
  const excluded = Array.isArray(v.profileAccessExcluded) ? v.profileAccessExcluded.filter((id): id is string => typeof id === "string") : [];
  return excluded.length ? { profileAccess: { mode: "all", excludedProfileIds: excluded } } : {};
}
const LIFECYCLES: readonly PaLifecycle[] = ["active", "archiving", "archived", "restoring"];
function readLifecycle(v: unknown): PaLifecycle {
  return LIFECYCLES.includes(v as PaLifecycle) ? (v as PaLifecycle) : bad("lifecycle");
}
function readNameSync(v: unknown): PaNameSync | null {
  if (v == null) return null;
  if (!obj(v) || (v.state !== "pending" && v.state !== "conflict")) bad("name sync");
  const d = obj(v.details) ? v.details : {};
  const holders = Array.isArray(d.holders) ? d.holders.flatMap((h) => (obj(h) && typeof h.name === "string" ? [{ cutexSessionId: str(h.cutexSessionId) ?? str(h.sessionId) ?? "", name: h.name }] : [])) : [];
  return { state: v.state, code: str(v.code), message: str(v.message), holders };
}
export function readPaLifecycleReceipt(v: unknown): PaLifecycleReceipt {
  if (!obj(v) || typeof v.assistantId !== "string" || typeof v.actionId !== "string" || (v.state !== "archived" && v.state !== "active") || typeof v.revision !== "number") bad("lifecycle receipt");
  const reason = v.defaultInvalidationReason;
  if (!(reason == null || reason === "assistantArchived")) bad("lifecycle receipt");
  return { assistantId: v.assistantId, sessionId: str(v.sessionId), actionId: v.actionId, state: v.state, revision: v.revision, defaultInvalidationReason: reason ?? null };
}
function readCapabilityDetails(v: unknown): PaCapabilityDetails | null {
  if (v == null) return null;
  if (!obj(v)) bad("capability details");
  return Object.fromEntries(Object.entries(v).map(([key, d]) => {
    if (!obj(d) || typeof d.configured !== "boolean" || typeof d.effective !== "boolean" || typeof d.unsupported !== "boolean" || !(d.reason === null || typeof d.reason === "string")) bad("capability detail");
    if (d.effective && (!d.configured || d.unsupported || d.reason !== null)) bad("effective capability");
    return [key, { configured: d.configured, effective: d.effective, unsupported: d.unsupported, reason: d.reason }];
  }));
}
function readRuntime(v: unknown): PaRuntime | null {
  if (v == null) return null;
  if (!obj(v) || !["agent", "legacyRestricted"].includes(String(v.behavior)) ||
      ![null, "auto", "fullAccess", "custom"].includes(v.permissionMode as string | null)) bad("runtime");
  const policy = v.policy == null ? null : runtimePolicy(v.policy as PaRuntimePolicy);
  if ((v.behavior === "agent") !== (policy !== null)) bad("runtime policy");
  return { behavior: v.behavior as PaRuntime["behavior"], permissionMode: v.permissionMode as PaRuntime["permissionMode"], policy, workspace: str(v.workspace) };
}
export function readPaCreateOptions(v: unknown): PaCreateOptions {
  if (!obj(v) || typeof v.homeInstanceId !== "string" || !Array.isArray(v.profiles) || !obj(v.capabilities) || typeof v.observedAt !== "string") bad("create options");
  const profiles = v.profiles.map((p): PaProfileReadiness => {
    if (!obj(p) || typeof p.id !== "string" || typeof p.name !== "string" || typeof p.runtime !== "string" || typeof p.eligible !== "boolean" || !(p.reason === null || typeof p.reason === "string") || !(p.runtimePin === null || typeof p.runtimePin === "string")) bad("profile readiness");
    if (p.eligible && p.reason !== null) bad("eligible profile");
    return { id: p.id, name: p.name, runtime: p.runtime, eligible: p.eligible, reason: p.reason, runtimePin: p.runtimePin };
  });
  return { homeInstanceId: v.homeInstanceId, profiles, capabilities: v.capabilities as PaCapabilities, observedAt: v.observedAt, hostTimezone: str(v.hostTimezone),
    ...(v.permissionModes === undefined ? {} : { permissionModes: Array.isArray(v.permissionModes) ? v.permissionModes.map(permissionMode) : bad("permission modes") }),
    ...(v.defaultPermissionMode === undefined ? {} : { defaultPermissionMode: permissionMode(v.defaultPermissionMode) }),
    ...(v.approvalRules === undefined || v.approvalRules === null ? {} : { approvalRules: readApprovalRulesOptions(v.approvalRules) }),
    ...(typeof v.defaultProjectRole === "string" ? { defaultProjectRole: v.defaultProjectRole } : {}) };
}
function readAgendaSources(v: unknown): PaAgendaSources | null {
  if (v == null) return null;
  if (!obj(v)) bad("agenda sources");
  return Object.fromEntries(Object.entries(v).map(([key, source]) => {
    if (!obj(source) || typeof source.instanceId !== "string" || typeof source.status !== "string") bad("agenda source");
    return [key, { instanceId: source.instanceId, timezone: str(source.timezone), observedAt: str(source.observedAt), status: source.status, reason: str(source.reason) }];
  }));
}
export function readPaList(v: unknown): PaList {
  if (!obj(v) || !Array.isArray(v.items)) bad("list");
  const items = v.items.map(readAssistant);
  // compatible rows are the assistant's fields plus availability / activeProfile.
  const rows = v.items as Record<string, unknown>[];
  const status = rows.some((r) => typeof r.availability === "string")
    ? Object.fromEntries(items.map((a, i) => [a.id, { availability: str(rows[i]!.availability) ?? "provisioning", availabilityReason: str(rows[i]!.availabilityReason), activeProfile: str(rows[i]!.activeProfile), ...(rows[i]!.runtime === undefined ? {} : { runtime: readRuntime(rows[i]!.runtime) }), ...(rows[i]!.capabilityDetails === undefined ? {} : { capabilityDetails: readCapabilityDetails(rows[i]!.capabilityDetails) }) }]))
    : null;
  return { homeInstanceId: String(v.homeInstanceId ?? ""), items, status, nextCursor: typeof v.nextCursor === "string" ? v.nextCursor : null };
}
export function readPaView(v: unknown): PaView {
  if (!obj(v)) bad("view");
  return {
    ...(v.runtime === undefined ? {} : { runtime: readRuntime(v.runtime) }),
    assistant: readAssistant(v.assistant),
    overlaps: Array.isArray(v.overlaps) ? v.overlaps.filter(obj).map((o) => ({ assistantId: String(o.assistantId), name: String(o.name ?? ""), projectId: String(o.projectId) })) : [],
    moreOverlaps: v.moreOverlaps === true,
    availability: typeof v.availability === "string" ? v.availability : "provisioning",
    availabilityReason: str(v.availabilityReason),
    activeProfile: typeof v.activeProfile === "string" ? v.activeProfile : null,
    capabilities: obj(v.capabilities) ? (v.capabilities as PaCapabilities) : {},
    capabilityDetails: readCapabilityDetails(v.capabilityDetails),
    ...(v.approvalRules === undefined ? {} : { approvalRules: readCreatedRules(v.approvalRules) }),
  };
}
/** r303 create reply `approvalRules`: kept only when well formed (else null: the caller reads the rules again). */
function readCreatedRules(v: unknown): PaView["approvalRules"] {
  if (!obj(v) || typeof v.revision !== "number" || !Array.isArray(v.rules)) return null;
  if (!v.rules.every((r) => obj(r) && typeof r.ruleId === "string" && typeof r.revision === "number" && Array.isArray(r.kinds))) return null;
  return { revision: v.revision, rules: v.rules as ApprovalRule[] };
}
function readOccurrence(v: unknown): PaOccurrence | null {
  if (!obj(v) || typeof v.scheduleId !== "string") return null;
  return { scheduleId: v.scheduleId, templateRevision: Number(v.templateRevision ?? 0), scheduledAt: String(v.scheduledAt ?? ""), occurrenceKey: String(v.occurrenceKey ?? "") };
}
function readRequest(v: unknown): PaRequest {
  if (!obj(v) || typeof v.id !== "string" || typeof v.revision !== "number" || typeof v.state !== "string") bad("request");
  const d = obj(v.director) ? v.director : {};
  return {
    id: v.id,
    assistantId: String(v.assistantId ?? ""),
    projectId: String(v.projectId ?? ""),
    outcome: String(v.outcome ?? ""),
    constraints: String(v.constraints ?? ""),
    sourceRef: String(v.sourceRef ?? ""),
    director: { sessionId: typeof d.sessionId === "string" ? d.sessionId : null, epoch: typeof d.epoch === "number" ? d.epoch : 0 },
    assistantRevision: typeof v.assistantRevision === "number" ? v.assistantRevision : 0,
    state: v.state,
    revision: v.revision,
    updatedAt: String(v.updatedAt ?? ""),
    detail: typeof v.detail === "string" ? v.detail : null,
    ...(v.projectRef !== undefined ? { projectRef: readRef(v.projectRef) } : {}),
    ...(v.dueAt !== undefined ? { dueAt: str(v.dueAt) } : {}),
    ...(v.occurrence !== undefined ? { occurrence: readOccurrence(v.occurrence) } : {}),
    // r303; an unknown value is left out (the card then infers it, modules/personal-assistants/requestTool).
    ...(typeof v.confirmedBy === "string" && CONFIRMED_BY.has(v.confirmedBy) ? { confirmedBy: v.confirmedBy as PaConfirmedBy } : {}),
    ...(typeof v.confirmedAt === "string" ? { confirmedAt: v.confirmedAt } : {}),
    // r303 passive markers; only `true` counts.
    ...(typeof v.staleSince === "string" && v.staleSince ? { staleSince: v.staleSince } : {}),
    ...(v.reportOverdue === true ? { reportOverdue: true as const } : {}),
    ...(v.notPickedUp === true ? { notPickedUp: true as const } : {}),
    ...readResults(v),
  };
}
const optText = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const seatOf = (v: unknown): PaSeat | undefined => (obj(v) ? { sessionId: typeof v.sessionId === "string" ? v.sessionId : null, epoch: typeof v.epoch === "number" ? v.epoch : 0 } : undefined);
/** r303 results; a malformed part is left out (nothing inferred). */
function readResults(v: Record<string, unknown>): Partial<PaRequest> {
  const out: Partial<PaRequest> = {};
  const put = <K extends keyof PaRequest>(k: K, x: PaRequest[K] | undefined) => {
    if (x !== undefined) out[k] = x;
  };
  put("acceptanceCriteria", optText(v.acceptanceCriteria));
  put("evidenceToReturn", optText(v.evidenceToReturn));
  if (typeof v.reportOutcome === "string" && REPORT_OUTCOMES.has(v.reportOutcome)) out.reportOutcome = v.reportOutcome as PaReportOutcome;
  put("reportedAt", optText(v.reportedAt));
  const ver = obj(v.verification) ? v.verification : null;
  if (ver && obj(ver.check) && typeof ver.check.method === "string" && typeof ver.check.outcome === "string") {
    const c = ver.check;
    out.verification = { check: { method: c.method as string, outcome: c.outcome as string, detail: String(c.detail ?? ""), sources: Array.isArray(c.sources) ? c.sources.filter((s): s is string => typeof s === "string") : [] }, checkedAt: String(ver.checkedAt ?? ""), checkedBy: String(ver.checkedBy ?? "") };
  }
  const stop = obj(v.stopRequested) ? v.stopRequested : null;
  if (stop && typeof stop.requestedAt === "string" && obj(stop.source) && typeof stop.source.origin === "string") {
    const recipient = seatOf(stop.recipient);
    out.stopRequested = { requestedAt: stop.requestedAt, source: { origin: stop.source.origin, actor: String(stop.source.actor ?? ""), actionId: String(stop.source.actionId ?? "") }, ...(recipient ? { recipient } : {}) };
  }
  const rc = obj(v.stopReceipt) ? v.stopReceipt : null;
  if (rc && typeof rc.outcome === "string") out.stopReceipt = { outcome: rc.outcome, detail: String(rc.detail ?? ""), acknowledgedAt: String(rc.acknowledgedAt ?? ""), acknowledgedBy: String(rc.acknowledgedBy ?? "") };
  put("waitingOn", optText(v.waitingOn));
  put("nextCheckAt", optText(v.nextCheckAt));
  return out;
}
const seqOrNull = (v: unknown) => (typeof v === "number" ? v : null);
export function readPaRequestPage(v: unknown): PaRequestPage {
  if (!obj(v) || !Array.isArray(v.items)) bad("requests");
  return { items: v.items.map(readRequest), nextCursor: seqOrNull(v.nextCursor) };
}
export function readPaRequestDetail(v: unknown): PaRequestDetail {
  if (!obj(v)) bad("request detail");
  const cur = obj(v.currentDirector) ? v.currentDirector : null;
  return {
    request: readRequest(v.request),
    currentDirector: cur ? { sessionId: typeof cur.sessionId === "string" ? cur.sessionId : null, epoch: typeof cur.epoch === "number" ? cur.epoch : 0 } : null,
    currentAssistantRevision: typeof v.currentAssistantRevision === "number" ? v.currentAssistantRevision : 0,
    projectIssue: typeof v.projectIssue === "string" ? v.projectIssue : null,
    needsReview: v.needsReview === true,
  };
}
export function readPaRequestReply(v: unknown): PaRequest {
  if (!obj(v)) bad("request reply");
  return readRequest(v.request);
}
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);
/** The status object (GET / PUT / DELETE / POST sync); a `url` field, should a host ever send one, is never kept. */
export function readPaCalendarSubscription(v: unknown): PaCalendarSubscription {
  if (!obj(v) || typeof v.revision !== "number" || typeof v.configured !== "boolean") bad("calendar subscription");
  const e = v.lastError;
  return {
    configured: v.configured, sourceName: str(v.sourceName)?.slice(0, PA_CALENDAR_SUBSCRIPTION_SOURCE_MAX) ?? null, host: str(v.host)?.slice(0, 253) ?? null, fingerprint: typeof v.fingerprint === "string" && /^[0-9a-f]{8}$/.test(v.fingerprint) ? v.fingerprint : null,
    syncPending: v.syncPending === true, revision: v.revision,
    lastAttemptAt: str(v.lastAttemptAt), lastSuccessAt: str(v.lastSuccessAt), nextSyncAt: str(v.nextSyncAt),
    lastError: obj(e) && str(e.category) ? { category: str(e.category)!.slice(0, 32), httpStatus: typeof e.httpStatus === "number" ? e.httpStatus : null } : null,
    eventCount: count(v.eventCount), skippedCount: count(v.skippedCount),
  };
}
export function paCalendarSubscriptionBody(input: PaCalendarSubscriptionSet): PaCalendarSubscriptionSet {
  const problem = paCalendarLinkProblem(input?.url);
  if (problem) throw new Error(`invalid calendar link (${problem})`);
  const sourceName = typeof input.sourceName === "string" ? input.sourceName.trim() : "";
  if (!sourceName || [...sourceName].length > PA_CALENDAR_SUBSCRIPTION_SOURCE_MAX) throw new Error("invalid calendar source name");
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error("invalid calendar subscription revision");
  return { url: paCalendarLink(input.url), sourceName, expectedRevision: input.expectedRevision };
}
export function paCalendarSubscriptionRemoveBody(input: PaCalendarSubscriptionRemove): PaCalendarSubscriptionRemove {
  if (!Number.isSafeInteger(input?.expectedRevision) || input.expectedRevision < 0) throw new Error("invalid calendar subscription revision");
  return { expectedRevision: input.expectedRevision };
}
function readCalendarInfo(v: Record<string, unknown>): PaCalendarInfo {
  return { revision: typeof v.revision === "number" ? v.revision : 0, status: str(v.status) ?? "disconnected", source: str(v.source), observedAt: str(v.observedAt) };
}
const readEvent = (e: Record<string, unknown>): PaCalendarEvent => ({ id: String(e.id ?? ""), title: String(e.title ?? ""), startsAt: String(e.startsAt ?? ""), endsAt: String(e.endsAt ?? "") });
export function readPaCalendar(v: unknown): PaCalendarInfo {
  if (!obj(v) || typeof v.revision !== "number") bad("calendar");
  return readCalendarInfo(v);
}
function readAgendaProject(v: Record<string, unknown>): PaAgendaProject | null {
  const ref = readRef(v.projectRef);
  if (!ref) return null;
  return { projectRef: ref, director: readSeat(v.director), lifecycle: str(v.lifecycle), issue: str(v.issue) };
}
export function readPaAgenda(v: unknown): PaAgenda {
  if (!obj(v) || typeof v.date !== "string" || !Array.isArray(v.items) || !Array.isArray(v.reminders) || !Array.isArray(v.schedules)) bad("agenda");
  const cal = obj(v.calendar) ? v.calendar : null;
  return {
    date: String(v.date ?? ""),
    timezone: String(v.timezone ?? "host"),
    displayTimezone: str(v.displayTimezone),
    hostTimezone: str(v.hostTimezone),
    observedAt: str(v.observedAt),
    sources: readAgendaSources(v.sources),
    items: Array.isArray(v.items) ? v.items.map(readRequest) : [],
    nextCursor: seqOrNull(v.nextCursor),
    reminders: Array.isArray(v.reminders) ? v.reminders.filter(obj).map((r) => ({ alarmId: String(r.alarmId), at: String(r.at ?? ""), message: String(r.message ?? ""), state: String(r.state ?? "") })) : [],
    nextReminderCursor: typeof v.nextReminderCursor === "string" ? v.nextReminderCursor : null,
    schedules: Array.isArray(v.schedules) ? (v.schedules.filter(obj) as PaSchedule[]) : [],
    nextScheduleCursor: typeof v.nextScheduleCursor === "string" ? v.nextScheduleCursor : null,
    projects: Array.isArray(v.projects) ? v.projects.filter(obj).map(readAgendaProject).filter((p): p is PaAgendaProject => !!p) : null,
    nextProjectCursor: str(v.nextProjectCursor),
    dueRequests: Array.isArray(v.dueRequests) ? v.dueRequests.map(readRequest) : null,
    nextDueCursor: str(v.nextDueCursor),
    calendar: cal ? { ...readCalendarInfo(cal), items: Array.isArray(cal.items) ? cal.items.filter(obj).map(readEvent) : [], nextCursor: str(cal.nextCursor) } : null,
  };
}
export function readPaAudit(v: unknown): PaAuditPage {
  if (!obj(v) || !Array.isArray(v.items)) bad("audit");
  return {
    items: v.items.filter(obj).map((r) => ({ seq: Number(r.seq), actor: String(r.actor ?? ""), actionId: String(r.actionId ?? ""), verb: String(r.verb ?? ""), at: String(r.at ?? ""), detail: r.detail ?? null })),
    nextCursor: seqOrNull(v.nextCursor),
  };
}
export function readPaNotes(v: unknown): PaNotePage {
  if (!obj(v) || !Array.isArray(v.items)) bad("notes");
  return {
    items: v.items.filter(obj).map((n) => ({ key: String(n.key ?? ""), revision: Number(n.revision ?? 0), content: String(n.content ?? ""), sourceRef: String(n.sourceRef ?? "") })),
    nextCursor: str(v.nextCursor),
  };
}
function readTemplateInfo(v: unknown): PaTemplateInfo | null {
  if (!obj(v)) return null;
  const ref = readRef(v.projectRef);
  if (!ref || typeof v.assistantId !== "string") return null;
  return {
    assistantId: v.assistantId,
    assistantRevision: Number(v.assistantRevision ?? 0),
    projectRef: ref,
    templateRevision: Number(v.templateRevision ?? 0),
    confirmedSeat: readSeat(v.confirmedSeat) ?? { sessionId: null, epoch: 0 },
    task: String(v.task ?? ""),
  };
}
function readRun(v: unknown): PaRun {
  if (!obj(v) || typeof v.id !== "string" || typeof v.outcome !== "string") bad("run");
  return {
    id: v.id,
    sequence: Number(v.sequence ?? 0),
    scheduleRevision: Number(v.scheduleRevision ?? 0),
    scheduledAt: String(v.scheduledAt ?? ""),
    startedAt: str(v.startedAt),
    finishedAt: str(v.finishedAt),
    outcome: v.outcome,
    attempts: Number(v.attempts ?? 0),
    lastError: str(v.lastError),
    requestId: str(v.requestId),
    coalescedUntil: str(v.coalescedUntil),
    slotLocal: str(v.slotLocal),
  };
}
function readTemplate(v: unknown): PaTemplate {
  if (!obj(v) || typeof v.id !== "string" || typeof v.revision !== "number" || typeof v.enabled !== "boolean") bad("template");
  let rule: PaRule | null;
  try {
    rule = paRule(v.rule);
  } catch {
    rule = null;
  }
  return {
    id: v.id,
    revision: v.revision,
    rule,
    enabled: v.enabled,
    nextRunAt: str(v.nextRunAt),
    createdAt: String(v.createdAt ?? ""),
    updatedAt: String(v.updatedAt ?? ""),
    deletedAt: str(v.deletedAt),
    lastRun: obj(v.lastRun) ? readRun(v.lastRun) : null,
    template: readTemplateInfo(v.assistantTemplate),
  };
}
export function readPaTemplates(v: unknown): PaTemplatePage {
  if (!obj(v) || !Array.isArray(v.items)) bad("templates");
  return { items: v.items.map(readTemplate), nextCursor: str(v.nextCursor) };
}
export function readPaTemplateReply(v: unknown): PaTemplate {
  if (!obj(v)) bad("template reply");
  return readTemplate(v.schedule);
}
export function readPaRuns(v: unknown): PaRunPage {
  if (!obj(v) || !Array.isArray(v.items)) bad("runs");
  return { items: v.items.map(readRun), nextCursor: str(v.nextCursor) };
}

// ---- r307 a personal assistant creates a project (personal-assistants-project-creation-v1; cutex 53ae294f, schema
// personal-assistant-project-creation.json sha256 6cba820c…). The assistant's `createProject` waits for the owner as a
// `personal_assistant_project_creation` approval card; the owner approves it as proposed or with their own selection
// (POST /v2/approvals/{id}/approve `projectCreation`), bound to the card's `requestSha256`. Validation is cutex's: here
// only the shape the schema states.
export const PA_PROJECT_CREATION_FEATURE = "personal-assistants-project-creation-v1";
/** Owner 2026-12-30: an assistant reads every local account's quota unless the owner unticks it (`profileAccessAll`). */
export const PA_PROFILE_ACCESS_ALL_FEATURE = "personal-assistants-profile-access-all-v1";
/** The older explicit account list (`profileAccess {policy:{profileIds}}`, at most PA_PROFILE_ACCESS_MAX): on such a host an
 *  assistant without a list reads no account. */
export const PA_PROFILE_ACCESS_FEATURE = "personal-assistants-profile-access-v1";
/** Host project workspace root (GET/PUT /v2/settings/project-workspace-root); also lets PA create carry projectCreation. */
export const PROJECT_WORKSPACE_ROOT_FEATURE = "project-workspace-root";
export const PA_PROJECT_CREATION_KIND = "personal_assistant_project_creation";
export const PA_PROJECT_ACTION_SCHEMA = "cutex.personal-assistant-project-action.v1";
/** The first task's limit (UTF-8 bytes; the schema's FirstTask). */
export const PA_FIRST_TASK_MAX_BYTES = 8192;
export interface PaDirectoryAnchor { path: string; identity: string }
export interface PaProjectCreationPolicy {
  autoConfirm: boolean;
  allowedWorkspaceRoots: PaDirectoryAnchor[];
  /** Omitted: `<CUTEX_HOME>/project-workspaces`. */
  defaultProjectRoot?: PaDirectoryAnchor;
}
export type PaWorkspaceChoice = { kind: "existing"; path: string } | { kind: "new"; directoryName: string };
export interface PaDirectorOptions { profile?: string; model?: string; reasoning?: string }
/** The schema's CreationPolicyInput: roots and the default root as paths (cutex anchors them); null = cutex's default. */
export interface PaProjectCreationPolicyInput {
  autoConfirm: boolean;
  allowedWorkspaceRoots: string[];
  defaultProjectRoot?: string | null;
}
function creationPolicyInput(v: unknown): PaProjectCreationPolicyInput {
  if (!obj(v) || Object.keys(v).some((k) => !["autoConfirm", "allowedWorkspaceRoots", "defaultProjectRoot"].includes(k))) throw new Error("invalid project creation policy");
  const roots = v.allowedWorkspaceRoots;
  if (typeof v.autoConfirm !== "boolean" || !Array.isArray(roots) || roots.some((r) => typeof r !== "string") || new Set(roots).size !== roots.length) throw new Error("invalid project creation policy");
  const root = v.defaultProjectRoot;
  if (root !== undefined && root !== null && typeof root !== "string") throw new Error("invalid project creation policy");
  return { autoConfirm: v.autoConfirm, allowedWorkspaceRoots: [...(roots as string[])], ...(root !== undefined ? { defaultProjectRoot: root } : {}) };
}
/** The owner's selection on approval: omitted fields keep the proposal. */
export interface PaProjectCreationSelection {
  expectedProposalDigest: string;
  projectName?: string;
  workspace?: PaWorkspaceChoice;
  director?: PaDirectorOptions;
  /** null (or ""): no first task (39092455; omitting keeps the proposal's). */
  firstTask?: string | null;
}
const anchor = (v: unknown): PaDirectoryAnchor | null => (obj(v) && typeof v.path === "string" && typeof v.identity === "string" ? { path: v.path, identity: v.identity } : null);
function readCreationPolicy(v: Record<string, unknown>): PaProjectCreationPolicy {
  const roots = Array.isArray(v.allowedWorkspaceRoots) ? v.allowedWorkspaceRoots.map(anchor).filter((a): a is PaDirectoryAnchor => !!a) : [];
  const root = anchor(v.defaultProjectRoot);
  return { autoConfirm: v.autoConfirm === true, allowedWorkspaceRoots: roots, ...(root ? { defaultProjectRoot: root } : {}) };
}
/** The selection as the schema's OwnerSelection allows it (throws otherwise); the approve body's `projectCreation`. */
export function paProjectCreationSelection(v: unknown): PaProjectCreationSelection {
  const fail = (what: string): never => { throw new Error(`bad project creation selection (${what})`); };
  if (!obj(v)) fail("object");
  const r = v as Record<string, unknown>;
  for (const key of Object.keys(r)) if (!["expectedProposalDigest", "projectName", "workspace", "director", "firstTask"].includes(key)) fail(key);
  if (typeof r.expectedProposalDigest !== "string" || !/^[0-9a-f]{64}$/.test(r.expectedProposalDigest)) fail("digest");
  const out: PaProjectCreationSelection = { expectedProposalDigest: r.expectedProposalDigest as string };
  // 39092455: null on these is allowed and keeps the proposal, as omitting does; it is not sent on.
  if (r.projectName !== undefined && r.projectName !== null) out.projectName = typeof r.projectName === "string" ? r.projectName : fail("projectName");
  if (r.workspace !== undefined && r.workspace !== null) {
    const w = obj(r.workspace) ? r.workspace : fail("workspace");
    if (w.kind === "existing" && typeof w.path === "string" && w.path && Object.keys(w).length === 2) out.workspace = { kind: "existing", path: w.path };
    else if (w.kind === "new" && typeof w.directoryName === "string" && w.directoryName && Object.keys(w).length === 2) out.workspace = { kind: "new", directoryName: w.directoryName };
    else fail("workspace");
  }
  if (r.director !== undefined && r.director !== null) {
    const d = obj(r.director) ? r.director : fail("director");
    const director: PaDirectorOptions = {};
    for (const [key, value] of Object.entries(d)) {
      if ((key !== "profile" && key !== "model" && key !== "reasoning") || typeof value !== "string") fail(`director.${key}`);
      director[key as keyof PaDirectorOptions] = value as string;
    }
    out.director = director;
  }
  if (r.firstTask === null) out.firstTask = null;
  else if (r.firstTask !== undefined) {
    // "" removes it as null does (39092455); otherwise the schema's FirstTask.
    if (typeof r.firstTask !== "string" || utf8Bytes(r.firstTask) > PA_FIRST_TASK_MAX_BYTES) fail("firstTask");
    out.firstTask = r.firstTask as string;
  }
  return out;
}

// ---- An assistant's own 定期任务 (owner 2026-12-02): schedules that wake the assistant itself (cutex
// personal_assistants/own_schedule.rs writes them on the owner's instruction; the owner can make them too). They are
// ordinary owner schedules (`recurring-schedules-v1`, schema export `schedules`: GET /v2/schedules?targetSessionId=,
// PUT|DELETE /v2/schedules/{id}, GET /v2/schedules/{id}/runs) targeting the assistant's session, without an
// `assistantTemplate` (those are the Director coordination templates above).
export const RECURRING_SCHEDULES_FEATURE = "recurring-schedules-v1";
/** cutex's limit on a schedule's message (UTF-8 bytes). */
export const SCHEDULE_MESSAGE_MAX_BYTES = 65408;
export interface PaOwnSchedule extends PaTemplate {
  targetSessionId: string;
  message: string;
}
export interface PaOwnSchedulePage {
  items: PaOwnSchedule[];
  nextCursor: string | null;
}
/** Changing one: the whole new state (cutex's UpdateArgs); `expectedRevision` = the revision shown. */
export interface PaOwnScheduleUpdate {
  actionId: string;
  expectedRevision: number;
  targetSessionId: string;
  message: string;
  rule: PaRule;
  enabled: boolean;
}
export interface PaOwnScheduleDelete {
  actionId: string;
  expectedRevision: number;
}
export function paOwnSchedulesQuery(sessionId: string, q: { cursor?: string | null; limit?: number } = {}): Record<string, string | number | undefined> {
  return { targetSessionId: text(sessionId, 256, "session id"), cursor: textCursor(q.cursor, 100), limit: limit(q.limit) };
}
export function paOwnScheduleUpdateBody(input: PaOwnScheduleUpdate): PaOwnScheduleUpdate {
  const message = text(input?.message, SCHEDULE_MESSAGE_MAX_BYTES, "message");
  if (!message.trim() || utf8Bytes(message) > SCHEDULE_MESSAGE_MAX_BYTES) throw new Error("invalid message");
  if (typeof input.enabled !== "boolean") throw new Error("invalid enabled");
  return { actionId: text(input.actionId, 128, "action id"), expectedRevision: revision(input.expectedRevision), targetSessionId: text(input.targetSessionId, 256, "session id"), message, rule: paRule(input.rule), enabled: input.enabled };
}
export function paOwnScheduleDeleteBody(input: PaOwnScheduleDelete): PaOwnScheduleDelete {
  return { actionId: text(input?.actionId, 128, "action id"), expectedRevision: revision(input?.expectedRevision) };
}
function readOwnSchedule(v: unknown): PaOwnSchedule {
  if (!obj(v) || typeof v.targetSessionId !== "string" || typeof v.message !== "string") bad("schedule");
  return { ...readTemplate(v), targetSessionId: v.targetSessionId, message: v.message };
}
/** A page of `GET /v2/schedules` for one session: only its own schedules (coordination templates are left out). */
export function readPaOwnSchedules(v: unknown): PaOwnSchedulePage {
  if (!obj(v) || !Array.isArray(v.data)) bad("schedules");
  return { items: v.data.filter((s) => !(obj(s) && obj(s.assistantTemplate))).map(readOwnSchedule), nextCursor: str(v.nextCursor) };
}
export function readPaOwnScheduleReply(v: unknown): PaOwnSchedule {
  if (!obj(v)) bad("schedule reply");
  return readOwnSchedule(v.schedule);
}
/** `GET /v2/schedules/{id}/runs`: `{ data, nextCursor }` (the PA template runs say `items`). */
export function readPaScheduleRuns(v: unknown): PaRunPage {
  if (!obj(v) || !Array.isArray(v.data)) bad("runs");
  return { items: v.data.map(readRun), nextCursor: str(v.nextCursor) };
}

// r318 a personal assistant's project role change (`pa_project_roles`): the owner's card is the generic approve / deny
// one, kind `personal_assistant_project_roles`, its details `{ operation, projectRef, intent }`. Desktop and phone read
// the operation the same way to say it in words; anything incomplete is null (the generic card shows).
export const PA_PROJECT_ROLES_KIND = "personal_assistant_project_roles";

/** One irreversible memo or schedule deletion, approved by the owner through the ordinary approvals endpoint. */
export const PA_PERMANENT_DELETE_KIND = "personal_assistant_permanent_delete";
export type PaPredecessor = "archive" | "member" | "operator";
export type PaProjectRolesOperation =
  | { kind: "replaceDirector"; directorSessionId: string; predecessor: PaPredecessor; successorName: string | null }
  | { kind: "grantOperator" | "revokeOperator"; operatorSessionId: string };
export interface PaProjectRolesCard {
  operation: PaProjectRolesOperation;
  projectRef: PaProjectRef;
}
const PREDECESSORS: readonly PaPredecessor[] = ["archive", "member", "operator"];
const nonEmpty = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
export function readProjectRolesCard(record: unknown): PaProjectRolesCard | null {
  if (!obj(record) || record.kind !== PA_PROJECT_ROLES_KIND || !obj(record.details)) return null;
  const d = record.details;
  const projectRef = readRef(d.projectRef);
  const op = obj(d.operation) ? d.operation : null;
  if (!projectRef || !projectRef.projectId || !op) return null;
  if (op.kind === "replaceDirector") {
    const director = nonEmpty(op.directorSessionId);
    if (!director || !PREDECESSORS.includes(op.predecessor as PaPredecessor)) return null;
    return { projectRef, operation: { kind: "replaceDirector", directorSessionId: director, predecessor: op.predecessor as PaPredecessor, successorName: nonEmpty(op.successorName) } };
  }
  if (op.kind === "grantOperator" || op.kind === "revokeOperator") {
    const operator = nonEmpty(op.operatorSessionId);
    return operator ? { projectRef, operation: { kind: op.kind, operatorSessionId: operator } } : null;
  }
  return null;
}

// ---------- a 定期任务 run that could not be submitted (owner notice `systemKind: assistantRecurringFailed`) ----------

/** `systemKind` of the notice cutex writes when a 定期任务 run could not be submitted. */
export const RECURRING_FAILED_KIND = "assistantRecurringFailed";

export type { RecurringHealth };

/** `recurringHealth` from the wire, or null (defensive: untyped JSON). */
export function asRecurringHealth(raw: unknown): RecurringHealth | null {
  const v = raw as Record<string, unknown> | null | undefined;
  if (!v || typeof v !== "object" || typeof v.event !== "string" || typeof v.sourceKey !== "string" || !v.sourceKey) return null;
  return {
    event: v.event,
    cause: typeof v.cause === "string" ? v.cause : "",
    sourceKey: v.sourceKey,
    sourceRevision: typeof v.sourceRevision === "number" && Number.isSafeInteger(v.sourceRevision) ? v.sourceRevision : null,
    runId: typeof v.runId === "string" && v.runId ? v.runId : null,
    at: typeof v.at === "string" && v.at ? v.at : null,
    session: typeof v.session === "string" && v.session ? v.session : null,
  };
}

/** The 定期任务 (template / schedule id) a `sourceKey` names; null when it is not a schedule. */
export function recurringScheduleId(sourceKey: string): string | null {
  const m = /^schedule:(.+)$/.exec(sourceKey);
  return m ? m[1]! : null;
}

/** A short form of a schedule id for when its name is not known (`schedule-297f18e3…` → `297f18e3`). */
export function shortScheduleId(id: string): string {
  return id.replace(/^schedule-/, "").slice(0, 8);
}

/** What a cause code means for the owner (one line each in the apps' catalogs); `other` = the general line. */
export type RecurringCause = "connecting" | "admission" | "targetAbsent" | "targetArchived" | "targetForeignHost" | "timedOut" | "denied" | "review" | "busy" | "ownerStartLocked" | "other";

const CAUSE_KINDS: Readonly<Record<string, RecurringCause>> = {
  targetAbsent: "targetAbsent", targetArchived: "targetArchived", targetForeignHost: "targetForeignHost",
  "io:TimedOut": "timedOut", "io:PermissionDenied": "denied",
  confirmation_stale: "review", director_changed: "review", project_outside_scope: "review",
  // 主人启动锁 (cutex runtime-owner-start-lock): the target is started only by the owner; not retried.
  ownerStartLocked: "ownerStartLocked",
};
const CAUSE_STAGES: Readonly<Record<string, RecurringCause>> = { runtimeOnline: "connecting", templateAdmission: "admission" };

/**
 * The owner-facing reason for a cause code `<stage>:<kind>` (cutex recurring_health::cause / cause_message): the kind
 * first (`targetArchived`, `io:TimedOut`, `director_changed`, …), then the stage (`runtimeOnline`, `templateAdmission`);
 * a busy session reads as busy. Anything else — including codes cutex adds later — is `other` (never an error).
 */
export function recurringCause(cause: string): RecurringCause {
  const at = cause.indexOf(":");
  const stage = at < 0 ? cause : cause.slice(0, at);
  const kind = at < 0 ? "" : cause.slice(at + 1);
  const known = CAUSE_KINDS[kind] ?? CAUSE_STAGES[stage];
  if (known) return known;
  return /busy/i.test(kind) ? "busy" : "other";
}

const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
/** A clause that starts with a CJK character and runs to 。 or the next ` / ` (or the line's end). */
const CJK_CLAUSE = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef].*?(?:。|(?= \/ )|$)/g;

/**
 * Older notices without structured fields wrote both languages as `中文 / English` (sometimes interleaved: `甲 / A. 乙。 /
 * B.`), line by line. Returns the current language's half, keeping the lines: Chinese keeps each line's Chinese clauses
 * (an English-only line, e.g. the run id, goes); English drops them. Text that is not in that form comes back unchanged.
 */
export function noticeTextFor(text: string, locale: string): string {
  if (!text.includes(" / ") || !CJK.test(text) || !/[A-Za-z]{3,}/.test(text)) return text;
  const zh = locale.toLowerCase().startsWith("zh");
  const lines = text.split("\n").map((line) => {
    if (zh) {
      const parts = line.match(CJK_CLAUSE)?.map((p) => p.trim()).filter(Boolean) ?? [];
      return parts.map((p) => (/[。！？]$/.test(p) ? p : `${p}。`)).join("");
    }
    return line.replace(CJK_CLAUSE, " ").split(" / ").map((p) => p.trim()).filter(Boolean).join(" ").replace(/\s{2,}/g, " ").trim();
  }).filter(Boolean);
  return lines.length ? lines.join("\n") : text;
}
