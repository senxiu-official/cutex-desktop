// @vitest-environment jsdom
// The agent page's 用量 (review of 71b1681ce P3-2): a read that failed is told apart from 「没有用量」 (lib/spend keeps
// `failed` when there was no earlier report), and 重试 reads again at once — not after the 3 minutes a report is kept.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ fail: true, calls: 0, rows: [] as unknown[] }));
vi.mock("../src/renderer/src/bridge", () => {
  const usage = () => {
    fx.calls += 1;
    return fx.fail ? Promise.reject(new Error("offline")) : Promise.resolve({ currency: "USD", rows: fx.rows });
  };
  return { api: { usage }, apiFor: () => ({ usage }), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m };
});
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useApp: Object.assign((select: (s: unknown) => unknown) => select({ hosts: null }), { getState: () => ({ hosts: null }), setState: () => {}, subscribe: () => () => {} }),
  featuresOf: () => new Set(["usage-ledger"]),
}));
const { useAgentUsage, resetSpendForTests } = await import("../src/renderer/src/lib/spend");
const { localDay } = await import("@cutex-desktop/cutex-client/spend");

let seen: ReturnType<typeof useAgentUsage> | null = null;
function Probe() {
  seen = useAgentUsage("local", "eva");
  return null;
}
let host: HTMLDivElement, root: Root;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  resetSpendForTests();
  fx.fail = true; fx.calls = 0; fx.rows = [{ key: { agent: "eva", model: "gpt-5.5", day: localDay(new Date()) }, total: 100, estimatedCost: 1 }];
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("a failed read says failed (not no usage); 重试 reads again now and shows the usage", async () => {
  await act(async () => root.render(h(Probe)));
  await flush();
  expect(seen!.usage).toBeNull();
  expect(seen!.failed).toBe(true);
  fx.fail = false;
  await act(async () => seen!.retry());
  await flush();
  expect(fx.calls).toBe(2);
  expect(seen!.failed).toBe(false);
  expect(seen!.usage?.today.cost).toBe(1);
});

it("a read that answers with nothing for the agent is no usage, not a failure", async () => {
  fx.fail = false; fx.rows = [];
  await act(async () => root.render(h(Probe)));
  await flush();
  expect(seen!.usage).toBeNull();
  expect(seen!.failed).toBe(false);
});
