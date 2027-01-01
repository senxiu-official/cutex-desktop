// 维护升级 card logic, pure (shared/hostMaintenance): which step the operation is on, what each agent row waits for,
// which action is offered and why one is not, and the next extendWait deadline. Codes without words here keep their
// code (memory feedback-show-unknown-codes).
import { MAINTENANCE_PERMISSIONS, TERMINAL_PHASES, type AllowedAction, type MaintenancePermission, type HostMaintenance, type MaintenanceOperation, type MaintenancePlan, type MaintenanceSession } from "../../../../shared/hostMaintenance";

/** The steps shown in order on the card (recovering / rolledBack / cancelled are shown in place of the remaining ones). */
export const STEPS = ["preparing", "draining", "snapshotting", "applying", "verifying", "restoring", "releasing", "completed"] as const;
export const KNOWN_PHASES: ReadonlySet<string> = new Set([...STEPS, "recovering", "rolledBack", "cancelled", "releasedUnverified"]);

/** After cutover (until release) a cancel asks for a verified rollback; before it, it ends the operation. */
const AFTER_CUTOVER: ReadonlySet<string> = new Set(["applying", "verifying", "restoring", "recovering"]);

export const isActive = (op: MaintenanceOperation | null | undefined): op is MaintenanceOperation => !!op && !TERMINAL_PHASES.has(op.phase);
export const isTerminal = (op: MaintenanceOperation | null | undefined) => !!op && TERMINAL_PHASES.has(op.phase);

export type StepState = "done" | "current" | "todo";

/** Each step's state for the stepper; an unknown phase leaves every step todo (its code is shown beside). */
export function stepStates(phase: string): Record<(typeof STEPS)[number], StepState> {
  const at = phase === "rolledBack" || phase === "cancelled" ? -1 : STEPS.indexOf(phase as (typeof STEPS)[number]);
  return Object.fromEntries(STEPS.map((s, i) => [s, at < 0 ? "todo" : phase === "completed" || i < at ? "done" : i === at ? "current" : "todo"])) as Record<(typeof STEPS)[number], StepState>;
}

/** The wording of 取消升级: before cutover it cancels, after it rolls back to the previous build. */
export function cancelKind(phase: string): "cancel" | "rollback" {
  return AFTER_CUTOVER.has(phase) ? "rollback" : "cancel";
}

/** The operation's action entry; absent = cutex does not offer it here (the button is not shown). */
export function actionOf(actions: readonly AllowedAction[], action: string): AllowedAction | null {
  return actions.find((a) => a.action === action) ?? null;
}

/** A row's interrupt: the row's own entry, else the operation's entry scoped to this row's turn. */
export function interruptOf(op: MaintenanceOperation, row: MaintenanceSession): AllowedAction | null {
  return actionOf(row.allowedActions, "interruptAgent") ?? op.allowedActions.find((a) => a.action === "interruptAgent" && a.target?.sessionId === row.sessionId) ?? null;
}

/** Reasons a disabled action gives (others: the generic sentence with the code). */
export const KNOWN_DISABLED = new Set(["permission_required", "active_turn_required", "phase_not_cancellable", "target_changed", "deadline_owner_only"]);
/** Why an agent still holds the operation (contract has no list yet; proposed codes, others shown raw). */
export const KNOWN_BLOCKING = new Set(["model_generating", "tool_running", "awaiting_approval", "at_tool_gate", "turn_end_only", "connection_unknown", "dispatch_in_flight", "background_task", "not_ready", "receive_unverified"]);
export const KNOWN_STATUS = new Set(["waitingForTurn", "held", "restoring", "ready", "unavailable", "offline"]);
export const KNOWN_BLOCKER_KINDS = new Set(["session", "tool", "process", "host"]);
export const KNOWN_ROLLBACK = new Set(["none", "available", "requested", "restoring", "restored", "failed"]);
export const KNOWN_ERRORS = new Set(["maintenance_in_progress", "maintenance_revision_conflict", "maintenance_request_conflict", "maintenance_target_changed", "maintenance_plan_unavailable", "maintenance_supervisor_unavailable", "permission_required", "outcome_unknown"]);

/** Runtimes without a common tool gate wait for the end of the turn (study §2). */
export const TURN_END_RUNTIMES = new Set(["kimi", "dsh", "antigravity"]);

/** Order of the agent rows: still holding the operation first, then by name. */
export function orderedSessions(rows: readonly MaintenanceSession[]): MaintenanceSession[] {
  const rank = (r: MaintenanceSession) => (r.blockingReason ? 0 : r.status === "unavailable" ? 1 : r.status === "restoring" || r.status === "waitingForTurn" ? 2 : 3);
  return [...rows].sort((a, b) => rank(a) - rank(b) || (a.name ?? a.sessionId).localeCompare(b.name ?? b.sessionId));
}

export interface Totals {
  agents: number;
  blocking: number;
  released: number;
  pending: number;
  expired: number;
  transferred: number;
  quarantined: number;
  ordinaryPending: number;
  publicationFailed: number;
}

export function totalsOf(op: MaintenanceOperation): Totals {
  const t: Totals = { agents: op.sessions.length, blocking: 0, released: 0, pending: 0, expired: 0, transferred: 0, quarantined: 0, ordinaryPending: 0, publicationFailed: 0 };
  for (const s of op.sessions) {
    if (s.blockingReason) t.blocking++;
    t.released += s.delivery.released;
    t.pending += s.delivery.pending;
    t.expired += s.delivery.expired;
    t.transferred += s.delivery.transferred;
    t.quarantined += s.delivery.quarantined ?? 0;
    t.ordinaryPending += s.delivery.ordinaryPending ?? 0;
    t.publicationFailed += s.delivery.publicationFailed ?? 0;
  }
  return t;
}

/** 继续等: ten more minutes after the current deadline (or now, when it has passed). */
export const EXTEND_STEP_MS = 10 * 60_000;
export function nextDeadline(current: string | null, now: number, step = EXTEND_STEP_MS): string {
  const base = Math.max(current ? Date.parse(current) || now : now, now);
  return new Date(base + step).toISOString();
}

/** Drain deadlines offered when starting (minutes; the first = cutex's default, sent as none). */
export const DRAIN_CHOICES = [10, 20, 30, 60] as const;
export function startDeadline(minutes: number, now: number): string | undefined {
  return minutes === DRAIN_CHOICES[0] ? undefined : new Date(now + minutes * 60_000).toISOString();
}

/** Why 开始维护升级 cannot start now (null: it can). */
export function startBlock(m: HostMaintenance, plan: MaintenancePlan | null): "active" | "health" | "noPlan" | "noBackend" | null {
  if (isActive(m.operation)) return "active";
  if (m.health !== "available") return "health";
  if (!plan) return "noPlan";
  if (!plan.fromBackend) return "noBackend";
  return null;
}

/** A short build id (12 hex) for a full Git SHA. */
export const shortSha = (sha: string | null) => (sha ? sha.slice(0, 12) : "");

/** A random request id (repeated as is when the owner retries an uncertain request). */
export function newRequestId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return `desk-${c.randomUUID()}`;
  return `desk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Permissions after toggling one (interrupt / cancel need start; dropping start drops all). */
export function togglePermission(current: readonly string[], permission: string, on: boolean): MaintenancePermission[] {
  const set = new Set<string>(current);
  if (on) {
    set.add(permission);
    set.add("maintenance.start");
  } else if (permission === "maintenance.start") set.clear();
  else set.delete(permission);
  return MAINTENANCE_PERMISSIONS.filter((p) => set.has(p));
}
