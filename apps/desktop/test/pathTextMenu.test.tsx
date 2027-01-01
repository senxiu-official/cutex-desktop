// @vitest-environment jsdom
// Paths written as text in an agent's message (owner 2026-12-16: a path in inline code could not be opened): recognised
// only on right-click (lib/pathText), with 打开 / 在文件夹中显示 / 复制路径 that resolve nothing until chosen (lib/pathMenu).
import { describe, expect, it, vi } from "vitest";
import { pathInText, wordAt } from "../src/renderer/src/lib/pathText";

const p = (raw: string, code = false) => pathInText(raw, code);

describe("what reads as a path", () => {
  it("absolute, relative and home paths, with a line suffix", () => {
    expect(p(".claude/previews/composer-rules-external/", true)).toEqual({ path: ".claude/previews/composer-rules-external/", line: null });
    expect(p("D:\\Apps\\cutex-desktop\\TODO.md")).toEqual({ path: "D:\\Apps\\cutex-desktop\\TODO.md", line: null });
    expect(p("C:/Users/x/a.ts:42")).toEqual({ path: "C:/Users/x/a.ts", line: 42 });
    expect(p("/etc/hosts")).toEqual({ path: "/etc/hosts", line: null });
    expect(p("~/notes/x.md")).toEqual({ path: "~/notes/x.md", line: null });
    expect(p("src/lib/pathText.ts:12:3")).toEqual({ path: "src/lib/pathText.ts", line: 12 });
    expect(p("apps/desktop/src/App.tsx#L20")).toEqual({ path: "apps/desktop/src/App.tsx", line: 20 });
    expect(p("README.md")).toEqual({ path: "README.md", line: null });
    expect(p("./run.sh")).toEqual({ path: "./run.sh", line: null });
  });

  it("drops quotes, brackets and the sentence's punctuation around it", () => {
    expect(p("「docs/STATUS.md」。")?.path).toBe("docs/STATUS.md");
    expect(p("(apps/desktop/test/x.test.ts),")?.path).toBe("apps/desktop/test/x.test.ts");
    expect(p("`a/b/c.md`")?.path).toBe("a/b/c.md");
  });

  it("a plain relative folder counts only when written as code", () => {
    expect(p("apps/desktop", true)?.path).toBe("apps/desktop");
    expect(p("apps/desktop")).toBeNull();
    expect(p("and/or")).toBeNull();
    expect(p("读/写")).toBeNull();
  });

  it("not paths: URLs, cutex links, packages, flags, commands, roots", () => {
    for (const raw of ["https://x.org/a/b.md", "cutex:artifact/af-1", "@types/node", "--out=a/b", "pnpm -r typecheck", "/", "C:\\", "~", "a//b.md", "x<y>/z.md", "line1\nline2/x.md"]) expect(p(raw, true), raw).toBeNull();
    // Spaces only in an absolute path written as code.
    expect(p("C:\\Program Files\\App\\a.exe", true)?.path).toBe("C:\\Program Files\\App\\a.exe");
    expect(p("C:\\Program Files\\App\\a.exe")).toBeNull();
    expect(p("my folder/a.md", true)).toBeNull();
  });

  it("the word under the pointer stops at spaces and CJK punctuation", () => {
    const text = "截图在 .claude/previews/x/，亮色暗色";
    expect(wordAt(text, text.indexOf("previews"))).toBe(".claude/previews/x/");
    expect(wordAt("see (a/b.ts) here", 7)).toBe("a/b.ts");
  });
});

// ---- the menu: rows at once, the daemon asked only when one is chosen ----
const calls = vi.hoisted(() => ({ notify: [] as [string, string][], open: [] as unknown[], fsDir: [] as string[], copied: [] as string[] }));
const fsDirResult = vi.hoisted(() => ({ fn: (_path: string): Promise<unknown> => Promise.resolve({}) }));
vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }));
vi.mock("../src/renderer/src/store", () => {
  const state = { hosts: { hosts: [{ id: "h2", label: "Remote", platform: "linux" }] }, selectedId: "s1", notify: (text: string, tone: string) => calls.notify.push([text, tone]) };
  return {
    useApp: Object.assign(() => null, { getState: () => state }),
    featuresOf: () => new Set<string>(),
    sidebarOf: () => ({}),
    agentHost: () => "h2",
    hostApi: () => ({ fsDir: (_scope: unknown, path: string) => { calls.fsDir.push(path); return fsDirResult.fn(path); }, hostFile: () => Promise.reject(new Error("path_not_found")), browseDirs: () => Promise.resolve(null) }),
  };
});
vi.mock("../src/renderer/src/lib/workspace", async (orig) => ({ ...(await orig<object>()), workspaceOf: () => ({ scope: { kind: "agent", id: "s1" }, root: "/srv/repo" }) }));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openPath: (...a: unknown[]) => calls.open.push(["openPath", ...a]), openHostPath: (...a: unknown[]) => calls.open.push(["openHostPath", ...a]), revealInTree: (...a: unknown[]) => calls.open.push(["revealInTree", ...a]) }));
vi.mock("../src/renderer/src/lib/menus", () => ({ copyText: (text: string) => calls.copied.push(text) }));
vi.mock("../src/renderer/src/lib/hostHome", () => ({ loadHostHome: () => Promise.resolve("/home/me") }));
vi.mock("../src/renderer/src/lib/fileActions", () => ({ canRevealLocal: () => false, performFilePathAction: () => Promise.resolve() }));
vi.mock("../src/renderer/src/lib/conversationScope", () => ({ convHostOf: () => "h2", convSessionOf: () => "s1", useConvScope: () => null }));

const { pathAtPoint, pathEntriesAt } = await import("../src/renderer/src/lib/pathMenu");
type Row = { label: string; onSelect(): void | Promise<void> };
const place = { conv: null, source: undefined, relative: true };
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("the path rows", () => {
  const body = () => {
    const root = document.createElement("div");
    root.innerHTML = '<p>截图在 <code id="c">.claude/previews/x/</code>，<a id="a" href="#"><code>linked/a.md</code></a></p>';
    document.body.append(root);
    return root;
  };

  it("an inline code span is read whole; a Markdown link keeps its own menu", () => {
    const root = body();
    expect(pathAtPoint(root.querySelector("#c"), root, 0, 0)).toEqual({ path: ".claude/previews/x/", line: null });
    expect(pathAtPoint(root.querySelector("#a code"), root, 0, 0)).toBeNull();
    root.remove();
  });

  it("show at once without asking the host; 打开 asks, then opens the workspace path", async () => {
    const root = body();
    calls.fsDir.length = 0;
    const rows = pathEntriesAt({ target: root.querySelector("#c"), clientX: 0, clientY: 0 }, root, place) as Row[];
    expect(rows.map((row) => row.label ?? "|")).toEqual(["menu.preview", "workspace.revealInTree", "|", "menu.copyPath"]);
    expect(calls.fsDir).toEqual([]);
    await rows[0]!.onSelect();
    await settle();
    expect(calls.fsDir).toEqual([".claude/previews/x"]);
    expect(calls.open.at(-1)).toEqual(["openPath", ".claude/previews/x", null, "link", undefined, { hostId: "h2", sessionId: "s1" }]);
    root.remove();
  });

  it("not there: says where it looked (another worktree?) and opens nothing", async () => {
    const root = body();
    fsDirResult.fn = () => Promise.reject(new Error("path_not_found: no such file"));
    calls.open.length = 0;
    const rows = pathEntriesAt({ target: root.querySelector("#c"), clientX: 0, clientY: 0 }, root, place) as Row[];
    await rows[0]!.onSelect();
    await settle();
    expect(calls.open).toEqual([]);
    expect(calls.notify.at(-1)![0]).toContain("pathMenu.missingInWorkdir");
    expect(calls.notify.at(-1)![0]).toContain("Remote");
    await rows[3]!.onSelect();
    await settle();
    expect(calls.copied.at(-1)).toBe("/srv/repo/.claude/previews/x");
    fsDirResult.fn = () => Promise.resolve({});
    root.remove();
  });

  it("a relative path in a document with no base gets no rows", () => {
    const root = body();
    expect(pathEntriesAt({ target: root.querySelector("#c"), clientX: 0, clientY: 0 }, root, { ...place, relative: false })).toEqual([]);
    root.remove();
  });

  it("an artifact ID or cutex link is left to the reference rows, never read as a path", () => {
    const root = document.createElement("div");
    const id = "af-" + "0123456789abcdef".repeat(2);
    root.innerHTML = `<p><code id="x">artifacts/${id}</code> <code id="y">${id}</code> <code id="z">cutex:artifact/${id}@2</code></p>`;
    document.body.append(root);
    for (const sel of ["#y", "#z"]) expect(pathEntriesAt({ target: root.querySelector(sel), clientX: 0, clientY: 0 }, root, place), sel).toEqual([]);
    // Inside a path the ID is not a reference (lib/textRefs): one set of rows, the path's.
    expect(pathEntriesAt({ target: root.querySelector("#x"), clientX: 0, clientY: 0 }, root, place).filter((entry) => entry !== "separator")).toHaveLength(3);
    root.remove();
  });
});
