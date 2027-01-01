// @vitest-environment jsdom
// 接下来 keeps still (lib/steadyTray, owner 2026-12-10): rows leave at once; rows that usually come and go within a
// moment (a 待读留言 note read at the next step, the 主机正忙 hold) show only once they have stayed SETTLE_MS.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTLE_MS, useSettled, useSettledFlag } from "../src/renderer/src/lib/steadyTray";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useSettled", () => {
  let root: ReturnType<typeof createRoot>;
  let host: HTMLDivElement;
  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  function Rows({ keys }: { keys: string[] }) {
    const settled = useSettled(keys);
    return h("div", { "data-testid": "rows" }, [...settled].sort().join(","));
  }
  function Flag({ on }: { on: boolean }) {
    return h("div", { "data-testid": "flag" }, useSettledFlag(on) ? "on" : "off");
  }
  const text = (id: string) => host.querySelector(`[data-testid="${id}"]`)!.textContent;
  const rows = (keys: string[]) => act(() => root.render(h(Rows, { keys })));

  it("a key shows once it has stayed SETTLE_MS, without another render from outside", () => {
    rows(["a"]);
    expect(text("rows")).toBe("");
    act(() => void vi.advanceTimersByTime(SETTLE_MS - 50));
    expect(text("rows")).toBe("");
    act(() => void vi.advanceTimersByTime(100));
    expect(text("rows")).toBe("a");
  });

  it("a key that leaves goes at once, and one coming back starts over", () => {
    rows(["a"]);
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 20));
    rows([]);
    expect(text("rows")).toBe("");
    rows(["a"]);
    expect(text("rows")).toBe("");
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 20));
    expect(text("rows")).toBe("a");
  });

  it("keys settle on their own clocks; a key read in quickly never shows", () => {
    rows(["a"]);
    act(() => void vi.advanceTimersByTime(600));
    rows(["a", "b"]);
    act(() => void vi.advanceTimersByTime(700));
    expect(text("rows")).toBe("a");
    rows(["a"]);
    act(() => void vi.advanceTimersByTime(SETTLE_MS));
    expect(text("rows")).toBe("a");
  });

  it("useSettledFlag: a flag flipping faster than SETTLE_MS stays off", () => {
    for (let i = 0; i < 5; i++) {
      act(() => root.render(h(Flag, { on: true })));
      act(() => void vi.advanceTimersByTime(800));
      expect(text("flag")).toBe("off");
      act(() => root.render(h(Flag, { on: false })));
      act(() => void vi.advanceTimersByTime(800));
    }
    act(() => root.render(h(Flag, { on: true })));
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 20));
    expect(text("flag")).toBe("on");
    act(() => root.render(h(Flag, { on: false })));
    expect(text("flag")).toBe("off");
  });
});
