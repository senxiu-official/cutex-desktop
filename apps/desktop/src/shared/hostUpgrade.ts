// 升级主机 (Everflow 0.3.0, U4): one host upgrade that merges 后端更新 and 维护升级 for a managed host — the host checks
// and prepares on its own, the page shows the target, signature, space, the agents it touches, the expected
// interruption and when it rolls back; the owner confirms once; the host runs the operation by itself and keeps its
// record, the desktop only remembers which operation it watches (host + operation id) and reads it again after a
// reconnect. An answer that did not arrive is looked up by its request id, never sent again.
//
// The host contract is chief-rush's (cutex `host-upgrade-v1`, contract `host-upgrade/1`, agreed 2026-12-29). Until the
// host ships it, only the preview mock serves it; hosts without the capability keep the old 后端更新 / 维护升级 flow.
// Agent-started maintenance stays on `host-maintenance-v1`; the host keeps the two mutually exclusive
// (`maintenance_active`). Readers keep unknown codes as they are (memory feedback-show-unknown-codes) and drop
// malformed rows instead of failing the whole read.

import { CORE_REPO_URL } from "./project";

export const HOST_UPGRADE_FEATURE = "host-upgrade-v1";
/** The contract revision this desktop reads; a host reports its own in `contract` (shown under 详细信息). */
export const HOST_UPGRADE_CONTRACT = "host-upgrade/1";
export const HOST_UPGRADE_PATH = "/v2/host/upgrade";
export const HOST_UPGRADE_CHANGED_EVENT = "cutex/host/upgradeChanged";

/**
 * The operation's steps as the current runner orders them. `restoring` and `verifying` have no fixed order in the
 * contract (the runner restores first, then runs the final verification): the desktop never marks one of the two done
 * because the other is running, only from the operation's result.
 */
export const HOST_UPGRADE_STEPS = ["waitingIdle", "quiescing", "switching", "restoring", "verifying", "completed"] as const;
export type HostUpgradeStep = (typeof HOST_UPGRADE_STEPS)[number];
/** The two steps whose order the contract leaves open. */
export const HOST_UPGRADE_UNORDERED: ReadonlySet<string> = new Set(["restoring", "verifying"]);
/** Running back to the source after a failed switch or verification (active: still polled). */
export const HOST_UPGRADE_ROLLING_BACK = "rollingBack";
export const HOST_UPGRADE_TERMINAL: ReadonlySet<string> = new Set(["completed", "rolledBack", "failed", "deferred", "cancelled"]);
/**
 * The host stopped and cannot go on by itself: not terminal (the record stays open) but no longer moving, so the
 * desktop stops polling, keeps the recovery hint and never offers a new start or a retry (chief-rush 12-29).
 */
export const HOST_UPGRADE_NEEDS_OWNER = "needsOwner";

export interface HostUpgradeCode {
  code: string;
  message: string | null;
}

export interface HostUpgradeTarget {
  release: string;
  publishedAt: string | null;
  /** Release notes by locale (`en`, `zh-CN`, …). */
  notes: Record<string, string> | null;
  /** safe | rollback-safe | one-way (others kept). */
  migrationClass: string;
  nativeVersion: string | null;
}

/** The host downloads, verifies and preflights the target by itself (no owner step). */
export interface HostUpgradePrepare {
  /** none | running | ready | failed. */
  state: string;
  /** 0–1 while running, when the host knows it. */
  progress: number | null;
  error: HostUpgradeCode | null;
}

export interface HostUpgradeSignature {
  /** verified | pending | failed | unknown. */
  state: string;
  keyId: string | null;
  detail: string | null;
}

export interface HostUpgradeVolume {
  label: string;
  requiredBytes: number;
  freeBytes: number;
}

export interface HostUpgradeSpace {
  /** ok | short | unknown. */
  state: string;
  volumes: HostUpgradeVolume[];
}

export interface HostUpgradeSession {
  sessionId: string;
  name: string | null;
  runtime: string | null;
  /** busy | online | offline | paused (others kept). */
  state: string;
}

export interface HostUpgradeImpact {
  agents: number;
  busy: number;
  online: number;
  offline: number;
  paused: number;
  /** Jobs still running (they finish first or keep their pinned runner; the host decides). */
  jobs: number;
  sessions: HostUpgradeSession[];
  /** Expected downtime of the services (seconds), when the host can estimate it. */
  downtimeSecs: number | null;
  /** How long the host waits for busy agents before it defers (seconds). */
  waitIdleMaxSecs: number | null;
}

export interface HostUpgradeRollback {
  /** A failed verification rolls back by itself. */
  automatic: boolean;
  to: string | null;
  /** The target has a one-way migration: no rollback after the switch. */
  oneWay: boolean;
}

export interface HostUpgradeBlocker {
  /** e.g. space_short, signature_failed, maintenance_active, desktop_too_old, preflight_failed (others kept). */
  code: string;
  detail: string | null;
  sessionId: string | null;
  /** desktop_too_old: the oldest desktop version the target works with (chief-rush 12-29 item e). */
  minimumDesktopVersion: string | null;
}

export interface HostUpgradeResultPart {
  /** version: verified | failed | pending; online: restored | partial | pending | skipped; pauses: kept | changed | pending. */
  state: string;
  expected: number;
  done: number;
}

export interface HostUpgradeKeptOffline {
  sessionId: string;
  name: string | null;
  /** Why it is not back online (ownerOffline, startFailed, … kept). */
  reason: string;
}

export interface HostUpgradeResult {
  version: { state: string; release: string | null };
  online: HostUpgradeResultPart & { keptOffline: HostUpgradeKeptOffline[] };
  pauses: HostUpgradeResultPart;
}

export interface HostUpgradeOperation {
  operationId: string;
  requestId: string | null;
  fromRelease: string | null;
  toRelease: string | null;
  /** HOST_UPGRADE_STEPS, or rollingBack | rolledBack | failed | deferred | cancelled | needsOwner (others kept). */
  phase: string;
  revision: number;
  startedAt: string | null;
  finishedAt: string | null;
  blockers: HostUpgradeBlocker[];
  /** What the owner can do next (a code: waitForIdle, retryLater, contactHostOwner, …); null = nothing. */
  nextStep: string | null;
  result: HostUpgradeResult | null;
  error: HostUpgradeCode | null;
  /** rollingBack / rolledBack / failed / needsOwner: the step it failed in (HOST_UPGRADE_STEPS). */
  failedStep: string | null;
  /** The host still accepts a cancel (the only source of truth for the cancel button). */
  cancellable: boolean;
}

export interface HostUpgradeView {
  contract: string | null;
  /**
   * The host process the revision belongs to (contract item b): a new value means a restarted or rolled-back host,
   * whose revision is not compared with the previous one. null on a host that does not report it.
   */
  instanceId: string | null;
  revision: number;
  installed: { release: string | null; commit: string | null };
  /** idle | checking | failed. */
  check: { state: string; at: string | null; error: HostUpgradeCode | null };
  target: HostUpgradeTarget | null;
  prepare: HostUpgradePrepare;
  signature: HostUpgradeSignature;
  space: HostUpgradeSpace;
  impact: HostUpgradeImpact;
  rollback: HostUpgradeRollback;
  blockers: HostUpgradeBlocker[];
  /**
   * What a confirmation binds to (null = nothing to confirm): the host binds it to source and target, the signed
   * manifest digest, the install and component selection, the migration and the impact shown; any change refuses the
   * start with `plan_changed`.
   */
  planId: string | null;
  /** The running operation, or the last one. */
  operation: HostUpgradeOperation | null;
}

export interface HostUpgradeStart {
  /** Same id + same body: the same receipt; same id + another body: 409 `request_id_conflict`. */
  requestId: string;
  planId: string;
  /** The target release. */
  expectedRelease: string;
  /** One-way: the release named again. */
  confirmOneWay?: string;
}

export interface HostUpgradeReceipt {
  requestId: string;
  operationId: string;
  revision: number | null;
}

/** Look up an operation by its id, or by the request id of a start whose answer did not arrive. */
export type HostUpgradeLookup = { operationId: string } | { requestId: string };

export interface HostUpgradeRefusal {
  status: number;
  code: string;
  message: string;
  operationId?: string;
}

export type HostUpgradeResultValue<T> = { ok: true; value: T } | { ok: false; error: HostUpgradeRefusal };

/**
 * The host's authoritative "this operation does not exist" (404 + `operation_not_found`): the only answer that lets the
 * owner confirm again. A plain 404, an expired record or a lost connection stays unknown (chief-rush 12-29).
 */
/**
 * The start refusals that mean "nothing started" (with a 4xx status). Every other answer to a start — 5xx, a gateway
 * error, an unknown code, `request_id_conflict` — may come after the host accepted it: the desktop looks the request
 * up by its id and never sends it again (review P1-1; contract item c).
 */
export const HOST_UPGRADE_START_REFUSALS: ReadonlySet<string> = new Set(["plan_changed", "operation_active", "upgrade_blocked", "one_way_unconfirmed", "owner_required", "invalid_request", "maintenance_active"]);
export const isDefiniteStartRefusal = (e: Pick<HostUpgradeRefusal, "status" | "code">): boolean => e.status >= 400 && e.status < 500 && HOST_UPGRADE_START_REFUSALS.has(e.code);

/** The contract's major part (`host-upgrade/1` → `host-upgrade/1`, `host-upgrade/1.2` → `host-upgrade/1`). */
export const contractMajor = (contract: string): string => contract.replace(/^([^/]+\/[^.]+).*$/, "$1");
/** The host speaks another major contract: the desktop shows the view but never starts (review P3-10). */
export const contractMismatch = (contract: string | null): boolean => !!contract && contractMajor(contract) !== contractMajor(HOST_UPGRADE_CONTRACT);

/**
 * A lookup the host is still deciding (202 `operation_pending`, chief-rush 12-29 item a): the start is being accepted
 * or refused right now. Not a failure and not "not found": the desktop keeps looking.
 */
export function isHostUpgradePending(v: unknown): boolean {
  const x = obj(v);
  return !!x && !str(x.operationId) && (x.code === "operation_pending" || obj(x.error)?.code === "operation_pending");
}

/**
 * The host dropped the record after its retention (410 `operation_expired`, chief-rush 12-29 item f): the outcome stays
 * unknown (never "not started"), but no lookup will ever answer again, so the desktop stops looking and lets the owner
 * put it away after checking the installed version.
 */
export const isOperationExpired = (e: Pick<HostUpgradeRefusal, "status" | "code"> | null | undefined): boolean => e?.status === 410 && e.code === "operation_expired";

export const isOperationNotFound = (e: Pick<HostUpgradeRefusal, "status" | "code"> | null | undefined): boolean => e?.status === 404 && e.code === "operation_not_found";

// ---------------------------------------------------------------------------------------------------------------------
// Readers

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const time = (v: unknown): string | null => {
  const s = str(v);
  return s && Number.isFinite(Date.parse(s)) ? s : null;
};

function readCode(v: unknown): HostUpgradeCode | null {
  const x = obj(v);
  const code = str(x?.code);
  return code ? { code, message: str(x?.message) } : null;
}

function readNotes(v: unknown): Record<string, string> | null {
  const x = obj(v);
  if (!x) return null;
  const out = Object.fromEntries(Object.entries(x).filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1]));
  return Object.keys(out).length ? out : null;
}

function readBlockers(v: unknown): HostUpgradeBlocker[] {
  return list(v).flatMap((b): HostUpgradeBlocker[] => {
    const x = obj(b);
    const code = str(x?.code);
    return code ? [{ code, detail: str(x?.detail), sessionId: str(x?.sessionId), minimumDesktopVersion: str(x?.minimumDesktopVersion) }] : [];
  });
}

function readPart(v: unknown, fallback: string): HostUpgradeResultPart {
  const x = obj(v);
  return { state: str(x?.state) ?? fallback, expected: count(x?.expected), done: count(x?.done) };
}

function readResult(v: unknown): HostUpgradeResult | null {
  const x = obj(v);
  if (!x) return null;
  const version = obj(x.version);
  const online = obj(x.online);
  return {
    version: { state: str(version?.state) ?? "pending", release: str(version?.release) },
    online: {
      ...readPart(online, "pending"),
      keptOffline: list(online?.keptOffline).flatMap((k) => {
        const y = obj(k);
        const sessionId = str(y?.sessionId);
        return sessionId ? [{ sessionId, name: str(y?.name), reason: str(y?.reason) ?? "unknown" }] : [];
      }),
    },
    pauses: readPart(x.pauses, "pending"),
  };
}

export function readHostUpgradeOperation(v: unknown): HostUpgradeOperation | null {
  const x = obj(v);
  const operationId = str(x?.operationId);
  if (!x || !operationId) return null;
  return {
    operationId,
    requestId: str(x.requestId),
    fromRelease: str(x.fromRelease),
    toRelease: str(x.toRelease),
    phase: str(x.phase) ?? "unknown",
    revision: count(x.revision),
    startedAt: time(x.startedAt),
    finishedAt: time(x.finishedAt),
    blockers: readBlockers(x.blockers),
    nextStep: str(x.nextStep),
    result: readResult(x.result),
    error: readCode(x.error),
    failedStep: str(x.failedStep),
    cancellable: x.cancellable === true,
  };
}

export function readHostUpgrade(v: unknown): HostUpgradeView {
  const x = obj(v) ?? {};
  const installed = obj(x.installed);
  const check = obj(x.check);
  const target = obj(x.target);
  const release = str(target?.release);
  const prepare = obj(x.prepare);
  const signature = obj(x.signature);
  const space = obj(x.space);
  const impact = obj(x.impact);
  const rollback = obj(x.rollback);
  return {
    contract: str(x.contract),
    instanceId: str(x.instanceId),
    revision: count(x.revision),
    installed: { release: str(installed?.release), commit: str(installed?.commit) },
    check: { state: str(check?.state) ?? "idle", at: time(check?.at), error: readCode(check?.error) },
    target: target && release ? { release, publishedAt: time(target.publishedAt), notes: readNotes(target.notes), migrationClass: str(target.migrationClass) ?? "unknown", nativeVersion: str(target.nativeVersion) } : null,
    prepare: { state: str(prepare?.state) ?? "none", progress: num(prepare?.progress) === null ? null : Math.min(1, num(prepare?.progress)!), error: readCode(prepare?.error) },
    signature: { state: str(signature?.state) ?? "unknown", keyId: str(signature?.keyId), detail: str(signature?.detail) },
    space: {
      state: str(space?.state) ?? "unknown",
      volumes: list(space?.volumes).flatMap((s) => {
        const y = obj(s);
        const label = str(y?.label);
        return label ? [{ label, requiredBytes: count(y?.requiredBytes), freeBytes: count(y?.freeBytes) }] : [];
      }),
    },
    impact: {
      agents: count(impact?.agents),
      busy: count(impact?.busy),
      online: count(impact?.online),
      offline: count(impact?.offline),
      paused: count(impact?.paused),
      jobs: count(impact?.jobs),
      sessions: list(impact?.sessions).flatMap((s) => {
        const y = obj(s);
        const sessionId = str(y?.sessionId);
        return sessionId ? [{ sessionId, name: str(y?.name), runtime: str(y?.runtime), state: str(y?.state) ?? "unknown" }] : [];
      }),
      downtimeSecs: num(impact?.downtimeSecs),
      waitIdleMaxSecs: num(impact?.waitIdleMaxSecs),
    },
    rollback: { automatic: rollback?.automatic === true, to: str(rollback?.to), oneWay: rollback?.oneWay === true },
    blockers: readBlockers(x.blockers),
    planId: str(x.planId),
    operation: readHostUpgradeOperation(x.operation),
  };
}

export function readHostUpgradeReceipt(v: unknown, requestId: string): HostUpgradeReceipt {
  const x = obj(v);
  const operationId = str(x?.operationId);
  if (!operationId) throw new Error("host upgrade receipt without operationId");
  return { requestId: str(x?.requestId) ?? requestId, operationId, revision: typeof x?.revision === "number" && Number.isInteger(x.revision) ? x.revision : null };
}

/** `cutex/host/upgradeChanged` params (revision + the operation it is about), or null. */
export function hostUpgradeChangedOf(envelope: { cutex?: { method?: string; params?: unknown } } | null | undefined): { revision: number; operationId: string | null } | null {
  if (envelope?.cutex?.method !== HOST_UPGRADE_CHANGED_EVENT) return null;
  const p = obj(envelope.cutex.params);
  return p ? { revision: count(p.revision), operationId: str(p.operationId) } : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Request checks (main): only these shapes reach cutex.

const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,199}$/;
const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const RELEASE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/;
export const isHostUpgradeId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
export const isHostUpgradeRequestId = (v: unknown): v is string => typeof v === "string" && REQUEST_ID.test(v);

export function checkHostUpgradeStart(v: unknown): HostUpgradeStart | null {
  const x = obj(v);
  if (!x || !isHostUpgradeRequestId(x.requestId) || !isHostUpgradeId(x.planId) || typeof x.expectedRelease !== "string" || !RELEASE.test(x.expectedRelease)) return null;
  if (x.confirmOneWay !== undefined && x.confirmOneWay !== x.expectedRelease) return null;
  return { requestId: x.requestId, planId: x.planId, expectedRelease: x.expectedRelease, ...(x.confirmOneWay !== undefined ? { confirmOneWay: x.expectedRelease } : {}) };
}

export function checkHostUpgradeLookup(v: unknown): HostUpgradeLookup | null {
  const x = obj(v);
  if (!x) return null;
  if (x.operationId !== undefined) return isHostUpgradeId(x.operationId) && x.requestId === undefined ? { operationId: x.operationId } : null;
  return isHostUpgradeRequestId(x.requestId) ? { requestId: x.requestId } : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// 签名引导安装器: the fallback for an older public host or a hand-deployed install (chief-rush
// everflow/signed-bootstrap 06c086213, docs/everflow-bootstrap.md). Assets of the GitHub release `cutex-<release>`;
// each has a detached `.minisig`. The launcher takes no arguments and refuses URL / key overrides.

export const BOOTSTRAP_REPO = CORE_REPO_URL;
/**
 * The bare `cutex.release` value of the signed release manifest whose GitHub release `cutex-<release>` carries the
 * bootstrap assets (the tag is always `cutex-${manifest.cutex.release}`). The backend's Sign release attaches both
 * launchers and their `.minisig` there (build-cutex.sh, sign-and-upload.sh); this desktop ships in the same 0.3.1 set,
 * after that release is public. null opens the releases list instead. Never a guessed `0.3.1-beta.*`.
 */
export const BOOTSTRAP_RELEASE: string | null = "0.3.1";
export const BOOTSTRAP_ASSETS = { windows: "cutex-bootstrap-windows-x64.exe", linux: "cutex-bootstrap-linux-x64" } as const;
export type BootstrapPlatform = keyof typeof BOOTSTRAP_ASSETS;

/** The host platform from `/v2/host.platform` (windows / linux; macOS and others have no launcher). */
export function bootstrapPlatform(platform: string | null | undefined): BootstrapPlatform | null {
  const p = (platform ?? "").toLowerCase();
  if (p === "windows" || p === "win32") return "windows";
  if (p === "linux") return "linux";
  return null;
}

/**
 * The host architecture from `/v2/host.arch`: "x64" (x86_64, the only launcher build), "other" (a known unsupported
 * one: not recommended) or null (unknown: older host; both launchers are listed, labelled x64).
 */
export function bootstrapArch(arch: string | null | undefined): "x64" | "other" | null {
  const a = (arch ?? "").toLowerCase();
  if (!a) return null;
  return a === "x86_64" || a === "x64" || a === "amd64" ? "x64" : "other";
}

export interface BootstrapLinks {
  /** The release page (with the tag) or the releases list. */
  page: string;
  /** Direct asset + signature downloads (only with a known tag). */
  asset: string | null;
  signature: string | null;
  name: string;
}

export function bootstrapLinks(platform: BootstrapPlatform, release: string | null = BOOTSTRAP_RELEASE): BootstrapLinks {
  const name = BOOTSTRAP_ASSETS[platform];
  if (!release) return { page: `${BOOTSTRAP_REPO}/releases`, asset: null, signature: null, name };
  const tag = `cutex-${release}`;
  const base = `${BOOTSTRAP_REPO}/releases/download/${encodeURIComponent(tag)}/${name}`;
  return { page: `${BOOTSTRAP_REPO}/releases/tag/${encodeURIComponent(tag)}`, asset: base, signature: `${base}.minisig`, name };
}
