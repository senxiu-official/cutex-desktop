// Claude quota auto-continue (cutex claude-quota-auto-continue): the host-event parser, the strip's
// clock and its words in both locales; the closed runtime gate's words are in stopHold.test.ts.
import { describe, expect, it } from "vitest";
import { accountEffective, continueClock, ownAccountSettings, quotaContinueChangeOf, quotaDefaultsChangeOf, quotaSkipShown, QUOTA_CONTINUE_CHANGED_EVENT, QUOTA_DEFAULTS_CHANGED_EVENT, QUOTA_SKIP_SHOWN_MS } from "../src/shared/quotaContinue";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";

const view = { cutexSessionId: "cutex.a", enabled: true, pending: { at: "2026-10-14T05:31:11Z", resetAt: "2026-10-14T05:30:00Z", accountId: "default", turnId: "t", scheduledAt: "2026-10-14T03:00:00Z" }, last: null };
const event = (method: string, params: unknown) => ({ cutex: { method, params } });

describe("quota auto-continue events", () => {
  it("takes a well-formed cutex/quotaAutoContinue/changed only", () => {
    const params = { cutexSessionId: "cutex.a", reason: "scheduled", quotaAutoContinue: view, hostId: "h" };
    expect(quotaContinueChangeOf(event(QUOTA_CONTINUE_CHANGED_EVENT, params))).toEqual(params);
    expect(quotaContinueChangeOf(event("cutex/alarms/changed", params))).toBeNull();
    expect(quotaContinueChangeOf(event(QUOTA_CONTINUE_CHANGED_EVENT, { ...params, quotaAutoContinue: { ...view, cutexSessionId: "cutex.b" } }))).toBeNull();
    expect(quotaContinueChangeOf(event(QUOTA_CONTINUE_CHANGED_EVENT, { cutexSessionId: "cutex.a" }))).toBeNull();
    expect(quotaContinueChangeOf(null)).toBeNull();
  });
});

describe("continue clock", () => {
  const local = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).getTime();
  const now = local(2026, 10, 14, 13, 5);
  it("today: HH:MM; tomorrow: 明天 / tomorrow; later: MM-DD HH:MM", () => {
    expect(continueClock(new Date(local(2026, 10, 14, 14, 32)).toISOString(), now, "zh-CN")).toBe("14:32");
    expect(continueClock(new Date(local(2026, 10, 15, 9, 3)).toISOString(), now, "zh-CN")).toBe("明天 09:03");
    expect(continueClock(new Date(local(2026, 10, 15, 9, 3)).toISOString(), now, "en")).toBe("tomorrow 09:03");
    expect(continueClock(new Date(local(2026, 10, 20, 9, 3)).toISOString(), now, "en")).toBe("10-20 09:03");
    expect(continueClock("not a time", now, "en")).toBe("");
  });

  it("the strip reads 额度用完 · 预计 HH:MM 尝试继续 · 取消 (W1: a plan, not a promise; an estimate says it checks)", () => {
    expect(zhCN["quotaContinue.strip"].replace("{at}", "14:32")).toBe("额度用完 · 预计 14:32 尝试继续");
    expect(zhCN["quotaContinue.stripEstimated"].replace("{at}", "14:32")).toBe("额度用完 · 重置时间未知，预计 14:32 检查");
    expect(zhCN["quotaContinue.cancel"]).toBe("取消");
    expect(en["quotaContinue.strip"].replace("{at}", "14:32")).toBe("Usage limit reached · will try to continue around 14:32");
    expect(zhCN["quotaContinue.menu"]).toBe("额度用完后自动继续");
  });
});

describe("Codex skips (e934f5)", () => {
  const skipped = (reason: string, at: string) => ({ pending: null, last: { at, result: "skipped" as const, reason, resetAt: null } });
  it("shows a recent skip without a reset to wait for, then lets it go", () => {
    const now = Date.parse("2026-12-29T06:00:00Z");
    expect(quotaSkipShown(skipped("creditsDepleted", "2026-12-29T05:00:00Z"), now)).toBe("creditsDepleted");
    expect(quotaSkipShown(skipped("resetUnknown", new Date(now - QUOTA_SKIP_SHOWN_MS).toISOString()), now)).toBeNull();
    expect(quotaSkipShown(skipped("windowAlreadyContinued", "2026-12-29T05:00:00Z"), now)).toBeNull();
    expect(quotaSkipShown({ ...skipped("notIncluded", "2026-12-29T05:00:00Z"), pending: view.pending }, now)).toBeNull();
  });
  it("has words for every skip reason, without naming Claude in the hints", () => {
    for (const reason of ["resetUnknown", "creditsDepleted", "notIncluded"] as const) {
      expect(zhCN[`quotaContinue.skipped.${reason}`]).toBeTruthy();
      expect(en[`quotaContinue.skipped.${reason}`]).toBeTruthy();
    }
    for (const key of ["quotaContinue.hint", "quotaContinue.hintEstimated", "quotaContinue.hintNoReset", "quotaContinue.hintNone"] as const) {
      expect(zhCN[key]).not.toContain("Claude");
      expect(en[key]).not.toContain("Claude");
    }
  });
});

describe("layered defaults (bf29a6)", () => {
  const defaults = { global: false, accounts: [{ accountId: "p-1", name: "Work", setting: "on" as const }, { accountId: "p-2", name: "Home", setting: "inherit" as const }] };
  it("parses cutex/quotaAutoContinue/defaultsChanged only", () => {
    expect(quotaDefaultsChangeOf(event(QUOTA_DEFAULTS_CHANGED_EVENT, { ...defaults, reason: "global", hostId: "h" }))).toEqual(defaults);
    expect(quotaDefaultsChangeOf(event(QUOTA_DEFAULTS_CHANGED_EVENT, { global: "no", accounts: [] }))).toBeNull();
    expect(quotaDefaultsChangeOf(event(QUOTA_CONTINUE_CHANGED_EVENT, defaults))).toBeNull();
  });
  it("an account follows the global switch unless it has its own", () => {
    expect(accountEffective(defaults, "p-1")).toBe(true);
    expect(accountEffective(defaults, "p-2")).toBe(false);
    expect(accountEffective(defaults, "gone")).toBe(false);
    expect(ownAccountSettings(defaults).map((a) => a.accountId)).toEqual(["p-1"]);
    expect(ownAccountSettings(null)).toEqual([]);
  });
});
