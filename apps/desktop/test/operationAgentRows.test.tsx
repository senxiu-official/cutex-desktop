// @vitest-environment jsdom
// 后台操作 › 升级运行时包 (owner 2026-12-29): an item about an agent names its project (or 独立) and has 打开; an archived
// agent whose saved model or reasoning effort is gone is a grey skip summed up in one line (「跳过 2 个已归档（模型已不可用）」),
// not a red failure; an active agent refused for the same reason says so in words; other refusals keep cutex's text.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RuntimePackageRun } from "../src/shared/ipc";

const fx = vi.hoisted(() => ({
  places: {} as Record<string, string>,
  unread: new Set<string>(),
  open: vi.fn(async () => true),
  ensureArchived: vi.fn(async () => {}),
}));
vi.mock("../src/renderer/src/i18n", () => ({
  useI18n: () => ({ t: (k: string, v?: { n?: number }) => (v?.n !== undefined ? `${k}:${v.n}` : k) }),
  translate: (k: string) => k,
}));
vi.mock("../src/renderer/src/store", () => {
  const state = { hosts: null, ensureArchived: fx.ensureArchived };
  return { useApp: Object.assign((sel: (s: typeof state) => unknown) => sel(state), { getState: () => state }) };
});
vi.mock("../src/renderer/src/lib/operationAgent", () => ({
  agentPlace: (_s: unknown, host: string, id: string) => (host === "local" ? fx.places[id] ?? null : null),
  agentMaybeUnread: (_s: unknown, _host: string, id: string) => fx.unread.has(id),
  openOperationAgent: fx.open,
}));
vi.mock("../src/renderer/src/components/AnchoredPanel", () => ({ AnchoredPanel: ({ children }: { children: unknown }) => h("div", null, children as string) }));
vi.mock("../src/renderer/src/components/MenuParts", () => ({ FloatHead: () => null }));
vi.mock("@cutex-desktop/ui-icons", () => ({ Icon: () => null }));

const { OperationsList } = await import("../src/renderer/src/components/BackgroundOperations");
const { beginRuntimeOperation } = await import("../src/renderer/src/lib/runtimeOperations");
const { useBackgroundOperations } = await import("../src/renderer/src/lib/backgroundOperations");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const GONE = "Model gpt-5.1-codex-max is unavailable for this runtime.";
const item = (id: string, state: string, code: string | null, reason: string | null) => ({ cutexSessionId: id, name: `Agent ${id}`, state, code, reason });
const run = (items: ReturnType<typeof item>[]) => ({ runId: "r1", state: "completed", items } as unknown as RuntimePackageRun);

let node: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  fx.places = {}; fx.unread = new Set(); fx.open.mockReset().mockResolvedValue(true); fx.ensureArchived.mockClear();
  useBackgroundOperations.setState({ operations: [] });
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); });

function show(items: ReturnType<typeof item>[]) {
  const receipt = beginRuntimeOperation("local", false, vi.fn(), vi.fn(), vi.fn());
  receipt.native(run(items));
  receipt.finish();
  act(() => root.render(h(OperationsList, { anchor: { current: null }, onClose: () => {} })));
}
const rows = () => [...node.querySelectorAll<HTMLElement>("[data-operation-item]")];
const row = (name: string) => rows().find((r) => r.textContent!.includes(name))!;

it("sums up archived skips for a gone model in one grey line, and lists them on a click", () => {
  show([
    item("a", "skipped", "modelUnavailable", `${GONE} The agent is archived: restore it, choose another model or reasoning effort, then upgrade it.`),
    item("b", "skipped", "modelUnavailable", GONE),
    item("c", "failed", "applyFailed", "bundle unreadable"),
  ]);
  const fold = node.querySelector<HTMLElement>("[data-operation-fold]")!;
  expect(fold.textContent).toBe("runtimePackages.fold.modelUnavailable:2");
  expect(rows().map((r) => r.dataset.operationItem)).toEqual(["failed"]);
  act(() => fold.querySelector("button")!.click());
  expect(rows().map((r) => r.dataset.operationItem)).toEqual(["skipped", "skipped", "failed"]);
  // Our words, not cutex's English (kept in the hover).
  expect(row("Agent a").textContent).toContain("runtimePackages.skip.modelUnavailable");
  expect(row("Agent a").textContent).not.toContain("unavailable for this runtime");
  expect(row("Agent a").querySelector("[data-tip*='unavailable for this runtime']")).not.toBeNull();
  // The op is not marked failed for the skips: one failure (c).
  expect(node.textContent).toContain("operations.failedCount:1");
});

it("an active agent refused for a gone model or effort says so; another refusal keeps cutex's text", () => {
  show([
    item("a", "failed", "reviewRefused", `owner_action_required: current runtime home is invalid: ${GONE}`),
    item("b", "failed", "reviewRefused", "owner_action_required: current runtime home is invalid: reasoning effort xhigh is not offered by model gpt-5; choose one of: low, medium"),
    item("c", "failed", "reviewRefused", "owner_action_required: the runtime package identity does not match"),
  ]);
  expect(row("Agent a").textContent).toContain("runtimePackages.fail.modelUnavailable");
  expect(row("Agent b").textContent).toContain("runtimePackages.fail.modelUnavailable");
  expect(row("Agent c").textContent).toContain("the runtime package identity does not match");
});

it("names the project or 独立 and opens the agent; an agent the lists do not have gets neither", () => {
  fx.places = { a: "reader", b: "" };
  show([item("a", "failed", "applyFailed", "x"), item("b", "failed", "applyFailed", "y"), item("c", "failed", "applyFailed", "z")]);
  expect(row("Agent a").querySelector("[data-operation-place]")!.textContent).toBe("reader");
  expect(row("Agent b").querySelector("[data-operation-place]")!.textContent).toBe("operations.independent");
  expect(row("Agent c").querySelector("[data-operation-place]")).toBeNull();
  expect(row("Agent c").querySelector("[data-operation-open]")).toBeNull();
  act(() => row("Agent a").querySelector<HTMLButtonElement>("[data-operation-open]")!.click());
  expect(fx.open).toHaveBeenCalledWith("local", "a");
});

it("a fold's line stands where its first skip was, keeping the operation's order", () => {
  show([
    item("a", "moved", null, null),
    item("b", "skipped", "modelUnavailable", GONE),
    item("c", "failed", "applyFailed", "x"),
    item("d", "skipped", "modelUnavailable", GONE),
  ]);
  const list = [...node.querySelectorAll<HTMLElement>("[data-operation-item], [data-operation-fold]")].filter((e) => !e.parentElement!.closest("[data-operation-fold]"));
  expect(list.map((e) => e.dataset.operationItem ?? "fold")).toEqual(["done", "fold", "failed"]);
});

it("打开 says the agent is gone when the host no longer lists it at the click", async () => {
  fx.places = { a: "reader" };
  fx.open.mockResolvedValueOnce(false);
  show([item("a", "failed", "applyFailed", "x")]);
  const open = row("Agent a").querySelector<HTMLButtonElement>("[data-operation-open]")!;
  await act(async () => { open.click(); });
  expect(open.disabled).toBe(true);
  expect(open.dataset.tip).toBe("mention.agentUnknown");
});

it("reads the host's archived agents while its rows show one the lists do not have yet", () => {
  fx.unread = new Set(["a"]);
  show([item("a", "failed", "applyFailed", "x")]);
  expect(fx.ensureArchived).toHaveBeenCalledWith("local");
});
