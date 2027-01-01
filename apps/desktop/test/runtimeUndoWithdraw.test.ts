// Review C P3-3 (2026-12-26): once 放弃撤销并删除 gives an upgrade's undo records up, the upgrade's 撤销 toast goes at once
// instead of staying until pressed and then failing.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const { dismissShelfToast, showShelfToast, undoShelfToast, useShelfToast } = await import("../src/renderer/src/lib/shelves");
const { offerUndo, withdrawUndo } = await import("../src/renderer/src/lib/undoToast");

afterEach(() => { dismissShelfToast(); vi.useRealTimers(); });

describe("withdrawUndo", () => {
  it("removes the keyed undo toast while it is showing", () => {
    vi.useFakeTimers();
    const undo = vi.fn();
    offerUndo("已升级 2 个智能体", undo, "runtime-upgrade-undo:eva");
    expect(useShelfToast.getState().toast?.undo).toBeTruthy();
    withdrawUndo("runtime-upgrade-undo:eva");
    expect(useShelfToast.getState().toast).toBeNull();
    expect(undo).not.toHaveBeenCalled();
  });

  it("leaves other toasts alone: another key, a toast that replaced it, or one already used", () => {
    vi.useFakeTimers();
    offerUndo("a", () => {}, "runtime-upgrade-undo:eva");
    withdrawUndo("runtime-upgrade-undo:remote");
    expect(useShelfToast.getState().toast?.text).toBe("a");
    showShelfToast("其他操作", () => {});
    withdrawUndo("runtime-upgrade-undo:eva");
    expect(useShelfToast.getState().toast?.text).toBe("其他操作");
    const undo = vi.fn();
    offerUndo("b", undo, "runtime-upgrade-undo:eva");
    undoShelfToast();
    expect(undo).toHaveBeenCalledTimes(1);
    showShelfToast("c", () => {});
    withdrawUndo("runtime-upgrade-undo:eva");
    expect(useShelfToast.getState().toast?.text).toBe("c");
  });

  it("a plain notice joined to the undo toast goes with it", () => {
    vi.useFakeTimers();
    offerUndo("已升级 1 个智能体", () => {}, "k");
    showShelfToast("1 个智能体已重启");
    withdrawUndo("k");
    expect(useShelfToast.getState().toast).toBeNull();
  });
});
