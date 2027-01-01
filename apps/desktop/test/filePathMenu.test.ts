// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import type { MenuAction } from "../src/renderer/src/lib/contextMenu";
import { menuSnapshot } from "./menuStructure";
const fx = vi.hoisted(() => ({
  platform: "win32", file: vi.fn(), copy: vi.fn(),
  state: { hosts: { hosts: [{ id: "local", kind: "local", label: "This computer" }, { id: "ssh", kind: "ssh", label: "remote" }] } },
}));
vi.mock("../src/renderer/src/bridge", () => ({ bridge: { get platform() { return fx.platform; }, shell: { filePath: fx.file } } }));
vi.mock("../src/renderer/src/store", () => ({ useApp: { getState: () => fx.state } }));
vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key }));
const { fileActions, performFilePathAction, canRevealLocal, revealFileLabel } = await import("../src/renderer/src/lib/fileActions");
const t = (key: string) => key;
const entries = (hostId: string, path = "/tmp/file", open = true) => fileActions({ hostId, path, open }, t as never).filter((row): row is MenuAction => !!row && typeof row === "object");
beforeEach(() => { fx.platform = "win32"; fx.state.hosts.hosts[0]!.kind = "local"; fx.file.mockReset().mockResolvedValue(undefined); fx.copy.mockReset().mockResolvedValue(undefined); Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: fx.copy } }); });

it("offers local reveal/open, sends exact paths to main, and keeps copy separate", async () => {
  const rows = entries("local");
  // A name without a type: main decides (打开, or 打开 off + 运行… for a program); each row waits for its check.
  expect(rows.map((row) => row.label)).toEqual(["menu.revealExplorer", "menu.openFile", "menu.openFile", "menu.copyPath", "menu.runFile"]);
  await rows[0]!.onSelect(); await rows[1]!.onSelect(); await rows[3]!.onSelect();
  expect(fx.file.mock.calls).toEqual([["local", "/tmp/file", "reveal"], ["local", "/tmp/file", "open"]]);
  expect(fx.copy).toHaveBeenCalledWith("/tmp/file");
});

it("groups workspace actions, preserves line targets and keeps running last", async () => {
  const action = vi.fn();
  const context = {
    hostId: "local", path: "/tmp/build.ps1", relativePath: "build.ps1",
    preview: action, revealTree: action, diff: action, insert: action, viewText: action,
  };
  const rows = fileActions({ ...context, line: 14 }, t);
  expect(menuSnapshot(rows)).toEqual([
    "menu.preview, workspace.revealInTree, menu.showDiff",
    "menu.revealExplorer, -menu.openFile, menu.openAsText",
    "menu.copyPath [menu.copyRelPath, menu.copyAbsPath, menu.copyPathLine], menu.mention",
    "!menu.runFile",
  ]);
  const parent = rows.find((entry): entry is MenuAction => !!entry && entry !== "separator" && !!entry.submenu);
  for (const child of parent!.submenu as MenuAction[]) await child.onSelect();
  expect(fx.copy.mock.calls).toEqual([["build.ps1"], ["/tmp/build.ps1"], ["/tmp/build.ps1:14"]]);
  expect(menuSnapshot(fileActions({ ...context, isDir: true }, t))).toEqual([
    "workspace.revealInTree", "menu.revealExplorer", "menu.copyPath [menu.copyRelPath, menu.copyAbsPath], menu.mention",
  ]);
});

it("remote and unknown hosts only copy a path labelled with its host", async () => {
  expect(entries("ssh").map((row) => row.label)).toEqual(["menu.copyPath · remote"]);
  expect(entries("unknown").map((row) => row.label)).toEqual(["menu.copyPath · unknown"]);
  await expect(performFilePathAction("ssh", "/tmp/file", "open")).rejects.toThrow("not on this machine");
  expect(fx.file).not.toHaveBeenCalled();
});

it("never assumes an unknown or spoofed local id denotes this machine", () => {
  fx.state.hosts.hosts[0]!.kind = "ssh";
  expect(canRevealLocal({ hostId: "local", path: "/tmp/file" })).toBe(false);
  expect(entries("local")).toHaveLength(1);
});

it("accepts picker-proven local paths without needing a configured local daemon", () => {
  fx.state.hosts.hosts[0]!.kind = "ssh";
  expect(canRevealLocal({ hostId: "local", path: "/tmp/file", knownLocal: true })).toBe(true);
  expect(canRevealLocal({ hostId: "ssh", path: "/tmp/file", knownLocal: true })).toBe(false);
});

it("uses platform file-manager names and offers downloads only when supplied", () => {
  fx.platform = "darwin"; expect(revealFileLabel(t as never)).toBe("menu.revealFinder");
  fx.platform = "linux"; expect(revealFileLabel(t as never)).toBe("menu.revealFileManager");
  expect(entries("local", "https://example.com/file")).toHaveLength(1);
  const download = vi.fn();
  const rows = fileActions({ hostId: "ssh", path: "/tmp/file", download }, t);
  expect(menuSnapshot(rows)).toEqual(["menu.downloadToLocal", "menu.copyPath · remote"]);
  (rows[0] as MenuAction).onSelect(); expect(download).toHaveBeenCalledOnce();
});

it.each(["\\\\server\\share\\file.txt", "//server/share/file.txt", "\\\\?\\C:\\file.txt", "\\\\.\\C:\\file.txt"])("never offers local actions for network/device path %s", (path) => {
  expect(entries("local", path).map((entry) => entry.label)).toEqual(["menu.copyPath"]);
});
