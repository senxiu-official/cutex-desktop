// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StorageCleanupPreview } from "../src/shared/storageCleanup";
const fx = vi.hoisted(() => ({ data: {} as Record<string, unknown>, english: false }));
vi.mock("../src/renderer/src/modules/storage/cleanupHooks", () => ({ useCleanup: () => fx.data }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (state: unknown) => unknown) => select({ hosts: { hosts: [{ id: "test", label: "Test host" }] } }), sidebarOf: () => null }));
vi.mock("../src/renderer/src/i18n", async () => {
  const { zhCN } = await import("../src/renderer/src/modules/storage/i18n");
  const { en } = await import("../src/renderer/src/modules/storage/i18n.en");
  return { useI18n: () => ({ locale: fx.english ? "en" : "zh-CN", t: (key: keyof typeof zhCN, vars: Record<string, unknown> = {}) => String((fx.english ? en : zhCN)[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? "")) }) };
});
vi.mock("../src/renderer/src/lib/time", () => ({ useNow: () => Date.now() }));
vi.mock("../src/renderer/src/lib/openOverlays", () => ({ useTrackOverlay: () => {} }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Card: ({ children }: { children: ReactNode }) => h("div", null, children), SubPageRow: ({ title, summary, onOpen }: { title: ReactNode; summary?: ReactNode; onOpen(): void }) => h("button", { type: "button", "data-settings-subpage": "", onClick: onOpen }, title, summary), Segmented: () => null, TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
  EmptyState: ({ children }: { children: ReactNode }) => h("p", null, children), SettingRow: ({ label, hint, children }: { label?: ReactNode; hint?: ReactNode; children?: ReactNode }) => h("div", null, label, hint, children), Select: ({ value, options, onChange, label, disabled }: { value: string; options: { value: string; label: string }[]; onChange(v: string): void; label?: string; disabled?: boolean }) => h("select", { "aria-label": label, value, disabled, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }, options.map((o) => h("option", { key: o.value, value: o.value }, o.label))), 
  SettingsGroup: ({ children }: { children: ReactNode }) => children,
  Button: (props: object) => h("button", props),
  ErrorNote: ({ children }: { children: ReactNode }) => h("p", { role: "alert" }, children),
  Section: ({ title, hint, actions, children }: { title?: string; hint?: string; actions?: ReactNode; children: ReactNode }) => h("section", null, h("h2", null, title), hint && h("p", null, hint), actions, children),
}));
import { CleanupSection } from "../src/renderer/src/modules/storage/CleanupSection";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let node: HTMLDivElement; let root: Root;
const plan = (extra: Partial<StorageCleanupPreview> = {}): StorageCleanupPreview => ({
  previewId: "partial", action: "old-logs", risk: "medium", expiresAt: new Date(Date.now() + 600000).toISOString(), freeableBytes: 100,
  items: [{ id: "inspected", path: "logs/old.log", eligible: true, bytes: 100, files: 1, mtime: null, reason: null, code: "eligible" }], ...extra,
});
// The candidates, their ticks and 删除 are on the sub-page (长列表 batch 1).
const render = (view: "items" | "card" | "runs" = "items") => act(() => root.render(h(CleanupSection, { view })));
beforeEach(() => {
  fx.english = false;
  fx.data = { hostId: "test", supported: true, connected: true, allowed: true, preview: null, selected: ["inspected"], run: null, history: [], error: null, historyError: null, pending: null, loading: false, executing: false, historyLoading: false, controller: { clearPreview: vi.fn(), preview: vi.fn(), select: vi.fn(), execute: vi.fn(), retry: vi.fn(), loadHistory: vi.fn(), loadRun: vi.fn(), clearRunError: vi.fn() } };
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); });

it.each(["time_budget", "item_limit", "entry_limit"] as const)("labels %s results partial before the totals, without automatic writes or retries", (partialReason) => {
  fx.data.preview = plan({ complete: false, partialReason, inspectedItems: 1, elapsedMs: 2000 }); render();
  const notice = node.querySelector<HTMLElement>("[data-cleanup-partial]")!;
  expect(notice.getAttribute("role")).toBe("status");
  expect(notice.textContent).toContain("只检查了一部分项目"); expect(notice.textContent).toContain("只算已检查的部分");
  // Owner 2026-12-24: never a step the page does not offer.
  expect(notice.textContent).not.toContain("缩小"); expect(notice.querySelector("[data-cleanup-continue]")).toBeNull();
  expect(notice.nextElementSibling?.textContent).toContain("选中 1 项，预计释放 100 B");
  expect(node.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled).toBe(false);
  expect(node.textContent).toContain("logs/old.log");
  const controller = fx.data.controller as Record<string, ReturnType<typeof vi.fn>>;
  expect(controller.execute).not.toHaveBeenCalled(); expect(controller.retry).not.toHaveBeenCalled(); expect(controller.preview).not.toHaveBeenCalled();
  const checkbox = node.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  act(() => checkbox.click()); expect(controller.select).toHaveBeenCalledWith("inspected", false);
  const remove = [...node.querySelectorAll("button")].find((b) => b.textContent?.includes("删除 1 项"))!;
  act(() => remove.click()); expect(controller.execute).not.toHaveBeenCalled();
  act(() => remove.click()); expect(controller.execute).toHaveBeenCalledOnce();
});

it.each([undefined, true])("leaves complete=%s legacy/full previews unchanged", (complete) => {
  fx.data.preview = plan(complete === undefined ? {} : { complete }); render();
  expect(node.querySelector("[data-cleanup-partial]")).toBeNull();
  expect(node.textContent).toContain("选中 1 项，预计释放 100 B");
});

it("scopes a partial empty result to the items inspected and clears the notice on replacement", () => {
  fx.data.preview = plan({ complete: false, items: [], freeableBytes: 0 }); fx.data.selected = []; render();
  expect(node.textContent).toContain("本次已检查的项目中，没有符合条件的项目。");
  const remove = [...node.querySelectorAll("button")].find((b) => b.textContent?.includes("删除 0 项"))!;
  expect(remove.disabled).toBe(true);
  fx.data.preview = plan({ previewId: "complete", complete: true }); render();
  expect(node.querySelector("[data-cleanup-partial]")).toBeNull();
  expect(node.textContent).not.toContain("本次已检查的项目中");
});

it("does not describe partial vacuum estimates as all eligible databases", () => {
  fx.english = true; fx.data.preview = plan({ action: "vacuum", complete: false }); render();
  expect(node.textContent).toContain("counts and space below cover only those");
  expect(node.textContent).toContain("databases inspected in this preview: 100 B");
  expect(node.textContent).not.toContain("all eligible databases");
  fx.data.preview = plan({ action: "vacuum" }); render();
  expect(node.textContent).toContain("all eligible databases: 100 B");
});

// Review 4157ce3b3 P2-1: the card comes back to what the kept preview was asked with, and the preview says what it is of.
it("back on the card: the form shows the kept preview's action and days; the summary names them", () => {
  fx.data.preview = plan(); fx.data.previewRequest = { action: "old-logs", olderThanDays: 7 }; render("card");
  const selects = [...node.querySelectorAll<HTMLSelectElement>("select")];
  expect(selects.map((s) => s.value)).toEqual(["old-logs", "7"]);
  expect(node.querySelector("[data-cleanup-preview-of]")?.textContent).toBe("清理内容：旧日志，日志保留 7 天");
  act(() => root.unmount()); root = createRoot(node);
  render("items");
  expect(node.querySelector("[data-cleanup-preview-of]")?.textContent).toBe("清理内容：旧日志，日志保留 7 天");
});

// Review 4157ce3b3 P2-5: a record's 详情 that could not be read is said on the records' page, not as a cleanup failure.
it("清理记录: a 详情 read that failed is said there", async () => {
  const { CleanupController } = await import("../src/renderer/src/modules/storage/cleanupController");
  const controller = new CleanupController({ storageCleanupRun: async () => { throw new Error("run_not_found"); } } as never);
  controller.start();
  await controller.loadRun("r1");
  expect(controller.getSnapshot().error).toBeNull();
  expect(controller.getSnapshot().runError).toEqual({ runId: "r1", text: "run_not_found" });
  // r1 is not among the records listed: the list's bar names it.
  fx.data.runError = { runId: "r1", text: "run_not_found" }; render("runs");
  expect(node.querySelector('[data-cleanup-run-failed-away="r1"]')).not.toBeNull();
});

// Review f9c359c46 P2-4: the failure is tied to its record's row — under it while it is on the page, in the list's bar
// (with the record) when it is on another page; never only at the page's top.
it("清理记录: a 详情 failure is said under its row, and in the bar when the row is on another page", () => {
  const runs = Array.from({ length: 25 }, (_, i) => ({ runId: `r${i}`, action: "old-logs", state: "succeeded", createdAt: new Date(Date.UTC(2026, 11, 1, 0, 25 - i)).toISOString(), freedBytes: 1 }));
  localStorage.clear();
  fx.data.history = runs; fx.data.runError = { runId: "r3", text: "run_not_found" }; render("runs");
  const line = node.querySelector('[data-cleanup-run="r3"] [data-cleanup-run-failed="r3"]');
  expect(line?.textContent).toBe("无法读取这条清理记录的详情：run_not_found");
  expect(node.querySelector("[data-cleanup-run-failed-away]")).toBeNull();
  // r22 is on page 2 of 20: the bar says it, with the record.
  fx.data.runError = { runId: "r22", text: "run_not_found" }; render("runs");
  expect(node.querySelector("[data-cleanup-run=\"r22\"]")).toBeNull();
  expect(node.querySelector('[data-cleanup-run-failed-away="r22"]')).not.toBeNull();
  // Dismissing it is the controller's.
  act(() => node.querySelector<HTMLButtonElement>('[data-cleanup-run-failed-away="r22"] button[aria-label="list.dismiss"]')!.click());
  expect((fx.data.controller as { clearRunError: ReturnType<typeof vi.fn> }).clearRunError).toHaveBeenCalledOnce();
});

// Review c04570503 P2-3: reading the same record again drops its earlier failure, so a second failure is a new line,
// measured where it lands.
it("清理记录: reading a record again clears its earlier 详情 failure while it is read", async () => {
  const { CleanupController } = await import("../src/renderer/src/modules/storage/cleanupController");
  let release!: () => void;
  let calls = 0;
  const controller = new CleanupController({ storageCleanupRun: async () => { if (++calls === 2) await new Promise<void>((r) => { release = r; }); throw new Error("run_not_found"); } } as never);
  controller.start();
  await controller.loadRun("r1");
  expect(controller.getSnapshot().runError).toEqual({ runId: "r1", text: "run_not_found" });
  const again = controller.loadRun("r1");
  expect(controller.getSnapshot().runError).toBeNull();
  release();
  await again;
  expect(controller.getSnapshot().runError).toEqual({ runId: "r1", text: "run_not_found" });
});

// cutex 941a45d1: a long stock-tmp listing comes in batches (cleanable first), each a preview of its own.
describe("a paged stock-tmp preview", () => {
  const stock = (extra: Partial<StorageCleanupPreview>) => plan({ action: "stock-tmp", risk: "high", complete: false, partialReason: "item_limit", ...extra });
  const controller = () => fx.data.controller as Record<string, ReturnType<typeof vi.fn>>;
  it("says which batch this is and continues with the next one on request", () => {
    fx.data.controller = { ...(fx.data.controller as object), continuePreview: vi.fn() };
    fx.data.preview = stock({ nextCursor: "c1", moreEligible: true }); fx.data.previewPage = 1; render();
    const notice = node.querySelector<HTMLElement>("[data-cleanup-partial]")!;
    expect(notice.getAttribute("data-cleanup-page")).toBe("1");
    expect(notice.textContent).toContain("第 1 批"); expect(notice.textContent).toContain("能清理的排在前面");
    expect(notice.textContent).not.toContain("缩小");
    const next = notice.querySelector<HTMLButtonElement>("[data-cleanup-continue]")!;
    expect(next.textContent).toBe("继续检查下一批");
    act(() => next.click());
    expect(controller().continuePreview).toHaveBeenCalledOnce();
    expect(controller().execute).not.toHaveBeenCalled();
  });
  it("says when nothing that follows can be cleaned, and when the listing has ended", () => {
    fx.data.controller = { ...(fx.data.controller as object), continuePreview: vi.fn() };
    fx.data.preview = stock({ nextCursor: "c2", moreEligible: false }); fx.data.previewPage = 2; render();
    let notice = node.querySelector<HTMLElement>("[data-cleanup-partial]")!;
    expect(notice.textContent).toContain("第 2 批"); expect(notice.textContent).toContain("后面的项目都不能清理");
    expect(notice.querySelector("[data-cleanup-continue]")?.textContent).toBe("查看其余项目");
    fx.data.preview = stock({ previewId: "last" }); fx.data.previewPage = 3; render();
    notice = node.querySelector<HTMLElement>("[data-cleanup-partial]")!;
    expect(notice.textContent).toContain("第 3 批：已经检查到最后");
    expect(notice.querySelector("[data-cleanup-continue]")).toBeNull();
  });
  it("cannot continue while a cleanup runs or a batch loads", () => {
    fx.data.controller = { ...(fx.data.controller as object), continuePreview: vi.fn() };
    fx.data.preview = stock({ nextCursor: "c1", moreEligible: true }); fx.data.loading = true; render();
    expect(node.querySelector<HTMLButtonElement>("[data-cleanup-continue]")!.disabled).toBe(true);
  });
});

// Review b87b8d8fb P3-3: the button is replaced while the next batch loads; the keyboard lands on the new batch's notice.
it("puts the focus on the next batch's notice after 继续检查", () => {
  const stock = (extra: Partial<StorageCleanupPreview>) => plan({ action: "stock-tmp", risk: "high", complete: false, ...extra });
  fx.data.controller = { ...(fx.data.controller as object), continuePreview: vi.fn() };
  fx.data.preview = stock({ nextCursor: "c1", moreEligible: true }); fx.data.previewPage = 1; render();
  const next = node.querySelector<HTMLButtonElement>("[data-cleanup-continue]")!;
  next.focus(); act(() => next.click());
  // While it loads the shown batch goes away.
  fx.data.preview = null; fx.data.loading = true; render();
  fx.data.preview = stock({ previewId: "batch-2", nextCursor: "c2", moreEligible: false }); fx.data.previewPage = 2; fx.data.loading = false; render();
  const notice = node.querySelector<HTMLElement>("[data-cleanup-partial]")!;
  expect(notice.getAttribute("data-cleanup-page")).toBe("2");
  expect(document.activeElement).toBe(notice);
  // Only once: a later re-render or a fresh first batch leaves the focus alone.
  next.blur?.(); (document.activeElement as HTMLElement | null)?.blur();
  fx.data.preview = stock({ previewId: "fresh", nextCursor: "c1", moreEligible: true }); fx.data.previewPage = 1; render();
  expect(document.activeElement).toBe(document.body);
});
