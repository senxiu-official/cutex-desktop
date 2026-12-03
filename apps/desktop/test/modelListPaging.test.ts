// model/list (owner 2026-11-29): every page, not a silent `limit: 100` cut; hidden rows included and marked, so a
// hidden current model is not 「不支持」; modelSpecialty kept for the menu's 专用模型.
import { expect, it, vi } from "vitest";
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {}, app: { getPath: () => "" } }));
import { DaemonService } from "../src/main/daemon";

const row = (id: string, extra: Record<string, unknown> = {}) => ({ id, model: id, displayName: id, description: "", hidden: false, modelSpecialty: null, supportedReasoningEfforts: [], defaultReasoningEffort: "medium", isDefault: false, inputModalities: ["text"], ...extra });

it("reads every page with includeHidden and keeps hidden / specialty", async () => {
  const pages: Record<string, { data: unknown[]; nextCursor: string | null }> = {
    "": { data: Array.from({ length: 200 }, (_, i) => row(`m-${i}`)), nextCursor: "c1" },
    c1: { data: [row("embed-1", { hidden: true }), row("search-1", { modelSpecialty: "search" })], nextCursor: null },
  };
  const native = vi.fn(async (_s: string, _m: string, params: { cursor?: string }) => pages[params.cursor ?? ""]);
  const list = await DaemonService.prototype.listModels.call({ requireClient: () => ({ native }) } as never, "s1");
  expect(list).toHaveLength(202);
  expect(native.mock.calls.map((c) => c[2])).toEqual([{ limit: 200, includeHidden: true }, { limit: 200, includeHidden: true, cursor: "c1" }]);
  expect(list.find((m) => m.id === "embed-1")).toMatchObject({ hidden: true });
  expect(list.find((m) => m.id === "m-0")).not.toHaveProperty("hidden");
  expect(list.find((m) => m.id === "search-1")).toMatchObject({ specialty: "search" });
});

it("stops on a cursor that never ends", async () => {
  const native = vi.fn(async () => ({ data: [row("x")], nextCursor: "again" }));
  await DaemonService.prototype.listModels.call({ requireClient: () => ({ native }) } as never, "s1");
  expect(native).toHaveBeenCalledTimes(20);
});
