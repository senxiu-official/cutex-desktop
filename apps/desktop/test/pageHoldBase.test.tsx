// @vitest-environment jsdom
// Switching Settings pages holds a still copy of the old page until the new one is ready (components/Page
// holdPageBody). Owner 2026-12-04 (dark, 亚克力): the base flashed solid black, then the see-through card — the copy
// sat on an opaque --bg veil. The copy has no base of its own; the live column is hidden under it instead, and shows
// again when the hold ends.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { holdPageBody, PageBody } from "../src/renderer/src/components/Page";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.useRealTimers());

describe("page hold", () => {
  it("the held copy has no background; the live column hides under it and comes back", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => (frames.push(cb), frames.length));
    const box = document.createElement("div");
    document.body.append(box);
    const root = createRoot(box);
    act(() => root.render(h(PageBody, { children: h("section", { id: "a" }, "old page") })));
    const veil = box.querySelector<HTMLElement>("[data-page-hold]")!;
    const live = veil.previousElementSibling as HTMLElement;
    expect(veil.className).not.toMatch(/\bbg-/);
    expect(veil.hidden).toBe(true);

    act(() => holdPageBody());
    expect(veil.hidden).toBe(false);
    expect(veil.textContent).toContain("old page");
    expect(veil.className).not.toMatch(/\bbg-/);
    expect(veil.style.background).toBe("");
    expect(live.style.visibility).toBe("hidden");

    // The new page renders; the hold ends after a couple of calm frames.
    for (let i = 0; i < 6 && frames.length; i++) act(() => frames.splice(0).forEach((cb) => cb(performance.now())));
    expect(veil.hidden).toBe(true);
    expect(live.style.visibility).toBe("");
    act(() => root.unmount());
    box.remove();
  });
});
