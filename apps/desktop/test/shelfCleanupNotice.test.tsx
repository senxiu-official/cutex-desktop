// @vitest-environment jsdom
// The Shelf's unfinished clean-ups (review of a0c4df3cc P2-1, lib/closeCleanups): one card above the toast that a later
// toast (「已关闭… · 撤销」) never replaces; its × folds it into a small mark that opens it again; 重试 / 不再处理.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (orig) => ({ ...(await orig<object>()), useI18n: () => ({ t: (key: string, v?: Record<string, unknown>) => (v ? `${key}:${JSON.stringify(v)}` : key), locale: "zh-CN" }) }));

const { ShelfToast } = await import("../src/renderer/src/components/side/ShelfToast");
const { showShelfToast, dismissShelfToast } = await import("../src/renderer/src/lib/shelves");
const { CLOSE_CLEANUP_MS, noteUnfinishedCleanup, resetUnfinishedCleanups, runCloseCleanups, useUnfinishedCleanups } = await import("../src/renderer/src/lib/closeCleanups");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let node: HTMLDivElement, root: Root;
beforeEach(() => {
  resetUnfinishedCleanups();
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(() => { act(() => root.unmount()); node.remove(); act(() => dismissShelfToast()); });
const q = (s: string) => document.body.querySelector<HTMLElement>(s);

describe("the unfinished clean-ups' card", () => {
  it("describes a pending page close and stops asking once its late receipt arrives", async () => {
    vi.useFakeTimers();
    try {
      let finish!: () => void;
      const reply = new Promise<void>(resolve => { finish = resolve; });
      const closing = runCloseCleanups([{ name: "Page", kind: "browser.tab", run: () => reply }]);
      await vi.advanceTimersByTimeAsync(CLOSE_CLEANUP_MS);
      await closing;
      act(() => root.render(h(ShelfToast)));
      expect(q("[data-cleanup-pending]")!.textContent).toContain("side.closePagePending");
      expect(q("[data-cleanup-retry]")!.textContent).toBe("side.closePageRetry");
      expect(q("[data-cleanup-forget]")!.getAttribute("data-tip")).toBe("side.closePageForgetHint");
      await act(async () => { finish(); });
      expect(q("[data-cleanup-pending]")).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it("stays beside a later 撤销 toast, says how many, and 重试 runs each", async () => {
    const runs: string[] = [];
    const run = (name: string, ok: () => boolean) => async () => (runs.push(name), ok());
    let ready = false;
    act(() => {
      noteUnfinishedCleanup("终端 1", run("t1", () => ready));
      noteUnfinishedCleanup("侧边对话", run("side", () => false));
    });
    act(() => root.render(h(ShelfToast)));
    act(() => showShelfToast("已关闭「文件」", () => {}));
    expect(q("[data-cleanup-pending]")!.getAttribute("data-cleanup-pending")).toBe("2");
    expect(q("[data-cleanup-pending]")!.textContent).toContain("side.closeCleanupFailedN");
    expect(q("[data-shelf-undo]")).not.toBeNull();
    ready = true;
    await act(async () => q("[data-cleanup-retry]")!.click());
    expect(runs.sort()).toEqual(["side", "t1"]);
    expect(useUnfinishedCleanups.getState().items.map((i) => i.name)).toEqual(["侧边对话"]);
    expect(q("[data-cleanup-pending]")!.textContent).toContain("side.closeCleanupFailed:");
  });

  it("× folds it into a mark that opens it again; a new failure opens it; 不再处理 lets them be", () => {
    act(() => noteUnfinishedCleanup("终端 1", async () => false));
    act(() => root.render(h(ShelfToast)));
    act(() => q("[data-cleanup-fold]")!.click());
    expect(q("[data-cleanup-pending]")).toBeNull();
    expect(q("[data-cleanup-mark]")!.textContent).toContain("side.closeCleanupMark");
    act(() => q("[data-cleanup-mark]")!.click());
    expect(q("[data-cleanup-pending]")).not.toBeNull();
    act(() => q("[data-cleanup-fold]")!.click());
    act(() => noteUnfinishedCleanup("终端 2", async () => false));
    expect(q("[data-cleanup-pending]")!.getAttribute("data-cleanup-pending")).toBe("2");
    act(() => q("[data-cleanup-forget]")!.click());
    expect(q("[data-cleanup-pending]")).toBeNull();
    expect(q("[data-cleanup-mark]")).toBeNull();
  });
});
