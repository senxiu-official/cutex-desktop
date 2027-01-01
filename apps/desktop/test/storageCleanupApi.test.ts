import { describe, expect, it, vi } from "vitest";
import type { CutexClient } from "@cutex-desktop/cutex-client";
import { storageCleanupApi } from "../src/main/storageCleanup";
import type { StorageCleanupExecuteRequest, StorageCleanupPreviewRequest } from "../src/shared/storageCleanup";

const previewId = "1ac311bc-c3e7-42ad-84d9-369373f1976d";
const requestId = "714048e0-7f51-438a-a71b-08f115a5d0fd";
const item = "2582b687-ccbe-421f-9ec5-914ac961322d";
function harness() {
  const request = vi.fn().mockResolvedValue({});
  return { request, api: storageCleanupApi({ request } as unknown as CutexClient) };
}
const execute = { requestId, previewId, confirmed: true as const, items: [item], confirmText: "删除" };

describe("storage cleanup daemon facade", () => {
  it("only forwards recognized category windows and carries the cursor on the same route", async () => {
    const { request, api } = harness();
    for (const days of [0, 7, 31, 365]) {
      expect(() => api.storageCleanupPreview({ action: "history-reverts", olderThanDays: days })).toThrow();
    }
    expect(() => api.storageCleanupPreview({ action: "native-cache", olderThanDays: 30 })).toThrow();
    expect(request).not.toHaveBeenCalled();
    for (const olderThanDays of [14, 30, 90]) {
      const body = { action: "history-reverts" as const, olderThanDays, cursor: "reverts/last" };
      await api.storageCleanupPreview(body);
      expect(request).toHaveBeenLastCalledWith("POST", "/v2/storage/cleanups/preview", { body });
    }
    await api.storageCleanupPreview({ action: "native-cache" });
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/storage/cleanups/preview", { body: { action: "native-cache" } });
  });

  it("uses fixed preview, execute, history and run routes and preserves server replies", async () => {
    const { request, api } = harness();
    const preview = { previewId, items: [{ id: item, reason: null, code: null, mtime: null, eligible: false }] };
    request.mockResolvedValueOnce(preview);
    expect(await api.storageCleanupPreview({ action: "old-logs", olderThanDays: 30, items: ["runtime/diagnostics/旧日志.log"] })).toBe(preview);
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/storage/cleanups/preview", { body: { action: "old-logs", olderThanDays: 30, items: ["runtime/diagnostics/旧日志.log"] } });
    await api.storageCleanupExecute(execute);
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/storage/cleanups", { body: execute });
    await api.storageCleanupHistory();
    expect(request).toHaveBeenLastCalledWith("GET", "/v2/storage/cleanups");
    await api.storageCleanupRun(requestId);
    expect(request).toHaveBeenLastCalledWith("GET", `/v2/storage/cleanups/${requestId}`);
  });

  it("leaves omitted selections and action-specific eligibility decisions to the server", async () => {
    const { request, api } = harness();
    await api.storageCleanupPreview({ action: "vacuum" });
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/storage/cleanups/preview", { body: { action: "vacuum" } });
    await api.storageCleanupExecute({ requestId, previewId, confirmed: true });
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/storage/cleanups", { body: { requestId, previewId, confirmed: true } });
  });

  it.each(["/root", "../x", "a/../x", "a/./x", "a//x", "C:/x", "C:x", "\\\\host\\x", "a\\x", "a:x", "a\u0000b", "", "x".repeat(4097)])("rejects malformed preview path %j before HTTP", (path) => {
    const { request, api } = harness();
    expect(() => api.storageCleanupPreview({ action: "old-backups", items: [path] })).toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([null, [], { action: "unknown" }, { action: "vacuum", extra: true }, { action: "old-logs", olderThanDays: 0 }, { action: "old-logs", olderThanDays: 1.5 }, { action: "old-logs", olderThanDays: Number.NaN }, { action: "old-logs", olderThanDays: 4294967296 }, { action: "old-logs", items: [] }, { action: "old-logs", items: ["x", "x"] }, { action: "old-logs", items: Array.from({ length: 10001 }, (_, i) => `x${i}`) }])("rejects invalid preview body %#", (body) => {
    const { request, api } = harness();
    expect(() => api.storageCleanupPreview(body as StorageCleanupPreviewRequest)).toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([{ ...execute, requestId: "../x" }, { ...execute, previewId: "bad" }, { ...execute, confirmed: false }, { ...execute, confirmed: "true" }, { ...execute, confirmText: "Delete" }, { ...execute, items: ["runtime/diagnostics/x"] }, { ...execute, items: [item, item] }, { ...execute, items: [] }, { ...execute, token: "renderer-credential" }])("rejects invalid execute body %# before HTTP", (body) => {
    const { request, api } = harness();
    expect(() => api.storageCleanupExecute(body as StorageCleanupExecuteRequest)).toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it("bounds the total selection payload", () => {
    const { request, api } = harness();
    expect(() => api.storageCleanupPreview({ action: "orphan-homes", items: Array.from({ length: 300 }, (_, i) => `${i}/${"x".repeat(4000)}`) })).toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  // cutex 941a45d1: a stock-tmp preview continues by the host's opaque nextCursor, same action, never with items.
  it("passes a continuation cursor through and checks it", async () => {
    const { request, api } = harness();
    await api.storageCleanupPreview({ action: "stock-tmp", cursor: "eyJvIjo4MDB9.c2ln-_~" });
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/storage/cleanups/preview", { body: { action: "stock-tmp", cursor: "eyJvIjo4MDB9.c2ln-_~" } });
    // The host's cursor is `phase:name`; a name in the other phase can have spaces or any script (review b87b8d8fb P3-1).
    for (const cursor of ["other:My Tool Temp", "other:临时 目录", "x".repeat(1024), "临".repeat(341)]) {
      await api.storageCleanupPreview({ action: "stock-tmp", cursor });
      expect(request).toHaveBeenLastCalledWith("POST", "/v2/storage/cleanups/preview", { body: { action: "stock-tmp", cursor } });
    }
    request.mockClear();
    // Control characters, and more than 1,024 bytes of UTF-8 (342 × 3 bytes), are refused before the host.
    for (const cursor of ["", "x".repeat(1025), "临".repeat(342), "a\nb", "a\u0000b", "a\u007fb", 42]) {
      expect(() => api.storageCleanupPreview({ action: "stock-tmp", cursor } as unknown as StorageCleanupPreviewRequest)).toThrow(/cursor/);
    }
    expect(() => api.storageCleanupPreview({ action: "stock-tmp", cursor: "c1", items: ["runtime/stock-tmp/a"] })).toThrow(/cursor/);
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects run route injection", () => {
    const { request, api } = harness();
    for (const id of ["", "../x", `${requestId}?x=1`, `${requestId}/preview`, "https://host"]) expect(() => api.storageCleanupRun(id)).toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it("propagates backend admission and mutation failures without retrying", async () => {
    const { request, api } = harness();
    const denied = new Error("storage_cleanup_desktop_only");
    request.mockRejectedValueOnce(denied);
    await expect(api.storageCleanupExecute(execute)).rejects.toBe(denied);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockRejectedValueOnce(new Error("preview expired"));
    await expect(api.storageCleanupExecute(execute)).rejects.toThrow("preview expired");
    expect(request).toHaveBeenCalledTimes(2);
  });
});
