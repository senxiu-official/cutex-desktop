// @vitest-environment jsdom
// Review 4157ce3b3 P2-2: the per-host cleanup controller (shared by the card and its sub-pages) made for a connection
// that was replaced while no storage view was open is not used again — no old preview or ticks come back, and a new
// preview reaches the new connection.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ api: null as unknown }));
vi.mock("../src/renderer/src/bridge", () => ({ apiFor: () => env.api, bridge: { on: () => () => {} } }));
vi.mock("../src/renderer/src/lib/targetHost", () => ({ useTargetHostId: () => "h1", useTargetFeatures: () => new Set(["storage-cleanup"]) }));
vi.mock("../src/renderer/src/lib/useHostScope", () => ({ useHostData: () => ({ daemon: { kind: "connected" }, features: new Set(["storage-cleanup"]) }) }));
vi.mock("../src/renderer/src/lib/hostScope", () => ({ hostData: () => ({ daemon: { kind: "connected" }, features: new Set(["storage-cleanup"]) }) }));
vi.mock("../src/renderer/src/lib/hostAccess", () => ({ useHostAccess: () => ({}), hostAccessNow: () => ({}) }));
vi.mock("../src/renderer/src/modules/storage/cleanupAccess", () => ({ canCleanup: () => true }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => ({}) } }));

const { useCleanup } = await import("../src/renderer/src/modules/storage/cleanupHooks");
const { fireHostReset } = await import("../src/renderer/src/lib/hostSwitch");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const preview = (id: string) => ({ previewId: id, action: "orphan-homes", risk: "high", expiresAt: new Date(Date.now() + 600_000).toISOString(), freeableBytes: 1, items: [{ id: "a", path: "homes/a", eligible: true, bytes: 1, files: 1, mtime: null, reason: null, code: "eligible" }] });
const api = (id: string) => ({ storageCleanupPreview: vi.fn(async () => preview(id)), storageCleanupHistory: vi.fn(async () => ({ items: [] })), storageCleanupRun: vi.fn(), storageCleanupExecute: vi.fn() });

let seen: ReturnType<typeof useCleanup> | null = null;
function Probe() { seen = useCleanup(); return null; }

it("a connection replaced while closed: the next view gets a new controller on the new connection", async () => {
  const old = api("old");
  env.api = old;
  const box = document.createElement("div"); document.body.append(box);
  let root = createRoot(box);
  await act(async () => root.render(h(Probe)));
  await act(async () => { await seen!.controller.preview({ action: "orphan-homes" }); });
  expect(seen!.preview?.previewId).toBe("old");
  act(() => root.unmount());
  // Replaced while no storage view is open (nobody listening for the reset).
  fireHostReset("h1");
  const fresh = api("new");
  env.api = fresh;
  root = createRoot(box);
  await act(async () => root.render(h(Probe)));
  expect(seen!.preview).toBeNull();
  expect(seen!.selected).toEqual([]);
  await act(async () => { await seen!.controller.preview({ action: "orphan-homes" }); });
  expect(fresh.storageCleanupPreview).toHaveBeenCalledTimes(1);
  expect(seen!.preview?.previewId).toBe("new");
  act(() => root.unmount());
  box.remove();
});
