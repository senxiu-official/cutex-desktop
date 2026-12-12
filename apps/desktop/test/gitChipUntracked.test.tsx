// @vitest-environment jsdom
// Owner 2026-12-03 (screenshot: 「main +27880480 −0」 for a repo with no tracked change and ~150k untracked files under
// agent-home/): the branch chip's +/− count tracked files only; untracked files are a compact file count of their own
// (exact numbers in the hover), and the 改动 card lists few untracked files, summarises many by folder (one level at
// a time, a page of files per level) so it never renders the whole list.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GitFileStatus, GitStatus } from "../src/shared/ipc";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "zh-CN" }),
}));
vi.mock("../src/renderer/src/lib/sideOpen", () => ({ openGitDiff: vi.fn(), openPath: vi.fn() }));
vi.mock("../src/renderer/src/modules/workspace/shared", () => ({ useFileMenu: () => () => () => {}, useCurrentField: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { diffTotals, gitChipTip, WorkspaceContext, NO_DIR_VERSIONS } = await import("../src/renderer/src/lib/workspaceView");
const { compactCount } = await import("../src/renderer/src/lib/compactCount");
const { GitChipCounts } = await import("../src/renderer/src/components/GitChipCounts");
const { ChangesBody } = await import("../src/renderer/src/modules/workspace/Changes");
const { untrackedLevel, FILE_PAGE } = await import("../src/renderer/src/modules/workspace/changeGroups");

const file = (path: string, status: GitFileStatus["status"], added: number | null, deleted: number | null = 0): GitFileStatus => ({ path, origPath: null, status, staged: false, added, deleted });
const status = (files: GitFileStatus[]): GitStatus => ({ isRepo: true, branch: "main", upstream: null, ahead: 0, behind: 0, head: null, files });
/** The owner's repo: no tracked change, `n` untracked files nearly all under agent-home/, each with lines counted. */
const manyUntracked = (n: number) => status([file("notes.md", "untracked", 40), ...Array.from({ length: n - 1 }, (_, i) => file(`agent-home/${["alice", "eva"][i % 2]}/run-${Math.floor(i / 500)}/cell-${i}.json`, "untracked", 189))]);

describe("branch chip counts", () => {
  it("+/− are tracked lines only; untracked files are counted as files", () => {
    const d = diffTotals(status([file("src/a.ts", "modified", 3, 1), file("src/b.ts", "added", 10), file("new.txt", "untracked", 27_880_480)]));
    expect(d).toEqual({ files: 3, added: 13, deleted: 1, tracked: 2, untracked: 1 });
    expect(diffTotals(manyUntracked(147_510))).toEqual({ files: 147_510, added: 0, deleted: 0, tracked: 0, untracked: 147_510 });
  });
  it("big numbers are compact (万 / K); small ones exact", () => {
    expect(compactCount(9_999, "zh-CN")).toBe("9,999");
    expect(compactCount(147_510, "zh-CN")).toBe("14.8万");
    expect(compactCount(147_510, "en")).toBe("147.5K");
    expect(compactCount(27_880_480, "en")).toBe("27.9M");
  });
  it("the chip reads 「+0 −0 · 14.8万 个未跟踪」; the hover has the exact numbers", () => {
    const d = diffTotals(manyUntracked(147_510));
    const node = document.createElement("div");
    const root = createRoot(node);
    act(() => root.render(h(GitChipCounts, { totals: d })));
    expect(node.querySelector("[data-branch-added]")!.textContent).toBe("+0");
    expect(node.querySelector("[data-branch-deleted]")!.textContent).toBe("−0");
    expect(node.querySelector("[data-branch-untracked]")!.textContent).toBe(`· workspace.untrackedCount {"n":"14.8万"}`);
    act(() => root.render(h(GitChipCounts, { totals: diffTotals(status([file("a.ts", "modified", 12_345, 2)])) })));
    expect(node.querySelector("[data-branch-added]")!.textContent).toBe("+1.2万");
    expect(node.querySelector("[data-branch-untracked]")).toBeNull();
    act(() => root.unmount());
    const t = (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
    expect(gitChipTip(d, t as never, "en").split("\n")).toEqual(["pane.changes", `workspace.chip.tracked {"added":"0","deleted":"0","files":"0"}`, `workspace.chip.untracked {"n":"147,510"}`]);
    expect(gitChipTip(diffTotals(status([])), t as never, "en")).toBe("pane.changes");
  });
});

describe("改动 card with many untracked files", () => {
  let node: HTMLDivElement;
  let root: Root;
  beforeEach(() => { node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
  afterEach(() => { act(() => root.unmount()); node.remove(); });
  const render = (git: GitStatus) => {
    const value = { hostId: "local", api: {} as never, scope: { kind: "session" as const, id: "eva" }, revision: 0, git, gitIssue: null, reloadGit: () => {}, dirs: NO_DIR_VERSIONS };
    const props = { instance: { id: "c1", state: null }, setState: () => {}, sessionId: "eva", hostId: "local", close: () => {} } as never;
    act(() => root.render(h(WorkspaceContext.Provider, { value }, h(ChangesBody, props))));
  };
  const click = (el: Element) => act(() => (el as HTMLElement).click());
  const rows = () => node.querySelectorAll("[data-change-file]").length;
  const dirs = () => [...node.querySelectorAll("[data-change-dir]")].map((d) => d.getAttribute("data-change-dir"));

  it("folds 147,510 untracked files into one group; open, it summarises by folder a level at a time", () => {
    render(manyUntracked(147_510));
    const group = node.querySelector("[data-change-untracked]")!;
    expect(group.getAttribute("data-change-untracked")).toBe("folders");
    expect(group.querySelector("button")!.getAttribute("aria-expanded")).toBe("false");
    expect(group.textContent).toContain("147,510");
    expect(rows()).toBe(0);
    click(group.querySelector("button")!);
    expect(dirs()).toEqual(["agent-home/"]);
    expect(rows()).toBe(1);
    expect(node.querySelector("[data-change-dir='agent-home/']")!.textContent).toContain(`{"n":"147,509"}`);
    click(node.querySelector("[data-change-dir='agent-home/']")!);
    expect(dirs()).toEqual(["agent-home/", "agent-home/alice/", "agent-home/eva/"]);
    click(node.querySelector("[data-change-dir='agent-home/alice/']")!);
    click(node.querySelector("[data-change-dir='agent-home/alice/run-0/']")!);
    // run-0 holds 250 of alice's files: a page, then 再显示.
    expect(rows()).toBe(1 + FILE_PAGE);
    click(node.querySelector("[data-change-more]")!);
    expect(rows()).toBe(1 + 250);
    expect(node.querySelectorAll("[data-change-file]").length).toBeLessThan(400);
  });
  it("tracked changes stay on top; a few untracked files are listed flat and open", () => {
    render(status([file("src/a.ts", "modified", 3, 1), file("docs/new.md", "untracked", 12), file("b.txt", "untracked", 2)]));
    expect(node.querySelector("[data-change-untracked]")!.getAttribute("data-change-untracked")).toBe("flat");
    expect([...node.querySelectorAll("[data-change-file]")].map((r) => r.getAttribute("data-change-file"))).toEqual(["src/a.ts", "docs/new.md", "b.txt"]);
    expect(dirs()).toEqual([]);
  });
  it("one level: folders by name with all their files, then this level's files", () => {
    const level = untrackedLevel([file("z/1", "untracked", 1), file("a/b/2", "untracked", 1), file("a/3", "untracked", 1), file("top", "untracked", 1)], "");
    expect(level.dirs.map((d) => [d.prefix, d.files.length])).toEqual([["a/", 2], ["z/", 1]]);
    expect(level.files.map((f) => f.path)).toEqual(["top"]);
    expect(untrackedLevel(level.dirs[0]!.files, "a/").dirs.map((d) => d.prefix)).toEqual(["a/b/"]);
  });
});
