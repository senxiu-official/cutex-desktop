// @vitest-environment jsdom
// Owner 2026-12-03 (tables needed a horizontal scrollbar): DataTable headers never wrap (a cut one is whole in its hover);
// with `fit`, below the fixed columns plus `fit` rem for the flexible column the `narrow: "second"` columns move to a
// second line under the flexible column's cell and `"hide"` ones leave, so nothing scrolls sideways and the name stays.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/lib/prefs", () => ({ useUiPrefs: () => ({ foldedGroups: [] }), toggleFolded: vi.fn() }));
import { DataTable, fitWidthRem, type Column } from "../src/renderer/src/components/DataTable";
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

interface Row { id: string; name: string; who: string; at: string; code: number | null }
const rows: Row[] = [{ id: "a", name: "build", who: "Alice", at: "3m", code: 0 }, { id: "b", name: "test", who: "Bob", at: "1h", code: null }];
const columns: Column<Row>[] = [
  { key: "status", header: "Status", width: "6rem", narrowWidth: "4rem", narrow: "tight", cell: () => "ok" },
  { key: "name", header: "Name", cell: (r) => r.name },
  { key: "who", header: "Submitted by", width: "7rem", narrow: "second", cell: (r) => r.who },
  { key: "at", header: "Started", width: "5rem", narrow: "second", cell: (r) => r.at },
  { key: "code", header: "Exit", width: "3rem", narrow: "second", cell: (r) => r.code, secondCell: (r) => (r.code == null ? null : `Exit ${r.code}`) },
  { key: "note", header: "Note", width: "10%", narrow: "hide", cell: () => "n" },
  { key: "menu", header: "", width: "2rem", cell: () => "⋯" },
];

let node: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let width = 0;
beforeEach(() => {
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get() { return (this as HTMLElement).hasAttribute("data-table-fit") ? width : 0; } });
});
afterEach(() => { act(() => root.unmount()); node.remove(); delete (HTMLElement.prototype as any).clientWidth; });
const render = (props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) =>
  act(async () => root.render(h(DataTable<Row>, { columns, groups: [{ key: "all", label: null, rows }], rowKey: (r) => r.id, foldPrefix: "t", ...props })));
const headers = () => [...node.querySelectorAll("thead th")].map((th) => th.textContent);

describe("DataTable fit", () => {
  it("needs the fixed rem widths plus fit, scaled up for the percentage columns", () => {
    expect(fitWidthRem(columns, 12)).toBeCloseTo((6 + 7 + 5 + 3 + 2 + 12) / 0.9);
    expect(fitWidthRem([{ width: "60%" }, { width: "40%" }], 4)).toBe(Infinity);
  });
  it("headers never wrap; a cut one keeps its whole text in the hover", async () => {
    await render();
    const ths = [...node.querySelectorAll("thead th")];
    expect(ths.every((th) => th.className.includes("whitespace-nowrap"))).toBe(true);
    expect(ths[2]!.querySelector("span")!.getAttribute("title")).toBe("Submitted by");
    expect(node.querySelector("[data-table-fit]")).toBeNull();
  });
  it("wide (and unmeasured): one row of all columns", async () => {
    width = 0;
    await render({ fit: 12 });
    expect(node.querySelector("[data-table-fit]")!.getAttribute("data-table-fit")).toBe("row");
    width = 60 * 16;
    await render({ fit: 12 });
    expect(node.querySelector("[data-table-fit]")!.getAttribute("data-table-fit")).toBe("row");
    expect(headers()).toEqual(["Status", "Name", "Submitted by", "Started", "Exit", "Note", ""]);
  });
  it("narrow: the second columns sit under the name, hide ones leave, empty items are left out", async () => {
    width = 20 * 16;
    await render({ fit: 12 });
    expect(node.querySelector("[data-table-fit]")!.getAttribute("data-table-fit")).toBe("stacked");
    expect(headers()).toEqual(["Status", "Name", ""]);
    const seconds = [...node.querySelectorAll("[data-table-second]")].map((s) => s.textContent);
    expect(seconds).toEqual(["Alice·3m·Exit 0", "Bob·1h"]);
    expect(node.querySelectorAll("colgroup col").length).toBe(3);
    expect(node.querySelector("colgroup col")!.getAttribute("style")).toContain("4rem");
  });
  it("tight: where even that row leaves the name less than fit, the status leads the second line", async () => {
    width = 17 * 16;
    await render({ fit: 12 });
    expect(node.querySelector("[data-table-fit]")!.getAttribute("data-table-fit")).toBe("tight");
    expect(headers()).toEqual(["Name", ""]);
    expect(node.querySelector("[data-table-second]")!.textContent).toBe("ok·Alice·3m·Exit 0");
  });
});
