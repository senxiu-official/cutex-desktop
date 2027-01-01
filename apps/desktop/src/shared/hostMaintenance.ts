// Host maintenance (owner 2026-12-10; cutex contract docs/maintenance-mode-v1.md, branch feat/maintenance-phase1): one
// host-wide operation that closes admission for every agent, waits for their turns to end, snapshots, swaps the backend
// build, restarts and verifies it, brings the agents back and releases what was held, in two stages. The supervisor keeps
// the snapshot and its revision across the daemon restart; `cutex/host/maintenanceChanged` says when to read again.
//
// Read tolerantly: phases, statuses, reason and error codes this desktop has no words for stay as sent (shown with their
// code, memory feedback-show-unknown-codes). Main rebuilds every request body from these checked fields only.

/** Assumed capability name (the contract does not name one yet; reported to the backend). */
export const HOST_MAINTENANCE_FEATURE = "host-maintenance-v1";
export const MAINTENANCE_PATH = "/v2/host/maintenance";
export const MAINTENANCE_CHANGED_EVENT = "cutex/host/maintenanceChanged";
/** Owner start / drainTimedOut / finished notices on the host feed (stable eventId per host, operation and stage). */
export const MAINTENANCE_NOTICE_EVENT = "cutex/host/maintenanceNotice";

export const MAINTENANCE_PHASES = ["preparing", "draining", "snapshotting", "applying", "verifying", "restoring", "releasing", "recovering", "completed", "rolledBack", "cancelled", "releasedUnverified"] as const;
export type MaintenancePhase = (typeof MAINTENANCE_PHASES)[number];
export const TERMINAL_PHASES: ReadonlySet<string> = new Set(["completed", "rolledBack", "cancelled", "releasedUnverified"]);
export const MAINTENANCE_PERMISSIONS = ["maintenance.start", "maintenance.interrupt", "maintenance.cancel"] as const;
export type MaintenancePermission = (typeof MAINTENANCE_PERMISSIONS)[number];
export type MaintenanceAction = "extendWait" | "interruptAgent" | "cancel";

export interface MaintenancePlan {
  planId: string;
  fromVersion: string | null;
  toVersion: string | null;
  fromBackend: string | null;
  toBackend: string | null;
  /** backendOnly | runtimeUpgrade (others as sent). */
  mode: string;
}

export interface MaintenanceActor {
  /** owner | session (others as sent). */
  kind: string;
  id: string | null;
  displayName: string | null;
}

/** Exactly the turn an interrupt applies to (sent back as read). */
export interface MaintenanceTarget {
  sessionId: string;
  generation: string | number;
  turnId: string;
}

export interface AllowedAction {
  action: string;
  enabled: boolean;
  reasonCode: string | null;
  target: MaintenanceTarget | null;
}

export interface MaintenanceDelivery {
  released: number;
  pending: number;
  expired: number;
  transferred: number;
  ordinaryPending?: number;
  publicationFailed?: number;
  quarantined?: number;
}

export interface MaintenanceSession {
  sessionId: string;
  name: string | null;
  runtime: string | null;
  generation: string | number | null;
  turnId: string | null;
  /** waitingForTurn | held | restoring | ready | unavailable | offline (others as sent). */
  status: string;
  blockingReason: string | null;
  blockedSince: string | null;
  nextDeadline: string | null;
  lastEvidenceAt: string | null;
  delivery: MaintenanceDelivery;
  allowedActions: AllowedAction[];
}

export interface MaintenanceBlocker {
  /** session | tool | process | host (others as sent). */
  kind: string;
  reasonCode: string;
  firstSeenAt: string | null;
  lastEvidenceAt: string | null;
  sessionId: string | null;
  turnId: string | null;
  toolName: string | null;
  /** Owner only: process details. */
  pid: number | null;
  image: string | null;
  paths: string[];
}

export interface MaintenanceOperation {
  operationId: string;
  hostId: string | null;
  revision: number;
  phase: string;
  planId: string | null;
  mode: string | null;
  fromVersion: string | null;
  toVersion: string | null;
  actor: MaintenanceActor | null;
  startedAt: string | null;
  deadline: string | null;
  readinessDeadline: string | null;
  finishedAt: string | null;
  /** none | available | requested | restoring | restored | failed (others as sent). */
  rollbackState: string;
  allowedActions: AllowedAction[];
  sessions: MaintenanceSession[];
  blockers: MaintenanceBlocker[];
  abortDeadline?: string | null;
  emergencyRelease?: string | null;
  daemonRelease?: { backend: string | null; phase: string | null; reason: string | null; at: string | null };
  daemonRuntimeRecovery?: { online: number; intentChanged: number; unavailable: number; reason?: string };
  ownerReleaseWaitTimedOut?: boolean;
  kitLauncherPid?: number;
  interruptAudit?: { requestId: string; sessionId: string; turnId: string; requestedAt: string | null; status: string | null }[];
}

export interface MaintenanceGrant {
  hostId: string | null;
  sessionId: string;
  revision: number;
  permissions: string[];
}

export interface HostMaintenance {
  hostId: string | null;
  /** available | recovering | unavailable (others as sent). */
  health: string;
  revision: number;
  plans: MaintenancePlan[];
  operation: MaintenanceOperation | null;
  /** Owner only (null when not sent). */
  grants: MaintenanceGrant[] | null;
  configurationError?: { code: string; message: string | null } | null;
}

export interface MaintenanceReceipt {
  requestId: string;
  operationId: string | null;
  revision: number | null;
  phase: string | null;
}

export interface MaintenanceRefusal {
  status: number;
  code: string;
  message: string;
  /** maintenance_in_progress: the operation already running. */
  operationId?: string;
}

export type MaintenanceResult<T> = { ok: true; value: T } | { ok: false; error: MaintenanceRefusal };

export interface MaintenanceStart {
  requestId: string;
  planId: string;
  expectedBackend: string;
  mode: string;
  deadline?: string;
}

export type MaintenanceCommand =
  | { requestId: string; expectedRevision: number; action: "extendWait"; deadline: string }
  | { requestId: string; expectedRevision: number; action: "interruptAgent"; target: MaintenanceTarget }
  | { requestId: string; expectedRevision: number; action: "cancel" | "abort" | "forceRelease" };

export interface MaintenanceGrantChange {
  expectedRevision: number;
  permissions: MaintenancePermission[];
}

/** `cutex/host/maintenanceChanged`. */
export interface MaintenanceChanged {
  hostId: string | null;
  operationId: string | null;
  revision: number;
  phase: string | null;
}

/** An owner operation notice (shown once per eventId, across reconnects). */
export interface MaintenanceNotice {
  /** Stable for (hostId, operationId, stage); built from them when an older payload lacks it. */
  eventId: string;
  hostId: string | null;
  operationId: string;
  revision: number | null;
  /** started | drainTimedOut | finished (others as sent). */
  stage: string;
  /** finished: the terminal phase. */
  phase: string | null;
  deadline: string | null;
  /** drainTimedOut: the blocking sessions' names (or ids). */
  blocking: string[];
  /** drainTimedOut: the sessions and the commands available then. */
  sessions: MaintenanceSession[];
  allowedActions: AllowedAction[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const rev = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const time = (v: unknown): string | null => {
  const s = str(v);
  return s && Number.isFinite(Date.parse(s)) ? s : null;
};
const generationOf = (v: unknown): string | number | null => (typeof v === "string" && v ? v : typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

function readTarget(v: unknown): MaintenanceTarget | null {
  const x = obj(v);
  const sessionId = str(x?.sessionId);
  const turnId = str(x?.turnId);
  const generation = generationOf(x?.generation);
  return sessionId && turnId && generation !== null ? { sessionId, generation, turnId } : null;
}

function readActions(v: unknown): AllowedAction[] {
  return list(v).flatMap((a): AllowedAction[] => {
    const x = obj(a);
    const action = str(x?.action);
    return x && action ? [{ action, enabled: x.enabled === true, reasonCode: str(x.reasonCode), target: readTarget(x.target) }] : [];
  });
}

function readSession(v: unknown): MaintenanceSession | null {
  const x = obj(v);
  const sessionId = str(x?.sessionId);
  if (!x || !sessionId) return null;
  const d = obj(x.delivery);
  return {
    sessionId,
    name: str(x.name),
    runtime: str(x.runtime),
    generation: generationOf(x.generation),
    turnId: str(x.turnId),
    status: str(x.status) ?? "unknown",
    blockingReason: str(x.blockingReason),
    blockedSince: time(x.blockedSince),
    nextDeadline: time(x.nextDeadline),
    lastEvidenceAt: time(x.lastEvidenceAt),
    delivery: { released: count(d?.released), pending: count(d?.pending), expired: count(d?.expired), transferred: count(d?.transferred),
      ...(d?.ordinaryPending === undefined ? {} : { ordinaryPending: count(d.ordinaryPending) }),
      ...(d?.publicationFailed === undefined ? {} : { publicationFailed: count(d.publicationFailed) }),
      ...(d?.quarantined === undefined ? {} : { quarantined: count(d.quarantined) }) },
    allowedActions: readActions(x.allowedActions),
  };
}

function readBlocker(v: unknown): MaintenanceBlocker | null {
  const x = obj(v);
  const reasonCode = str(x?.reasonCode);
  if (!x || !reasonCode) return null;
  return {
    kind: str(x.kind) ?? "host",
    reasonCode,
    firstSeenAt: time(x.firstSeenAt),
    lastEvidenceAt: time(x.lastEvidenceAt),
    sessionId: str(x.sessionId),
    turnId: str(x.turnId),
    toolName: str(x.toolName),
    pid: typeof x.pid === "number" && Number.isInteger(x.pid) && x.pid > 0 ? x.pid : null,
    image: str(x.image),
    paths: list(x.paths).flatMap((p) => (typeof p === "string" && p ? [p] : [])),
  };
}

function readActor(v: unknown): MaintenanceActor | null {
  const x = obj(v);
  const kind = str(x?.kind);
  return x && kind ? { kind, id: str(x.id), displayName: str(x.displayName) } : null;
}

export function readMaintenanceOperation(v: unknown): MaintenanceOperation | null {
  const x = obj(v);
  const operationId = str(x?.operationId);
  if (!x || !operationId) return null;
  const release = obj(x.daemonRelease);
  const recovery = obj(x.daemonRuntimeRecovery);
  const recoveryReason = str(recovery?.reason);
  const kitLauncherPid = rev(x.kitLauncherPid);
  const interruptAudit = Object.entries(obj(x.interruptAudit) ?? {}).flatMap(([requestId, raw]) => {
    const record = obj(raw);
    const target = obj(record?.target);
    const sessionId = str(target?.sessionId);
    const turnId = str(target?.turnId);
    return sessionId && turnId
      ? [{ requestId, sessionId, turnId, requestedAt: time(record?.requestedAt), status: str(record?.status) }]
      : [];
  });
  return {
    operationId,
    hostId: str(x.hostId),
    revision: rev(x.revision) ?? 0,
    phase: str(x.phase) ?? "unknown",
    planId: str(x.planId),
    mode: str(x.mode),
    fromVersion: str(x.fromVersion),
    toVersion: str(x.toVersion),
    actor: readActor(x.actor),
    startedAt: time(x.startedAt),
    deadline: time(x.deadline),
    readinessDeadline: time(x.readinessDeadline),
    finishedAt: time(x.finishedAt),
    rollbackState: str(x.rollbackState) ?? "none",
    allowedActions: readActions(x.allowedActions),
    sessions: list(x.sessions).flatMap((s) => readSession(s) ?? []),
    blockers: list(x.blockers).flatMap((b) => readBlocker(b) ?? []),
    ...(x.abortDeadline === undefined ? {} : { abortDeadline: time(x.abortDeadline) }),
    ...(x.emergencyRelease === undefined ? {} : { emergencyRelease: str(x.emergencyRelease) }),
    ...(x.ownerReleaseWaitTimedOut === true ? { ownerReleaseWaitTimedOut: true } : {}),
    ...(kitLauncherPid !== null && kitLauncherPid > 0 && kitLauncherPid <= 0xffffffff ? { kitLauncherPid } : {}),
    ...(release ? { daemonRelease: {
        backend: str(release.backend), phase: str(release.phase), reason: str(release.reason), at: time(release.at),
    } } : {}),
    ...(recovery ? { daemonRuntimeRecovery: {
      online: count(recovery.online), intentChanged: count(recovery.intentChanged), unavailable: count(recovery.unavailable),
      ...(recoveryReason ? { reason: recoveryReason } : {}),
    } } : {}),
    ...(x.interruptAudit === undefined ? {} : { interruptAudit }),
  };
}

function readPlan(v: unknown): MaintenancePlan | null {
  const x = obj(v);
  const planId = str(x?.planId);
  if (!x || !planId) return null;
  return { planId, fromVersion: str(x.fromVersion), toVersion: str(x.toVersion), fromBackend: str(x.fromBackend), toBackend: str(x.toBackend), mode: str(x.mode) ?? "backendOnly" };
}

export function readMaintenanceGrant(v: unknown): MaintenanceGrant | null {
  const x = obj(v);
  const sessionId = str(x?.sessionId);
  if (!x || !sessionId) return null;
  return { hostId: str(x.hostId), sessionId, revision: rev(x.revision) ?? 0, permissions: list(x.permissions).flatMap((p) => (typeof p === "string" && p ? [p] : [])) };
}

/** `GET /v2/host/maintenance` as sent, checked field by field. */
export function readHostMaintenance(v: unknown): HostMaintenance {
  const x = obj(v) ?? {};
  const diagnostic = obj(x.configurationError);
  const code = str(diagnostic?.code);
  return {
    hostId: str(x.hostId),
    health: str(x.health) ?? "available",
    revision: rev(x.revision) ?? 0,
    plans: list(x.plans).flatMap((p) => readPlan(p) ?? []),
    operation: readMaintenanceOperation(x.operation),
    grants: Array.isArray(x.grants) ? x.grants.flatMap((g) => readMaintenanceGrant(g) ?? []) : null,
    ...(code ? { configurationError: { code, message: str(diagnostic?.message) } } : {}),
  };
}

export function readMaintenanceReceipt(v: unknown, requestId: string): MaintenanceReceipt {
  const x = obj(v) ?? {};
  return { requestId: str(x.requestId) ?? requestId, operationId: str(x.operationId), revision: rev(x.revision), phase: str(x.phase) };
}

/** A host-feed `cutex/host/maintenanceChanged` envelope, or null for any other event. */
export function maintenanceChangedOf(envelope: { cutex?: { method?: string; params?: unknown } } | null | undefined): MaintenanceChanged | null {
  if (envelope?.cutex?.method !== MAINTENANCE_CHANGED_EVENT) return null;
  const p = obj(envelope.cutex.params) ?? {};
  return { hostId: str(p.hostId), operationId: str(p.operationId), revision: rev(p.revision) ?? 0, phase: str(p.phase) };
}

/** A host-feed owner notice envelope, or null. */
export function maintenanceNoticeOf(envelope: { cutex?: { method?: string; params?: unknown } } | null | undefined): MaintenanceNotice | null {
  if (envelope?.cutex?.method !== MAINTENANCE_NOTICE_EVENT) return null;
  const p = obj(envelope.cutex.params);
  const operationId = str(p?.operationId);
  const stage = str(p?.stage);
  if (!p || !operationId || !stage) return null;
  const sessions = list(p.sessions).flatMap((s) => readSession(s) ?? []);
  // The blocking ones by name: the sessions rows (contract), or an older plain list.
  const blocking = sessions.length
    ? sessions.filter((s) => s.blockingReason).map((s) => s.name ?? s.sessionId)
    : list(p.blockingSessions).flatMap((s) => {
        if (typeof s === "string" && s) return [s];
        const x = obj(s);
        const name = str(x?.name) ?? str(x?.sessionId);
        return name ? [name] : [];
      });
  const hostId = str(p.hostId);
  return {
    eventId: str(p.eventId) ?? `${hostId ?? ""}:${operationId}:${stage}`,
    hostId,
    operationId,
    revision: rev(p.revision),
    stage,
    phase: str(p.phase),
    deadline: time(p.deadline),
    blocking,
    sessions,
    allowedActions: readActions(p.allowedActions),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Request checks (main): only these shapes reach cutex; anything else is refused before a request is made.

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,199}$/;
const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const isTime = (v: unknown): v is string => typeof v === "string" && v.length <= 64 && Number.isFinite(Date.parse(v));
const isRevision = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

export const isMaintenanceId = isId;

export function checkMaintenanceStart(v: unknown): MaintenanceStart | null {
  const x = obj(v);
  if (!x || typeof x.requestId !== "string" || !REQUEST_ID.test(x.requestId) || !isId(x.planId) || typeof x.expectedBackend !== "string" || !SHA.test(x.expectedBackend) || !isId(x.mode)) return null;
  if (x.deadline !== undefined && !isTime(x.deadline)) return null;
  return { requestId: x.requestId, planId: x.planId, expectedBackend: x.expectedBackend, mode: x.mode, ...(x.deadline !== undefined ? { deadline: x.deadline as string } : {}) };
}

export function checkMaintenanceCommand(v: unknown): MaintenanceCommand | null {
  const x = obj(v);
  if (!x || typeof x.requestId !== "string" || !REQUEST_ID.test(x.requestId) || !isRevision(x.expectedRevision)) return null;
  const base = { requestId: x.requestId, expectedRevision: x.expectedRevision };
  if (x.action === "extendWait") return isTime(x.deadline) ? { ...base, action: "extendWait", deadline: x.deadline } : null;
  if (x.action === "cancel" || x.action === "abort" || x.action === "forceRelease") return { ...base, action: x.action };
  if (x.action === "interruptAgent") {
    const t = obj(x.target);
    const generation = t?.generation;
    if (!t || !isId(t.sessionId) || !isId(t.turnId) || !(isId(generation) || isRevision(generation))) return null;
    return { ...base, action: "interruptAgent", target: { sessionId: t.sessionId, generation, turnId: t.turnId } };
  }
  return null;
}

export function checkMaintenanceGrant(v: unknown): MaintenanceGrantChange | null {
  const x = obj(v);
  if (!x || !isRevision(x.expectedRevision) || !Array.isArray(x.permissions)) return null;
  const known: readonly string[] = MAINTENANCE_PERMISSIONS;
  if (!x.permissions.every((p) => typeof p === "string" && known.includes(p))) return null;
  return { expectedRevision: x.expectedRevision, permissions: [...new Set(x.permissions as MaintenancePermission[])] };
}
