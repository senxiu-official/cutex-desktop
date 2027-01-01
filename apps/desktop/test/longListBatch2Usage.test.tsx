// @vitest-environment jsdom
// Long lists, batch 2 (owner 2026-12-19, docs/ui/long-list.md §3 rule 4; list inventory section 2, item 19): 用量 › 额度
// is the page's list — past 20 accounts with gauges it is paged (每页 20 / 50 / 100 / 全部).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const names = Array.from({ length: 24 }, (_, i) => `acct-${String(i + 1).padStart(2, "0")}`);
const fx = vi.hoisted(() => {
  const gauge = { id: "5h", label: "5h", kind: "window", remainingPercent: 50, balance: null, resetAt: null, windowLabel: null, observedAt: 1_800_000_000, stale: false };
  const state = { quotas: {} as Record<string, unknown[]>, load: async () => {}, gauge };
  return state;
});
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ locale: "en", t: (key: string, p?: object) => (p ? `${key} ${JSON.stringify(p)}` : key) }) }));
vi.mock("../src/renderer/src/lib/settingsView", async (original) => ({ ...(await original<object>()), useKnownProfiles: () => names }));
vi.mock("../src/renderer/src/lib/targetHost", async (original) => ({
  ...(await original<object>()),
  useTargetHostId: () => "local",
  useTargetQuotas: () => fx.quotas,
  useTargetLoadQuota: () => fx.load,
}));
vi.mock("../src/renderer/src/lib/useHostScope", async (original) => ({ ...(await original<object>()), useHostScope: () => ({ host: () => ({ label: "EVA" }) }) }));

const { Quotas } = await import("../src/renderer/src/modules/usage/UsagePage");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  localStorage.clear();
  fx.quotas = Object.fromEntries(names.map((n) => [n, [fx.gauge]]));
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => { act(() => root.unmount()); box.remove(); });
const shown = () => [...new Set(box.textContent!.match(/acct-\d\d/g) ?? [])];

it("24 accounts with gauges: 20 on the first page, the other four on page 2", async () => {
  await act(async () => root.render(h(Quotas, { providers: null, settled: true })));
  expect(shown()).toHaveLength(20);
  expect(box.querySelector("[data-list-pager-range]")).not.toBeNull();
  act(() => box.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
  expect(shown()).toEqual(names.slice(20));
});

it("20 or fewer: every account and no pager", async () => {
  fx.quotas = Object.fromEntries(names.map((n, i) => [n, i < 6 ? [fx.gauge] : []]));
  await act(async () => root.render(h(Quotas, { providers: null, settled: true })));
  // The six with gauges; the rest report nothing and are named in one muted line.
  expect(shown().filter((n) => n <= "acct-06")).toHaveLength(6);
  expect(box.querySelector("[data-list-pager]")).toBeNull();
  expect(box.textContent).toContain("usage.noQuota");
});

// Review e86a1cf04 P2-4: the next page starts at the list's first card (the list scrolled past its top; jsdom has no
// layout, so it is stubbed).
it("the next page from the bottom: back to the list's start", async () => {
  const scrolled = vi.fn();
  Element.prototype.scrollIntoView = scrolled as never;
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = this.hasAttribute("data-list-top") ? -900 : 0;
    return { top, bottom: top + 10, height: 10, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  });
  await act(async () => root.render(h(Quotas, { providers: null, settled: true })));
  act(() => box.querySelector<HTMLButtonElement>("[data-list-page-next]")!.click());
  expect(scrolled.mock.contexts.map((el) => (el as Element).hasAttribute("data-list-top"))).toEqual([true]);
  rect.mockRestore();
});

// Review e86a1cf04 P3: many accounts without quota info are counted, their names on demand (not a paragraph on every page).
it("more than five accounts without quota info: a count, names on demand", async () => {
  fx.quotas = Object.fromEntries(names.map((n, i) => [n, i < 6 ? [fx.gauge] : []]));
  await act(async () => root.render(h(Quotas, { providers: null, settled: true })));
  const line = box.querySelector<HTMLElement>("[data-usage-no-quota]")!;
  expect(line.textContent).toContain('usage.noQuotaN {"n":18}');
  expect(line.textContent).not.toContain("acct-07");
  act(() => line.querySelector("button")!.click());
  expect(line.textContent).toContain("acct-07");
});

it("five or fewer without quota info: named", async () => {
  fx.quotas = Object.fromEntries(names.map((n, i) => [n, i < 20 ? [fx.gauge] : []]));
  await act(async () => root.render(h(Quotas, { providers: null, settled: true })));
  expect(box.querySelector("[data-usage-no-quota]")).toBeNull();
  expect(box.textContent).toContain("usage.noQuota {\"names\":\"acct-21");
});
