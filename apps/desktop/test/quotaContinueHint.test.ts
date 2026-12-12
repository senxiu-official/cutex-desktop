// bugs §4: the hover tells an exact reset time, an estimate, a missing reset time and no time apart; no "?" for a time.
import { describe, expect, it } from "vitest";
import { quotaHintKind } from "../src/shared/quotaContinue";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";

describe("quota auto-continue hover", () => {
  it("picks the hover by what the host knows", () => {
    expect(quotaHintKind({ at: "2026-12-07T10:05:00Z", resetAt: "2026-12-07T10:00:00Z" })).toBe("exact");
    expect(quotaHintKind({ at: "2026-12-07T10:05:00Z", resetAt: "2026-12-07T10:00:00Z", estimated: true })).toBe("estimated");
    expect(quotaHintKind({ at: "2026-12-07T10:05:00Z", resetAt: null })).toBe("noReset");
    expect(quotaHintKind({ at: "", resetAt: null })).toBe("none");
  });
  it("only the exact hover names a reset time", () => {
    expect(zhCN["quotaContinue.hint"]).toContain("{reset}");
    for (const key of ["quotaContinue.hintEstimated", "quotaContinue.hintNoReset", "quotaContinue.hintNone"] as const) expect(zhCN[key]).not.toContain("{reset}");
    expect(zhCN["quotaContinue.hintNone"]).not.toContain("{at}");
  });
});
