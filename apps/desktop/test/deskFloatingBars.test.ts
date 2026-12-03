// @vitest-environment jsdom
// The window bar on the desktop (owner 2026-12-02: 「三个漂浮栏如何美化？desktop 模式下不显示那个阴影条」, styles.css,
// components/AcrylicFrost, components/TitleBar, modules/home/deskInk): while the desktop shows the
// bar has no band and its frost is clipped to the floating capsules (the caption capsule too); elsewhere the band
// stays. 自定义 starts from what 自动 shows.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TITLEBAR_SELECTOR } from "../src/renderer/src/components/AcrylicFrost";
import { DARK_INK } from "../src/renderer/src/modules/home/ink";
import { currentInkColor } from "../src/renderer/src/modules/home/deskInk";

const css = readFileSync(join(__dirname, "../src/renderer/src/styles.css"), "utf8");
const block = (selectorStart: string) => {
  const at = css.indexOf("\n" + selectorStart);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

describe("the bar on the desktop (styles.css)", () => {
  it("drops the band only while the desktop shows", () => {
    const rule = block(':root[data-desk-state="empty"]:not([data-edge-to-edge]) .window-desk ~ * [data-window-titlebar] {');
    expect(rule).toMatch(/background: transparent/);
    expect(rule).toMatch(/backdrop-filter: none/);
    // The band elsewhere is the same as before.
    expect(block(":root:not([data-edge-to-edge]) .window-desk ~ * [data-window-titlebar] {")).toMatch(/backdrop-filter: blur\(16px\)/);
  });
  it("gives every group (the window buttons included) one capsule height, radius and edge, tinted by the cover's tone", () => {
    const rule = block(':root[data-desk-state="empty"][data-bar-ink]:not([data-edge-to-edge]) .window-desk ~ * .titlebar-capsule {');
    expect(rule).toMatch(/height: 32px/);
    expect(rule).toMatch(/border-radius: 10px/);
    expect(rule).toMatch(/background: var\(--bar-glass\)/);
    for (const bar of ["scope", "search", "page", "actions", "caption"])
      for (const tone of ["light", "dark"]) expect(css).toContain(`:root[data-desk-state="empty"][data-bar-ink-${bar}="${tone}"] [data-window-bar="${bar}"]`);
  });
});

describe("popups opened from the bar keep the theme's colours (owner 2026-12-02: dark text in the dark host menu)", () => {
  it("resets the ink at every popup root inside the bar", () => {
    const rule = block('[data-window-titlebar] :is([role="menu"], [role="dialog"], [role="listbox"], [role="tooltip"], .float) {');
    expect(rule).toContain("color: var(--fg);");
    expect(rule).toContain("--titlebar-ink: var(--fg);");
  });
  it("leaves popup rows and the close button out of the bar's hover tint", () => {
    const hover = css.split("\n").filter((l) => l.includes(".titlebar-capsule button") && l.includes('data-desk-state="empty"'));
    expect(hover.length).toBeGreaterThanOrEqual(2);
    for (const l of hover) expect(l).toContain('[role="menu"] *, [role="dialog"] *, .float *');
    for (const l of hover) expect(l).toContain('[data-window-button="close"]');
  });
});

describe("the bar's frost (AcrylicFrost TitlebarFrost)", () => {
  afterEach(() => {
    delete document.documentElement.dataset.deskState;
    document.body.innerHTML = "";
  });
  const bar = () => {
    document.body.innerHTML = `<header data-window-titlebar><div data-window-bar="scope"><div class="titlebar-capsule" id="scope"></div></div><button data-window-bar="search" class="titlebar-capsule" id="search"></button><div data-window-bar="caption" class="titlebar-capsule" id="caption"></div></header>`;
    return [...document.querySelectorAll(TITLEBAR_SELECTOR)].map((e) => e.id || e.tagName.toLowerCase());
  };
  it("covers the whole bar off the desktop and only the capsules on it", () => {
    document.documentElement.dataset.deskState = "open";
    expect(bar()).toEqual(["header"]);
    document.documentElement.dataset.deskState = "empty";
    expect(bar()).toEqual(["scope", "search", "caption"]);
  });
});

describe("自定义 starts from what 自动 shows (v2 of the desk text colour)", () => {
  afterEach(() => (document.body.innerHTML = ""));
  it("reads the desk's tone, else the theme's", () => {
    document.body.innerHTML = `<div class="desk-area" data-ink="light"></div>`;
    expect(currentInkColor("light")).toBe("#ffffff");
    document.body.innerHTML = `<div class="desk-area" data-ink="dark"></div>`;
    expect(currentInkColor("dark")).toBe(DARK_INK);
    document.body.innerHTML = "";
    expect(currentInkColor("light")).toBe(DARK_INK);
    expect(currentInkColor("dark")).toBe("#ffffff");
  });
});
