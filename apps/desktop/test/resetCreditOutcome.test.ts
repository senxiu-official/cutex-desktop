// 用一张 reset credit that threw (audit 2026-12-01 P1): only a certain refusal (400 / 409: nothing ran) says the reset
// did not happen; anything else may have used the credit at the provider, so the toast says the result is unconfirmed
// and points at the limits and credits — never 「未能用重置券」. Catalogs: zh-CN, en, zh-Hant-CN.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

import { failureText, refusedBeforeUse } from "../src/renderer/src/lib/resetCredits";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";

const t = ((key: string, v?: Record<string, unknown>) => (v ? `${key}|${JSON.stringify(v)}` : key)) as never;

describe("reset credit: a use that threw", () => {
  it("a 400 / 409 refusal is certain: it says not reset, with cutex's reason", () => {
    const e = new Error("HTTP 409 reset already running");
    expect(refusedBeforeUse(e)).toBe(true);
    expect(failureText(e, t)).toBe(`resets.outcome.failed|${JSON.stringify({ error: "HTTP 409 reset already running" })}`);
  });
  it("a timeout, a dropped connection or a 5xx may have used it: unconfirmed, no raw error", () => {
    for (const e of [new Error("timeout"), new Error("HTTP 502 bad gateway"), "socket hang up"]) {
      expect(refusedBeforeUse(e)).toBe(false);
      expect(failureText(e, t)).toBe("resets.outcome.unconfirmed");
    }
  });
  it("the texts", () => {
    expect(zhCN["resets.outcome.unconfirmed"]).toBe("重置结果未确认，请先查看额度和剩余重置券。");
    expect(en["resets.outcome.unconfirmed"]).toBe("Reset not confirmed. Check your usage limits and remaining credits.");
    expect(zhHantCN["resets.outcome.unconfirmed"]).toContain("未確認");
    for (const c of [zhCN, zhHantCN]) expect(c["resets.outcome.failed"]).not.toContain("未能用重置券");
  });
});
