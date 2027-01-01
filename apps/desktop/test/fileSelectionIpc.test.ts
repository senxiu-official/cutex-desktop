import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { createFileUploads } from "../src/main/fileUploadsIpc";

it("keeps cancellation distinct from over-limit picker and dropped-file batches", async () => {
  const paths = Array.from({ length: 65 }, (_, i) => resolve("fixture", String(i)));
  const pick = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(paths.slice(1)).mockResolvedValueOnce(paths);
  const { manager, request } = createFileUploads(() => null, vi.fn(), pick);
  const add = vi.spyOn(manager, "add").mockResolvedValue([]);
  const draft = { hostId: "local", sessionId: "s1" };
  try {
    await expect(request({ kind: "pick", ...draft })).resolves.toEqual([]);
    expect(add).not.toHaveBeenCalled();
    await request({ kind: "pick", ...draft });
    expect(add).toHaveBeenCalledExactlyOnceWith("local", "s1", paths.slice(1));
    await expect(request({ kind: "pick", ...draft })).rejects.toThrow("file_selection_too_many");
    await expect(request({ kind: "addPaths", paths, ...draft })).rejects.toThrow("file_selection_too_many");
    expect(add).toHaveBeenCalledOnce();
  } finally {
    manager.dispose();
  }
});
