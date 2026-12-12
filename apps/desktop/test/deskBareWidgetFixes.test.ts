// Desktop widgets without their card (data-look="bare"; owner 2026-12-03 screenshot desk-running-widget-avatar-nodrag):
// 1. 正在运行 drew an agent's letter tile as a black square: the tile is painted on --surface, which a bare widget did not
//    re-declare, so in the dark theme over a light cover (dark ink) it was dark letters on the theme's dark surface. The
//    bare widget's surface now follows its ink, like its other tokens.
// 2. A bare widget could be selected but not moved: the selected one's box mark sat over it and took the press
//    (`.desk-grid > *` gave every child of the grid the pointer, the mark too). Marks and drop previews never take it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(join(__dirname, "../src/renderer/src", p), "utf8");
const css = src("modules/home/home.css");
/** The declarations of the first rule whose selector is exactly `selector`. */
const rule = (selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf("}", at));
};
const decl = (body: string, name: string) => body.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]?.trim() ?? null;
const lum = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

describe("a bare widget's avatar tiles", () => {
  it("the letter tile is drawn on --surface (what the widget re-declares)", () => {
    // An offline tile is hollow (option 甲, owner 2026-12-10); every other tile stands on --surface with the usual ink.
    expect(src("components/Avatar.tsx")).toContain('background: hollow ? "transparent" : "var(--surface)", color: fade ?');
    expect(src("components/Avatar.tsx")).toContain(': "color-mix(in oklab, var(--fg) 84%, var(--surface))", boxShadow: edge');
  });
  it("light ink: a dark surface; dark ink: a light one (whatever the theme)", () => {
    const light = decl(rule('.desk-widget[data-look="bare"]:is([data-ink="light"], [data-ink-side="light"])'), "--surface");
    const dark = decl(rule('.desk-widget[data-look="bare"]:is([data-ink="dark"], [data-ink-side="dark"])'), "--surface");
    expect(light).toMatch(/^#[0-9a-f]{6}$/i);
    expect(dark).toMatch(/^#[0-9a-f]{6}$/i);
    expect(lum(light!)).toBeLessThan(0.25);
    expect(lum(dark!)).toBeGreaterThan(0.85);
    // White text on the dark surface, near-black on the light one.
    expect(decl(rule('.desk-widget[data-look="bare"][data-ink="light"]'), "--fg")).toBe("#ffffff");
    expect(decl(rule('.desk-widget[data-look="bare"][data-ink="dark"]'), "--fg")).toBe("#16171d");
  });
  it("Tailwind's surface colour follows it too", () => {
    expect(css).toMatch(/\.desk-widget\[data-look="bare"\] \{[^}]*--color-surface: var\(--surface\);/);
  });
});

describe("a bare widget can be dragged", () => {
  it("the selected widget's box mark and the drop previews never take the pointer, after the grid gives its children it", () => {
    const give = css.indexOf(".desk-grid > * { pointer-events: auto; }");
    const marks = css.indexOf(".desk-grid > :is(.desk-boxmark, .desk-ghost) { pointer-events: none; }");
    expect(give).toBeGreaterThanOrEqual(0);
    expect(marks).toBeGreaterThan(give);
  });
  it("the box mark is drawn for a selected bare widget (the case that broke)", () => {
    expect(src("modules/home/DeskSurface.tsx")).toMatch(/look === "bare"\) && <div className="desk-boxmark"/);
  });
  it("while arranging, an unselected bare widget shows its box", () => {
    expect(css).toMatch(/\.desk-arranging \.desk-widget\[data-look="bare"\]:not\(\[data-desk-selected\]\) \{[^}]*box-shadow: inset 0 0 0 1px/);
  });
  it("the whole widget box takes the press (onPointerDown on the widget, not on its content)", () => {
    expect(src("modules/home/DeskSurface.tsx")).toContain('onPointerDown={(e) => begin(e, inst.id, "move")}');
  });
});
