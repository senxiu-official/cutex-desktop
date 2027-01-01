// Previewing files outside the workspace root by absolute host path (cutex fs-file-read).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { baseName, HOST_FILE_READ_FEATURE, resolveFileHref } from "../src/renderer/src/lib/workspace";
import { normalizeEntries, type MenuAction } from "../src/renderer/src/lib/contextMenu";
import { outsideFileMenu } from "../src/renderer/src/lib/menus";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { platform: "win32", shell: {} }, onEvent: () => () => {} }));
const opened = vi.hoisted(() => [] as unknown[][]);
vi.mock("../src/renderer/src/lib/sideServices", () => ({ sideOpen: (...args: unknown[]) => (opened.push(args), { status: "opened", id: "i1", page: "p1", existing: false }) }));

const t = (key: string) => key;

// Tests here import renderer modules on demand (menus, side pages): slow under a loaded full run.
describe("host file preview", { timeout: 20_000 }, () => {
  it("names the capability and labels host paths by their last segment", () => {
    expect(HOST_FILE_READ_FEATURE).toBe("fs-file-read");
    expect(baseName("/home/jy/.cutex/reports/issue 42.md")).toBe("issue 42.md");
    expect(baseName("C:\\Users\\sam\\scratch\\log.txt")).toBe("log.txt");
    expect(baseName("docs/DESIGN.md")).toBe("DESIGN.md");
  });

  it("outside-root menu: Preview first with the capability, absent without", async () => {
    const ref = resolveFileHref("/home/jy/.cutex/reports/issue.md:12", "/mnt/x/cutex")!;
    expect(ref).toMatchObject({ abs: "/home/jy/.cutex/reports/issue.md", rel: null, line: 12 });
    const preview = vi.fn();
    const labels = (entries: ReturnType<typeof outsideFileMenu>) =>
      normalizeEntries(entries).map((e) => (e === "separator" ? "|" : (e as MenuAction).label));
    const withPreview = outsideFileMenu(ref, "/home/jy/.cutex/reports/issue.md:12", true, t as never, preview);
    // 公共区 (owner 2026-12-05): 在公共区打开 is the first action, under the path.
    expect(labels(withPreview).slice(0, 4)).toEqual(["/home/jy/.cutex/reports/issue.md:12", "|", labels(withPreview)[2], "menu.preview"]);
    expect(labels(withPreview)[2]).toMatch(/shelf.zone.open|Open in shared area|在公共区打开/);
    const copies = normalizeEntries(withPreview).find((entry) => entry !== "separator" && entry.submenu) as MenuAction;
    expect((copies.submenu as MenuAction[]).map((entry) => entry.label)).toEqual(["menu.copyPath", "menu.copyPathLine"]);
    const note = normalizeEntries(withPreview)[0] as MenuAction;
    expect(note.hint).toBe("menu.fileOutsideWorkspaceHost");
    (normalizeEntries(withPreview)[3] as MenuAction).onSelect();
    expect(preview).toHaveBeenCalledOnce();
    const without = outsideFileMenu(ref, "/home/jy/.cutex/reports/issue.md:12", true, t as never);
    expect(labels(without)).not.toContain("menu.preview");
    expect((normalizeEntries(without)[0] as MenuAction).hint).toBe("menu.fileOutsideWorkspace");
  });

  it("a local file outside the workspace: 打开 by type; a script gets 打开 off, 以文本打开 (the preview) and 运行…", async () => {
    const { useApp } = await import("../src/renderer/src/store");
    useApp.setState({ hosts: { active: "local", hosts: [{ id: "local", kind: "local", label: "This computer" }] } as never });
    const labels = (entries: ReturnType<typeof outsideFileMenu>) => normalizeEntries(entries).filter((e): e is MenuAction => e !== "separator");
    const doc = labels(outsideFileMenu(resolveFileHref("C:/Users/sam/Budget.xlsx", "D:/work")!, "C:/Users/sam/Budget.xlsx", false, t as never, null, "local"));
    expect(doc.filter((e) => e.label === "menu.openFile" && !e.disabled)).toHaveLength(1);
    expect(doc.map((e) => e.label)).not.toContain("menu.openAsText");
    const preview = vi.fn();
    const script = labels(outsideFileMenu(resolveFileHref("C:/Users/sam/build.ps1", "D:/work")!, "C:/Users/sam/build.ps1", false, t as never, preview, "local"));
    const open = script.find((e) => e.label === "menu.openFile")!;
    expect(open.disabled).toBe(true); expect(open.info).toBe("menu.openFileScript");
    script.find((e) => e.label === "menu.openAsText")!.onSelect();
    expect(preview).toHaveBeenCalledOnce();
    expect(script.find((e) => e.label === "menu.runFile")?.danger).toBe(true);
  });

  it("openHostFile opens the preview component on a host path (right side, v1.4)", async () => {
    const { openFile, openHostFile } = await import("../src/renderer/src/lib/sideOpen");
    openHostFile("/home/jy/report.md", 7);
    openFile("docs/DESIGN.md");
    openFile("docs/PLAN.md", null, "browse");
    // Ctrl/⌘ / middle click (lib/openModifiers): a new kept tab in the background; + Shift: shown.
    openFile("docs/TODO.md", null, "link", { newInstance: true, focus: false });
    openHostFile("/home/jy/b.md", null, { newInstance: true, focus: true });
    // 打开文件 = 替换 (default since 2026-10-12): every plain open replaces the preview.
    expect(opened).toEqual([
      ["workspace.preview", { path: "/home/jy/report.md", line: 7, host: true }, {}],
      ["workspace.preview", { path: "docs/DESIGN.md", line: null }, {}],
      ["workspace.preview", { path: "docs/PLAN.md", line: null }, {}],
      ["workspace.preview", { path: "docs/TODO.md", line: null }, { pin: true, background: true }],
      ["workspace.preview", { path: "/home/jy/b.md", line: null, host: true }, { pin: true, focus: true }],
    ]);
  });

  it("hostFile is exposed through preload and handled in main", () => {
    const root = join(__dirname, "..", "src");
    for (const file of ["preload/index.ts", "main/invokeAllowlist.ts"]) {
      expect(readFileSync(join(root, file), "utf8")).toMatch(/"hostFile",/);
    }
    expect(readFileSync(join(root, "main/daemon.ts"), "utf8")).toContain('this.cachedImageFile("/v2/fs/file", path, maxBytes)');
  });
});
