// @vitest-environment jsdom
// 额度变化 (lib/quotaTrend, components/settings/QuotaTrend): the chart model from cutex's quota snapshots.
import { describe, expect, it, vi } from "vitest";
import type { QuotaGauge } from "../src/shared/ipc";
import type { QuotaSnapshot } from "../src/shared/quotaAttribution";
import { balanceScale, buildQuotaTrend, nearestPoint, parseBalance, TREND_GAP_SECS } from "../src/renderer/src/lib/quotaTrend";
import { cachedQuotaHistory, clearQuotaHistoryCache, loadQuotaTrendHistory } from "../src/renderer/src/lib/quotaForecast";

const snap = (ts: number, gaugeId: string, extra: Partial<QuotaSnapshot> = {}): QuotaSnapshot => ({ ts, profile: "p", profileId: "p", gaugeId, label: "Claude", kind: "window", remainingPercent: 50, balance: null, resetAt: null, ...extra });
const gauge = (id: string, windowLabel: string | null, extra: Partial<QuotaGauge> = {}): QuotaGauge => ({ id, label: "Claude", kind: "window", remainingPercent: 40, balance: null, resetAt: null, windowLabel, observedAt: null, stale: false, ...extra });
const STEP = 900;
const now = Math.floor(Date.now() / 1000);

describe("quota trend model", () => {
  it("one line per percent window, named by the current gauge, broken where readings stop", () => {
    const t0 = now - 10 * 3600;
    const rows = [0, 1, 2, 8, 9].map((i) => snap(t0 + i * STEP, "claude-0"));
    const trend = buildQuotaTrend(rows, [gauge("claude-0", "5h")], t0 - 1);
    expect(trend.percent).toHaveLength(1);
    expect(trend.percent[0]!.name).toBe("5h");
    expect(trend.percent[0]!.segments.map((s) => s.length)).toEqual([3, 2]);
    expect(6 * STEP).toBeGreaterThan(TREND_GAP_SECS);
  });

  it("keeps a balance apart, and shows an unknown label / kind as it came", () => {
    const t0 = now - 3600;
    const trend = buildQuotaTrend([
      snap(t0, "primary", { kind: "balance", remainingPercent: null, balance: "¥20.10" }),
      snap(t0 + STEP, "primary", { kind: "balance", remainingPercent: null, balance: "¥18.42" }),
      snap(t0, "x-1", { kind: "burst", label: "Turbo", remainingPercent: 70 }),
    ], [], t0 - 1);
    expect(trend.balances[0]).toMatchObject({ gaugeId: "primary", prefix: "¥", decimals: 2 });
    expect(trend.balances[0]!.segments[0]!.map((p) => p[1])).toEqual([20.1, 18.42]);
    expect(trend.percent[0]).toMatchObject({ name: "Turbo", rawKind: "burst" });
  });

  it("marks each past reset once, also when windows share it, and keeps each reading's reset for the hover", () => {
    const r = now - 5 * 3600;
    const rows = [snap(r - 1800, "a", { resetAt: r }), snap(r - 900, "a", { resetAt: r + 60 }), snap(r - 900, "b", { resetAt: r }), snap(r + 900, "a", { resetAt: r + 6 * 3600 })];
    const trend = buildQuotaTrend(rows, [], r - 7200);
    expect(trend.resets).toEqual([r]);
    expect(trend.percent[0]!.resets.get(r + 900)).toBe(r + 6 * 3600);
    expect(nearestPoint(trend.percent[0]!, r - 800)?.[0]).toBe(r - 900);
    expect(nearestPoint(trend.percent[0]!, r - 5 * 3600)).toBeNull();
  });

  it("drops readings before the range (7 of the 30 days read)", () => {
    const rows = [snap(now - 20 * 86400, "a"), snap(now - 86400, "a")];
    expect(buildQuotaTrend(rows, [], now - 7 * 86400).percent[0]!.segments.flat()).toHaveLength(1);
  });

  it("parses balance text and rounds the axis", () => {
    expect(parseBalance("62,419.1846900000 credits")).toEqual({ value: 62419.18469, prefix: "", suffix: " credits", decimals: 2 });
    expect(parseBalance("n/a")).toBeNull();
    expect(balanceScale(18.4, 61.2)).toEqual({ min: 0, max: 80, step: 20 });
    expect(balanceScale(5, 5).max).toBeGreaterThan(5);
  });
});

describe("quota trend history read", () => {
  it("reads 30 days once, reuses it, and stands in for the forecast's 4-day read", async () => {
    clearQuotaHistoryCache();
    const rows = [snap(now - 20 * 86400, "a"), snap(now - 3600, "a")];
    const read = vi.fn(async (q: { profile: string; from: string; to: string }) => ({ ...q, snapshots: rows }));
    await loadQuotaTrendHistory("h", "p", 30, read);
    await loadQuotaTrendHistory("h", "p", 30, read);
    expect(read).toHaveBeenCalledTimes(1);
    const q = read.mock.calls[0]![0];
    expect((Date.parse(q.to) - Date.parse(q.from)) / 86400_000).toBe(29);
    expect(cachedQuotaHistory("h", "p")?.map((s) => s.ts)).toEqual([now - 3600]);
  });
});
