import { beforeEach, expect, it, vi } from "vitest";
import type { RuntimePrunePlan, RuntimePruneVersion } from "../src/shared/runtimes";
// Decision 2026-12-26: versions only undo records keep go only with discardUndo, on a host with runtime-prune-undo-v1.
const env = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({ runtimePrunePlan: () => env.get(), cancelRuntimePrunePlan: () => {}, pruneRuntimes: (ids: string[], options?: object) => env.post(ids, options) }) }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({ hosts: { active: "elsewhere" }, daemon: { kind: "connected" }, features: new Set<string>(), byHost: {
  a: { daemon: { kind: "connected" }, features: new Set(["runtime-prune-v1", "runtime-prune-undo-v1"]) },
  old: { daemon: { kind: "connected" }, features: new Set(["runtime-prune-v1"]) },
} }) } }));
vi.mock("../src/renderer/src/lib/runtimesStore", () => ({ refreshRuntimes: () => Promise.resolve() }));
vi.mock("../src/renderer/src/lib/componentStore", () => ({ loadComponents: () => Promise.resolve() }));
const { refreshRuntimePrune, pruneRuntimeVersions, undoOnly, runtimePruneUndoEnabled, useRuntimePruneStore, runtimePruneAccepted, runtimePruneRefusal, RUNTIME_PRUNE_BATCH } = await import("../src/renderer/src/lib/runtimePruneStore");
const { captureHostAction, fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
const { undoDiscards } = await import("../src/renderer/src/lib/undoDiscards");
const v = (id: string, blockedReasons: string[]): RuntimePruneVersion => ({ id, kind: "antigravity", release: id, bytes: 1, canPrune: !blockedReasons.length, blockedReasons });
const plan: RuntimePrunePlan = { versions: [v("undo", ["pinned", "repin_undo", "undo_only"]), v("pinned", ["pinned"])] };
beforeEach(() => {
  fireHostReset("a"); fireHostReset("old"); vi.clearAllMocks();
  env.get.mockResolvedValue(plan);
  env.post.mockResolvedValue({ freedBytes: 1, results: [{ id: "undo", status: "deleted", freedBytes: 1, undoDiscarded: true }] });
});
const loaded = async (host: string) => { await refreshRuntimePrune(host); return useRuntimePruneStore.getState().byHost[host]!.plan!; };

it("undoOnly is a kept version whose only keepers are undo records", () => {
  expect(plan.versions.map(undoOnly)).toEqual([true, false]);
  expect([runtimePruneUndoEnabled("a"), runtimePruneUndoEnabled("old")]).toEqual([true, false]);
});

it("an undo-only version is sent only with discardUndo; a pinned one never", async () => {
  const p = await loaded("a");
  await pruneRuntimeVersions("a", p, ["undo"], captureHostAction("a"));
  expect(env.post).not.toHaveBeenCalled();
  await pruneRuntimeVersions("a", await loaded("a"), ["pinned"], captureHostAction("a"), { discardUndo: true });
  expect(env.post).not.toHaveBeenCalled();
  const given = undoDiscards("a");
  await pruneRuntimeVersions("a", await loaded("a"), ["undo"], captureHostAction("a"), { discardUndo: true });
  expect(env.post).toHaveBeenCalledWith(["undo"], { discardUndo: true });
  // 开始使用's 撤销安装 learns that an undo record went (the component list does not count them; review P2).
  expect(undoDiscards("a")).toBe(given + 1);
});

it("a host without runtime-prune-undo-v1 never gets discardUndo", async () => {
  await pruneRuntimeVersions("old", await loaded("old"), ["undo"], captureHostAction("old"), { discardUndo: true });
  expect(env.post).not.toHaveBeenCalled();
});

// audit3 P2-09: more than 100 undo-only versions — the request was dropped silently after the panel had closed.
it("100 undo-only versions go in one request; 101 are confirmed and sent as a batch of 100", async () => {
  const { discardUndoBatch } = await import("../src/renderer/src/modules/runtimes/runtimeCardModel");
  const many = (n: number): RuntimePrunePlan => ({ versions: Array.from({ length: n }, (_, i) => v(`u${i}`, ["repin_undo", "undo_only"])) });
  expect(RUNTIME_PRUNE_BATCH).toBe(100);
  for (const n of [100, 101]) {
    env.get.mockResolvedValue(many(n));
    const p = await loaded("a");
    const all = p.versions.filter(undoOnly);
    expect(runtimePruneAccepted("a", p, all.map(x => x.id), captureHostAction("a"), { discardUndo: true })).toBe(n <= 100);
    // Review P3-2: over the limit is said as such, not as a changed plan.
    expect(runtimePruneRefusal("a", p, all.map(x => x.id), captureHostAction("a"), { discardUndo: true })).toBe(n <= 100 ? null : "tooMany");
    const { batch, rest } = discardUndoBatch(all, RUNTIME_PRUNE_BATCH);
    expect([batch.length, rest]).toEqual(n === 100 ? [100, 0] : [100, 1]);
    expect(runtimePruneAccepted("a", p, batch.map(x => x.id), captureHostAction("a"), { discardUndo: true })).toBe(true);
    env.post.mockClear();
    await pruneRuntimeVersions("a", p, batch.map(x => x.id), captureHostAction("a"), { discardUndo: true });
    expect(env.post).toHaveBeenCalledTimes(1);
    expect((env.post.mock.calls[0]![0] as string[]).length).toBe(100);
  }
});

it("a request the store would not send is reported as not accepted (stale plan, loading)", async () => {
  const p = await loaded("a");
  env.get.mockResolvedValue({ versions: [...plan.versions] });
  const read = refreshRuntimePrune("a");
  expect(runtimePruneAccepted("a", p, ["undo"], captureHostAction("a"), { discardUndo: true })).toBe(false);
  expect(runtimePruneRefusal("a", p, ["undo"], captureHostAction("a"), { discardUndo: true })).toBe("stale");
  await read;
  expect(runtimePruneAccepted("a", p, ["undo"], captureHostAction("a"), { discardUndo: true })).toBe(false);
  const fresh = useRuntimePruneStore.getState().byHost.a!.plan!;
  expect(runtimePruneAccepted("a", fresh, ["undo"], captureHostAction("a"), { discardUndo: true })).toBe(true);
});
