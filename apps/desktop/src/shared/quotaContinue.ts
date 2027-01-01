// Quota auto-continue (cutex `claude-quota-auto-continue`, Codex `native-quota-auto-continue`): when an agent's turn fails on
// an exhausted usage limit, cutex sends it one continuation when the limit resets (+ 30–119 s), per
// agent, default on. Wire shapes of `GET /v2/quota-auto-continue?sessionId=`, `PATCH
// /v2/quota-auto-continue/{sessionId}`, `DELETE /v2/quota-auto-continue/{sessionId}/pending` and the host
// event `cutex/quotaAutoContinue/changed` (cutex schema export `quota-auto-continue`).

import type { CutexRefusal } from "./ipc";

export const QUOTA_CONTINUE_FEATURE = "claude-quota-auto-continue";
/** Codex (Native) agents (cutex `native-quota-auto-continue`): same routes, state and event. */
export const NATIVE_QUOTA_CONTINUE_FEATURE = "native-quota-auto-continue";
/**
 * The capability per runtime whose agents continue after a usage limit. A runtime that gains it adds its line here; the
 * agent page's switch, the agent menu and the composer strip follow.
 */
export const QUOTA_CONTINUE_RUNTIMES: Readonly<Record<string, string>> = { claude: QUOTA_CONTINUE_FEATURE, codex: NATIVE_QUOTA_CONTINUE_FEATURE };
export const QUOTA_CONTINUE_CHANGED_EVENT = "cutex/quotaAutoContinue/changed";
/**
 * Layered defaults (cutex `quota-auto-continue-layers-v1`): the agent's own switch over its account's (profile) over a
 * global one, default on. Without it the agent page keeps the single switch.
 */
export const QUOTA_CONTINUE_LAYERS_FEATURE = "quota-auto-continue-layers-v1";
export const QUOTA_DEFAULTS_CHANGED_EVENT = "cutex/quotaAutoContinue/defaultsChanged";

/** A layer's own switch: follow the layer above, on, off. */
export type QuotaSetting = "inherit" | "on" | "off";
export const QUOTA_SETTINGS: readonly QuotaSetting[] = ["inherit", "on", "off"];
/** The layer an agent's effective switch comes from. */
export type QuotaSource = "agent" | "account" | "global";

export interface QuotaDefaultsAccount {
  /** Profile id. */
  accountId: string;
  name: string;
  setting: QuotaSetting;
}

/** `GET /v2/quota-auto-continue/defaults` (also the answer of both PUTs). */
export interface QuotaDefaults {
  hostId?: string;
  global: boolean;
  accounts: QuotaDefaultsAccount[];
}

export type QuotaDefaultsResult = { ok: true; defaults: QuotaDefaults } | { ok: false; error: CutexRefusal };

/** A `cutex/quotaAutoContinue/defaultsChanged` envelope's params, or null for any other event / a malformed one. */
export function quotaDefaultsChangeOf(envelope: { cutex?: { method?: string; params?: unknown } | null } | null | undefined): QuotaDefaults | null {
  if (envelope?.cutex?.method !== QUOTA_DEFAULTS_CHANGED_EVENT) return null;
  const p = envelope.cutex.params as Partial<QuotaDefaults> | undefined;
  if (!p || typeof p.global !== "boolean" || !Array.isArray(p.accounts)) return null;
  return { global: p.global, accounts: p.accounts };
}

/** The accounts that do not follow the global switch. */
export function ownAccountSettings(defaults: QuotaDefaults | null | undefined): QuotaDefaultsAccount[] {
  return defaults?.accounts.filter((a) => a.setting !== "inherit") ?? [];
}

/** An account's effective switch: its own, else the global one. */
export function accountEffective(defaults: QuotaDefaults, accountId: string): boolean {
  const own = defaults.accounts.find((a) => a.accountId === accountId)?.setting;
  return own === "on" ? true : own === "off" ? false : defaults.global;
}

export interface QuotaContinuePending {
  /** When the continuation is sent (the reset + jitter), RFC 3339. */
  at: string;
  /** When the exhausted limit resets. */
  resetAt: string | null;
  accountId: string | null;
  /** The turn that hit the limit. */
  turnId: string | null;
  scheduledAt: string;
  /** r289: `at` is an estimate (cutex probes, at most `probeCount` times), not a fixed send time. */
  estimated?: boolean;
  probeCount?: number;
  /** r289: always false while pending (the queued delegation redelivery is a separate outcome). */
  asksRedelivered?: boolean;
}

/**
 * Which hover a pending continuation gets (bugs §4): `exact` a reset time and a send time, `estimated` the reset is
 * unknown and `at` is when cutex checks, `noReset` a send time without a reset time, `none` no time yet.
 */
export function quotaHintKind(pending: Pick<QuotaContinuePending, "at" | "resetAt" | "estimated">): "exact" | "estimated" | "noReset" | "none" {
  if (!pending.at) return "none";
  if (pending.estimated) return "estimated";
  return pending.resetAt ? "exact" : "noReset";
}

export interface QuotaContinueOutcome {
  at: string;
  result: "fired" | "skipped" | "cancelled" | "failed";
  /** e.g. resetUnknown, creditsDepleted, notIncluded, windowAlreadyContinued, offline, ownerMessage, owner, turnCompleted; a submit disposition when fired. */
  reason: string | null;
  resetAt: string | null;
}

/**
 * Why cutex did not schedule a continuation it never guesses for (Codex: no reset to wait for): the strip says so for
 * a while instead of a time.
 */
export const QUOTA_SKIP_REASONS = ["resetUnknown", "creditsDepleted", "notIncluded"] as const;
export type QuotaSkipReason = (typeof QUOTA_SKIP_REASONS)[number];
/** How long such a skip stays in the composer (then it is history). */
export const QUOTA_SKIP_SHOWN_MS = 6 * 3_600_000;

/** The skip the composer shows: the last outcome was skipped for one of those reasons, recently, with nothing pending. */
export function quotaSkipShown(view: Pick<QuotaContinueView, "pending" | "last"> | null | undefined, now: number): QuotaSkipReason | null {
  const last = view?.last;
  if (!last || view.pending || last.result !== "skipped" || !(QUOTA_SKIP_REASONS as readonly string[]).includes(last.reason ?? "")) return null;
  const at = Date.parse(last.at);
  return Number.isFinite(at) && now - at >= 0 && now - at < QUOTA_SKIP_SHOWN_MS ? (last.reason as QuotaSkipReason) : null;
}

export interface QuotaContinueView {
  cutexSessionId: string;
  /** The switch that applies (with layers: the agent's own, else its account's, else the global one). */
  enabled: boolean;
  /** Layers only: the agent's own switch. */
  setting?: QuotaSetting;
  /** Layers only: where `enabled` comes from. */
  source?: QuotaSource;
  /** Layers only: the account (profile) the agent follows; null: none (or deleted), the global switch applies. */
  account?: { id: string; name: string } | null;
  pending: QuotaContinuePending | null;
  last: QuotaContinueOutcome | null;
}

export type QuotaContinueChangeReason = "scheduled" | "cancelled" | "fired" | "skipped" | "failed" | "enabled" | "disabled";

export interface QuotaContinueChange {
  cutexSessionId: string;
  reason: QuotaContinueChangeReason;
  quotaAutoContinue: QuotaContinueView;
  hostId: string;
}

/** A `cutex/quotaAutoContinue/changed` envelope's params, or null for any other event / a malformed one. */
export function quotaContinueChangeOf(envelope: { cutex?: { method?: string; params?: unknown } | null } | null | undefined): QuotaContinueChange | null {
  if (envelope?.cutex?.method !== QUOTA_CONTINUE_CHANGED_EVENT) return null;
  const p = envelope.cutex.params as Partial<QuotaContinueChange> | undefined;
  const view = p?.quotaAutoContinue;
  if (!p || typeof p.cutexSessionId !== "string" || !view || typeof view.enabled !== "boolean" || view.cutexSessionId !== p.cutexSessionId) return null;
  return p as QuotaContinueChange;
}

/** The answer of a switch / cancel: the new view, or cutex's refusal. */
export type QuotaContinueResult = { ok: true; view: QuotaContinueView } | { ok: false; error: CutexRefusal };

/** HH:MM of the continuation (明天 / Tomorrow prefix when it is not today), local time. */
export function continueClock(at: string, now: number, locale: string): string {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const today = new Date(now);
  const dayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const day = 86_400_000;
  if (ms < dayStart + day) return clock;
  const zh = locale === "zh-CN";
  if (ms < dayStart + 2 * day) return zh ? `明天 ${clock}` : `tomorrow ${clock}`;
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${clock}`;
}
