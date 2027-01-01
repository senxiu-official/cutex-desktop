// 项目议程 (owner-approved 2026-12-11; design docs/design/agenda-module.md, contract docs/design/agenda-api.md v2,
// host capability `project-agendas-v1`). The host that owns a project keeps its agendas (title, goal, a one-line status
// with its time and author, Markdown notes, references, the delegations filed under it) and a per-project switch; the
// desktop renders them. Main reads every Management v2 reply with the readers below (host JSON → these records), so
// the renderer gets checked records and unknown codes kept raw; requests are checked here before they leave main.

import { ARTIFACT_REF, type ArtifactAudience } from "./artifactStore";

export const PROJECT_AGENDAS_FEATURE = "project-agendas-v1";
export const ARTIFACT_AGENDA_FEATURE = "artifact-agenda";
/** The host pins, unpins and moves one agenda at a time over the project's whole pin order (pin / unpin / movePin). */
export const AGENDA_PIN_OPS_FEATURE = "project-agenda-pin-ops-v1";
/** The host event: an agenda (or the project's switch) changed; `{projectId, agendaId?, revision}`, a re-read cue only. */
export const AGENDA_CHANGED_EVENT = "cutex/projectAgenda/changed";

/** Bounds (characters; the host checks again). `lookupMax`: askRefs per lookup call (contract: 100). */
export const AGENDA_LIMITS = { title: 80, goal: 240, statusLine: 240, notesSoftBytes: 2048, notesBytes: 16384, refLabel: 80, refPath: 8192, refTargetId: 256, refs: 64, pageMax: 100, lookupMax: 100, id: 160, pins: 100 } as const;
/** `statusStale`: the status line was written this many full days ago (contract: by `statusAsOf` only). */
export const AGENDA_STALE_DAYS = 7;

export type AgendaState = "open" | "paused" | "closed";
export const AGENDA_STATES: readonly AgendaState[] = ["open", "paused", "closed"];
/** Who wrote a status line or closed an agenda: the owner, the system, or an agent by its stable ID. An unknown role keeps its code. */
export type AgendaRole = "owner" | "system" | "director" | "deputy" | "assistant" | "agent" | (string & {});
export interface AgendaActor { role: AgendaRole; id: string | null; name: string | null }

/** `counts.byState`: one bucket per delegation. `other`: the host's `unknown` total; `unknown`: buckets this version does not know, by raw code. */
export interface AgendaCounts {
  queued: number;
  running: number;
  awaiting: number;
  ended: number;
  interrupted: number;
  other: number;
  unknown: Record<string, number>;
}
/** `projectionState`: complete; catching up; partial (the counts are what could be verified). */
export type AgendaProjection = "complete" | "catchingUp" | "partial" | (string & {});

export interface AgendaAskRef { hostId: string; askId: string }

export interface AgendaResultRef {
  hostId: string;
  askId: string;
  title: string;
  preview: string | null;
  at: string;
  answerRevision: number;
}

/** A list row (`GET /agendas`): no notes and no references, only their count. */
export interface AgendaSummary {
  agendaId: string;
  title: string;
  goal: string;
  state: AgendaState | (string & {});
  statusLine: string | null;
  statusAsOf: string | null;
  statusBy: AgendaActor | null;
  closedBy: AgendaActor | null;
  closedAt: string | null;
  /** Pinned ones first in this order (the host's, shared across devices); null = not pinned. */
  pinOrder: number | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
  refCount: number;
  counts: AgendaCounts;
  /** Partial projection: the verified total (the sum of the counts); null = complete. */
  verified: number | null;
  lastActivityAt: string | null;
  inactiveDays: number | null;
  latestResult: AgendaResultRef | null;
  /** A result came after the status line was written. */
  newerActivity: boolean;
  /** The status line is AGENDA_STALE_DAYS or more full days old. */
  statusStale: boolean;
  projection: AgendaProjection;
  /** What the reader may do to this agenda (update, setState, attach, refs). */
  allowedActions: string[];
  /**
   * A shared viewer's (or an observing assistant's) summary view: the host sent only id, title, state and status line.
   * Notes, references, the timeline and counts are not part of it (their reads answer 403).
   */
  limited: boolean;
}

export type AgendaRefKind = "file" | "artifact" | "service" | "delegation" | "url";
export type AgendaRefTarget =
  | { kind: "file"; hostId: string; absolutePath: string }
  | { kind: "artifact"; hostId: string; artifactId: string; version: number | "latest" }
  | { kind: "service"; hostId: string; slug: string }
  | { kind: "delegation"; hostId: string; askId: string }
  | { kind: "url"; url: string }
  /** A kind this version does not know: shown with its code, never opened. */
  | { kind: "other"; code: string };
export type AgendaKnownRefTarget = Exclude<AgendaRefTarget, { kind: "other" }>;
export interface AgendaRef {
  refId: string;
  label: string;
  target: AgendaRefTarget;
  /** Only an artifact with a known audience. Legacy and other references have none. */
  audience?: ArtifactAudience;
}

export interface AgendaDetail extends AgendaSummary {
  /** Markdown; "" when the host has none (null). */
  notes: string;
  refs: AgendaRef[];
}

/** One event of an agenda's history (`GET /{agendaId}/events`), most recent first. */
export interface AgendaEvent {
  seq: number;
  /** create, update, setState, refs, attach, detach, undo, approvalSelection, delegationChanged, delegationAccepted, delegationReturned…; unknown kept raw. */
  kind: string;
  at: string;
  /** A stable agent ID, `owner` or `system`. */
  actor: string;
  askRef: AgendaAskRef | null;
  title: string | null;
  /** returned / accepted / reviewed / activated, only when the source says so. */
  milestone: string | null;
  answerRevision: number | null;
}
export interface AgendaEvents {
  events: AgendaEvent[];
  nextCursor: string | null;
}

export interface AgendaList {
  /** The host's own name (askRefs on it carry this hostId). */
  hostName: string | null;
  items: AgendaSummary[];
  nextCursor: string | null;
  asOf: string;
  projection: AgendaProjection;
  /** Project-level actions (create, setPinOrder). */
  allowedActions: string[];
  /** The pin-order version (setPinOrder's `expectedOrderRevision`). */
  orderRevision: number;
  /**
   * project-agenda-pin-ops-v1, the owner's view: the project's whole pin order (every state, not paged), read with
   * `items` and `orderRevision`. null: the host did not send it (an older host): not an empty order.
   */
  pinned: string[] | null;
}

/** `GET /agenda-settings`: the owner's choice, the trial default, what applies, its revision. */
export type AgendaChoice = "inherit" | "on" | "off";
export interface AgendaSettings {
  /** The host's own name: askRefs to delegations on this host use it. */
  hostName: string | null;
  choice: AgendaChoice;
  defaultEnabled: boolean;
  effectiveEnabled: boolean;
  revision: number;
  /** `allowedActions` has `setChoice` (the owner, full access, an active project). */
  canChange: boolean;
}

/** `POST /lookup`: one delegation's agenda (null: not filed) and its binding revision (0 before the first attach). */
export interface AgendaLookupItem {
  hostId: string;
  askId: string;
  agenda: { agendaId: string; title: string; statusLine: string | null; statusAsOf: string | null; statusStale: boolean; refCount: number } | null;
  /** explicit (filed on this delegation) | inherited (from its root) | none; an unknown code kept. */
  source: string;
  bindingRevision: number;
}

/** A references change (`refs` op): add (the host issues the refId), edit a label, remove, reorder all. */
export type AgendaRefChange =
  | { type: "add"; label: string; target: AgendaKnownRefTarget }
  | { type: "edit"; refId: string; label: string }
  | { type: "remove"; refId: string }
  | { type: "reorder"; refIds: string[] };

/** `POST /actions`. `actionId` makes a replay of the same request return the first receipt. */
export type AgendaAction =
  | { op: "create"; actionId: string; title: string; goal: string; statusLine?: string; notes?: string }
  | { op: "update"; actionId: string; agendaId: string; expectedRevision: number; title?: string; goal?: string; statusLine?: string | null; notes?: string | null }
  | { op: "setState"; actionId: string; agendaId: string; expectedRevision: number; state: AgendaState }
  | { op: "refs"; actionId: string; agendaId: string; expectedRevision: number; change: AgendaRefChange }
  | { op: "attach"; actionId: string; agendaId: string; askRef: AgendaAskRef; expectedBindingRevision: number }
  | { op: "detach"; actionId: string; agendaId: string; askRef: AgendaAskRef; expectedBindingRevision: number }
  | { op: "attach" | "detach"; actionId: string; agendaId: string; artifactId: string; expectedRevision: number }
  | { op: "undo"; actionId: string; undoActionId: string; expectedBindingRevision: number }
  | { op: "setPinOrder"; actionId: string; agendaIds: string[]; expectedOrderRevision: number }
  // project-agenda-pin-ops-v1: one agenda against the project's whole order (no expected order revision: the host
  // checks the target's own state). A move goes next to a pinned anchor (before / after) or one place (step).
  | { op: "pin"; actionId: string; agendaId: string; position?: "start" | "end" }
  | { op: "unpin"; actionId: string; agendaId: string }
  | { op: "movePin"; actionId: string; agendaId: string; before: string }
  | { op: "movePin"; actionId: string; agendaId: string; after: string }
  | { op: "movePin"; actionId: string; agendaId: string; step: -1 | 1 };
export type AgendaActionOp = AgendaAction["op"];
export const AGENDA_ACTION_OPS: readonly AgendaActionOp[] = ["create", "update", "setState", "refs", "attach", "detach", "undo", "setPinOrder", "pin", "unpin", "movePin"];

/** The receipt: what changed and its new versions; the desktop re-reads what it shows. */
export interface AgendaActionResult {
  actionId: string;
  op: string;
  agendaId: string | null;
  revision: number | null;
  /** attach / detach / undo. */
  bindingRevision: number | null;
  askRef: AgendaAskRef | null;
  previousAgendaId: string | null;
  /** setPinOrder, pin, unpin, movePin. */
  orderRevision: number | null;
  /** pin, unpin, movePin: the project's whole pin order after it (null: not sent). */
  pinned: string[] | null;
}

/** A binding conflict's details (409 `revision_conflict`): the delegation's current agenda and binding revision. */
export interface AgendaBindingConflict { agendaId: string | null; bindingRevision: number }

/**
 * The approval's `agendaSelection` (agenda-api v4): filed (agendaId null = 不归入); `pending` — the delegation is not
 * bound yet and the host binds it later from its record (a changed event follows); or the filing's own refusal while
 * the approval stands, with the delegation's current agenda and binding revision when the host sends them.
 */
export type AgendaApprovalSelection =
  | { ok: true; pending: false; agendaId: string | null; askRef: AgendaAskRef | null; bindingRevision: number }
  | { ok: true; pending: true }
  | { ok: false; code: string; agendaId: string | null; bindingRevision: number | null };

// ── Readers: a host reply → a checked record (null when malformed). ──

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const nonEmpty = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const int = (v: unknown, def = 0): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : def);
const intOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** `statusBy` / `actor`: an ID string, `owner` or `system`. */
export function readActorId(v: unknown): AgendaActor | null {
  const id = nonEmpty(v);
  if (!id) return null;
  if (id === "owner" || id === "system") return { role: id, id: null, name: null };
  return { role: "agent", id, name: null };
}

export function readAskRef(v: unknown): AgendaAskRef | null {
  if (!isObj(v)) return null;
  const hostId = nonEmpty(v.hostId), askId = nonEmpty(v.askId);
  return hostId && askId ? { hostId, askId } : null;
}

const KNOWN_COUNTS: Record<string, keyof Omit<AgendaCounts, "unknown">> = { queued: "queued", running: "running", awaitingAcceptance: "awaiting", ended: "ended", interrupted: "interrupted", unknown: "other" };
export function readCounts(v: unknown): AgendaCounts {
  const o = isObj(v) && isObj(v.byState) ? v.byState : {};
  const c: AgendaCounts = { queued: 0, running: 0, awaiting: 0, ended: 0, interrupted: 0, other: 0, unknown: {} };
  for (const [key, n] of Object.entries(o)) {
    if (int(n) <= 0) continue;
    const known = KNOWN_COUNTS[key];
    if (known) c[known] = int(n);
    else c.unknown[key] = int(n);
  }
  return c;
}
const countSum = (c: AgendaCounts) => c.queued + c.running + c.awaiting + c.ended + c.interrupted + c.other + Object.values(c.unknown).reduce((a, b) => a + b, 0);

function readResult(v: unknown): AgendaResultRef | null {
  if (!isObj(v)) return null;
  const ref = readAskRef(v.askRef);
  return ref ? { ...ref, title: str(v.title) ?? "", preview: str(v.preview), at: str(v.at) ?? "", answerRevision: int(v.answerRevision) } : null;
}

export function readSummary(v: unknown): AgendaSummary | null {
  if (!isObj(v)) return null;
  const agendaId = nonEmpty(v.agendaId);
  const title = str(v.title);
  if (!agendaId || title === null) return null;
  const counts = readCounts(v.counts);
  const projection = nonEmpty(v.projectionState) ?? "complete";
  const closedRole = nonEmpty(v.closedByRole), closedId = nonEmpty(v.closedById);
  return {
    agendaId, title,
    goal: str(v.goal) ?? "",
    state: nonEmpty(v.state) ?? "open",
    statusLine: str(v.statusLine) || null,
    statusAsOf: str(v.statusAsOf),
    statusBy: readActorId(v.statusBy),
    closedBy: closedRole || closedId ? { role: closedRole ?? (closedId === "owner" ? "owner" : "agent"), id: closedId === "owner" ? null : closedId, name: null } : null,
    closedAt: str(v.closedAt),
    pinOrder: typeof v.pinOrder === "number" && Number.isFinite(v.pinOrder) ? v.pinOrder : null,
    createdAt: str(v.createdAt) ?? "",
    updatedAt: str(v.updatedAt) ?? "",
    revision: int(v.revision),
    refCount: int(v.refCount),
    counts,
    verified: projection === "partial" || projection === "catchingUp" ? countSum(counts) : null,
    lastActivityAt: str(v.lastActivityAt),
    inactiveDays: intOrNull(v.inactiveDays),
    latestResult: readResult(v.latestResult),
    newerActivity: v.newerActivity === true,
    statusStale: v.statusStale === true,
    projection,
    allowedActions: strs(v.allowedActions),
    limited: !("revision" in v) && !("counts" in v),
  };
}

export function readRefTarget(kindValue: unknown, v: unknown): AgendaRefTarget | null {
  const kind = nonEmpty(kindValue);
  if (!kind) return null;
  if (!isObj(v)) return { kind: "other", code: kind };
  switch (kind) {
    case "file": { const hostId = nonEmpty(v.hostId), absolutePath = nonEmpty(v.absolutePath); return hostId && absolutePath ? { kind, hostId, absolutePath } : null; }
    case "artifact": {
      const hostId = nonEmpty(v.hostId), artifactId = nonEmpty(v.artifactId);
      const version = v.version;
      return hostId && artifactId && (version === "latest" || (typeof version === "number" && Number.isSafeInteger(version) && version > 0))
        ? { kind, hostId, artifactId, version } : null;
    }
    case "service": { const hostId = nonEmpty(v.hostId), slug = nonEmpty(v.slug); return hostId && slug ? { kind, hostId, slug } : null; }
    case "delegation": { const hostId = nonEmpty(v.hostId), askId = nonEmpty(v.askId); return hostId && askId ? { kind, hostId, askId } : null; }
    case "url": { const url = nonEmpty(v.url); return url && isHttpUrl(url) ? { kind, url } : null; }
    default: return { kind: "other", code: kind };
  }
}

export const isHttpUrl = (url: string): boolean => {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

export function readRef(v: unknown): AgendaRef | null {
  if (!isObj(v)) return null;
  const refId = nonEmpty(v.refId);
  const target = readRefTarget(v.kind, v.target);
  if (!refId || !target) return null;
  const ref: AgendaRef = { refId, label: str(v.label) ?? "", target };
  if (target.kind === "artifact" && (v.audience === "owner" || v.audience === "team")) ref.audience = v.audience;
  return ref;
}

/** `GET /{agendaId}`: `{agenda: …}` (a bare row is read too). */
export function readDetail(v: unknown): AgendaDetail | null {
  const row = isObj(v) && isObj(v.agenda) ? v.agenda : v;
  const base = readSummary(row);
  if (!base || !isObj(row)) return null;
  const refs = Array.isArray(row.refs) ? row.refs.map(readRef).filter((r): r is AgendaRef => !!r) : [];
  return { ...base, refCount: Math.max(base.refCount, refs.length), notes: str(row.notes) ?? "", refs };
}

export function readList(v: unknown): AgendaList | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  return {
    hostName: nonEmpty(v.hostId),
    items: v.items.map(readSummary).filter((x): x is AgendaSummary => !!x),
    nextCursor: nonEmpty(v.nextCursor),
    asOf: str(v.asOf) ?? "",
    projection: nonEmpty(v.projectionState) ?? "complete",
    allowedActions: strs(v.allowedActions),
    orderRevision: int(v.orderRevision),
    pinned: pinnedOf(v.pinned),
  };
}

/** A whole pin order: distinct agenda ids (anything else: not known). */
function pinnedOf(v: unknown): string[] | null {
  if (!Array.isArray(v) || !v.every(isAgendaId) || new Set(v).size !== v.length) return null;
  return [...v];
}

export function readEvent(v: unknown): AgendaEvent | null {
  if (!isObj(v) || typeof v.seq !== "number") return null;
  const kind = nonEmpty(v.kind);
  if (!kind) return null;
  return { seq: v.seq, kind, at: str(v.at) ?? "", actor: str(v.actor) ?? "", askRef: readAskRef(v.askRef), title: str(v.title), milestone: nonEmpty(v.milestone), answerRevision: intOrNull(v.answerRevision) };
}

export function readEvents(v: unknown): AgendaEvents | null {
  if (!isObj(v) || !Array.isArray(v.events)) return null;
  return { events: v.events.map(readEvent).filter((x): x is AgendaEvent => !!x), nextCursor: nonEmpty(v.nextCursor) };
}

export function readSettings(v: unknown): AgendaSettings | null {
  if (!isObj(v)) return null;
  const choice = v.choice === "on" || v.choice === "off" || v.choice === "inherit" ? v.choice : null;
  if (!choice || typeof v.effectiveEnabled !== "boolean") return null;
  return { hostName: nonEmpty(v.hostId), choice, defaultEnabled: v.defaultEnabled === true, effectiveEnabled: v.effectiveEnabled, revision: int(v.revision), canChange: strs(v.allowedActions).includes("setChoice") };
}

const staleAt = (iso: string | null, now: number) => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) && now - ms >= AGENDA_STALE_DAYS * 86_400_000;
};

export function readLookupItem(v: unknown, now = Date.now()): AgendaLookupItem | null {
  if (!isObj(v)) return null;
  const ref = readAskRef(v.askRef);
  const agendaId = nonEmpty(v.agendaId);
  if (!ref) return null;
  const statusAsOf = str(v.statusAsOf);
  return {
    ...ref,
    agenda: agendaId ? { agendaId, title: str(v.title) ?? "", statusLine: str(v.statusLine) || null, statusAsOf, statusStale: staleAt(statusAsOf, now), refCount: int(v.refCount) } : null,
    source: nonEmpty(v.source) ?? (agendaId ? "explicit" : "none"),
    bindingRevision: int(v.bindingRevision),
  };
}

/** `POST /lookup`: only the filed ones come back; every asked ref gets a row (not filed: agenda null, revision 0). */
export function readLookup(v: unknown, asked: readonly AgendaAskRef[], now = Date.now()): AgendaLookupItem[] | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const found = new Map<string, AgendaLookupItem>();
  for (const item of v.items) {
    const row = readLookupItem(item, now);
    if (row) found.set(`${row.hostId}\n${row.askId}`, row);
  }
  return asked.map((a) => found.get(`${a.hostId}\n${a.askId}`) ?? { ...a, agenda: null, source: "none", bindingRevision: 0 });
}

export function readActionResult(v: unknown, actionId: string): AgendaActionResult | null {
  if (!isObj(v)) return null;
  return {
    actionId: nonEmpty(v.actionId) ?? actionId,
    op: nonEmpty(v.op) ?? "",
    agendaId: nonEmpty(v.agendaId),
    revision: intOrNull(v.revision),
    bindingRevision: intOrNull(v.bindingRevision),
    askRef: readAskRef(v.askRef),
    previousAgendaId: nonEmpty(v.previousAgendaId),
    orderRevision: intOrNull(v.orderRevision),
    pinned: pinnedOf(v.pinned),
  };
}

/** A 409's `details` for a binding: `{agendaId, bindingRevision}`. */
export function readBindingConflict(v: unknown): AgendaBindingConflict | null {
  if (!isObj(v) || typeof v.bindingRevision !== "number") return null;
  return { agendaId: nonEmpty(v.agendaId), bindingRevision: int(v.bindingRevision) };
}

/** The approval reply's `agendaSelection` (absent: nothing chosen, the inherited filing kept). */
export function readApprovalSelection(v: unknown): AgendaApprovalSelection | null {
  if (!isObj(v)) return null;
  if (typeof v.code === "string") return { ok: false, code: v.code, agendaId: nonEmpty(v.agendaId), bindingRevision: intOrNull(v.bindingRevision) };
  if (v.state === "pending") return { ok: true, pending: true };
  if (typeof v.bindingRevision !== "number") return null;
  return { ok: true, pending: false, agendaId: nonEmpty(v.agendaId), askRef: readAskRef(v.askRef), bindingRevision: int(v.bindingRevision) };
}

// ── Request checks (main refuses a malformed renderer request before it leaves). ──

const ID = /^[A-Za-z0-9._:-]{1,160}$/;
export const isAgendaId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const chars = (s: string) => [...s].length;
const line = (v: unknown, max: number) => typeof v === "string" && !/[\u0000-\u001f\u007f]/.test(v) && v.trim() !== "" && chars(v.trim()) <= max;
const rev = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;
const isAskRef = (v: unknown): v is AgendaAskRef => isObj(v) && Object.keys(v).every((k) => k === "hostId" || k === "askId") && isAgendaId(v.hostId) && isAgendaId(v.askId);

function checkTarget(t: unknown): boolean {
  if (!isObj(t)) return false;
  const r = readRefTarget(t.kind, t);
  if (!r || r.kind === "other") return false;
  // The host's hard limits (agenda-api.md v3): paths and URLs 8192, other target ids 256 (counted in Unicode scalars).
  const n = (s: string) => [...s].length;
  switch (r.kind) {
    case "file": return n(r.absolutePath) <= AGENDA_LIMITS.refPath && n(r.hostId) <= AGENDA_LIMITS.refTargetId;
    case "url": return n(r.url) <= AGENDA_LIMITS.refPath;
    // The generic refs/add route accepts only fixed versions. Following uses attach.
    case "artifact": return r.version !== "latest" && n(r.hostId) <= AGENDA_LIMITS.refTargetId && n(r.artifactId) <= AGENDA_LIMITS.refTargetId;
    case "service": return n(r.hostId) <= AGENDA_LIMITS.refTargetId && n(r.slug) <= AGENDA_LIMITS.refTargetId;
    case "delegation": return n(r.hostId) <= AGENDA_LIMITS.refTargetId && n(r.askId) <= AGENDA_LIMITS.refTargetId;
  }
  return false;
}

/** A renderer action that may go to the host: known op, ids, bounds (the host checks authority and revisions). */
export function checkAgendaAction(a: unknown): a is AgendaAction {
  if (!isObj(a) || typeof a.op !== "string" || !(AGENDA_ACTION_OPS as readonly string[]).includes(a.op) || !isAgendaId(a.actionId)) return false;
  const optLine = (k: string, max: number, nullable = false) => a[k] === undefined || (nullable && a[k] === null) || line(a[k], max);
  const notes = (nullable: boolean) => a.notes === undefined || (nullable && a.notes === null) || (typeof a.notes === "string" && new TextEncoder().encode(a.notes).length <= AGENDA_LIMITS.notesBytes);
  switch (a.op) {
    case "create": return line(a.title, AGENDA_LIMITS.title) && line(a.goal, AGENDA_LIMITS.goal) && optLine("statusLine", AGENDA_LIMITS.statusLine) && notes(false);
    case "update": return isAgendaId(a.agendaId) && rev(a.expectedRevision) && optLine("title", AGENDA_LIMITS.title) && optLine("goal", AGENDA_LIMITS.goal) && optLine("statusLine", AGENDA_LIMITS.statusLine, true) && notes(true);
    case "setState": return isAgendaId(a.agendaId) && rev(a.expectedRevision) && (AGENDA_STATES as readonly unknown[]).includes(a.state);
    case "attach": case "detach":
      if (!isAgendaId(a.agendaId)) return false;
      // A bare artifact id would also detach every fixed version. A row action is always version-specific.
      if ("artifactId" in a) return !("askRef" in a) && !("expectedBindingRevision" in a)
        && typeof a.artifactId === "string" && ARTIFACT_REF.test(a.artifactId) && rev(a.expectedRevision);
      return isAskRef(a.askRef) && rev(a.expectedBindingRevision);
    case "undo": return isAgendaId(a.undoActionId) && rev(a.expectedBindingRevision);
    case "pin": return isAgendaId(a.agendaId) && (a.position === undefined || a.position === "start" || a.position === "end");
    case "unpin": return isAgendaId(a.agendaId);
    case "movePin": {
      if (!isAgendaId(a.agendaId)) return false;
      const ways = ["before", "after", "step"].filter((k) => a[k] !== undefined);
      if (ways.length !== 1) return false;
      if (a.step !== undefined) return a.step === -1 || a.step === 1;
      const anchor = a.before ?? a.after;
      return isAgendaId(anchor) && anchor !== a.agendaId;
    }
    case "setPinOrder": return Array.isArray(a.agendaIds) && a.agendaIds.length <= AGENDA_LIMITS.pageMax && a.agendaIds.every(isAgendaId) && new Set(a.agendaIds).size === a.agendaIds.length && rev(a.expectedOrderRevision);
    case "refs": {
      if (!isAgendaId(a.agendaId) || !rev(a.expectedRevision) || !isObj(a.change)) return false;
      const c = a.change;
      switch (c.type) {
        case "add": return line(c.label, AGENDA_LIMITS.refLabel) && checkTarget(c.target);
        case "edit": return isAgendaId(c.refId) && line(c.label, AGENDA_LIMITS.refLabel);
        case "remove": return isAgendaId(c.refId);
        case "reorder": return Array.isArray(c.refIds) && c.refIds.length <= AGENDA_LIMITS.refs && c.refIds.every(isAgendaId);
      }
      return false;
    }
  }
  return false;
}

/** The request body as the host takes it (allow-listed fields only; a reference's kind moves next to its target). */
export function agendaActionBody(a: AgendaAction): Record<string, unknown> {
  switch (a.op) {
    case "create": return pick(a, ["op", "actionId", "title", "goal", "statusLine", "notes"]);
    case "update": return pick(a, ["op", "actionId", "agendaId", "expectedRevision", "title", "goal", "statusLine", "notes"]);
    case "setState": return pick(a, ["op", "actionId", "agendaId", "expectedRevision", "state"]);
    case "attach": case "detach":
      if ("artifactId" in a) return pick(a, ["op", "actionId", "agendaId", "artifactId", "expectedRevision"]);
      return { op: a.op, actionId: a.actionId, agendaId: a.agendaId, askRef: { hostId: a.askRef.hostId, askId: a.askRef.askId }, expectedBindingRevision: a.expectedBindingRevision };
    case "undo": return pick(a, ["op", "actionId", "undoActionId", "expectedBindingRevision"]);
    case "setPinOrder": return { op: a.op, actionId: a.actionId, agendaIds: [...a.agendaIds], expectedOrderRevision: a.expectedOrderRevision };
    case "pin": return pick(a, ["op", "actionId", "agendaId", "position"]);
    case "unpin": return pick(a, ["op", "actionId", "agendaId"]);
    case "movePin": return pick(a, ["op", "actionId", "agendaId", "before", "after", "step"]);
    case "refs": {
      const c = a.change;
      const change = c.type === "add"
        ? { type: "add", label: c.label.trim(), kind: c.target.kind, target: targetBody(c.target) }
        : c.type === "edit" ? { type: "edit", refId: c.refId, label: c.label.trim() }
        : c.type === "remove" ? { type: "remove", refId: c.refId }
        : { type: "reorder", refIds: [...c.refIds] };
      return { op: a.op, actionId: a.actionId, agendaId: a.agendaId, expectedRevision: a.expectedRevision, change };
    }
  }
}

function targetBody(t: AgendaKnownRefTarget): Record<string, unknown> {
  switch (t.kind) {
    case "file": return { hostId: t.hostId, absolutePath: t.absolutePath };
    case "artifact": return { hostId: t.hostId, artifactId: t.artifactId, version: t.version };
    case "service": return { hostId: t.hostId, slug: t.slug };
    case "delegation": return { hostId: t.hostId, askId: t.askId };
    case "url": return { url: t.url };
  }
}

function pick<T extends object>(a: T, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const v = (a as Record<string, unknown>)[k];
    if (v !== undefined) out[k] = typeof v === "string" && k !== "notes" ? v.trim() : v;
  }
  return out;
}
