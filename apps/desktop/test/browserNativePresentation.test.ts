import { describe, expect, it, vi } from "vitest";
import { NativePresentations, parseNativeRequest, pixelStep, snapToPixels, type NativeRect, type NativeSurfaceOps } from "../src/main/browser/nativePresentation";
import { nativeShortcutMatch } from "../src/main/browser/nativeShortcuts";

type Win = { name: string; width: number; height: number; zoom: number; visible: boolean; scale?: number };
function setup() {
  const main: Win = { name: "main", width: 1200, height: 800, zoom: 1, visible: true };
  const desk: Win = { name: "desk", width: 900, height: 700, zoom: 1, visible: true };
  const focusApp = vi.fn(), changed = vi.fn();
  const presentations = new NativePresentations<Win>({
    contentSize: w => ({ width: w.width, height: w.height }), zoom: w => w.zoom, visible: w => w.visible, focusApp, scale: w => w.scale ?? 1,
  }, changed);
  const log: string[] = [];
  let focused = false;
  const surface: NativeSurfaceOps<Win> & { visible: boolean; bounds?: NativeRect; clip?: NativeRect } = {
    visible: false,
    attach: w => log.push(`attach ${w.name}`), detach: () => log.push("detach"),
    setBounds: (b, clip) => { surface.bounds = b; surface.clip = clip; log.push(`bounds ${b.x},${b.y},${b.width}x${b.height}`); },
    setVisible: v => { surface.visible = v; },
    focused: () => focused,
  };
  presentations.add("g1", surface, main);
  return { presentations, surface, main, desk, focusApp, changed, log, focus: (v: boolean) => { focused = v; } };
}
const r = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const menu = [r(0, 0, 120, 120)];

describe("native tab presentation (route C phase 2)", () => {
  it("shows the view at the card's page area in DIP: CSS px × app zoom, never × devicePixelRatio", () => {
    const f = setup();
    const generation = f.presentations.present("g1", f.main)!;
    expect(f.presentations.report("g1", f.main, generation, 1, r(10.4, 20.6, 300.2, 200), r(10.4, 20.6, 300.2, 200))).toBe("shown");
    expect(f.surface.bounds).toEqual({ x: 10, y: 21, width: 301, height: 200 });
    expect(f.surface.visible).toBe(true); expect(f.presentations.shown("g1")).toBe(true);
    f.main.zoom = 1.25;
    f.presentations.report("g1", f.main, generation, 2, r(8, 16, 400, 240), r(8, 16, 400, 240));
    expect(f.surface.bounds).toEqual({ x: 10, y: 20, width: 500, height: 300 });
    // Same bounds again: no native call.
    const calls = f.log.length; f.presentations.report("g1", f.main, generation, 3, r(8, 16, 400, 240), r(8, 16, 400, 240));
    expect(f.log.length).toBe(calls);
  });
  it("refuses a stale generation, a repeated or older sequence and another window; a tab it does not know", () => {
    const f = setup();
    const first = f.presentations.present("g1", f.main)!;
    const second = f.presentations.present("g1", f.main)!;
    expect(second).toBeGreaterThan(first);
    expect(f.presentations.report("g1", f.main, first, 1, r(0, 0, 100, 100), r(0, 0, 100, 100))).toBe("refused");
    expect(f.presentations.report("g1", f.main, second, 2, r(0, 0, 100, 100), r(0, 0, 100, 100))).toBe("shown");
    expect(f.presentations.report("g1", f.main, second, 2, r(0, 0, 50, 50), r(0, 0, 50, 50))).toBe("refused");
    expect(f.presentations.report("g1", f.main, second, 1, r(0, 0, 50, 50), r(0, 0, 50, 50))).toBe("refused");
    expect(f.presentations.report("g1", f.desk, second, 3, r(0, 0, 50, 50), r(0, 0, 50, 50))).toBe("refused");
    expect(f.presentations.report("nope", f.main, second, 4, r(0, 0, 50, 50), r(0, 0, 50, 50))).toBe("refused");
    expect(f.surface.bounds).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(f.presentations.unpresent("g1", f.main, first, 9)).toBe(false);
    expect(f.surface.visible).toBe(true);
  });
  it("clips the full-size page and only parks when no part of the card remains visible", () => {
    const f = setup();
    const g = f.presentations.present("g1", f.main)!;
    f.presentations.report("g1", f.main, g, 1, r(0, 0, 400, 300), r(0, 0, 400, 300));
    expect(f.presentations.report("g1", f.main, g, 2, r(0, -40, 400, 300), r(0, 0, 400, 260))).toBe("shown");
    expect(f.surface.visible).toBe(true);
    expect(f.surface.bounds).toEqual(r(0, -40, 400, 300));
    expect(f.surface.clip).toEqual(r(0, 0, 400, 260));
    expect(f.presentations.report("g1", f.main, g, 3, r(1000, 0, 400, 300), r(950, 0, 500, 300))).toBe("shown");
    expect(f.surface.clip).toEqual(r(1000, 0, 200, 300));
    expect(f.presentations.report("g1", f.main, g, 4, r(0, 0, 400, 300), null)).toBe("parked");
    expect(f.presentations.report("g1", f.main, g, 5, r(0, 0, 0, 300), r(0, 0, 0, 300))).toBe("parked");
    expect(f.presentations.report("g1", f.main, g, 6, r(0, 0, 400, 300), r(0, 0, 400, 300))).toBe("shown");
  });
  it("parking keeps the view in its window (no detach); a move to another window moves the same view", () => {
    const f = setup();
    const g = f.presentations.present("g1", f.main)!;
    f.presentations.report("g1", f.main, g, 1, r(0, 0, 400, 300), r(0, 0, 400, 300));
    expect(f.presentations.unpresent("g1", f.main, g, 2)).toBe(true);
    expect(f.surface.visible).toBe(false); expect(f.log).not.toContain("detach");
    const again = f.presentations.present("g1", f.main)!;
    expect(f.log.filter(line => line.startsWith("attach"))).toEqual([]);
    expect(f.presentations.report("g1", f.main, again, 1, r(0, 0, 400, 300), r(0, 0, 400, 300))).toBe("shown");
    const moved = f.presentations.present("g1", f.desk)!;
    expect(f.log.at(-1)).toBe("attach desk"); expect(f.surface.visible).toBe(false);
    expect(f.presentations.report("g1", f.main, again, 2, r(0, 0, 400, 300), r(0, 0, 400, 300))).toBe("refused");
    expect(f.presentations.report("g1", f.desk, moved, 1, r(0, 0, 400, 300), r(0, 0, 400, 300))).toBe("shown");
    f.presentations.windowClosed(f.desk);
    expect(f.log.at(-1)).toBe("detach"); expect(f.presentations.shown("g1")).toBe(false);
    expect(f.presentations.windowOf("g1")).toBeUndefined();
  });
  it("hides only the intersecting clipped card and keeps it hidden until its last overlay closes", () => {
    const f = setup();
    const g = f.presentations.present("g1", f.main)!;
    f.presentations.report("g1", f.main, g, 1, r(0, 0, 400, 300), r(0, 0, 400, 300));
    const other = vi.fn();
    f.presentations.add("g2", { ...f.surface, setVisible: other, focused: () => false }, f.main);
    const second = f.presentations.present("g2", f.main)!;
    f.presentations.report("g2", f.main, second, 1, r(80, 0, 600, 300), r(400, 0, 280, 300));
    other.mockClear();
    expect(f.presentations.occlusion(f.main, "menu:1", menu)).toBe(true);
    expect(f.surface.visible).toBe(false); expect(f.presentations.shown("g1")).toBe(false);
    expect(f.presentations.shown("g2")).toBe(true);
    expect(other).not.toHaveBeenCalled();
    f.presentations.occlusion(f.main, "dialog:2", [r(0, 0, 1200, 800)]);
    expect(other).toHaveBeenLastCalledWith(false);
    // A report while occluded keeps it hidden.
    expect(f.presentations.report("g1", f.main, g, 2, r(0, 0, 400, 300), r(0, 0, 400, 300))).toBe("parked");
    f.presentations.occlusion(f.main, "menu:1", false); expect(f.surface.visible).toBe(false);
    f.presentations.occlusion(f.desk, "dialog:2", false); expect(f.surface.visible).toBe(false); // another window's reason
    f.presentations.occlusion(f.main, "dialog:2", false); expect(f.surface.visible).toBe(true);
    expect(other).toHaveBeenLastCalledWith(true);
    // Same overlay identity, new coverage. A clipped card moving back across the edge is restored immediately.
    f.presentations.occlusion(f.main, "menu:1", [r(410, 40, 50, 30)]);
    expect(f.presentations.shown("g1")).toBe(true); expect(f.presentations.shown("g2")).toBe(false);
    f.presentations.report("g2", f.main, second, 2, r(80, 0, 600, 300), r(460, 0, 220, 300));
    expect(f.presentations.shown("g2")).toBe(true);
    // A parked view stays parked when the overlay closes.
    f.presentations.unpresent("g1", f.main, g, 3);
    f.presentations.occlusion(f.main, "toast:1", menu); f.presentations.occlusion(f.main, "toast:1", false);
    expect(f.surface.visible).toBe(false);
  });
  it("bounds the number of open reasons per window and clears them when the app document reloads", () => {
    const f = setup();
    const g = f.presentations.present("g1", f.main)!;
    f.presentations.report("g1", f.main, g, 1, r(0, 0, 400, 300), r(0, 0, 400, 300));
    for (let i = 0; i < 64; i++) expect(f.presentations.occlusion(f.main, `menu:${i}`, menu)).toBe(true);
    expect(f.presentations.occlusion(f.main, "menu:x", menu)).toBe(false);
    f.presentations.clearOcclusions();
    expect(f.surface.visible).toBe(true);
  });
  it("a hidden page gives the keyboard back to the app; a hidden or minimised window shows nothing", () => {
    const f = setup();
    const g = f.presentations.present("g1", f.main)!;
    f.presentations.report("g1", f.main, g, 1, r(0, 0, 400, 300), r(0, 0, 400, 300));
    f.focus(true);
    f.presentations.occlusion(f.main, "menu:1", menu);
    expect(f.focusApp).toHaveBeenCalledWith(f.main);
    f.presentations.occlusion(f.main, "menu:1", false);
    f.main.visible = false; f.presentations.windowChanged(f.main);
    expect(f.surface.visible).toBe(false); expect(f.presentations.shown("g1")).toBe(false);
    f.main.visible = true; f.presentations.windowChanged(f.main);
    expect(f.surface.visible).toBe(true);
    expect(f.changed).toHaveBeenCalledWith("g1");
  });
});

describe("native tab bridge validation", () => {
  const report = { op: "report", hostId: "local", tabKey: "t1", generation: 1, seq: 1, rect: r(0, 0, 10, 10), clip: null };
  it("accepts exactly the four shapes", () => {
    expect(parseNativeRequest({ op: "present", hostId: "local", tabKey: "t1", desk: null })).not.toBeNull();
    expect(parseNativeRequest({ op: "present", hostId: "local", tabKey: "t1", desk: "desk-2" })).not.toBeNull();
    expect(parseNativeRequest(report)).not.toBeNull();
    expect(parseNativeRequest({ ...report, clip: r(0, 0, 10, 10) })).not.toBeNull();
    expect(parseNativeRequest({ op: "park", hostId: "local", tabKey: "t1", generation: 1, seq: 2 })).not.toBeNull();
    expect(parseNativeRequest({ op: "occlusion", desk: null, reason: "menu:3", open: true, rects: menu })).not.toBeNull();
    expect(parseNativeRequest({ op: "hold-wait", desk: null })).not.toBeNull();
    expect(parseNativeRequest({ op: "settled", desk: "desk-2", nonce: 3 })).not.toBeNull();
    for (const bad of [{ op: "hold-wait", desk: null, nonce: 1 }, { op: "settled", desk: null, nonce: 0 }, { op: "settled", desk: null, nonce: 1.5 }, { op: "settled", desk: null }]) expect(parseNativeRequest(bad)).toBeNull();
  });
  it("refuses ids, partitions, URLs, window handles, extra keys and bad numbers", () => {
    for (const bad of [
      { ...report, webContentsId: 5 }, { ...report, partition: "persist:x" }, { ...report, url: "https://x" },
      { op: "present", hostId: "local", tabKey: "t1", desk: null, windowId: 3 },
      { ...report, rect: r(0, 0, -1, 10) }, { ...report, rect: r(Number.NaN, 0, 1, 1) }, { ...report, rect: r(0, 0, Infinity, 1) },
      { ...report, rect: r(0, 0, 200_000, 1) }, { ...report, rect: { ...r(0, 0, 1, 1), z: 1 } },
      { ...report, generation: 0 }, { ...report, seq: 1.5 }, { ...report, tabKey: "" }, { ...report, hostId: "a\nb" },
      { op: "occlusion", desk: null, reason: "Menu!", open: true }, { op: "occlusion", desk: null, reason: "x".repeat(81), open: true },
      { op: "occlusion", desk: 5, reason: "menu", open: true }, { op: "nope" }, null, [], "report",
      { op: "occlusion", desk: null, reason: "menu", open: true, rects: [] },
      { op: "occlusion", desk: null, reason: "menu", open: true, rects: Array(65).fill(menu[0]) },
      { op: "occlusion", desk: null, reason: "menu", open: true, rects: [r(0, 0, Infinity, 10)] },
    ]) expect(parseNativeRequest(bad)).toBeNull();
  });
});

describe("app shortcuts from a focused native page (route C phase 2)", () => {
  const combos = ["Mod+KeyK", "Ctrl+Alt+KeyQ", "Alt+Digits"];
  const key = (code: string, mods: { control?: boolean; alt?: boolean; meta?: boolean; shift?: boolean }) => ({ type: "keyDown", code, ...mods });
  it("passes the app's combos and leaves typing to the page", () => {
    expect(nativeShortcutMatch(combos, key("KeyK", { control: true }), "win32")).toBe(true);
    expect(nativeShortcutMatch(combos, key("Digit3", { alt: true }), "win32")).toBe(true);
    expect(nativeShortcutMatch(combos, key("KeyK", {}), "win32")).toBe(false);
    expect(nativeShortcutMatch(combos, key("KeyK", { meta: true }), "darwin")).toBe(true);
  });
  it("never takes AltGr on Windows (it arrives as Ctrl+Alt), even for a Ctrl+Alt combo in the key scheme", () => {
    expect(nativeShortcutMatch(combos, key("KeyQ", { control: true, alt: true }), "win32")).toBe(false);
    expect(nativeShortcutMatch(["Ctrl+Alt+Digit2"], key("Digit2", { control: true, alt: true }), "win32")).toBe(false);
    expect(nativeShortcutMatch(combos, key("KeyQ", { control: true, alt: true }), "linux")).toBe(true);
  });
});

describe("native view edges on whole physical pixels (route C, VM 2026-12-08)", () => {
  it("finds the DIP step that is a whole number of pixels at each scale", () => {
    expect([1, 1.25, 1.5, 1.75, 2, 2.5, 3].map(pixelStep)).toEqual([1, 4, 2, 4, 1, 2, 1]);
    expect([0, Number.NaN, 1.1].map(pixelStep)).toEqual([1, 1, 1]);
  });
  it("moves each edge inward so the page never covers app pixels its hit area would not", () => {
    // The VM card at 125 %: 170 DIP tall = 212.5 px (213 rows drawn, 212 hit). Snapped: 168 DIP = 210 px.
    expect(snapToPixels(r(40, 100, 280, 170), 1.25)).toEqual(r(40, 100, 280, 168));
    expect(snapToPixels(r(41, 101, 280, 170), 1.25)).toEqual(r(44, 104, 276, 164));
    expect(snapToPixels(r(41, 101, 279, 170), 1.5)).toEqual(r(42, 102, 278, 168));
    for (const scale of [1, 2]) expect(snapToPixels(r(41, 101, 279, 171), scale)).toEqual(r(41, 101, 279, 171));
    // Every snapped edge is a whole pixel and inside the reported area.
    for (const scale of [1.25, 1.5, 1.75]) for (let x = 0; x < 8; x++) {
      const out = snapToPixels(r(x, x + 3, 100 + x, 50 + x), scale);
      for (const edge of [out.x, out.y, out.x + out.width, out.y + out.height]) expect(Math.abs(edge * scale - Math.round(edge * scale))).toBeLessThan(1e-9);
      expect(out.x).toBeGreaterThanOrEqual(x); expect(out.x + out.width).toBeLessThanOrEqual(x + 100 + x);
    }
  });
  it("places the view with the window's scale, and again when the window moves to another scale", () => {
    const f = setup();
    f.main.scale = 1.25;
    const generation = f.presentations.present("g1", f.main)!;
    expect(f.presentations.report("g1", f.main, generation, 1, r(40, 100, 280, 170), r(40, 100, 280, 170))).toBe("shown");
    expect(f.surface.clip).toEqual(r(40, 100, 280, 168));
    f.main.scale = 2;
    f.presentations.windowRescaled(f.main);
    expect(f.surface.clip).toEqual(r(40, 100, 280, 170));
    // A parked card is not placed again by a rescale.
    f.presentations.unpresent("g1", f.main, generation, 2);
    f.main.scale = 1.25; const calls = f.log.length;
    f.presentations.windowRescaled(f.main);
    expect(f.log.length).toBe(calls); expect(f.surface.visible).toBe(false);
  });
});
