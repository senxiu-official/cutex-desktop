// @vitest-environment jsdom
// Popover fillAbove (owner 2026-12-17, the composer's 账号 / 额度 popover: 「这个可以点开的东西是不是完全没必要限高」): no
// 24rem cap, as tall as the room above its trigger (less the margins); it scrolls only when the window has no more room.
// Other popovers grow the same way from a 24rem floor (lib/roomAbove, owner 2026-12-18).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Popover } from "../src/renderer/src/components/Menu";
let el: HTMLDivElement, root: Root;
const realRect = HTMLElement.prototype.getBoundingClientRect;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let triggerTop = 800;
beforeEach(() => {
  el = document.createElement("div"); document.body.append(el); root = createRoot(el);
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 860 });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const top = this.matches("[data-popover]") ? 100 : triggerTop;
    return { top, bottom: top + 20, left: 600, right: 620, width: 20, height: 20, x: 600, y: top, toJSON: () => ({}) } as DOMRect;
  };
});
afterEach(() => { act(() => root.unmount()); el.remove(); HTMLElement.prototype.getBoundingClientRect = realRect; });
const open = (fillAbove?: boolean) => {
  act(() => root.render(h(Popover, { fillAbove, trigger: "Quota", children: () => h("p", null, "body") })));
  act(() => el.querySelector("button")!.click());
  return document.querySelector<HTMLElement>("[data-popover]")!;
};

it("fills the room above its trigger: no 24rem cap, still one scroll box", () => {
  triggerTop = 800;
  const p = open(true);
  expect(p.style.maxHeight).toBe(`${800 - 6 - 16}px`);
  expect(p.className).not.toContain("max-h-96");
  expect(p.className).toContain("overflow-y-auto");
});

it("a very short window: held to the window (scrolls inside), never below its floor", () => {
  triggerTop = 60;
  expect(open(true).style.maxHeight).toBe("144px");
});

// Owner 2026-12-18 (the composer's + menu cut at 24rem with the window empty above it): every upward popover grows
// into the room above its trigger; its old 24rem cap is only the floor (a trigger near the window's top keeps it).
it("default popovers grow into the room above too, scrolling only past it", () => {
  triggerTop = 800;
  const p = open();
  expect(p.style.maxHeight).toBe(`${800 - 6 - 16}px`);
  expect(p.className).not.toContain("max-h-96");
});

it("default popovers near the window's top keep their 24rem floor", () => {
  triggerTop = 120;
  expect(open().style.maxHeight).toBe(`${24 * 16}px`);
});
