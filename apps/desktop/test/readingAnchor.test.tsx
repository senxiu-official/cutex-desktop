// @vitest-environment jsdom
// Older history above the row being read (owner 2026-11-29): reaching the top widens the render window by itself
// (EarlierTurnsRow, like OlderHistoryRow's host pages), once per widening, never at the start of history; and across a
// prepend the first fully visible row keeps its offset on screen, also while the new rows settle, until the owner scrolls.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureReadingRow, restoreReadingRow, settleReadingRow } from "../src/renderer/src/lib/readingAnchor";

vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => `${k}:${v?.n ?? ""}` }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A fake scroller: rows laid out top to bottom by their heights; the scroller's box at 0…viewport. */
function layout(heights: number[], viewport = 300) {
  const scroller = document.createElement("div"), col = document.createElement("div");
  scroller.append(col);
  document.body.append(scroller);
  let scrollTop = 0;
  Object.defineProperty(scroller, "scrollTop", { get: () => scrollTop, set: (v: number) => { scrollTop = v; }, configurable: true });
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: viewport, height: viewport, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON() {} });
  const rows: HTMLElement[] = [];
  const place = () => {
    let y = 0;
    for (const row of rows) {
      const top = y - scrollTop, height = Number(row.dataset.h);
      row.getBoundingClientRect = () => ({ top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON() {} });
      y += height;
    }
  };
  const add = (hs: number[], atStart = false) => {
    const made = hs.map((hgt) => { const r = document.createElement("div"); r.setAttribute("data-tl-row", ""); r.dataset.h = String(hgt); return r; });
    if (atStart) { rows.unshift(...made); col.prepend(...made); } else { rows.push(...made); col.append(...made); }
  };
  add(heights);
  return { scroller, col, rows, add, place, get top() { return scrollTop; }, set top(v: number) { scrollTop = v; } };
}

afterEach(() => { document.body.replaceChildren(); });

describe("the row being read across a prepend", () => {
  it("anchors the first fully visible row and puts it back at the same offset", () => {
    const l = layout([100, 100, 100, 100, 100]);
    l.top = 150; l.place(); // row 1 is cut (50…150 → -50…50), row 2 at 50 is the first fully visible one
    const a = captureReadingRow(l.scroller, l.col)!;
    expect([l.rows.indexOf(a.row), a.offset]).toEqual([2, 50]);
    l.add([80, 120, 60], true); l.place(); // 260 px of older turns go above (scrollTop unchanged: the row moved down)
    expect(a.row.getBoundingClientRect().top).toBe(310);
    expect(restoreReadingRow(l.scroller, a)).toBe(true);
    l.place();
    expect([l.top, a.row.getBoundingClientRect().top]).toEqual([410, 50]);
  });
  it("a row only partly in view is the anchor when none is fully in view", () => {
    const l = layout([1000]);
    l.top = 200; l.place();
    expect(captureReadingRow(l.scroller, l.col)?.offset).toBe(-200);
  });
  it("follows the row while the rows above settle, and stops on the owner's next input", () => {
    const l = layout([100, 100, 100]);
    l.top = 100; l.place();
    const a = captureReadingRow(l.scroller, l.col)!;
    let fire = () => {};
    const ro = { observe: vi.fn(), disconnect: vi.fn() };
    const stop = settleReadingRow(l.scroller, l.col, a, (cb) => { fire = cb; return ro; }, () => false, 1500, () => 0);
    l.rows[0]!.dataset.h = "160"; l.place(); fire(); l.place(); // an image above loads: +60
    expect(a.row.getBoundingClientRect().top).toBe(0);
    window.dispatchEvent(new Event("wheel"));
    expect(ro.disconnect).toHaveBeenCalled();
    l.rows[0]!.dataset.h = "300"; l.place(); fire(); // after the owner scrolled: no more correction
    expect(l.top).toBe(160);
    stop();
  });
  it("a row that left the document is not restored", () => {
    const l = layout([100, 100]);
    l.place();
    const a = captureReadingRow(l.scroller, l.col)!;
    a.row.remove();
    expect(restoreReadingRow(l.scroller, a)).toBe(false);
  });
});

describe("显示更早的回合 by itself", () => {
  let seen: ((entries: { isIntersecting: boolean }[]) => void)[] = [];
  let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    seen = [];
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class { constructor(cb: (e: { isIntersecting: boolean }[]) => void) { seen.push(cb); } observe() {} disconnect() {} };
    host = document.createElement("div"); document.body.append(host); root = createRoot(host);
    // In view of the window (no scrolling ancestor in this harness).
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 10, bottom: 34, height: 24, left: 0, right: 100, width: 100, x: 0, y: 10, toJSON() {} });
  });
  afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });
  const render = async (hidden: number, onShow: () => void) => {
    const { EarlierTurnsRow } = await import("../src/renderer/src/components/EarlierTurnsRow");
    await act(async () => root.render(h(EarlierTurnsRow, { hidden, onShow })));
    // It widens by itself only after the conversation's first frame is painted (delegation 995aa8).
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); });
  };
  it("widens once when it scrolls into view, again only after a widening that left it in view; the button stays", async () => {
    const onShow = vi.fn();
    await render(30, onShow);
    expect(onShow).not.toHaveBeenCalled();
    await act(async () => seen.forEach((cb) => cb([{ isIntersecting: true }])));
    expect(onShow).toHaveBeenCalledTimes(1);
    await act(async () => seen.forEach((cb) => cb([{ isIntersecting: true }]))); // same widening, still in view: no repeat
    expect(onShow).toHaveBeenCalledTimes(1);
    await render(10, onShow); // a short widening, the row still in view
    expect(onShow).toHaveBeenCalledTimes(2);
    host.querySelector<HTMLButtonElement>("button")!.click();
    expect(onShow).toHaveBeenCalledTimes(3);
    expect(host.textContent).toContain("conversation.showEarlier:10");
  });
  it("not before the conversation's first frame is painted (a short opening screen has it in view at first)", async () => {
    const onShow = vi.fn();
    const { EarlierTurnsRow } = await import("../src/renderer/src/components/EarlierTurnsRow");
    await act(async () => root.render(h(EarlierTurnsRow, { hidden: 30, onShow })));
    await act(async () => seen.forEach((cb) => cb([{ isIntersecting: true }])));
    expect(onShow).not.toHaveBeenCalled();
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); });
    expect(onShow).toHaveBeenCalledTimes(1);
  });
  it("no loop at the start of history: nothing hidden, nothing asked", async () => {
    const onShow = vi.fn();
    await render(0, onShow);
    await act(async () => seen.forEach((cb) => cb([{ isIntersecting: true }])));
    expect(onShow).not.toHaveBeenCalled();
  });
});
