// @vitest-environment jsdom
// The revert panel's 项目记忆 block and the memory page's 版本记录 (cutex memory-revert-v1, owner 2026-12-16): nothing
// ticked at first and the block says it affects the whole project; a topic changed later stays unticked with who changed
// it; writes without enough evidence are listed apart with 单独处理; 永久忘记 runs only after the owner confirms in place (no centre dialog); an undo
// acts at once and offers 撤销.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryItem, MemoryPreview, MemoryVersion } from "../src/shared/memoryRevert";

const fx = vi.hoisted(() => ({
  openProject: vi.fn(), confirm: vi.fn(async () => false), offerUndo: vi.fn(), toast: vi.fn(),
  versions: [] as unknown[], action: vi.fn(async (..._a: unknown[]): Promise<unknown> => ({ ok: true, receipt: { status: "applied", items: [], indexUpdated: true, notificationsQueued: 1 } })),
  // Version lists per file (or the project's, key ""); a read may be held to land late.
  lists: new Map<string, unknown[]>(), detail: vi.fn(async (..._a: unknown[]): Promise<unknown> => ({ before: "a\n", after: "b\n" })),
}));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key) }), translate: (k: string) => k }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((pick: (s: unknown) => unknown) => pick({}), { getState: () => ({ hosts: { active: "local" } }) }),
  sidebarOf: () => ({ active: [{ cutexSessionId: "s-mika", displayName: "Mika" }] }),
  hostApi: () => ({
    projectMemoryVersions: async (_p: string, q: { file?: string; limit?: number } = {}) => ({ items: (fx.lists.get(q.file ?? "") ?? fx.versions).slice(0, q.limit ?? 50), nextCursor: null }),
    projectMemoryVersionAction: fx.action,
    projectMemoryVersion: fx.detail,
  }),
}));
vi.mock("../src/renderer/src/modules/projects/projectNav", () => ({ openProject: fx.openProject }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: fx.confirm }));
vi.mock("../src/renderer/src/lib/undoToast", () => ({ offerUndo: fx.offerUndo }));
vi.mock("../src/renderer/src/lib/shelves", () => ({ showShelfToast: fx.toast }));

const { RevertMemory } = await import("../src/renderer/src/modules/conversation/RevertMemory");
const { MemoryVersions } = await import("../src/renderer/src/components/projectMemory/MemoryVersions");
const { MemoryCompare } = await import("../src/renderer/src/components/MemoryCompare");
const { announceForgotten, clearMemoryActions, dismissMemoryAction, keepMemoryAction } = await import("../src/renderer/src/lib/memoryRevertModel");
const { MemoryActions } = await import("../src/renderer/src/components/projectMemory/MemoryActions");
// The version list with the page's 结果未确认的操作 beside it (as the memory page shows them).
const withPage = (props: Record<string, unknown>) => h("div", null, h(MemoryActions, { hostId: "local", projectId: "desktop" }), h(MemoryVersions, props as never));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
  for (const f of [fx.openProject, fx.confirm, fx.offerUndo, fx.toast, fx.action, fx.detail]) f.mockClear();
  fx.action.mockImplementation(async () => ({ ok: true, receipt: { status: "applied", items: [], indexUpdated: true, notificationsQueued: 1 } }));
  fx.detail.mockImplementation(async () => ({ before: "a\n", after: "b\n" }));
  fx.lists.clear();
});
afterEach(() => { act(() => root.unmount()); el.remove(); clearMemoryActions(); });

const later = { sessionId: "s-mika", threadId: "t", turnId: "u", callId: "c", runtime: "native" };
const item = (id: string, over: Partial<MemoryItem> = {}): MemoryItem => ({ id, file: `${id}.md`, operation: "update", turnIds: ["t1"], source: "verified", selectable: true, reason: null, laterAuthor: null, currentVersionId: "v2", firstVersionId: "v1", ...over });
const memory: MemoryPreview = {
  projectId: "desktop", memberCount: 6, planDigest: "d", coverage: "partial", nextCursor: null, rewindFilesBlockedReason: null,
  items: [item("slot"), item("relay", { selectable: false, reason: "later_write", laterAuthor: later }), item("decisions", { source: "candidate", selectable: false, reason: "missing_evidence" })],
};
// The panel's own checkbox row, as IncomingPanel passes it.
const Check = ({ checked, onChange, disabled, children }: { checked: boolean; onChange: () => void; disabled: string; children: unknown }) =>
  h("label", { "data-tip": disabled || undefined }, h("input", { type: "checkbox", checked, onChange, disabled: !!disabled, "aria-description": disabled || undefined }), children as never);

describe("revert panel · 项目记忆", () => {
  it("starts unticked, says it affects the whole project, keeps a later-changed topic off with who changed it", async () => {
    const onToggle = vi.fn();
    await act(async () => root.render(h(RevertMemory, { host: "local", memory, selected: new Set(), onToggle, blocked: "", Check: Check } as never)));
    expect(el.querySelector("[data-memory-wide]")?.textContent).toBe("memoryRevert.wide");
    expect(el.textContent).toContain('memoryRevert.intro {"n":6}');
    const boxes = [...el.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    expect(boxes.map((b) => [b.checked, b.disabled])).toEqual([[false, false], [false, true]]);
    expect(boxes[1]!.getAttribute("aria-description")).toBe('memoryRevert.reason.later_write_by {"name":"Mika"}');
    act(() => boxes[0]!.click());
    expect(onToggle).toHaveBeenCalledWith("slot");
  });

  it("lists writes without enough evidence apart, with 查看 and 单独处理 (no checkbox)", async () => {
    await act(async () => root.render(h(RevertMemory, { host: "local", memory, selected: new Set(), onToggle: () => {}, blocked: "", Check: Check } as never)));
    const group = el.querySelector("[data-memory-candidates]")!;
    expect(group.querySelectorAll("input").length).toBe(0);
    // 项目 › 记忆, that memory (another module's page: through the page service).
    const { services } = await import("../src/renderer/src/modules/app");
    const openPage = vi.spyOn(services.ui, "openPage").mockImplementation(() => {});
    act(() => group.querySelector<HTMLButtonElement>("[data-memory-handle]")!.click());
    expect(openPage).toHaveBeenCalledWith("projects.page", { project: "desktop", tab: "memory", focus: "decisions.md" });
    openPage.mockRestore();
  });
});

describe("revert panel · what it claims", () => {
  it("says the turns changed memory only for verified items; candidates 'may have', with their reason shown", async () => {
    const only = { ...memory, items: [item("decisions", { source: "candidate", selectable: false, reason: "missing_evidence" })] };
    await act(async () => root.render(h(RevertMemory, { host: "local", memory: only, selected: new Set(), onToggle: () => {}, blocked: "", Check: Check } as never)));
    expect(el.querySelector("[data-memory-intro]")?.getAttribute("data-memory-intro")).toBe("likely");
    expect(el.textContent).not.toContain("memoryRevert.intro ");
    expect(el.querySelector('[data-memory-item-reason="missing_evidence"]')?.textContent).toBe("memoryRevert.reason.missing_evidence");
  });
});

describe("memory page · 版本记录", () => {
  const version = (over: Partial<MemoryVersion> = {}): MemoryVersion => ({ versionId: "v2", file: "a.md", createdAt: "2026-12-16T05:00:00Z", operation: "update", source: "verified", author: later, current: true, canUndo: true, canForget: true, reason: null, redacted: false, ...over });

  it("永久忘记 asks in place (no centre dialog); 取消 sends nothing; 确认忘记 sends once (no 撤销 offered)", async () => {
    fx.versions = [version()];
    await act(async () => root.render(h(MemoryVersions, { hostId: "local", projectId: "desktop", file: "a.md" })));
    expect(el.querySelector("[data-memory-version-source]")?.textContent).toBe('memoryRevert.source.verified {"name":"Mika"}');
    const q = (sel: string) => el.querySelector<HTMLButtonElement>(sel);
    act(() => q("[data-memory-version-forget]")!.click());
    expect(q("[data-memory-version-forget]")).toBeNull();
    expect(q("[data-memory-version-forget-confirm]")?.textContent).toBe("memoryRevert.forgetOk");
    const note = el.querySelector("[data-memory-version-forget-note]")!;
    expect(note.textContent).toContain("memoryRevert.forgetConfirm");
    expect(q("[data-memory-version-forget-confirm]")!.getAttribute("aria-describedby")).toBe(note.id);
    // 取消 has the focus (Enter alone never forgets); 取消 and Esc back out without sending.
    expect(document.activeElement).toBe(q("[data-memory-version-forget-keep]"));
    act(() => q("[data-memory-version-forget-keep]")!.click());
    expect(el.querySelector("[data-memory-version-forget-note]")).toBeNull();
    act(() => q("[data-memory-version-forget]")!.click());
    act(() => q("[data-memory-version-forget-keep]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(q("[data-memory-version-forget-confirm]")).toBeNull();
    expect(fx.action).not.toHaveBeenCalled();
    act(() => q("[data-memory-version-forget]")!.click());
    await act(async () => q("[data-memory-version-forget-confirm]")!.click());
    expect(fx.action).toHaveBeenCalledTimes(1);
    expect(fx.action).toHaveBeenCalledWith("desktop", "v2", "forget", expect.any(String));
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(fx.offerUndo).not.toHaveBeenCalled();
    expect(fx.toast).toHaveBeenCalledTimes(1);
  });

  it("撤销这次改动 acts at once and offers 撤销; an older version has no undo", async () => {
    fx.versions = [version(), version({ versionId: "v1", current: false, canUndo: false, operation: "baseline", source: "baseline", author: null })];
    // cutex records the undo's restore right after v2.
    fx.action.mockImplementation(async () => {
      fx.versions = [version({ versionId: "r1", operation: "restore", source: "restore", author: null }), version({ current: false, canUndo: false }), ...fx.versions.slice(1)];
      return { ok: true, receipt: { status: "applied", items: [{ id: "v2", file: "a.md", status: "applied", reason: null }], indexUpdated: true, notificationsQueued: 1 } };
    });
    await act(async () => root.render(h(MemoryVersions, { hostId: "local", projectId: "desktop", file: "a.md" })));
    expect(el.querySelectorAll("[data-memory-version-undo]").length).toBe(1);
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-version-undo]")!.click());
    expect(fx.confirm).not.toHaveBeenCalled();
    expect(fx.action).toHaveBeenCalledWith("desktop", "v2", "undo", expect.any(String));
    expect(fx.offerUndo).toHaveBeenCalledTimes(1);
    // The toast's 撤销 undoes exactly r1 (the restore this undo made), not whatever is newest by then.
    fx.versions = [version({ versionId: "x9", operation: "restore", source: "restore", author: null }), ...fx.versions];
    fx.action.mockResolvedValueOnce({ ok: false, code: "memory_conflict", message: "not the head" });
    const undo = fx.offerUndo.mock.calls[0]![1] as () => Promise<void>;
    await expect(undo()).rejects.toThrow("memoryRevert.undoStale");
    expect(fx.action).toHaveBeenLastCalledWith("desktop", "r1", "undo", expect.any(String));
  });

  // Review 53e456a72 #1: cutex answers 200 for every receipt; the receipt's status is what happened.
  const receipt = (status: string, item: string, over: Record<string, unknown> = {}) => ({ ok: true, receipt: { status, items: [{ id: "v2", file: "a.md", status: item, reason: over.reason ?? null }], indexUpdated: over.indexUpdated ?? true, notificationsQueued: over.notificationsQueued ?? 0 } });
  const forget = async () => {
    act(() => el.querySelector<HTMLButtonElement>("[data-memory-version-forget]")!.click());
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-version-forget-confirm]")!.click());
  };
  const note = () => el.querySelector("[data-memory-action-note]");

  it("a forget that failed (200, failed) is not shown as forgotten: the reason stays after the reread", async () => {
    fx.versions = [version()];
    fx.action.mockResolvedValueOnce(receipt("failed", "conflict", { reason: "memory_conflict" }));
    await act(async () => root.render(h(MemoryVersions, { hostId: "local", projectId: "desktop", file: "a.md" })));
    await forget();
    expect(fx.toast).not.toHaveBeenCalled();
    expect(note()?.getAttribute("data-memory-action-note")).toBe("error");
    expect(note()?.textContent).toContain("memoryRevert.outcome.failed");
    expect(note()?.textContent).toContain("memoryRevert.error.memory_conflict");
    expect(el.querySelector("[data-memory-action-retry]")).toBeNull();
  });

  it("an undo still pending offers no 撤销; it waits on the page, where 重试 sends the same actionId", async () => {
    fx.versions = [version()];
    fx.action.mockResolvedValueOnce(receipt("pending", "pending", { reason: "memory_restore_pending" }));
    await act(async () => root.render(withPage({ hostId: "local", projectId: "desktop", file: "a.md" })));
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-version-undo]")!.click());
    expect(fx.offerUndo).not.toHaveBeenCalled();
    expect(fx.toast).toHaveBeenCalledWith("memoryRevert.unsettled.listToast");
    expect(note()?.getAttribute("data-memory-action-note")).toBe("warn");
    expect(el.querySelector("[data-memory-action]")?.textContent).toContain("memoryRevert.outcome.pending");
    const first = fx.action.mock.calls[0]![3];
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-action-retry]")!.click());
    expect(fx.action).toHaveBeenLastCalledWith("desktop", "v2", "undo", first);
  });

  it("a forget written but not indexed (partial) says so; corrections are not promised when none were queued", async () => {
    fx.versions = [version()];
    fx.action.mockResolvedValueOnce(receipt("partial", "applied", { indexUpdated: false }));
    await act(async () => root.render(h(MemoryVersions, { hostId: "local", projectId: "desktop", file: "a.md" })));
    await forget();
    expect(note()?.getAttribute("data-memory-action-note")).toBe("warn");
    expect(note()?.textContent).toContain("memoryRevert.partialIndex");
    expect(note()?.textContent).not.toContain("memoryRevert.notify.queued");
    expect(fx.toast).toHaveBeenCalledTimes(1);
  });

  it("a refusal (ok:false memory_conflict) stays visible after the list rereads", async () => {
    fx.versions = [version()];
    fx.action.mockResolvedValueOnce({ ok: false, code: "memory_conflict", message: "later write" });
    await act(async () => root.render(h(MemoryVersions, { hostId: "local", projectId: "desktop", file: "a.md" })));
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-version-undo]")!.click());
    await act(async () => { await Promise.resolve(); });
    expect(note()?.textContent).toContain("memoryRevert.error.memory_conflict");
    expect(el.querySelector("[data-memory-versions-error]")).toBeNull();
  });

  it("no answer (transport failure): it may have run; 重试 checks with the same actionId", async () => {
    fx.versions = [version()];
    fx.action.mockRejectedValueOnce(new Error("socket hang up"));
    await act(async () => root.render(withPage({ hostId: "local", projectId: "desktop", file: "a.md" })));
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-version-undo]")!.click());
    const kept = el.querySelector("[data-memory-action]")!;
    expect(kept.textContent).toContain("memoryRevert.outcome.lost");
    expect(kept.textContent).toContain("socket hang up");
    const first = fx.action.mock.calls[0]![3];
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-action-retry]")!.click());
    expect(fx.action).toHaveBeenLastCalledWith("desktop", "v2", "undo", first);
  });

  it("撤销这次改动 says why it is off (a write in flight), not 'latest change only'", async () => {
    fx.versions = [version({ canUndo: false, reason: "in_flight", canForget: false })];
    await act(async () => root.render(h(MemoryVersions, { hostId: "local", projectId: "desktop", file: "a.md" })));
    expect(el.querySelector("[data-memory-version-undo]")!.getAttribute("aria-description")).toBe("memoryRevert.undoWhy.in_flight");
  });

  // Review 53e456a72 #3: the project's 改动记录 kept showing a forgotten memory's text.
  it("a forget in one list clears the other list's open comparison, and a read still on its way is dropped", async () => {
    fx.lists.set("a.md", [version()]);
    fx.lists.set("", [version()]);
    await act(async () => root.render(h("div", null,
      h("div", { id: "project" }, h(MemoryVersions, { hostId: "local", projectId: "desktop" })),
      h("div", { id: "single" }, h(MemoryVersions, { hostId: "local", projectId: "desktop", file: "a.md" })))));
    const project = el.querySelector("#project")!;
    const single = el.querySelector("#single")!;
    // The project list's comparison is open; a second read of it is held back.
    await act(async () => project.querySelector<HTMLButtonElement>("[data-memory-version-view]")!.click());
    expect(project.querySelector(".text-xs")).toBeTruthy();
    let land!: (v: unknown) => void;
    fx.detail.mockImplementationOnce(() => new Promise((r) => { land = r; }));
    act(() => project.querySelector<HTMLButtonElement>("[data-memory-version-view]")!.click());
    await act(async () => project.querySelector<HTMLButtonElement>("[data-memory-version-view]")!.click());
    // Forgotten from the single list: cutex now lists the versions redacted.
    fx.action.mockImplementationOnce(async () => {
      const gone = [version({ versionId: "f1", operation: "forget", source: "forget", canUndo: false, canForget: false, redacted: true, author: null }), version({ current: false, canUndo: false, canForget: false, redacted: true })];
      fx.lists.set("a.md", gone); fx.lists.set("", gone);
      return receipt("applied", "applied");
    });
    act(() => single.querySelector<HTMLButtonElement>("[data-memory-version-forget]")!.click());
    await act(async () => single.querySelector<HTMLButtonElement>("[data-memory-version-forget-confirm]")!.click());
    await act(async () => land({ before: "secret\n", after: "secret 2\n" }));
    expect(el.textContent).not.toContain("secret");
    expect(project.querySelector("[data-memory-version-view]")).toBeNull();
    expect([...project.querySelectorAll("[data-memory-version]")].every((li) => li.textContent!.includes("memoryRevert.redacted"))).toBe(true);
  });

  it("a comparison elsewhere (the revert panel's) drops its text on a forget, and a late read never brings it back", async () => {
    let land!: (v: unknown) => void;
    fx.detail.mockImplementationOnce(() => new Promise((r) => { land = r; }));
    await act(async () => root.render(h(MemoryCompare, { hostId: "local", projectId: "desktop", file: "a.md", from: { versionId: "v2", side: "before" }, to: { versionId: "v2", side: "after" } })));
    act(() => announceForgotten({ hostId: "other-host", projectId: "desktop", file: "a.md" }));
    act(() => announceForgotten({ hostId: "local", projectId: "desktop", file: "b.md" }));
    expect(el.querySelector("[data-memory-compare-forgotten]")).toBeNull();
    act(() => announceForgotten({ hostId: "local", projectId: "desktop", file: "a.md" }));
    await act(async () => land({ before: "secret\n", after: "secret 2\n" }));
    expect(el.querySelector("[data-memory-compare-forgotten]")?.textContent).toBe("memoryRevert.forgottenHere");
    expect(el.textContent).not.toContain("secret");
  });

  it("a comparison while a forget is not settled: hidden (not 已永久忘记), and it reads again if the forget did not happen", async () => {
    await act(async () => root.render(h(MemoryCompare, { hostId: "local", projectId: "desktop", file: "a.md", from: { versionId: "v2", side: "before" }, to: { versionId: "v2", side: "after" } })));
    expect(el.textContent).toContain("+b");
    const reads = fx.detail.mock.calls.length;
    const lost = { hostId: "local", projectId: "desktop", file: "a.md", versionId: "v2", action: "forget" as const, actionId: "act-c" };
    act(() => keepMemoryAction(lost, "unsettled", "no answer"));
    expect(el.querySelector("[data-memory-compare-hidden]")?.textContent).toBe("memoryRevert.hiddenPending");
    expect(el.querySelector("[data-memory-compare-forgotten]")).toBeNull();
    expect(el.textContent).not.toContain("+b");
    await act(async () => dismissMemoryAction("act-c"));
    expect(fx.detail.mock.calls.length).toBe(reads + 1);
    expect(el.textContent).toContain("+b");
  });

  it("with memory-created-version-v1, 撤销 binds the reported createdVersionId and nothing else", async () => {
    fx.versions = [version()];
    const applied = (created?: string) => ({ ok: true, receipt: { status: "applied", items: [{ id: "v2", file: "a.md", status: "applied", reason: null, ...(created ? { createdVersionId: created } : {}) }], indexUpdated: true, notificationsQueued: 0 } });
    fx.action.mockResolvedValueOnce(applied("r-created"));
    await act(async () => root.render(h(MemoryVersions, { hostId: "local", projectId: "desktop", file: "a.md", createdVersions: true })));
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-version-undo]")!.click());
    expect(fx.offerUndo).toHaveBeenCalledTimes(1);
    fx.action.mockResolvedValueOnce(applied());
    await act(async () => { await (fx.offerUndo.mock.calls[0]![1] as () => Promise<void>)(); });
    expect(fx.action).toHaveBeenLastCalledWith("desktop", "r-created", "undo", expect.any(String));
    // None reported: the change recorded no version, so no 撤销 (an adjacent restore is not inferred).
    fx.offerUndo.mockClear();
    fx.versions = [version({ versionId: "r9", operation: "restore", source: "restore", author: null }), version({ current: false })];
    fx.action.mockResolvedValueOnce(applied());
    await act(async () => el.querySelector<HTMLButtonElement>("[data-memory-version-undo]")!.click());
    expect(fx.offerUndo).not.toHaveBeenCalled();
    expect(fx.toast.mock.calls.at(-1)![0]).toContain("memoryRevert.undoUnbound");
  });
});
