// 升级主机 card logic, pure (shared/hostUpgrade): what the one main action of the card is and why it cannot be used
// yet, the operation's steps, the watched-operation record the desktop keeps per host, and the small formatters.
// No React, no store: unit-tested (test/hostUpgradeModel.test.ts).
import { contractMismatch, HOST_UPGRADE_NEEDS_OWNER, HOST_UPGRADE_ROLLING_BACK, HOST_UPGRADE_STEPS, HOST_UPGRADE_TERMINAL, HOST_UPGRADE_UNORDERED, type HostUpgradeOperation, type HostUpgradeStep, type HostUpgradeView } from "../../../../shared/hostUpgrade";

/**
 * Which operation the desktop follows on a host (owner brief: 桌面保存操作标识). The host keeps the operation; the
 * desktop only keeps this, so a reconnect or a restart reads the same operation again. `operationId` null = the start
 * request's answer did not arrive: look it up by `requestId`, never send it again.
 */
export interface WatchedOperation {
  requestId: string;
  operationId: string | null;
  planId: string;
  toRelease: string;
  /** When the owner confirmed (ms). */
  at: number;
  /**
   * The owner folded a lookup that keeps failing (not an authoritative 404) into one line: the record stays, the
   * lookup goes on with backoff, and a new start stays disabled until the host answers (Director 12-29).
   */
  parked?: boolean;
}

const WATCH_KEY = (hostId: string) => `cutex-desktop.host-upgrade.watch.${hostId}`;

export function parseWatched(raw: string | null): WatchedOperation | null {
  if (!raw) return null;
  try {
    const x = JSON.parse(raw) as Partial<WatchedOperation> | null;
    if (!x || typeof x.requestId !== "string" || !x.requestId || typeof x.planId !== "string" || typeof x.toRelease !== "string" || typeof x.at !== "number") return null;
    if (x.operationId !== null && (typeof x.operationId !== "string" || !x.operationId)) return null;
    return { requestId: x.requestId, operationId: x.operationId, planId: x.planId, toRelease: x.toRelease, at: x.at, ...(x.parked === true ? { parked: true } : {}) };
  } catch {
    return null;
  }
}

export function readWatched(hostId: string): WatchedOperation | null {
  try {
    return parseWatched(localStorage.getItem(WATCH_KEY(hostId)));
  } catch {
    return null;
  }
}

export function writeWatched(hostId: string, watched: WatchedOperation | null): void {
  try {
    if (watched) localStorage.setItem(WATCH_KEY(hostId), JSON.stringify(watched));
    else localStorage.removeItem(WATCH_KEY(hostId));
  } catch {
    // not remembered: the host still has the operation, and GET /v2/host/upgrade reports it as the last one
  }
}

/** A random request id (the same one is only ever looked up, never re-sent). */
export function newUpgradeRequestId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return `desk-upg-${c.randomUUID()}`;
  return `desk-upg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Still moving (polled): every phase but the terminal ones and needsOwner (rollingBack included). */
export const isOperationActive = (op: HostUpgradeOperation | null | undefined): op is HostUpgradeOperation => !!op && !HOST_UPGRADE_TERMINAL.has(op.phase) && op.phase !== HOST_UPGRADE_NEEDS_OWNER;
export const isOperationFinished = (op: HostUpgradeOperation | null | undefined): op is HostUpgradeOperation => !!op && HOST_UPGRADE_TERMINAL.has(op.phase);
/** Stopped, waiting for the owner on the host: no polling, no retry, no new start, the recovery hint stays. */
export const isOperationStuck = (op: HostUpgradeOperation | null | undefined): op is HostUpgradeOperation => !!op && op.phase === HOST_UPGRADE_NEEDS_OWNER;

/**
 * The operation the card shows: the one the desktop watches (fetched by id when the host's view lists another or
 * none), else the host's running one. A finished operation the desktop does not watch is not shown on the card (the
 * history has it): an old result must not read as this visit's. A needsOwner operation is always shown: it blocks
 * every new start until it is handled on the host.
 */
export function shownOperation(view: HostUpgradeView | null | undefined, watched: WatchedOperation | null, fetched: HostUpgradeOperation | null): HostUpgradeOperation | null {
  const fromView = view?.operation ?? null;
  if (watched?.operationId) {
    const own = fetched?.operationId === watched.operationId ? fetched : null;
    // Both copies: the newer one (a view from before a restart may trail the operation's own read).
    if (fromView?.operationId === watched.operationId) return own && own.revision > fromView.revision ? own : fromView;
    return own;
  }
  if (watched) return fetched?.requestId === watched.requestId ? fetched : fromView?.requestId === watched.requestId ? fromView : null;
  return isOperationActive(fromView) || isOperationStuck(fromView) ? fromView : null;
}

/** What the card is about now. */
export type CardState =
  | "checking" // the host checks / has not checked yet
  | "checkFailed"
  | "upToDate"
  | "preparing" // a target exists, the host downloads + verifies it
  | "ready" // the one main action is offered (maybe blocked: see confirmBlock)
  | "lookup" // a start without an answer: being looked up by its request id
  | "notReceived" // the host has no operation for that request id: nothing ran
  | "reading" // the receipt arrived (operation id known), its progress is being read
  | "gone" // the host no longer has the operation the receipt named: outcome unknown
  | "parked" // an unknown outcome the owner folded: one line, still looked up, no new start
  | "running"
  | "needsOwner" // stopped, the owner has to act on the host (no retry from here)
  | "finished";

export function cardState(view: HostUpgradeView, op: HostUpgradeOperation | null, watched: WatchedOperation | null, lookup: LookupState): CardState {
  if (op) return isOperationActive(op) ? "running" : isOperationStuck(op) ? "needsOwner" : "finished";
  // Folded: stays folded while the lookups go on; only a result or an authoritative 404 ends it.
  if (watched?.parked && lookup !== "notFound" && lookup !== "gone") return "parked";
  if (watched && !watched.operationId) return lookup === "notFound" ? "notReceived" : lookup === "gone" ? "gone" : "lookup";
  if (watched?.operationId) return lookup === "gone" ? "gone" : "reading";
  if (view.check.state === "checking" && !view.target) return "checking";
  if (!view.target) {
    if (view.check.state === "failed") return "checkFailed";
    return view.check.at ? "upToDate" : "checking";
  }
  if (view.target.release === view.installed.release) return "upToDate";
  if (view.prepare.state === "running" || view.prepare.state === "none") return "preparing";
  return "ready";
}

/** gone also covers 410 operation_expired by either key (unknown for good). pending: the host is still deciding the request (202 operation_pending: keep looking, not a failure). notFound: by request id, confirmed twice (nothing ran); gone: by operation id (outcome unknown). */
export type LookupState = "idle" | "looking" | "pending" | "notFound" | "gone" | "failed";

/** Why the main action cannot be used (the button stays visible with this reason); null = it can. */
export type ConfirmBlock = "unknownOutcome" | "contract" | "desktopTooOld" | "needsOwner" | "prepareFailed" | "signature" | "space" | "spaceUnknown" | "blocker" | "noPlan" | "maintenance";

/**
 * The host refuses to start without a verified signature, a known and sufficient space and a passed preflight
 * (chief-rush 12-29); the desktop shows the same reason before the owner tries.
 */
export function confirmBlock(view: HostUpgradeView): ConfirmBlock | null {
  if (contractMismatch(view.contract)) return "contract";
  if (isOperationStuck(view.operation)) return "needsOwner";
  if (view.prepare.state === "failed") return "prepareFailed";
  if (view.signature.state !== "verified") return "signature";
  if (view.space.state === "short") return "space";
  if (view.space.state !== "ok") return "spaceUnknown";
  if (view.blockers.some((b) => b.code === "desktop_too_old")) return "desktopTooOld";
  if (view.blockers.some((b) => b.code === "maintenance_active")) return "maintenance";
  if (view.blockers.length > 0) return "blocker";
  if (!view.planId) return "noPlan";
  return null;
}

/** The newest minimum desktop version the host's desktop_too_old blockers name ("" = a blocker without one). */
export function minimumDesktopVersion(view: Pick<HostUpgradeView, "blockers">): string | null {
  const rows = view.blockers.filter((b) => b.code === "desktop_too_old");
  if (rows.length === 0) return null;
  return rows.map((b) => b.minimumDesktopVersion).find((v): v is string => !!v) ?? "";
}

export type StepState = "done" | "current" | "todo" | "failed";
export type StepKey = HostUpgradeStep | typeof HOST_UPGRADE_ROLLING_BACK;

/** A step of the unordered pair is done only when the result says so (never because the other one runs). */
function pairDone(step: string, result: HostUpgradeOperation["result"]): boolean {
  if (!result) return false;
  return step === "verifying" ? result.version.state === "verified" : result.online.state !== "pending";
}

/**
 * Each step's state. A failure marks the step it failed in; a rollback replaces the last row (完成) with 回退, current
 * while it runs and done once it is back. restoring / verifying take their state from the result, not from the order.
 */
export function operationSteps(op: Pick<HostUpgradeOperation, "phase" | "failedStep" | "result">): { step: StepKey; state: StepState }[] {
  const rolling = op.phase === HOST_UPGRADE_ROLLING_BACK || op.phase === "rolledBack";
  const failedAt = op.failedStep ? HOST_UPGRADE_STEPS.indexOf(op.failedStep as HostUpgradeStep) : -1;
  const bad = rolling || op.phase === "failed" || op.phase === HOST_UPGRADE_NEEDS_OWNER;
  const at = bad ? failedAt : HOST_UPGRADE_STEPS.indexOf(op.phase as HostUpgradeStep);
  const rows = HOST_UPGRADE_STEPS.flatMap((step, i): { step: StepKey; state: StepState }[] => {
    if (step === "completed") return rolling ? [] : [{ step, state: op.phase === "completed" ? "done" : "todo" }];
    if (op.phase === "completed") return [{ step, state: "done" }];
    if (at < 0) return [{ step, state: "todo" }];
    if (i === at) return [{ step, state: bad ? "failed" : "current" }];
    if (HOST_UPGRADE_UNORDERED.has(step) && HOST_UPGRADE_UNORDERED.has(HOST_UPGRADE_STEPS[at] ?? "")) return [{ step, state: pairDone(step, op.result) ? "done" : "todo" }];
    return [{ step, state: i < at ? "done" : "todo" }];
  });
  if (rolling) rows.push({ step: HOST_UPGRADE_ROLLING_BACK, state: op.phase === "rolledBack" ? "done" : "current" });
  return rows;
}

/** "1.2 GB", "820 MB" (decimal, like the OS's disk dialogs). */
export function bytesText(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

/** Minutes for a seconds value, at least 1 (null stays null). */
export const minutesText = (secs: number | null): number | null => (secs === null ? null : Math.max(1, Math.round(secs / 60)));

/** The three results of a finished operation as tones: ok / warn / bad / pending. */
export function resultTone(part: "version" | "online" | "pauses", state: string): "ok" | "warn" | "bad" | "pending" {
  if (state === "pending") return "pending";
  if (part === "version") return state === "verified" ? "ok" : "bad";
  if (part === "online") return state === "restored" || state === "skipped" ? "ok" : state === "partial" ? "warn" : "bad";
  return state === "kept" ? "ok" : "warn";
}
