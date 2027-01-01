// @vitest-environment jsdom
// 会话中的表格 (owner 2026-12-15; 原地展开, not fullscreen): UiPrefs.chatTables — capped (default: streamdown's height cap, a cut-off table has
// its own 展开 / 收起 that opens only it, as a manual layout toggle that keeps its button in place) or expanded (no cap,
// no buttons). Documents (side preview) stay uncapped without buttons.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: { openExternal: () => Promise.resolve() }, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/react", async (original) => ({ ...(await original<object>()), useSlot: () => [], useModuleEnabled: () => false, useModulePref: (_m: string, _k: string, d: unknown) => [d, () => {}], useModuleStatuses: () => new Map() }));

const { Markdown } = await import("../src/renderer/src/components/Markdown");
const { getUiPrefs, setUiPref } = await import("../src/renderer/src/lib/prefs");
const { UserLayoutToggleContext } = await import("../src/renderer/src/lib/userLayoutToggle");
const { keepInPlace, tableCut } = await import("../src/renderer/src/lib/markdownTables");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TABLE = ["| a | b |", "| --- | --- |", ...Array.from({ length: 30 }, (_, i) => `| ${i} | row ${i} |`)].join("\n");
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });

// jsdom has no layout: a table's scroll box is "cut" while its wrapper is closed and the box carries a max-height.
const scrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
const clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
const isBox = (el: HTMLElement) => el.firstElementChild?.tagName === "TABLE";
const capped = (el: HTMLElement) => !!el.style.maxHeight && !el.closest("[data-table-open]");

let root: Root | null = null;
let host: HTMLDivElement;
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get(this: HTMLElement) { return isBox(this) ? 900 : 0; } });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get(this: HTMLElement) { return isBox(this) ? (capped(this) ? 300 : 900) : 0; } });
  setUiPref("chatTables", "capped");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  if (scrollHeight) Object.defineProperty(HTMLElement.prototype, "scrollHeight", scrollHeight);
  if (clientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", clientHeight);
  setUiPref("chatTables", "capped");
});

const render = async (props: Record<string, unknown> = {}, toggle = (update: () => void) => update()) => {
  act(() => root!.render(h(UserLayoutToggleContext.Provider, { value: toggle }, h(Markdown, { text: TABLE, ...props }))));
  await flush();
};
const wrapper = () => host.querySelector<HTMLElement>('[data-streamdown="table-wrapper"]')!;
const box = () => wrapper().querySelector<HTMLElement>("table")!.parentElement!;
const button = () => wrapper().querySelector<HTMLButtonElement>("[data-table-toggle] button");

describe("会话中的表格", () => {
  it("defaults to the height cap", () => {
    expect(getUiPrefs().chatTables).toBe("capped");
  });

  it("capped: a cut-off table gets 展开, which opens only that table as a manual layout toggle, and 收起", async () => {
    const toggle = vi.fn((update: () => void) => update());
    await render({}, toggle);
    expect(box().style.maxHeight).toBe("300px");
    expect(button()!.textContent).toBe("markdown.table.expandRows");
    expect(button()!.getAttribute("aria-expanded")).toBe("false");
    act(() => button()!.click());
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(wrapper().hasAttribute("data-table-open")).toBe(true);
    expect(button()!.textContent).toBe("markdown.table.collapse");
    act(() => button()!.click());
    expect(wrapper().hasAttribute("data-table-open")).toBe(false);
    // Closing measures again at once: the button stays (no frame without it).
    expect(button()!.textContent).toBe("markdown.table.expandRows");
  });

  it("expands in place only: streamdown's table toolbar keeps copy / download, no fullscreen", async () => {
    await render();
    const toolbar = wrapper().firstElementChild!;
    const labels = [...toolbar.querySelectorAll("button")].map((b) => b.getAttribute("title") ?? b.getAttribute("aria-label") ?? "");
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.some((l) => /fullscreen|全屏/i.test(l))).toBe(false);
    await render({ document: true });
    expect([...wrapper().firstElementChild!.querySelectorAll("button")].some((b) => /fullscreen|全屏/i.test(b.getAttribute("title") ?? ""))).toBe(false);
  });

  it("capped: a table the cap does not cut has no button", async () => {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get(this: HTMLElement) { return isBox(this) ? 200 : 0; } });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get(this: HTMLElement) { return isBox(this) ? 200 : 0; } });
    await render();
    expect(button()).toBeNull();
  });

  it("全部展开: no cap and no buttons; a document (side preview) is uncapped either way", async () => {
    setUiPref("chatTables", "expanded");
    await render();
    expect(box().style.maxHeight).toBe("");
    expect(button()).toBeNull();
    setUiPref("chatTables", "capped");
    await render({ document: true });
    expect(box().style.maxHeight).toBe("");
    expect(button()).toBeNull();
  });
});

describe("lib/markdownTables", () => {
  it("tableCut allows a pixel of rounding", () => {
    expect(tableCut({ scrollHeight: 301, clientHeight: 300 } as HTMLElement)).toBe(false);
    expect(tableCut({ scrollHeight: 340, clientHeight: 300 } as HTMLElement)).toBe(true);
  });

  it("keepInPlace scrolls the history back by however far the anchor moved", () => {
    const scroller = document.createElement("div");
    scroller.style.overflowY = "auto";
    const anchor = document.createElement("button");
    scroller.appendChild(anchor);
    document.body.appendChild(scroller);
    Object.defineProperty(scroller, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 500 });
    scroller.scrollTop = 100;
    let top = 300;
    anchor.getBoundingClientRect = () => ({ top }) as DOMRect;
    keepInPlace(anchor, () => { top = 852; });
    expect(scroller.scrollTop).toBe(652);
  });
});
