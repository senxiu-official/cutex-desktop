import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, toNamespacedPath } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileInputTarget } from "@cutex-desktop/browser-cdp";
import { selectTaskFiles } from "../src/main/browser/taskFileSelection";
import { BrowserTaskFiles, type TaskFileBinding } from "../src/main/browser/taskFiles";

const transfers = vi.hoisted(() => ({ stage: vi.fn() }));
vi.mock("../src/main/browser/taskFileTransfer", async importActual => ({
  ...await importActual<typeof import("../src/main/browser/taskFileTransfer")>(),
  stageTaskFiles: transfers.stage, preflightTaskFiles: vi.fn(async () => {}),
}));

const input: FileInputTarget = { backendNodeId: 42, tag: "input", type: "file", name: "document", multiple: true,
  editable: false, formOwner: true, formHasSubmit: null, formTextFields: null, role: null };
const content = "report";
const source = (name: string) => ({ fileRef: "cutex:file/" + name.length, name, bytes: content.length, sha256: "a".repeat(64) });
let parent: string, scope: BrowserTaskFiles;
beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), "browser-select-"));
  scope = new BrowserTaskFiles(parent);
  // The real layout: one private directory per file below the selection's folder.
  transfers.stage.mockImplementation(async (_context: unknown, folder: string, files: { name: string }[]) =>
    Promise.all(files.map(async (file, index) => {
      const dir = join(folder, `123e4567-e89b-42d3-a456-42661417400${index}`);
      await mkdir(dir);
      await writeFile(join(dir, file.name), content);
      return join(dir, file.name);
    })));
});
afterEach(async () => { vi.resetAllMocks(); await rm(parent, { recursive: true, force: true, maxRetries: 4 }); });

function select(names: string[]) {
  const delivered: string[][] = [];
  const fileInput = vi.fn(async (_guest: string, _ref: string, selection?: { paths: string[]; verify(target: FileInputTarget): boolean }) => {
    if (selection) { expect(selection.verify(input)).toBe(true); delivered.push(selection.paths); }
    return input;
  });
  const result = selectTaskFiles({ kind: "tab.files", mode: "set", ref: "ref", files: names.map(source) }, scope,
    { guestId: "guest", check: () => {} } as unknown as TaskFileBinding, { fileInput },
    { signal: new AbortController().signal, deadline: Date.now() + 30_000 }, async () => {});
  return { result, delivered };
}

describe("handing staged task files to the page", () => {
  it("uses a path Chromium can open when an allowed name takes it past MAX_PATH", async () => {
    const names = ["n".repeat(196) + ".txt", "short.txt"];
    const { result, delivered } = select(names);
    await expect(result).resolves.toMatchObject({ selected: true, count: 2 });
    const [paths] = delivered;
    expect(paths![0]!.length).toBeGreaterThan(260);
    expect(paths!.map(path => basename(path))).toEqual(names);
    for (const path of paths!) {
      expect(path).toBe(toNamespacedPath(path));
      // Chromium passes the path to Windows as it is. Without this prefix the page got 0 bytes.
      if (process.platform === "win32") expect(path.startsWith("\\\\?\\")).toBe(true);
      expect(await readFile(path, "utf8")).toBe(content);
    }
  });
  it.each([
    ["is gone", (path: string) => unlink(path)],
    ["is shorter than the task file", (path: string) => writeFile(path, "")],
  ])("fails without touching the page when a staged file %s", async (_case, damage) => {
    const stage = transfers.stage.getMockImplementation()!;
    transfers.stage.mockImplementation(async (...args: unknown[]) => {
      const paths = await stage(...args) as string[];
      await damage(paths[1]!);
      return paths;
    });
    const { result, delivered } = select(["one.txt", "two.txt"]);
    await expect(result).rejects.toMatchObject({ code: "browser_unavailable",
      detail: { stage: "stage_files", reason: "storage_unavailable" } });
    expect(delivered).toEqual([]);
    // Nothing reached the page, so no staged copy stays behind.
    const [root] = await readdir(parent);
    expect(await readdir(join(parent, root!))).toEqual([]);
  });
});
