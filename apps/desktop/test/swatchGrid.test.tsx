// @vitest-environment jsdom
// One swatch grid for every colour picker (owner 2026-12-09, 外观 › 强调色): the presets and the shared range on the
// same grid (one gap for rows and columns, one swatch size, the selected ring outside the swatch).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (k: string) => k }) }));
import { ColorChoices, SWATCH, SWATCH_GRID, SWATCH_RING } from "../src/renderer/src/components/ColorChoices";
import { AccentPicker } from "../src/renderer/src/components/settings/AccentPicker";
import { BadgeTintPicker } from "../src/renderer/src/components/BadgeTintPicker";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const classes = (el: Element) => new Set(el.className.split(/\s+/).filter(Boolean));
const has = (el: Element, cls: string) => cls.split(" ").every((c) => classes(el).has(c));

it("强调色: the presets and the range share one grid class, one swatch size and the outside ring", () => {
  act(() => root.render(h(AccentPicker, { value: "blue", onChange: () => {}, label: "accent" })));
  const grids = [...host.querySelectorAll("[data-swatch-grid]")];
  expect(grids).toHaveLength(2);
  for (const g of grids) expect(has(g, SWATCH_GRID)).toBe(true);
  // Right-aligned with the row's other controls; flush left once the card stacks label and control.
  for (const g of grids) expect(has(g, "justify-end group-data-[narrow]/card:justify-start")).toBe(true);
  expect(grids[0]!.getAttribute("role")).toBe("radiogroup");
  const swatches = [...host.querySelectorAll("[data-accent-choice], [data-color-swatch]")];
  expect(swatches.length).toBeGreaterThan(20);
  for (const s of swatches) expect(has(s, SWATCH)).toBe(true);
  const chosen = host.querySelector("[data-accent-choice][aria-checked=true]")!;
  expect(has(chosen, SWATCH_RING)).toBe(true);
  // Nothing inside a preset: the colour is the swatch itself (no smaller inner dot).
  expect(chosen.children).toHaveLength(0);
});

it("a picker's own swatches (presets) sit on the grid above a divider; non-swatch controls stay on a line above", () => {
  act(() => root.render(h(ColorChoices, { value: "#123456", onChange: () => {}, leading: h("button", { "data-lead": "" }, "x"), presets: h("span", { "data-preset": "" }) })));
  const presets = host.querySelector("[data-color-presets]")!;
  expect(presets.querySelector("[data-preset]")).not.toBeNull();
  expect(presets.nextElementSibling!.getAttribute("aria-hidden")).toBe("true");
  expect(host.querySelector("[data-lead]")!.closest("[data-swatch-grid]")).toBeNull();
});

it("the badge tints use the same grid and swatch", () => {
  act(() => root.render(h(BadgeTintPicker, { value: "pink", onChange: () => {} })));
  expect(has(host.querySelector("[role=radiogroup]")!, SWATCH_GRID)).toBe(true);
  for (const r of host.querySelectorAll("[role=radio]")) expect(has(r, SWATCH)).toBe(true);
  expect(has(host.querySelector("[aria-checked=true]")!, SWATCH_RING)).toBe(true);
});
