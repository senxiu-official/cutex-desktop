// @vitest-environment jsdom
// UI audit P1-11 (loading, empty, error; docs/ui/states.md): a page with nothing is one centred sentence (no decorative
// icon), loading is skeleton rows (not a bare 「…」), a failed agenda read says why and offers 重新加载, page-level notes
// are Banners and failures ErrorNotes (no hand-made tinted boxes).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PageEmpty } from "../src/renderer/src/components/Page";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (key: string, vars?: Record<string, unknown>) => (vars ? `${key} ${JSON.stringify(vars)}` : key), locale: "en" }) }));
const { ReadState } = await import("../src/renderer/src/modules/agenda/parts");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => readFileSync(join(process.cwd(), "src/renderer/src", p), "utf8");

let el: HTMLDivElement, root: Root;
beforeEach(() => { el = document.createElement("div"); document.body.append(el); root = createRoot(el); });
afterEach(() => { act(() => root.unmount()); el.remove(); });

describe("PageEmpty", () => {
  it("one centred sentence, an optional quieter line and a small action; no icon", () => {
    act(() => root.render(<PageEmpty hint="Copies appear here" action={<button type="button">Clear</button>} data-x="1">Nothing yet</PageEmpty>));
    const box = el.querySelector<HTMLElement>("[data-page-empty]")!;
    expect(box.className).toContain("items-center");
    expect(box.className).toContain("text-center");
    expect(box.getAttribute("data-x")).toBe("1");
    expect([...box.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["Nothing yet", "Copies appear here"]);
    expect(box.querySelector("svg")).toBeNull();
    expect(box.querySelector("button")!.textContent).toBe("Clear");
  });
});

describe("agenda ReadState", () => {
  it("loading: a status line", () => {
    act(() => root.render(<ReadState read={{ status: "loading" }} onReload={() => {}} />));
    expect(el.querySelector("[role=status]")).not.toBeNull();
    expect(el.querySelector("[data-read-issue]")).toBeNull();
  });
  it("failed: what and the raw code, with 重新加载 that reads again", () => {
    const onReload = vi.fn();
    act(() => root.render(<ReadState read={{ status: "error", code: "agenda_forbidden", message: "nope" }} onReload={onReload} />));
    const line = el.querySelector<HTMLElement>("[data-read-issue=failed]")!;
    expect(line.getAttribute("title")).toContain("agenda_forbidden");
    act(() => line.querySelector("button")!.click());
    expect(onReload).toHaveBeenCalledOnce();
  });
});

describe("the pages the audit named", () => {
  it("no bare 「…」 loading", () => {
    for (const file of ["modules/projects/ProjectsPage.tsx", "components/projectMemory/MemoryPage.tsx", "components/projectMemory/MemoryVersions.tsx", "components/projectMemory/PendingRewinds.tsx", "modules/workflows/WorkflowsPage.tsx", "modules/approvals/ApprovalsPage.tsx"]) {
      expect(src(file), file).not.toMatch(/>…<|: "…"\)?\}/);
    }
  });
  it("whole-page empties are PageEmpty, without the decorative icons", () => {
    expect(src("modules/approvals/ApprovalsPage.tsx")).not.toMatch(/ShieldCheck/);
    expect(src("modules/approvals/ApprovalsPage.tsx").match(/<PageEmpty[ >]/g)).toHaveLength(3);
    // The empty run list keeps the list bar (its 进行中 / 已结束 / 全部 switch, review 66c7d7): its empty is the list's own.
    expect(src("modules/workflows/WorkflowsPage.tsx").match(/<PageEmpty>/g)).toHaveLength(1);
    expect(src("modules/workflows/WorkflowsPage.tsx")).toMatch(/<ListSubPageEmpty filtered=\{false\}>\{t\(scope === "open" \? "workflows.emptyOpen"/);
    expect(src("modules/remote-copies/CopyPage.tsx")).toMatch(/<PageEmpty hint=/);
  });
  it("page notes are Banners, failures ErrorNotes, agenda reads can be retried", () => {
    const projects = src("modules/projects/ProjectsPage.tsx");
    expect(projects).not.toMatch(/bg-danger\/10|bg-warn\/5|bg-accent\/5/);
    expect(projects).toMatch(/<Banner tone="info"[^>]*icon=\{<Icon name="rotation"/);
    expect(projects).toMatch(/<Banner tone="warn"[^>]*><ProjectRootPrompt/);
    expect(src("modules/peers/PeerParts.tsx")).toMatch(/<Banner tone="warn"[^>]*"data-testid": "peers-readonly"/);
    expect(src("modules/agent-config/NewAgentPage.tsx")).not.toMatch(/bg-danger\/10/);
    for (const file of ["modules/agenda/Page.tsx", "modules/agenda/Detail.tsx", "modules/agenda/Card.tsx"]) expect(src(file), file).toMatch(/<ReadState read=/);
  });
});
