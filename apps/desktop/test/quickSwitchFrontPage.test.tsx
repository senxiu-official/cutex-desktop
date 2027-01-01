// @vitest-environment jsdom
// Ctrl+K lists 「个人助理 › 要闻」 only where the 个人助理 page can open: not on a host without personal assistants, whose
// page is hidden or shown as unavailable (review of the front-page name, P3-B).
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import type { QsItem } from "../src/renderer/src/modules/quick-switch/model";

const f = vi.hoisted(() => ({ pages: [] as { mode: string; item: { id: string } }[], opened: [] as unknown[][] }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string) => k, locale: "zh-CN" }) }));
vi.mock("../src/renderer/src/lib/scopedSidebarView", () => {
  const scoped = { scope: { hosts: [], focus: "local", showHostMarks: false }, model: { groups: [], chats: [] }, hosts: [], stateOf: () => "live" };
  const attention = { signals: new Map() };
  return { useScopedSidebar: () => scoped, useScopedAttention: () => attention };
});
vi.mock("../src/renderer/src/lib/hostScope", () => ({ hostData: () => null, resolveHostScope: () => ({ hosts: [] }) }));
vi.mock("../src/renderer/src/lib/lazyPage", () => ({ preloadPage() {} }));
vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign((fn: (s: object) => unknown) => fn({}), { getState: () => ({}) }), featuresOf: () => new Set() }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: {} }));
vi.mock("../src/renderer/src/modules/react", () => ({ useSlot: (slot: string) => (slot === "main.page" ? f.pages : []) }));
vi.mock("../src/renderer/src/modules/quick-switch/shelfPages", () => ({ readShelfPages: () => [] }));
vi.mock("../src/renderer/src/lib/sideActions", () => ({ newPage: () => {} }));
vi.mock("../src/renderer/src/lib/paOpen", () => ({ openPaSurface: (...args: unknown[]) => void f.opened.push(args) }));
import { usePaletteItems } from "../src/renderer/src/modules/quick-switch/useItems";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { f.opened.length = 0; });

async function frontPage(pages: typeof f.pages): Promise<QsItem | undefined> {
  f.pages = pages;
  let items: QsItem[] = [];
  const Probe = () => { items = usePaletteItems().items; return null; };
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(h(Probe)));
  await act(async () => root.unmount());
  expect(items.some((i) => i.id === "shelf:new")).toBe(true); // the list itself was built
  return items.find((i) => i.id === "page:personal-assistants.page:today");
}
const PAGE = { id: "personal-assistants.page" };

it("is listed where the page shows, and opens its first tab in the main area", async () => {
  const item = await frontPage([{ mode: "show", item: PAGE }]);
  expect(item?.kind).toBe("page");
  void (item!.target as { run(): void }).run();
  expect(f.opened).toEqual([["main", { tab: "today" }]]);
});

it.each([
  ["hidden", [{ mode: "show", item: { id: "services.page" } }]],
  ["shown as unavailable", [{ mode: "disabled", item: PAGE }]],
])("is absent on a host without personal assistants: the page is %s", async (_name, pages) => {
  expect(await frontPage(pages)).toBeUndefined();
});
