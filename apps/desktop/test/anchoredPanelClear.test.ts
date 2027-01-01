import { describe, expect, it } from "vitest";
import { clearSide, placePanel } from "../src/renderer/src/lib/anchoredPanel";

// Review of 4166c58b9 (运行时清理): the 放弃撤销 confirmation grew past the window bottom and placePanel's clamp pushed the
// panel up over its own 清理… button. A `clear` panel flips or scrolls instead (design 040 浮层 v4).
describe("clearSide: a panel never covers its button", () => {
  const view = { width: 1100, height: 620 };
  const button = { left: 900, right: 1000, top: 402, bottom: 430 };
  it("stays on its side while the whole panel fits there", () => {
    expect(clearSide(button, 150, "below", view)).toEqual({ side: "below", room: 620 - 430 - 6 - 16 });
  });
  it("flips when only the other side has room", () => {
    const at = clearSide(button, 349, "below", view);
    expect(at).toEqual({ side: "above", room: 402 - 6 - 16 });
    const placed = placePanel(button, { width: 416, height: 349 }, at.side, view);
    expect(placed.top + 349).toBeLessThanOrEqual(button.top);
  });
  it("too tall for either side: the roomier side, capped (its content scrolls)", () => {
    const at = clearSide(button, 900, "below", view);
    expect(at).toEqual({ side: "above", room: 380 });
    const placed = placePanel(button, { width: 416, height: at.room }, at.side, view);
    expect(placed.top + at.room).toBeLessThanOrEqual(button.top);
    // Near the top the roomier side is below; the panel starts under the button.
    const low = { ...button, top: 60, bottom: 88 };
    const below = clearSide(low, 900, "above", view);
    expect(below.side).toBe("below");
    expect(placePanel(low, { width: 416, height: below.room }, below.side, view).top).toBeGreaterThanOrEqual(low.bottom);
  });
});
