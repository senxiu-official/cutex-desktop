// @vitest-environment jsdom
// bugs §3: an old host's send that got no answer after it left reads 送达未确认 (registry state 12) with 重新发送 / 放弃,
// not 发送失败 with 放回输入框; a refusal keeps 发送失败 and its own words.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OutboxEntry } from "../src/renderer/src/lib/legacyDelivery/outbox";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "zh-CN", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign(() => null, { getState: () => ({ retrySend: vi.fn(), editSend: vi.fn(), discardSend: vi.fn() }) }) }));
const { PendingStatus } = await import("../src/renderer/src/components/PendingSends");
const { legacyOutboxState, legacyFailedEffects } = await import("../src/renderer/src/lib/inputLedger/legacyNextUp");
const { sendOutcomeUnknown } = await import("../src/renderer/src/lib/legacyDelivery/outbox");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let unmount = () => {};
afterEach(() => { unmount(); document.body.innerHTML = ""; });
const entry = (over: Partial<OutboxEntry>) => ({ id: "c1", text: "hi", state: "failed", placement: "turn", strategy: "auto", startIfOffline: false, imageCount: 0, extra: [], ...over }) as OutboxEntry;
function render(e: OutboxEntry) {
  const node = document.createElement("div"); document.body.append(node); const root = createRoot(node);
  act(() => root.render(h(PendingStatus, { sessionId: "s", entry: e })));
  unmount = () => act(() => root.unmount());
  return node;
}
describe("legacy send outcome", () => {
  it("classifies: a cutex code is an answer; a connection never made sent nothing; else unknown", () => {
    expect(sendOutcomeUnknown(new Error("Error invoking remote method 'x': Error: input_rejected: no"))).toBe(false);
    expect(sendOutcomeUnknown(new Error("request_outcome_unknown: resync required"))).toBe(true);
    expect(sendOutcomeUnknown(new Error("connect ECONNREFUSED 127.0.0.1"))).toBe(false);
    expect(sendOutcomeUnknown(new Error("socket hang up ECONNRESET"))).toBe(true);
    expect(sendOutcomeUnknown(new Error("The operation was aborted due to timeout"))).toBe(true);
  });
  it("state and buttons follow the outcome", () => {
    expect(legacyOutboxState({ state: "failed", outcomeUnknown: true })).toBe("unconfirmed");
    expect(legacyOutboxState({ state: "failed" })).toBe("failed");
    expect(legacyFailedEffects("unconfirmed")).toEqual(["retry", "dismiss"]);
    expect(legacyFailedEffects("failed")).toEqual(["retry", "moveToComposer", "dismiss"]);
  });
  it("PendingStatus: unconfirmed has no 放回输入框; failed keeps it and the error inline", () => {
    let node = render(entry({ outcomeUnknown: true, error: "read ECONNRESET" }));
    expect(node.querySelector("[data-next-up-state]")!.getAttribute("data-next-up-state")).toBe("unconfirmed");
    expect(node.textContent).toContain("nextUp.state.unconfirmed");
    expect(node.querySelector('[data-effect="moveToComposer"]')).toBeNull();
    unmount();
    node = render(entry({ error: "input_rejected: no" }));
    expect(node.querySelector("[data-next-up-state]")!.getAttribute("data-next-up-state")).toBe("failed");
    expect(node.textContent).toContain("nextUp.state.failed · input_rejected: no");
    expect(node.querySelector('[data-effect="moveToComposer"]')).not.toBeNull();
  });
});
