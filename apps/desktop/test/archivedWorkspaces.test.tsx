// @vitest-environment jsdom
// Archived project workspaces (cutex archived-workspace-stats, owner 2026-12-06): stats and git warnings for the owner to
// decide, never a 「可以删」 verdict or a delete action; fixed main routes; unknown codes shown with their code.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArchivedWorkspaceRow, ArchivedWorkspaceSnapshot } from "../src/shared/archivedWorkspaces";
import { scanRunning } from "../src/shared/archivedWorkspaces";
import { archivedWorkspacesApi } from "../src/main/archivedWorkspaces";

const { zhCN } = await import("../src/renderer/src/i18n/zh-CN");
const { en } = await import("../src/renderer/src/i18n/en");
const { zhHantCN } = await import("../src/renderer/src/i18n/zh-Hant-CN");
const words = (k: string, v: Record<string, unknown> = {}) => ((zhCN as Record<string, string>)[k] ?? k).replace(/\{(\w+)\}/g, (_, n: string) => String(v[n] ?? `{${n}}`));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: words, locale: "zh-CN" }) }));
const reveal = vi.fn(async () => {});
vi.mock("../src/renderer/src/bridge", async (original) => ({ ...(await original<object>()), apiFor: () => ({ revealPath: reveal }) }));

const lib = await import("../src/renderer/src/lib/archivedWorkspaces");
const { ArchivedWorkspaceRow: RowView } = await import("../src/renderer/src/components/ArchivedWorkspaceRow");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (over: Partial<ArchivedWorkspaceRow> = {}): ArchivedWorkspaceRow => ({
  projectId: "cutex-desktop-side", name: "cutex-waveline", workspaceRoot: "D:\\Apps\\deep\\folder\\cutex-waveline", archivedAt: "2026-11-01T00:00:00Z", state: "ready",
  insideCutexHome: false, overlappingStorageBuckets: [], lastScanOutcome: "complete", scan: null,
  summary: { finishedAt: "2026-12-05T00:00:00Z", outcome: "complete", total: { files: 1200, bytes: 3 * 1024 ** 3 }, lastModifiedAt: "2026-10-01T00:00:00Z", linkCount: 1, repositoryCount: 1, warnings: ["gitUncommitted", "gitUnpushed"] },
  ...over,
});
const state = (over: Partial<ReturnType<typeof lib.useArchivedWorkspaces>> = {}) => ({ rows: null, loading: false, error: null, details: {}, busy: {}, actionError: {}, ...over });

let cleanup: (() => void) | null = null;
afterEach(() => { cleanup?.(); cleanup = null; });
function render(node: ReturnType<typeof h>) {
  const box = document.createElement("div"); document.body.append(box);
  const root = createRoot(box);
  act(() => root.render(node));
  cleanup = () => { act(() => root.unmount()); box.remove(); };
  return box;
}

describe("archived project row lookups", () => {
  it("reads each project id once for 2,000 lines, even when no scan is active", () => {
    let reads = 0;
    const rows = Array.from({ length: 2000 }, (_, i) => ({
      ...row(), get projectId() { reads++; return String(i); },
    }));
    const index = lib.archivedWorkspaceIndex(rows);
    expect(index.scanning.size).toBe(0);
    const matches = rows.map((_, i) => lib.archivedWorkspaceIndex(rows).byProject.get(String(i)) === rows[i]);
    expect(matches.every(Boolean)).toBe(true);
    expect(reads).toBe(rows.length);
    expect(lib.archivedWorkspaceIndex(rows)).toBe(index);
  });

  it("isolates hosts and replacement snapshots, preserving first match and scans on later duplicates", () => {
    const first = row();
    const scanning = row({ state: "scanning" });
    const previous = lib.archivedWorkspaceIndex([first, scanning]);
    expect(previous.byProject.get(first.projectId)).toBe(first);
    expect(previous.scanning.has(first.projectId)).toBe(true);
    const other = row({ name: "another host" });
    const fresh = lib.archivedWorkspaceIndex([other]);
    expect(fresh.byProject.get(first.projectId)).toBe(other);
    expect(fresh.scanning.size).toBe(0);
    expect(previous.byProject.get(first.projectId)).toBe(first);
    expect(fresh.byProject.get("missing")).toBeUndefined();
    expect(lib.archivedWorkspaceIndex(null).byProject.size).toBe(0);
    expect(lib.archivedWorkspaceIndex([]).scanning.size).toBe(0);
  });
});

describe("main: fixed routes, checked input", () => {
  const calls: unknown[][] = [];
  const api = archivedWorkspacesApi({ request: (async (...args: unknown[]) => { calls.push(args); return {}; }) as never });
  it("sends the four routes with the project ID encoded", async () => {
    await api.archivedWorkspaces({ limit: 200, after: "p-1" });
    await api.archivedWorkspace("a b");
    await api.archivedWorkspaceScan("proto");
    await api.archivedWorkspaceCancelScan("proto", "0b8f6f3e-9a77-4e3c-9c3a-1f2e3d4c5b6a");
    expect(calls.map((c) => [c[0], c[1]])).toEqual([
      ["GET", "/v2/storage/archived-workspaces"],
      ["GET", "/v2/storage/archived-workspaces/a%20b"],
      ["POST", "/v2/storage/archived-workspaces/proto/scan"],
      ["DELETE", "/v2/storage/archived-workspaces/proto/scan/0b8f6f3e-9a77-4e3c-9c3a-1f2e3d4c5b6a"],
    ]);
    expect(calls[0]![2]).toEqual({ query: { limit: "200", after: "p-1" } });
  });
  it.each([["../x"], [".."], ["a/b"], ["a\\b"], [""]])("refuses project ID %j", (id) => {
    expect(() => api.archivedWorkspace(id)).toThrow();
  });
  it("refuses a bad scan ID and an out-of-range limit", () => {
    expect(() => api.archivedWorkspaceCancelScan("proto", "not-a-uuid")).toThrow();
    expect(() => api.archivedWorkspaces({ limit: 0 })).toThrow();
    expect(() => api.archivedWorkspaces({ limit: 201 })).toThrow();
  });
});

describe("words: known ones, else the code", () => {
  const t = words as never;
  it.each([
    ["gitUncommitted", "git 有未提交改动"], ["gitUnpushed", "有未推送提交"], ["gitStash", "有 stash"], ["gitExternalWorktree", "有外部 worktree"], ["gitLfsPointersMissing", "其他提示（gitLfsPointersMissing）"],
  ])("warning %s → %s", (code, text) => expect(lib.warningWords(t, code)).toBe(text));
  it("outcomes: complete says nothing; root failures with their reason; unknown ones with their code", () => {
    expect(lib.outcomeWords(t, "complete")).toBeNull();
    expect(lib.outcomeWords(t, "unavailableRoot")).toBe("暂时无法读取文件夹");
    expect(lib.outcomeWords(t, "frozen")).toBe("其他结果（frozen）");
    expect(lib.outcomeWords(t, "missingRoot", "notFound")).toBe("文件夹已不存在：找不到文件夹");
    expect(lib.outcomeWords(t, "unavailableRoot", "permissionDenied")).toBe("暂时无法读取文件夹：没有读取权限");
    expect(lib.outcomeWords(t, "unavailableRoot", "quotaExceeded")).toBe("暂时无法读取文件夹：其他原因（quotaExceeded）");
  });
  it.each([["parentLink", "上级目录是链接，不跟随"], ["rootLink", "项目根本身是链接，不跟随"], ["notDirectory", "不是文件夹"], ["invalidPath", "路径无效"], ["ioError", "读取出错"]])("reason %s → %s", (code, text) => {
    expect(lib.reasonWords(t, code)).toBe(text);
  });
  it("scan status: the four, an unknown one with its code; notScanned", () => {
    expect(["queued", "running", "cancelling", "publishing"].map((x) => lib.scanStatusWords(t, x))).toEqual(["排队中", "扫描中", "正在取消", "写入结果"]);
    expect(lib.scanStatusWords(t, "paused")).toBe("其他扫描状态（paused）");
    expect(lib.stateWords(t, "notScanned")).toBe("未扫描");
  });
  it("states and phases", () => {
    expect(lib.stateWords(t, "ready")).toBeNull();
    expect(lib.stateWords(t, "quarantined")).toBe("其他状态（quarantined）");
    expect(lib.phaseWords(t, "walking")).toBe("遍历文件");
    expect(lib.phaseWords(t, "hashing")).toBe("其他阶段（hashing）");
  });
  it("owner and capability only", () => {
    expect(lib.archivedWorkspacesEnabled(true, true, true)).toBe(true);
    expect(lib.archivedWorkspacesEnabled(true, true, false)).toBe(false);
    expect(lib.archivedWorkspacesEnabled(false, true, true)).toBe(false);
    expect(lib.archivedWorkspacesEnabled(true, false, true)).toBe(false);
  });
});

describe("the row", () => {
  it("shows the stats and warnings, the ID on hover, the path; offers no delete", () => {
    const box = render(h(RowView, { hostId: "local", row: row(), state: state(), owner: true }));
    expect(box.textContent).toContain("cutex-waveline");
    expect(box.querySelector('[data-tip="项目 ID：cutex-desktop-side"]')).toBeTruthy();
    expect(box.querySelector("[data-middle-path]")?.getAttribute("title")).toBe("D:\\Apps\\deep\\folder\\cutex-waveline");
    expect(box.querySelector("[data-archived-size]")?.textContent).toBe("3 GiB");
    expect([...box.querySelectorAll("[data-archived-warning]")].map((e) => e.textContent)).toEqual(["git 有未提交改动", "有未推送提交"]);
    expect(box.textContent).not.toMatch(/可以删|删除/);
    expect([...box.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("删除");
    expect(box.querySelector("[data-archived-rescan]")?.textContent).toBe("重新扫描");
  });
  it("在文件管理器中打开 on the local host only (the bridge reveals; nothing opens or runs)", () => {
    const local = render(h(RowView, { hostId: "local", row: row(), state: state(), owner: true }));
    const btn = local.querySelector('[aria-label="在文件管理器中打开"]') as HTMLButtonElement;
    act(() => btn.click());
    expect(reveal).toHaveBeenCalledWith("D:\\Apps\\deep\\folder\\cutex-waveline");
    cleanup!(); cleanup = null;
    const remote = render(h(RowView, { hostId: "remote", row: row(), state: state(), owner: true }));
    expect(remote.querySelector('[aria-label="在文件管理器中打开"]')).toBeNull();
  });
  const job = (over: Record<string, unknown> = {}) => ({ id: "0b8f6f3e-9a77-4e3c-9c3a-1f2e3d4c5b6a", cancelRequested: false, status: "running", lastProgressAt: new Date().toISOString(), blocksWorkspaceDeletion: true, progress: { phase: "walking", entries: 128400, bytes: 23 * 1024 ** 3, repositoriesChecked: 3 }, ...over }) as never;
  it("scanning: shows progress and a cancel option while deletion is blocked", () => {
    const r = row({ state: "scanning", summary: null, scan: job() });
    expect(scanRunning(r)).toBe(true);
    const box = render(h(RowView, { hostId: "local", row: r, state: state(), owner: true }));
    expect(box.querySelector("[data-archived-no-delete]")?.textContent).toBe("正在扫描。请先取消扫描，再删除工作区。");
    expect(box.querySelector("[data-archived-scan-phase]")?.textContent).toBe("扫描中 · 遍历文件 · 已看 128,400 项 · 23 GiB · 3 个仓库");
    expect(box.querySelector("[data-archived-cancel]")?.textContent).toBe("取消扫描");
    expect(box.querySelector("[data-archived-rescan]")).toBeNull();
    expect(box.querySelector("[data-archived-stalled]")).toBeNull();
  });
  it("omits the cancellation hint when the scan permits deletion", () => {
    const box = render(h(RowView, { hostId: "local", row: row({ state: "scanning", scan: job({ blocksWorkspaceDeletion: false }) }), state: state(), owner: true }));
    expect(box.querySelector("[data-archived-no-delete]")).toBeNull();
  });
  it("shows time since last progress when the scan is stalled", () => {
    const box = render(h(RowView, { hostId: "local", row: row({ state: "scanning", scan: job({ lastProgressAt: new Date(Date.now() - 95_000).toISOString() }) }), state: state(), owner: true }));
    expect(box.querySelector("[data-archived-stalled]")?.textContent).toMatch(/^扫描已 9\d 秒没有进展$/);
  });
  it("cancelling: the button says so and is off; publishing: no cancel", () => {
    let box = render(h(RowView, { hostId: "local", row: row({ state: "scanning", scan: job({ status: "cancelling", cancelRequested: true }) }), state: state(), owner: true }));
    const b = box.querySelector("[data-archived-cancel]") as HTMLButtonElement;
    expect(b.textContent).toBe("正在取消…");
    expect(b.disabled).toBe(true);
    cleanup!(); cleanup = null;
    box = render(h(RowView, { hostId: "local", row: row({ state: "scanning", scan: job({ status: "publishing" }) }), state: state(), owner: true }));
    expect(box.querySelector("[data-archived-cancel]")).toBeNull();
  });
  it("notScanned: 「未扫描」 and an owner 扫描 button", () => {
    const box = render(h(RowView, { hostId: "local", row: row({ state: "notScanned", summary: null, lastScanOutcome: null }), state: state(), owner: true }));
    expect(box.querySelector("[data-archived-state]")?.textContent).toBe("未扫描");
    expect(box.querySelector("[data-archived-rescan]")?.textContent).toBe("扫描");
  });
  it("not the owner: no scan or cancel buttons", () => {
    const box = render(h(RowView, { hostId: "local", row: row(), state: state(), owner: false }));
    expect(box.querySelector("[data-archived-rescan]")).toBeNull();
  });
  it("unavailableRoot and an unknown state read in words, the unknown one with its code", () => {
    const box = render(h(RowView, { hostId: "local", row: row({ state: "quarantined", summary: { ...row().summary!, outcome: "unavailableRoot", warnings: [] }, lastScanOutcome: "unavailableRoot" }), state: state(), owner: true }));
    expect(box.querySelector("[data-archived-state]")?.textContent).toBe("其他状态（quarantined）");
    expect(box.querySelector("[data-archived-outcome]")?.textContent).toBe("暂时无法读取文件夹");
    // No folder to count: 「—」, not 「0 B · 0 个文件」.
    expect(box.querySelector("[data-archived-size]")?.textContent).toBe("—");
    expect(box.textContent).not.toContain("个文件");
  });
  it("the breakdown and, on expand, links (unreadable target named) and repositories", () => {
    const snapshot: ArchivedWorkspaceSnapshot = {
      startedAt: "x", finishedAt: "x", outcome: "complete", limits: [], statErrors: 0, entriesVisited: 10, total: { files: 10, bytes: 4096 },
      breakdown: { git: { files: 1, bytes: 1024 }, dependencies: { files: 2, bytes: 1024 }, buildCaches: { files: 3, bytes: 1024 }, other: { files: 4, bytes: 1024 } },
      lastModifiedAt: null, linkCount: 2, links: [{ path: "D:\\a\\link", target: "E:\\x" }, { path: "D:\\a\\dead", target: null }],
      repositories: [{ path: "D:\\a", uncommittedChanges: 3, untrackedCount: null, unpushedCommits: 1, branchesWithoutUpstream: [], stashCount: 0, externalWorktrees: [], incomplete: false, bare: false }], warnings: [],
    };
    const box = render(h(RowView, { hostId: "local", row: row(), state: state({ details: { "cutex-desktop-side": { snapshot, loading: false, error: null } } }), owner: true }));
    expect(box.querySelector("[data-archived-breakdown]")?.textContent).toMatch(/git 1 KiB.*依赖 1 KiB.*构建缓存 1 KiB.*其他 1 KiB/);
    act(() => (box.querySelector("[data-archived-expand]") as HTMLButtonElement).click());
    expect(box.querySelector("[data-archived-links]")?.textContent).toContain("目标读不到");
    expect(box.querySelector('[data-archived-repo="D:\\\\a"]')?.textContent).toContain("未提交 3");
    expect(box.querySelector('[data-archived-repo="D:\\\\a"]')?.textContent).toContain("未跟踪 —");
  });
  it("compact: size, figures, warnings and the outcome in one line, no buttons", () => {
    const box = render(h(RowView, { hostId: "local", row: row(), state: state(), owner: true, compact: true }));
    expect(box.querySelector("[data-archived-line]")?.textContent).toContain("3 GiB");
    expect(box.querySelectorAll("[data-archived-warning]")).toHaveLength(2);
    expect(box.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("mock and words", () => {
  it("the mock has clean, dirty, unpushed, a huge tree mid-scan, unavailableRoot and an unknown state", async () => {
    const { mock } = await import("../src/renderer/src/modules/storage/mock");
    const api = (mock.api as (core: unknown) => import("../src/shared/archivedWorkspaces").ArchivedWorkspacesApi)({ legacy: false, emitHost: () => {}, projectRecords: () => ({ retired: [], active: [] }) });
    const { projects } = await api.archivedWorkspaces({ limit: 200 });
    const by = (id: string) => projects.find((p) => p.projectId === id)!;
    expect(by("atlas-old").summary?.warnings).toEqual([]);
    expect(by("proto").summary?.warnings).toContain("gitUncommitted");
    expect(by("kks-2025").summary?.warnings).toContain("gitUnpushed");
    expect(scanRunning(by("mono-big"))).toBe(true);
    expect(by("nas-share").summary?.outcome).toBe("unavailableRoot");
    expect(by("future-lab").state).toBe("quarantined");
    expect(by("old-notes").state).toBe("notScanned");
    expect(by("gone-proj").summary?.reason).toBe("notFound");
    expect(by("nas-share").summary?.reason).toBe("permissionDenied");
    expect(by("net-drive").scan?.blocksWorkspaceDeletion).toBe(true);
    expect(Date.now() - Date.parse(by("net-drive").scan!.lastProgressAt)).toBeGreaterThan(30_000);
  });
  it("every word exists in zh-CN, en and zh-Hant-CN; the (i) says the stats aren't in the totals", () => {
    const keys = Object.keys(zhCN).filter((k) => k.startsWith("archivedWs."));
    expect(keys.length).toBeGreaterThan(50);
    for (const k of keys) {
      expect((en as Record<string, string>)[k], k).toBeTruthy();
      expect((zhHantCN as Record<string, string>)[k], k).toBeTruthy();
    }
    expect((zhCN as Record<string, string>)["archivedWs.info"]).toContain("不计入");
  });
});
