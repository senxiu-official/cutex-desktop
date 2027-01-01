// @vitest-environment jsdom
// The page head's shrink order (owner 2026-12-30: in a narrow window the 个人助理 page's 「Front page ⌄」 covered the
// assistant's name, more the longer the name): the name truncates, the tabs turn into icons and fold, the optional root
// crumb steps aside, the folded page keeps only its ⌄, and past that the crumbs clip at their own edge. The crumbs and
// the page never overlap; the real-layout check of the same order is in the delivery's screenshots.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { headKeep, headRowMode, PageHeadRow } from "../src/renderer/src/components/PageHeadRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("headKeep: the order past the name and the folding", () => {
  const base = { all: 120, bare: 80, last: 70, page: 50, pageNow: 50, optional: true };
  it("room for everything at its least: the crumbs keep all", () => {
    expect(headKeep({ ...base, row: 300 })).toEqual({ lead: 120, last: 70, tight: false, cramped: false });
  });
  it("tabs or icons (no folded page): never tight", () => {
    expect(headKeep({ ...base, row: 60, page: 0, pageNow: 0 })).toEqual({ lead: 120, last: 70, tight: false, cramped: false });
  });
  it("the crumbs and the folded page do not fit: the optional crumb steps aside first", () => {
    expect(headKeep({ ...base, row: 160 })).toEqual({ lead: 80, last: 70, tight: true, cramped: false });
    // Without an optional crumb there is nothing to step aside.
    expect(headKeep({ ...base, row: 160, optional: false, bare: 120 })).toMatchObject({ tight: false, cramped: true });
  });
  it("not even without it: the folded page keeps only its ⌄, then the crumbs clip so the ⌄ stays", () => {
    expect(headKeep({ ...base, row: 120, pageNow: 30 })).toEqual({ lead: 80, last: 70, tight: true, cramped: true });
    // 70 px: 30 for the ⌄ leaves the crumbs 40, the picker truncates within them.
    expect(headKeep({ ...base, row: 70, pageNow: 30 })).toEqual({ lead: 40, last: 40, tight: true, cramped: true });
    expect(headKeep({ ...base, row: 10, pageNow: 30 }).lead).toBe(0);
  });
});

describe("headRowMode: the crumbs' least and the root's room (review 12-30 P2)", () => {
  it("never picks a row that leaves the crumbs less than they keep", () => {
    // 330 px, crumbs 400 px wide, icon row 200: icons leave the crumbs 122 (≥ 120) …
    expect(headRowMode(330, 400, 300, 200)).toBe("icons");
    // … but crumbs that keep 134 px do not fit beside them (the icon row was clipped by 3–13 px).
    expect(headRowMode(330, 400, 300, 200, "auto", { least: 134 })).toBe("folded");
    // Crumbs narrower than their least never reserve more than they are.
    expect(headRowMode(330, 100, 300, 200, "auto", { least: 134 })).toBe("icons");
  });
  it("a root on top of LEAD_ROOM decides as when it sat outside the row", () => {
    // Before: the row 70 px narrower and the crumbs without the root (70); now both with it.
    for (const [row, lead] of [[330, 400], [400, 400], [480, 300], [600, 400], [700, 500]] as const)
      for (const look of ["auto", "icons", "text"] as const)
        expect(headRowMode(row + 70, lead + 70, 300, 200, look, { extra: 70 })).toBe(headRowMode(row, lead, 300, 200, look));
  });
});

describe("PageHeadRow in a narrowing head", () => {
  let div: HTMLDivElement;
  let root: Root;
  let ROW = 400;
  const spies: { mockRestore(): void }[] = [];
  beforeEach(() => {
    div = document.createElement("div");
    document.body.append(div);
    root = createRoot(div);
    // jsdom lays nothing out: widths from data-w (fixed parts), a truncating text at 8 px a character, the row ROW wide.
    const text = (el: HTMLElement) => (el.textContent ?? "").length * 8;
    spies.push(
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) { return Number(this.dataset.w ?? 0); }),
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.dataset.headMeasure || this.classList.contains("truncate") ? text(this) : Number(this.dataset.w ?? 0);
      }),
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute("data-head-row") ? ROW : this.classList.contains("truncate") ? 0 : Number(this.dataset.w ?? 0);
      }),
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    div.remove();
    while (spies.length) spies.pop()!.mockRestore();
  });

  const crumbs = h("span", null,
    h("span", { "data-head-optional": "", "data-w": "30" }, h("button", null, h("span", { className: "truncate" }, "Personal assistants")), h("i", { "data-w": "12" })),
    h("div", null, h("button", null, h("i", { "data-w": "16" }), h("span", { className: "truncate" }, "Morning Briefing Helper!"), h("i", { "data-w": "12" }))),
  ).props.children;
  const show = (row: number) => {
    ROW = row;
    return act(async () => root.render(h(PageHeadRow, { crumbs, tabs: [{ id: "today", label: "Front page" }, { id: "projects", label: "Projects" }], current: "today", onOpen: () => {}, navLabel: "Pages" })));
  };
  const $ = <T extends HTMLElement>(sel: string) => div.querySelector<T>(sel)!;

  it("does not choose icon tabs that would leave the crumbs less than they keep", async () => {
    // Crumbs keeping 130 (root 18 + › 12, face 70 + 18 of the name + ⌄ 12): icons (80 + 8) fit beside 120, not 130.
    const wide = h("span", null,
      h("span", { "data-head-optional": "", "data-w": "30" }, h("button", null, h("span", { className: "truncate" }, "Projects-and-more")), h("i", { "data-w": "12" })),
      h("div", null, h("button", null, h("i", { "data-w": "70" }), h("span", { className: "truncate" }, "Morning Briefing Helper!"), h("i", { "data-w": "12" }))),
    ).props.children;
    ROW = 210;
    for (let i = 0; i < 2; i++)
      await act(async () => root.render(h(PageHeadRow, { crumbs: wide, tabs: [{ id: "today", label: "Front page" }, { id: "projects", label: "Projects" }], current: "today", onOpen: () => {}, navLabel: "Pages" })));
    expect($("[data-head-lead]").style.minWidth).toBe("130px");
    expect($("[data-head-row]").dataset.headRow).toBe("folded");
  });

  it("the crumbs and the page clip at their own edges, so neither runs over the other", async () => {
    await show(400);
    expect($("[data-head-row]").className).toContain("overflow-x-clip");
    expect($("[data-head-lead]").className).toContain("overflow-x-clip");
  });

  it("folds, then the root steps aside, then the page keeps its ⌄; widening undoes each step", async () => {
    await show(400);
    expect($("[data-head-row]").dataset.headRow).toBe("tabs");
    // Folded: the crumbs keep root (18 + 12) and picker (16 + 18 + 12).
    await show(130);
    await show(130);
    expect($("[data-head-row]").dataset.headRow).toBe("folded");
    expect($("[data-head-row]").hasAttribute("data-head-tight")).toBe(false);
    expect($("[data-head-lead]").style.minWidth).toBe("76px");
    expect($("[data-head-page-name]").className).toContain("truncate");
    // 76 + the folded page (18 of its name + › and gaps 16) = 110: short of that the root steps aside.
    await show(100);
    expect($("[data-head-row]").hasAttribute("data-head-tight")).toBe(true);
    expect($("[data-head-lead]").className).toContain("[&>[data-head-optional]]:hidden");
    // 76 less the root's 30 and its gap (2; jsdom draws no gaps, so the 76 has none).
    expect($("[data-head-lead]").style.minWidth).toBe("44px");
    // 44 + 34 = 78: short of that the folded page drops its name and the crumbs give it the room.
    await show(70);
    await show(70);
    expect($("[data-head-row]").hasAttribute("data-head-cramped")).toBe(true);
    expect($("[data-head-page-name]").className).toBe("hidden");
    expect($("[data-head-page-menu]").getAttribute("aria-label")).toContain("Front page");
    expect(Number.parseFloat($("[data-head-lead]").style.minWidth)).toBeLessThanOrEqual(70 - 16);
    await show(400);
    await show(400);
    expect($("[data-head-row]").dataset.headRow).toBe("tabs");
    expect($("[data-head-row]").hasAttribute("data-head-tight")).toBe(false);
    expect($("[data-head-row]").hasAttribute("data-head-cramped")).toBe(false);
  });
});
