// Preview data for the quota forecast and 「谁在用」 (design 052): `GET /v2/usage/quota-history` built from the
// mock gauges (dev/mockBridge MOCK_QUOTA) as a straight line back from each current reading, and a
// `GET /v2/usage/quota-attribution` answer for the claude profile's windows.
// 额度变化 (components/settings/QuotaTrend) reads 30 days of the same history.
// `?quota=burn`: the claude 5h window burns ~34 %/h (runs out in ~40 min) and the weekly one runs out before
// its reset; `?quota=uncal`: attribution without a calibration (shares only).
import type { QuotaGauge } from "../../../shared/ipc";
import type { QuotaAttribution, QuotaHistory, QuotaSnapshot } from "../../../shared/quotaAttribution";

const params = typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);
export const QUOTA_BURN = params.get("quota") === "burn";
const UNCALIBRATED = params.get("quota") === "uncal";

/** Percent points per hour each mock window has been spending. */
const RATES: Record<string, Record<string, number>> = {
  claude: { "claude-0": QUOTA_BURN ? 34 : 3, "claude-1": QUOTA_BURN ? 0.8 : 0.3, "claude-2": 0.1 },
  GLM: { primary: 9, "extra-0": 0.5 },
  Kimi: { primary: 20, "extra-0": 0.4, "extra-1": 0.05 },
};

const WINDOW_SECS: Record<string, number> = { "5h": 5 * 3600, "7d": 7 * 86400, "fable 7d": 7 * 86400, week: 7 * 86400, weekly: 7 * 86400, month: 30 * 86400 };
const STEP = 15 * 60;

/** Earlier cycles spend at a varying pace (a fixed pseudo-random factor per cycle), more by day than by night. */
const factor = (n: number) => 0.55 + ((Math.sin(n * 12.9898) * 43758.5453) % 1 + 1) % 1 * 0.9;
const daytime = (ts: number) => { const h = new Date(ts * 1000).getHours(); return h >= 9 && h < 23 ? 1.3 : 0.35; };
/** An 18-hour stretch 9 days ago with no readings (the host was off): the chart leaves it as a gap. */
const OFF = [Date.now() / 1000 - 9 * 86400, Date.now() / 1000 - 9 * 86400 + 18 * 3600] as const;
/** `?quotatrend=none`: no history at all (额度变化's empty line); claude-work never has any. */
const NO_HISTORY = params.get("quotatrend") === "none";

/** Local midnight of a "YYYY-MM-DD" (cutex filters by local day). */
const dayStart = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y!, m! - 1, d!).getTime() / 1000; };

/**
 * Snapshots every 15 minutes over the asked days (up to 30): the current cycle of each window is a straight line back
 * from its reading (the forecast's slope), earlier cycles refill to 100 % at each reset and drain again; balances run
 * back up from the current value with one top-up 12 days ago.
 */
export function mockQuotaHistory(profile: string, gauges: readonly QuotaGauge[], query: { from: string; to: string }): QuotaHistory {
  const now = Date.now() / 1000;
  const snapshots: QuotaSnapshot[] = [];
  const since = Math.max(dayStart(query.from), now - 30 * 86400);
  const until = Math.min(dayStart(query.to) + 86400, now);
  if (NO_HISTORY || profile === "claude-work") return { from: query.from, to: query.to, profile, snapshots };
  for (const g of gauges) {
    const observed = g.observedAt ?? now;
    const first = Math.ceil(since / STEP) * STEP;
    if (g.kind === "balance") {
      const current = Number((g.balance ?? "").replace(/[^\d.-]/g, ""));
      if (!Number.isFinite(current)) continue;
      const prefix = /^[^\d-]*/.exec(g.balance ?? "")![0];
      const perDay = Math.max(1.6, current * 0.012);
      const topUp = observed - 12 * 86400;
      for (let ts = first; ts < Math.min(observed, until); ts += STEP) {
        if (ts >= OFF[0] && ts < OFF[1]) continue;
        let value = current + (perDay * (observed - ts)) / 86400;
        if (ts < topUp) value -= Math.max(30, current * 0.4);
        snapshots.push({ ts, profile, profileId: profile, gaugeId: g.id, label: g.label, kind: "balance", remainingPercent: null, balance: `${prefix}${Math.max(0, value).toFixed(2)}`, resetAt: null });
      }
      continue;
    }
    if (g.remainingPercent === null) continue;
    const rate = RATES[profile]?.[g.id] ?? 0.5;
    const length = WINDOW_SECS[(g.windowLabel ?? "").toLowerCase()] ?? 5 * 3600;
    const reset = g.resetAt ?? observed + length / 2;
    const cycleStart = reset - length;
    for (let ts = first; ts < Math.min(observed, until); ts += STEP) {
      if (ts >= OFF[0] && ts < OFF[1]) continue;
      let remaining: number;
      let resetAt: number;
      if (ts >= cycleStart) {
        remaining = Math.min(100, g.remainingPercent + (rate * (observed - ts)) / 3600);
        resetAt = reset;
      } else {
        const n = Math.ceil((cycleStart - ts) / length);
        const start = cycleStart - n * length;
        resetAt = start + length;
        // Short windows: a few hours of use per cycle; long ones: the week's pace with a factor.
        const spent = length <= 6 * 3600 ? ((ts - start) / length) * 60 * factor(n) * daytime(start + length / 2) : ((ts - start) / 3600) * rate * 1.15 * factor(n);
        remaining = Math.max(0, 100 - spent);
      }
      snapshots.push({ ts, profile, profileId: profile, gaugeId: g.id, label: g.label, kind: "window", remainingPercent: Math.round(remaining * 10) / 10, balance: null, resetAt });
    }
  }
  snapshots.sort((a, b) => a.ts - b.ts);
  return { from: query.from, to: query.to, profile, snapshots };
}

/** Who used the claude account's window: Kai (working now), Sora, a hidden probe, a deleted session. */
export function mockQuotaAttribution(profile: string, window: string, gauges: readonly QuotaGauge[]): QuotaAttribution | null {
  if (profile !== "claude") return null;
  const g = gauges.find((x) => x.kind === "window" && x.windowLabel === window);
  if (!g || g.remainingPercent === null) return null;
  const used = 100 - g.remainingPercent;
  const unitsPerPercent = 260_000;
  const shares: [string | null, string | null, number, boolean, boolean][] = [
    ["kai", "Kai", 0.5, true, false],
    ["sora", "Sora", 0.31, false, false],
    ["hidden-claude", "explicit-launch-probe", 0.05, false, false],
    ["old-claude", null, 0.03, false, true],
  ];
  const now = Math.round(Date.now() / 1000);
  const length = window === "7d" ? 7 * 86400 : 5 * 3600;
  const total = shares.reduce((n, x) => n + x[2], 0);
  return {
    contractVersion: 1,
    account: { id: "ca-mock", label: "Claude Max" },
    window: { label: window, startAt: g.resetAt ? g.resetAt - length : now - length, resetAt: g.resetAt, usedPercent: used, observedAt: g.observedAt },
    forecast: null,
    calibration: { unitsPerPercent: UNCALIBRATED ? null : unitsPerPercent, windows: UNCALIBRATED ? 0 : window === "7d" ? 3 : 9, confidence: UNCALIBRATED || window === "7d" ? "low" : "high" },
    rows: shares.map(([id, name, share, running, deleted]) => ({
      cutexSessionId: id,
      agentName: name,
      sessionDeleted: deleted,
      profile: "claude",
      model: "claude-opus-5-5",
      units: Math.round(used * share * unitsPerPercent),
      share: Math.round((share / total) * 1000) / 10,
      percent: UNCALIBRATED ? null : Math.round(used * share * 10) / 10,
      backgroundUnits: 0,
      backgroundShare: 0,
      requests: Math.max(1, Math.round(share * 12)),
      lastAt: now - Math.round((1 - share) * 3600),
      running,
    })),
    totalUnits: Math.round(used * total * unitsPerPercent),
    attributedPercent: UNCALIBRATED ? null : Math.round(used * total * 10) / 10,
    unattributedPercent: UNCALIBRATED ? null : Math.round(used * 0.11 * 10) / 10,
    tolerancePercent: 8,
    inFlight: [{ cutexSessionId: "kai", agentName: "Kai", startedAt: now - 600 }],
    coverage: { ledgerThrough: now - 60, accounting: "turnEnd", backgroundSubagents: "inParentWithShare", warnings: [] },
  };
}
