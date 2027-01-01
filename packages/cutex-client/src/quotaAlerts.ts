// 额度提醒发送方式 (cutex `profile-quota-alert-mode-v1`, owner 2026-12-15; contract
// .claude/reports/quota-alert-mode-contract-20261215.md): whether the host sends agents its quota alerts (「约 HH:MM 用完」)
// — always, only for a window the owner turned on for its current cycle, or never (the default). One host-wide mode
// (GET / PUT /v2/profile-quota-alerts); per Profile, its windows' 本周期提醒 (GET / PUT /v2/profiles/{profile}/quota-alerts),
// shared by every Profile of the same quota pool. The usage panel, forecasts and the owner's own notices are not affected.
// Read here for the desktop and the phone alike; a mode this version does not know keeps its raw code.

export const QUOTA_ALERT_MODE_FEATURE = "profile-quota-alert-mode-v1";
export const QUOTA_ALERT_MODES = ["always", "thisCycle", "off"] as const;
export type QuotaAlertKnownMode = (typeof QUOTA_ALERT_MODES)[number];
/** One of QUOTA_ALERT_MODES, or a newer host's code as sent. */
export type QuotaAlertMode = QuotaAlertKnownMode | (string & {});
/** The window's cycle ended (or moved) since it was read: read again, then the owner decides for the new cycle. */
export const QUOTA_ALERT_CYCLE_CHANGED = "quota_alert_cycle_changed";
/** The host-wide mode changed since it was read: read it again. */
export const QUOTA_ALERT_MODE_CHANGED = "quota_alert_mode_changed";

export const isQuotaAlertKnownMode = (v: unknown): v is QuotaAlertKnownMode => typeof v === "string" && (QUOTA_ALERT_MODES as readonly string[]).includes(v);

/** One quota window of a Profile (its id is the usage panel's gauge id). */
export interface QuotaAlertWindow {
  id: string;
  /** The current cycle's end (Unix seconds) from the host's cached reading, or null when it has none. */
  resetAt: number | null;
  /** 本周期提醒 is on for this cycle. */
  armed: boolean;
}

export interface ProfileQuotaAlerts {
  mode: QuotaAlertMode;
  windows: QuotaAlertWindow[];
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const modeOf = (v: unknown): QuotaAlertMode | null => (typeof v === "string" && v.trim() ? v : null);

/** `{mode}` (GET / PUT /v2/profile-quota-alerts); null when it is not one. */
export function readQuotaAlertMode(v: unknown): QuotaAlertMode | null {
  return modeOf(obj(v)?.mode);
}

function readWindow(v: unknown): QuotaAlertWindow | null {
  const o = obj(v);
  if (!o || typeof o.id !== "string" || !o.id) return null;
  const resetAt = typeof o.resetAt === "number" && Number.isFinite(o.resetAt) && o.resetAt > 0 ? Math.floor(o.resetAt) : null;
  return { id: o.id, resetAt, armed: o.armed === true };
}

/** `{mode, windows}` (GET / PUT /v2/profiles/{profile}/quota-alerts); a window that does not read is left out. */
export function readProfileQuotaAlerts(v: unknown): ProfileQuotaAlerts | null {
  const o = obj(v);
  const mode = modeOf(o?.mode);
  if (!o || !mode || !Array.isArray(o.windows)) return null;
  return { mode, windows: o.windows.map(readWindow).filter((w): w is QuotaAlertWindow => !!w) };
}

/**
 * Whether 本周期提醒 counts as on now: armed for a cycle that has not ended (a cycle that changed since is off without
 * a write — the host drops it the same way).
 */
export function quotaAlertArmedNow(w: QuotaAlertWindow, nowSeconds = Date.now() / 1000): boolean {
  return w.armed && w.resetAt !== null && w.resetAt > nowSeconds;
}
