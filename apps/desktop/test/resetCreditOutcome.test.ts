import { describe, expect, it, vi } from "vitest";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { spendResetCredit } from "../src/renderer/src/lib/resetCredits";
import { consumeErrorOf, consumeResultOf, resetCreditsViewOf } from "../src/shared/resetCredits";
import { zhCN } from "../src/renderer/src/i18n/zh-CN";
import { en } from "../src/renderer/src/i18n/en";
import { zhHantCN } from "../src/renderer/src/i18n/zh-Hant-CN";

const fx = vi.hoisted(() => ({ consume: vi.fn(), read: vi.fn(), notify: vi.fn() }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ consumeResetCredit: fx.consume, profileResetCredits: fx.read }) }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: async () => true }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: fx.notify }));

describe("reset credit structured results", () => {
  it("keeps the same retry key for transport, unconfirmed and in-progress results, then clears it on refusal", async () => {
    const view = resetCreditsViewOf({ profile: { name: "alpha" }, supported: true, availableCount: 1, credits: [] })!;
    fx.read.mockResolvedValue(view);
    fx.consume.mockRejectedValueOnce(new Error("upstream 400 or 409"))
      .mockResolvedValueOnce(consumeErrorOf(502, "reset_credit_consume_failed"))
      .mockResolvedValueOnce(consumeErrorOf(409, "reset_credit_consume_in_progress"))
      .mockResolvedValue(consumeErrorOf(409, "reset_credits_unsupported"));
    const t = ((key: string) => key) as never;
    for (let i = 0; i < 5; ++i) await spendResetCredit({ hostId: "mock", profile: "alpha", view, t, locale: "en" });
    const keys = fx.consume.mock.calls.map(([, body]) => body.idempotencyKey);
    expect(keys).toHaveLength(5);
    expect(new Set(keys.slice(0, 4)).size).toBe(1);
    expect(keys[4]).not.toBe(keys[3]);
    expect(fx.notify.mock.calls[0]?.[0]).toBe("resets.outcome.unconfirmed");
    expect(fx.notify.mock.calls[2]?.[0]).toBe("resets.outcome.inProgress");
    expect(fx.notify.mock.calls[3]?.[0]).toBe("resets.outcome.failed");
  });
  it("recognizes only documented pairs, even when the message omits the status", () => {
    const e = new CutexApiError(409, "reset_credit_consume_in_progress", "Busy");
    expect(consumeErrorOf(e.status, e.code).outcome).toBe("inProgress");
    expect(consumeErrorOf(409, "reset_credits_unsupported").outcome).toBe("unsupported");
    expect(consumeErrorOf(400, "invalid_request").outcome).toBe("invalidRequest");
  });
  it("keeps provider errors and unknown outcomes unconfirmed", () => {
    const e = new CutexApiError(502, "reset_credit_consume_failed", "upstream HTTP 400 / 409");
    expect(consumeErrorOf(e.status, e.code)).toEqual({ outcome: "unconfirmed", code: e.code });
    expect(consumeErrorOf(409, "unknown").outcome).toBe("unconfirmed");
    expect(consumeErrorOf(502, "invalid_request").outcome).toBe("unconfirmed");
    expect(consumeResultOf({ outcome: "pending" })).toEqual({ outcome: "unconfirmed", code: "pending" });
  });
  it("the texts", () => {
    expect(zhCN["resets.outcome.unconfirmed"]).toBe("重置结果未确认，请先查看额度和剩余重置券。");
    expect(en["resets.outcome.unconfirmed"]).toBe("Reset not confirmed. Check your usage limits and remaining credits.");
    expect(zhHantCN["resets.outcome.unconfirmed"]).toContain("未確認");
  });
});
