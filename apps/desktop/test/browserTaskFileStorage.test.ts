import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { beforeTaskFileAllocation, cleanPreviousTaskFiles, taskDownloadName } from "../src/main/browser/taskFileStorage";

it.each([
  ["汉".repeat(86), "汉".repeat(85)],
  ["📘".repeat(64) + ".txt", "📘".repeat(62) + ".txt"],
  ["汉".repeat(100) + ".tar.gz", "汉".repeat(82) + ".tar.gz"],
  ["a".repeat(300) + ".csv", "a".repeat(196) + ".csv"],
  ["   .NUL.txt ", "_NUL.txt"],
  ["a\ud811/..", "a__"],
  ["..", "download"],
])("keeps a portable, whole-code-point task download name for %s", (raw, expected) => {
  const value = taskDownloadName(raw);
  expect(value).toBe(expected);
  expect(Buffer.byteLength(value)).toBeLessThanOrEqual(255);
  expect(Array.from(value).length).toBeLessThanOrEqual(200);
});

it("cleans old task storage once, keeping new leases, unfamiliar items and junction targets", async () => {
  const parent = await mkdtemp(join(tmpdir(), "browser-task-storage-"));
  const root = (digit: string) => join(parent, "browser-task-" + digit.repeat(32));
  try {
    await mkdir(join(root("1"), "input-a0BCde"), { recursive: true });
    await writeFile(join(root("1"), "input-a0BCde", "old.txt"), "private");
    await writeFile(join(root("1"), "d".repeat(32) + ".part"), "old");
    await mkdir(root("2"));
    await mkdir(root("3"));
    await writeFile(join(root("3"), "unrelated"), "keep");
    await mkdir(join(parent, "browser-task-not-ours"));
    await writeFile(root("4"), "ordinary file");
    await symlink(root("3"), root("5"), process.platform === "win32" ? "junction" : "dir");
    const first = cleanPreviousTaskFiles(parent);
    await beforeTaskFileAllocation(parent);
    await mkdir(root("6"));
    await first;
    await cleanPreviousTaskFiles(parent);
    const left = await readdir(parent);
    expect(left.sort()).toEqual(["3", "4", "5", "6"].map(c => "browser-task-" + c.repeat(32)).concat("browser-task-not-ours"));
    expect(await readFile(join(root("3"), "unrelated"), "utf8")).toBe("keep");
    expect(await readFile(root("4"), "utf8")).toBe("ordinary file");
  } finally { await rm(parent, { recursive: true, force: true, maxRetries: 4 }); }
});
