// @vitest-environment jsdom
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { quotaEvenPaceRemaining, quotaWindowSegments, quotaWindowSeconds, type QuotaGauge } from "../src/renderer/src/lib/quota";
const NOW = Date.UTC(2026, 10, 3, 12);
vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key, useI18n: () => ({ t: (_key: string, args: { percent: number }) => `Even pace: ${args.percent}% left` }) }));
vi.mock("../src/renderer/src/lib/time", () => ({ useClock: () => Date.UTC(2026, 10, 3, 12) }));
import { GaugeBar } from "../src/renderer/src/components/GaugeBar";
const gauge = (overrides: Partial<QuotaGauge> = {}): QuotaGauge => ({ id: "g", label: "reader", kind: "window", balance: null, remainingPercent: 75, resetAt: NOW / 1000 + 2.5 * 3600, windowLabel: "5h", observedAt: NOW / 1000, stale: false, ...overrides });
describe("quota even pace", () => {
  it("puts a 5h window with 2h30m left at 50%", () => {
    expect(quotaEvenPaceRemaining(gauge(), NOW)).toBe(0.5);
  });
  it("uses explicit day/week durations, including model-scoped windows", () => {
    const resetAt = NOW / 1000 + 36 * 3600;
    expect(quotaEvenPaceRemaining(gauge({ windowLabel: "7d", resetAt }), NOW)).toBeCloseTo(36 / 168);
    expect(quotaEvenPaceRemaining(gauge({ windowLabel: "Fable 7d", resetAt }), NOW)).toBeCloseTo(36 / 168);
    expect(quotaEvenPaceRemaining(gauge({ windowLabel: "week", resetAt }), NOW)).toBeCloseTo(36 / 168);
    expect(quotaWindowSeconds("90m")).toBe(5400);
  });
  it("clamps reset / expired / full-window edges", () => {
    expect(quotaEvenPaceRemaining(gauge({ resetAt: NOW / 1000 }), NOW)).toBe(0);
    expect(quotaEvenPaceRemaining(gauge({ resetAt: NOW / 1000 - 60 }), NOW)).toBe(0);
    expect(quotaEvenPaceRemaining(gauge({ resetAt: NOW / 1000 + 5 * 3600 }), NOW)).toBe(1);
    expect(quotaEvenPaceRemaining(gauge({ resetAt: NOW / 1000 + 8 * 3600 }), NOW)).toBe(1);
  });
  it("does not guess missing resets, calendar lengths, balances or arbitrary labels", () => {
    for (const overrides of [{ resetAt: null }, { windowLabel: null }, { windowLabel: "month" }, { windowLabel: "points" }, { windowLabel: "unknown" }, { kind: "balance" as const }, { error: "unavailable" }, { resetAt: NaN }]) {
      expect(quotaEvenPaceRemaining(gauge(overrides), NOW)).toBeNull();
    }
    expect(quotaEvenPaceRemaining(gauge({ windowLabel: "Provider C 7d", resetAt: null }), NOW)).toBeNull();
    expect(quotaEvenPaceRemaining(gauge({ windowLabel: null, label: "5h" }), NOW)).toBeNull();
    expect(quotaEvenPaceRemaining(gauge(), Infinity)).toBeNull();
    for (const label of ["0h", "-5h", "weekly-ish", "7d credits"]) expect(quotaWindowSeconds(label)).toBeNull();
  });
  it("keeps actual quota fill independent from the titled pace marker", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(h(GaugeBar, { ratio: 0.75, view: "remaining", gauge: gauge() }));
    const meter = host.querySelector('[role="meter"]')!;
    expect(meter.getAttribute("aria-valuenow")).toBe("75");
    const marker = host.querySelector<HTMLElement>("[data-quota-even-pace]")!;
    expect(marker.title).toBe("Even pace: 50% left");
    expect(marker.style.left).toBe("50%");
    host.innerHTML = renderToStaticMarkup(h(GaugeBar, { ratio: 0.75, view: "remaining", gauge: gauge({ resetAt: null }) }));
    expect(host.querySelector("[data-quota-even-pace]")).toBeNull();
  });
});

describe("window ticks (owner 2026-12-12)", () => {
  it("cut a window into its own units: 5h → 5, 7d / week / Fable 7d → 7; one unit counts the next smaller one", () => {
    expect(["5h", "7d", "week", "Fable 7d", "1w", "3h"].map(quotaWindowSegments)).toEqual([5, 7, 7, 7, 7, 3]);
    // More than 12 are grouped by the largest divisor that fits; one unit or a fraction steps down a unit.
    expect(["24h", "1d", "14d", "30d", "1h", "1.5h", "90m", "2w"].map(quotaWindowSegments)).toEqual([12, 12, 7, 10, 12, 10, 10, 2]);
  });
  it("no ticks for an unknown length, a prime count that cannot be grouped, or no window", () => {
    for (const label of [null, "", "month", "points", "unknown", "0h", "7d credits", "13d", "1m"]) expect(quotaWindowSegments(label)).toBeNull();
  });
  it("draw both ends under the bar (5h: 6, 7d: 8), the ends flush with the track; none for a balance or an unknown window", () => {
    const host = document.createElement("div");
    const ticks = (g: QuotaGauge) => {
      host.innerHTML = renderToStaticMarkup(h(GaugeBar, { ratio: 0.5, view: "remaining", gauge: g }));
      return [...host.querySelectorAll<HTMLElement>("[data-quota-tick]")];
    };
    const five = ticks(gauge());
    expect(five.length).toBe(6);
    expect([five[0]!.style.left, five[5]!.style.left, five[5]!.style.transform]).toEqual(["0%", "100%", "translateX(-100%)"]);
    expect(host.querySelector("[data-quota-ticks]")!.getAttribute("aria-hidden")).toBe("true");
    expect(ticks(gauge({ windowLabel: "7d" })).length).toBe(8);
    expect(ticks(gauge({ windowLabel: "week", resetAt: null })).length).toBe(8);
    expect(ticks(gauge({ windowLabel: "month" })).length).toBe(0);
    expect(ticks(gauge({ kind: "balance", windowLabel: null })).length).toBe(0);
  });
  it("the triangle follows the bar: in view used it sits at the used share an even pace would have", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(h(GaugeBar, { ratio: 0.25, view: "used", gauge: gauge({ resetAt: NOW / 1000 + 4 * 3600 }) }));
    expect(parseFloat(host.querySelector<HTMLElement>("[data-quota-even-pace]")!.style.left)).toBeCloseTo(20);
  });
});
