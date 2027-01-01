// @vitest-environment jsdom
// A gutter popover's owner size (owner 2026-12-14, 「备忘的快速 UI 不能调整大小」; lib/gutterPopoverSize,
// components/gutter/GutterPopover): clamped, grown on the free sides, kept per window and per item, forgettable.
import { createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GutterPopover } from "../src/renderer/src/components/gutter/GutterPopover";
import type { GutterEntry } from "../src/renderer/src/lib/gutterItems";
import { clampPopoverHeight, clampPopoverWidth, draggedSize, POPOVER_RESIZE_MAX_WIDTH, POPOVER_RESIZE_MIN_HEIGHT, POPOVER_RESIZE_MIN_WIDTH, POPOVER_RESIZE_STEP, popoverSizeKey, setPopoverSize, usePopoverSizes } from "../src/renderer/src/lib/gutterPopoverSize";
import { DeskContext } from "../src/renderer/src/lib/deskContext";
import { I18nProvider } from "../src/renderer/src/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  localStorage.clear();
  usePopoverSizes.setState({ sizes: {} });
});

describe("popover size limits", () => {
  it("clamps the width to the limits and the viewport, the height to the room", () => {
    expect(clampPopoverWidth(100, 1600)).toBe(POPOVER_RESIZE_MIN_WIDTH);
    expect(clampPopoverWidth(5000, 1600)).toBe(POPOVER_RESIZE_MAX_WIDTH);
    expect(clampPopoverWidth(5000, 500)).toBe(484);
    expect(clampPopoverHeight(10, 600)).toBe(POPOVER_RESIZE_MIN_HEIGHT);
    expect(clampPopoverHeight(900, 600)).toBe(600);
  });

  it("grows on the side away from the anchored edge and the trigger", () => {
    const start = { width: 400, height: 300 };
    expect(draggedSize(start, { dx: 50, dy: 40 }, { side: "left", direction: "down" })).toEqual({ width: 450, height: 340 });
    expect(draggedSize(start, { dx: -50, dy: -40 }, { side: "right", direction: "up" })).toEqual({ width: 450, height: 340 });
  });

  it("keeps sizes per window and item in localStorage, forgets on reset, drops the oldest past the cap", () => {
    setPopoverSize("main", "a", { width: 500, height: null });
    setPopoverSize("desk-1", "a", { width: 600, height: 400 });
    const stored = JSON.parse(localStorage.getItem("cutex.gutterPopoverSize.v1")!);
    expect(stored[popoverSizeKey("main", "a")]).toEqual({ width: 500, height: null });
    expect(stored[popoverSizeKey("desk-1", "a")]).toEqual({ width: 600, height: 400 });
    setPopoverSize("main", "a", null);
    expect(usePopoverSizes.getState().sizes[popoverSizeKey("main", "a")]).toBeUndefined();
    for (let i = 0; i < 60; i++) setPopoverSize("main", `i${i}`, { width: 400, height: null });
    const keys = Object.keys(usePopoverSizes.getState().sizes);
    expect(keys).toHaveLength(48);
    expect(keys).not.toContain(popoverSizeKey("desk-1", "a"));
    expect(keys.at(-1)).toBe(popoverSizeKey("main", "i59"));
  });
});

describe("GutterPopover resizing", () => {
  let root: Root | null = null;
  let anchor: HTMLElement;
  const entry = { moduleId: "m", item: { id: "m.list", side: "left", order: 1, titleKey: "gutter.more", icon: () => null, Body: ({ width }: { width: number }) => h("p", { "data-body-width": width }, "body") } } as unknown as GutterEntry;
  const draw = (desk: string | null = null) =>
    act(() => {
      root = createRoot(document.body.appendChild(document.createElement("div")));
      root.render(h(I18nProvider, null, h(DeskContext.Provider, { value: desk }, h(GutterPopover, { entry, hostId: "h", sessionId: "s", side: "left", anchor, edge: 24, top: 32, width: 380, direction: "down", close: () => {} }))));
    });
  const pop = () => document.querySelector<HTMLElement>('[data-gutter-popover="m.list"]')!;
  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    anchor = document.body.appendChild(document.createElement("div"));
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
  });

  it("stays open for a press on the app toast (撤销 of a 备忘 完成 brings the row back in it); closes for a press elsewhere", () => {
    const close = vi.fn();
    act(() => {
      root = createRoot(document.body.appendChild(document.createElement("div")));
      root.render(h(I18nProvider, null, h(DeskContext.Provider, { value: null }, h(GutterPopover, { entry, hostId: "h", sessionId: "s", side: "left", anchor, edge: 24, top: 32, width: 380, direction: "down", close }))));
    });
    const toast = document.body.appendChild(document.createElement("div"));
    toast.setAttribute("data-shelf-toast", "");
    const undo = toast.appendChild(document.createElement("button"));
    undo.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(close).not.toHaveBeenCalled();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("offers a width edge, a height edge and the corner on the free sides; arrows resize and the size is kept for this window", () => {
    draw();
    expect(pop().style.width).toBe("380px");
    const x = pop().querySelector<HTMLElement>('[data-gutter-popover-resize="x"]')!;
    const y = pop().querySelector<HTMLElement>('[data-gutter-popover-resize="y"]')!;
    expect(x.getAttribute("role")).toBe("separator");
    expect(x.className).toContain("right-0");
    expect(y.className).toContain("bottom-0");
    expect(pop().querySelector('[data-gutter-popover-resize="xy"]')?.className).toContain("cursor-nwse-resize");
    act(() => x.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(pop().style.width).toBe(`${380 + POPOVER_RESIZE_STEP}px`);
    expect(pop().querySelector("[data-body-width]")?.getAttribute("data-body-width")).toBe(String(380 + POPOVER_RESIZE_STEP));
    expect(usePopoverSizes.getState().sizes[popoverSizeKey("main", "m.list")]).toEqual({ width: 380 + POPOVER_RESIZE_STEP, height: null });
    act(() => root?.unmount());
    root = null;
    // Another window (a desk) keeps its own: the default here.
    draw("desk-2");
    expect(pop().style.width).toBe("380px");
  });

  it("double-click forgets the size", () => {
    setPopoverSize("main", "m.list", { width: 520, height: 300 });
    draw();
    expect(pop().style.width).toBe("520px");
    expect(pop().style.height).toBe("300px");
    act(() => pop().querySelector<HTMLElement>('[data-gutter-popover-resize="x"]')!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(pop().style.width).toBe("380px");
    expect(pop().style.height).toBe("");
  });
});

// Review 2026-12-18 P3: from the folded quick bar's list, Esc put focus on the page (the list goes with the popover).
describe("GutterPopover focus on close", () => {
  it("returns to the folded quick-bar button when its trigger sat in the folded list; else to the trigger", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1400 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    const entry = { moduleId: "m", item: { id: "m.list", side: "left", order: 1, titleKey: "gutter.more", icon: () => null, Body: () => h("p", null, "body") } } as unknown as GutterEntry;
    const wrap = document.body.appendChild(document.createElement("div"));
    wrap.innerHTML = `<div data-gutter-top="left"><button data-gutter-top-compact="">folded</button></div><div data-gutter-top-menu="left"><div data-anchor=""><button>trigger</button></div></div>`;
    const anchor = wrap.querySelector<HTMLElement>("[data-anchor]")!;
    let closed = 0;
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root.render(h(I18nProvider, null, h(GutterPopover, { entry, hostId: "h", sessionId: "s", side: "left", anchor, edge: 24, top: 32, width: 380, direction: "down", close: () => void closed++ }))));
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(closed).toBe(1);
    expect(document.activeElement).toBe(wrap.querySelector("[data-gutter-top-compact]"));
    // A trigger in the bar itself: focus back on it.
    const plain = document.body.appendChild(document.createElement("div"));
    plain.innerHTML = "<button>own</button>";
    act(() => root.render(h(I18nProvider, null, h(GutterPopover, { entry, hostId: "h", sessionId: "s", side: "left", anchor: plain, edge: 24, top: 32, width: 380, direction: "down", close: () => void closed++ }))));
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(plain.querySelector("button"));
    act(() => root.unmount());
    document.body.innerHTML = "";
  });
});
