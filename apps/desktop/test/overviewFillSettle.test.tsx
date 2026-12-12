// @vitest-environment jsdom
// 概览's fill must settle (owner 2026-12-06: every project page's 概览 crashed with React #185, maximum update depth).
// The cause: 最近完成 keeps its 「还有」 line when it shows all ten of its rows (the project has more closed delegations),
// and so do 最新成果 (more artifacts) and 成员 (an idle count). The model thought the line goes when a list reaches its
// total, so the last row looked nearly free (row − footer), the page then grew by a whole footer, a row dropped, the
// footer looked free again… A→B→A on every render. A small layout model drives the hook here:
// - the lists say `footerAlways` → one answer, no hold;
// - a model that still disagrees with the page (a list that omits `footerAlways`) → the settling guard holds the
//   smaller counts instead of looping (without the guard this test hits React's maximum update depth);
// - a resize releases the hold.
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useOverviewFill, type FillSpec } from "../src/renderer/src/modules/projects/pages/overviewFill";
import { fillCounts, fillHeight, type FillList } from "../src/renderer/src/modules/projects/overviewModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROW = 36;
const FOOTER = 30;
const HEADING = 30;
const COL_TOP = 100;

/** The layout: the scroller's height, every leaf's `data-h`, a column as tall as its leaves (from COL_TOP). */
const view = { height: 655 };
const leafSum = (el: Element) => [...el.querySelectorAll<HTMLElement>("[data-h]")].reduce((n, x) => n + Number(x.dataset.h), 0);
const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 800, width: 800, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
const saved: { name: string; proto: object; desc: PropertyDescriptor | undefined }[] = [];
function override(proto: object, name: string, desc: PropertyDescriptor) {
  saved.push({ name, proto, desc: Object.getOwnPropertyDescriptor(proto, name) });
  Object.defineProperty(proto, name, { configurable: true, ...desc });
}
beforeAll(() => {
  const isScroller = (el: Element) => (el as HTMLElement).dataset?.scroller !== undefined;
  const colBottom = (el: Element) => { const col = el.querySelector("[data-overview-col]"); return col ? COL_TOP + leafSum(col) : 0; };
  override(Element.prototype, "getBoundingClientRect", { value(this: HTMLElement) {
    if (isScroller(this)) return rect(0, view.height);
    if (this.dataset.overviewCol !== undefined) return rect(COL_TOP, leafSum(this));
    if (this.dataset.h !== undefined) return rect(0, Number(this.dataset.h));
    // A footer wrapper or a row wrapper: its leaves.
    return rect(0, leafSum(this));
  } });
  override(HTMLElement.prototype, "clientHeight", { get(this: HTMLElement) { return isScroller(this) ? view.height : 0; } });
  override(HTMLElement.prototype, "clientWidth", { get(this: HTMLElement) { return isScroller(this) ? 800 : 0; } });
  override(HTMLElement.prototype, "scrollHeight", { get(this: HTMLElement) { return isScroller(this) ? Math.max(view.height, colBottom(this)) : 0; } });
});
// Put back what was there (a property the prototype did not own itself is removed again).
afterAll(() => { for (const s of saved.reverse()) if (s.desc) Object.defineProperty(s.proto, s.name, s.desc); else delete (s.proto as Record<string, unknown>)[s.name]; });

/** One column: 进行中 (3 rows, all shown) and 最近完成 (10 rows it can list of `closed`, its footer while closed > shown). */
let renders = 0;
function Page({ closed, footerAlways }: { closed: number; footerAlways: boolean | undefined }) {
  renders += 1;
  const specs: FillSpec[] = [
    { key: "active", total: 3, col: "main" },
    { key: "done", total: 10, col: "main", ...(footerAlways === undefined ? {} : { footerAlways }) },
  ];
  const fill = useOverviewFill(specs);
  const active = fill.shown("active", 3);
  const done = fill.shown("done", 10);
  const rows = (key: string, n: number): ReactNode[] => Array.from({ length: n }, (_, i) => h("div", { key: `${key}${i}`, "data-fill-row": key, "data-h": ROW }));
  return h("div", { "data-scroller": "", style: { overflowY: "auto" } },
    h("div", { ref: fill.ref, "data-shown": JSON.stringify({ active, done }) },
      h("div", { "data-overview-col": "main" },
        h("div", { "data-h": HEADING }), ...rows("active", active),
        h("div", { "data-h": HEADING }), ...rows("done", done),
        closed > done ? h("div", { "data-fill-footer": "done" }, h("div", { "data-h": FOOTER })) : null)));
}

let node: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { renders = 0; view.height = 655; node = document.createElement("div"); document.body.append(node); root = createRoot(node); });
afterEach(() => { act(() => root.unmount()); node.remove(); });
const shown = () => JSON.parse(node.querySelector<HTMLElement>("[data-shown]")!.dataset.shown!) as { active: number; done: number };
const render = (props: { closed: number; footerAlways: boolean | undefined }) => act(() => root.render(h(Page, props)));

describe("the model of this page flips without footerAlways", () => {
  it("done 9 ↔ 10: the last row looks free at 9 (its footer goes) and the page keeps the footer at 10", () => {
    const list = (footerAlways?: boolean): FillList => ({ key: "done", total: 10, rowPx: ROW, footerPx: FOOTER, footerAlways });
    const active: FillList = { key: "active", total: 3, rowPx: ROW, footerPx: FOOTER };
    // The column's least height from what is drawn (headings + the footer the page keeps) at 9 and at 10 done rows.
    const least = (doneDrawn: number, l: FillList) => {
      const drawn = 2 * HEADING + 3 * ROW + doneDrawn * ROW + FOOTER;
      const fixed = drawn - (fillHeight(active, 3) + fillHeight(l, doneDrawn));
      return fixed + fillHeight(active, 3) + fillHeight(l, 3);
    };
    const next = (doneDrawn: number, l: FillList) => fillCounts([active, l], view.height - COL_TOP - least(doneDrawn, l)).done;
    expect([next(9, list()), next(10, list())]).toEqual([10, 9]);
    expect([next(9, list(true)), next(10, list(true))]).toEqual([9, 9]);
  });
});

describe("useOverviewFill settles", () => {
  it("lists that say footerAlways: one answer (9 done rows and the footer), no hold", () => {
    render({ closed: 40, footerAlways: true });
    expect(shown()).toEqual({ active: 3, done: 9 });
    expect(renders).toBeLessThanOrEqual(3);
  });

  it("a model that still disagrees with the page: the guard holds the smaller counts instead of looping", () => {
    render({ closed: 40, footerAlways: undefined });
    expect(shown()).toEqual({ active: 3, done: 9 });
    expect(renders).toBeLessThan(12);
  });

  it("a resize releases the hold: a taller screen gets all ten rows", () => {
    render({ closed: 40, footerAlways: undefined });
    expect(shown().done).toBe(9);
    view.height = 720;
    render({ closed: 40, footerAlways: undefined });
    expect(shown().done).toBe(10);
  });

  it("the footer gone when every closed delegation is listed: footerAlways false matches the page", () => {
    render({ closed: 10, footerAlways: false });
    // 655: 3 → 10 done rows cost 6 × 36 + (36 − 30) = 222 ≤ 249 spare, and the page drops the footer at 10.
    expect(shown()).toEqual({ active: 3, done: 10 });
    expect(renders).toBeLessThanOrEqual(3);
  });
});
