// @vitest-environment jsdom
// 回退时一并撤销项目记忆 (cutex memory-revert-v1, owner 2026-12-16): what main sends (the confirm body's memory part, the
// version routes, refusals as data), the preview's paging, the panel's ticks (default unticked, per plan digest, only
// verified selectable items), the words for reasons / sources / receipts (unknown codes raw), the compare diff, the
// toast's 撤销 that never undoes someone else's newer change, and the preview mock's undo / forget.
import { catalogText } from "./catalogText";
import { describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] }, dialog: {}, shell: {}, app: { getPath: () => "" } }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {} }));
vi.mock("../src/renderer/src/store", () => ({ useApp: () => undefined, sidebarOf: () => undefined, hostApi: () => ({}), featuresOf: () => new Set() }));
import { CutexApiError } from "@cutex-desktop/cutex-client";
import { confirmRevertBody, DaemonService, memoryVersionRefusal } from "../src/main/daemon";
import { memoryActionOutcome, memoryRestoreBody, memoryUnifiedDiff, memoryVersionSearch, pendingRewindsOf, rewindMemoryReceipt, MEMORY_ITEM_REASONS, MEMORY_REVERT_ERRORS, type MemoryItem, type MemoryPreview, type MemoryVersion } from "../src/shared/memoryRevert";
import type { IncomingPage, IncomingReviewApi } from "../src/shared/incomingReview";
import { parseUnifiedDiff } from "../src/renderer/src/lib/unifiedDiff";
import { en, zhCN } from "../src/renderer/src/lib/memoryRevertMessages";
import { memoryActionText, memoryErrorText, memoryItemOperation, memoryItemReason, memoryReceiptText, memoryVersionSource, undoBlockedReason, memoryActionRefusedText } from "../src/renderer/src/lib/memoryRevertText";
import {
  bindUndo, headVersionId, isMemoryHidden, isUnsettledAction, retryRefusalSettles, itemSides, memoryConfirmFields, memoryReadEpoch, performMemoryAction, pickedMemoryIds, toggleMemoryPick, undoBound, type MemoryPick,
} from "../src/renderer/src/lib/memoryRevertModel";
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const at = (file: string, versionId: string) => ({ hostId: "h", projectId: "desktop", file, versionId });
import { memoryApi } from "../src/renderer/src/modules/projects/mock";

const { readReview } = await import("../src/renderer/src/lib/incomingReview");

const zh = catalogText(zhCN, "zh-CN");
const enT = catalogText(en, "en");

const item = (over: Partial<MemoryItem> = {}): MemoryItem => ({
  id: "m1", file: "a.md", operation: "update", turnIds: ["t1"], source: "verified", selectable: true, reason: null,
  laterAuthor: null, currentVersionId: "v9", firstVersionId: "v3", ...over,
});
const preview = (items: MemoryItem[], over: Partial<MemoryPreview> = {}): MemoryPreview => ({
  projectId: "p", memberCount: 6, planDigest: "d1", coverage: "partial", items, nextCursor: null, rewindFilesBlockedReason: null, ...over,
});

describe("main: what goes to cutex", () => {
  it("confirmRevert carries the memory choice only as both fields, distinct opaque ids; none sends neither", () => {
    const base = { revertReviewId: "r", expectedRevision: "1", actionId: "a", retainInputIds: [] };
    expect(confirmRevertBody(base)).toEqual(base);
    expect(confirmRevertBody({ ...base, restoreMemoryIds: [], memoryPlanDigest: "d" })).toEqual(base);
    expect(confirmRevertBody({ ...base, restoreMemoryIds: ["m1", "m1", "m2"], memoryPlanDigest: "d" })).toEqual({ ...base, restoreMemoryIds: ["m1", "m2"], memoryPlanDigest: "d" });
    expect(() => confirmRevertBody({ ...base, restoreMemoryIds: ["m1"] })).toThrow();
    expect(() => confirmRevertBody({ ...base, restoreMemoryIds: ["has space"], memoryPlanDigest: "d" })).toThrow();
    expect(() => memoryRestoreBody(Array.from({ length: 1001 }, (_, i) => `m${i}`), "d")).toThrow();
    expect(() => memoryRestoreBody("m1", "d")).toThrow();
  });

  it("version routes: encoded ids, bounded queries, receipts and coded refusals as data", async () => {
    expect(String(memoryVersionSearch({ file: "a b.md", cursor: "c1", limit: 50 }))).toBe("file=a+b.md&cursor=c1&limit=50");
    expect(() => memoryVersionSearch({ limit: 101 })).toThrow();
    expect(() => memoryVersionSearch({ file: "../x.md" })).toThrow();
    const request = vi.fn(async (..._args: unknown[]) => ({ status: "applied", items: [], indexUpdated: true, notificationsQueued: 2 }));
    const svc = Object.assign(Object.create(DaemonService.prototype), { requireClient: () => ({ request }) }) as DaemonService;
    expect(await svc.projectMemoryVersionAction("p/x", "v:1", "forget", "act-1")).toEqual({ ok: true, receipt: { status: "applied", items: [], indexUpdated: true, notificationsQueued: 2 } });
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/projects/p%2Fx/memory-versions/v%3A1/forget", { body: { actionId: "act-1" } });
    await svc.projectMemoryVersions("p", { file: "a.md" });
    expect(request).toHaveBeenLastCalledWith("GET", "/v2/projects/p/memory-versions?file=a.md");
    await expect(svc.projectMemoryVersionAction("p", "v1", "erase" as never, "a")).rejects.toThrow();
    await expect(svc.projectMemoryVersion("p", "..")).rejects.toThrow();
    await expect(svc.projectMemoryVersion("p", "a b")).rejects.toThrow();
    expect(memoryVersionRefusal(new CutexApiError(409, "memory_conflict", "later write"))).toEqual({ ok: false, code: "memory_conflict", message: "memory_conflict: later write" });
    expect(memoryVersionRefusal(new CutexApiError(403, "memory_owner_required", "owner"))).toMatchObject({ ok: false, code: "memory_owner_required" });
    expect(() => memoryVersionRefusal(new CutexApiError(503, "persistence_unavailable", "x"))).toThrow();
    expect(() => memoryVersionRefusal(new CutexApiError(401, "unauthorized", "x"))).toThrow();
  });

  it("release-rewind (memory-rewind-release-v1): only the encoded action id crosses, the body is fixed; refusals as data", async () => {
    const reply = { status: "pending", actionId: "act:1", ownerConfirmedStopped: true, externalWritesGuaranteed: false };
    const request = vi.fn(async (..._args: unknown[]): Promise<unknown> => reply);
    const svc = Object.assign(Object.create(DaemonService.prototype), { requireClient: () => ({ request }) }) as DaemonService;
    expect(await svc.projectMemoryRewindRelease("p/x", "act:1")).toEqual({ ok: true, result: reply });
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/projects/p%2Fx/memory-versions/act%3A1/release-rewind", { body: { confirmSdkStopped: true } });
    await svc.projectMemoryRewindRelease("p", "act-9", true);
    expect(request).toHaveBeenLastCalledWith("POST", "/v2/projects/p/memory-versions/act-9/release-rewind", { body: { confirmSdkStopped: true, acknowledgeUnverifiedWriter: true } });
    await expect(svc.projectMemoryRewindRelease("p", "act-9", "yes" as never)).rejects.toThrow();
    await expect(svc.projectMemoryRewindRelease("p", "..")).rejects.toThrow();
    await expect(svc.projectMemoryRewindRelease("p", "a b")).rejects.toThrow();
    request.mockRejectedValueOnce(new CutexApiError(409, "memory_rewind_busy", "liveness unknown"));
    expect(await svc.projectMemoryRewindRelease("p", "act-2")).toMatchObject({ ok: false, code: "memory_rewind_busy" });
    request.mockRejectedValueOnce(new CutexApiError(503, "persistence_unavailable", "x"));
    await expect(svc.projectMemoryRewindRelease("p", "act-3")).rejects.toThrow();
  });

  it("bad input never reaches cutex: dot project segments, a missing version id, an action id over 128", async () => {
    const request = vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ items: [], nextCursor: null }));
    const svc = Object.assign(Object.create(DaemonService.prototype), { requireClient: () => ({ request }) }) as DaemonService;
    for (const project of [".", "..", "", "a b"]) {
      await expect(svc.projectMemoryVersions(project)).rejects.toThrow();
      await expect(svc.projectMemoryVersionAction(project, "v1", "undo", "a")).rejects.toThrow();
      await expect(svc.projectMemoryRewindRelease(project, "act-1")).rejects.toThrow();
    }
    // At run time a missing id must not turn the detail or an action into the collection route.
    await expect(svc.projectMemoryVersion("p", undefined as never)).rejects.toThrow();
    await expect(svc.projectMemoryVersionAction("p", undefined as never, "undo", "a")).rejects.toThrow();
    await expect(svc.projectMemoryRewindRelease("p", undefined as never)).rejects.toThrow();
    await expect(svc.projectMemoryVersionAction("p", "v1", "undo", "x".repeat(129))).rejects.toThrow();
    await svc.projectMemoryVersionAction("p", "v1", "undo", "x".repeat(128));
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("what an undo / forget did (cutex answers 200 for every receipt)", () => {
  const rc = (status: string, item: string | null, over: Record<string, unknown> = {}) =>
    ({ status, items: item ? [{ id: "v2", file: "a.md", status: item, reason: over.reason ?? null }] : [], indexUpdated: over.indexUpdated ?? true, notificationsQueued: over.notificationsQueued ?? 3 });
  it("is the receipt's own status: applied, partial (index not updated), pending, failed with its reason, unknown raw", () => {
    expect(memoryActionOutcome(rc("applied", "applied"))).toEqual({ kind: "applied", code: null, indexUpdated: true, notificationsQueued: 3, createdVersionId: null });
    expect(memoryActionOutcome(rc("partial", "applied", { indexUpdated: false }))).toMatchObject({ kind: "partial" });
    expect(memoryActionOutcome(rc("applied", "applied", { indexUpdated: false }))).toMatchObject({ kind: "partial" });
    expect(memoryActionOutcome(rc("pending", "pending", { reason: "memory_restore_pending" }))).toMatchObject({ kind: "pending", code: "memory_restore_pending" });
    expect(memoryActionOutcome(rc("failed", "conflict", { reason: "memory_conflict", notificationsQueued: 0 }))).toMatchObject({ kind: "failed", code: "memory_conflict" });
    expect(memoryActionOutcome(rc("failed", "failed"))).toMatchObject({ kind: "failed", code: null });
    expect(memoryActionOutcome(rc("Settled_Later", "applied"))).toMatchObject({ kind: "unknown", code: "Settled_Later" });
    expect(memoryActionOutcome(null)).toMatchObject({ kind: "unknown" });
    // The unknown field is the one shown: an unknown item status under a known overall status.
    expect(memoryActionOutcome(rc("applied", "Half_Done"))).toMatchObject({ kind: "unknown", code: "Half_Done" });
    expect(memoryActionOutcome({ ...rc("applied", "applied"), items: [{ id: "v2", file: "a.md", status: "applied", reason: null, createdVersionId: "v3" }] })).toMatchObject({ kind: "applied", createdVersionId: "v3" });
    // A refusal with a code this build doesn't know keeps cutex's message and the raw code.
    expect(memoryActionRefusedText(zh, "undo", "a.md", "Future_Code-2", "not now")).toContain("not now（代码 Future_Code-2）");
  });
  it("says done only for a written change, never promises corrections nobody queued, and keeps reasons", () => {
    expect(memoryActionText(zh, "forget", "a.md", memoryActionOutcome(rc("failed", "failed", { reason: "memory_conflict", notificationsQueued: 0 })))).toEqual({
      text: "没有永久忘记「a.md」：这条记忆已被改过，没有覆盖。版本记录已刷新，请按最新版本处理。", tone: "error", done: false, retry: false,
    });
    const pending = memoryActionText(zh, "undo", "a.md", memoryActionOutcome(rc("pending", "pending")));
    expect(pending).toMatchObject({ tone: "warn", done: false, retry: true });
    expect(pending.text).toContain("还没有结果");
    expect(memoryActionText(zh, "forget", "a.md", memoryActionOutcome(rc("partial", "applied", { indexUpdated: false })))).toMatchObject({
      text: "已永久忘记「a.md」。但记忆索引（MEMORY.md）没有更新，请刷新记忆页后核对。已为 3 名成员排队更正，他们会在下个合适的回合收到。", tone: "warn", done: true,
    });
    expect(memoryActionText(enT, "undo", "a.md", memoryActionOutcome(rc("applied", "applied", { notificationsQueued: 0 }))).text).toBe("Undid the change to “a.md”.");
    expect(memoryActionText(enT, "undo", "a.md", memoryActionOutcome(rc("weird", null)))).toMatchObject({ tone: "error", done: false, retry: true });
  });
  it("撤销这次改动 says why it is off: baseline, content removed, a write in flight, unknown codes raw", () => {
    const v = (over: Partial<MemoryVersion>) => ({ canUndo: false, reason: null, source: "verified" as const, ...over });
    expect(undoBlockedReason(zh, v({ canUndo: true }))).toBeNull();
    expect(undoBlockedReason(zh, v({ source: "baseline", reason: "unverified" }))).toBe("这是启用记录前就有的内容，没有可还原的前一版");
    expect(undoBlockedReason(zh, v({ reason: "memory_redacted" }))).toBe("内容已清除，无法恢复");
    expect(undoBlockedReason(zh, v({ reason: "in_flight" }))).toBe("还有写入没有完成，稍后刷新再试");
    expect(undoBlockedReason(zh, v({ reason: "Future_Code-2" }))).toBe("不能撤销（代码 Future_Code-2）");
  });
});

describe("revert preview: paging and ticks", () => {
  const page = (memory: MemoryPreview): IncomingPage => ({
    items: [], pendingCount: 0, localSenderHostId: "h", permissions: { manage: true }, hold: { mode: "off", revision: "0" },
    review: { revertReviewId: "r", phase: "ready", ownsPause: true, agentPause: null, beforeTurnId: "t1", revision: "1", preview: { removedTurnIds: ["t1"], historicalInputs: [], outboundHistory: [], memory } },
  });
  it("appends memory pages of one plan; a new digest starts the read again", async () => {
    const calls: unknown[] = [];
    let digestOfMore = "d1";
    const api = { incomingReview: vi.fn(async (_s: string, q?: unknown) => {
      calls.push(q);
      return q ? page(preview([item({ id: "m2" })], { planDigest: digestOfMore })) : page(preview([item()], { nextCursor: "mc" }));
    }) } as unknown as IncomingReviewApi;
    const read = await readReview(api, "s", 2);
    expect(read.review?.preview?.memory?.items.map((i) => i.id)).toEqual(["m1", "m2"]);
    expect(calls[1]).toEqual({ memoryCursor: "mc", revertReviewId: "r" });
    digestOfMore = "d2";
    const again = await readReview(api, "s", 2);
    expect(again.review?.preview?.memory?.items.map((i) => i.id)).toEqual(["m1"]);
  });

  it("nothing is ticked at first; ticks hold for one digest and only on verified selectable items", () => {
    const m = preview([item(), item({ id: "m2", selectable: false, reason: "later_write" }), item({ id: "m3", source: "candidate", selectable: true })]);
    let picked: MemoryPick = { digest: null, ids: new Set<string>() };
    expect(pickedMemoryIds(picked, m).size).toBe(0);
    expect(memoryConfirmFields(m, pickedMemoryIds(picked, m))).toEqual({});
    for (const id of ["m1", "m2", "m3"]) picked = toggleMemoryPick(picked, m, id);
    expect([...pickedMemoryIds(picked, m)]).toEqual(["m1"]);
    expect(memoryConfirmFields(m, pickedMemoryIds(picked, m))).toEqual({ restoreMemoryIds: ["m1"], memoryPlanDigest: "d1" });
    // cutex re-planned: the old ticks are gone.
    expect(pickedMemoryIds(picked, { ...m, planDigest: "d2" }).size).toBe(0);
    picked = toggleMemoryPick(picked, m, "m1");
    expect(pickedMemoryIds(picked, m).size).toBe(0);
  });

  it("compares now → after restoring when both versions are linked, else the one version's own change", () => {
    expect(itemSides(item())).toEqual({ from: { versionId: "v9", side: "after" }, to: { versionId: "v3", side: "before" }, restore: true });
    expect(itemSides(item({ firstVersionId: null }))).toEqual({ from: { versionId: "v9", side: "before" }, to: { versionId: "v9", side: "after" }, restore: false });
    expect(itemSides(item({ firstVersionId: null, currentVersionId: null }))).toBeNull();
  });
});

describe("words", () => {
  it("every reason and refusal has zh and en; unknown codes show the code", () => {
    for (const r of MEMORY_ITEM_REASONS) expect(memoryItemReason(zh, { reason: r, laterAuthor: null }, () => null)).not.toMatch(/^\?|代码/);
    for (const c of MEMORY_REVERT_ERRORS) expect(memoryErrorText(enT, c)).not.toMatch(/^\?|Code/);
    expect(memoryItemReason(zh, { reason: "brand_new", laterAuthor: null }, () => null)).toBe("代码 brand_new");
    expect(memoryErrorText(enT, "memory_brand_new")).toBe("Code memory_brand_new");
    expect(memoryErrorText(enT, "history_revert_refused")).toBeNull();
  });

  it("a later writer is named (or shown by id); a source never calls an outside edit the owner's", () => {
    const later = { sessionId: "s-mika", threadId: "t", turnId: "u", callId: "c", runtime: "native" };
    expect(memoryItemReason(zh, { reason: "later_write", laterAuthor: later }, (id) => (id === "s-mika" ? "Mika" : null))).toBe("Mika 之后又改过，已保留当前版本");
    expect(memoryItemReason(zh, { reason: "later_write", laterAuthor: later }, () => null)).toBe("s-mika 之后又改过，已保留当前版本");
    const v = (source: MemoryVersion["source"]) => ({ source, author: later });
    expect(memoryVersionSource(zh, v("verified"), () => "Mika")).toBe("Mika（已核实）");
    const external = v("external");
    const lookup = vi.fn(() => "Mika");
    expect(memoryVersionSource(zh, external, lookup)).toBe("TethysUNE Core 外部或来源不明");
    expect(memoryVersionSource(enT, external, lookup)).toBe("Outside TethysUNE Core or unknown");
    expect(lookup).not.toHaveBeenCalled();
    expect(memoryVersionSource(zh, v("candidate"), () => null)).toBe("s-mika 调用过编辑工具（未核实）");
    expect(memoryItemOperation(zh, { operation: "create", source: "verified" })).toBe("这些回合新建了它；恢复会删除它");
    expect(memoryItemOperation(zh, { operation: "delete", source: "candidate" })).toBe("可能删除过（未核实）");
    // An operation this build doesn't know is its code, never "no net change".
    expect(memoryItemOperation(zh, { operation: "rename" as never, source: "verified" })).toBe("改动类型：代码 rename");
  });

  it("the receipt says how many came back, what didn't, and that members get the correction at their next turn", () => {
    const applied = { status: "applied" as const, items: [{ id: "m1", file: "a.md", status: "applied" as const, reason: null }], indexUpdated: true, notificationsQueued: 5 };
    expect(memoryReceiptText(zh, applied)).toBe("项目记忆：已恢复 1 条。在线成员会在下个合适的回合收到更正（已为 5 名成员排队）。");
    // Nothing queued: no promise that members get a correction.
    expect(memoryReceiptText(enT, { ...applied, notificationsQueued: 0 })).toBe("Project memory: 1 restored. No corrections were queued for members this time.");
    const partial = { ...applied, status: "partial" as const, items: [...applied.items, { id: "m2", file: "b.md", status: "conflict" as const, reason: "later_write" }], indexUpdated: false };
    expect(memoryReceiptText(zh, partial)).toBe("项目记忆：恢复了 1 条，1 条没有恢复。在线成员会在下个合适的回合收到更正（已为 5 名成员排队）。记忆索引没有更新，稍后会重试。");
    expect(memoryReceiptText(zh, { ...applied, status: "failed", items: [], notificationsQueued: 0 })).toBe("项目记忆没有恢复。");
  });
});

describe("codes kept as sent", () => {
  it("future codes with capitals stay (shown raw); a revert's own warnings are not memory receipts", () => {
    expect(pendingRewindsOf([{ actionId: "a1", files: [], result: null, reason: "Future_Code-2" }])[0]!.reason).toBe("Future_Code-2");
    expect(rewindMemoryReceipt({ warnings: ["memory_Future_Warn"] })).toEqual({ protection: null, filesSkipped: null, warnings: ["memory_Future_Warn"] });
    expect(rewindMemoryReceipt({ warnings: ["foreign_warning"] })).toBeNull();
    expect(rewindMemoryReceipt({ native: { warnings: [{ code: "history_trimmed" }] } })).toBeNull();
  });
});

describe("compare diff", () => {
  it("a change, a created and a deleted topic as unified diffs UnifiedDiff reads", () => {
    const [upd] = parseUnifiedDiff(memoryUnifiedDiff("a.md", "one\ntwo\nthree\n", "one\n2\nthree\n"));
    expect(upd).toMatchObject({ status: "modified", additions: 1, deletions: 1 });
    expect(upd!.hunks[0]!.lines.map((l) => l.kind + l.text)).toEqual(["ctxone", "del" + "two", "add2", "ctxthree"]);
    expect(parseUnifiedDiff(memoryUnifiedDiff("a.md", null, "x\ny\n"))[0]).toMatchObject({ status: "added", additions: 2 });
    expect(parseUnifiedDiff(memoryUnifiedDiff("a.md", "x\n", null))[0]).toMatchObject({ status: "deleted", deletions: 1 });
    // Over the budget: whole text out and in, still a valid diff.
    expect(parseUnifiedDiff(memoryUnifiedDiff("a.md", "a\nb\n", "c\nd\n", 1))[0]).toMatchObject({ additions: 2, deletions: 2 });
    expect(memoryUnifiedDiff("a.md", "same\n", "same\n")).toContain("@@ -1,1 +1,1 @@");
  });
});

describe("undo, the toast's 撤销, forget (preview mock = cutex's rules)", () => {
  it("undo restores the head's before-image; 撤销 undoes that restore only; forget clears every version's text", async () => {
    history.replaceState(null, "", "/?revertInbox");
    const api = memoryApi({ v2: true }) as Required<ReturnType<typeof memoryApi>>;
    await api.projectMemory("desktop");
    const head = (await api.projectMemoryVersions("desktop", { file: "feedback-test-slot.md", limit: 1 })).items[0]!;
    expect(head).toMatchObject({ operation: "update", source: "verified", current: true, canUndo: true });
    const before = (await api.projectMemoryVersion("desktop", head.versionId)).before;
    expect(await api.projectMemoryVersionAction("desktop", head.versionId, "undo", "a1")).toMatchObject({ ok: true, receipt: { status: "applied" } });
    expect((await api.projectMemoryFile("desktop", "feedback-test-slot.md")).content).toBe(before);
    // Only the head can be undone.
    expect(await api.projectMemoryVersionAction("desktop", head.versionId, "undo", "a2")).toMatchObject({ ok: false, code: "memory_conflict" });
    // The toast's 撤销 is bound to the restore this undo made (recorded right after the version undone) and undoes it.
    const mine = await bindUndo(api, "desktop", "feedback-test-slot.md", head.versionId, "restore");
    expect(mine).toBeTruthy();
    expect(await undoBound(api, at("feedback-test-slot.md", mine!), zh, errText)).toContain("已撤销");
    // A delete through the management API is recorded and undone by 撤销, bound to that delete.
    const file = await api.projectMemoryFile("desktop", "decisions.md");
    const headBefore = await headVersionId(api, "desktop", "decisions.md");
    expect(await api.projectMemoryDelete("desktop", "decisions.md", file.revision!)).toMatchObject({ ok: true });
    const deleted = await bindUndo(api, "desktop", "decisions.md", headBefore, "delete");
    await undoBound(api, at("decisions.md", deleted!), zh, errText);
    expect((await api.projectMemoryFile("desktop", "decisions.md")).content).toBe(file.content);
    // Forget: the topic and every version's text go; a body-free record stays.
    const cur = (await api.projectMemoryVersions("desktop", { file: "decisions.md", limit: 1 })).items[0]!;
    expect(await api.projectMemoryVersionAction("desktop", cur.versionId, "forget", "a3")).toMatchObject({ ok: true });
    await expect(api.projectMemoryFile("desktop", "decisions.md")).rejects.toThrow();
    const after = (await api.projectMemoryVersions("desktop", { file: "decisions.md" })).items;
    expect(after[0]).toMatchObject({ operation: "forget", canUndo: false, canForget: false });
    expect(after.every((v) => v.redacted)).toBe(true);
    await expect(api.projectMemoryVersion("desktop", after[1]!.versionId)).rejects.toThrow("memory_redacted");
  });

  // Review 53e456a72 #2: the old toast undid whatever was newest when clicked (the same kind of change by someone else).
  it("the toast's 撤销 never undoes a later change in its place: same-kind and other-kind writes in between", async () => {
    history.replaceState(null, "", "/?revertInbox");
    const api = memoryApi({ v2: true }) as Required<ReturnType<typeof memoryApi>>;
    await api.projectMemory("desktop");
    // A deletes; B recreates the memory and deletes it again before A clicks 撤销.
    const a = await api.projectMemoryFile("desktop", "decisions.md");
    const beforeA = await headVersionId(api, "desktop", "decisions.md");
    await api.projectMemoryDelete("desktop", "decisions.md", a.revision!);
    const aDelete = await bindUndo(api, "desktop", "decisions.md", beforeA, "delete");
    expect(aDelete).toBeTruthy();
    const fm = (name: string, body: string) => `---\nname: ${name}\ndescription: test\nmetadata:\n  type: project\n---\n${body}\n`;
    expect(await api.projectMemoryWrite("desktop", "decisions.md", fm("decisions", "B's text"), null, true)).toMatchObject({ ok: true });
    const b = await api.projectMemoryFile("desktop", "decisions.md");
    await api.projectMemoryDelete("desktop", "decisions.md", b.revision!);
    // A's 撤销 is refused (A's delete is no longer the head); B's delete stays, B's text is not brought back.
    await expect(undoBound(api, at("decisions.md", aDelete!), zh, errText)).rejects.toThrow("这条记忆之后又有新的改动，没有撤销");
    await expect(api.projectMemoryFile("desktop", "decisions.md")).rejects.toThrow();
    // Two undos in a row: the first undo's 撤销 is refused once the second (also a restore) is the head.
    const slot = (await api.projectMemoryVersions("desktop", { file: "project-relay-sandbox.md", limit: 1 })).items[0]!;
    await api.projectMemoryVersionAction("desktop", slot.versionId, "undo", "u1");
    const first = await bindUndo(api, "desktop", "project-relay-sandbox.md", slot.versionId, "restore");
    const head2 = (await api.projectMemoryVersions("desktop", { file: "project-relay-sandbox.md", limit: 1 })).items[0]!;
    await api.projectMemoryVersionAction("desktop", head2.versionId, "undo", "u2");
    await expect(undoBound(api, at("project-relay-sandbox.md", first!), zh, errText)).rejects.toThrow("没有撤销");
    // Binding needs the change right after the head it was made on: with another write between, nothing is bound.
    const now = await headVersionId(api, "desktop", "project-relay-sandbox.md");
    const cur = await api.projectMemoryFile("desktop", "project-relay-sandbox.md");
    expect(await api.projectMemoryWrite("desktop", "project-relay-sandbox.md", fm("project-relay-sandbox", "someone else"), cur.revision ?? null, true)).toMatchObject({ ok: true });
    const other = await api.projectMemoryFile("desktop", "project-relay-sandbox.md");
    await api.projectMemoryDelete("desktop", "project-relay-sandbox.md", other.revision!);
    expect(await bindUndo(api, "desktop", "project-relay-sandbox.md", now, "delete")).toBeNull();
    expect(await bindUndo(api, "desktop", "project-relay-sandbox.md", null, "delete")).toBeNull();
  });

  // Review fd1504157 #4: cutex reports the version a change recorded (createdVersionId); without it, only the owner's own
  // version may be inferred (an outside change cutex observed, e.g. a file briefly moved away, is never bound).
  it("binds cutex's createdVersionId as is; the inference never binds an observed outside change", async () => {
    const list = (items: Partial<MemoryVersion>[]) => ({ projectMemoryVersions: vi.fn(async () => ({ items: items as MemoryVersion[], nextCursor: null })) });
    const none = list([]);
    expect(await bindUndo(none, "p", "a.md", null, "delete", "v-created")).toBe("v-created");
    expect(none.projectMemoryVersions).not.toHaveBeenCalled();
    // [E, H]: E is cutex's record of the file going missing (source external), not the owner's delete.
    expect(await bindUndo(list([{ versionId: "E", file: "a.md", operation: "delete", source: "external" }, { versionId: "H", file: "a.md" }]), "p", "a.md", "H", "delete")).toBeNull();
    expect(await bindUndo(list([{ versionId: "D", file: "a.md", operation: "delete", source: "management" }, { versionId: "H", file: "a.md" }]), "p", "a.md", "H", "delete")).toBe("D");
    expect(await bindUndo(list([{ versionId: "R", file: "a.md", operation: "restore", source: "external" }, { versionId: "H", file: "a.md" }]), "p", "a.md", "H", "restore")).toBeNull();
    expect(await bindUndo(list([{ versionId: "R", file: "a.md", operation: "restore", source: "restore" }, { versionId: "H", file: "a.md" }]), "p", "a.md", "H", "restore")).toBe("R");
    // memory-created-version-v1: the host reports every created version, so none reported means none to undo; nothing
    // is inferred (the list is not even read), even when the adjacent version looks like the owner's.
    const own = list([{ versionId: "D", file: "a.md", operation: "delete", source: "management" }, { versionId: "H", file: "a.md" }]);
    expect(await bindUndo(own, "p", "a.md", "H", "delete", undefined, true)).toBeNull();
    expect(await bindUndo(own, "p", "a.md", "H", "delete", "D2", true)).toBe("D2");
    expect(own.projectMemoryVersions).not.toHaveBeenCalled();
  });

  // Review fd1504157 #1 / #3: an unsettled undo / forget is kept with its request for 重试, outside any row.
  it("an unsettled forget hides the memory and is kept with its actionId; settling forgets it or brings it back", async () => {
    const m = { hostId: "h", projectId: "p", file: "a.md" };
    const req = { ...m, versionId: "v2", action: "forget" as const, actionId: "act-f" };
    const call = vi.fn();
    const api = { projectMemoryVersionAction: call };
    const before = memoryReadEpoch(m);
    call.mockResolvedValueOnce({ ok: true, receipt: { status: "pending", items: [{ id: "v2", file: "a.md", status: "pending", reason: null }], indexUpdated: false, notificationsQueued: 0 } });
    expect(await performMemoryAction(api, req, zh, errText)).toMatchObject({ kind: "unsettled" });
    expect(isMemoryHidden(m)).toBe(true);
    expect(memoryReadEpoch(m)).toBe(before + 1);
    // No answer: still unsettled, same request kept.
    call.mockRejectedValueOnce(new Error("socket hang up"));
    expect(await performMemoryAction(api, req, zh, errText)).toMatchObject({ kind: "unsettled", text: expect.stringContaining("socket hang up") });
    expect(call).toHaveBeenLastCalledWith("p", "v2", "forget", "act-f");
    // The retry fails: the text comes back (not hidden; a fresh read generation).
    call.mockResolvedValueOnce({ ok: true, receipt: { status: "failed", items: [{ id: "v2", file: "a.md", status: "conflict", reason: "memory_conflict" }], indexUpdated: true, notificationsQueued: 0 } });
    expect(await performMemoryAction(api, req, zh, errText)).toMatchObject({ kind: "failed", code: "memory_conflict" });
    expect(isMemoryHidden(m)).toBe(false);
    // Another one settles applied: forgotten for good.
    call.mockResolvedValueOnce({ ok: true, receipt: { status: "pending", items: [], indexUpdated: false, notificationsQueued: 0 } });
    await performMemoryAction(api, { ...req, actionId: "act-g" }, zh, errText);
    call.mockResolvedValueOnce({ ok: true, receipt: { status: "applied", items: [{ id: "v2", file: "a.md", status: "applied", reason: null, createdVersionId: "f1" }], indexUpdated: true, notificationsQueued: 2 } });
    expect(await performMemoryAction(api, { ...req, actionId: "act-g" }, zh, errText)).toMatchObject({ kind: "done", outcome: { createdVersionId: "f1" } });
    expect(isMemoryHidden(m)).toBe(false);
  });

  // Review 94267e596 #3: the hide is counted per request.
  it("two forgets of one memory: one refused never shows the text while the other is unsettled; another memory is not held", async () => {
    const m = { hostId: "h2", projectId: "p", file: "a.md" };
    const other = { ...m, file: "b.md" };
    const call = vi.fn();
    const api = { projectMemoryVersionAction: call };
    call.mockRejectedValueOnce(new Error("socket hang up"));
    await performMemoryAction(api, { ...m, versionId: "v2", action: "forget", actionId: "one" }, zh, errText);
    expect(isMemoryHidden(m)).toBe(true);
    expect(isMemoryHidden(other)).toBe(false);
    const epoch = memoryReadEpoch(m);
    // A second forget from another list (another actionId) is refused: the first still holds the text.
    call.mockResolvedValueOnce({ ok: false, code: "memory_conflict", message: "memory_conflict" });
    expect(await performMemoryAction(api, { ...m, versionId: "v2", action: "forget", actionId: "two" }, zh, errText)).toMatchObject({ kind: "failed" });
    expect(isMemoryHidden(m)).toBe(true);
    expect(memoryReadEpoch(m)).toBe(epoch);
    // Then the first settles refused too: now the text comes back.
    call.mockResolvedValueOnce({ ok: false, code: "memory_conflict", message: "memory_conflict" });
    await performMemoryAction(api, { ...m, versionId: "v2", action: "forget", actionId: "one" }, zh, errText);
    expect(isMemoryHidden(m)).toBe(false);
    expect(memoryReadEpoch(m)).toBe(epoch + 1);
  });

  // Review 94267e596 #1: cutex checks the write protection (and its history store) before it looks up the actionId.
  it("a 重试 refused before cutex looks up its actionId stays unsettled; only a refusal after it settles; a first send's refusal settles", async () => {
    const m = { hostId: "h3", projectId: "p", file: "a.md" };
    const req = { ...m, versionId: "v2", action: "forget" as const, actionId: "act-r" };
    const call = vi.fn();
    const api = { projectMemoryVersionAction: call };
    const refuse = (code: string) => call.mockResolvedValueOnce({ ok: false, code, message: code });
    call.mockRejectedValueOnce(new Error("socket hang up"));
    await performMemoryAction(api, req, zh, errText);
    // MEMORY-REVERT-V1 「Owner action replay」: memory_action_conflict and invalid_request don't say the first send never ran.
    for (const code of ["memory_rewind_busy", "memory_history_unavailable", "memory_unsupported", "memory_action_conflict", "invalid_request", "Future_Code-2"]) {
      refuse(code);
      expect(await performMemoryAction(api, req, zh, errText)).toMatchObject({ kind: "unsettled" });
      expect(isUnsettledAction("act-r")).toBe(true);
      expect(isMemoryHidden(m)).toBe(true);
    }
    expect(retryRefusalSettles("memory_conflict")).toBe(true);
    refuse("memory_version_not_found");
    expect(await performMemoryAction(api, req, zh, errText)).toMatchObject({ kind: "failed", code: "memory_version_not_found" });
    expect(isMemoryHidden(m)).toBe(false);
    // Not a 重试: the write protection refused it before anything ran.
    refuse("memory_rewind_busy");
    expect(await performMemoryAction(api, { ...req, actionId: "act-s" }, zh, errText)).toMatchObject({ kind: "failed", code: "memory_rewind_busy" });
    expect(isUnsettledAction("act-s")).toBe(false);
  });

  it("a settled undo tells the page the memory changed (its text and versions are reread)", async () => {
    const m = { hostId: "h4", projectId: "p", file: "a.md" };
    const call = vi.fn().mockResolvedValueOnce({ ok: true, receipt: { status: "applied", items: [{ id: "v2", file: "a.md", status: "applied", reason: null, createdVersionId: "r9" }], indexUpdated: true, notificationsQueued: 0 } });
    const epoch = memoryReadEpoch(m);
    await performMemoryAction({ projectMemoryVersionAction: call }, { ...m, versionId: "v2", action: "undo", actionId: "act-u" }, zh, errText);
    expect(memoryReadEpoch(m)).toBe(epoch + 1);
    expect(isMemoryHidden(m)).toBe(false);
  });

  it("an unsettled toast undo says where to retry (not a failure); a superseded one is refused", async () => {
    const call = vi.fn();
    call.mockResolvedValueOnce({ ok: true, receipt: { status: "pending", items: [], indexUpdated: false, notificationsQueued: 0 } });
    expect(await undoBound({ projectMemoryVersionAction: call }, { hostId: "h", projectId: "p", file: "a.md", versionId: "r1" }, zh, errText)).toBe(zh("memoryRevert.unsettled.toast" as never));
    const id = call.mock.calls[0]![3];
    expect(typeof id).toBe("string");
  });

  it("the revert preview: a later writer is a conflict, an unverified edit a candidate, and restoring rechecks the digest", () => {
    history.replaceState(null, "", "/?revertInbox");
    memoryApi({ v2: true });
    const bridge = (globalThis as { __cutexMockMemoryRevert?: import("../src/renderer/src/dev/mockTypes").MockMemoryRevert }).__cutexMockMemoryRevert!;
    const p = bridge.preview("desktop", "review-a", ["turn-59", "turn-60", "turn-61"]);
    const by = Object.fromEntries(p.items.map((i) => [i.file, i]));
    expect(by["feedback-test-slot.md"]).toMatchObject({ operation: "update", selectable: true });
    expect(by["project-test-env.md"]).toMatchObject({ operation: "create", selectable: true });
    expect(by["project-relay-sandbox.md"]).toMatchObject({ selectable: false, reason: "later_write", laterAuthor: { sessionId: "mika" } });
    expect(by["project-old-tips.md"]).toMatchObject({ operation: "delete", selectable: true });
    expect(by["decisions.md"]).toMatchObject({ source: "candidate", selectable: false });
    expect(() => bridge.restore("desktop", "review-a", ["turn-59"], ["mi-feedback-test-slot.md"], "stale")).toThrow("memory_plan_changed");
  });
});
