// Quota guard (cutex `quota-guard`, cutex docs/quota-guard.md): per Claude subscription agent, opt in. When the
// account's 5-hour window reaches `usedPercent` (50–99, default 98), cutex pauses the agent before its next tool
// call (an owner pause, pauseId prefix `quota-guard:`), keeps the 1-hour prompt cache warm about every 50 idle
// minutes while paused, and resumes it after the window resets. An owner resume (or 立即恢复) overrides the guard
// until that window resets. Wire shapes of `GET /v2/quota-guard[?sessionId=]`, `PUT / DELETE
// /v2/quota-guard/{sessionId}`, `POST /v2/quota-guard/{sessionId}/resume` and the host event
// `cutex/quotaGuard/changed` (cutex schema export `quota-guard`).

import type { AgentPause } from "./agentPause";
import type { CutexRefusal } from "./ipc";

export const QUOTA_GUARD_FEATURE = "quota-guard";
export const QUOTA_GUARD_CHANGED_EVENT = "cutex/quotaGuard/changed";
export const QUOTA_GUARD_PAUSE_PREFIX = "quota-guard:";
export const QUOTA_GUARD_DEFAULT_PERCENT = 98;
export const QUOTA_GUARD_RANGE = [50, 99] as const;

/** The account's latest 5-hour window: `runtime` the usage a request reported, `usage` the stored / forced reading. */
export interface QuotaGuardWindow {
  usedPercent: number;
  resetAt: string | null;
  observedAt: string | null;
  source: string;
  /** false: the reading's window has already reset. */
  current: boolean;
}

/**
 * A guard pause: `paused` it holds the agent; `placing` the pause is being placed (transient; shown like `paused`);
 * `overridden` the owner resumed or took it over (no pause until its window resets).
 */
export interface QuotaGuardTrip {
  state: "placing" | "paused" | "overridden";
  pauseId: string;
  usedPercent: number;
  threshold: number;
  resetAt: string | null;
  trippedAt: string | null;
  /** When the guard lifts its pause (reset + jitter), or when an override ends. */
  resumeAt: string | null;
  keepalives: number;
  estimatedCacheReadTokens: number;
  lastKeepaliveAt: string | null;
  cacheFreshAt: string | null;
  /** Why keepalives stopped (ttl_5m, unsupported, no_cache, or `failed: <reason>` after three failures); null while they run. */
  keepaliveOff: string | null;
  /** Consecutive failed keepalives of this trip. */
  keepaliveFailures: number;
  /** A recorded lift (guard disabled / 立即恢复) not done yet, e.g. while an incoming review holds the agent. */
  releasePending: "clear" | "resumeNow" | null;
}

export interface QuotaGuardOutcome {
  at: string;
  /** tripped | resumed | overridden | rescheduled | enabled | updated | disabled */
  result: string;
  reason: string | null;
}

export interface QuotaGuardView {
  cutexSessionId: string;
  enabled: boolean;
  usedPercent: number;
  /** Keep the prompt cache warm while paused; off by default until a paid end-to-end test has passed. */
  keepalive: boolean;
  stopSubagents: boolean;
  /** owner | director: who turned the guard on or last changed it (a Director cannot change an owner-set guard). */
  setBy: string | null;
  /** The Director's session when `setBy` is director. */
  setBySession: string | null;
  setAt: string | null;
  note: string | null;
  /** The Claude subscription account; null: the agent cannot use the guard (not a Claude subscription agent). */
  accountId: string | null;
  /** false: cutex refuses the guard for this agent (the account has no 5-hour window); absent from older cutex: true. */
  supported: boolean;
  /** Why not: not_claude | api_key | no_five_hour_window (a plan without one, e.g. Claude Ultra); null while it applies. */
  unsupportedReason: string | null;
  window: QuotaGuardWindow | null;
  trip: QuotaGuardTrip | null;
  last: QuotaGuardOutcome | null;
}

/** `PUT /v2/quota-guard/{sessionId}`: enables the guard with these settings (absent fields keep / default). */
export interface QuotaGuardPatch {
  usedPercent?: number;
  keepalive?: boolean;
  stopSubagents?: boolean;
}

export type QuotaGuardChange = { action: "set"; patch: QuotaGuardPatch } | { action: "clear" } | { action: "resume" };

/** The answer of a change: the new view (`trip.releasePending` when the lift will happen later), or cutex's refusal. */
export type QuotaGuardResult = { ok: true; view: QuotaGuardView } | { ok: false; error: CutexRefusal };

/** The body of a PUT, rebuilt from the known fields only (main never forwards a renderer object as it came). */
export function quotaGuardBody(patch: QuotaGuardPatch): QuotaGuardPatch {
  const body: QuotaGuardPatch = {};
  if (patch.usedPercent !== undefined) {
    const n = patch.usedPercent;
    if (!Number.isInteger(n) || n < QUOTA_GUARD_RANGE[0] || n > QUOTA_GUARD_RANGE[1]) throw new Error("invalid quota guard threshold");
    body.usedPercent = n;
  }
  if (patch.keepalive !== undefined) body.keepalive = patch.keepalive === true;
  if (patch.stopSubagents !== undefined) body.stopSubagents = patch.stopSubagents === true;
  return body;
}

const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/** A well-formed view (defaults filled in), else null. */
export function parseQuotaGuardView(value: unknown): QuotaGuardView | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.cutexSessionId !== "string" || typeof v.enabled !== "boolean") return null;
  const w = v.window && typeof v.window === "object" ? v.window as Record<string, unknown> : null;
  const tr = v.trip && typeof v.trip === "object" ? v.trip as Record<string, unknown> : null;
  const l = v.last && typeof v.last === "object" ? v.last as Record<string, unknown> : null;
  return {
    cutexSessionId: v.cutexSessionId,
    enabled: v.enabled,
    usedPercent: num(v.usedPercent, QUOTA_GUARD_DEFAULT_PERCENT),
    keepalive: v.keepalive === true,
    stopSubagents: v.stopSubagents !== false,
    setBy: text(v.setBy),
    setBySession: text(v.setBySession),
    setAt: text(v.setAt),
    note: text(v.note),
    accountId: text(v.accountId),
    supported: v.supported !== false,
    unsupportedReason: v.supported === false ? text(v.unsupportedReason) : null,
    window: w && typeof w.usedPercent === "number" ? {
      usedPercent: w.usedPercent, resetAt: text(w.resetAt), observedAt: text(w.observedAt), source: text(w.source) ?? "", current: w.current !== false,
    } : null,
    trip: tr && (tr.state === "placing" || tr.state === "paused" || tr.state === "overridden") && typeof tr.pauseId === "string" ? {
      state: tr.state, pauseId: tr.pauseId, usedPercent: num(tr.usedPercent), threshold: num(tr.threshold, QUOTA_GUARD_DEFAULT_PERCENT),
      resetAt: text(tr.resetAt), trippedAt: text(tr.trippedAt), resumeAt: text(tr.resumeAt), keepalives: num(tr.keepalives),
      estimatedCacheReadTokens: num(tr.estimatedCacheReadTokens), lastKeepaliveAt: text(tr.lastKeepaliveAt),
      cacheFreshAt: text(tr.cacheFreshAt), keepaliveOff: text(tr.keepaliveOff), keepaliveFailures: num(tr.keepaliveFailures),
      releasePending: tr.releasePending === "clear" || tr.releasePending === "resumeNow" ? tr.releasePending : null,
    } : null,
    last: l && typeof l.at === "string" && typeof l.result === "string" ? { at: l.at, result: l.result, reason: text(l.reason) } : null,
  };
}

export interface QuotaGuardChangeEvent {
  cutexSessionId: string;
  reason: string;
  quotaGuard: QuotaGuardView;
}

/** A `cutex/quotaGuard/changed` envelope's params, or null for any other event / a malformed one. */
export function quotaGuardChangeOf(envelope: { cutex?: { method?: string; params?: unknown } | null } | null | undefined): QuotaGuardChangeEvent | null {
  if (envelope?.cutex?.method !== QUOTA_GUARD_CHANGED_EVENT) return null;
  const p = envelope.cutex.params as { cutexSessionId?: unknown; reason?: unknown; quotaGuard?: unknown } | undefined;
  const view = parseQuotaGuardView(p?.quotaGuard);
  if (!p || typeof p.cutexSessionId !== "string" || !view || view.cutexSessionId !== p.cutexSessionId) return null;
  return { cutexSessionId: p.cutexSessionId, reason: typeof p.reason === "string" ? p.reason : "", quotaGuard: view };
}

/** The trip holds the agent (a placing trip is about to). */
export function quotaGuardHolds(trip: QuotaGuardTrip | null | undefined): boolean {
  return !!trip && (trip.state === "paused" || trip.state === "placing");
}

/** The guard placed this pause: an owner pause with the reserved prefix, from no session (cutex is_guard_pause). */
export function isQuotaGuardPause(pause: Pick<AgentPause, "by" | "pauseId" | "byCutexSessionId"> | null | undefined): boolean {
  return !!pause && pause.by === "owner" && !pause.byCutexSessionId && !!pause.pauseId?.startsWith(QUOTA_GUARD_PAUSE_PREFIX);
}
