// Fixed phase-1 owner routes; no arbitrary daemon request reaches the renderer.
import { paId, type PaProjectRef, type PaReminder } from "./personalAssistants";
import { asOwnerPin, type OwnerPin } from "./ownerPins";
export const PA_SCOPE_RULES_FEATURE = "personal-assistants-scope-rules-v1";
export const PA_BRIEF_FEATURE = "personal-assistants-brief-v1";
export const PA_REMINDERS_WRITE_FEATURE = "personal-assistants-reminders-write-v1";
export const OWNER_PINS_CREATE_FEATURE = "owner-pins-create-v1";
export type PaRole = "observe" | "coordinate" | "confirmForYou";
export type PaScope = { kind: "all" } | { kind: "group"; groupId: string; name: string; members: PaProjectRef[] } | { kind: "host"; instanceId: string } | { kind: "project"; ref: PaProjectRef };
export interface PaScopeRule { id: string; scope: PaScope; role: PaRole; note?: string | null }
export interface PaProjectRole { ref: PaProjectRef; role: PaRole; ruleId: string | null }
export interface PaScopeRuleSet { revision: number; rules: PaScopeRule[]; effective: PaProjectRole[] }
/** A brief run due or being written: `queued` = handed to the assistant now (r299 review fix). */
export interface PaBriefPending { runId: string; scheduledAt: string; queued: boolean }
/** `pending` / `stale`: older hosts send neither (read as null / false). `stale`: an older queued run was superseded by a newer slot without being written (cleared by a write or a schedule reset). */
export interface PaBriefView { revision: number; times: string[]; timezone: string | null; latest: { at: string; text: string; sources: string[] } | null; pending: PaBriefPending | null; stale: boolean }
export interface PaScopeSaveInput { actionId: string; expectedRevision: number; rules: PaScopeRule[] }
export interface PaBriefScheduleInput { actionId: string; expectedRevision: number; times: string[]; timezone: string | null }
export interface PaReminderCreateInput { actionId: string; at: string; message: string }
export interface OwnerPinCreateInput { actionId: string; kind: "note"; title: string; detail: string | null; agentId: string | null }
const bad = (): never => { throw new Error("invalid Personal Assistant phase-1 contract"); };
const obj = (v: unknown): Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : bad();
const text = (v: unknown, max: number): string => typeof v === "string" && v.trim() && v.length <= max ? v : bad();
/** cutex bounds these in UTF-8 bytes (phase1.rs), not UTF-16 units: 6000 「中」 are 18000 bytes. */
const bytes = (v: unknown, max: number): string => { const s = text(v, max); return new TextEncoder().encode(s).length <= max ? s : bad(); };
const rev = (v: unknown): number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : bad();
const list = (v: unknown, max: number): unknown[] => Array.isArray(v) && v.length <= max ? v : bad();
const nullable = (v: unknown, max: number): string | null => v === null ? null : text(v, max);
const role = (v: unknown): PaRole => v === "observe" || v === "coordinate" || v === "confirmForYou" ? v : bad();
const ref = (v: unknown): PaProjectRef => { const r = obj(v); return { instanceId: text(r.instanceId, 100), projectId: text(r.projectId, 256) }; };
function scope(v: unknown): PaScope {
  const s = obj(v);
  switch (s.kind) {
    case "all": return { kind: "all" };
    case "host": return { kind: "host", instanceId: text(s.instanceId, 100) };
    case "project": return { kind: "project", ref: ref(s.ref) };
    case "group": return { kind: "group", groupId: text(s.groupId, 100), name: bytes(s.name, 256), members: list(s.members, 256).map(ref) };
    default: return bad();
  }
}
function rule(v: unknown): PaScopeRule {
  const r = obj(v);
  return { id: text(r.id, 100), scope: scope(r.scope), role: role(r.role), ...(r.note === undefined ? {} : { note: r.note === "" || r.note === null ? r.note : bytes(r.note, 4096) }) };
}
function rules(v: unknown): PaScopeRule[] {
  const r = list(v, 128).map(rule);
  if (new Set(r.map((r) => r.id)).size !== r.length) bad();
  return r;
}
const time = (v: unknown): string => typeof v === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : bad();
function zone(v: unknown): string | null {
  if (v === null) return null;
  const name = text(v, 128);
  try { new Intl.DateTimeFormat("en", { timeZone: name }); } catch { return bad(); }
  return name;
}
const date = (v: unknown): string => { const s = text(v, 80); return /T.*(?:Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s)) ? s : bad(); };
export function paScopeRulesBody(v: PaScopeSaveInput): PaScopeSaveInput { const r = obj(v); return { actionId: text(r.actionId, 160), expectedRevision: rev(r.expectedRevision), rules: rules(r.rules) }; }
export function readPaScopeRules(v: unknown): PaScopeRuleSet {
  const r = obj(v);
  return { revision: rev(r.revision), rules: rules(r.rules), effective: list(r.effective, 256).map((v) => { const p = obj(v); return { ref: ref(p.ref), role: role(p.role), ruleId: nullable(p.ruleId, 100) }; }) };
}
export function paBriefScheduleBody(v: PaBriefScheduleInput): PaBriefScheduleInput { const r = obj(v); return { actionId: text(r.actionId, 160), expectedRevision: rev(r.expectedRevision), times: list(r.times, 24).map(time), timezone: zone(r.timezone) }; }
export function readPaBrief(v: unknown): PaBriefView {
  const r = obj(v), latest = r.latest === null ? null : obj(r.latest);
  const pending = r.pending === undefined || r.pending === null ? null : obj(r.pending);
  const stale = r.stale === undefined ? false : typeof r.stale === "boolean" ? r.stale : bad();
  return {
    revision: rev(r.revision), times: list(r.times, 24).map(time), timezone: zone(r.timezone),
    latest: latest && { at: date(latest.at), text: text(latest.text, 16 * 1024), sources: list(latest.sources, 32).map((s) => text(s, 1024)) },
    pending: pending && { runId: text(pending.runId, 200), scheduledAt: date(pending.scheduledAt), queued: typeof pending.queued === "boolean" ? pending.queued : bad() },
    stale,
  };
}
export function paReminderCreateBody(v: PaReminderCreateInput): PaReminderCreateInput { const r = obj(v); return { actionId: text(r.actionId, 160), at: date(r.at), message: bytes(r.message, 16 * 1024) }; }
export function readPaReminder(v: unknown): PaReminder { const r = obj(v); return { alarmId: text(r.alarmId, 200), at: date(r.at), message: text(r.message, 16 * 1024), state: text(r.state, 32) }; }
export function ownerPinCreateBody(v: OwnerPinCreateInput): OwnerPinCreateInput {
  const r = obj(v); if (r.kind !== "note") bad();
  return { actionId: text(r.actionId, 160), kind: "note", title: text(r.title, 120), detail: r.detail === "" ? null : nullable(r.detail, 2000), agentId: r.agentId === null ? null : text(r.agentId, 200) };
}
export function readCreatedOwnerPin(v: unknown): OwnerPin { const pin = asOwnerPin(v); return pin && pin.author === "owner" && pin.kind === "note" ? pin : bad(); }
export const phase1AssistantPath = (id: string) => `/v2/personal-assistants/${encodeURIComponent(paId(id))}`;

// ---- 项目范围 (owner 2026-11-28, Alice v4): which projects the assistant manages, as rules plus per-project exceptions,
// so new projects that match are covered by themselves. The contract nextup-delivery-study fixed for cutex r301
// (2026-11-28); hosts announce it with PA_PROJECT_SCOPE_FEATURE (boolean `personalAssistantsProjectScopeV1`).
//   GET /v2/personal-assistants/{id}/project-scope -> PaProjectScope
//   PUT  same {actionId, expectedRevision, rules, include, exclude} -> PaProjectScope
//   GET /v2/personal-assistants/{id}/project-scope/effective?cursor=&limit= -> later pages of `effective`
//   GET/PUT /v2/personal-assistants/project-folders {actionId, expectedRevision, folders} -> PaProjectFolders
// The narrowest rule wins (folder > host > all; at one rank exclude wins); a project in `exclude` is out and one in
// `include` is in whatever the rules say (exclude first). `effective` is the host's result (sorted by ref, first 100;
// `nextCursor` when there are more). A folder rule names a folder of cutex's folder catalog by id (the owner's sidebar
// folders, written there by this app); `name` is for display only and members never come from a rule. A rule naming a
// folder the catalog lacks makes the scope not ready (`ready: false`, `unresolvedGroups`): cutex never widens silently.
// Tag rules are reserved and refused by v1; other hosts' projects are refused until cross-host scope exists.
export const PA_PROJECT_SCOPE_FEATURE = "personal-assistants-project-scope-v1";
export const PA_PROJECT_SCOPE_RULES_MAX = 128;
/** r301 host event after the folder catalog changed: `{revision}` (any assistant's folder rules may cover other projects). */
export const PA_FOLDERS_CHANGED_EVENT = "cutex/personalAssistant/projectFolders/changed";
export type PaProjectScopeTarget = { kind: "all" } | { kind: "host"; instanceId: string } | { kind: "group"; groupId: string; name?: string };
export type PaScopeEffect = "include" | "exclude";
export interface PaProjectScopeRule { id: string; scope: PaProjectScopeTarget; effect: PaScopeEffect }
export interface PaProjectScope {
  revision: number;
  rules: PaProjectScopeRule[];
  include: PaProjectRef[];
  exclude: PaProjectRef[];
  effective: PaProjectRef[];
  nextCursor: string | null;
  ready: boolean;
  reason: string | null;
  unresolvedGroups: string[];
  /** r301 cached read: the last committed scope while cutex recomputes it (`ready`/`reason` still mean folders). */
  scopeRefreshPending: boolean;
}
export interface PaProjectScopeSaveInput { actionId: string; expectedRevision: number; rules: PaProjectScopeRule[]; include: PaProjectRef[]; exclude: PaProjectRef[] }
export interface PaProjectFolder { id: string; name: string; members: PaProjectRef[] }
export interface PaProjectFolders { revision: number; folders: PaProjectFolder[] }
export interface PaProjectFoldersSaveInput { actionId: string; expectedRevision: number; folders: PaProjectFolder[] }
function scopeTarget(v: unknown): PaProjectScopeTarget {
  const s = obj(v);
  switch (s.kind) {
    case "all": return { kind: "all" };
    case "host": return { kind: "host", instanceId: text(s.instanceId, 100) };
    case "group": return s.name == null || s.name === "" ? { kind: "group", groupId: text(s.groupId, 100) } : { kind: "group", groupId: text(s.groupId, 100), name: text(s.name, 256) };
    default: return bad();
  }
}
function scopeRules(v: unknown): PaProjectScopeRule[] {
  const r = list(v, PA_PROJECT_SCOPE_RULES_MAX).map((x) => {
    const o = obj(x);
    const effect = o.effect == null ? "include" : o.effect === "include" || o.effect === "exclude" ? o.effect : bad();
    return { id: text(o.id, 100), scope: scopeTarget(o.scope), effect } as PaProjectScopeRule;
  });
  if (new Set(r.map((x) => x.id)).size !== r.length) bad();
  return r;
}
const refs = (v: unknown, max: number): PaProjectRef[] => {
  const r = list(v, max).map(ref);
  if (new Set(r.map((x) => `${x.instanceId}\n${x.projectId}`)).size !== r.length) bad();
  return r;
};
export function paProjectScopeBody(v: PaProjectScopeSaveInput): PaProjectScopeSaveInput {
  const r = obj(v);
  const include = refs(r.include, 256), exclude = refs(r.exclude, 256);
  if (include.some((a) => exclude.some((b) => a.instanceId === b.instanceId && a.projectId === b.projectId))) bad();
  return { actionId: text(r.actionId, 160), expectedRevision: rev(r.expectedRevision), rules: scopeRules(r.rules), include, exclude };
}
const optText = (v: unknown, max: number): string | null => (v == null ? null : text(v, max));
export function readPaProjectScope(v: unknown): PaProjectScope {
  const r = obj(v);
  const ready = r.ready === undefined ? true : typeof r.ready === "boolean" ? r.ready : bad();
  return {
    revision: rev(r.revision), rules: scopeRules(r.rules), include: refs(r.include, 256), exclude: refs(r.exclude, 256),
    effective: list(r.effective, 1000).map(ref), nextCursor: optText(r.nextCursor, 1000), ready, reason: optText(r.reason, 200),
    unresolvedGroups: r.unresolvedGroups == null ? [] : list(r.unresolvedGroups, PA_PROJECT_SCOPE_RULES_MAX).map((g) => text(g, 100)),
    scopeRefreshPending: r.scopeRefreshPending === true,
  };
}
/** A later page of `effective`: GET .../project-scope/effective?cursor=&limit= (limit ≤ 100). */
export interface PaProjectScopeEffectivePage { items: PaProjectRef[]; nextCursor: string | null; revision: number; ready: boolean; reason: string | null }
export const PA_EFFECTIVE_PAGE_MAX = 100;
export function paEffectiveQuery(cursor: string, limit = PA_EFFECTIVE_PAGE_MAX): Record<string, string> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > PA_EFFECTIVE_PAGE_MAX) bad();
  return { cursor: text(cursor, 1000), limit: String(limit) };
}
export function readPaProjectScopeEffective(v: unknown): PaProjectScopeEffectivePage {
  const r = obj(v);
  const ready = typeof r.ready === "boolean" ? r.ready : bad();
  return { items: list(r.items, PA_EFFECTIVE_PAGE_MAX).map(ref), nextCursor: optText(r.nextCursor, 1000), revision: rev(r.revision), ready, reason: optText(r.reason, 200) };
}
function folders(v: unknown): PaProjectFolder[] {
  const f = list(v, 256).map((x) => { const o = obj(x); return { id: text(o.id, 100), name: typeof o.name === "string" ? o.name.slice(0, 256) : o.name == null ? "" : bad(), members: refs(o.members, 1000) }; });
  if (new Set(f.map((x) => x.id)).size !== f.length) bad();
  return f;
}
export function readPaProjectFolders(v: unknown): PaProjectFolders { const r = obj(v); return { revision: rev(r.revision), folders: folders(r.folders) }; }
export function paProjectFoldersBody(v: PaProjectFoldersSaveInput): PaProjectFoldersSaveInput { const r = obj(v); return { actionId: text(r.actionId, 160), expectedRevision: rev(r.expectedRevision), folders: folders(r.folders) }; }

// ---- r302 项目操作 (read-only; nextup-delivery-study draft e5c1aaa4, not released): what the assistant did in projects
// under its project-admin grant. GET /v2/personal-assistants/{id}/project-actions?cursor=&limit= (1–100) ->
// {items, nextCursor}; a commit announces area `projectActions`. Hosts announce PA_PROJECT_ADMIN_FEATURE.
// `actor` is who acted (the assistant, its session, revision and scope start), never shown as "主管".
export const PA_PROJECT_ADMIN_FEATURE = "personal-assistants-project-admin-v1";
export const PA_PROJECT_ACTIONS_PAGE_MAX = 100;
export interface PaProjectAction {
  actionId: string;
  projectRef: PaProjectRef;
  operation: string;
  /** cutex's result as sent (shown as a short summary). */
  result: unknown;
  committedAt: string;
  actor: { assistantId: string; cutexSessionId: string | null; assistantRevision: number | null };
  /** `pending` (admitted, not done), `unresolved` (partly done or refused after), `completed`, `failed`, `stoppedNotArchived`; others as sent. */
  state: string;
  /** cutex says the owner has to act (an unresolved helper). */
  ownerActionRequired: boolean;
  /** r307 (39092455, with state `blocked`): why an approved project creation stopped before it was published. */
  reason?: string | null;
  /** r307 (39092455): when the state last changed. */
  updatedAt?: string | null;
}
export interface PaProjectActionsPage { items: PaProjectAction[]; nextCursor: string | null }
/**
 * Owner receipts read over several pages, one per action. The list moves while it is paged (39092455): an action
 * published between two reads can appear blocked on one page and completed on the next. A completed receipt wins;
 * otherwise the one changed last (`updatedAt`, else `committedAt`; a tie keeps the later read).
 */
export function mergePaProjectActions(items: readonly PaProjectAction[]): PaProjectAction[] {
  const done = (a: PaProjectAction) => (a.state === "completed" ? 1 : 0);
  const at = (a: PaProjectAction) => Date.parse(a.updatedAt ?? a.committedAt) || 0;
  // Each action keeps the place where it was first read.
  const byId = new Map<string, PaProjectAction>();
  for (const item of items) {
    const had = byId.get(item.actionId);
    if (!had || done(item) > done(had) || (done(item) === done(had) && at(item) >= at(had))) byId.set(item.actionId, item);
  }
  return [...byId.values()];
}
export function paProjectActionsQuery(cursor: string | null, limit = PA_PROJECT_ACTIONS_PAGE_MAX): Record<string, string> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > PA_PROJECT_ACTIONS_PAGE_MAX) bad();
  return { ...(cursor ? { cursor: text(cursor, 1000) } : {}), limit: String(limit) };
}
export function readPaProjectActions(v: unknown): PaProjectActionsPage {
  const r = obj(v);
  return {
    items: list(r.items, PA_PROJECT_ACTIONS_PAGE_MAX).map((x) => {
      const o = obj(x);
      const actor = obj(o.actor);
      return {
        actionId: text(o.actionId, 160), projectRef: ref(o.projectRef), operation: text(o.operation, 100), result: o.result ?? null, committedAt: text(o.committedAt, 80),
        state: text(o.state, 60), ownerActionRequired: o.ownerActionRequired === true,
        ...(o.reason === undefined ? {} : { reason: optText(o.reason, 200) }), ...(o.updatedAt === undefined ? {} : { updatedAt: optText(o.updatedAt, 80) }),
        actor: { assistantId: text(actor.assistantId, 200), cutexSessionId: optText(actor.cutexSessionId, 200), assistantRevision: typeof actor.assistantRevision === "number" ? actor.assistantRevision : null },
      };
    }),
    nextCursor: optText(r.nextCursor, 1000),
  };
}

// ---- r302 owner settings (Alice v3, backend not released): the owner's 默认助理 kept in cutex on the desktop's settings
// host (the local daemon). GET never creates the record (uninitialised = revision 0); any PATCH initialises it and bumps
// the revision (explicit null too); 409 revision_conflict on a stale revision. `instanceId` is cutex's stable instance id.
export const PA_OWNER_SETTINGS_FEATURE = "personal-assistants-owner-settings-v1";
export const PA_OWNER_SETTINGS_CHANGED_EVENT = "cutex/personalAssistant/ownerSettingsChanged";
export interface PaAssistantRef { instanceId: string; assistantId: string }
export interface PaOwnerSettings { revision: number; initialized: boolean; defaultAssistant: PaAssistantRef | null; updatedAt: string | null }
export interface PaOwnerSettingsSaveInput { actionId: string; expectedRevision: number; defaultAssistant: PaAssistantRef | null }
const assistantRef = (v: unknown): PaAssistantRef => { const r = obj(v); return { instanceId: text(r.instanceId, 100), assistantId: paId(text(r.assistantId, 200)) }; };
export function readPaOwnerSettings(v: unknown): PaOwnerSettings {
  const r = obj(v);
  if (r.schema !== undefined && r.schema !== "cutex.personal-assistant-owner-settings.v1") bad();
  return { revision: rev(r.revision), initialized: r.initialized === true, defaultAssistant: r.defaultAssistant == null ? null : assistantRef(r.defaultAssistant), updatedAt: optText(r.updatedAt, 80) };
}
export function paOwnerSettingsBody(v: PaOwnerSettingsSaveInput): PaOwnerSettingsSaveInput {
  const r = obj(v);
  return { actionId: text(r.actionId, 160), expectedRevision: rev(r.expectedRevision), defaultAssistant: r.defaultAssistant === null ? null : assistantRef(r.defaultAssistant) };
}

// ---- r306 unified project rules (personal-assistants-project-rules-v1; cutex bdc88da5, schema
// personal-assistant-project-rules.json sha256 ad08b6f3…): one rule set per assistant decides which projects it may use
// and its role there. Precedence and resolution are cutex's (single project > folder > host > all; at one level an
// exclusion wins, then the smaller role): the app shows its projections (preview, resolution) and never resolves itself.
// Routes, owner only: GET|PUT {id}/project-rules · POST {id}/project-rules/preview · GET {id}/project-rules/resolution ·
// POST {id}/project-rules/migration/confirm · GET|POST {id}/project-rules/migration/rollback[/preview].
export const PA_PROJECT_RULES_FEATURE = "personal-assistants-project-rules-v1";
/** cutex MAX_RULES: 128 + 2 × 4096 (migrated project exceptions); the editor keeps owner rules to far fewer. */
export const PA_PROJECT_RULES_MAX = 8320;
export const PA_RESOLUTION_PAGE_MAX = 100;
/** A folder rule names its catalog host when it is not the assistant's home (r308 cross-host; kept as is on every edit). */
export type PaRuleScope = { kind: "all" } | { kind: "host"; instanceId: string } | { kind: "folder"; groupId: string; catalogInstanceId?: string } | { kind: "project"; ref: PaProjectRef };
export type PaRuleEffect = "include" | "exclude";
/** An include names its role; an exclude has none (cutex project_rule_role_required otherwise). */
export interface PaProjectRule { id: string; scope: PaRuleScope; effect: PaRuleEffect; role: PaRole | null; note?: string | null }
export interface PaRulesSnapshot {
  revision: number;
  /** `reviewRequired`: the assistant still runs on its r305 rules; switching needs the owner's migration confirm. */
  mode: "unified" | "reviewRequired";
  catalogInstanceId: string;
  directoryRevision: number;
  catalogRevision: string;
  ready: boolean;
  unresolvedGroups: string[];
  scopeRefreshPending: boolean;
}
export interface PaProjectRulesView extends PaRulesSnapshot { rules: PaProjectRule[] }
export interface PaRuleDecision { included: boolean; role: PaRole | null; winningRuleId: string | null; decisiveRuleIds: string[]; reason: string }
/** One side of a change: in or out, and the role when in. */
export interface PaRuleSide { included: boolean; role: PaRole | null }
/**
 * A project whose result changes (preview; r307 schema ProjectRulePreviewDifference, the same wire shapes r306 sent
 * untyped): an edit of unified rules carries both decisions, a migration the roles before / after with its reason.
 */
export type PaRuleChange =
  | { kind: "edit"; ref: PaProjectRef; before: PaRuleDecision; after: PaRuleDecision }
  | { kind: "migration"; ref: PaProjectRef; before: PaRole | null; after: PaRole | null; reason: PaMigrationReason; winningRuleId: string | null; legacyRoleRuleId: string | null; legacyScopeRuleId: string | null };
export const PA_MIGRATION_REASONS = ["unresolvedFolder", "inactiveLegacyReference", "currentPermissionChanged", "whenProjectBecomesActive"] as const;
export type PaMigrationReason = (typeof PA_MIGRATION_REASONS)[number];
/** Either change as in / out and the role when in, with what decided it (the UI's one row). */
export function ruleChangeSides(c: PaRuleChange): { before: PaRuleSide; after: PaRuleSide; reason: string | null; winningRuleId: string | null } {
  if (c.kind === "edit") return { before: { included: c.before.included, role: c.before.included ? c.before.role : null }, after: { included: c.after.included, role: c.after.included ? c.after.role : null }, reason: c.after.reason, winningRuleId: c.after.winningRuleId };
  return { before: { included: c.before !== null, role: c.before }, after: { included: c.after !== null, role: c.after }, reason: c.reason, winningRuleId: c.winningRuleId };
}
/**
 * What may change later, with folder or directory moves (r307 schema ProjectRuleFutureDifference): the role of projects
 * created later; a project whose role depends on its folder (cutex offers to pin the current result as a single-project
 * rule); an edited broad rule; a single-project rule that pins a project wherever it moves. A kind this app does not
 * know yet keeps its code only.
 */
export type PaRuleFutureChange =
  | { reason: "newProjectRoleChanged"; before: PaRole; after: PaRole }
  | { reason: "roleDependsOnFolderMembership"; ref: PaProjectRef; beforeWhenIncluded: PaRole; afterWhenIncluded: PaRole | null; pinCurrent: { rule: PaProjectRule; includedAfterMoving: boolean } }
  | { reason: "editedBroadRuleMayChangeFutureProjects" }
  | { reason: "selectedRulePinsMembership"; ref: PaProjectRef; winningRuleId: string; previousRoleWhenIncluded: PaRole; includedAfterMoving: boolean }
  | { reason: "unknown"; code: string };
export interface PaProjectRulesPreview extends PaProjectRulesView {
  differences: PaRuleChange[];
  futureDifferences: PaRuleFutureChange[];
  /** The rules are cutex's own equivalent conversion. */
  automatic: boolean;
  /** Migration only: bind the confirm to this preview. */
  migrationDigest: string | null;
}
export interface PaProjectRulesWrite { actionId: string; expectedRevision: number; expectedDirectoryRevision: number; expectedCatalogRevision: string; rules: PaProjectRule[]; migrationDigest?: string | null }
export interface PaResolutionItem { ref: PaProjectRef; status: "active" | "archived" | "unknown"; effective: PaRuleDecision; ruleDecision: PaRuleDecision; legacy: { ruleDecision: PaRuleDecision; roleRuleId: string | null; wasActive: boolean } | null }
export interface PaResolutionPage extends PaRulesSnapshot { items: PaResolutionItem[]; nextCursor: string | null; destinationInstanceId: string; appliedRuleRevision: number | null }
export interface PaResolutionQuery { cursor?: string | null; limit?: number; ref?: PaProjectRef | null; compareLegacy?: boolean }
export interface PaRestoreDifference { ref: PaProjectRef; before: PaRole | null; after: PaRole | null; effectiveBefore: PaRole | null; effectiveAfter: PaRole | null }
export interface PaRestorePreview {
  revision: number;
  directoryRevision: number;
  catalogRevision: string;
  rollbackDigest: string;
  /** false: the rules were never edited and the directory is as it was (a direct restore). */
  requiresReview: boolean;
  unresolvedGroups: string[];
  differences: PaRestoreDifference[];
  currentRules: PaProjectRule[];
  /** The r305 project list the restore brings back (its selection / roles stay cutex's). */
  legacyProjectIds: string[];
  /** Pending self-edits of its rules by the assistant that the restore voids (r307 `retiredProjectRulesActions`; r306: null). */
  voidedSelfEdits: number | null;
}
/** The restore reply: the view, and the self-edits it actually voided (r307; null on r306 and on older receipts). */
export interface PaProjectRulesRestoreResult extends PaProjectRulesView { voidedSelfEdits: number | null }
export interface PaProjectRulesRestore { actionId: string; expectedRevision: number; expectedDirectoryRevision: number; expectedCatalogRevision: string; rollbackDigest: string | null }

const optRole = (v: unknown): PaRole | null => (v == null ? null : role(v));
const rulesSnapshot = (r: Record<string, unknown>): PaRulesSnapshot => ({
  revision: rev(r.revision),
  mode: r.mode === "unified" || r.mode === "reviewRequired" ? r.mode : bad(),
  catalogInstanceId: text(r.catalogInstanceId, 100),
  directoryRevision: rev(r.directoryRevision),
  catalogRevision: text(r.catalogRevision, 200),
  ready: typeof r.ready === "boolean" ? r.ready : bad(),
  unresolvedGroups: list(r.unresolvedGroups ?? [], 256).map((g) => text(g, 100)),
  scopeRefreshPending: r.scopeRefreshPending === true,
});
function ruleScope(v: unknown): PaRuleScope {
  const s = obj(v);
  switch (s.kind) {
    case "all": return { kind: "all" };
    case "host": return { kind: "host", instanceId: text(s.instanceId, 100) };
    case "folder": return s.catalogInstanceId == null ? { kind: "folder", groupId: text(s.groupId, 100) } : { kind: "folder", groupId: text(s.groupId, 100), catalogInstanceId: text(s.catalogInstanceId, 100) };
    case "project": return { kind: "project", ref: ref(s.ref) };
    default: return bad();
  }
}
function projectRule(v: unknown): PaProjectRule {
  const r = obj(v);
  const effect = r.effect === "include" || r.effect === "exclude" ? r.effect : bad();
  const roleOf = optRole(r.role);
  if ((effect === "include") !== (roleOf !== null)) bad();
  return { id: text(r.id, 100), scope: ruleScope(r.scope), effect, role: roleOf, ...(r.note === undefined ? {} : { note: r.note === null ? null : typeof r.note === "string" && r.note.length <= 4096 ? r.note : bad() }) };
}
function projectRules(v: unknown): PaProjectRule[] {
  const r = list(v, PA_PROJECT_RULES_MAX).map(projectRule);
  if (new Set(r.map((x) => x.id)).size !== r.length) bad();
  return r;
}
function decision(v: unknown): PaRuleDecision {
  const d = obj(v);
  return {
    included: d.included === true, role: optRole(d.role), winningRuleId: optText(d.winningRuleId, 100),
    decisiveRuleIds: list(d.decisiveRuleIds ?? [], PA_PROJECT_RULES_MAX).map((x) => text(x, 100)), reason: text(d.reason, 100),
  };
}
const isObj = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);
function ruleChange(v: unknown): PaRuleChange {
  const c = obj(v);
  if (isObj(c.before) && isObj(c.after)) return { kind: "edit", ref: ref(c.ref), before: decision(c.before), after: decision(c.after) };
  const reason = PA_MIGRATION_REASONS.find((x) => x === c.reason) ?? bad();
  return {
    kind: "migration", ref: ref(c.ref), before: optRole(c.before), after: optRole(c.after), reason,
    winningRuleId: optText(c.winningRuleId, 100), legacyRoleRuleId: optText(c.legacyRoleRuleId, 100), legacyScopeRuleId: optText(c.legacyScopeRuleId, 100),
  };
}
function futureChange(v: unknown): PaRuleFutureChange {
  const f = obj(v);
  switch (f.reason) {
    case "newProjectRoleChanged": return { reason: f.reason, before: role(f.before), after: role(f.after) };
    case "roleDependsOnFolderMembership": {
      const pin = obj(obj(f.choices).pinCurrent);
      return { reason: f.reason, ref: ref(f.ref), beforeWhenIncluded: role(f.beforeWhenIncluded), afterWhenIncluded: optRole(f.afterWhenIncluded), pinCurrent: { rule: projectRule(pin.rule), includedAfterMoving: pin.includedAfterMoving === true } };
    }
    case "editedBroadRuleMayChangeFutureProjects": return { reason: f.reason };
    case "selectedRulePinsMembership": return { reason: f.reason, ref: ref(f.ref), winningRuleId: text(f.winningRuleId, 100), previousRoleWhenIncluded: role(f.previousRoleWhenIncluded), includedAfterMoving: f.includedAfterMoving === true };
    default: return { reason: "unknown", code: text(f.reason, 100) };
  }
}
const voidedCount = (v: unknown): number | null => (v === undefined || v === null ? null : Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : bad());
export function readPaProjectRules(v: unknown): PaProjectRulesView {
  const r = obj(v);
  return { ...rulesSnapshot(r), rules: projectRules(r.rules) };
}
export function readPaProjectRulesPreview(v: unknown): PaProjectRulesPreview {
  const r = obj(v);
  return {
    ...readPaProjectRules(r), differences: list(r.differences, 20_000).map(ruleChange), futureDifferences: list(r.futureDifferences ?? [], 20_000).map(futureChange),
    automatic: r.automatic === true, migrationDigest: optText(r.migrationDigest, 200),
  };
}
export function paProjectRulesBody(v: PaProjectRulesWrite): PaProjectRulesWrite {
  const r = obj(v);
  return {
    actionId: text(r.actionId, 160), expectedRevision: rev(r.expectedRevision), expectedDirectoryRevision: rev(r.expectedDirectoryRevision),
    expectedCatalogRevision: text(r.expectedCatalogRevision, 200), rules: projectRules(r.rules),
    ...(r.migrationDigest === undefined ? {} : { migrationDigest: r.migrationDigest === null ? null : text(r.migrationDigest, 200) }),
  };
}
export function paProjectRulesPreviewBody(rules: readonly PaProjectRule[] | null): { rules?: PaProjectRule[] } {
  return rules === null ? {} : { rules: projectRules(rules) };
}
export function paResolutionQuery(q: PaResolutionQuery = {}): Record<string, string> {
  const limit = q.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > PA_RESOLUTION_PAGE_MAX) bad();
  return {
    limit: String(limit),
    ...(q.cursor ? { cursor: text(q.cursor, 256) } : {}),
    ...(q.ref ? { instanceId: text(q.ref.instanceId, 100), projectId: text(q.ref.projectId, 256) } : {}),
    ...(q.compareLegacy ? { compare: "legacy" } : {}),
  };
}
export function readPaResolutionPage(v: unknown): PaResolutionPage {
  const r = obj(v);
  const status = (s: unknown) => (s === "active" || s === "archived" || s === "unknown" ? s : bad());
  return {
    ...rulesSnapshot(r),
    items: list(r.items, PA_RESOLUTION_PAGE_MAX).map((x) => {
      const i = obj(x);
      const legacy = i.legacy == null ? null : obj(i.legacy);
      return {
        ref: ref(i.ref), status: status(i.status), effective: decision(i.effective), ruleDecision: decision(i.ruleDecision),
        legacy: legacy ? { ruleDecision: decision(legacy.ruleDecision), roleRuleId: optText(legacy.roleRuleId, 100), wasActive: legacy.wasActive === true } : null,
      };
    }),
    nextCursor: optText(r.nextCursor, 1000), destinationInstanceId: text(r.destinationInstanceId, 100),
    appliedRuleRevision: r.appliedRuleRevision == null ? null : rev(r.appliedRuleRevision),
  };
}
export function readPaRestorePreview(v: unknown): PaRestorePreview {
  const r = obj(v);
  const legacy = obj(r.legacyPolicy);
  return {
    revision: rev(r.revision), directoryRevision: rev(r.directoryRevision), catalogRevision: text(r.catalogRevision, 200), rollbackDigest: text(r.rollbackDigest, 200),
    requiresReview: r.requiresReview === true, unresolvedGroups: list(r.unresolvedGroups ?? [], 256).map((g) => text(g, 100)),
    differences: list(r.differences, 20_000).map((x) => {
      const d = obj(x);
      return { ref: ref(d.ref), before: optRole(d.before), after: optRole(d.after), effectiveBefore: optRole(d.effectiveBefore), effectiveAfter: optRole(d.effectiveAfter) };
    }),
    currentRules: projectRules(r.currentRules), legacyProjectIds: list(legacy.projectIds ?? [], 20_000).map((x) => text(x, 256)),
    voidedSelfEdits: voidedCount(r.retiredProjectRulesActions),
  };
}
export function readPaProjectRulesRestoreResult(v: unknown): PaProjectRulesRestoreResult {
  const r = obj(v);
  return { ...readPaProjectRules(r), voidedSelfEdits: voidedCount(r.retiredProjectRulesActions) };
}
export function paProjectRulesRestoreBody(v: PaProjectRulesRestore): PaProjectRulesRestore {
  const r = obj(v);
  return {
    actionId: text(r.actionId, 160), expectedRevision: rev(r.expectedRevision), expectedDirectoryRevision: rev(r.expectedDirectoryRevision),
    expectedCatalogRevision: text(r.expectedCatalogRevision, 200), rollbackDigest: r.rollbackDigest == null ? null : text(r.rollbackDigest, 200),
  };
}

// r308 cross-host scope: reachable through this entry (the desktop renderer imports this subpath).
export * from "./paCrossHost";
