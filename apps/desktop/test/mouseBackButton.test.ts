// @vitest-environment jsdom
// The mouse's back button (owner 2026-12-16): over a Shelf with a page to go back to, that Shelf goes back; anywhere
// else — the main area, or a Shelf with nothing to go back to — the main area's order Alt+← has there: 「回到」 while a
// timeline jump offers it, else 返回上一个 (lib/workspaceEffects goMainBack). An open dialog / menu / popover keeps it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, apiFor: () => ({}), bridge: { on: () => () => {} }, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const fx = vi.hoisted(() => ({ mainBack: vi.fn(), shelfBack: vi.fn(() => true), stop: null as { at: number } | null }));
vi.mock("../src/renderer/src/lib/workspaceEffects", () => ({ goMainBack: fx.mainBack }));
vi.mock("../src/renderer/src/lib/shelfHistoryStore", () => ({
  goShelfBack: fx.shelfBack, goSettingsBack: () => false, shelfBackStop: () => fx.stop,
  useSettingsHistory: { getState: () => ({ stops: [] }) },
}));
vi.mock("../src/renderer/src/lib/appWindowSet", () => ({ onEveryAppWindow: (fn: (win: Window) => () => void) => fn(window) }));

const { startShelfBackInput } = await import("../src/renderer/src/lib/shelfBackInput");
const { emptyLayout } = await import("../src/renderer/src/lib/sideLayout");
const { useSide } = await import("../src/renderer/src/lib/sideLayoutStore");

let stop: () => void = () => {};
beforeEach(() => {
  document.body.innerHTML = `<main id="conv"><p id="text">turn</p></main>
    <aside data-shelf="s1"><div id="shelf">pane</div></aside>
    <div role="dialog"><button id="dialog">ok</button></div>
    <div class="float"><button id="menu">item</button></div>`;
  useSide.setState({ layout: { ...emptyLayout(), open: true, activePage: "p1", pages: [{ id: "p1", groups: [], shelf: "s1", cards: [] }], shelves: [{ id: "s1", side: "right", active: "p1", options: { allowMixing: false, railPlacement: "outer" } }] } as never });
  fx.mainBack.mockClear(); fx.shelfBack.mockClear(); fx.stop = null;
  stop = startShelfBackInput();
});
afterEach(() => stop());

/** Presses (releases) a mouse button on the element; returns whether the app took it (default prevented). */
const press = (id: string, button = 3) => {
  const e = new MouseEvent("mouseup", { button, bubbles: true, cancelable: true });
  document.getElementById(id)!.dispatchEvent(e);
  return e.defaultPrevented;
};

describe("the mouse's back button", () => {
  it("in the main area: the main area's 返回 (「回到」, then 返回上一个)", () => {
    expect(press("text")).toBe(true);
    expect(fx.mainBack).toHaveBeenCalledTimes(1);
    expect(fx.shelfBack).not.toHaveBeenCalled();
  });

  it("over a Shelf with a page to go back to: that Shelf; with none: the main area's 返回, as Alt+← does", () => {
    fx.stop = { at: 1 };
    expect(press("shelf")).toBe(true);
    expect(fx.shelfBack).toHaveBeenCalledWith("s1");
    expect(fx.mainBack).not.toHaveBeenCalled();
    fx.stop = null;
    press("shelf");
    expect(fx.mainBack).toHaveBeenCalledTimes(1);
  });

  it("not over an open dialog or menu, and not for other buttons", () => {
    expect(press("dialog")).toBe(false);
    expect(press("menu")).toBe(false);
    expect(press("text", 0)).toBe(false);
    expect(press("text", 4)).toBe(false);
    expect(fx.mainBack).not.toHaveBeenCalled();
  });
});
