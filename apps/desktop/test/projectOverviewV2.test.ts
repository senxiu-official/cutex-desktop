// 项目 › 概览 v2 (owner 2026-12-03, project page v2 stage 2): fixed-length lists, members as the Director + up to 4 working,
// 服务 · 记忆 in one card; the Shelf's 项目视图 opens the project page (2026-12-03).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FILL_DEFAULT, FILL_MAX, FILL_MIN, busyMembers, fillCounts, fillStart, idleMembers, memoryNeeds, recentClosed, type FillList } from "../src/renderer/src/modules/projects/overviewModel";
import type { AgentRow } from "../src/renderer/src/lib/sidebar";
import type { ProjectMemoryView } from "../src/shared/ipc";

const src = (p: string) => readFileSync(join(__dirname, "../src/renderer/src", p), "utf8");
const row = (id: string, status: AgentRow["status"]) => ({ id, status }) as AgentRow;

describe("overview v2 model", () => {
  it("lists fill the page: 3 to 10 rows, 4 before the page is measured", () => {
    expect([FILL_MIN, FILL_DEFAULT, FILL_MAX]).toEqual([3, 4, 10]);
    expect([fillStart(0), fillStart(2), fillStart(7)]).toEqual([0, 2, 3]);
  });
  it("members: up to 4 working besides the Director, the rest and the idle ones as counts", () => {
    const online = [row("dir", "running"), ...["a", "b", "c", "d", "e", "f"].map((id) => row(id, "running")), row("g", "idle"), row("h", "needsInput")];
    const busy = busyMembers(online, "dir");
    expect(busy.shown.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
    expect([busy.total, busy.more]).toEqual([7, 3]);
    expect(idleMembers(online, "dir")).toBe(1);
  });
  it("记忆 「N 条要处理」 counts the index's problems and each file with any", () => {
    const memory = { dir: "x", entries: [{ file: "a.md", name: "a", problems: [{ code: "review_due" }, { code: "missing_description" }] }, { file: "b.md", name: "b" }, { file: "c.md", name: "c", problems: [] }], indexProblems: [{ code: "index_lines_near_limit" }] } as ProjectMemoryView;
    expect(memoryNeeds(memory)).toBe(2);
    expect(memoryNeeds(null)).toBe(0);
  });
});

describe("filling the page's height (owner 2026-12-03: 「明明没占满能不能智能一点」)", () => {
  const list = (key: string, total: number, rowPx = 40, footerPx = 30): FillList => ({ key, total, rowPx, footerPx });
  it("no room: every list at its start (an empty one takes none)", () => {
    expect(fillCounts([list("active", 0), list("done", 12), list("artifacts", 20)], 0)).toEqual({ active: 0, done: 3, artifacts: 3 });
    expect(fillCounts([list("done", 12)], -200)).toEqual({ done: 3 });
  });
  it("the room goes a row at a time to the list with the most rows hidden", () => {
    // 5 rows of room: artifacts (17 hidden) takes rows until done (9 hidden) has as many hidden, then they alternate.
    expect(fillCounts([list("done", 12), list("artifacts", 20)], 5 * 40)).toEqual({ done: 3, artifacts: 8 });
    expect(fillCounts([list("done", 12), list("artifacts", 14)], 4 * 40)).toEqual({ done: 4, artifacts: 6 });
  });
  it("at most 10; a list shown whole drops its 「还有 N 个」 line, which pays for part of its last row", () => {
    expect(fillCounts([list("done", 30)], 100 * 40)).toEqual({ done: FILL_MAX });
    // 5 rows: the 5th row costs 40 - 30 = 10 (the footer goes), so 1 row of room + 10 px is enough for 5 of 5.
    expect(fillCounts([list("active", 5)], 40 + 10)).toEqual({ active: 5 });
    expect(fillCounts([list("active", 5)], 40 + 9)).toEqual({ active: 4 });
  });
  it("最近完成 keeps up to 10 rows and the total for 「还有 N 个」", () => {
    const rows = Array.from({ length: 14 }, (_, i) => ({ askId: `a${i}`, projectId: "p", closed: "completed", closedAt: new Date(Date.UTC(2026, 11, 3, 0, i)).toISOString(), updatedAt: "" }));
    const r = recentClosed(rows as never, "p", Date.UTC(2026, 11, 3, 12));
    expect([r.rows.length, r.total]).toEqual([10, 14]);
  });
  it("the page marks its columns, rows and footers for the measuring hook (lib/resizeHub, no ResizeObserver of its own)", () => {
    const o = src("modules/projects/pages/Overview.tsx");
    for (const key of ["needs", "active", "done", "artifacts", "team"]) expect(o).toMatch(new RegExp(`data-fill-(row|footer)="${key}"|fill="${key}"`));
    const hook = src("modules/projects/pages/overviewFill.ts");
    expect(hook).toContain("sharedResizeObserver(");
    expect(hook).not.toMatch(/new ResizeObserver\(/);
  });
});

describe("one page for the project page and the Shelf", () => {
  it("the registry's 概览 is pages/Overview; the old component is gone", () => {
    expect(src("modules/projects/pages/registry.ts")).toContain("  overview: OverviewPage,");
    expect(src("modules/projects/pages/Overview.tsx")).not.toContain("ProjectOverview");
  });
  it("the Shelf's 项目视图 is the project page itself (owner 2026-12-03): no second copy of 概览", () => {
    expect(src("modules/projects/index.ts")).not.toContain("setProjectOverviewPage");
    const view = src("modules/project-view/ProjectView.tsx");
    expect(view).toContain("openProjectInShelf(hostId && projectId ? { hostId, projectId } : null, { open: props.open });");
    expect(view).toContain("props.close();");
    expect(view).not.toContain('from "../projects/');
  });
  it("layout: wide two columns (sections left — 委托 one card since 2026-12-11 —, 成员 / 花费 / 服务 · 记忆 right), narrow one column; module cards (v1.35) in the main column, last; a built-in's leading card (议程, 2026-12-11) right after 需要你", () => {
    const o = src("modules/projects/pages/Overview.tsx");
    expect(o).toContain('<div className="flex min-w-0 flex-col gap-6" data-overview-col="main">{needs}{lead}{delegations}{artifacts}{addons}</div>');
    expect(o).toContain('const lead = <AddonOverviewCards props={slotProps} place="lead" />;');
    expect(src("modules/agenda/index.ts")).toContain('setOverviewCardLead("agenda.card");');
    expect(o).toContain('<aside className="flex min-w-0 flex-col gap-6" data-overview-col="side">{members}{spend}{servicesMemory}</aside>');
    expect(o).toContain('<div className="flex min-w-0 flex-col gap-6" data-overview-col="one">{needs}{lead}{delegations}{members}{artifacts}{spend}{servicesMemory}{addons}</div>');
  });
  it("记忆 · 服务 (owner 2026-12-11): the 记忆 line first, then the 服务 line and its listed services; fixed-height rows; pins shared with the 服务 page", () => {
    const o = src("modules/projects/pages/Overview.tsx");
    const card = o.slice(o.indexOf("function ServicesMemorySection"));
    expect(card.indexOf('data-overview-line="memory"')).toBeGreaterThan(0);
    expect(card.indexOf('data-overview-line="memory"')).toBeLessThan(card.indexOf('data-overview-line="services"'));
    expect(card.indexOf('data-overview-line="services"')).toBeLessThan(card.indexOf("data-overview-service-rows"));
    // A status change never moves the card: every row (and each reserved one while loading) is h-8.
    expect(o).toContain('const SERVICE_ROW = "group flex h-8 min-w-0');
    expect(card).toContain("<div key={i} className={SERVICE_ROW} aria-hidden />");
    // Pin / unpin writes the 服务 page's per-device pins; opening goes through lib/services; no import from the services module.
    expect(card).toContain('setUiPref("servicePins", pinned ? withoutPin(getUiPrefs().servicePins, key) : withPin(getUiPrefs().servicePins, key, name))');
    expect(card).toContain("openService(s, hostId).catch(reportServiceOpenFailure)");
    expect(o).not.toContain('from "../../services/');
  });
});
