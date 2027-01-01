// @vitest-environment jsdom
// #19 (docs/research/perf-baseline-20261020.md §10): far timeline rows keep the exact gaps they had to their neighbours
// (their children's margins stop collapsing while skipped), and a jump into a far row draws it first.
import { describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { drawNearRows, drawRow, FAR_ATTR, farGaps, JUMP_MARGIN, SCROLL_MARGIN, useFarRows, watchFarRowsScroll } from "../src/renderer/src/lib/farRows";
import { resetColumnGlide, resizeDrag } from "../src/renderer/src/lib/columnGlide";

const rect = (el: Element, top: number, bottom: number) => (el.getBoundingClientRect = () => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON() {} }) as DOMRect);

describe("far rows", () => {
  it("rechecks only deferred or redrawn rows after a scroll, dropping removed and intersecting rows", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const observe = vi.fn(), unobserve = vi.fn(), disconnect = vi.fn();
    let deliver!: (target: Element, isIntersecting: boolean) => void;
    vi.stubGlobal("IntersectionObserver", class {
      observe = observe;
      unobserve = unobserve;
      disconnect = disconnect;
      constructor(callback: IntersectionObserverCallback) {
        deliver = (target, isIntersecting) => callback([{ target, isIntersecting } as IntersectionObserverEntry], this as never);
      }
    });
    const root = createRoot(document.createElement("div"));
    const scroller = document.createElement("div"), list = document.createElement("div");
    scroller.append(list);
    document.body.append(scroller);
    const rows = Array.from({ length: 400 }, () => {
      const el = document.createElement("div");
      el.dataset.tlRow = "";
      list.append(el);
      return el;
    });
    function Probe() {
      useFarRows({ current: scroller }, { current: list });
      return null;
    }
    try {
      await act(async () => root.render(createElement(Probe)));
      expect(observe).toHaveBeenCalledTimes(rows.length);
      observe.mockClear();
      scroller.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(250);
      expect(observe).not.toHaveBeenCalled();
      scroller.dispatchEvent(new Event("scroll"));
      deliver(rows[1]!, false);
      deliver(rows[2]!, false);
      deliver(rows[2]!, true);
      deliver(rows[3]!, false);
      rows[3]!.remove();
      await Promise.resolve();
      rows[4]!.setAttribute(FAR_ATTR, "");
      drawRow(rows[4]!);
      expect(rows[1]!.hasAttribute(FAR_ATTR)).toBe(false);
      vi.advanceTimersByTime(250);
      expect(observe).toHaveBeenCalledTimes(2);
      expect(observe).toHaveBeenCalledWith(rows[1]);
      expect(observe).toHaveBeenCalledWith(rows[4]);
      deliver(rows[1]!, false);
      expect(rows[1]!.hasAttribute(FAR_ATTR)).toBe(true);
      rows[1]!.tabIndex = 0;
      rows[1]!.focus();
      expect(rows[1]!.hasAttribute(FAR_ATTR)).toBe(false);
      observe.mockClear();
      rows[1]!.blur();
      expect(observe).toHaveBeenCalledWith(rows[1]);
      rows[5]!.setAttribute(FAR_ATTR, "");
      rows[5]!.textContent = "selected";
      document.getSelection()!.selectAllChildren(rows[5]!);
      document.dispatchEvent(new Event("selectionchange"));
      expect(rows[5]!.hasAttribute(FAR_ATTR)).toBe(false);
      observe.mockClear();
      scroller.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(250);
      expect(observe).not.toHaveBeenCalled();
      document.getSelection()!.removeAllRanges();
      document.dispatchEvent(new Event("selectionchange"));
      expect(observe).toHaveBeenCalledWith(rows[5]);
    } finally {
      document.getSelection()!.removeAllRanges();
      await act(async () => root.unmount());
      scroller.remove();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("measure each row's gap to the previous / next sibling, and to the list's padding box at the ends", () => {
    document.body.innerHTML = `<div id="list" style="padding-top: 10px; padding-bottom: 6px"><div id="a"></div><div id="b"></div><div id="c"></div></div>`;
    const list = document.getElementById("list")!;
    const [a, b, c] = ["a", "b", "c"].map((id) => document.getElementById(id)!);
    rect(list, 0, 200);
    rect(a!, 18, 60); // 8 px below the padding (a child's margin-top)
    rect(b!, 72, 120); // 12 px collapsed margin between a and b
    rect(c!, 128, 190); // 8 px; 4 px above the bottom padding
    expect(farGaps(list, [a!, b!, c!])).toEqual([[8, 12], [12, 8], [8, 4]]);
    expect(farGaps(list, [])).toEqual([]);
  });

  it("measures past siblings without a box (an empty attachments list), never to their all-zero rect", () => {
    document.body.innerHTML = `<div id="list"><div id="a"></div><div id="none1" style="display: none"></div><div id="b"></div><div id="none2" style="display: none"></div></div>`;
    const list = document.getElementById("list")!;
    const [a, none1, b, none2] = ["a", "none1", "b", "none2"].map((id) => document.getElementById(id)!);
    // The column is scrolled far down: rows sit at large negative viewport offsets, a hidden sibling reports 0.
    rect(list, -9000, 200);
    rect(a!, -8000, -7976);
    rect(none1!, 0, 0);
    rect(b!, -7968, -7900);
    rect(none2!, 0, 0);
    expect(farGaps(list, [a!, b!])).toEqual([[1000, 8], [8, 8100]]);
  });

  it("drawRow undoes a far row (attribute and the kept margins)", () => {
    document.body.innerHTML = `<div id="list"><div id="r" data-tl-row ${FAR_ATTR} style="margin-top: 8px; margin-bottom: 12px; contain-intrinsic-block-size: 351px"><p><button id="btn">x</button></p></div></div>`;
    drawRow(document.getElementById("btn")!);
    const r = document.getElementById("r")!;
    expect(r.hasAttribute(FAR_ATTR)).toBe(false);
    expect(r.style.marginTop).toBe("");
    expect(r.style.marginBottom).toBe("");
    expect(r.style.containIntrinsicBlockSize).toBe("");
  });

  it("draws hidden rows before the wheel default, keeps them drawn through momentum, and rechecks only after idle", () => {
    vi.useFakeTimers();
    document.body.innerHTML = `<div id="scroller"><div id="list"><div data-tl-row ${FAR_ATTR}><p>older history</p></div></div></div>`;
    const root = document.getElementById("scroller")!;
    const list = document.getElementById("list")!;
    const recheck = vi.fn();
    const watch = watchFarRowsScroll(root, list, recheck);
    try {
      root.dispatchEvent(new WheelEvent("wheel", { deltaY: -4500 }));
      expect(list.querySelector(`[${FAR_ATTR}]`)).toBeNull();
      expect(watch.active()).toBe(true);
      vi.advanceTimersByTime(200);
      root.dispatchEvent(new Event("scroll")); // compositor momentum, after the wheel ended
      vi.advanceTimersByTime(200);
      expect(watch.active()).toBe(true);
      expect(recheck).not.toHaveBeenCalled();
      vi.advanceTimersByTime(50);
      expect(watch.active()).toBe(false);
      expect(recheck).toHaveBeenCalledOnce();
      list.firstElementChild!.setAttribute(FAR_ATTR, "");
      root.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }));
      expect(list.querySelector(`[${FAR_ATTR}]`)).toBeNull();
      watch.stop();
      vi.runAllTimers();
      expect(recheck).toHaveBeenCalledOnce(); // cleanup cancels the pending re-hide
    } finally {
      watch.stop();
      vi.useRealTimers();
    }
  });

  it("a width drag's scrolls (Conversation keeping the history at the bottom) draw nothing; a wheel still does", () => {
    // perf/shelf-divider-drag: each such scroll drew every far row again — the whole timeline restyled and laid out,
    // and kept drawn for the rest of the drag.
    document.body.innerHTML = `<div id="scroller"><div id="list"><div data-tl-row ${FAR_ATTR}><p>older history</p></div></div></div>`;
    const root = document.getElementById("scroller")!;
    const list = document.getElementById("list")!;
    const watch = watchFarRowsScroll(root, list, vi.fn());
    try {
      resizeDrag(true);
      root.dispatchEvent(new Event("scroll"));
      expect(list.querySelector(`[${FAR_ATTR}]`)).not.toBeNull();
      expect(watch.active()).toBe(false);
      root.dispatchEvent(new WheelEvent("wheel", { deltaY: -400 }));
      expect(list.querySelector(`[${FAR_ATTR}]`)).toBeNull();
    } finally {
      watch.stop();
      resetColumnGlide();
    }
  });

  // perf 2026-12-01: a scroll of a 400-turn history drew every far row (~4,000) on its first event, ~170 ms in one frame.
  it("a scroll draws only the far rows near what shows; a jump of more than a screen, only around it", () => {
    vi.useFakeTimers();
    // A 100 px scroller over 40 rows of 50 px (2,000 px); the middle of the list shows (rows 20 and 21).
    document.body.innerHTML = `<div id="scroller"><div id="list">${Array.from({ length: 40 }, (_, i) => `<div data-tl-row ${FAR_ATTR} id="r${i}"></div>`).join("")}<div style="display: none"></div></div></div>`;
    const root = document.getElementById("scroller")!;
    const list = document.getElementById("list")!;
    Object.defineProperty(root, "clientHeight", { value: 100 });
    let top = 0;
    rect(root, 0, 100);
    const place = () => { for (let i = 0; i < 40; i++) rect(document.getElementById(`r${i}`)!, i * 50 - top, i * 50 + 50 - top); };
    const drawn = () => [...list.querySelectorAll("[data-tl-row]:not([" + FAR_ATTR + "])")].map((el) => Number(el.id.slice(1)));
    top = 1000; place();
    drawNearRows(root, list, 0);
    // [0 - 100, 100 + 100] around the view at 1,000 (SCROLL_MARGIN 1 screen each way; rows touching it count): 17..24.
    expect(SCROLL_MARGIN).toBe(1);
    expect(drawn()).toEqual([17, 18, 19, 20, 21, 22, 23, 24]);
    Object.defineProperty(root, "scrollTop", { configurable: true, get: () => top });
    const watch = watchFarRowsScroll(root, list, vi.fn());
    try {
      for (const el of list.querySelectorAll("[data-tl-row]")) el.setAttribute(FAR_ATTR, "");
      // A scroll event that moved less than a screen (40 px): a screen around the view at 1,040.
      top = 1040; place();
      root.dispatchEvent(new Event("scroll"));
      expect(drawn()).toEqual([18, 19, 20, 21, 22, 23, 24]);
      for (const el of list.querySelectorAll("[data-tl-row]")) el.setAttribute(FAR_ATTR, "");
      // A thumb drag: 460 px since the last scroll event, more than a screen.
      top = 1500; place();
      root.dispatchEvent(new Event("scroll"));
      expect(JUMP_MARGIN).toBe(0);
      // Only the view at 1,500 ([0, 100]; rows touching it count): rows 29..32.
      expect(drawn()).toEqual([29, 30, 31, 32]);
      // Home: the first FAR_MARGIN screens of the list.
      rect(list, -top, 2000 - top);
      root.dispatchEvent(new KeyboardEvent("keydown", { key: "Home" }));
      expect(drawn()).toEqual([0, 1, 2, 3, 4, 29, 30, 31, 32]);
    } finally {
      watch.stop();
      vi.useRealTimers();
    }
  });
});
