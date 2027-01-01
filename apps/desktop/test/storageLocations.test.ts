// Settings → 存储 default directories and Native archive (cutex r329): main's fixed routes and refusal values, and
// the renderer's words for reason codes (unknown codes keep their raw code).
import { zhCN as appZhCN } from "../src/renderer/src/i18n/zh-CN";
import { catalogText } from "./catalogText";
import { describe, expect, it, vi } from "vitest";
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { storageLocationsApi } from "../src/main/storageLocations";
import { migrationReasonText, migrationStageText } from "../src/renderer/src/modules/storage/migrationModel";
import { offeredActions, archiveItemText, archiveStateText, directoryReasonText, isArchiveFull, isOwnerLocalRefusal, onSystemDrive, refusalText, unixTime } from "../src/renderer/src/modules/storage/locationModel";
import { zhCN } from "../src/renderer/src/modules/storage/i18n";
import { directoryRootBlock, directoryRootWire, directoryRowAnchor } from "../src/shared/directoryRootBlock";
import { en } from "../src/renderer/src/modules/storage/i18n.en";

const t = catalogText(appZhCN, "zh-CN");

function client(reply: unknown = {}) {
  const request = vi.fn(async (..._args: unknown[]) => { if (reply instanceof Error) throw reply; return reply; });
  return { request, api: storageLocationsApi({ request: request as never }) };
}

describe("storageLocationsApi (main)", () => {
  it("sends the fixed routes and bodies", async () => {
    const { request, api } = client({ revision: 4, directories: {} });
    await api.storageDefaultDirectories();
    await api.setStorageDefaultDirectories(3, { quickChatRoot: "D:\\Cutex\\chats", temporaryProjectRoot: null });
    await api.setArchiveLocation({ path: null, automatic: true });
    await api.archivePreview(["a", "b", "a"]);
    await api.archiveStart("6a1f0c3e-2b4d-4e8a-9c1f-1d2e3f4a5b6c");
    expect(request.mock.calls).toEqual([
      ["GET", "/v2/storage/default-directories"],
      ["PATCH", "/v2/storage/default-directories", { body: { expectedRevision: 3, changes: { quickChatRoot: "D:\\Cutex\\chats", temporaryProjectRoot: null } } }],
      ["PUT", "/v2/storage/archive-location", { body: { path: null, automatic: true } }],
      ["POST", "/v2/storage/archive-migrations/preview", { body: { sessionIds: ["a", "b"] } }],
      ["POST", "/v2/storage/archive-migrations", { body: { previewId: "6a1f0c3e-2b4d-4e8a-9c1f-1d2e3f4a5b6c", confirmed: true } }],
    ]);
  });

  it("refuses anything outside the contract before sending", () => {
    const { request, api } = client();
    expect(() => api.setStorageDefaultDirectories(1, { other: "D:\\x" } as never)).toThrow();
    expect(() => api.setStorageDefaultDirectories(1, {})).toThrow();
    expect(() => api.setStorageDefaultDirectories(-1, { quickChatRoot: null })).toThrow();
    expect(() => api.setStorageDefaultDirectories(1, { quickChatRoot: "D:\\x\n" })).toThrow();
    expect(() => api.archivePreview(Array.from({ length: 101 }, (_, i) => `s${i}`))).toThrow();
    expect(() => api.archiveStart("../x")).toThrow();
    expect(() => api.archiveJob("not-a-uuid")).toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it("returns a host refusal as a value with its reason code and field", async () => {
    const { api } = client(new CutexApiError(503, "directory_unavailable", "The selected directory or drive is unavailable", false, { reasonCode: "directory_unavailable", kind: "quickChatRoot" }));
    expect(await api.setStorageDefaultDirectories(1, { quickChatRoot: "Z:\\x" })).toEqual({ ok: false, error: { code: "directory_unavailable", message: "The selected directory or drive is unavailable", reasonCode: "directory_unavailable", kind: "quickChatRoot" } });
  });

  it("lets other errors (offline, IPC) throw", async () => {
    const { api } = client(new Error("not connected"));
    await expect(api.archiveLocation()).rejects.toThrow("not connected");
  });
});

describe("workspace migrations (main)", () => {
  it("sends preview, start, poll and cancel on the fixed routes", async () => {
    const { request, api } = client({ jobId: "x", complete: false, items: [] });
    const id = "28f04227-c023-4409-a7cc-ec1a57f50ef8";
    await api.workspaceMigrationPreview(["a", "b"]);
    await api.workspaceMigrationStart(id, [{ sessionId: "a", confirmation: "c-a" }]);
    await api.workspaceMigrationJob(id);
    await api.workspaceMigrationCancel(id);
    expect(request.mock.calls).toEqual([
      ["POST", "/v2/storage/workspace-migrations/preview", { body: { sessionIds: ["a", "b"] } }],
      ["POST", "/v2/storage/workspace-migrations", { body: { requestId: id, sessions: [{ sessionId: "a", confirmation: "c-a" }] } }],
      ["GET", `/v2/storage/workspace-migrations/${id}`],
      ["POST", `/v2/storage/workspace-migrations/${id}/cancel`, { body: {} }],
    ]);
  });
  it("refuses a bad selection before sending", () => {
    const { request, api } = client();
    expect(() => api.workspaceMigrationStart("nope", [{ sessionId: "a", confirmation: "c" }])).toThrow();
    expect(() => api.workspaceMigrationStart("28f04227-c023-4409-a7cc-ec1a57f50ef8", [{ sessionId: "a", confirmation: "" }])).toThrow();
    expect(() => api.workspaceMigrationStart("28f04227-c023-4409-a7cc-ec1a57f50ef8", [{ sessionId: "a", confirmation: "c" }, { sessionId: "a", confirmation: "c" }])).toThrow();
    expect(() => api.workspaceMigrationPreview([])).toThrow();
    expect(() => api.storageTempRoot("../x")).toThrow();
    expect(() => api.storageTempRootResetSessions("root-1", [{ sessionId: "a", expectedRuntimeGeneration: -1 }])).toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});

describe("temporary root recovery (main)", () => {
  it("uses the per-root routes with confirmed: true", async () => {
    const { request, api } = client({});
    await api.storageTempRoot("root-e", "cur-2");
    await api.storageTempRootRebind("root-e", 7);
    await api.storageTempRootResetSessions("root-e", [{ sessionId: "s1", expectedRuntimeGeneration: 3 }]);
    expect(request.mock.calls).toEqual([
      ["GET", "/v2/storage/default-directories/temp-roots/root-e", { query: { after: "cur-2" } }],
      ["POST", "/v2/storage/default-directories/temp-roots/root-e/rebind", { body: { expectedRevision: 7, confirmed: true } }],
      ["POST", "/v2/storage/default-directories/temp-roots/root-e/reset-sessions", { body: { confirmed: true, sessions: [{ sessionId: "s1", expectedRuntimeGeneration: 3 }] } }],
    ]);
  });
});

describe("quick-chat / temporary-project root recovery (main)", () => {
  it("reads the root and rebinds the same path with confirmed: true", async () => {
    const { request, api } = client({});
    await api.storageDirectoryRoot("root-d");
    await api.storageDirectoryRootRebind("root-d", 4);
    expect(request.mock.calls).toEqual([
      ["GET", "/v2/storage/default-directories/roots/root-d"],
      ["POST", "/v2/storage/default-directories/roots/root-d/rebind", { body: { expectedRevision: 4, confirmed: true } }],
    ]);
    expect(() => api.storageDirectoryRootRebind("root-d", -1)).toThrow();
  });

  it("keeps the path cutex names in a refusal (overlap, scan failure, another instance's home)", async () => {
    const { api } = client(new CutexApiError(409, "directory_in_use", "belongs to another instance", false, { reasonCode: "directory_in_use", kind: "quickChatRoot", rootId: "root-d", path: "C:\Users\o\.cutex-original" }));
    const r = await api.storageDirectoryRootRebind("root-d", 4);
    expect(r).toEqual({ ok: false, error: { code: "directory_in_use", message: "belongs to another instance", reasonCode: "directory_in_use", kind: "quickChatRoot", path: "C:\Users\o\.cutex-original" } });
  });
});

describe("a session start refused for an unavailable directory", () => {
  it("round-trips the root through the wire message and drops anything else", () => {
    const wire = directoryRootWire({ code: "directory_changed", details: { reasonCode: "directory_changed", kind: "quickChatRoot", rootId: "root-d", recoveryActions: ["rebind"], path: "D:\secret" } })!;
    expect(wire).not.toContain("secret");
    expect(directoryRootBlock(new Error(`Error invoking remote method 'x': Error: ${wire}`))).toEqual({ code: "directory_changed", rootId: "root-d", kind: "quickChatRoot" });
    expect(directoryRootWire({ code: "directory_changed", details: {} })).toBeNull();
    expect(directoryRootWire({ code: "session_online_failed", details: { rootId: "r" } })).toBeNull();
    expect(directoryRootBlock("runtime start failed")).toBeNull();
    expect(directoryRowAnchor("quickChatRoot")).toBe("storage-dir-quickChatRoot");
    expect(directoryRowAnchor(null)).toBe("storage-dirs");
  });
});

describe("storage location words", () => {
  it("shows only the recovery actions cutex offers; the b6c60bed set only when the host sends none", () => {
    expect([...offeredActions(["resetSessions"], ["rebind", "resetSessions"])]).toEqual(["resetSessions"]);
    expect([...offeredActions([], ["rebind"])]).toEqual([]);
    expect([...offeredActions(undefined, ["rebind"])]).toEqual(["rebind"]);
  });

  it("names the new directory refusals with their code and the path cutex named", () => {
    expect(refusalText(t, { code: "directory_reserved", message: "", reasonCode: "directory_reserved", path: "C:\\h\\runtime" })).toBe("这是 TethysUNE Core 主目录中自用的保留区域，不能使用（directory_reserved）。触发的路径：C:\\h\\runtime");
    expect(refusalText(t, { code: "directory_in_use", message: "", reasonCode: "directory_in_use", path: "C:\\h0" }, "rebind")).toBe("与已登记的目录重叠，或属于另一个 TethysUNE Core 实例（directory_in_use）。另一个 TethysUNE Core 实例的主目录：C:\\h0");
    expect(refusalText(t, { code: "directory_in_use", message: "", reasonCode: "directory_in_use", path: "C:\\h0" })).toBe("与已登记的目录重叠，或属于另一个 TethysUNE Core 实例（directory_in_use）。触发的路径：C:\\h0");
    expect(refusalText(t, { code: "directory_scan_limit", message: "", reasonCode: "directory_scan_limit" })).toBe("无法在限定范围内检查完这个目录（directory_scan_limit）");
  });

  it("names the r329 migration outcomes: idle timeout, restart retries, retries used up", () => {
    const item = (stage: string, reasonCode: string | null = null) => ({ sessionId: "s", stage, reasonCode, sourceCwd: null, targetCwd: null });
    expect(migrationStageText(t, item("failed", "workspace_idle_timeout"))).toBe("失败：等待回合结束或确认停止超过时限，未迁移（workspace_idle_timeout）");
    expect(migrationStageText(t, item("rollingBack", "workspace_rollback_restart_retry"))).toBe("正在改回原目录 · 已改回原目录，正在重试启动（workspace_rollback_restart_retry）");
    expect(migrationStageText(t, item("failed", "workspace_rollback_restart_failed"))).toBe("失败：已改回原目录，自动重启多次失败，可以手动启动（workspace_rollback_restart_failed）");
    expect(migrationReasonText(t, "workspace_migration_in_progress")).toBe("另一项迁移正在处理这个会话（workspace_migration_in_progress）");
  });

  it("names each migration stage: queued, waiting for the turn, copying, done, failed with its code", () => {
    const item = (stage: string, reasonCode: string | null = null) => ({ sessionId: "s", stage, reasonCode, sourceCwd: null, targetCwd: null });
    expect(migrationStageText(t, item("waitingForIdle"))).toBe("排队中");
    expect(migrationStageText(t, item("waitingForIdle", "workspace_waiting_for_idle"))).toBe("等当前回合结束");
    expect(migrationStageText(t, item("copying"))).toBe("复制中");
    expect(migrationStageText(t, item("complete"))).toBe("完成");
    expect(migrationStageText(t, item("failed", "workspace_copy_or_commit_failed"))).toBe("失败：复制或切换失败，已改回原目录（workspace_copy_or_commit_failed）");
    expect(migrationStageText(t, item("rollingBack", "workspace_stop_pending"))).toBe("正在改回原目录 · 等待确认已停止（workspace_stop_pending）");
    expect(migrationStageText(t, item("pausing"))).toBe("其他状态（pausing）");
    expect(migrationReasonText(t, "directory_unavailable")).toBe("目录或所在磁盘无法访问（directory_unavailable）");
    expect(migrationReasonText(t, "workspace_new")).toBe("未知原因（workspace_new）");
    expect(migrationReasonText(t, "runtime_not_supported")).toMatch(/Claude.*（runtime_not_supported）$/);
  });

  it("knows a full archive disk by its code first, by the message only on older hosts", () => {
    expect(isArchiveFull(["archive_location_full"], "anything")).toBe(true);
    expect(isArchiveFull([null], "archive location is full")).toBe(true);
    expect(isArchiveFull(["archive_migration_conflict"], "other")).toBe(false);
    expect(refusalText(t, { code: "archive_migration_conflict", message: "x", reasonCode: "archive_location_full" })).toBe("归档位置所在磁盘空间不足（archive_location_full）");
  });

  // cutex 941a45d1: an item whose references kept changing stays in place and can be retried.
  it("says why an archive item failed, with its code", () => {
    expect(archiveItemText(t, { reasonCode: "archive_references_changed", error: "references changed" })).toMatch(/^归档期间有其他.*原文件已保留在原处，稍后再试（archive_references_changed）$/);
    expect(archiveItemText(t, { reasonCode: "archive_location_full", error: "x" })).toBe("归档位置所在磁盘空间不足（archive_location_full）");
    expect(archiveItemText(t, { reasonCode: "archive_new_code", error: "something else" })).toBe("something else（archive_new_code）");
    expect(archiveItemText(t, { reasonCode: null, error: "plain" })).toBe("plain");
  });

  it("names each directory reason and always shows its code", () => {
    expect(directoryReasonText(t, "directory_unavailable")).toBe("目录或所在磁盘无法访问（directory_unavailable）");
    expect(directoryReasonText(t, "directory_new_thing")).toBe("未知原因（directory_new_thing）");
    expect(archiveStateText(t, "waitingForIdle")).toBe("等待主机空闲");
    expect(archiveStateText(t, "paused")).toBe("未知状态（paused）");
  });

  it("explains owner-local refusals, a full disk and other messages with their code", () => {
    expect(isOwnerLocalRefusal({ code: "archive_location_desktop_only", message: "" })).toBe(true);
    expect(refusalText(t, { code: "directory_forbidden", message: "", reasonCode: "directory_forbidden" })).toContain("SSH");
    expect(refusalText(t, { code: "archive_migration_conflict", message: "archive location is full" })).toBe("归档位置所在磁盘空间不足（archive_migration_conflict）");
    expect(refusalText(t, { code: "archive_location_invalid", message: "an archive location is required" })).toBe("an archive location is required（archive_location_invalid）");
  });

  it("hints only for paths on C:", () => {
    expect(onSystemDrive("C:\\Users\\owner\\.cutex\\chats")).toBe(true);
    expect(onSystemDrive("c:/x")).toBe(true);
    expect(onSystemDrive("D:\\Cutex")).toBe(false);
    expect(onSystemDrive("/home/owner/.cutex")).toBe(false);
    expect(onSystemDrive(null)).toBe(false);
    expect(unixTime(null, "en")).toBeNull();
  });

  it("ships zh-CN and en for every key", () => {
    for (const key of Object.keys(zhCN).filter((k) => k.startsWith("storage.dirs.") || k.startsWith("storage.archive.") || k.startsWith("storage.locations.") || k.startsWith("storage.migrate.") || k.startsWith("storage.recover."))) {
      expect((en as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
