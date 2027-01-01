// 额度变化 (owner 2026-12-10): a profile's quota over the last 30 / 7 days, from the 15-minute snapshots cutex
// already keeps (`GET /v2/usage/quota-history`, capability `usage-ledger`; one request reads up to 366 days).
// Percent windows (5h, 7d, week …) share a remaining-percent axis, one line each, with a faint mark at each reset;
// a balance (DeepSeek 余额, Codex credits) gets its own chart. A gap in the readings breaks the line.
import type { QuotaGauge } from "../../../shared/ipc";
import type { QuotaSnapshot } from "../../../shared/quotaAttribution";
import { gaugeShortLabel } from "./quota";
import { SAME_CYCLE_SECS } from "./quotaForecast";

/** Readings further apart than this are not joined (cutex records every 15 minutes while it reads the quota). */
export const TREND_GAP_SECS = 60 * 60;
export const TREND_RANGES = [30, 7] as const;
const DAY = 86400;
export type TrendRange = (typeof TREND_RANGES)[number];

export type TrendPoint = readonly [ts: number, value: number];

export interface TrendSeries {
  gaugeId: string;
  /** The legend: the current gauge's window name, else cutex's label, else the gauge id (raw). */
  name: string;
  /** A kind other than window / balance, shown as it came. */
  rawKind: string | null;
  /** Joined runs of readings; a gap starts a new one. */
  segments: TrendPoint[][];
  /** Per reading: the reset that reading reported (for the hover's 下次重置). */
  resets: Map<number, number | null>;
  /** Resets less than a day apart (5h …): drawn thinner and without reset marks (30 days would hold ~140). */
  short?: boolean;
}

export interface BalanceSeries extends TrendSeries {
  /** The text around the number of the newest reading ("¥", " CNY"), for the axis and hover. */
  prefix: string;
  suffix: string;
  /** Decimals of the newest reading (capped at 2). */
  decimals: number;
}

export interface QuotaTrend {
  percent: TrendSeries[];
  balances: BalanceSeries[];
  /** Past resets of the windows of a day or longer inside the range (unix seconds, close ones merged). */
  resets: number[];
}

/** A balance string as a number with the text around it: "¥18.42" → 18.42, "62,419.18 credits" → 62419.18. */
export function parseBalance(text: string | null | undefined): { value: number; prefix: string; suffix: string; decimals: number } | null {
  if (!text) return null;
  const m = /^(.*?)(-?\d[\d,]*(?:\.(\d+))?)(.*)$/.exec(text.trim());
  if (!m) return null;
  const value = Number(m[2]!.replace(/,/g, ""));
  return Number.isFinite(value) ? { value, prefix: m[1]!, suffix: m[4]!, decimals: Math.min(2, m[3]?.length ?? 0) } : null;
}

function segmentsOf(points: TrendPoint[]): TrendPoint[][] {
  const out: TrendPoint[][] = [];
  let run: TrendPoint[] = [];
  for (const p of points) {
    const last = run.at(-1);
    if (last && p[0] - last[0] > TREND_GAP_SECS) {
      out.push(run);
      run = [];
    }
    run.push(p);
  }
  if (run.length) out.push(run);
  return out;
}

function nameOf(gaugeId: string, rows: readonly QuotaSnapshot[], gauges: readonly QuotaGauge[]): string {
  const gauge = gauges.find((g) => g.id === gaugeId);
  if (gauge) return gaugeShortLabel(gauge);
  return rows.findLast((r) => r.label)?.label ?? gaugeId;
}

/** The chart model of a profile's snapshots from `from` (unix seconds) on; `gauges` (current) name the lines. */
export function buildQuotaTrend(snapshots: readonly QuotaSnapshot[], gauges: readonly QuotaGauge[], from: number): QuotaTrend {
  const byGauge = new Map<string, QuotaSnapshot[]>();
  for (const s of snapshots) {
    if (s.ts < from) continue;
    const list = byGauge.get(s.gaugeId) ?? [];
    list.push(s);
    byGauge.set(s.gaugeId, list);
  }
  const percent: TrendSeries[] = [];
  const balances: BalanceSeries[] = [];
  const resetTimes: number[] = [];
  const now = Date.now() / 1000;
  // Current gauges' order first (the order of the chips above), then anything only in the history.
  const order = [...gauges.map((g) => g.id).filter((id) => byGauge.has(id)), ...[...byGauge.keys()].filter((id) => !gauges.some((g) => g.id === id)).sort()];
  for (const id of order) {
    const rows = byGauge.get(id)!.sort((a, b) => a.ts - b.ts);
    const kind = rows.findLast((r) => r.kind)?.kind ?? null;
    const rawKind = kind && kind !== "window" && kind !== "balance" ? kind : null;
    const name = nameOf(id, rows, gauges);
    const resets = new Map<number, number | null>();
    const isBalance = kind === "balance" || (kind !== "window" && rows.every((r) => r.remainingPercent === null) && rows.some((r) => r.balance));
    if (isBalance) {
      const points: TrendPoint[] = [];
      let newest: ReturnType<typeof parseBalance> = null;
      for (const r of rows) {
        const b = parseBalance(r.balance);
        if (!b) continue;
        points.push([r.ts, b.value]);
        resets.set(r.ts, r.resetAt);
        newest = b;
      }
      if (points.length && newest) balances.push({ gaugeId: id, name, rawKind, segments: segmentsOf(points), resets, prefix: newest.prefix, suffix: newest.suffix, decimals: newest.decimals });
      continue;
    }
    const points: TrendPoint[] = [];
    const own: number[] = [];
    for (const r of rows) {
      if (r.remainingPercent === null || !Number.isFinite(r.remainingPercent)) continue;
      points.push([r.ts, Math.max(0, Math.min(100, r.remainingPercent))]);
      resets.set(r.ts, r.resetAt);
      if (r.resetAt !== null && (!own.length || Math.abs(r.resetAt - own.at(-1)!) > SAME_CYCLE_SECS)) own.push(r.resetAt);
    }
    const short = own.some((r, i) => i > 0 && Math.abs(r - own[i - 1]!) < DAY);
    if (!short) resetTimes.push(...own.filter((r) => r >= from && r <= now));
    if (points.length) percent.push({ gaugeId: id, name, rawKind, segments: segmentsOf(points), resets, short });
  }
  // One mark per reset: the same reset reported by many readings (and by windows sharing it) merges.
  resetTimes.sort((a, b) => a - b);
  const resets: number[] = [];
  for (const r of resetTimes) if (!resets.length || r - resets.at(-1)! > SAME_CYCLE_SECS) resets.push(r);
  return { percent, balances, resets };
}

/** The reading of a series nearest to `ts` within `within` seconds (the hover), else null. */
export function nearestPoint(series: TrendSeries, ts: number, within = TREND_GAP_SECS / 2): TrendPoint | null {
  let best: TrendPoint | null = null;
  for (const seg of series.segments) {
    for (const p of seg) if (Math.abs(p[0] - ts) <= within && (!best || Math.abs(p[0] - ts) < Math.abs(best[0] - ts))) best = p;
  }
  return best;
}

/** Round axis bounds for balance values: [min, max] widened to steps of 1, 2 or 5 × 10^n. */
export function balanceScale(min: number, max: number): { min: number; max: number; step: number } {
  if (!(max > min)) {
    const pad = Math.max(1, Math.abs(max) * 0.1);
    return balanceScale(min - pad, max + pad);
  }
  const raw = (max - min) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
}
