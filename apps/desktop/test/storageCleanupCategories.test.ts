import { describe, expect, it, vi } from "vitest";
import type { StorageCleanupApi, StorageCleanupPreview, StorageCleanupPreviewRequest } from "../src/shared/storageCleanup";
import { CATEGORIES, CleanupController } from "../src/renderer/src/modules/storage/cleanupController";

function page({ action, cursor }: StorageCleanupPreviewRequest): StorageCleanupPreview {
  return {
    previewId: action + (cursor ?? ""), action, risk: "high", expiresAt: new Date(Date.now() + 600000).toISOString(),
    complete: action !== "stock-tmp", ...(action === "stock-tmp" && !cursor ? { nextCursor: "eligible:more", partialReason: "item_limit" as const } : {}),
    freeableBytes: 300, items: [
      { id: "a", path: "a", bytes: 300, files: 2, mtime: "2026-11-13T09:20:00Z", eligible: true, reason: null, code: "eligible" },
      { id: "busy", path: "b", bytes: 50, files: 1, mtime: "2026-11-14T14:00:00Z", eligible: false, reason: null, code: "runtime_claim" },
    ],
  };
}
function setup() {
  const api: StorageCleanupApi = {
    storageCleanupPreview: vi.fn(async (req: StorageCleanupPreviewRequest) => page(req)),
    storageCleanupExecute: vi.fn(), storageCleanupRun: vi.fn(), storageCleanupHistory: vi.fn(),
  };
  const c = new CleanupController(api);
  c.start();
  return { c, api };
}

describe("manual storage categories", () => {
  it.each(CATEGORIES)("never preselects or sends a blocked %s item", async (action) => {
    const { c, api } = setup();
    await c.preview({ action });
    expect(c.getSnapshot().selected).toEqual([]);
    c.select("busy", true);
    await c.execute("删除", ["busy", "a"]);
    expect(api.storageCleanupExecute).not.toHaveBeenCalled();
    c.select("a", true);
    await c.execute("删除", ["busy"]);
    await c.execute(undefined, ["a"]);
    expect(api.storageCleanupExecute).not.toHaveBeenCalled();
    await c.execute("删除", ["a"]);
    expect(api.storageCleanupExecute).toHaveBeenCalledWith(expect.objectContaining({ previewId: action, items: ["a"] }));
  });
  it("measures each category across batches without merging the consent or changing a selection", async () => {
    const { c, api } = setup();
    await c.preview({ action: "native-cache" });
    c.select("a", true);
    await c.measure(90);
    expect(api.storageCleanupPreview).toHaveBeenCalledWith({ action: "history-reverts", olderThanDays: 90 });
    expect(c.getSnapshot().totals?.["stock-tmp"]).toMatchObject({ bytes: 700, free: 600, partial: false });
    expect(c.getSnapshot().totals?.["history-reverts"]).toMatchObject({ days: 90, bytes: 350, free: 300 });
    expect(c.getSnapshot().selected).toEqual(["a"]);
    expect(c.getSnapshot().preview?.previewId).toBe("native-cache");
    expect(api.storageCleanupExecute).not.toHaveBeenCalled();
  });
  it("marks an unmeasured size partial and stops a repeated cursor", async () => {
    const { c, api } = setup();
    vi.mocked(api.storageCleanupPreview).mockImplementation(async req => {
      const data = page({ action: req.action });
      data.items[1]!.mtime = null;
      return data;
    });
    await c.measure(14);
    expect(c.getSnapshot().totals?.["stock-tmp"]?.partial).toBe(true);
    expect(c.getSnapshot().totals?.["native-cache"]?.partial).toBe(true);
    expect(api.storageCleanupPreview).toHaveBeenCalledTimes(4);
  });
  it("does not continue scanning another host after disconnect", async () => {
    const { c, api } = setup();
    const scan = c.measure(30);
    c.stop();
    await scan;
    expect(api.storageCleanupPreview).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().totals).toEqual({});
  });
});
