// @vitest-environment jsdom
// Owner 2026-12-21: a quota bar has colour again and says what its forecast line says — accent normally, warn when the
// forecast runs out before the reset (the line is warn), danger when it runs out within 30 minutes or the window is
// nearly used up; without a forecast, by what is left. The composer ring uses the same rule.
import { describe, expect, it } from "vitest";
import { forecastTone, quotaBarColor, type QuotaForecast } from "../src/renderer/src/lib/quotaForecast";

const NOW = 1_800_000_000;
const runsOut = (inSeconds: number): QuotaForecast => ({ kind: "runsOut", at: NOW + inSeconds, resetAt: NOW + 7 * 86400, perHour: 2, span: "long" } as QuotaForecast);
const lasts = { kind: "lasts", resetAt: NOW + 86400, perHour: 1, span: "long" } as unknown as QuotaForecast;

describe("quotaBarColor", () => {
  it("is the forecast line's tone: accent when it lasts, warn when it runs out early, danger when it runs out soon", () => {
    expect(quotaBarColor(0.8, "remaining", lasts, NOW)).toBe("var(--accent)");
    expect(forecastTone(runsOut(2 * 86400), NOW)).toBe("warn");
    expect(quotaBarColor(0.8, "remaining", runsOut(2 * 86400), NOW)).toBe("var(--warn)");
    expect(quotaBarColor(0.8, "remaining", runsOut(10 * 60), NOW)).toBe("var(--danger)");
  });
  it("is danger when the window is nearly used up, whatever the forecast", () => {
    expect(quotaBarColor(0.1, "remaining", lasts, NOW)).toBe("var(--danger)");
    expect(quotaBarColor(0.9, "used", lasts, NOW)).toBe("var(--danger)");
  });
  it("a level warning alone does not turn the bar orange under a forecast that lasts (the line is not orange)", () => {
    expect(quotaBarColor(0.3, "remaining", lasts, NOW)).toBe("var(--accent)");
  });
  it("without a forecast: by what is left (fillColor)", () => {
    expect(quotaBarColor(0.8, "remaining", null, NOW)).toBe("var(--accent)");
    expect(quotaBarColor(0.3, "remaining", null, NOW)).toBe("var(--warn)");
  });
});
