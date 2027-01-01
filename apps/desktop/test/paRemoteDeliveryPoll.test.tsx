// @vitest-environment jsdom
// The cross-host delivery line in an assistant's conversation (timeline gallery 2026-12-05): it read the owner
// overview every 15 s for ever. Now the wait doubles while nothing changes, and after six reads in a row without the
// card it stops, says 查不到这次投递 and offers 重试 (which reads again from the start).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ cardOf: vi.fn(), hosts: [{ hostId: "h", online: true, featureSet: new Set<string>() }] }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string) => key }) }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ useConvHost: () => "h" }));
vi.mock("../src/renderer/src/modules/personal-assistants/paHooks", () => ({
  usePaHosts: () => fx.hosts,
  sessionName: (_h: unknown, id: string | null) => id,
  projectName: (_h: unknown, id: string) => id,
  paErrorText: (e: unknown) => String(e),
  paCodeText: () => null,
}));
vi.mock("../src/renderer/src/modules/personal-assistants/remoteHosts", () => ({ remoteHostLabel: () => "W", usePeerLabels: () => new Map() }));
vi.mock("../src/renderer/src/modules/personal-assistants/remoteDelivery", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/renderer/src/modules/personal-assistants/remoteDelivery")>()),
  remoteCardOf: fx.cardOf,
}));

const { RequestToolRow } = await import("../src/renderer/src/modules/personal-assistants/RequestToolRow");

const item = { type: "mcpToolCall", id: "c", server: "cutex", tool: "pa_request_prepare", status: "completed", arguments: { projectRef: { instanceId: "w", projectId: "ops" } },
  result: { isError: false, content: [{ type: "text", text: JSON.stringify({ actionId: "act-1", savedAtMs: 10, state: "pendingDelivery" }) }] } } as never;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let div: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const state = () => div.querySelector("[data-pa-inline-delivery]")?.getAttribute("data-pa-inline-delivery-state");
const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  fx.cardOf.mockReset();
  div = document.createElement("div");
  document.body.append(div);
  root = createRoot(div);
});
afterEach(() => { act(() => root.unmount()); div.remove(); vi.useRealTimers(); });

describe("cross-host delivery line", () => {
  it("backs off while the card is missing, stops after six reads with 查不到这次投递, and 重试 reads again", async () => {
    fx.cardOf.mockResolvedValue(null);
    await act(async () => root.render(h(RequestToolRow, { item, sessionId: "kai" })));
    expect(fx.cardOf).toHaveBeenCalledTimes(1);
    expect(state()).toBe("notFound");
    // 30 s, 60 s, 120 s, 240 s, 300 s: reads 2–6, then no more.
    for (const [wait, reads] of [[30_000, 2], [60_000, 3], [120_000, 4], [240_000, 5], [300_000, 6]] as const) {
      await advance(wait - 1);
      expect(fx.cardOf).toHaveBeenCalledTimes(reads - 1);
      await advance(1);
      expect(fx.cardOf).toHaveBeenCalledTimes(reads);
    }
    expect(state()).toBe("lost");
    expect(div.textContent).toContain("personal-assistants.inline.delivery.lost");
    await advance(3_600_000);
    expect(fx.cardOf).toHaveBeenCalledTimes(6);

    fx.cardOf.mockResolvedValue({ actionId: "act-1", state: "queued", online: true, checkedAtMs: null, projectRef: { instanceId: "w", projectId: "ops" } });
    await act(async () => { (div.querySelector("[data-pa-inline-delivery-retry]") as HTMLElement).click(); });
    expect(fx.cardOf).toHaveBeenCalledTimes(7);
    expect(state()).toBe("queued");
    expect(div.querySelector("[data-pa-inline-delivery-retry]")).toBeNull();
  });

  // External review D4 (2026-12-06): a card read once, then six failed reads — the polling stopped but the row kept the
  // old 排队中 with no sign and no 重试 (missing = lost && !card). Now it says the state may be out of date, with 重试.
  it("failed reads after a card was shown: stale note and 重试; a retry after recovery moves the state on", async () => {
    const card = (s: string) => ({ actionId: "act-1", state: s, online: true, checkedAtMs: null, projectRef: { instanceId: "w", projectId: "ops" } });
    fx.cardOf.mockResolvedValueOnce(card("queued")).mockRejectedValue(new Error("http_502"));
    await act(async () => root.render(h(RequestToolRow, { item, sessionId: "kai" })));
    expect(state()).toBe("queued");
    expect(div.querySelector("[data-pa-inline-delivery-retry]")).toBeNull();
    for (let i = 0; i < 12; i++) await advance(300_000);
    expect(fx.cardOf).toHaveBeenCalledTimes(7);
    expect(state()).toBe("queued");
    expect(div.querySelector("[data-pa-inline-delivery-stale]")?.textContent).toContain("personal-assistants.inline.delivery.stale");
    expect(div.textContent).toContain("personal-assistants.inline.delivery.staleTip");
    const retry = div.querySelector("[data-pa-inline-delivery-retry]") as HTMLElement;
    expect(retry).not.toBeNull();

    fx.cardOf.mockReset().mockResolvedValue(card("accepted"));
    await act(async () => { retry.click(); });
    expect(state()).toBe("accepted");
    expect(div.querySelector("[data-pa-inline-delivery-stale]")).toBeNull();
    expect(div.querySelector("[data-pa-inline-delivery-retry]")).toBeNull();
  });

  it("a card seen once and then gone from the lists (reads succeed) has settled: no stale note, no 重试", async () => {
    fx.cardOf.mockResolvedValueOnce({ actionId: "act-1", state: "queued", online: true, checkedAtMs: null, projectRef: { instanceId: "w", projectId: "ops" } }).mockResolvedValue(null);
    await act(async () => root.render(h(RequestToolRow, { item, sessionId: "kai" })));
    for (let i = 0; i < 12; i++) await advance(300_000);
    expect(div.querySelector("[data-pa-inline-delivery-stale]")).toBeNull();
    expect(div.querySelector("[data-pa-inline-delivery-retry]")).toBeNull();
  });

  it("a card that keeps its state is read less often (15 s, 30 s, 60 s …), and a change starts over", async () => {
    let s = "queued";
    fx.cardOf.mockImplementation(async () => ({ actionId: "act-1", state: s, online: true, checkedAtMs: null, projectRef: { instanceId: "w", projectId: "ops" } }));
    await act(async () => root.render(h(RequestToolRow, { item, sessionId: "kai" })));
    await advance(15_000);
    expect(fx.cardOf).toHaveBeenCalledTimes(2);
    await advance(30_000);
    expect(fx.cardOf).toHaveBeenCalledTimes(3);
    s = "accepted";
    await advance(60_000);
    expect(fx.cardOf).toHaveBeenCalledTimes(4);
    expect(state()).toBe("accepted");
    await advance(15_000);
    expect(fx.cardOf).toHaveBeenCalledTimes(5);
  });
});
