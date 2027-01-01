// @vitest-environment jsdom
// audit3 P2-07: a cleanup plan that could not be read (503, the 20 s wait, never read while the host was away) is not
// 「没有可清理的旧版本」, and the page reads it again when the same host reconnects.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RuntimePrunePlan } from "../src/shared/runtimes";

const env = vi.hoisted(() => ({ get: vi.fn(), calls: [] as string[] }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: (host: string) => ({ runtimePrunePlan: () => { env.calls.push(`GET:${host}`); return env.get(host); }, cancelRuntimePrunePlan: () => { env.calls.push(`CANCEL:${host}`); } }) }));
vi.mock("../src/renderer/src/lib/runtimesStore", () => ({ refreshRuntimes: async () => {} }));
vi.mock("../src/renderer/src/lib/componentStore", () => ({ loadComponents: async () => {} }));
vi.mock("../src/renderer/src/lib/runtimePackageStore", () => ({ refreshRuntimePackages: async () => {} }));
vi.mock("../src/renderer/src/store", async () => {
  const { create } = await import("zustand");
  return { useApp: create(() => ({ hosts: { active: "a", hosts: [{ id: "a", conn: { epoch: "e1" } }] }, daemon: { kind: "unreachable" }, features: new Set<string>(), byHost: {} })) };
});
const { useApp } = await import("../src/renderer/src/store");
const { useRuntimePruneStore, useRuntimePruneRead, RUNTIME_PRUNE_PLAN_WAIT_MS } = await import("../src/renderer/src/lib/runtimePruneStore");
const { cleanupRead, cleanupEmptyKeys } = await import("../src/renderer/src/modules/runtimes/runtimeCardModel");
const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");

const connected = (epoch: string) => useApp.setState({ hosts: { active: "a", hosts: [{ id: "a", conn: { epoch } }] }, daemon: { kind: "connected" }, features: new Set(["runtime-prune-v1"]) } as never);
const away = () => useApp.setState({ daemon: { kind: "unreachable" }, features: new Set<string>() } as never);
const plan: RuntimePrunePlan = { versions: [] };

function Row() {
  useRuntimePruneRead("a");
  const entry = useRuntimePruneStore((s) => s.byHost.a);
  const read = cleanupRead(entry, entry?.plan);
  return h("span", { "data-read": read }, cleanupEmptyKeys(read).summary);
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, node: HTMLDivElement;
beforeEach(() => {
  fireHostReset("a"); env.calls = []; env.get.mockReset(); away();
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); vi.useRealTimers(); });
const shown = () => node.querySelector("span")!;

it("a 503 plan read says the plan could not be read, never 「没有可清理的旧版本」", async () => {
  connected("e1");
  env.get.mockRejectedValue(new Error("runtime_prune_unavailable: runtime cleanup could not establish current authority; refresh and retry"));
  await act(async () => root.render(h(Row)));
  expect(shown().dataset.read).toBe("failed");
  expect(shown().textContent).toBe("runtimes.prune.timeout");
  expect(cleanupEmptyKeys("failed").reason).toBe("runtimes.prune.timeoutInfo");
});

it("the 20 s wait running out reads as failed", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  connected("e1");
  env.get.mockReturnValue(new Promise(() => {}));
  await act(async () => root.render(h(Row)));
  expect(shown().dataset.read).toBe("loading");
  await act(async () => { await vi.advanceTimersByTimeAsync(RUNTIME_PRUNE_PLAN_WAIT_MS); });
  expect(shown().dataset.read).toBe("failed");
  expect(env.calls).toContain("CANCEL:a");
});

it("opened while the host is away: unread, then read once the same host reconnects", async () => {
  env.get.mockResolvedValue(plan);
  await act(async () => root.render(h(Row)));
  expect(shown().dataset.read).toBe("unread");
  expect(shown().textContent).toBe("runtimes.card.cleanupUnread");
  expect(env.calls).toEqual([]);
  await act(async () => { connected("e1"); });
  expect(env.calls).toEqual(["GET:a"]);
  expect(shown().dataset.read).toBe("read");
  expect(shown().textContent).toBe("runtimes.card.nothingToReclaim");
  // The connection is replaced (new epoch): the host reset drops the old plan, the page reads again.
  await act(async () => { fireHostReset("a"); connected("e2"); });
  expect(env.calls).toEqual(["GET:a", "GET:a"]);
  expect(shown().dataset.read).toBe("read");
});

it("only a plan that was read counts as confirmed empty", () => {
  expect(cleanupRead(undefined, null)).toBe("unread");
  expect(cleanupRead({ loading: true, timedOut: false }, null)).toBe("loading");
  expect(cleanupRead({ loading: false, timedOut: true }, null)).toBe("failed");
  expect(cleanupRead({ loading: true, timedOut: false }, plan)).toBe("read");
  expect(cleanupEmptyKeys("read")).toEqual({ summary: "runtimes.card.nothingToReclaim", reason: "runtimes.card.cleanupNothing" });
});
