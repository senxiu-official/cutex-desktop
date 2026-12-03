// The desktop's text colour (owner 2026-12-02: white text on a light cover was nearly unreadable; modules/home/ink):
// the stored choice reads back safely, the cover's luminance under a widget (with the theme's veil, object-fit:
// cover crop) decides dark or light text, and a soft plate is added only where neither reads well.
import { describe, expect, it } from "vitest";
import type { HomeDoc } from "../src/shared/home";
import { contrast, coverCrop, customTone, DEFAULT_INK, effectiveInk, hexLuminance, LIST_PLATE_BELOW, lumaFromRgba, luminance, pickInk, plateFor, prefOf, readInk, regionStats, themeTone, withInk, withPref, type DeskInk, type LumaMap } from "../src/renderer/src/modules/home/ink";

const doc = (extra: Record<string, unknown> = {}) => ({ ...extra }) as unknown as HomeDoc;

describe("the stored choice", () => {
  it("defaults to 自动 and survives a round trip", () => {
    expect(readInk(doc())).toEqual(DEFAULT_INK);
    const ink: DeskInk = { mode: "custom", color: "#7a2e1b", accent: "#c2410c", look: "bare", widgets: { w1: { look: "card", mode: "dark" }, "kind:home.clock": { accent: "#112233" } } };
    expect(readInk(withInk(doc({ other: 1 }), ink))).toEqual(ink);
    expect((withInk(doc({ other: 1 }), ink) as unknown as Record<string, unknown>).other).toBe(1);
  });
  it("reads anything malformed as the default", () => {
    expect(readInk(doc({ deskInk: "dark" }))).toEqual(DEFAULT_INK);
    expect(readInk(doc({ deskInk: [] }))).toEqual(DEFAULT_INK);
    expect(readInk(doc({ deskInk: { mode: "neon", color: "red", accent: "#12345" } }))).toEqual(DEFAULT_INK);
    // 自定义 without a usable colour is 自动.
    expect(readInk(doc({ deskInk: { mode: "custom", color: "nope" } })).mode).toBe("auto");
    expect(readInk(doc({ deskInk: { v: 2, mode: "dark", accent: "#ABCDEF" } }))).toEqual({ ...DEFAULT_INK, mode: "dark", accent: "#abcdef" });
    // A widget's malformed choices are dropped (custom without a colour, unknown looks).
    expect(readInk(doc({ deskInk: { v: 2, widgets: { a: { mode: "custom" }, b: { look: "glass", accent: "#000000" }, c: "x" } } })).widgets).toEqual({ b: { accent: "#000000" } });
  });
  it("keeps the first version's 时钟强调色 on the clocks (and only there)", () => {
    const ink = readInk(doc({ deskInk: { mode: "auto", accent: "#C2410C" } }));
    expect(ink.accent).toBeNull();
    expect(effectiveInk(ink, "c1", "home.clock", "bare").accent).toBe("#c2410c");
    expect(effectiveInk(ink, "w9", "world-clock.clock", "bare").accent).toBe("#c2410c");
    expect(effectiveInk(ink, "n1", "home.needs", "card").accent).toBeNull();
    // Written back as version 2: read again, nothing moves.
    expect(readInk(withInk(doc(), ink))).toEqual(ink);
  });
});

describe("a widget's own look and colours", () => {
  const desk: DeskInk = { ...DEFAULT_INK, mode: "light", accent: "#aa0000", look: "card", widgets: { n1: { look: "bare", mode: "custom", color: "#123456" }, "kind:home.clock": { accent: "#00aa00" } } };
  it("follows the desktop where it chose nothing", () => {
    expect(effectiveInk(desk, "n2", "home.needs", "card")).toEqual({ look: "card", mode: "light", color: null, accent: "#aa0000" });
    expect(effectiveInk(desk, "n1", "home.needs", "card")).toEqual({ look: "bare", mode: "custom", color: "#123456", accent: "#aa0000" });
    // A bare widget has no card to drop; its kind's accent applies below its own.
    expect(effectiveInk(desk, "c1", "home.clock", "bare")).toMatchObject({ look: "card", accent: "#00aa00" });
    expect(effectiveInk({ ...desk, look: "bare" }, "n2", "home.needs", "card").look).toBe("bare");
  });
  it("replaces one widget's choices, an empty set = the desktop's again", () => {
    expect(withPref(desk, "n1", "home.needs", ["n1"], {}).widgets.n1).toBeUndefined();
    expect(withPref(desk, "n2", "home.needs", ["n2"], { look: "bare" }).widgets.n2).toEqual({ look: "bare" });
  });
  it("copies a kind's accent onto each of its widgets before one of them changes", () => {
    const next = withPref(desk, "c1", "home.clock", ["c1", "c2"], { ...prefOf(desk, "c1", "home.clock"), accent: undefined });
    expect(next.widgets["kind:home.clock"]).toBeUndefined();
    expect(effectiveInk(next, "c1", "home.clock", "bare").accent).toBe("#aa0000"); // the desktop's now
    expect(effectiveInk(next, "c2", "home.clock", "bare").accent).toBe("#00aa00"); // unchanged
  });
});

describe("colour maths", () => {
  it("follows WCAG luminance and contrast", () => {
    expect(luminance(255, 255, 255)).toBeCloseTo(1);
    expect(luminance(0, 0, 0)).toBe(0);
    expect(contrast(1, 0)).toBeCloseTo(21);
    expect(hexLuminance("#777777")).toBeCloseTo(0.184, 2);
  });
  it("crops like object-fit: cover", () => {
    // A 2:1 image in a square box shows its middle half.
    expect(coverCrop(200, 100, 50, 50)).toEqual({ sx: 50, sy: 0, sw: 100, sh: 100 });
    expect(coverCrop(100, 200, 100, 100)).toEqual({ sx: 0, sy: 50, sw: 100, sh: 100 });
  });
  it("lays the theme's veil over the cover", () => {
    const grey = new Uint8ClampedArray(4 * 1 * 3).fill(128);
    const light = lumaFromRgba(grey, 1, 3, "light");
    const dark = lumaFromRgba(grey, 1, 3, "dark");
    const plain = luminance(128, 128, 128);
    expect(light.data[0]).toBeCloseTo(plain); // no veil at the top by day
    expect(light.data[2]).toBeGreaterThan(plain); // white towards the bottom
    expect(dark.data[0]).toBeLessThan(plain); // black everywhere at night,
    expect(dark.data[2]).toBeLessThan(dark.data[0]!); // more towards the bottom
  });
});

describe("dark or light text", () => {
  const map = (values: number[], w: number): LumaMap => ({ w, h: values.length / w, data: Float32Array.from(values) });
  it("reads the region under a widget", () => {
    // Left half black, right half white.
    const m = map([0, 0, 1, 1, 0, 0, 1, 1], 4);
    expect(regionStats(m, { x: 0, y: 0, w: 0.5, h: 1 })).toEqual({ mean: 0, lo: 0, hi: 0 });
    expect(regionStats(m, { x: 0.5, y: 0, w: 0.5, h: 1 })).toEqual({ mean: 1, lo: 1, hi: 1 });
    expect(regionStats(m, { x: 0, y: 0, w: 1, h: 1 })!.mean).toBeCloseTo(0.5);
    expect(regionStats(m, { x: 2, y: 0, w: 0.5, h: 1 })).toBeNull();
  });
  it("puts dark text on a light cover and light text on a dark one, without a plate", () => {
    expect(pickInk({ lo: 0.7, hi: 0.9 })).toEqual({ tone: "dark", plate: false });
    expect(pickInk({ lo: 0.01, hi: 0.05 })).toEqual({ tone: "light", plate: false });
  });
  it("adds a plate where neither reads well (a busy mid-grey region)", () => {
    expect(pickInk({ lo: 0.08, hi: 0.6 }).plate).toBe(true);
  });
  it("puts a plate under a card's small text without its card sooner, and under a fixed colour that does not read", () => {
    const fair = { lo: 0.2, hi: 0.5 }; // dark text 4.2:1 at worst
    expect(pickInk(fair).plate).toBe(false);
    expect(pickInk(fair, LIST_PLATE_BELOW).plate).toBe(true);
    expect(plateFor("light", { lo: 0.7, hi: 0.9 })).toBe(true); // white on a light cover
    expect(plateFor("dark", { lo: 0.7, hi: 0.9 })).toBe(false);
  });
  it("follows the theme without a cover, and shades a custom colour by its lightness", () => {
    expect(themeTone("light")).toBe("dark");
    expect(themeTone("dark")).toBe("light");
    expect(customTone("#f5c542")).toBe("light");
    expect(customTone("#7a2e1b")).toBe("dark");
  });
});
