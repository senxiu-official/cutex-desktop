// @vitest-environment jsdom
// 长列表 C (docs/ui/long-list.md): the PA Shelf's project lists get a filter once long, on what a row shows — the
// project's name, its host and its Director (ShelfProjects useProjectSearch / ProjectSearchBar).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary } from "@cutex-desktop/protocol";
import type { PaProjectRef } from "../src/shared/personalAssistants";
import type { PaHost } from "../src/renderer/src/modules/personal-assistants/paHooks";

vi.mock("../src/renderer/src/i18n", async (original) => ({ ...(await original<object>()), useI18n: () => ({ t: (k: string, v?: Record<string, unknown>) => (v ? `${k}:${Object.values(v).join(",")}` : k), locale: "en" }) }));

const { useProjectSearch, ProjectSearchBar } = await import("../src/renderer/src/modules/personal-assistants/ShelfProjects");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORDS = ["Apple", "Banana", "Cherry", "Damson", "Elder", "Fig", "Grape", "Honeydew", "Kiwi", "Lemon"];
const project = (word: string, i: number): ProjectSummary => ({
  project_id: `p${i}`, authority_epoch: 1, director_cutex_session_id: `cutex.dir-${i}`,
  presentation: { display_name: `${word} project`, badge_label: word.slice(0, 1), color: "blue" }, active_member_count: 1, lifecycle: "active",
});
const paHost = (hostId: string, label: string, instanceId: string, projects: ProjectSummary[], names: [string, string][]): PaHost => ({
  hostId, look: null, label, online: true, instanceId, supported: true, features: {} as PaHost["features"], projects, names: new Map(names),
});
// p0–p4 on 「Laptop」, p5–p9 on 「Server」; Directors named after their project, but p3's is 「Zelda」.
const all = WORDS.map(project);
const hosts = [
  paHost("h1", "Laptop", "inst-1", all.slice(0, 5), all.slice(0, 5).map((p, i) => [p.director_cutex_session_id!, i === 3 ? "Zelda" : `${WORDS[i]} Director`])),
  paHost("h2", "Server", "inst-2", all.slice(5), all.slice(5).map((p, i) => [p.director_cutex_session_id!, `${WORDS[i + 5]} Director`])),
];
const refs: PaProjectRef[] = all.map((p, i) => ({ instanceId: i < 5 ? "inst-1" : "inst-2", projectId: p.project_id }));
const whereOf = (ref: PaProjectRef) => hosts.find((x) => x.instanceId === ref.instanceId);

type Status = { issue?: string | null; lifecycle?: string; director?: { sessionId: string | null; epoch: number } | null };
function Harness({ list, statuses = null, loadedOnly = false }: { list: readonly PaProjectRef[]; statuses?: Map<string, Status> | null; loadedOnly?: boolean }) {
  const search = useProjectSearch(list, whereOf, (ref) => (statuses?.get(ref.projectId) ?? null) as never);
  return h("div", null, h(ProjectSearchBar, { search, loadedOnly }), h("ul", null, search.matched.map((ref) => h("li", { key: ref.projectId, "data-ref": ref.projectId }, ref.projectId))));
}

let root: Root | undefined;
let box: HTMLDivElement;
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; box?.remove(); });
const render = (list: readonly PaProjectRef[], extra: { statuses?: Map<string, Status>; loadedOnly?: boolean } = {}) => {
  box = document.createElement("div"); document.body.append(box); root = createRoot(box);
  act(() => root!.render(h(Harness, { list, ...extra })));
  return box;
};
const setInput = (input: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const filterInput = (out: HTMLElement) => out.querySelector("[data-settings-list-filter] input") as HTMLInputElement | null;
const shown = (out: HTMLElement) => [...out.querySelectorAll("li[data-ref]")].map((li) => li.getAttribute("data-ref"));

describe("Shelf projects: 长列表 C filter", () => {
  it("over 8 projects the bar offers a filter; the project's name narrows", () => {
    const out = render(refs);
    expect(shown(out)).toHaveLength(10);
    const input = filterInput(out);
    expect(input).not.toBeNull();
    setInput(input!, "cherry PROJ");
    expect(shown(out)).toEqual(["p2"]);
  });
  it("the host's label and the Director's name narrow too", () => {
    const out = render(refs);
    setInput(filterInput(out)!, "server");
    expect(shown(out)).toEqual(["p5", "p6", "p7", "p8", "p9"]);
    setInput(filterInput(out)!, "zelda");
    expect(shown(out)).toEqual(["p3"]);
  });
  it("a query that keeps none says so", () => {
    const out = render(refs);
    setInput(filterInput(out)!, "zucchini");
    expect(shown(out)).toEqual([]);
    expect(out.querySelector("[data-list-filter-none]")).not.toBeNull();
  });
  it("8 projects or fewer: no filter", () => {
    const out = render(refs.slice(0, 8));
    expect(filterInput(out)).toBeNull();
  });

  // Review baad8760d: the row's status line as it picks it — the agenda's issue first, then archived / its Director /
  // 主管空缺 — and again once the agenda's statuses arrive.
  it("matches the status line the row shows, and follows the statuses when they arrive", () => {
    const out = render(refs);
    setInput(filterInput(out)!, "zelda");
    expect(shown(out)).toEqual(["p3"]);
    const statuses = new Map<string, Status>([
      ["p3", { issue: "unreadable", lifecycle: "active", director: { sessionId: "cutex.dir-3", epoch: 2 } }],
      ["p4", { issue: null, lifecycle: "archived", director: { sessionId: null, epoch: 0 } }],
    ]);
    act(() => root!.render(h(Harness, { list: refs, statuses })));
    expect(shown(out)).toEqual([]);
    setInput(filterInput(out)!, "projectIssue:unreadable");
    expect(shown(out)).toEqual(["p3"]);
    setInput(filterInput(out)!, "projectArchived");
    expect(shown(out)).toEqual(["p4"]);
    setInput(filterInput(out)!, "shelf.projects.noDirector");
    expect(shown(out)).toEqual(["p4"]);
  });

  // Review baad8760d: a scope with more pages says the filter only looks at what is loaded.
  it("with more pages, the bar and the none note say loaded-only", () => {
    const out = render(refs, { loadedOnly: true });
    expect(out.querySelector("[data-list-loaded-only]")).not.toBeNull();
    setInput(filterInput(out)!, "zucchini");
    expect(out.querySelector("[data-list-filter-none]")?.getAttribute("data-list-filter-none")).toBe("loaded");
  });
});
