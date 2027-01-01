// 构筑 (Loadout; internal name work modes — owner 2026-12-14, named 2026-12-18). Per project on its host: saved loadouts
// (who may wake / delegate to whom, how each receives, isolation), one of them active. Contract: G management v1
// (.claude/reports/work-mode-management-G-20261218.md) over batch A §2–4 (work-mode-contract-A-20261215.md). The host
// decides everything; the desktop sends intents and renders what the host returns. Main checks every request with the
// checkers below before it leaves (fixed routes, known fields only) and reads every reply with the readers (host JSON →
// these records): unknown codes and enum values are kept raw, an unknown count stays null (never 0), and a record this
// version cannot read fully is marked rather than silently trimmed.

/** The kebab feature the renderer gates on; the host advertises `features.workModesV1` (or top-level `workModesV1`). */
export const WORK_MODES_FEATURE = "work-modes-v1";
export const WORK_MODES_FLAG = "workModesV1";
/** Reserved host cue `{scope:{host,project}, revision, seq}`: read again; never an authorisation. */
export const WORK_MODES_CHANGED_EVENT = "cutex/workModes/changed";

export const WORK_MODE_LIMITS = {
  /** Page size bounds (default 25 on the host). */
  pageMin: 1, pageMax: 50, pageDefault: 25,
  /** Write and preview bodies (bytes of JSON). */
  bodyBytes: 600 * 1024,
  /** Serialised policy (bytes), nodes, rules. */
  policyBytes: 512 * 1024, nodes: 1024, rules: 256,
  /** Ids, names, tags (UTF-8 bytes, trimmed, no control characters). */
  text: 160,
  /** Each category / tag set. */
  set: 32,
  samples: 256,
  resolveMin: 1, resolveMax: 50,
  cursor: 2048,
} as const;

// ── Policy v1 (batch A §4; cutex src/work_mode/policy.rs is the enum registry) ──

export const WORK_MODE_CHANNEL_FAMILIES = {
  work: ["delegate", "followUp", "reopen", "retry", "coordinate", "join", "reassign"],
  contact: ["tell", "wakeTell", "revision", "attachment"],
  reminder: ["alarmSet", "alarmFire", "continuation"],
  return: ["result", "progress", "question", "answer", "review", "notice"],
  request: ["requestSubmit", "requestRespond", "requestSupplement", "requestList", "requestSummary", "requestReply"],
  assistant: ["assistantRequest", "assistantReply", "assistantStatus", "assistantContact", "assistantStart"],
  management: ["routingReview", "directorHandoff", "manageMember", "spawn", "start", "escalate"],
  projection: ["directory", "queue", "artifact", "activity", "unread", "receipt", "legacyRead"],
} as const;
export type ChannelFamily = keyof typeof WORK_MODE_CHANNEL_FAMILIES;
export type KnownChannel = (typeof WORK_MODE_CHANNEL_FAMILIES)[ChannelFamily][number];
export const WORK_MODE_CHANNELS: readonly KnownChannel[] = Object.values(WORK_MODE_CHANNEL_FAMILIES).flat();
/** A channel as the host sends it: one of WORK_MODE_CHANNELS, or a newer host's code. */
export type Channel = KnownChannel | (string & {});

export const ADDRESSES = ["explicit", "automatic", "coordinator"] as const;
export const DIRECTIONS = ["send", "receive", "both"] as const;
export const NODE_STATES = ["focus", "externalIsolation", "isolation"] as const;
export const DELIVERIES = ["normal", "hold", "reject"] as const;
export const WAKES = ["normal", "quiet", "defer"] as const;
export const JOINS = ["normal", "offer", "never"] as const;
export const AVAILABILITIES = ["idle", "busy", "offline", "paused"] as const;
export const ROLES = ["member", "deputy", "director"] as const;
export const RELATIONS = ["sameProject", "otherProject", "remote", "unaffiliated"] as const;
export type Address = (typeof ADDRESSES)[number];
export type Direction = (typeof DIRECTIONS)[number];
export type NodeState = (typeof NODE_STATES)[number];
export type Delivery = (typeof DELIVERIES)[number];
export type Wake = (typeof WAKES)[number];
export type Join = (typeof JOINS)[number];
export type Availability = (typeof AVAILABILITIES)[number];
export type Role = (typeof ROLES)[number];
export type Relation = (typeof RELATIONS)[number];

/** A versioned reference to a group, pool or escalation plan owned by the project (`{id, revision}`, revision > 0). */
export interface VersionRef { id: string; revision: number }
export type Subject = { session: string } | "director";
export interface PolicyNode { subject: Subject; state: NodeState }
export type Selector = "any" | { session: { host: string; id: string } } | { role: Role } | { relation: Relation } | { group: VersionRef };
export interface Conditions {
  channels?: Channel[];
  categories?: string[];
  addresses?: Address[];
  tagsAll?: string[];
  tagsAny?: string[];
  tagsNone?: string[];
  availability?: Availability[];
  minQueue?: number | null;
  maxQueue?: number | null;
}
export type Destination = "normal" | { pool: VersionRef };
export type Escalation = "normal" | "never" | { plan: VersionRef };
/** Missing or null: inherit. At least one is set. */
export interface Actions {
  delivery?: Delivery | null;
  wake?: Wake | null;
  destination?: Destination | null;
  join?: Join | null;
  escalation?: Escalation | null;
}
export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  direction: Direction;
  source: Selector;
  target: Selector;
  /** i32. */
  priority: number;
  /** u32. */
  order: number;
  when: Conditions;
  then: Actions;
}
export interface Policy { schema: 1; id: string; name: string; nodes: PolicyNode[]; rules: Rule[] }

// ── G §1 shared records ──

export interface Scope { host: string; project: string }
export interface Ref { host: string; session: string }
export interface Fence { expectedRevision: number; expectedRoster: number; expectedDirectorEpoch: number | null }
export interface Write extends Fence { actionId: string }
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface Stamp { scope: Scope; revision: number; active: number | null }
export type Phase = "disabled" | "active" | "isolating" | "isolated" | "blocked";
export interface Head extends Stamp {
  roster: number;
  directorEpoch: number | null;
  activeName: string | null;
  /** The current execution state as the host says it; never inferred from `active` or the counts. Unknown: raw. */
  phase: Phase | (string & {});
  pending: number | null;
  sealed: number | null;
  /** `foreignDisabled`: a verified, disabled head from another host — read-only, no history, drafts or writes. */
  binding: "current" | "foreignDisabled" | (string & {});
  reason: string | null;
  seq: string;
}
export interface Saved { id: string; name: string; version: number; at: string; active: boolean }
export type Change = { save: Policy } | { activate: { version: number } } | "disable";
export interface Command extends Write { change: Change }
export interface Receipt extends Stamp { actor: string; at: string; actionId: string }
export interface Impact {
  queued: number | null; running: number | null; inFlight: number | null; pendingReviews: number | null;
  sealed: number | null; alarms: number | null; unknown: number | null;
}

export interface WorkModesList { head: Head; modes: Page<Saved> }
export interface WorkModesHistory { items: Receipt[]; nextBefore: number | null }
/**
 * One revision's receipt and command. `command` is null when the change could not be read by this version (`unread`
 * names what): the receipt still shows, the version is not offered for editing.
 */
export interface WorkModesDetail { receipt: Receipt; command: Command | null; unread: string[] }
export interface WorkModesChangeResult { receipt: Receipt; head: Head; replayed: boolean }

// ── G §3 preview, explanation, traffic ──

export type Sample = { key: string } & (
  | { eventId: string }
  | {
      source: Ref; target: Ref; channel: Channel; address: Address;
      category?: string; tags?: string[]; wake?: boolean; ifBusyFail?: boolean;
      hypothetical?: { availability?: Availability; queued?: number };
    });
export type Candidate = "current" | "disable" | { version: number } | { draft: Policy };
export interface Preview extends Fence { candidate: Candidate; samples: Sample[] }
export type Gate = "eligible" | "pendingReview" | "waiting" | "denied" | "unverified";
export type Effect = "unchanged" | "quiet" | "recheck" | "hold" | "reject" | "seal";
export interface Hit { scope: Scope; side: string; source: string; target: string; rule: string; dimensions: string[] }
export interface Explanation {
  original: { gate: Gate | (string & {}); code: string | null; wake: boolean; ifBusyFail: boolean; canQuiet: boolean };
  effect: Effect | (string & {});
  reasons: string[];
  versions: Stamp[];
  hits: Hit[];
  pools: { scope: Scope; pool: VersionRef }[];
  join: string | null;
  /** The host's `[scope, "normal" | "never" | {plan}]`. */
  escalation: { scope: Scope; value: Escalation | (string & {}) } | null;
}
export interface PreviewItem {
  key: string;
  current: Explanation | null;
  candidate: Explanation | null;
  uncertain: string[];
  chosen: Ref | null;
  excluded: { ref: Ref; reason: string }[];
  requiresReview: boolean;
}
export interface PreviewResult { head: Head; impact: Impact; simulated: true; results: PreviewItem[] }

export const TRAFFIC_STAGES = ["create", "queued", "deliver", "read", "replay"] as const;
export const TRAFFIC_DISPOSITIONS = ["attempted", "accepted", "held", "rejected", "started", "resultQueued", "read", "sealed", "escalated", "joined"] as const;
export interface TrafficRow {
  eventId: string; seq: string; at: string; logicalId: string; generation: number;
  channel: Channel; stage: string; source: Ref | null; target: Ref | null;
  disposition: string; reason: string | null; attempt: number;
}
export interface Traffic extends Page<TrafficRow> {
  seq: string;
  /** true: continuity is broken — drop assumptions and read a fresh snapshot. */
  gap: boolean;
  /** Null when the host gave none (unknown, not zero). */
  counts: Record<string, number> | null;
}
export interface Reason {
  event: TrafficRow;
  /** What held then; null when the historical facts are gone (never today's state instead). */
  then: Explanation | null;
  current: Explanation | null;
  factsChanged: boolean | null; policyChanged: boolean | null; outcomeChanged: boolean | null;
  uncertain: string[];
  nextActions: string[];
}

// ── G §4 isolation and cards ──

export const ISOLATION_STATES = ["pending", "sealed", "needsDecision", "inContext", "restored", "abandoned"] as const;
export const ISOLATION_ACTIONS = ["keep", "restore", "abandon"] as const;
export type IsolationAction = (typeof ISOLATION_ACTIONS)[number];
export interface IsolationRow {
  id: string; revision: number; at: string; source: Ref | null; target: Ref | null; channel: Channel; logicalId: string;
  state: string; reason: string;
  /** Only these may be offered (an unknown action this version cannot send is left out). */
  actions: IsolationAction[];
  expiresAt: string | null;
}
export interface Isolation { head: Head; rows: Page<IsolationRow> }
export interface Resolve extends Write { items: { id: string; expectedItemRevision: number; action: IsolationAction }[] }
export interface Resolved {
  head: Head; replayed: boolean;
  items: { id: string; revision: number; outcome: string; reason: string | null }[];
}
export const CARD_ACTIONS = ["assign", "wait", "requestInfo", "reject", "stop", "stopAutomation"] as const;
export type CardAction = (typeof CARD_ACTIONS)[number];
export interface Card {
  id: string; revision: number; logicalId: string; generation: number;
  state: string; audience: string; reason: string; nextAt: string | null;
  actions: CardAction[]; candidates: Ref[];
}
export interface Act extends Write {
  expectedCardRevision: number; expectedGeneration: number; action: CardAction;
  /** assign only. */
  target?: Ref;
  /** wait only (RFC 3339). */
  until?: string;
}
export interface ActResult { card: Card; replayed: boolean }

// ── Queries ──

export interface ListQuery { cursor?: string | null; limit?: number }
export interface HistoryQuery { before?: number | null; limit?: number }
export interface IsolationQuery extends ListQuery { state?: string; channel?: string; sessionId?: string }
export interface TrafficQuery extends ListQuery {
  after?: string; channel?: string; sessionId?: string; direction?: "send" | "receive"; reason?: string;
  from?: string; to?: string; disposition?: string;
}
export interface CardsQuery extends ListQuery { state?: string }

// ── Readers (host JSON → records) ──

type O = Record<string, unknown>;
const obj = (v: unknown): O | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as O) : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const nat = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
/** A count: a natural number, or null (unknown — absent, null or unreadable all read as unknown, never 0). */
const count = (v: unknown): number | null => nat(v);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const list = <T>(v: unknown, read: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.map(read).filter((x): x is T => x !== null) : []);
const oneOf = <T extends string>(all: readonly T[], v: unknown): T | null => (typeof v === "string" && (all as readonly string[]).includes(v) ? (v as T) : null);

export function readScope(v: unknown): Scope | null {
  const o = obj(v), host = str(o?.host), project = str(o?.project);
  return host && project ? { host, project } : null;
}
export function readRef(v: unknown): Ref | null {
  const o = obj(v), host = str(o?.host), session = str(o?.session);
  return host && session ? { host, session } : null;
}
function readStamp(o: O | null): Stamp | null {
  const scope = readScope(o?.scope), revision = nat(o?.revision);
  if (!o || !scope || revision === null || (o.active !== null && nat(o.active) === null)) return null;
  return { scope, revision, active: o.active === null ? null : nat(o.active) };
}
export function readHead(v: unknown): Head | null {
  const o = obj(v), stamp = readStamp(o), roster = nat(o?.roster), phase = str(o?.phase), binding = str(o?.binding), seq = str(o?.seq);
  if (!o || !stamp || roster === null || !phase || !binding || seq === null) return null;
  if (o.directorEpoch !== null && nat(o.directorEpoch) === null) return null;
  return {
    ...stamp, roster, directorEpoch: o.directorEpoch === null ? null : nat(o.directorEpoch),
    activeName: str(o.activeName), phase, pending: count(o.pending), sealed: count(o.sealed), binding, reason: str(o.reason), seq,
  };
}
function readSaved(v: unknown): Saved | null {
  const o = obj(v), id = str(o?.id), name = str(o?.name), version = nat(o?.version), at = str(o?.at), active = bool(o?.active);
  return id && name !== null && version !== null && at && active !== null ? { id, name, version, at, active } : null;
}
const readCursor = (v: unknown): string | null => str(v) || null;
export function readList(v: unknown): WorkModesList | null {
  const o = obj(v), head = readHead(o?.head), modes = obj(o?.modes);
  if (!head || !modes || !Array.isArray(modes.items)) return null;
  return { head, modes: { items: list(modes.items, readSaved), nextCursor: readCursor(modes.nextCursor) } };
}
export function readReceipt(v: unknown): Receipt | null {
  const o = obj(v), stamp = readStamp(o), actor = str(o?.actor), at = str(o?.at), actionId = str(o?.actionId);
  return stamp && actor !== null && at && actionId ? { ...stamp, actor, at, actionId } : null;
}
export function readHistory(v: unknown): WorkModesHistory | null {
  const o = obj(v);
  if (!o || !Array.isArray(o.items) || (o.nextBefore !== null && o.nextBefore !== undefined && nat(o.nextBefore) === null)) return null;
  return { items: list(o.items, readReceipt), nextBefore: o.nextBefore == null ? null : nat(o.nextBefore) };
}

/** Collects what a policy reader could not read (paths), so an unreadable policy is shown but never re-saved trimmed. */
class Unread {
  readonly paths: string[] = [];
  miss(path: string): null { this.paths.push(path); return null; }
  extra(o: O, known: readonly string[], path: string): void {
    for (const k of Object.keys(o)) if (!known.includes(k)) this.paths.push(`${path}.${k}`);
  }
}
function readVersionRef(v: unknown): VersionRef | null {
  const o = obj(v), id = str(o?.id), revision = nat(o?.revision);
  return o && id && revision !== null && revision > 0 && Object.keys(o).length === 2 ? { id, revision } : null;
}
/** An externally tagged single-key object (`{"session": …}`): its key and value. */
function tagged(v: unknown): [string, unknown] | null {
  const o = obj(v);
  if (!o) return null;
  const keys = Object.keys(o);
  return keys.length === 1 ? [keys[0]!, o[keys[0]!]] : null;
}
function readSelector(v: unknown, u: Unread, path: string): Selector | null {
  if (v === "any") return "any";
  const t = tagged(v);
  if (!t) return u.miss(path);
  const [k, x] = t;
  if (k === "session") {
    const s = obj(x), host = str(s?.host), id = str(s?.id);
    return s && host && id && Object.keys(s).length === 2 ? { session: { host, id } } : u.miss(path);
  }
  if (k === "role") { const r = oneOf(ROLES, x); return r ? { role: r } : u.miss(path); }
  if (k === "relation") { const r = oneOf(RELATIONS, x); return r ? { relation: r } : u.miss(path); }
  if (k === "group") { const g = readVersionRef(x); return g ? { group: g } : u.miss(path); }
  return u.miss(path);
}
function readEnumSet<T extends string>(all: readonly T[], v: unknown, u: Unread, path: string): T[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) { u.miss(path); return undefined; }
  const out: T[] = [];
  v.forEach((x, i) => { const e = oneOf(all, x); if (e) out.push(e); else u.miss(`${path}[${i}]`); });
  return out;
}
function readStrSet(v: unknown, u: Unread, path: string): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) { u.miss(path); return undefined; }
  return v as string[];
}
const CONDITION_KEYS = ["channels", "categories", "addresses", "tagsAll", "tagsAny", "tagsNone", "availability", "minQueue", "maxQueue"] as const;
function readConditions(v: unknown, u: Unread, path: string): Conditions {
  const o = obj(v);
  if (!o) { if (v !== undefined && v !== null) u.miss(path); return {}; }
  u.extra(o, CONDITION_KEYS, path);
  const c: Conditions = {};
  const channels = readEnumSet(WORK_MODE_CHANNELS, o.channels, u, `${path}.channels`); if (channels) c.channels = channels;
  const addresses = readEnumSet(ADDRESSES, o.addresses, u, `${path}.addresses`); if (addresses) c.addresses = addresses;
  const availability = readEnumSet(AVAILABILITIES, o.availability, u, `${path}.availability`); if (availability) c.availability = availability;
  for (const k of ["categories", "tagsAll", "tagsAny", "tagsNone"] as const) { const s = readStrSet(o[k], u, `${path}.${k}`); if (s) c[k] = s; }
  for (const k of ["minQueue", "maxQueue"] as const) {
    if (o[k] === undefined) continue;
    if (o[k] === null) c[k] = null; else if (nat(o[k]) !== null) c[k] = nat(o[k]); else u.miss(`${path}.${k}`);
  }
  return c;
}
const ACTION_KEYS = ["delivery", "wake", "destination", "join", "escalation"] as const;
function readActions(v: unknown, u: Unread, path: string): Actions {
  const o = obj(v);
  if (!o) { u.miss(path); return {}; }
  u.extra(o, ACTION_KEYS, path);
  const a: Actions = {};
  const plain = <T extends string>(k: "delivery" | "wake" | "join", all: readonly T[]) => {
    if (o[k] === undefined) return;
    if (o[k] === null) (a as O)[k] = null; else { const e = oneOf(all, o[k]); if (e) (a as O)[k] = e; else u.miss(`${path}.${k}`); }
  };
  plain("delivery", DELIVERIES); plain("wake", WAKES); plain("join", JOINS);
  if (o.destination !== undefined) {
    if (o.destination === null || o.destination === "normal") a.destination = o.destination as null | "normal";
    else { const t = tagged(o.destination), pool = t?.[0] === "pool" ? readVersionRef(t[1]) : null; if (pool) a.destination = { pool }; else u.miss(`${path}.destination`); }
  }
  if (o.escalation !== undefined) {
    if (o.escalation === null || o.escalation === "normal" || o.escalation === "never") a.escalation = o.escalation as null | "normal" | "never";
    else { const t = tagged(o.escalation), plan = t?.[0] === "plan" ? readVersionRef(t[1]) : null; if (plan) a.escalation = { plan }; else u.miss(`${path}.escalation`); }
  }
  return a;
}
const RULE_KEYS = ["id", "name", "enabled", "direction", "source", "target", "priority", "order", "when", "then"] as const;
function readRule(v: unknown, u: Unread, path: string): Rule | null {
  const o = obj(v);
  if (!o) return u.miss(path);
  u.extra(o, RULE_KEYS, path);
  const id = str(o.id), name = str(o.name), enabled = bool(o.enabled), direction = oneOf(DIRECTIONS, o.direction);
  const priority = int(o.priority), order = nat(o.order);
  const source = readSelector(o.source, u, `${path}.source`), target = readSelector(o.target, u, `${path}.target`);
  if (!id || name === null || enabled === null || !direction || priority === null || order === null || !source || !target) return u.miss(path);
  return { id, name, enabled, direction, source, target, priority, order, when: readConditions(o.when, u, `${path}.when`), then: readActions(o.then, u, `${path}.then`) };
}
function readNode(v: unknown, u: Unread, path: string): PolicyNode | null {
  const o = obj(v);
  if (!o) return u.miss(path);
  u.extra(o, ["subject", "state"], path);
  const state = oneOf(NODE_STATES, o.state);
  let subject: Subject | null = null;
  if (o.subject === "director") subject = "director";
  else { const t = tagged(o.subject); if (t?.[0] === "session" && typeof t[1] === "string" && t[1]) subject = { session: t[1] }; }
  return subject && state ? { subject, state } : u.miss(path);
}
/** A policy and the paths this version could not read (empty: complete — safe to edit and save). */
export function readPolicy(v: unknown): { policy: Policy; unread: string[] } | null {
  const o = obj(v), u = new Unread();
  const id = str(o?.id), name = str(o?.name);
  if (!o || o.schema !== 1 || !id || name === null || !Array.isArray(o.nodes) || !Array.isArray(o.rules)) return null;
  u.extra(o, ["schema", "id", "name", "nodes", "rules"], "policy");
  const nodes = o.nodes.map((n, i) => readNode(n, u, `nodes[${i}]`)).filter((n): n is PolicyNode => !!n);
  const rules = o.rules.map((r, i) => readRule(r, u, `rules[${i}]`)).filter((r): r is Rule => !!r);
  return { policy: { schema: 1, id, name, nodes, rules }, unread: u.paths };
}
function readFence(o: O): Fence | null {
  const expectedRevision = nat(o.expectedRevision), expectedRoster = nat(o.expectedRoster);
  if (expectedRevision === null || expectedRoster === null || (o.expectedDirectorEpoch !== null && nat(o.expectedDirectorEpoch) === null)) return null;
  return { expectedRevision, expectedRoster, expectedDirectorEpoch: o.expectedDirectorEpoch === null ? null : nat(o.expectedDirectorEpoch) };
}
export function readDetail(v: unknown): WorkModesDetail | null {
  const o = obj(v), receipt = readReceipt(o?.receipt), c = obj(o?.command);
  if (!o || !receipt) return null;
  const fence = c && readFence(c), actionId = str(c?.actionId);
  if (!c || !fence || !actionId) return { receipt, command: null, unread: ["command"] };
  if (c.change === "disable") return { receipt, command: { ...fence, actionId, change: "disable" }, unread: [] };
  const t = tagged(c.change);
  if (t?.[0] === "activate") {
    const version = nat(obj(t[1])?.version);
    return version !== null ? { receipt, command: { ...fence, actionId, change: { activate: { version } } }, unread: [] } : { receipt, command: null, unread: ["command.change"] };
  }
  if (t?.[0] === "save") {
    const p = readPolicy(t[1]);
    if (!p) return { receipt, command: null, unread: ["command.change.save"] };
    return { receipt, command: { ...fence, actionId, change: { save: p.policy } }, unread: p.unread };
  }
  return { receipt, command: null, unread: ["command.change"] };
}
export function readChangeResult(v: unknown): WorkModesChangeResult | null {
  const o = obj(v), receipt = readReceipt(o?.receipt), head = readHead(o?.head), replayed = bool(o?.replayed);
  return receipt && head && replayed !== null ? { receipt, head, replayed } : null;
}
export function readImpact(v: unknown): Impact {
  const o = obj(v);
  return {
    queued: count(o?.queued), running: count(o?.running), inFlight: count(o?.inFlight), pendingReviews: count(o?.pendingReviews),
    sealed: count(o?.sealed), alarms: count(o?.alarms), unknown: count(o?.unknown),
  };
}
function readHit(v: unknown): Hit | null {
  const o = obj(v), scope = readScope(o?.scope), side = str(o?.side), source = str(o?.source), target = str(o?.target), rule = str(o?.rule);
  return scope && side && source !== null && target !== null && rule !== null ? { scope, side, source, target, rule, dimensions: strs(o?.dimensions) } : null;
}
function readPair(v: unknown): { scope: Scope; pool: VersionRef } | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const scope = readScope(v[0]), pool = readVersionRef(v[1]);
  return scope && pool ? { scope, pool } : null;
}
export function readExplanation(v: unknown): Explanation | null {
  const o = obj(v), orig = obj(o?.original), effect = str(o?.effect), gate = str(orig?.gate);
  if (!o || !orig || !effect || !gate) return null;
  let escalation: Explanation["escalation"] = null;
  if (Array.isArray(o.escalation) && o.escalation.length === 2) {
    const scope = readScope(o.escalation[0]), x = o.escalation[1];
    const t = tagged(x), plan = t?.[0] === "plan" ? readVersionRef(t[1]) : null;
    if (scope) escalation = { scope, value: plan ? { plan } : typeof x === "string" ? x : "unknown" };
  }
  return {
    original: { gate, code: str(orig.code), wake: orig.wake === true, ifBusyFail: orig.ifBusyFail === true, canQuiet: orig.canQuiet === true },
    effect, reasons: strs(o.reasons), versions: list(o.versions, (s) => readStamp(obj(s))), hits: list(o.hits, readHit),
    pools: list(o.pools, readPair), join: str(o.join), escalation,
  };
}
function readPreviewItem(v: unknown): PreviewItem | null {
  const o = obj(v), key = str(o?.key);
  if (!o || !key) return null;
  return {
    key, current: o.current == null ? null : readExplanation(o.current), candidate: o.candidate == null ? null : readExplanation(o.candidate),
    uncertain: strs(o.uncertain), chosen: o.chosen == null ? null : readRef(o.chosen),
    excluded: list(o.excluded, (x) => { const e = obj(x), ref = readRef(e?.ref), reason = str(e?.reason); return ref && reason !== null ? { ref, reason } : null; }),
    requiresReview: o.requiresReview === true,
  };
}
export function readPreviewResult(v: unknown): PreviewResult | null {
  const o = obj(v), head = readHead(o?.head);
  if (!o || !head || o.simulated !== true || !Array.isArray(o.results)) return null;
  return { head, impact: readImpact(o.impact), simulated: true, results: list(o.results, readPreviewItem) };
}
export function readTrafficRow(v: unknown): TrafficRow | null {
  const o = obj(v), eventId = str(o?.eventId), seq = str(o?.seq), at = str(o?.at), logicalId = str(o?.logicalId);
  const generation = nat(o?.generation), channel = str(o?.channel), stage = str(o?.stage), disposition = str(o?.disposition), attempt = nat(o?.attempt);
  if (!o || !eventId || seq === null || !at || !logicalId || generation === null || !channel || !stage || !disposition || attempt === null) return null;
  return { eventId, seq, at, logicalId, generation, channel, stage, source: readRef(o.source), target: readRef(o.target), disposition, reason: str(o.reason), attempt };
}
export function readTraffic(v: unknown): Traffic | null {
  const o = obj(v), seq = str(o?.seq), gap = bool(o?.gap);
  if (!o || seq === null || gap === null || !Array.isArray(o.items)) return null;
  const c = obj(o.counts);
  const counts = c ? Object.fromEntries(Object.entries(c).filter(([, n]) => nat(n) !== null)) as Record<string, number> : null;
  return { items: list(o.items, readTrafficRow), nextCursor: readCursor(o.nextCursor), seq, gap, counts };
}
const tri = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
export function readReason(v: unknown): Reason | null {
  const o = obj(v), event = readTrafficRow(o?.event);
  if (!o || !event) return null;
  return {
    event, then: o.then == null ? null : readExplanation(o.then), current: o.current == null ? null : readExplanation(o.current),
    factsChanged: tri(o.factsChanged), policyChanged: tri(o.policyChanged), outcomeChanged: tri(o.outcomeChanged),
    uncertain: strs(o.uncertain), nextActions: strs(o.nextActions),
  };
}
function readIsolationRow(v: unknown): IsolationRow | null {
  const o = obj(v), id = str(o?.id), revision = nat(o?.revision), at = str(o?.at), channel = str(o?.channel), logicalId = str(o?.logicalId);
  const state = str(o?.state), reason = str(o?.reason);
  if (!o || !id || revision === null || !at || !channel || !logicalId || !state || reason === null) return null;
  return {
    id, revision, at, source: readRef(o.source), target: readRef(o.target), channel, logicalId, state, reason,
    actions: strs(o.actions).filter((a): a is IsolationAction => (ISOLATION_ACTIONS as readonly string[]).includes(a)),
    expiresAt: str(o.expiresAt),
  };
}
export function readIsolation(v: unknown): Isolation | null {
  const o = obj(v), head = readHead(o?.head), rows = obj(o?.rows);
  if (!head || !rows || !Array.isArray(rows.items)) return null;
  return { head, rows: { items: list(rows.items, readIsolationRow), nextCursor: readCursor(rows.nextCursor) } };
}
export function readResolved(v: unknown): Resolved | null {
  const o = obj(v), head = readHead(o?.head), replayed = bool(o?.replayed);
  if (!head || replayed === null || !Array.isArray(o?.items)) return null;
  return {
    head, replayed,
    items: list(o!.items, (x) => { const i = obj(x), id = str(i?.id), revision = nat(i?.revision), outcome = str(i?.outcome); return id && revision !== null && outcome ? { id, revision, outcome, reason: str(i?.reason) } : null; }),
  };
}
export function readCard(v: unknown): Card | null {
  const o = obj(v), id = str(o?.id), revision = nat(o?.revision), logicalId = str(o?.logicalId), generation = nat(o?.generation);
  const state = str(o?.state), audience = str(o?.audience), reason = str(o?.reason);
  if (!o || !id || revision === null || !logicalId || generation === null || !state || !audience || reason === null) return null;
  return {
    id, revision, logicalId, generation, state, audience, reason, nextAt: str(o.nextAt),
    actions: strs(o.actions).filter((a): a is CardAction => (CARD_ACTIONS as readonly string[]).includes(a)),
    candidates: list(o.candidates, readRef),
  };
}
export function readCards(v: unknown): Page<Card> | null {
  const o = obj(v);
  return o && Array.isArray(o.items) ? { items: list(o.items, readCard), nextCursor: readCursor(o.nextCursor) } : null;
}
export function readActResult(v: unknown): ActResult | null {
  const o = obj(v), card = readCard(o?.card), replayed = bool(o?.replayed);
  return card && replayed !== null ? { card, replayed } : null;
}

// ── Request checks and bodies (main builds every body from known fields only) ──

const utf8 = (s: string) => new TextEncoder().encode(s).length;
/** An id, name or tag as the host accepts it: trimmed, non-empty, ≤ 160 UTF-8 bytes, no control characters. */
export const isWorkModeText = (v: unknown): v is string =>
  typeof v === "string" && v.trim() === v && v !== "" && utf8(v) <= WORK_MODE_LIMITS.text && !/[\u0000-\u001f\u007f-\u009f]/.test(v);
/** An opaque id carried in a path segment or query (cursor, event id, card id). */
export const isOpaque = (v: unknown, max: number = WORK_MODE_LIMITS.cursor): v is string => typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v);
/** A dot segment would be folded away when the URL is built: a path segment is never one. */
const dotSegment = (v: string) => v === "." || v === "..";
export const isProjectId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[/\\?#\s]/.test(v) && !dotSegment(v);
/** An opaque id carried as one path segment (event id, card id): it stays that one segment. */
export const isPathSegment = (v: unknown, max: number = 256): v is string => isOpaque(v, max) && !dotSegment(v);
const isNat = (v: unknown): v is number => nat(v) !== null;
const isU32 = (v: unknown): v is number => isNat(v) && v <= 0xffffffff;
const isI32 = (v: unknown): v is number => int(v) !== null && (v as number) >= -0x80000000 && (v as number) <= 0x7fffffff;

/** A whole fence (revision, roster: naturals; Director term: a natural or an explicit null), copied; anything less: null. */
export function fenceBody(f: Fence | null | undefined): Fence | null {
  if (!f || !isNat(f.expectedRevision) || !isNat(f.expectedRoster) || !(f.expectedDirectorEpoch === null || isNat(f.expectedDirectorEpoch))) return null;
  return { expectedRevision: f.expectedRevision, expectedRoster: f.expectedRoster, expectedDirectorEpoch: f.expectedDirectorEpoch };
}
function writeBody(w: Write): Write | null {
  const f = fenceBody(w);
  return f && isWorkModeText(w.actionId) ? { ...f, actionId: w.actionId } : null;
}
function versionRefBody(v: VersionRef): VersionRef | null {
  return v && isWorkModeText(v.id) && isNat(v.revision) && v.revision > 0 ? { id: v.id, revision: v.revision } : null;
}
function selectorBody(s: Selector): Selector | null {
  if (s === "any") return "any";
  if (!s || typeof s !== "object") return null;
  if ("session" in s) return s.session && isWorkModeText(s.session.host) && isWorkModeText(s.session.id) ? { session: { host: s.session.host, id: s.session.id } } : null;
  if ("role" in s) return oneOf(ROLES, s.role) ? { role: s.role } : null;
  if ("relation" in s) return oneOf(RELATIONS, s.relation) ? { relation: s.relation } : null;
  if ("group" in s) { const g = versionRefBody(s.group); return g ? { group: g } : null; }
  return null;
}
function enumSet<T extends string>(all: readonly T[], v: unknown): T[] | null {
  return Array.isArray(v) && v.every((x) => oneOf(all, x)) ? [...new Set(v as T[])] : null;
}
function textSet(v: unknown): string[] | null {
  return Array.isArray(v) && v.length <= WORK_MODE_LIMITS.set && v.every(isWorkModeText) ? [...new Set(v as string[])] : null;
}
function conditionsBody(c: Conditions): Conditions | null {
  if (!c || typeof c !== "object") return null;
  const out: Conditions = {};
  if (c.channels !== undefined) { const s = enumSet(WORK_MODE_CHANNELS, c.channels); if (!s) return null; out.channels = s; }
  if (c.addresses !== undefined) { const s = enumSet(ADDRESSES, c.addresses); if (!s) return null; out.addresses = s; }
  if (c.availability !== undefined) { const s = enumSet(AVAILABILITIES, c.availability); if (!s) return null; out.availability = s; }
  for (const k of ["categories", "tagsAll", "tagsAny", "tagsNone"] as const) {
    if (c[k] === undefined) continue;
    const s = textSet(c[k]);
    if (!s) return null;
    out[k] = s;
  }
  for (const k of ["minQueue", "maxQueue"] as const) {
    if (c[k] === undefined) continue;
    if (c[k] !== null && !isU32(c[k])) return null;
    out[k] = c[k];
  }
  return out;
}
function actionsBody(a: Actions): Actions | null {
  if (!a || typeof a !== "object") return null;
  const out: Actions = {};
  const plain = <K extends "delivery" | "wake" | "join">(k: K, all: readonly string[]) => {
    const x = a[k];
    if (x === undefined) return true;
    if (x !== null && !all.includes(x as string)) return false;
    out[k] = x;
    return true;
  };
  if (!plain("delivery", DELIVERIES) || !plain("wake", WAKES) || !plain("join", JOINS)) return null;
  if (a.destination !== undefined) {
    if (a.destination === null || a.destination === "normal") out.destination = a.destination;
    else { const p = typeof a.destination === "object" && versionRefBody(a.destination.pool); if (!p) return null; out.destination = { pool: p }; }
  }
  if (a.escalation !== undefined) {
    if (a.escalation === null || a.escalation === "normal" || a.escalation === "never") out.escalation = a.escalation;
    else { const p = typeof a.escalation === "object" && versionRefBody(a.escalation.plan); if (!p) return null; out.escalation = { plan: p }; }
  }
  return out;
}
function ruleBody(r: Rule): Rule | null {
  if (!r || !isWorkModeText(r.id) || !isWorkModeText(r.name) || typeof r.enabled !== "boolean" || !oneOf(DIRECTIONS, r.direction) || !isI32(r.priority) || !isU32(r.order)) return null;
  const source = selectorBody(r.source), target = selectorBody(r.target), when = conditionsBody(r.when), then = actionsBody(r.then);
  return source && target && when && then ? { id: r.id, name: r.name, enabled: r.enabled, direction: r.direction, source, target, priority: r.priority, order: r.order, when, then } : null;
}
function nodeBody(n: PolicyNode): PolicyNode | null {
  if (!n || !oneOf(NODE_STATES, n.state)) return null;
  if (n.subject === "director") return { subject: "director", state: n.state };
  return n.subject && typeof n.subject === "object" && isWorkModeText(n.subject.session) ? { subject: { session: n.subject.session }, state: n.state } : null;
}
/** The policy rebuilt from known fields only; null when it is not a v1 policy the host could accept in shape. */
export function policyBody(p: Policy): Policy | null {
  if (!p || p.schema !== 1 || !isWorkModeText(p.id) || !isWorkModeText(p.name) || !Array.isArray(p.nodes) || !Array.isArray(p.rules)) return null;
  if (p.nodes.length > WORK_MODE_LIMITS.nodes || p.rules.length > WORK_MODE_LIMITS.rules) return null;
  const nodes = p.nodes.map(nodeBody), rules = p.rules.map(ruleBody);
  if (nodes.some((n) => !n) || rules.some((r) => !r)) return null;
  const out: Policy = { schema: 1, id: p.id, name: p.name, nodes: nodes as PolicyNode[], rules: rules as Rule[] };
  return utf8(JSON.stringify(out)) <= WORK_MODE_LIMITS.policyBytes ? out : null;
}
export function commandBody(c: Command): Command | null {
  const w = c && writeBody(c);
  if (!w) return null;
  if (c.change === "disable") return { ...w, change: "disable" };
  if (c.change && typeof c.change === "object" && "activate" in c.change) return isNat(c.change.activate?.version) ? { ...w, change: { activate: { version: c.change.activate.version } } } : null;
  if (c.change && typeof c.change === "object" && "save" in c.change) { const p = policyBody(c.change.save); return p ? { ...w, change: { save: p } } : null; }
  return null;
}
function refBody(r: Ref): Ref | null {
  return r && isWorkModeText(r.host) && isWorkModeText(r.session) ? { host: r.host, session: r.session } : null;
}
function sampleBody(s: Sample): Sample | null {
  if (!s || !isWorkModeText(s.key)) return null;
  if ("eventId" in s) return isOpaque(s.eventId, 256) ? { key: s.key, eventId: s.eventId } : null;
  const source = refBody(s.source), target = refBody(s.target);
  if (!source || !target || !oneOf(WORK_MODE_CHANNELS, s.channel) || !oneOf(ADDRESSES, s.address)) return null;
  const out: Sample = { key: s.key, source, target, channel: s.channel, address: s.address };
  if (s.category !== undefined) { if (!isWorkModeText(s.category)) return null; out.category = s.category; }
  if (s.tags !== undefined) { const t = textSet(s.tags); if (!t) return null; out.tags = t; }
  for (const k of ["wake", "ifBusyFail"] as const) { if (s[k] !== undefined) { if (typeof s[k] !== "boolean") return null; out[k] = s[k]; } }
  if (s.hypothetical !== undefined) {
    const h = s.hypothetical, hy: NonNullable<typeof out.hypothetical> = {};
    if (!h || typeof h !== "object") return null;
    if (h.availability !== undefined) { if (!oneOf(AVAILABILITIES, h.availability)) return null; hy.availability = h.availability; }
    if (h.queued !== undefined) { if (!isU32(h.queued)) return null; hy.queued = h.queued; }
    out.hypothetical = hy;
  }
  return out;
}
export function previewBody(p: Preview): Preview | null {
  const f = p && fenceBody(p);
  if (!f || !Array.isArray(p.samples) || p.samples.length > WORK_MODE_LIMITS.samples) return null;
  let candidate: Candidate | null = null;
  if (p.candidate === "current" || p.candidate === "disable") candidate = p.candidate;
  else if (p.candidate && typeof p.candidate === "object" && "version" in p.candidate) candidate = isNat(p.candidate.version) ? { version: p.candidate.version } : null;
  else if (p.candidate && typeof p.candidate === "object" && "draft" in p.candidate) { const d = policyBody(p.candidate.draft); candidate = d ? { draft: d } : null; }
  const samples = p.samples.map(sampleBody);
  if (!candidate || samples.some((s) => !s) || new Set(p.samples.map((s) => s.key)).size !== p.samples.length) return null;
  return { ...f, candidate, samples: samples as Sample[] };
}
export function resolveBody(r: Resolve): Resolve | null {
  const w = r && writeBody(r);
  if (!w || !Array.isArray(r.items) || r.items.length < WORK_MODE_LIMITS.resolveMin || r.items.length > WORK_MODE_LIMITS.resolveMax) return null;
  if (new Set(r.items.map((i) => i?.id)).size !== r.items.length) return null;
  const items = r.items.map((i) => (i && isOpaque(i.id, 256) && isNat(i.expectedItemRevision) && oneOf(ISOLATION_ACTIONS, i.action) ? { id: i.id, expectedItemRevision: i.expectedItemRevision, action: i.action } : null));
  return items.some((i) => !i) ? null : { ...w, items: items as Resolve["items"] };
}
export function actBody(a: Act): Act | null {
  const w = a && writeBody(a);
  if (!w || !isNat(a.expectedCardRevision) || !isNat(a.expectedGeneration) || !oneOf(CARD_ACTIONS, a.action)) return null;
  const out: Act = { ...w, expectedCardRevision: a.expectedCardRevision, expectedGeneration: a.expectedGeneration, action: a.action };
  if (a.action === "assign") { const t = refBody(a.target as Ref); if (!t || a.until !== undefined) return null; out.target = t; }
  else if (a.action === "wait") { if (!isOpaque(a.until, 64) || a.target !== undefined) return null; out.until = a.until; }
  else if (a.target !== undefined || a.until !== undefined) return null;
  return out;
}
/** A JSON body within the host's 600 KiB. */
export const bodyFits = (body: unknown): boolean => utf8(JSON.stringify(body)) <= WORK_MODE_LIMITS.bodyBytes;
