// @vitest-environment jsdom
// Director r49 / bugs §11: 取消发送 shows success only when the message cannot still go out. A discard whose in-memory
// removal is unconfirmed (r323 withdrawUnconfirmed, or an older reply's liveWithdrawError with no durable record)
// says 撤回结果未确认 instead.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StuckBusMessage } from "../src/shared/ipc";
const fx = vi.hoisted(() => ({ discard: vi.fn() }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key) }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (s: unknown) => unknown) => select({}), featuresOf: () => new Set(["agent-bus-stuck-messages"]) }));
vi.mock("../src/renderer/src/lib/hostLists", () => ({ hostApi: () => ({ stuckBusMessages: async () => ({ messages: [] }), discardStuckBusMessage: fx.discard }) }));
const { useCancelableSends } = await import("../src/renderer/src/lib/cancelSend");
const { CancelSendButton } = await import("../src/renderer/src/components/CancelSendButton");
const { withdrawUnconfirmed } = await import("../src/shared/agentBusStuck");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = (durable: boolean) => ({ messageId: "m1", semanticSha256: "s", durable, state: durable ? "pending" : "live_only" }) as unknown as StuckBusMessage;
const discarded = (over: Record<string, unknown>) => ({ ok: true, discarded: { messageId: "m1", changed: true, liveWithdrawError: null, durableRecord: null, withdrawUnconfirmed: null, ...over } });
let unmount = () => {};
afterEach(() => { unmount(); document.body.innerHTML = ""; });

async function cancelWith(m: StuckBusMessage) {
  let api!: ReturnType<typeof useCancelableSends>;
  function Probe() { api = useCancelableSends("h", "s", false); return h(CancelSendButton, { onCancel: () => api.cancel(m) }); }
  const node = document.createElement("div"); document.body.append(node); const root = createRoot(node);
  await act(async () => root.render(h(Probe)));
  unmount = () => act(() => root.unmount());
  await act(async () => node.querySelector<HTMLButtonElement>("[data-testid=cancel-send]")!.click());
  await act(async () => node.querySelector<HTMLButtonElement>("[data-testid=cancel-send-confirm]")!.click());
  return node;
}

describe("取消发送 with an unconfirmed in-memory withdrawal", () => {
  it("rule: r323's flag wins; an older reply falls back to the live error without a durable record", () => {
    expect(withdrawUnconfirmed({ withdrawUnconfirmed: true, liveWithdrawError: null, durableRecord: null })).toBe(true);
    expect(withdrawUnconfirmed({ withdrawUnconfirmed: false, liveWithdrawError: "bus_unreachable", durableRecord: false })).toBe(false);
    expect(withdrawUnconfirmed({ withdrawUnconfirmed: null, liveWithdrawError: "bus_unreachable", durableRecord: false })).toBe(true);
    expect(withdrawUnconfirmed({ withdrawUnconfirmed: null, liveWithdrawError: "bus_unreachable", durableRecord: true })).toBe(false);
    expect(withdrawUnconfirmed({ withdrawUnconfirmed: null, liveWithdrawError: "bus_unreachable", durableRecord: null }, false)).toBe(true);
  });
  it("r323 withdrawUnconfirmed shows 撤回结果未确认 with the code on hover", async () => {
    fx.discard.mockResolvedValueOnce(discarded({ withdrawUnconfirmed: true, liveWithdrawError: "bus_unreachable" }));
    const node = await cancelWith(message(false));
    const note = node.querySelector("[data-testid=cancel-send-unconfirmed]")!;
    expect(note.textContent).toBe("cancelSend.unconfirmed");
    expect(note.getAttribute("title")).toContain("bus_unreachable");
  });
  it("an older host: a live-only message with a failed live withdrawal is unconfirmed", async () => {
    fx.discard.mockResolvedValueOnce(discarded({ liveWithdrawError: "bus_unreachable" }));
    const node = await cancelWith(message(false));
    expect(node.querySelector("[data-testid=cancel-send-unconfirmed]")).not.toBeNull();
  });
  it("a durable terminal record is a real cancel even when the live withdrawal failed", async () => {
    fx.discard.mockResolvedValueOnce(discarded({ durableRecord: true, liveWithdrawError: "bus_unreachable", withdrawUnconfirmed: false }));
    const node = await cancelWith(message(true));
    expect(node.querySelector("[data-testid=cancel-send-unconfirmed]")).toBeNull();
    expect(node.querySelector("[data-testid=cancel-send-error]")).toBeNull();
  });
});
