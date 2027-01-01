// @vitest-environment jsdom
// The diff card's git diff read (owner 2026-11-16 audit, same pattern as the 文件 panel): a busy host retries by
// itself behind a plain line, anything else waits for 重新加载; the raw code goes in the tooltip.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ gitDiff: vi.fn(), revision: 0 }));
vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({ ...(await importOriginal<object>()), useI18n: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("../src/renderer/src/store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useApp: Object.assign((select: (s: unknown) => unknown) => select({}), { getState: () => ({}), setState: () => {}, subscribe: () => () => {} }),
  selectedFeatures: () => new Set(["workspace-fs"]),
  sidebarOf: () => null,
}));
vi.mock("../src/renderer/src/lib/useViewerRefresh", () => ({ useViewerRefresh: () => ({ revision: fx.revision }) }));
vi.mock("../src/renderer/src/components/UnifiedDiff", () => ({ UnifiedDiff: ({ text }: { text: string }) => h("pre", { "data-diff": "" }, text) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { DiffBody } = await import("../src/renderer/src/modules/diff/DiffView");
const { WorkspaceContext, NO_DIR_VERSIONS } = await import("../src/renderer/src/lib/workspaceView");

let root: Root, host: HTMLDivElement;
beforeEach(() => {
  fx.gitDiff.mockReset();
  fx.revision = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const ctx = { hostId: "local", api: { gitDiff: (...a: unknown[]) => fx.gitDiff(...a) } as never, scope: { kind: "session" as const, id: "eva" }, revision: 0, git: null, gitIssue: null, reloadGit: () => {}, dirs: NO_DIR_VERSIONS };
const render = (path = "src/main.ts", hostId = ctx.hostId) => act(async () => root.render(h(WorkspaceContext.Provider, { value: { ...ctx, hostId } }, h(DiffBody, { instance: { id: "d1", state: { source: "git", path } }, visible: true, setState: () => {}, close: () => {} } as never))));
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => {}); };
const line = () => host.querySelector<HTMLElement>("[data-read-issue]");
const notice = () => host.querySelector<HTMLElement>("[data-diff-truncated][role=status]");

it("keeps the truncation notice with its diff through a failed refresh until a full read succeeds", async () => {
  fx.gitDiff.mockResolvedValueOnce({ diff: "+first", truncated: true })
    .mockRejectedValueOnce(new Error("git_failed: unavailable"))
    .mockResolvedValueOnce({ diff: "+full", truncated: false });
  await render();
  expect(notice()?.textContent).toBe("diff.truncated");
  expect(host.querySelector("[data-diff]")?.textContent).toBe("+first");
  fx.revision++;
  await render();
  expect(line()?.getAttribute("data-read-issue")).toBe("failed");
  expect(notice()?.textContent).toBe("diff.truncated");
  expect(host.querySelector("[data-diff]")?.textContent).toBe("+first");
  await act(async () => line()!.querySelector("button")!.click());
  expect(notice()).toBeNull();
  expect(line()).toBeNull();
  expect(host.querySelector("[data-diff]")?.textContent).toBe("+full");
});

it("does not claim there are no changes when a truncated response has no text", async () => {
  fx.gitDiff.mockResolvedValueOnce({ diff: "", truncated: true }).mockResolvedValueOnce({ diff: "" });
  await render();
  expect(notice()?.textContent).toBe("diff.truncatedEmpty");
  expect(host.textContent).not.toContain("diff.noDiff");
  expect(host.querySelector("[data-diff]")).toBeNull();
  await render("other.ts");
  expect(notice()).toBeNull();
  expect(host.textContent).toContain("diff.noDiff");
});

it.each([["other.ts", "local"], ["src/main.ts", "remote"]])("ignores a late truncated read after switching to %s on %s", async (path, hostId) => {
  let finish!: (result: { diff: string; truncated: boolean }) => void;
  fx.gitDiff.mockResolvedValueOnce({ diff: "+original", truncated: true })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ diff: "+current" });
  await render();
  fx.revision++;
  await render();
  await render(path, hostId);
  await act(async () => finish({ diff: "+stale", truncated: true }));
  expect(fx.gitDiff).toHaveBeenCalledTimes(3);
  expect(host.querySelector("[data-diff]")?.textContent).toBe("+current");
  expect(notice()).toBeNull();
});

it("a busy diff read retries by itself, then shows the diff", async () => {
  fx.gitDiff.mockRejectedValueOnce(new Error("heavy_read_capacity_exceeded: heavy-read wait queue is full; retry shortly")).mockResolvedValue({ diff: "+hello" });
  await render();
  await settle();
  expect(line()!.getAttribute("data-read-issue")).toBe("retrying");
  expect(line()!.textContent).toContain("diff.retrying");
  expect(line()!.title).toContain("heavy_read_capacity_exceeded");
  await act(async () => new Promise((r) => setTimeout(r, 1_100)));
  await settle();
  expect(fx.gitDiff).toHaveBeenCalledTimes(2);
  expect(line()).toBeNull();
  expect(host.querySelector("[data-diff]")!.textContent).toBe("+hello");
});

it("a diff read that will not recover by itself waits for 重新加载", async () => {
  fx.gitDiff.mockRejectedValueOnce(new Error("git_failed: fatal: bad revision")).mockResolvedValue({ diff: "+fixed" });
  await render();
  await settle();
  expect(line()!.getAttribute("data-read-issue")).toBe("failed");
  expect(line()!.textContent).toContain("diff.failed");
  expect(host.textContent).not.toContain("fatal: bad revision");
  await act(async () => new Promise((r) => setTimeout(r, 1_100)));
  expect(fx.gitDiff).toHaveBeenCalledTimes(1);
  await act(async () => line()!.querySelector("button")!.click());
  await settle();
  expect(fx.gitDiff).toHaveBeenCalledTimes(2);
  expect(host.querySelector("[data-diff]")!.textContent).toBe("+fixed");
});
