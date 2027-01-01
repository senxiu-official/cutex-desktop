import { expect, it, vi } from "vitest";
import { Updater } from "../src/main/updater";
import { OLD_RELEASE_RESOURCES_PENDING } from "../src/shared/releases";

vi.mock("electron", () => ({ app: { isPackaged: false, getPath: () => { throw Error("mock only"); } } }));

it("archives and expires at startup without walking the archive until Settings requests it", async () => {
  const updater = new Updater(() => {});
  const maintenance = {
    archive: vi.fn(), oldReleasesDir: "mock/old-releases",
    deleteOld: vi.fn(async () => ({ deleted: [], failed: [] })),
    measure: vi.fn(async () => ({ count: 2, bytes: 4096 })),
  };
  const service = updater as unknown as { maintenance: typeof maintenance; maintain(previous: string | null): Promise<void> };
  service.maintenance = maintenance;
  await service.maintain(null);
  expect(maintenance.archive).toHaveBeenCalledOnce();
  expect(maintenance.deleteOld).toHaveBeenCalledWith(false);
  expect(maintenance.measure).not.toHaveBeenCalled();
  await Promise.all([updater.requestOldReleases(), updater.requestOldReleases()]);
  expect(maintenance.measure).toHaveBeenCalledOnce();
  expect(updater.state().oldReleases?.bytes).toBe(4096);
  await service.maintain(null);
  expect(maintenance.measure).toHaveBeenCalledTimes(2);
});

it("reports a failed measurement and allows a subsequent request to retry", async () => {
  const updater = new Updater(() => {});
  const maintenance = {
    oldReleasesDir: "mock/old-releases",
    measure: vi.fn().mockRejectedValueOnce(Error("read failed")).mockResolvedValueOnce({ count: 1, bytes: 128 }),
  };
  (updater as unknown as { maintenance: typeof maintenance }).maintenance = maintenance;
  await expect(updater.requestOldReleases()).rejects.toThrow("read failed");
  expect(updater.state().oldReleases).toBeUndefined();
  await updater.requestOldReleases();
  expect(updater.state().oldReleases?.count).toBe(1);
});

it.each([true, false])("discards stale totals after deletion while preserving the deletion outcome (failed=%s)", async deleteFailed => {
  const updater = new Updater(() => {});
  const maintenance = {
    oldReleasesDir: "mock/old-releases",
    deleteOld: vi.fn(async () => ({ deleted: ["a"], failed: deleteFailed ? ["b"] : [] })),
    measure: vi.fn().mockResolvedValueOnce({ count: 2, bytes: 128 })
      .mockRejectedValueOnce(Object.assign(Error("private/path"), { code: "EACCES" }))
      .mockResolvedValueOnce({ count: 1, bytes: 64, partialCode: "EPERM" }),
  };
  (updater as unknown as { maintenance: typeof maintenance }).maintenance = maintenance;
  await updater.requestOldReleases();
  expect(updater.state().oldReleases?.count).toBe(2);
  if (deleteFailed) await expect(updater.deleteOldReleases()).rejects.toThrow("some old versions could not be removed");
  else await expect(updater.deleteOldReleases()).resolves.toMatchObject({ oldReleasesIssue: { code: "EACCES" } });
  expect(updater.state().oldReleases).toBeUndefined();
  expect(updater.state().oldReleasesIssue).toMatchObject({ code: "EACCES", deleteFailed });
  expect(JSON.stringify(updater.state())).not.toContain("private/path");
  await updater.requestOldReleases();
  expect(updater.state().oldReleases).toMatchObject({ count: 1, bytes: 64, partialCode: "EPERM" });
  expect(updater.state().oldReleasesIssue).toBeUndefined();
  expect(maintenance.deleteOld).toHaveBeenCalledOnce();
});

it("still archives and measures when preservation fails, but holds both deletion paths until verified", async () => {
  const updater = new Updater(() => {});
  const maintenance = {
    archive: vi.fn(), oldReleasesDir: "mock/old-releases",
    deleteOld: vi.fn(async () => ({ deleted: [], failed: [] })),
    measure: vi.fn(async () => ({ count: 3, bytes: 8192 })),
  };
  const service = updater as unknown as { maintenance: typeof maintenance; maintain(previous: string | null): Promise<void> };
  service.maintenance = maintenance;
  updater.beforeMaintenance = async () => { throw Error("incomplete migration"); };
  await service.maintain("previous");
  expect(maintenance.archive).toHaveBeenCalledWith("previous");
  expect(updater.state().oldReleases?.count).toBe(3);
  await expect(updater.deleteOldReleases()).rejects.toThrow(OLD_RELEASE_RESOURCES_PENDING);
  expect(maintenance.deleteOld).not.toHaveBeenCalled();
  updater.beforeMaintenance = async () => {};
  await updater.deleteOldReleases();
  await service.maintain(null);
  expect(maintenance.deleteOld.mock.calls).toEqual([[true], [false]]);
});
