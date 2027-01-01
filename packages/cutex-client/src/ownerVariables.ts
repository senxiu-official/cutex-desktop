// 主人变量 / Owner variables (cutex `ownerVariables`, owner 2026-12-15; contract
// .claude/reports/owner-variables-contract-20261215.md). The owner sets typed values (boolean or one of a list) per key,
// for the whole host, a project or one agent; agents read the current value with the read-only `owner_variable` tool.
// The host and each project have a switch (both off by default). Management: GET /v2/owner-variables (the whole store),
// PATCH …/settings, POST …/definitions, PUT …/values, GET …/notices?sessionId=. Every write is revision-checked and
// answers with the whole store. A set may notify the agents in its scope: cutex queues one English reminder for each
// (source `cutex-owner-variables`, event `owner_variable_set`), delivered with the agent's next real input.
// Read here for the desktop and the phone alike; anything this version cannot read is left out, never guessed.

/** The capability as cutex lists it in `featureList` (the desktop gates on that list; `features.ownerVariables` is the same flag). */
export const OWNER_VARIABLES_FEATURE = "owner-variables";
/** The host's cue that a reminder was queued (params: one notice record). */
export const OWNER_VARIABLE_NOTICE_EVENT = "cutex/ownerVariable/notice";
/** The service a reminder comes from (cutex owner_variables/notices.rs SOURCE) and its event type. */
export const OWNER_VARIABLE_NOTICE_SOURCE = "cutex-owner-variables";
export const OWNER_VARIABLE_NOTICE_TYPE = "owner_variable_set";
export const OWNER_VARIABLE_TOOL = "owner_variable";

/** The host's limits (cutex owner_variables.rs Definition::valid). */
export const OWNER_VARIABLE_KEY_MAX = 48;
export const OWNER_VARIABLE_NAME_MAX = 160;
export const OWNER_VARIABLE_DESCRIPTION_MAX = 800;
export const OWNER_VARIABLE_OPTION_MAX = 100;
export const OWNER_VARIABLE_OPTIONS_MIN = 1;
export const OWNER_VARIABLE_OPTIONS_MAX = 24;

export type OwnerVariableType = "boolean" | "enum";
export type OwnerVariableScope = { kind: "global" } | { kind: "project"; projectId: string } | { kind: "agent"; sessionId: string; projectId?: string };
export type OwnerVariableValue = boolean | string;

export interface OwnerVariableDefinition {
  key: string;
  name: string;
  description: string;
  type: OwnerVariableType;
  /** enum only: the choices, in the owner's order. */
  options: string[];
}

/** One record at one scope. `value` null: cleared (shows as not set and hides the levels above). */
export interface OwnerVariableRecord {
  key: string;
  scope: OwnerVariableScope;
  value: OwnerVariableValue | null;
  expiresAt: string | null;
  updatedAt: string;
  revision: number;
}

export interface OwnerVariablesView {
  revision: number;
  /** The whole host's switch. */
  enabled: boolean;
  enabledProjectIds: string[];
  definitions: OwnerVariableDefinition[];
  values: OwnerVariableRecord[];
}

/** One reminder queued for an agent (GET …/notices, the notice cue). */
export interface OwnerVariableNotice {
  id: string;
  sessionId: string;
  key: string;
  at: string;
  /** The English text the agent receives. */
  text: string;
}

export interface OwnerVariableNoticePage {
  items: OwnerVariableNotice[];
  nextBefore: string | null;
}

export interface OwnerVariableDefine {
  expectedRevision: number;
  key: string;
  name: string;
  description: string;
  type: OwnerVariableType;
  options?: string[];
}

/** A definition's edit (PATCH …/definitions/{key}): at least one field; `options` the whole new list (enum only). The key and
 *  type never change. */
export interface OwnerVariableEdit {
  expectedRevision: number;
  name?: string;
  description?: string;
  options?: string[];
}

/** Undo a deletion (POST …/definitions/{key}/restore): `deletedRevision` is the revision the deletion answered with. */
export interface OwnerVariableRestore {
  expectedRevision: number;
  deletedRevision: number;
}

/** HTTP 409 owner_variable_option_in_use: an edit would remove options saved values still use. */
export const OWNER_VARIABLE_OPTION_IN_USE = "owner_variable_option_in_use";
export interface OwnerVariableOptionUse {
  option: string;
  scope: OwnerVariableScope;
}

/** The uses an option_in_use refusal lists (at most 32; `truncated`: there are more); null when not readable. */
export function readOptionInUse(details: unknown): { uses: OwnerVariableOptionUse[]; truncated: boolean } | null {
  const o = obj(details);
  if (!o || !Array.isArray(o.uses)) return null;
  const uses = o.uses.flatMap((u) => {
    const x = obj(u);
    const scope = readOwnerVariableScope(x?.scope);
    return x && typeof x.option === "string" && scope ? [{ option: x.option, scope }] : [];
  });
  return { uses, truncated: o.truncated === true };
}

export type OwnerVariableWrite =
  | { expectedRevision: number; key: string; scope: OwnerVariableScope; action: "set"; value: OwnerVariableValue; expiresAt?: string | null; notify?: boolean }
  | { expectedRevision: number; key: string; scope: OwnerVariableScope; action: "clear" | "inherit" };

export interface OwnerVariablesSettingsPatch {
  expectedRevision: number;
  enabled: boolean;
  /** Absent: the whole host's switch. */
  projectId?: string;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const nat = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const time = (v: unknown): string | null => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);

const KEY = /^[a-z][a-z0-9_]*$/;
export const isOwnerVariableKey = (v: unknown): v is string => typeof v === "string" && v.length <= OWNER_VARIABLE_KEY_MAX && KEY.test(v);
/** A name / description / option the host takes: not blank, no control characters, within `max` UTF-8 bytes. */
export function validOwnerVariableText(text: string, max: number): boolean {
  // eslint-disable-next-line no-control-regex -- the host refuses control characters
  return text.trim().length > 0 && new TextEncoder().encode(text).length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(text);
}

export function readOwnerVariableScope(v: unknown): OwnerVariableScope | null {
  const o = obj(v);
  if (!o) return null;
  if (o.kind === "global") return { kind: "global" };
  if (o.kind === "project") { const projectId = str(o.projectId); return projectId ? { kind: "project", projectId } : null; }
  if (o.kind === "agent") {
    const sessionId = str(o.sessionId);
    if (!sessionId) return null;
    if (o.projectId === undefined || o.projectId === null) return { kind: "agent", sessionId };
    const projectId = str(o.projectId);
    return projectId ? { kind: "agent", sessionId, projectId } : null;
  }
  return null;
}

function readDefinition(v: unknown): OwnerVariableDefinition | null {
  const o = obj(v);
  if (!o || !isOwnerVariableKey(o.key) || typeof o.name !== "string" || typeof o.description !== "string") return null;
  if (o.type === "boolean") return { key: o.key, name: o.name, description: o.description, type: "boolean", options: [] };
  if (o.type === "enum" && Array.isArray(o.options) && o.options.every((x) => typeof x === "string")) return { key: o.key, name: o.name, description: o.description, type: "enum", options: [...(o.options as string[])] };
  return null;
}

function readRecord(v: unknown): OwnerVariableRecord | null {
  const o = obj(v);
  const scope = readOwnerVariableScope(o?.scope);
  const revision = nat(o?.revision);
  const updatedAt = time(o?.updatedAt);
  if (!o || !isOwnerVariableKey(o.key) || !scope || revision === null || !updatedAt) return null;
  const value = o.value === null || o.value === undefined ? null : typeof o.value === "boolean" || typeof o.value === "string" ? o.value : undefined;
  if (value === undefined) return null;
  const expiresAt = o.expiresAt === null || o.expiresAt === undefined ? null : time(o.expiresAt);
  if (o.expiresAt != null && !expiresAt) return null;
  return { key: o.key, scope, value, expiresAt, updatedAt, revision };
}

/** The store as GET / every write answers it; null when its frame is not readable. A definition or record this version
 *  cannot read (a newer type) is left out. */
export function readOwnerVariablesView(v: unknown): OwnerVariablesView | null {
  const o = obj(v);
  const revision = nat(o?.revision);
  if (!o || revision === null || typeof o.enabled !== "boolean" || !Array.isArray(o.enabledProjectIds) || !Array.isArray(o.definitions) || !Array.isArray(o.values)) return null;
  return {
    revision,
    enabled: o.enabled,
    enabledProjectIds: o.enabledProjectIds.filter((x): x is string => typeof x === "string" && x.length > 0),
    definitions: o.definitions.flatMap((d) => readDefinition(d) ?? []),
    values: o.values.flatMap((r) => readRecord(r) ?? []),
  };
}

export function readOwnerVariableNotice(v: unknown): OwnerVariableNotice | null {
  const o = obj(v);
  const id = str(o?.id);
  const sessionId = str(o?.sessionId);
  const at = time(o?.at);
  if (!o || !id || !sessionId || !at || !isOwnerVariableKey(o.key) || typeof o.text !== "string") return null;
  return { id, sessionId, key: o.key, at, text: o.text };
}

export function readOwnerVariableNoticePage(v: unknown): OwnerVariableNoticePage | null {
  const o = obj(v);
  if (!o || !Array.isArray(o.items)) return null;
  return { items: o.items.flatMap((i) => readOwnerVariableNotice(i) ?? []), nextBefore: str(o.nextBefore) };
}

// ── scopes and resolution ──

export const sameOwnerVariableScope = (a: OwnerVariableScope, b: OwnerVariableScope): boolean =>
  a.kind === b.kind && (a.kind === "global" || (a.kind === "project" ? a.projectId === (b as { projectId: string }).projectId : a.sessionId === (b as { sessionId: string }).sessionId && (a.projectId ?? null) === ((b as { projectId?: string }).projectId ?? null)));

/**
 * Where the owner looks from: the whole host, a project, or one agent (in its current project, null = none). The levels
 * a value can come from, most specific first — the order cutex resolves an agent's read in.
 */
export type OwnerVariableContext = { kind: "global" } | { kind: "project"; projectId: string } | { kind: "agent"; sessionId: string; projectId: string | null };

export function contextLevels(ctx: OwnerVariableContext): OwnerVariableScope[] {
  if (ctx.kind === "global") return [{ kind: "global" }];
  if (ctx.kind === "project") return [{ kind: "project", projectId: ctx.projectId }, { kind: "global" }];
  const agent: OwnerVariableScope = ctx.projectId ? { kind: "agent", sessionId: ctx.sessionId, projectId: ctx.projectId } : { kind: "agent", sessionId: ctx.sessionId };
  return ctx.projectId ? [agent, { kind: "project", projectId: ctx.projectId }, { kind: "global" }] : [agent, { kind: "global" }];
}

/** The context's own level (where a write from it goes). */
export const contextScope = (ctx: OwnerVariableContext): OwnerVariableScope => contextLevels(ctx)[0]!;

export type OwnerVariableStatus = "set" | "cleared" | "expired" | "unset";

export interface ResolvedOwnerVariable {
  definition: OwnerVariableDefinition;
  /** The record that decides (the most specific present), or null when no level has one. */
  record: OwnerVariableRecord | null;
  /** set: `record.value` applies; cleared: the owner cleared it there; expired: its time passed; unset: no record. */
  status: OwnerVariableStatus;
  /** The record is the context's own level (not inherited). */
  own: boolean;
  /** The context's own record, if any (it may be the deciding one). */
  ownRecord: OwnerVariableRecord | null;
}

export const isExpired = (record: OwnerVariableRecord, now: number): boolean => record.expiresAt !== null && Date.parse(record.expiresAt) <= now;

/** What an agent in `ctx` would read for `definition` at `now` (cleared and expired records hide the levels above). */
export function resolveOwnerVariable(view: OwnerVariablesView, definition: OwnerVariableDefinition, ctx: OwnerVariableContext, now: number): ResolvedOwnerVariable {
  const levels = contextLevels(ctx);
  const at = (scope: OwnerVariableScope) => view.values.find((r) => r.key === definition.key && sameOwnerVariableScope(r.scope, scope)) ?? null;
  const ownRecord = at(levels[0]!);
  for (const [i, scope] of levels.entries()) {
    const record = at(scope);
    if (!record) continue;
    const status: OwnerVariableStatus = isExpired(record, now) ? "expired" : record.value === null ? "cleared" : "set";
    return { definition, record, status, own: i === 0, ownRecord };
  }
  return { definition, record: null, status: "unset", own: false, ownRecord };
}

/** Whether the tool is on for an agent in `projectId` (the host's switch, or the project's). */
export const ownerVariablesOn = (view: OwnerVariablesView, projectId: string | null): boolean => view.enabled || (!!projectId && view.enabledProjectIds.includes(projectId));

/** The records at scopes other than the whole host / `ctx`'s levels: how many overrides elsewhere a key has. */
export const recordsOf = (view: OwnerVariablesView, key: string): OwnerVariableRecord[] => view.values.filter((r) => r.key === key);

// ── the reminder an agent receives ──

const NOTICE_TEXT = /^Owner variable `([a-z][a-z0-9_]{0,47})` was set\. Read it with owner_variable before relying on it\.$/;

/** Where an event came from, as its body says (`source.kind` / `source.id`, `type`). */
export interface OwnerVariableNoticeSource {
  sourceKind: string | null | undefined;
  sourceId: string | null | undefined;
  eventType: string | null | undefined;
}

/**
 * The key of an owner-variable reminder an agent received, from cutex's own delivery only: the service source
 * `cutex-owner-variables` with event `owner_variable_set` (Codex / Claude), or the same author on an older runtime's
 * passive message (no event type), and cutex's fixed text in full. Null for anything else, an agent's text included.
 */
export function ownerVariableNoticeKey(text: string, source: OwnerVariableNoticeSource): string | null {
  if (source.sourceId !== OWNER_VARIABLE_NOTICE_SOURCE) return null;
  const type = source.eventType ?? null;
  if (type !== null && type !== OWNER_VARIABLE_NOTICE_TYPE) return null;
  if (type === OWNER_VARIABLE_NOTICE_TYPE && source.sourceKind !== "service") return null;
  return NOTICE_TEXT.exec(text.trim())?.[1] ?? null;
}
