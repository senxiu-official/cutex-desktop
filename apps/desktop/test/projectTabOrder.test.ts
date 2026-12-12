// 项目 page tab order (owner 2026-12-12): a built-in module's tab can sit before a fixed page (app-internal
// setProjectTabBefore; 议程 before 委托); every other module tab and every project.page item still follows the fixed pages.
import { describe, expect, it } from "vitest";
import { projectPageTabs, setProjectTabBefore, tabId, type ProjectPageEntry } from "../src/renderer/src/lib/projectPages";
import { mergeProjectTabs, type ProjectTabEntry } from "../src/renderer/src/lib/projectTabs";

const tab = (name: string, order: number) => ({ moduleId: "m", mode: "show", item: { id: `m.${name}`, tab: name, order, titleKey: "projects.nav" } }) as unknown as ProjectTabEntry;
const page = (name: string) => ({ moduleId: "p", mode: "show", item: { id: `p.${name}`, page: name, order: 1, titleKey: "projects.nav" } }) as unknown as ProjectPageEntry;
const ids = (entries: ProjectTabEntry[], pages: ProjectPageEntry[] = []) => projectPageTabs(mergeProjectTabs(entries), pages).map(tabId);

setProjectTabBefore("agenda", "delegations");

describe("project page tab order", () => {
  it("议程 goes between 成员 and 委托; other module tabs and pages stay after 设置", () => {
    expect(ids([tab("artifacts", 250), tab("services", 260), tab("agenda", 15), tab("third-party", 5)], [page("addon")])).toEqual(
      ["overview", "members", "agenda", "delegations", "artifacts", "services", "memory", "settings", "third-party", "addon"],
    );
  });
  it("without the 议程 tab (the project has agendas off) the fixed order is unchanged", () => {
    expect(ids([tab("artifacts", 250), tab("services", 260)])).toEqual(["overview", "members", "delegations", "artifacts", "services", "memory", "settings"]);
  });
  it("a placement before a page the host does not offer falls back to after the fixed pages", () => {
    setProjectTabBefore("later", "artifacts");
    expect(ids([tab("later", 1)])).toEqual(["overview", "members", "delegations", "memory", "settings", "later"]);
    expect(ids([tab("later", 1), tab("artifacts", 250)])).toEqual(["overview", "members", "delegations", "later", "artifacts", "memory", "settings"]);
  });
  it("the agenda module registers it", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(new URL("../src/renderer/src/modules/agenda/index.ts", import.meta.url), "utf8")).toContain('setProjectTabBefore(AGENDA_TAB, "delegations");');
  });
});
