// Owner 2026-12-10: a plain notice must not push out a toast that still offers 撤销 (the ACP repin result arrived while
// the upgrade's undo toast was up and replaced it). It joins that toast's text; 撤销 and its time stay.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const { SHELF_TOAST_MS, dismissShelfToast, showShelfToast, undoShelfToast, useShelfToast } = await import("../src/renderer/src/lib/shelves");

afterEach(() => { dismissShelfToast(); vi.useRealTimers(); });

describe("an undo toast is not pushed out by a notice", () => {
  it("joins the notice to the undo toast's text and keeps 撤销 for the rest of its time", () => {
    vi.useFakeTimers();
    const undo = vi.fn();
    showShelfToast("Kimi：已升级 1 个智能体", undo);
    const id = useShelfToast.getState().toast!.id;
    vi.advanceTimersByTime(SHELF_TOAST_MS - 2000);
    showShelfToast("Kimi：1 个智能体已在新版本上重启");
    const t = useShelfToast.getState().toast!;
    expect(t.id).toBe(id);
    expect(t.text).toBe("Kimi：已升级 1 个智能体\nKimi：1 个智能体已在新版本上重启");
    expect(t.undo).toBeTruthy();
    undoShelfToast();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("the merged toast still goes when the undo toast's own time is up", () => {
    vi.useFakeTimers();
    showShelfToast("a", () => {});
    vi.advanceTimersByTime(SHELF_TOAST_MS - 1000);
    showShelfToast("b");
    vi.advanceTimersByTime(1001);
    expect(useShelfToast.getState().toast).toBeNull();
  });

  it("a notice replaces a notice, and a new undo toast replaces an undo toast", () => {
    showShelfToast("a");
    showShelfToast("b");
    expect(useShelfToast.getState().toast!.text).toBe("b");
    const first = vi.fn();
    showShelfToast("c", first);
    showShelfToast("d", () => {});
    expect(useShelfToast.getState().toast!.text).toBe("d");
  });
});
