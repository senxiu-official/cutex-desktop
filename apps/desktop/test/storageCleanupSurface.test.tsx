// @vitest-environment jsdom
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StorageCleanupPreview } from "../src/shared/storageCleanup";
const fx = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));
vi.mock("../src/renderer/src/modules/storage/cleanupHooks", () => ({ useCleanup: () => fx.data }));
vi.mock("../src/renderer/src/store", () => ({ useApp: (select: (state: unknown) => unknown) => select({ hosts: { hosts: [{ id: "test", label: "Test host" }] } }) }));
vi.mock("../src/renderer/src/i18n", async () => {
  const [{ zhCN }, { en }, { zhHantCN }] = await Promise.all([
    import("../src/renderer/src/modules/storage/i18n"),
    import("../src/renderer/src/modules/storage/i18n.en"),
    import("../src/renderer/src/i18n/zh-Hant-CN"),
  ]);
  return { useI18n: () => {
    const locale = fx.data.locale ?? "zh-CN";
    const catalog = locale === "en" ? en : locale === "zh-Hant-CN" ? zhHantCN : zhCN;
    return { locale, t: (key: keyof typeof zhCN, vars: Record<string, unknown> = {}) => String(catalog[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? "")) };
  } };
});
vi.mock("../src/renderer/src/lib/time", () => ({ useNow: () => Date.now() }));
vi.mock("../src/renderer/src/lib/openOverlays", () => ({ useTrackOverlay: () => {} }));
vi.mock("../src/renderer/src/components/settings/Form", async () => ({
  Card: ({ children }: { children: ReactNode }) => h("div", null, children), SubPageRow: ({ title, summary, onOpen }: { title: ReactNode; summary?: ReactNode; onOpen(): void }) => h("button", { type: "button", "data-settings-subpage": "", onClick: onOpen }, title, summary), Segmented: () => null, TextInput: ({ value, onChange }: { value: string; onChange(v: string): void }) => h("input", { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),EmptyState: ({ children }: { children: React.ReactNode }) => h("p", null, children), SettingRow: ({ label, hint, children }: { label?: React.ReactNode; hint?: React.ReactNode; children?: React.ReactNode }) => h("div", null, label, hint, children), Select: ({ value, options, onChange, label, disabled }: { value: string; options: { value: string; label: string }[]; onChange(v: string): void; label?: string; disabled?: boolean }) => h("select", { "aria-label": label, value, disabled, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }, options.map((o) => h("option", { key: o.value, value: o.value }, o.label))), SettingsGroup: ({ children }: any) => children, SettingsEffectCard: ({ children }: any) => children,  Button: (await import("../src/renderer/src/components/ReasonButton")).ReasonButton, ErrorNote: ({ children }: { children: React.ReactNode }) => h("p", { role: "alert" }, children), Section: ({ title, hint, actions, children }: { title?: string; hint?: string; actions?: React.ReactNode; children: React.ReactNode }) => h("section", null, h("h2", null, title), hint && h("p", null, hint), actions, children) }));
const { CleanupSection } = await import("../src/renderer/src/modules/storage/CleanupSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
let unmount = () => {};
beforeEach(() => { fx.data = { hostId: "test", supported: true, connected: true, allowed: true, preview: null, selected: [], run: null, history: [], error: null, historyError: null, pending: null, loading: false, executing: false, historyLoading: false, controller: { clearPreview: vi.fn(), preview: vi.fn(), select: vi.fn(), execute: vi.fn(), retry: vi.fn(), loadHistory: vi.fn(), loadRun: vi.fn() } }; });
afterEach(() => { unmount(); document.body.innerHTML = ""; vi.useRealTimers(); });
function mount(view?: "items") { const node = document.createElement("div"); document.body.append(node); const root = createRoot(node); const render = () => act(() => root.render(h(CleanupSection, { view }))); render(); unmount = () => act(() => root.unmount()); return { node, render }; }
function plan(action: StorageCleanupPreview["action"]): StorageCleanupPreview { return { previewId: "preview", action, risk: ["old-logs", "vacuum"].includes(action) ? "medium" : "high", expiresAt: new Date(Date.now() + 600000).toISOString(), freeableBytes: 10, items: [{ id: "a", path: "backups/a", eligible: true, bytes: 10, files: 1, mtime: null, reason: "old", code: null }] }; }
const button = (text: string) => [...document.querySelectorAll("button")].find((node) => node.textContent === text)!;
describe("storage cleanup confirmation surfaces", () => {
  it("only offers category previews on an upgraded host and carries the recovery window", () => {
    const { render } = mount();
    expect(document.querySelector("[data-category-preview]")).toBeNull();
    Object.assign(fx.data, { categories: true });
    render();
    expect(document.querySelectorAll("[data-category-preview]")).toHaveLength(3);
    const age = [...document.querySelectorAll("select")].find(el => [...el.options].map(o => o.value).join() === "14,30,90")!;
    expect(age.value).toBe("30");
    act(() => { age.value = "90"; age.dispatchEvent(new Event("change", { bubbles: true })); });
    act(() => document.querySelector<HTMLButtonElement>('[data-category-preview="history-reverts"]')!.click());
    const controller = fx.data.controller as { preview: ReturnType<typeof vi.fn>; execute: ReturnType<typeof vi.fn> };
    expect(controller.preview).toHaveBeenCalledWith({ action: "history-reverts", olderThanDays: 90 });
    expect(controller.execute).not.toHaveBeenCalled();
  });
  it("sorts only the current preview and names the selected revert on confirmation", () => {
    const p = plan("history-reverts");
    p.items = ["Zed", "Bob", "Ada"].map((agentName, i) => ({
      ...p.items[0]!, id: String(i), path: "backup/" + i, agentName, bytes: [2, 9, 5][i]!,
      mtime: "2026-01-0" + (i + 1) + "T00:00:00Z", revertId: "revert-" + i,
      beforeTurnId: "turn-" + i, revertedAt: "2026-01-01T00:00:00Z", removedTurns: 2,
    }));
    Object.assign(fx.data, { categories: true, preview: p, selected: ["0"] });
    mount("items");
    expect(document.querySelector("[data-cleanup-preview]")?.textContent).toContain("保留当前会话和回滚记录");
    expect(document.body.textContent).not.toContain("storage.cleanup.storage.cleanup.");
    const first = () => document.querySelector("[data-revert-id]")?.getAttribute("data-revert-id");
    const order = document.querySelector('select[aria-label="排序方式"]') as HTMLSelectElement;
    expect(first()).toBe("revert-1");
    for (const [sort, expected] of [["sortOwner", "revert-2"], ["sortTime", "revert-0"]] as const) {
      act(() => { order.value = sort; order.dispatchEvent(new Event("change", { bubbles: true })); });
      expect(first()).toBe(expected);
    }
    act(() => button("核对待删除的数据…").click());
    const modal = document.querySelector("dialog")!;
    expect(modal.textContent).toContain("turn-0");
    expect(modal.textContent).not.toContain("turn-1");
    expect((fx.data.controller as { execute: ReturnType<typeof vi.fn> }).execute).not.toHaveBeenCalled();
  });
  it("omits recent copies from the preview list and keeps other protected copies visible", () => {
    const p = plan("history-reverts");
    p.items = [
      { ...p.items[0]!, code: "recent", eligible: false, path: "retain/recent" },
      { ...p.items[0]!, id: "offline", code: "runtime_claim", eligible: false, path: "retain/busy" },
    ];
    Object.assign(fx.data, { categories: true, preview: p });
    mount("items");
    expect(document.body.textContent).not.toContain("retain/recent");
    expect(document.body.textContent).toContain("retain/busy");
    expect(document.querySelector<HTMLInputElement>("[data-cleanup-items] input[type=checkbox]")?.disabled).toBe(true);
  });
  it("explains an unverifiable deletion without displaying the host's raw reason and disables selection", () => {
    const p = plan("orphan-homes");
    p.items = [{ ...p.items[0]!, eligible: false, code: "deletion_unverified", reason: "raw sample" }];
    Object.assign(fx.data, { preview: p });
    mount("items");
    const row = document.querySelector('[data-cleanup-item="deletion_unverified"]')!;
    expect(row.textContent).toContain("只对应一条已完成的会话删除记录");
    expect(row.textContent).not.toContain("raw sample");
    expect(row.closest("label")?.querySelector("input")?.disabled).toBe(true);
    expect(button("核对待删除的数据…").getAttribute("aria-disabled")).toBe("true");
  });
  it("separates retained Native paths before pagination and only selects visible eligible paths", () => {
    const p = plan("native-cache");
    const item = p.items[0]!;
    const mtime = "2026-12-18T00:00:00Z";
    p.items = [
      ...Array.from({ length: 24 }, (_, i) => ({ ...item, id: "r" + i, path: "runtime/light/agents/" + i + "/cache", bytes: 100, eligible: false, mtime, code: "runtime_claim" })),
      { ...item, id: "missing", path: "unknown/.tmp", code: "native_owner_missing", eligible: false, bytes: 0 },
      { ...item, path: "verified/cache", mtime },
    ];
    Object.assign(fx.data, { categories: true, preview: p });
    const { node, render } = mount("items");
    const kept = node.querySelector<HTMLDetailsElement>("[data-native-kept]")!;
    expect(kept.open).toBe(false);
    expect(node.querySelector("[data-cleanup-items]")!.compareDocumentPosition(kept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(kept.querySelector("summary")?.textContent).toBe("已保留 25 项");
    expect(kept.querySelector("input[type=checkbox]")).toBeNull();
    expect(node.querySelector("[data-native-summary]")?.textContent).toContain("本次可清理 10 B，至少保留 2.3 KiB");
    expect(node.querySelector("[data-native-summary]")?.textContent).toContain("仍在使用或没有会话登记");
    expect(node.textContent).toContain("有 1 项尚未统计大小");
    expect(node.querySelectorAll("input[type=checkbox]")).toHaveLength(1);
    const review = button("核对待删除的数据…");
    expect(review.getAttribute("data-tip")).toContain("请先勾选");
    act(() => review.click());
    expect(document.querySelector("dialog")).toBeNull();
    fx.data.selected = ["a", "missing"]; render();
    act(() => review.click());
    expect(document.querySelector("dialog")?.textContent).toContain("verified/cache");
    expect(document.querySelector("dialog")?.textContent).not.toContain("unknown/.tmp");
  });
  it("explains an all-retained last Native preview and never offers a checkbox for it", () => {
    const p = plan("native-cache");
    p.complete = false;
    p.freeableBytes = 0;
    p.items = [{ ...p.items[0]!, eligible: false, bytes: 0, code: "owner_unknown" }];
    Object.assign(fx.data, { categories: true, preview: p, previewPage: 2 });
    const { node } = mount("items");
    expect(node.querySelector("input[type=checkbox]")).toBeNull();
    expect(node.textContent).toContain("保留 1 项");
    expect(node.textContent).toContain("已到列表末尾");
    expect(node.textContent).not.toContain("第 2 批");
    expect(node.textContent).not.toContain("回滚完成状态");
    const advice = node.querySelector("[data-native-retention-advice]")?.textContent;
    expect(advice).toBe("应用无法确认这些目录可以安全删除，会保留。升级主机后端后可重新预览。");
    expect(advice).not.toContain("继续检查");
    expect(button("核对待删除的数据…").getAttribute("data-tip")).toBe(advice);
    act(() => button("从头检查").click());
    expect((fx.data.controller as { preview: ReturnType<typeof vi.fn> }).preview).toHaveBeenCalledWith({ action: "native-cache" });
  });
  it.each([
    [["native_owner_missing"], "升级主机后端后可重新预览", true],
    [["native_config_unverified"], "升级主机后端后可重新预览", true],
    [["native_config_unverified", "native_owner_missing", "owner_unknown"], "升级主机后端后可重新预览", true],
    [["session_reference"], "解除引用后可重新预览", true],
    [["runtime_claim", "native_owner_missing"], "下线后重新预览", true],
    [["protected_content"], "展开已保留", false],
  ] as const)("keeps visible Native guidance in sync with the button for %j", (codes, message, retry) => {
    const p = plan("native-cache");
    p.items = codes.map((code, i) => ({ ...p.items[0]!, id: String(i), eligible: false, bytes: 0, code }));
    p.freeableBytes = 0;
    Object.assign(fx.data, { categories: true, preview: p });
    const { node } = mount("items");
    const advice = node.querySelector("[data-native-retention-advice]")?.textContent;
    expect(advice).toContain(message);
    expect(advice).not.toContain("一直保留");
    expect(advice).not.toContain("。 ");
    expect(advice?.includes("重新预览")).toBe(retry);
    expect(button("核对待删除的数据…").getAttribute("data-tip")).toBe(advice);
  });
  it.each([
    ["zh-CN", "升级主机后端后可重新预览。缓存仍在使用。", "。请继续检查其余项目。"],
    ["zh-Hant-CN", "升級主機後端後可重新預覽。緩存仍在使用。", "。請繼續檢查其餘項目。"],
    ["en", "after upgrading the host backend. The cache is in use.", ". Continue checking the remaining items."],
  ])("joins mixed reasons and points to remaining Native results in %s", (locale, joined, next) => {
    const p = plan("native-cache");
    p.items = ["owner_unknown", "runtime_claim"].map((code) => ({ ...p.items[0]!, id: code, eligible: false, code }));
    p.freeableBytes = 0;
    p.nextCursor = "next";
    Object.assign(fx.data, { categories: true, locale, preview: p });
    const { node } = mount("items");
    const advice = node.querySelector("[data-native-retention-advice]")?.textContent;
    expect(advice).toContain(joined);
    expect(advice).toContain(next);
    expect(node.querySelector("[data-cleanup-preview] button[aria-disabled=true]")?.getAttribute("data-tip")).toBe(advice);
  });
  it("points to taking the session offline when only busy Native data remains", () => {
    const p = plan("native-cache");
    p.freeableBytes = 0;
    p.items = [{ ...p.items[0]!, eligible: false, code: "runtime_claim" }];
    Object.assign(fx.data, { categories: true, preview: p });
    mount("items");
    expect(button("核对待删除的数据…").getAttribute("data-tip")).toContain("下线后重新预览");
  });
  it("warns before deleting an entire orphan home and lists only the checked directories", () => {
    const p = plan("orphan-homes");
    p.items = [
      { ...p.items[0]!, path: "runtime/light/agents/selected" },
      { ...p.items[0]!, path: "runtime/light/agents/retained", id: "b" },
    ];
    Object.assign(fx.data, { preview: p, selected: ["a"] });
    mount("items");
    const warning = "整个目录，包括其中的生成图片和其他会话历史";
    expect(document.querySelector("[data-cleanup-preview]")?.textContent).toContain(warning);
    act(() => button("核对待删除的数据…").click());
    const dialog = document.querySelector("dialog")!;
    expect(dialog.textContent).toContain(warning);
    expect(dialog.textContent).toContain("runtime/light/agents/selected");
    expect(dialog.textContent).not.toContain("runtime/light/agents/retained");
  });
  it("shows each preview before execution and requires exact typed high-risk confirmation", () => {
    fx.data.preview = plan("retired-homes"); fx.data.selected = ["a"]; const { render } = mount("items"); // the candidates sub-page (长列表 batch 1)
    expect(document.body.textContent).toContain("backups/a"); expect(document.body.textContent).toContain("预计释放 10 B");
    act(() => button("核对待删除的数据…").click()); expect(document.querySelector("dialog[open]")).not.toBeNull(); expect(document.body.textContent).toContain("仍能恢复");
    const execute = (fx.data.controller as { execute: ReturnType<typeof vi.fn> }).execute;
    const submit = () => document.querySelector<HTMLButtonElement>("dialog button:last-child")!;
    expect(submit().disabled).toBe(true); expect(execute).not.toHaveBeenCalled();
    const input = document.querySelector<HTMLInputElement>("dialog input")!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "删除"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    // React's change handler is exercised through its controlled input event path.
    if (submit().disabled) act(() => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(submit().disabled).toBe(false); act(() => submit().click()); expect(execute).toHaveBeenCalledWith("删除", expect.any(Array)); // with the candidates on screen (review d1124d583 P1)
    act(() => button("核对待删除的数据…").click()); fx.data.allowed = false; render(); expect(document.querySelector("dialog")).toBeNull();
  });
  it("medium vacuum uses two explicit clicks and does not ask to delete records", () => {
    vi.useFakeTimers(); fx.data.preview = plan("vacuum"); fx.data.selected = ["a"]; mount("items");
    const execute = (fx.data.controller as { execute: ReturnType<typeof vi.fn> }).execute;
    act(() => button("压缩 1 个数据库").click()); expect(execute).not.toHaveBeenCalled(); expect(document.querySelector(".armed-countdown")).not.toBeNull();
    act(() => button("再左键点击一次：压缩 1 个数据库").click()); expect(execute).toHaveBeenCalledOnce(); expect(document.querySelector("dialog")).toBeNull();
  });
  it("hides unsupported actions, respects owner admission, and reports changed data as skipped", () => {
    fx.data.supported = false; const { node, render } = mount(); expect(node.textContent).toBe("");
    fx.data.supported = true; fx.data.allowed = false; fx.data.run = { runId: "run", state: "completed", freedBytes: 0, items: [{ id: "a", path: "a", state: "deleted", outcome: "deleted", freedBytes: 0, reason: "changed", code: "changed", retainedPath: "runtime/storage/trash/a" }] }; render();
    expect(button("预览清理")).toBeUndefined(); expect(node.querySelector('[data-cleanup-outcome="skipped"]')).not.toBeNull(); expect(node.textContent).toContain("保留原数据"); expect(node.textContent).toContain("runtime/storage/trash/a");
  });
  it("shows durable worker pause reasons in both the selected result and history, then clears recovered errors", () => {
    const paused = { runId: "paused", state: "running", freedBytes: 0, items: [], error: "cleanup paused: busy root state" };
    fx.data.run = paused; fx.data.history = [paused]; const { node, render } = mount();
    expect(node.querySelector('[role="alert"]')?.textContent).toContain(paused.error);
    expect(node.textContent?.split(paused.error).length).toBe(3);
    const recovered = { ...paused, error: undefined, state: "completed" }; fx.data.run = recovered; fx.data.history = [recovered]; render();
    expect(node.querySelector('[role="alert"]')).toBeNull(); expect(node.textContent).not.toContain(paused.error);
  });

});
describe("storage cleanup history empty state", () => {
  const text = () => document.body.textContent ?? "";
  it("shows no-records only after a successful empty read", () => {
    fx.data.historyLoaded = true; mount();
    expect(text()).toContain("未列出清理记录");
  });
  it("does not claim no records when the read failed or has not succeeded yet", () => {
    fx.data.historyLoaded = true; fx.data.historyError = "connection refused"; const { render } = mount();
    expect(text()).toContain("connection refused"); expect(text()).not.toContain("未列出清理记录");
    fx.data.historyLoaded = false; fx.data.historyError = null; render();
    expect(text()).not.toContain("未列出清理记录");
  });
});
