// @vitest-environment jsdom
// A page colour tints every Shelf Rail icon the same way (owner 2026-12-16: ChatGPT's page kept its own look when
// coloured): the fixed pages' marks (ChatGPT, chat) are line icons in the page's ink, and 自动's favicon is drawn as a
// mask filled with that ink; a favicon on a filled background (it would mask to a block) shows the page's line icon in
// the ink instead. With no colour every glyph looks as before.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));

const { ICONS } = await import("@cutex-desktop/ui-icons");
const { Globe } = await import("lucide-react");
const { GlyphView } = await import("../src/renderer/src/components/side/PagePopover");
const { hasShapeAlpha, rememberFaviconMaskable } = await import("../src/renderer/src/lib/faviconMask");
const { pageGlyph, pageIconById, pageInkStyle } = await import("../src/renderer/src/lib/shelfIcons");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LINE = "data:image/svg+xml,line";
const BLOCK = "data:image/svg+xml,block";
const ink = pageInkStyle("#e5484d")!;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function draw(node: ReturnType<typeof h>): HTMLElement {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

/** A square alpha map: `fill(x, y)` (0–1 coordinates) opaque or clear. */
function alpha(fill: (x: number, y: number) => boolean, n = 32): Uint8Array {
  const a = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) a[y * n + x] = fill((x + 0.5) / n, (y + 0.5) / n) ? 255 : 0;
  return a;
}

describe("a favicon's shape", () => {
  it("a logo on a clear background masks; a filled square or disk, or nothing at all, does not", () => {
    const ring = (x: number, y: number) => Math.abs(Math.hypot(x - 0.5, y - 0.5) - 0.32) < 0.06;
    const disk = (x: number, y: number) => Math.hypot(x - 0.5, y - 0.5) < 0.48;
    expect(hasShapeAlpha(alpha(ring))).toBe(true);
    expect(hasShapeAlpha(alpha(() => true))).toBe(false);
    expect(hasShapeAlpha(alpha(disk))).toBe(false);
    expect(hasShapeAlpha(alpha(() => false))).toBe(false);
    expect(hasShapeAlpha(new Uint8Array())).toBe(false);
  });

  it("自动 with a favicon keeps the line icon it would draw otherwise (the title's, else the pane kind's)", () => {
    // As the registry: ChatGPT's pane (browser.site) draws the blossom, a service page the globe.
    const kindIcon = (kind: string) => (kind === "browser.site" ? ICONS.chatgpt : kind === "browser.service" ? Globe : null);
    const glyph = (kind: string, title: string) => pageGlyph({ cards: [{ id: "c1", kind, tabs: ["t1"], active: "t1", size: 1, collapsed: false }] } as never, kindIcon, () => ({ title, favicon: LINE }));
    // ChatGPT's own pane draws its mark, not the site's favicon (owner 2026-12-18; shelfPageIconColor "brand panes in 自动").
    expect(glyph("browser.site", "ChatGPT")).toEqual({ kind: "icon", Icon: ICONS.chatgpt });
    expect(glyph("browser.service", "Example")).toEqual({ kind: "image", src: LINE, fallback: Globe });
    expect(glyph("browser.service", "硬件资源")).toMatchObject({ fallback: pageIconById("cpu") });
  });
});

describe("GlyphView", () => {
  it("ChatGPT's and chat's marks take the page ink like any line icon", () => {
    for (const id of ["chatgpt", "chat"]) {
      const el = draw(h(GlyphView, { glyph: { kind: "icon", Icon: pageIconById(id)! }, size: "md", ink }));
      const svg = el.querySelector("svg")!;
      expect(svg.getAttribute("class"), id).toContain("folder-ink");
      expect(svg.style.getPropertyValue("--folder-color"), id).toBe("#e5484d");
      // Line art: drawn with the text colour, nothing filled in a colour of its own.
      expect([...svg.querySelectorAll("[fill]")].every((n) => ["none", "currentColor"].includes(n.getAttribute("fill")!)), id).toBe(true);
      act(() => root!.unmount());
      root = null;
    }
  });

  it("a coloured page's favicon is a mask in the ink; uncoloured it is the image as before", () => {
    rememberFaviconMaskable(LINE, true);
    const tinted = draw(h(GlyphView, { glyph: { kind: "image", src: LINE, fallback: Globe }, size: "md", ink }));
    const mask = tinted.querySelector<HTMLElement>("[data-glyph-mask]")!;
    expect(mask).toBeTruthy();
    expect(mask.className).toContain("folder-ink");
    expect(mask.className).toContain("bg-current");
    expect(mask.style.getPropertyValue("--folder-color")).toBe("#e5484d");
    expect(tinted.querySelector("img")).toBeNull();
    act(() => root!.unmount());
    root = null;
    const plain = draw(h(GlyphView, { glyph: { kind: "image", src: LINE, fallback: Globe }, size: "md", ink: null }));
    expect(plain.querySelector("img")?.getAttribute("src")).toBe(LINE);
    expect(plain.querySelector("[data-glyph-mask]")).toBeNull();
  });

  it("a favicon on a filled background (or not read yet) shows the page's line icon in the ink", () => {
    rememberFaviconMaskable(BLOCK, false);
    for (const src of [BLOCK, "data:image/svg+xml,unread"]) {
      const el = draw(h(GlyphView, { glyph: { kind: "image", src, fallback: Globe }, size: "md", ink }));
      const svg = el.querySelector("svg[data-glyph-fallback]")!;
      expect(svg, src).toBeTruthy();
      expect(svg.getAttribute("class")).toContain("lucide-globe");
      expect(svg.getAttribute("class")).toContain("folder-ink");
      expect(el.querySelector("img, [data-glyph-mask]")).toBeNull();
      act(() => root!.unmount());
      root = null;
    }
  });
});
