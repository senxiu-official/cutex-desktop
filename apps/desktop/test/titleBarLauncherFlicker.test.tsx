// @vitest-environment jsdom
// Owner 2026-12-05 (「侧栏模式顶部一直在闪动」, .claude/previews/owner-shots-20261205/sidebar-mode-header-flicker.png): with
// the Shelf open, at one window width the title bar's launchers went 1 → 2 → 1 … every frame. The fit measured the
// launcher strip only; the ⓘ that shows beside a launcher that opens several took its 16 px from the title too, so
// showing the second launcher left room for one, and showing one left room for two. The fit now measures the strip
// with its ⓘ and counts the ⓘ: one answer per window width, whatever it showed before.
import { act, createElement as h, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fitLaunchers } from "../src/renderer/src/lib/sideLaunchers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { useLauncherFit, LAUNCHER_SIZE, LAUNCHER_INFO_SIZE, TITLE_MIN } = await import("../src/renderer/src/lib/sideLauncherView");

describe("fitLaunchers with the ⓘ", () => {
  it("the ⓘ takes room once the first multi launcher is among those shown", () => {
    const info = { from: 1, width: 16 };
    expect(fitLaunchers(66, 3, 30, info)).toBe(1); // 2 × 30 + 16 = 76 > 66
    expect(fitLaunchers(76, 3, 30, info)).toBe(2);
    expect(fitLaunchers(59, 3, 30, info)).toBe(1);
    expect(fitLaunchers(66, 3, 30, { from: -1, width: 16 })).toBe(2); // no multi launcher: no ⓘ
    expect(fitLaunchers(45, 3, 30, { from: 0, width: 16 })).toBe(0);
    expect(fitLaunchers(46, 3, 30, { from: 0, width: 16 })).toBe(1);
  });
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const observers: (() => void)[] = [];
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  observers.length = 0;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: () => void) {
        observers.push(() => this.cb());
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("title bar launchers near the width where one more fits", () => {
  it("settle on one count; observing again never flips it", () => {
    // The bar's middle: the title (flex-1) gets what the launcher group leaves. Pinned: files (single), chat (multi), browser.
    const INFO_FROM = 1;
    let middle = 0;
    let shown = 0;
    const groupWidth = () => shown * LAUNCHER_SIZE + (shown > INFO_FROM ? LAUNCHER_INFO_SIZE : 0);
    const Probe = () => {
      const group = useRef<HTMLSpanElement>(null);
      shown = useLauncherFit(group, 3, INFO_FROM);
      return h(
        "header",
        null,
        h("div", { "data-titlebar-title": "", ref: (el: HTMLElement | null) => el && (el.getBoundingClientRect = () => ({ width: middle - groupWidth() }) as DOMRect) }),
        h("span", { ref: (el: HTMLElement | null) => { if (el) el.getBoundingClientRect = () => ({ width: groupWidth() }) as DOMRect; group.current = el; } }),
      );
    };
    // Every middle width across the 1 ↔ 2 ↔ 3 steps (the owner's bar: 2 fit by count, not with the ⓘ).
    for (middle = TITLE_MIN + 20; middle <= TITLE_MIN + 3 * LAUNCHER_SIZE + LAUNCHER_INFO_SIZE + 20; middle++) {
      act(() => root.render(h(Probe)));
      act(() => observers.forEach((o) => o()));
      const settled = shown;
      const seen = new Set<number>();
      for (let frame = 0; frame < 6; frame++) {
        act(() => observers.forEach((o) => o()));
        seen.add(shown);
      }
      expect([...seen], `middle ${middle}`).toEqual([settled]);
      // The title keeps its minimum whenever a launcher shows.
      if (settled > 0) expect(middle - groupWidth(), `middle ${middle}`).toBeGreaterThanOrEqual(TITLE_MIN);
      act(() => root.unmount());
      root = createRoot(host);
      observers.length = 0;
    }
  });
});
