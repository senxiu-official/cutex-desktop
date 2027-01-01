// @vitest-environment jsdom
// Scroll audit 12-31 (review 66c7d7): a list page's filter / status / search row stays above the list while the rows
// scroll; the scrollbar belongs to the list alone. PageToolbar `fixed` puts the row in the page column's fixed slot,
// out of PageBody's scroller; a plain PageToolbar still scrolls with the content.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PageBody, PageFixed, PageToolbar } from "../src/renderer/src/components/Page";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mount = (node: ReturnType<typeof h>) => {
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  act(() => root.render(node));
  return { box, done: () => { act(() => root.unmount()); box.remove(); } };
};

describe("PageToolbar fixed", () => {
  it("renders above PageBody's scroller, not inside it; the rows stay in the scroller", () => {
    const { box, done } = mount(h(PageBody, { width: "wide", children: [
      h(PageToolbar, { key: "t", fixed: true, "data-test-bar": "" }, h("input", { "aria-label": "filter" })),
      h(PageFixed, { key: "f" }, h("div", { "data-test-bulk": "" }, "bulk")),
      h("ul", { key: "l", "data-test-rows": "" }, h("li", null, "row")),
    ] }));
    const slot = box.querySelector<HTMLElement>("[data-page-toolbar-slot]")!;
    const scroller = box.querySelector<HTMLElement>("[data-page-width]")!.parentElement!;
    expect(slot.querySelector("[data-test-bar] input")).not.toBeNull();
    // In the order rendered: the toolbar, then the bulk row.
    expect([...slot.children].map((e) => (e as HTMLElement).dataset.testBar !== undefined ? "bar" : "bulk")).toEqual(["bar", "bulk"]);
    expect(scroller.contains(slot)).toBe(false);
    expect(scroller.querySelector("[data-test-rows]")).not.toBeNull();
    expect(scroller.querySelector("[data-test-bar]")).toBeNull();
    // The slot keeps the column's gutters and width.
    expect(slot.className).toContain("mx-auto");
    expect(slot.className).toContain("px-6");
    done();
  });

  it("an empty slot takes no room; a plain PageToolbar still scrolls with the page", () => {
    const { box, done } = mount(h(PageBody, { children: [h(PageToolbar, { key: "t", "data-test-bar": "" }, "x"), h("p", { key: "p" }, "body")] }));
    const slot = box.querySelector<HTMLElement>("[data-page-toolbar-slot]")!;
    expect(slot.childElementCount).toBe(0);
    expect(slot.className).toContain("empty:hidden");
    expect(box.querySelector("[data-page-width] [data-test-bar]")).not.toBeNull();
    done();
  });

  it("outside a PageBody (a part shown in another layout) the row stays where it is", () => {
    const { box, done } = mount(h("section", { "data-test-host": "" }, h(PageToolbar, { fixed: true, "data-test-bar": "" }, "x")));
    expect(box.querySelector("[data-test-host] > [data-test-bar]")).not.toBeNull();
    done();
  });

  it("the audited list pages use the fixed row; workflows keeps one bar (its states in the list's own bar)", () => {
    const src = (p: string) => readFileSync(join(__dirname, "../src/renderer/src", p), "utf8");
    for (const p of ["components/DelegationList.tsx", "modules/jobs/JobsPage.tsx", "modules/approvals/ApprovalsPage.tsx", "modules/services/ServicesPage.tsx"])
      expect(src(p), p).toContain("<PageToolbar fixed");
    const workflows = src("modules/workflows/WorkflowsPage.tsx");
    expect(workflows).not.toContain("<PageToolbar fixed");
    expect(workflows).toMatch(/<ListSubPage [^>]*filters=\{scopeSwitch\}/);
    // 全部项目: the title, filters and batch row sit above the project list's own scroller.
    const all = src("modules/projects/AllProjects.tsx");
    expect(all).toContain("data-projects-head");
    expect(all).toContain("data-projects-scroll");
  });
});
