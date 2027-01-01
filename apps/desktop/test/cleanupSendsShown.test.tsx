// @vitest-environment jsdom
// 长列表 B review d1124d583 P1: a cleanup sends only what is ticked and on screen. With the preview paged on its sub-page (20 a page, 长列表 batch 1) and
// filterable, a candidate on a page not shown yet or hidden by the filter is never sent; the count on the button and the
// confirmation are that same set, and with nothing shown and ticked no request goes out at all. Asserted on the body the
// main process's storage API hands to the host (real CleanupController → main storageCleanupApi → recorded request).
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StorageCleanupPreview } from "../src/shared/storageCleanup";

vi.mock("../src/renderer/src/components/EntityIcon", () => import("./helpers/entityIconStub"));
const fx = vi.hoisted(() => ({ controller: null as unknown, sent: [] as { items: string[] }[], preview: null as unknown }));
vi.mock("../src/renderer/src/modules/storage/cleanupHooks", async () => {
  const { useSyncExternalStore: useStore } = await import("react");
  return {
    useCleanup: () => {
      const c = fx.controller as { subscribe(l: () => void): () => void; getSnapshot(): object };
      const data = useStore(c.subscribe, c.getSnapshot);
      return { ...data, controller: c, hostId: "test", supported: true, connected: true, allowed: true };
    },
  };
});
vi.mock("../src/renderer/src/store", () => {
  const state = { hosts: { hosts: [{ id: "test", label: "Test host" }] } };
  return { useApp: (select: (s: unknown) => unknown) => select(state), sidebarOf: () => null };
});
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ locale: "en", t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key}${JSON.stringify(vars)}` : key) }) }));
vi.mock("../src/renderer/src/lib/time", () => ({ useNow: () => Date.now() }));
vi.mock("../src/renderer/src/lib/openOverlays", () => ({ useTrackOverlay: () => {} }));
vi.mock("../src/renderer/src/components/settings/Form", () => ({
  Card: ({ children }: { children: ReactNode }) => h("div", null, children), SubPageRow: ({ title, summary, onOpen }: { title: ReactNode; summary?: ReactNode; onOpen(): void }) => h("button", { type: "button", "data-settings-subpage": "", onClick: onOpen }, title, summary), Segmented: () => null,
  EmptyState: ({ children }: { children: ReactNode }) => h("p", null, children),
  SettingRow: ({ label, children }: { label?: ReactNode; children?: ReactNode }) => h("div", null, label, children),
  Select: () => null,
  SettingsGroup: ({ children }: { children: ReactNode }) => children,
  Button: (props: object) => h("button", props),
  ErrorNote: ({ children }: { children: ReactNode }) => h("p", { role: "alert" }, children),
  Loading: () => null,
  Section: ({ title, actions, children }: { title?: string; actions?: ReactNode; children: ReactNode }) => h("section", null, h("h2", null, title), actions, children),
  TextInput: ({ value, onChange, label }: { value: string; onChange(v: string): void; label: string }) => h("input", { "aria-label": label, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
}));
const { CleanupSection } = await import("../src/renderer/src/modules/storage/CleanupSection");
const { CleanupController } = await import("../src/renderer/src/modules/storage/cleanupController");
const { storageCleanupApi } = await import("../src/main/storageCleanup");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const preview = (action: "old-logs" | "orphan-homes", n = 120): StorageCleanupPreview => ({
  previewId: "11111111-1111-4111-8111-111111111111", action, expiresAt: new Date(Date.now() + 600_000).toISOString(), risk: action === "old-logs" ? "medium" : "high", freeableBytes: 0, complete: true,
  items: Array.from({ length: n }, (_, i) => ({ id: ID(i + 1), path: `logs/f${i + 1}`, bytes: 1024, files: 1, mtime: null, eligible: true, code: "eligible", reason: i === 77 ? "special" : "old" })),
} as StorageCleanupPreview);

let unmount = () => {};
let box: HTMLDivElement;
beforeEach(() => { fx.sent = []; });
afterEach(() => { unmount(); document.body.innerHTML = ""; });

async function mount(p: StorageCleanupPreview) {
  const client = {
    request: vi.fn(async (method: string, path: string, init: { body: { items: string[]; requestId: string } }) => {
      if (path === "/v2/storage/cleanups/preview") return p;
      if (path === "/v2/storage/cleanups") { fx.sent.push(init.body); return { runId: "r", requestId: init.body.requestId, state: "completed", freedBytes: 0, items: [] }; }
      if (path.startsWith("/v2/storage/cleanups")) return { items: [] };
      throw new Error(path);
    }),
  };
  const api = storageCleanupApi(client as never);
  const controller = new CleanupController(api);
  fx.controller = controller;
  controller.start();
  box = document.createElement("div"); document.body.append(box);
  const root = createRoot(box);
  act(() => root.render(h(CleanupSection, { view: "items" })));
  unmount = () => act(() => root.unmount());
  await act(async () => { await controller.preview({ action: p.action, ...(p.action === "old-logs" ? { olderThanDays: 30 } : {}) }); });
}
const boxes = () => [...box.querySelectorAll<HTMLInputElement>("[data-cleanup-items] input[type=checkbox]")];
const filter = (value: string) => {
  const input = box.querySelector<HTMLInputElement>("[data-cleanup-items] [data-settings-list-filter] input")!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
};
const mediumButton = () => [...box.querySelectorAll<HTMLButtonElement>("button")].find((b) => /storage\.cleanup\.(delete|confirmMedium)\{/.test(b.textContent ?? "") && !b.closest("dialog"))!;
const confirmMedium = async () => { act(() => mediumButton().click()); await act(async () => { mediumButton().click(); }); };

it("first page only: the 100 candidates on other pages are not sent, and the count says 20", async () => {
  await mount(preview("old-logs"));
  expect(boxes()).toHaveLength(20);
  expect(mediumButton().textContent).toContain('"n":20');
  await confirmMedium();
  expect(fx.sent).toHaveLength(1);
  expect(fx.sent[0]!.items).toEqual(Array.from({ length: 20 }, (_, i) => ID(i + 1)));
});

it("every shown box unticked: the button is off and nothing is sent", async () => {
  await mount(preview("old-logs"));
  for (const b of boxes()) act(() => b.click());
  expect(mediumButton().disabled).toBe(true);
  expect(mediumButton().textContent).toContain('"n":0');
  await act(async () => { mediumButton().click(); });
  expect(fx.sent).toEqual([]);
});

it("filtered to one: only that one is sent; filtered to none: nothing is sent", async () => {
  await mount(preview("old-logs"));
  filter("special");
  expect(boxes()).toHaveLength(1);
  await confirmMedium();
  expect(fx.sent.map((r) => r.items)).toEqual([[ID(78)]]);
});

it("a filter matching nothing: the button is off, and an armed confirmation from before is dropped", async () => {
  await mount(preview("old-logs"));
  act(() => mediumButton().click());
  expect(mediumButton().textContent).toContain("storage.cleanup.confirmMedium");
  filter("nothing-at-all");
  expect(mediumButton().disabled).toBe(true);
  await act(async () => { mediumButton().click(); });
  expect(fx.sent).toEqual([]);
});

it("on the next page that page is what is sent, not the first; the typed 删除 dialog sends the shown, ticked set", async () => {
  await mount(preview("orphan-homes"));
  expect(boxes().every((b) => !b.checked)).toBe(true);
  act(() => boxes()[0]!.click()); // Must not be sent from the second page.
  act(() => box.querySelector<HTMLButtonElement>("[data-cleanup-items] [data-list-page-next]")!.click());
  expect(boxes()).toHaveLength(20);
  expect(boxes().every((b) => !b.checked)).toBe(true);
  act(() => { for (const b of boxes()) b.click(); });
  act(() => boxes()[0]!.click());
  act(() => [...box.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "storage.cleanup.confirm")!.click());
  const dialog = document.querySelector("dialog[data-cleanup-confirm]")!;
  expect(dialog.querySelector("h2")!.textContent).toContain('"n":19');
  const input = dialog.querySelector<HTMLInputElement>("input")!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "删除"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { [...dialog.querySelectorAll<HTMLButtonElement>("button")].at(-1)!.click(); });
  expect(fx.sent).toHaveLength(1);
  expect(fx.sent[0]!.items).toEqual(Array.from({ length: 19 }, (_, i) => ID(i + 22)));
});
