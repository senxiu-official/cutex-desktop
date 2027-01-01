// 额度提醒发送方式 (cutex profile-quota-alert-mode-v1): the mode and a Profile's windows as the desktop and the phone read them.
// A newer mode stays as sent; a window that does not read is left out; 本周期提醒 counts only for a cycle not yet ended.
import { describe, expect, it } from "vitest";
import { isQuotaAlertKnownMode, quotaAlertArmedNow, readProfileQuotaAlerts, readQuotaAlertMode } from "../src/quotaAlerts";

describe("quota alert mode", () => {
  it("reads {mode}; a newer host's code kept; anything else null", () => {
    expect(["always", "thisCycle", "off", "digest"].map((mode) => readQuotaAlertMode({ mode }))).toEqual(["always", "thisCycle", "off", "digest"]);
    expect([readQuotaAlertMode({}), readQuotaAlertMode({ mode: "" }), readQuotaAlertMode(null), readQuotaAlertMode({ mode: 1 })]).toEqual([null, null, null, null]);
    expect(["always", "thisCycle", "off", "digest"].map(isQuotaAlertKnownMode)).toEqual([true, true, true, false]);
  });
});

describe("a Profile's windows", () => {
  it("reads {mode, windows}; a bad window left out; a missing or bad resetAt is null", () => {
    expect(readProfileQuotaAlerts({
      mode: "thisCycle",
      windows: [
        { id: "claude-0", resetAt: 1_800_000_000, armed: true },
        { id: "claude-1", resetAt: null, armed: false },
        { id: "claude-2", resetAt: "soon", armed: "yes" },
        { resetAt: 1 },
        null,
      ],
    })).toEqual({
      mode: "thisCycle",
      windows: [{ id: "claude-0", resetAt: 1_800_000_000, armed: true }, { id: "claude-1", resetAt: null, armed: false }, { id: "claude-2", resetAt: null, armed: false }],
    });
    expect(readProfileQuotaAlerts({ mode: "off" })).toBeNull();
    expect(readProfileQuotaAlerts({ windows: [] })).toBeNull();
  });

  it("on now only while its cycle has not ended", () => {
    const now = 1_800_000_000;
    expect(quotaAlertArmedNow({ id: "w", resetAt: now + 60, armed: true }, now)).toBe(true);
    expect(quotaAlertArmedNow({ id: "w", resetAt: now - 1, armed: true }, now)).toBe(false);
    expect(quotaAlertArmedNow({ id: "w", resetAt: null, armed: true }, now)).toBe(false);
    expect(quotaAlertArmedNow({ id: "w", resetAt: now + 60, armed: false }, now)).toBe(false);
  });
});
