// @vitest-environment jsdom
// The page column's two widths (owner 2026-12-03, a wide Shelf showed 委托 as a strip in the middle): "reading" (48rem)
// for forms and text, "wide" (up to 96rem, centred) for lists / tables / boards. A page asks PageBody for its width;
// no page writes its own max width.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PageBody, WIDE_PAGE_REM } from "../src/renderer/src/components/Page";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const column = (width?: "reading" | "wide") => {
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  act(() => root.render(h(PageBody, { width, children: h("p", null, "x") })));
  const el = box.querySelector<HTMLElement>("[data-page-width]")!;
  const out = { tier: el.getAttribute("data-page-width"), className: el.className };
  act(() => root.unmount());
  box.remove();
  return out;
};

describe("PageBody width", () => {
  it("reading by default (48rem); wide up to WIDE_PAGE_REM, both centred", () => {
    expect(column()).toMatchObject({ tier: "reading" });
    expect(column().className).toContain("max-w-3xl");
    expect(column("wide")).toMatchObject({ tier: "wide" });
    expect(column("wide").className).toContain(`max-w-[${WIDE_PAGE_REM}rem]`);
    for (const w of ["reading", "wide"] as const) expect(column(w).className).toContain("mx-auto");
  });

  it("list / table / board pages ask for the wide column; 设置 on the project page keeps reading", () => {
    const src = (p: string) => readFileSync(join(__dirname, "../src/renderer/src", p), "utf8");
    for (const p of ["modules/delegations/DelegationsPage.tsx", "modules/services/ServicesPage.tsx", "modules/jobs/JobsPage.tsx", "modules/workflows/WorkflowsPage.tsx", "modules/approvals/ApprovalsPage.tsx"])
      expect(src(p), p).toContain('<PageBody width="wide">');
    expect(src("modules/projects/ProjectsPage.tsx")).toContain('<PageBody width={page === "settings" ? "reading" : "wide"} shell={page === "settings"}>');
    expect(src("modules/projects/pages/Delegations.tsx")).not.toContain("w-80");
  });
});
