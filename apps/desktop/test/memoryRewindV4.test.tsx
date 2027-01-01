// @vitest-environment jsdom
// Project memory revert, contract v4 (memory-study / Director 2026-12-16): Claude can rewind files and restore memory in
// one revert when cutex protects memory with a snapshot — files are turned off only by a non-null
// rewindFilesBlockedReason, which can come with no memory items at all. The revert's receipt says whether memory was
// protected, which files are still uncertain, that external / shell writes can't be guaranteed, and when files were
// skipped (history still reverted); the memory page lists pending rewinds with each file's snapshot on demand, and
// (memory-rewind-release-v1) a held one says whose, since when and why, with 解除保护 confirmed in place.
import { act, createElement as h, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryItem, MemoryPreview } from "../src/shared/memoryRevert";

const fx = vi.hoisted(() => ({
  review: null as unknown, intent: undefined as unknown, confirm: vi.fn(async () => {}), openProject: vi.fn(),
  versions: vi.fn(), version: vi.fn(), release: vi.fn(), features: new Set(["memory-revert-v1"]),
  say: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key),
}));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: fx.say, locale: "zh-CN" }), translate: fx.say }));
vi.mock("../src/renderer/src/lib/contextMenu", () => ({ confirmDialog: vi.fn() }));
vi.mock("../src/renderer/src/lib/agentPause", () => ({ noteAgentPause: vi.fn() }));
vi.mock("../src/renderer/src/lib/delegationStore", () => ({ refreshDelegation: vi.fn() }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Select: () => null, Loading: () => null, InfoTip: ({ children }: { children: unknown }) => h("span", { "data-info": "" }, children as never),
}));
vi.mock("../src/renderer/src/modules/conversation/IncomingBubble", () => ({ IncomingBubble: () => null }));
vi.mock("../src/renderer/src/modules/conversation/RevertMemory", () => ({
  MemoryReceiptNote: () => null,
  RevertMemory: ({ memory, onToggle }: { memory: MemoryPreview; onToggle(id: string): void }) =>
    h("div", { "data-memory-block": "" }, memory.items.map((i) => h("button", { key: i.id, "data-tick": i.id, onClick: () => onToggle(i.id) }, i.file))),
}));
vi.mock("../src/renderer/src/lib/projectOpen", () => ({ openProject: fx.openProject }));
vi.mock("../src/renderer/src/store", () => ({
  useApp: Object.assign((read: (s: object) => unknown) => read({}), { getState: () => ({ notify: vi.fn(), refreshHostSidebar: vi.fn(), confirmHistoryReview: fx.confirm }) }),
  sidebarOf: () => ({ active: [{ cutexSessionId: "a", displayName: "A" }] }),
  viewOf: () => undefined,
  featuresOf: () => fx.features,
  hostApi: () => ({ projectMemoryVersions: fx.versions, projectMemoryVersion: fx.version, projectMemoryRewindRelease: fx.release }),
}));
vi.mock("../src/renderer/src/lib/incomingReview", () => ({
  useIncoming: () => ({ enabled: true, busy: false, intent: fx.intent, page: { items: [], review: fx.review, permissions: { manage: true }, hold: { mode: "off", revision: "h" }, pendingCount: 0 } }),
  changeIncoming: (_h: string, _s: string, action: (api: object) => Promise<void>) => action({}),
  moreIncoming: vi.fn(), showHandledIncoming: vi.fn(),
}));

const { pendingRewindsOf, rewindMemoryReceipt } = await import("../src/shared/memoryRevert");
const { rewindMemoryNotice } = await import("../src/renderer/src/lib/memoryRevertText");
const { IncomingPanel } = await import("../src/renderer/src/modules/conversation/IncomingPanel");
const { PendingRewinds } = await import("../src/renderer/src/components/projectMemory/PendingRewinds");

const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}${JSON.stringify(vars)}` : key) as string;

describe("a Claude revert's memory receipt", () => {
  it("reads native.result.memoryProtection, a files skip and warnings (both places, strings or {code}); nothing else is null", () => {
    expect(rewindMemoryReceipt({ native: { result: { filesRewound: true } } })).toBeNull();
    expect(rewindMemoryReceipt(null)).toBeNull();
    expect(rewindMemoryReceipt({ native: { result: { memoryProtection: { actionId: "act-1", status: "protected", externalWritesGuaranteed: false } } } }))
      .toEqual({ protection: { actionId: "act-1", status: "protected", uncertain: [] }, filesSkipped: null, warnings: [] });
    expect(rewindMemoryReceipt({ warnings: ["memory_rewind_pending", { code: "memory_rewind_external_writes" }], native: { result: { memoryProtection: { actionId: "act-2", status: "pending", uncertain: ["a.md", "../x", "b.md"] }, warnings: ["memory_rewind_pending"] } } }))
      .toEqual({ protection: { actionId: "act-2", status: "pending", uncertain: ["a.md", "b.md"] }, filesSkipped: null, warnings: ["memory_rewind_pending", "memory_rewind_external_writes"] });
    expect(rewindMemoryReceipt({ native: { result: { rewindFilesBlockedReason: "memory_rewind_unavailable" } }, warnings: ["memory_rewind_unavailable"] }))
      .toEqual({ protection: null, filesSkipped: "memory_rewind_unavailable", warnings: ["memory_rewind_unavailable"] });
    // A malformed protection is ignored, not guessed.
    expect(rewindMemoryReceipt({ native: { result: { memoryProtection: { actionId: "x", status: "maybe" } } } })).toBeNull();
  });

  it("says what happened in one notice: protected (info), pending with the files to check, skipped files, raw unknown codes", () => {
    const protectedNotice = rewindMemoryNotice(t, { protection: { actionId: "a", status: "protected", uncertain: [] }, filesSkipped: null, warnings: ["memory_rewind_external_writes"] });
    expect(protectedNotice.tone).toBe("info");
    expect(protectedNotice.text).toBe("memoryRevert.rewind.protected memoryRevert.rewind.external");
    const pending = rewindMemoryNotice(t, { protection: { actionId: "a", status: "pending", uncertain: ["a.md", "b.md"] }, filesSkipped: null, warnings: ["memory_rewind_pending"] });
    expect(pending.tone).toBe("error");
    expect(pending.text).toContain('memoryRevert.rewind.pending{"files":"a.mdmemoryRevert.rewind.fileSepb.md"}');
    expect(pending.text).toContain("memoryRevert.rewind.external");
    const many = rewindMemoryNotice(t, { protection: { actionId: "a", status: "pending", uncertain: ["1", "2", "3", "4", "5", "6", "7"] }, filesSkipped: null, warnings: [] });
    expect(many.text).toContain("memoryRevert.rewind.moreFiles");
    expect(many.text).toContain('\\"n\\":7');
    const skipped = rewindMemoryNotice(t, { protection: null, filesSkipped: "memory_rewind_unavailable", warnings: ["memory_rewind_unavailable", "memory_rewind_new_thing"] });
    expect(skipped.tone).toBe("error");
    expect(skipped.text).toBe('memoryRevert.rewind.unavailable memoryRevert.rewind.warning{"code":"memory_rewind_new_thing"}');
    expect(rewindMemoryNotice(t, { protection: null, filesSkipped: "other_reason", warnings: [] }).text).toBe('memoryRevert.rewind.skipped{"code":"other_reason"}');
  });

  it("Chinese sentences run on without a space", () => {
    const zh = (key: string) => ({ "memoryRevert.rewind.protected": "已保护。", "memoryRevert.rewind.external": "无法保证。" } as Record<string, string>)[key] ?? key;
    expect(rewindMemoryNotice(zh as never, { protection: { actionId: "a", status: "protected", uncertain: [] }, filesSkipped: null, warnings: [] }).text).toBe("已保护。无法保证。");
  });
});

describe("pendingRewinds", () => {
  it("keeps well-formed entries only; a held one (no result) even without files, with its optional details", () => {
    expect(pendingRewindsOf(undefined)).toEqual([]);
    expect(pendingRewindsOf([
      { actionId: "act-1", files: [{ file: "a.md", snapshotVersionId: "v9" }, { file: "../b.md", snapshotVersionId: "v8" }, { file: "c.md", snapshotVersionId: ".." }], result: null },
      { actionId: "act-2", files: [], result: { status: "pending" } },
      { actionId: "", files: [{ file: "a.md", snapshotVersionId: "v1" }] },
      { actionId: "act-3", files: [{ file: "d.md", snapshotVersionId: "v3" }], result: { status: "pending" } },
      { actionId: "act-4", files: [], result: null, sessionId: "ses-1", startedAt: "2026-12-16T05:00:00Z", reason: "memory_rewind_busy", writerStopped: false },
      { actionId: "act-5", files: [], result: null, session: "ses-2", started: "nope", reason: "Bad Reason!", processExited: true },
    ])).toEqual([
      { actionId: "act-1", files: [{ file: "a.md", snapshotVersionId: "v9" }], result: null },
      { actionId: "act-3", files: [{ file: "d.md", snapshotVersionId: "v3" }], result: { status: "pending" } },
      { actionId: "act-4", files: [], result: null, sessionId: "ses-1", startedAt: "2026-12-16T05:00:00Z", reason: "memory_rewind_busy", writerStopped: false },
      { actionId: "act-5", files: [], result: null, sessionId: "ses-2", writerStopped: true },
    ]);
  });
});

let root: Root;
let el: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
});

const item = (over: Partial<MemoryItem> = {}): MemoryItem => ({ id: "mi-1", file: "a.md", operation: "update", turnIds: ["t2"], source: "verified", selectable: true, reason: null, laterAuthor: null, currentVersionId: "v2", firstVersionId: "v1", ...over });
const memory = (over: Partial<MemoryPreview> = {}): MemoryPreview => ({ projectId: "p", memberCount: 3, planDigest: "d1", coverage: "partial", items: [], nextCursor: null, rewindFilesBlockedReason: null, ...over });
function panel(m: MemoryPreview) {
  fx.intent = { id: "r1", rewindFiles: true };
  fx.review = { phase: "ready", revertReviewId: "r1", revision: "1", ownsPause: true, beforeTurnId: "t2",
    preview: { removedTurnIds: ["t2"], historicalInputs: [], outboundHistory: [], memory: m } };
  act(() => root.render(h(IncomingPanel, { hostId: "local", sessionId: "a", visible: true } as ComponentProps<typeof IncomingPanel>)));
}

describe("files and memory in one revert", () => {
  it("a non-null reason turns files off even with no memory items; only the conversation is reverted", async () => {
    panel(memory({ items: [], rewindFilesBlockedReason: "memory_rewind_overlap" }));
    expect(el.querySelector("[data-revert-files-blocked]")?.textContent).toContain("memoryRevert.filesBlocked");
    expect(el.querySelector("[data-confirm-revert]")?.textContent).toBe("memoryRevert.confirmNoFiles");
    await act(async () => el.querySelector<HTMLButtonElement>("[data-confirm-revert]")!.click());
    const sent = (fx.confirm.mock.calls[0] as unknown as [string, string, string, Record<string, unknown>])[3];
    expect(sent.rewindFiles).toBeUndefined();
    expect(sent.restoreMemoryIds).toBeUndefined();
  });

  it("with no reason, files and the ticked memory go in the same confirmation", async () => {
    panel(memory({ items: [item()] }));
    expect(el.querySelector("[data-revert-files-blocked]")).toBeNull();
    act(() => el.querySelector<HTMLButtonElement>('[data-tick="mi-1"]')!.click());
    await act(async () => el.querySelector<HTMLButtonElement>("[data-confirm-revert]")!.click());
    const sent = (fx.confirm.mock.calls[0] as unknown as [string, string, string, Record<string, unknown>])[3];
    expect(sent).toMatchObject({ rewindFiles: true, restoreMemoryIds: ["mi-1"], memoryPlanDigest: "d1" });
  });

  it("a host without memory-revert-v1: a stray memory block is ignored (no items, no reason, nothing sent)", async () => {
    fx.features = new Set();
    try {
      panel(memory({ items: [item()], rewindFilesBlockedReason: "memory_rewind_overlap" }));
      expect(el.querySelector("[data-memory-block]")).toBeNull();
      expect(el.querySelector("[data-revert-files-blocked]")).toBeNull();
      await act(async () => el.querySelector<HTMLButtonElement>("[data-confirm-revert]")!.click());
      const sent = (fx.confirm.mock.calls[0] as unknown as [string, string, string, Record<string, unknown>])[3];
      expect(sent.restoreMemoryIds).toBeUndefined();
      expect(sent.memoryPlanDigest).toBeUndefined();
    } finally {
      fx.features = new Set(["memory-revert-v1"]);
    }
  });
});

describe("项目 › 记忆 › 待处理的回退", () => {
  it("lists each file; 查看快照 reads the version's after on demand; 打开这条记忆 opens it; nothing pending shows nothing", async () => {
    fx.versions.mockResolvedValueOnce({ items: [], nextCursor: null, pendingRewinds: [
      { actionId: "act-1", files: [{ file: "a.md", snapshotVersionId: "v9" }, { file: "gone.md", snapshotVersionId: "v8" }], result: { status: "pending" } },
    ] });
    fx.version.mockImplementation(async (_p: string, id: string) => ({ version: {}, before: null, after: id === "v9" ? "snapshot text" : null }));
    await act(async () => root.render(h(PendingRewinds, { hostId: "local", projectId: "p", release: true })));
    expect(fx.versions).toHaveBeenCalledWith("p", { limit: 1 });
    expect(el.querySelector("[data-pending-rewinds]")?.getAttribute("data-pending-rewinds")).toBe("2");
    expect(el.querySelector("[data-pending-rewind-status]")?.textContent).toBe("memoryRevert.pending.toCheck");
    // Not held: nothing to release.
    expect(el.querySelector("[data-rewind-release]")).toBeNull();
    expect(fx.version).not.toHaveBeenCalled();
    const row = (file: string) => el.querySelector(`[data-pending-rewind-file="${file}"]`)!;
    await act(async () => row("a.md").querySelector<HTMLButtonElement>("[data-pending-rewind-view]")!.click());
    expect(fx.version).toHaveBeenCalledWith("p", "v9");
    expect(row("a.md").querySelector("[data-pending-rewind-text]")?.textContent).toBe("snapshot text");
    await act(async () => row("gone.md").querySelector<HTMLButtonElement>("[data-pending-rewind-view]")!.click());
    expect(row("gone.md").querySelector("[data-pending-rewind-absent]")).toBeTruthy();
    act(() => row("a.md").querySelector<HTMLButtonElement>("[data-pending-rewind-open]")!.click());
    expect(fx.openProject).toHaveBeenCalledWith("p", "memory", "local", "a.md");
    act(() => root.unmount());
    root = createRoot(el);
    fx.versions.mockResolvedValueOnce({ items: [], nextCursor: null });
    await act(async () => root.render(h(PendingRewinds, { hostId: "local", projectId: "p" })));
    expect(el.querySelector("[data-pending-rewinds]")).toBeNull();
  });

  const held = (over: Record<string, unknown> = {}) => ({ actionId: "act-h", files: [{ file: "a.md", snapshotVersionId: "v9" }], result: null, sessionId: "a", startedAt: new Date(Date.now() - 2 * 3600_000).toISOString(), writerStopped: true, ...over });
  const show = async (rewind: Record<string, unknown>, release = true) => {
    fx.versions.mockResolvedValue({ items: [], nextCursor: null, pendingRewinds: [rewind] });
    await act(async () => root.render(h(PendingRewinds, { hostId: "local", projectId: "p", release })));
  };
  const q = (sel: string) => el.querySelector<HTMLButtonElement>(sel);

  it("a held rewind says whose, since when and why (default reason; unknown codes raw)", async () => {
    await show(held());
    expect(el.querySelector("[data-pending-rewinds-held]")?.getAttribute("data-pending-rewinds-held")).toBe("1");
    expect(el.querySelector("[data-pending-rewind-agent]")?.textContent).toBe('memoryRevert.release.agent {"name":"A"}');
    expect(el.querySelector("[data-pending-rewind-since]")?.textContent).toContain('"elapsed":"2h00"');
    expect(el.querySelector("[data-pending-rewind-reason]")?.textContent).toBe("memoryRevert.release.why.memory_rewind_outcome_unknown");
    act(() => root.unmount());
    root = createRoot(el);
    await show(held({ sessionId: "ses-unknown", reason: "memory_rewind_sdk_lost" }));
    expect(el.querySelector("[data-pending-rewind-agent]")?.textContent).toBe('memoryRevert.release.agent {"name":"ses-unknown"}');
    expect(el.querySelector("[data-pending-rewind-reason]")?.textContent).toBe('memoryRevert.release.why.unknown {"code":"memory_rewind_sdk_lost"}');
  });

  it("解除保护 confirms in place (取消 focused, Esc backs out), then sends once and rereads", async () => {
    await show(held());
    fx.release.mockResolvedValueOnce({ ok: true, result: { status: "pending", actionId: "act-h", ownerConfirmedStopped: true, externalWritesGuaranteed: false } });
    act(() => q("[data-rewind-release]")!.click());
    expect(el.querySelector("[data-rewind-release-note]")?.textContent).toBe("memoryRevert.release.confirmNote");
    expect(q("[data-rewind-release-confirm]")!.getAttribute("aria-describedby")).toBe(el.querySelector("[data-rewind-release-note]")!.id);
    expect(document.activeElement).toBe(q("[data-rewind-release-keep]"));
    act(() => q("[data-rewind-release-keep]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(q("[data-rewind-release-confirm]")).toBeNull();
    expect(fx.release).not.toHaveBeenCalled();
    act(() => q("[data-rewind-release]")!.click());
    const reads = fx.versions.mock.calls.length;
    await act(async () => q("[data-rewind-release-confirm]")!.click());
    expect(fx.release).toHaveBeenCalledTimes(1);
    expect(fx.release).toHaveBeenCalledWith("p", "act-h", false);
    // This item, by name, and its snapshots to check; the project as a whole only from the reread.
    expect(el.querySelector("[data-rewind-released]")?.textContent).toBe('memoryRevert.release.done {"name":"memoryRevert.release.agent {\\"name\\":\\"A\\"}"} memoryRevert.release.checkSnapshots');
    expect(fx.versions.mock.calls.length).toBe(reads + 1);
  });

  // Review 53e456a72 #4: one release was reported as the whole project writable again.
  const released = (actionId: string, over: Record<string, unknown> = {}) => ({ ok: true, result: { status: "pending", actionId, ownerConfirmedStopped: true, externalWritesGuaranteed: false, writerVerified: true, ...over } });
  it("of two held, releasing one says only that one was released and that the other still holds writes", async () => {
    const one = held({ actionId: "act-1" });
    const two = held({ actionId: "act-2", sessionId: "ses-b" });
    fx.versions.mockResolvedValue({ items: [], nextCursor: null, pendingRewinds: [one, two] });
    await act(async () => root.render(h(PendingRewinds, { hostId: "local", projectId: "p", release: true })));
    fx.release.mockResolvedValueOnce(released("act-1"));
    // After the release cutex lists act-1 settled, act-2 still held.
    fx.versions.mockResolvedValue({ items: [], nextCursor: null, pendingRewinds: [{ ...one, result: { status: "pending" } }, two] });
    const row = (id: string) => el.querySelector(`[data-pending-rewind="${id}"]`)!;
    act(() => row("act-1").querySelector<HTMLButtonElement>("[data-rewind-release]")!.click());
    await act(async () => row("act-1").querySelector<HTMLButtonElement>("[data-rewind-release-confirm]")!.click());
    expect(el.querySelector("[data-rewind-released]")?.getAttribute("data-rewind-released-action")).toBe("act-1");
    expect(el.querySelector("[data-rewind-project-state]")?.getAttribute("data-rewind-project-state")).toBe("held");
    expect(el.querySelector("[data-rewind-project-state]")?.textContent).toBe('memoryRevert.release.stillHeld {"n":1}');
    expect(el.textContent).not.toContain("allClear");
    // The last one released: now the project is clear.
    fx.release.mockResolvedValueOnce(released("act-2"));
    fx.versions.mockResolvedValue({ items: [], nextCursor: null, pendingRewinds: [{ ...one, result: { status: "pending" } }, { ...two, result: { status: "pending" } }] });
    act(() => row("act-2").querySelector<HTMLButtonElement>("[data-rewind-release]")!.click());
    await act(async () => row("act-2").querySelector<HTMLButtonElement>("[data-rewind-release-confirm]")!.click());
    expect(el.querySelectorAll("[data-rewind-released]").length).toBe(2);
    expect(el.querySelector("[data-rewind-project-state]")?.getAttribute("data-rewind-project-state")).toBe("clear");
  });

  it("a failed reread keeps the last list, says the project state is unconfirmed and offers 重新读取", async () => {
    await show(held());
    fx.release.mockResolvedValueOnce(released("act-h"));
    fx.versions.mockRejectedValueOnce(new Error("offline"));
    act(() => q("[data-rewind-release]")!.click());
    await act(async () => q("[data-rewind-release-confirm]")!.click());
    expect(el.querySelector("[data-pending-rewind=\"act-h\"]")).toBeTruthy();
    expect(el.querySelector("[data-rewind-project-state]")?.getAttribute("data-rewind-project-state")).toBe("unknown");
    expect(el.textContent).toContain("memoryRevert.release.refreshFailed");
    expect(el.textContent).not.toContain("allClear");
    fx.versions.mockResolvedValue({ items: [], nextCursor: null, pendingRewinds: [held({ result: { status: "pending" } })] });
    await act(async () => q("[data-rewind-reread]")!.click());
    expect(el.querySelector("[data-rewind-project-state]")?.getAttribute("data-rewind-project-state")).toBe("clear");
  });

  it("a legacy call with no snapshots asks and reports without snapshots; a settled action's replay is reported the same way", async () => {
    await show(held({ files: [], reason: "memory_rewind_missing_executor", writerStopped: null }));
    act(() => q("[data-rewind-release]")!.click());
    expect(el.querySelector("[data-rewind-release-note]")?.textContent).toBe("memoryRevert.release.confirmNoteNoFiles");
    act(() => el.querySelector<HTMLInputElement>("[data-rewind-release-ack] input")!.click());
    fx.release.mockResolvedValueOnce(released("act-h", { writerVerified: false }));
    fx.versions.mockResolvedValue({ items: [], nextCursor: null, pendingRewinds: [] });
    await act(async () => q("[data-rewind-release-confirm]")!.click());
    const notice = el.querySelector("[data-rewind-released]")!;
    expect(notice.textContent).toContain("memoryRevert.release.doneUnverified");
    expect(notice.textContent).toContain("memoryRevert.release.checkNoSnapshots");
    expect(notice.textContent).not.toContain("checkSnapshots");
    act(() => root.unmount());
    root = createRoot(el);
    // Released already (another window): cutex replays the recorded result.
    await show(held({ actionId: "act-r" }));
    fx.release.mockResolvedValueOnce(released("act-r"));
    fx.versions.mockResolvedValue({ items: [], nextCursor: null, pendingRewinds: [held({ actionId: "act-r", result: { status: "pending" } })] });
    act(() => q("[data-rewind-release]")!.click());
    await act(async () => q("[data-rewind-release-confirm]")!.click());
    expect(el.querySelector("[data-rewind-released]")?.getAttribute("data-rewind-released-action")).toBe("act-r");
    expect(el.querySelector("[data-rewind-project-state]")?.getAttribute("data-rewind-project-state")).toBe("clear");
  });

  it("disabled with the reason when cutex says the process is running or unverified; a refusal is worded", async () => {
    for (const [writerStopped, why] of [[false, "memoryRevert.release.running"], [null, "memoryRevert.release.unverified"]] as const) {
      await show(held({ writerStopped }));
      const b = q("[data-rewind-release]")!;
      expect(b.getAttribute("aria-description"), String(writerStopped)).toBe(why);
      act(() => b.click());
      expect(q("[data-rewind-release-confirm]")).toBeNull();
      act(() => root.unmount());
      root = createRoot(el);
    }
    // cutex doesn't say: allowed; cutex checks again and may refuse.
    const { writerStopped: _w, ...noLiveness } = held();
    void _w;
    await show(noLiveness);
    fx.release.mockResolvedValueOnce({ ok: false, code: "memory_rewind_busy", message: "busy" });
    act(() => q("[data-rewind-release]")!.click());
    await act(async () => q("[data-rewind-release-confirm]")!.click());
    expect(el.querySelector("[data-rewind-release-error]")?.textContent).toBe("memoryRevert.release.busy");
  });

  it("an older record with no executor (missing_executor, null): the owner ticks an acknowledgement; the receipt is 未核实", async () => {
    const legacy = held({ files: [], reason: "memory_rewind_missing_executor", writerStopped: null });
    await show(legacy);
    expect(el.querySelector("[data-pending-rewind-reason]")?.textContent).toBe("memoryRevert.release.why.memory_rewind_missing_executor");
    // Not disabled: cutex can't verify it at all, the owner may acknowledge that.
    expect(q("[data-rewind-release]")!.getAttribute("aria-description")).toBeNull();
    act(() => q("[data-rewind-release]")!.click());
    const ack = el.querySelector<HTMLInputElement>("[data-rewind-release-ack] input")!;
    expect(ack.checked).toBe(false);
    expect(el.querySelector("[data-rewind-release-ack]")?.textContent).toBe("memoryRevert.release.ackLabel");
    expect(q("[data-rewind-release-confirm]")!.getAttribute("aria-description")).toBe("memoryRevert.release.ackFirst");
    await act(async () => q("[data-rewind-release-confirm]")!.click());
    expect(fx.release).not.toHaveBeenCalled();
    act(() => ack.click());
    fx.release.mockResolvedValueOnce({ ok: true, result: { status: "pending", actionId: "act-h", ownerConfirmedStopped: true, externalWritesGuaranteed: false, writerVerified: false } });
    await act(async () => q("[data-rewind-release-confirm]")!.click());
    expect(fx.release).toHaveBeenCalledWith("p", "act-h", true);
    expect(el.querySelector("[data-rewind-released]")?.getAttribute("data-rewind-released")).toBe("unverified");
    expect(el.querySelector("[data-rewind-released]")?.textContent).toContain("memoryRevert.release.doneUnverified");
  });

  it("only that case asks for the acknowledgement; a released window keeps 未核实 on its row", async () => {
    // A recorded executor whose state is unknown stays disabled, whatever its reason.
    await show(held({ reason: "memory_rewind_outcome_unknown", writerStopped: null }));
    expect(q("[data-rewind-release]")!.getAttribute("aria-description")).toBe("memoryRevert.release.unverified");
    act(() => root.unmount());
    root = createRoot(el);
    await show(held({ reason: "memory_rewind_missing_executor", writerStopped: false }));
    expect(q("[data-rewind-release]")!.getAttribute("aria-description")).toBe("memoryRevert.release.running");
    act(() => root.unmount());
    root = createRoot(el);
    await show(held({ reason: "memory_rewind_pending", writerStopped: null, result: { status: "pending", writerVerified: false } }));
    expect(q("[data-rewind-release]")).toBeNull();
    expect(el.querySelector("[data-pending-rewind-unverified]")?.textContent).toBe("memoryRevert.release.unverifiedTag");
  });

  it("no capability, no 解除保护", async () => {
    await show(held(), false);
    expect(el.querySelector("[data-pending-rewind-held-info]")).toBeTruthy();
    expect(q("[data-rewind-release]")).toBeNull();
  });
});
