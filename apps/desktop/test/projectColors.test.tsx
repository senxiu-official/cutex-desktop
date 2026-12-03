// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PROJECT_EXTRA_COLORS, customProjectColor, projectHex, sameProjectColor } from "../src/renderer/src/lib/projectColors";
import { PROJECT_PALETTE, createProject } from "../src/renderer/src/lib/projectCreate";
import { projectColor } from "../src/renderer/src/lib/sidebar";
import { MARK_MIN_CONTRAST, MARK_TILE_TINT, markTileInks } from "../src/renderer/src/lib/projectMark";
import { mixHex, SIDEBAR_BACKGROUNDS } from "../src/renderer/src/lib/folderInk";
import { contrastRatio, hexRgb } from "../src/renderer/src/lib/workSurface";
import { mockProjectColor } from "../src/renderer/src/dev/mockProjectColor";
import { groupColor } from "../src/renderer/src/lib/projectSeparation";
import { SHARED_COLOR_HEXES } from "../src/renderer/src/lib/colorRange";
vi.mock("../src/renderer/src/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
import { ProjectColorPicker } from "../src/renderer/src/components/ProjectColorPicker";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
document.body.append(host);
const root = createRoot(host);
afterEach(() => act(() => root.render(null)));

// Owner 2026-12-03: one colour range for every hex picker (lib/colorRange): the project picker shows cutex's six named
// colours, then the shared swatches (those six hues not repeated), then a custom colour.
it("keeps the original named colours first, then the shared range, every colour with readable mark ink", () => {
  expect(PROJECT_PALETTE).toEqual(["cyan", "blue", "green", "magenta", "yellow", "red"]);
  expect(PROJECT_EXTRA_COLORS).toEqual(SHARED_COLOR_HEXES.map((c) => c.toUpperCase()));
  expect(new Set(PROJECT_EXTRA_COLORS).size).toBe(SHARED_COLOR_HEXES.length);
  const change = vi.fn();
  act(() => root.render(<ProjectColorPicker hex value="cyan" onChange={change} />));
  const buttons = [...host.querySelectorAll<HTMLButtonElement>("button")];
  expect(buttons.slice(0, 6).map(b => b.title)).toEqual(PROJECT_PALETTE.map(c => `projects.iconColor.${c}`));
  // The named colours' hues are not offered twice.
  const swatches = [...host.querySelectorAll<HTMLElement>("[data-color-swatch]")].map((b) => b.dataset.colorSwatch);
  for (const c of PROJECT_PALETTE) expect(swatches).not.toContain(projectColor(c).toLowerCase());
  expect(swatches).toHaveLength(SHARED_COLOR_HEXES.length - PROJECT_PALETTE.length);
  act(() => buttons[6]!.click());
  expect(change).toHaveBeenCalledWith(swatches[0]!.toUpperCase());
  for (const c of PROJECT_EXTRA_COLORS) {
    for (const theme of ["light", "dark"] as const) for (const bg of SIDEBAR_BACKGROUNDS[theme]) expect(contrastRatio(hexRgb(markTileInks(c)[theme]), hexRgb(mixHex(bg, c, MARK_TILE_TINT[theme]))), `${c} ${theme} ${bg}`).toBeGreaterThanOrEqual(MARK_MIN_CONTRAST);
    expect(groupColor(c)).toBe(c);
  }
});

it("shows an arbitrary stored RGB as the selected custom colour; a typed hex applies once it is complete", () => {
  const change = vi.fn();
  act(() => root.render(<ProjectColorPicker hex value="#123abc" onChange={change} />));
  expect(host.querySelector<HTMLElement>("[data-color-custom]")!.dataset.colorCustom).toBe("#123abc");
  const input = host.querySelector<HTMLInputElement>("[data-color-hex]")!;
  expect(input.value).toBe("#123abc");
  const type = (value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  type("#123");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(change).not.toHaveBeenCalled();
  type("#a1B2c3");
  expect(change.mock.calls).toEqual([["#A1B2C3"]]);
  expect(projectHex(" #a1b2c3 ")).toBe("#A1B2C3");
  expect(customProjectColor("#6e56cf")).toBeNull();
  expect(sameProjectColor("red", "#FA5252")).toBe(true);
  expect(sameProjectColor("red", "#E5484D")).toBe(false);
});

it("previews the badge in the colour under the pointer, then the chosen one", () => {
  const change = vi.fn();
  act(() => root.render(<ProjectColorPicker hex value="blue" onChange={change} preview={{ badge: "CD" }} />));
  const preview = () => host.querySelector("[data-project-color-preview]")!.getAttribute("data-project-color-preview");
  expect(preview()).toBe("#4c8dff");
  expect(host.querySelector("[data-project-color-mark]")!.textContent).toBe("CD");
  const red = host.querySelector<HTMLButtonElement>('button[title="projects.iconColor.red"]')!;
  act(() => red.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
  expect(preview()).toBe("#fa5252");
  act(() => red.dispatchEvent(new PointerEvent("pointerout", { bubbles: true })));
  expect(preview()).toBe("#4c8dff");
  expect(change).not.toHaveBeenCalled();
});

it("the colour well fills the hex field and previews while it is open, and saves once when it closes", () => {
  const change = vi.fn();
  act(() => root.render(<ProjectColorPicker hex value="cyan" onChange={change} preview={{ badge: "CD" }} />));
  const well = host.querySelector<HTMLInputElement>("[data-color-well]")!;
  const text = host.querySelector<HTMLInputElement>("[data-color-hex]")!;
  expect(text.value).toBe("");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(well, "#00ff88");
    well.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(text.value).toBe("#00ff88");
  expect(host.querySelector("[data-project-color-preview]")!.getAttribute("data-project-color-preview")).toBe("#00ff88");
  expect(change).not.toHaveBeenCalled();
  act(() => { well.dispatchEvent(new Event("change", { bubbles: false })); });
  expect(change.mock.calls).toEqual([["#00FF88"]]);
});

it("round-trips RGB through project creation and the mock host, while legacy rejection leaves the saved colour intact", async () => {
  let saved = "blue";
  const projectMutation = vi.fn(async (_id, _fresh, op) => {
    saved = mockProjectColor(op.presentation.color, false);
    return {};
  });
  await createProject({ projectMutation }, { id: "rgb", presentation: { display_name: "RGB", badge_label: "RG", color: "#3fa7a3" }, workspaceRoot: null, director: null }, true);
  expect(saved).toBe("#3FA7A3");
  expect(projectColor(saved)).toBe("#3FA7A3");
  expect(() => { saved = mockProjectColor("#a87956", true); }).toThrow("unsupported_project_color");
  expect(saved).toBe("#3FA7A3");
  expect(mockProjectColor("blue", true)).toBe("blue");
});
