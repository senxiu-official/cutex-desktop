// @vitest-environment jsdom
// 工作流 runs as a long list (docs/ui/long-list.md; review 988db6ac8 P3): a link to a finished run shows it under 全部 and
// expanded; a new link on the open page expands its run; the state word is something the filter finds; the order says
// what it is. Review 71e1792b0: a new link clears the filter word or scope that hides its run.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ runs: [] as object[] }));
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/modules/app", () => ({ services: {} }));
vi.mock("../src/renderer/src/store", async (original) => ({ ...(await original<object>()), featuresOf: () => new Set(["workflows"]), useApp: (select: (s: object) => unknown) => select({}) }));
vi.mock("../src/renderer/src/modules/workflows/store", () => ({
  useRuns: () => ({ runs: fx.runs, loaded: true, error: null }), useFocusHost: () => "local",
  useRunDetailState: () => ({ run: null, gone: false }), loadRun: vi.fn(async () => {}), loadRuns: vi.fn(async () => {}),
}));
const { WorkflowsPage } = await import("../src/renderer/src/modules/workflows/WorkflowsPage");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const run = (i: number, state: string) => ({
  runId: `wr-${i}`, seq: i, name: `run-${i}`, description: "", phases: [], author: { kind: "owner" }, cwd: "/", scriptSha256: "x", limits: { maxAgents: 1, maxTokens: 1 },
  stepProfiles: [], models: [], state, counts: { done: 0, cached: 0, failed: 0, running: 0, pending: 0, total: 0 }, tokens: 0, hasResult: false, warnings: [],
  createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), revision: 1,
});
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const mount = (runId?: string) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(h(WorkflowsPage, { params: runId ? { runId } : {} })));
};
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const expanded = () => [...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded=true]")].map((b) => b.textContent ?? "");

it("a link to a finished run: shown under 全部 and expanded", () => {
  fx.runs = [run(1, "running"), run(2, "completed"), run(3, "completed")];
  mount("wr-2");
  expect(host.querySelector('[role=radio][aria-checked=true]')?.textContent).toBe("workflows.scope.all");
  expect(expanded().some((text) => text.includes("run-2"))).toBe(true);
});

it("a new link on the open page expands its run; the order is said", () => {
  fx.runs = [run(1, "running"), run(2, "running")];
  mount();
  expect(expanded()).toEqual([]);
  expect(host.querySelector("[data-list-order]")?.textContent).toBe("list.order.newest");
  act(() => root.render(h(WorkflowsPage, { params: { runId: "wr-1" } })));
  expect(expanded().some((text) => text.includes("run-1"))).toBe(true);
});

it("the filter finds a run by its state word", () => {
  fx.runs = Array.from({ length: 10 }, (_, i) => run(i, i === 4 ? "failed" : "running"));
  mount();
  act(() => host.querySelector<HTMLButtonElement>('[role=radio]:nth-child(3)')!.click());
  const input = host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "workflows.state.failed"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect([...host.querySelectorAll("[data-workflow-runs] > div")]).toHaveLength(1);
});

// Review 71e1792b0 P3 3: a link arriving on a page whose filter or scope hides its run clears what hides it.
it("a new link clears a filter word or a scope that hides its run", () => {
  fx.runs = Array.from({ length: 12 }, (_, i) => run(i, i === 4 ? "running" : "completed"));
  mount();
  act(() => host.querySelector<HTMLButtonElement>('[role=radio]:nth-child(3)')!.click());
  const input = host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "run-11"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  act(() => root.render(h(WorkflowsPage, { params: { runId: "wr-4" } })));
  expect(host.querySelector<HTMLInputElement>("[data-settings-list-filter] input")!.value).toBe("");
  expect(expanded().some((text) => text.includes("run-4"))).toBe(true);
});

it("a new link to a running run while 已结束 is chosen shows it under 全部", () => {
  fx.runs = Array.from({ length: 12 }, (_, i) => run(i, i === 4 ? "running" : "completed"));
  mount();
  act(() => host.querySelector<HTMLButtonElement>('[role=radio]:nth-child(2)')!.click());
  expect(host.querySelector('[role=radio][aria-checked=true]')?.textContent).toBe("workflows.scope.closed");
  act(() => root.render(h(WorkflowsPage, { params: { runId: "wr-4" } })));
  expect(host.querySelector('[role=radio][aria-checked=true]')?.textContent).toBe("workflows.scope.all");
  expect(expanded().some((text) => text.includes("run-4"))).toBe(true);
});

// 长列表 batch 1: the runs page is the list — 20 a page with the pager at the bottom; a link turns to its run's page.
it("20 runs a page; a link to an older run turns to its page and expands it", () => {
  fx.runs = Array.from({ length: 45 }, (_, i) => run(i, "running"));
  mount();
  const rows = () => [...host.querySelectorAll("[data-workflow-runs] > div")].length;
  expect(rows()).toBe(20);
  expect(host.querySelector("[data-list-pager-range]")?.textContent).toBe("list.pager.range");
  act(() => root.render(h(WorkflowsPage, { params: { runId: "wr-0" } })));
  expect(rows()).toBe(5);
  expect(host.querySelector("[data-list-page][aria-current=page]")?.textContent).toBe("3");
  expect(expanded().some((text) => text.includes("run-0"))).toBe(true);
});
