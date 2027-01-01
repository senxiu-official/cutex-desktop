import { join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { ReleaseMaintenance } from "../src/main/releaseMaintenance";

const io = vi.hoisted(() => ({ readdir: vi.fn(), lstat: vi.fn() }));
vi.mock("node:fs/promises", async original => ({ ...await original<object>(), ...io }));

const baseDir = "mock";
const archive = join(baseDir, "old-releases");
const log = vi.fn();
const service = new ReleaseMaintenance({
  baseDir, releaseDir: "current", releasesDir: "releases", currentLink: "current", launcher: ["cutex"],
}, log);
const entry = (name: string, directory: boolean) => ({ name, isDirectory: () => directory, isFile: () => !directory });
const failure = (code: string) => Object.assign(Error("private/path"), { code });

beforeEach(() => { vi.resetAllMocks(); });

it.each(["EPERM", "EACCES"])("skips denied children but counts readable siblings and logs %s", async code => {
  io.readdir.mockImplementation(async (path: string) => {
    if (path === archive) return [entry("v1", true), entry("v2", true)];
    if (path === join(archive, "v1")) return [entry("locked", true), entry("file", false)];
    if (path === join(archive, "v2")) return [entry("unreadable", false), entry("other", false)];
    throw failure(code);
  });
  io.lstat.mockImplementation(async (path: string) => {
    if (path.endsWith("unreadable")) throw failure(code);
    return { size: 64 };
  });
  expect(await service.measure()).toEqual({ count: 2, bytes: 128, partialCode: code });
  expect(log).toHaveBeenCalledWith(expect.stringContaining(code));
  expect(JSON.stringify(log.mock.calls)).not.toContain("private/path");
});

it("keeps root permission errors and unrelated child I/O failures visible", async () => {
  io.readdir.mockRejectedValueOnce(failure("EPERM"));
  await expect(service.measure()).rejects.toMatchObject({ code: "EPERM" });
  io.readdir.mockResolvedValueOnce([entry("v1", true)]).mockRejectedValueOnce(failure("EIO"));
  await expect(service.measure()).rejects.toMatchObject({ code: "EIO" });
});
