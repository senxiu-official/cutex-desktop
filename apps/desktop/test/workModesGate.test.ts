// 构筑: daemon.ts asks a host only when it advertises `workModesV1` (as features.workModesV1 or top level, exactly
// true); otherwise every loadout call is refused in main with `work_modes_unsupported` and nothing is sent.
import { beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ capabilities: vi.fn(), request: vi.fn() }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {} }));
vi.mock("@cutex-desktop/cutex-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@cutex-desktop/cutex-client")>()),
  CutexClient: class { capabilities() { return f.capabilities(); } request(...args: unknown[]) { return f.request(...args); } },
}));
import { CutexClient } from "@cutex-desktop/cutex-client";
import { DaemonService } from "../src/main/daemon";

beforeEach(() => { f.capabilities.mockReset(); f.request.mockReset(); });
const daemon = () => {
  const d = new DaemonService(() => {});
  (d as unknown as { client: unknown }).client = new CutexClient({ baseUrl: "http://fake.invalid", token: null });
  return d;
};
const head = { scope: { host: "h", project: "p" }, revision: 0, active: null, roster: 1, directorEpoch: null, activeName: null, phase: "disabled", pending: 0, sealed: 0, binding: "current", reason: null, seq: "1" };

it.each([
  [{ hostId: "old", featureList: [] }],
  [{ hostId: "x", featureList: [], features: { workModesV1: false } }],
  [{ hostId: "x", featureList: [], features: { workModesV1: "true" } }],
  [{ hostId: "x", featureList: [], workModesV1: 1 }],
])("refuses without asking a host that does not advertise the capability: %j", async (caps) => {
  f.capabilities.mockResolvedValue(caps);
  expect(await daemon().workModesList("p")).toEqual({ ok: false, code: "work_modes_unsupported", message: "this host does not offer loadouts" });
  expect(await daemon().workModesPreview("p", { expectedRevision: 0, expectedRoster: 1, expectedDirectorEpoch: null, candidate: "current", samples: [] })).toMatchObject({ code: "work_modes_unsupported" });
  expect(f.request).not.toHaveBeenCalled();
});

it.each([
  [{ hostId: "new", featureList: [], features: { workModesV1: true } }],
  [{ hostId: "new", featureList: [], workModesV1: true }],
])("asks a host that advertises it: %j", async (caps) => {
  f.capabilities.mockResolvedValue(caps);
  f.request.mockResolvedValue({ head, modes: { items: [], nextCursor: null } });
  expect(await daemon().workModesList("p")).toMatchObject({ ok: true, value: { head: { revision: 0, active: null } } });
  expect(f.request).toHaveBeenCalledWith("GET", "/v2/projects/p/work-modes", { query: {} });
});

// Review 2026-12-19 (G0 P1): a `work-modes-v1` string the host listed itself never stands in for the boolean.
it.each([undefined, false, "true"])("a listed work-modes-v1 string without workModesV1 === true opens nothing (flag %s)", async (flag) => {
  f.capabilities.mockResolvedValue({ hostId: "h", features: { workModesV1: flag }, featureList: ["else", "work-modes-v1"] });
  f.request.mockResolvedValue({ head, modes: { items: [], nextCursor: null } });
  const d = daemon();
  const caps = await d.capabilities();
  expect(caps?.featureList).toEqual(["else"]);
  expect(await d.workModesList("p")).toMatchObject({ ok: false, code: "work_modes_unsupported" });
  expect(f.request).not.toHaveBeenCalled();
});
