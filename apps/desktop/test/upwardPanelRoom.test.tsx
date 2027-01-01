// @vitest-environment jsdom
// Upward panels grow into the room above (owner 2026-12-18: the composer's + menu stopped at 24rem and scrolled with the
// window empty above it). lib/roomAbove: the cap is the room between the panel's bottom edge and the window's top (less
// 16 px), never below the panel's old cap; Popover (tests in popoverFillAbove), the status line's chip panels and the
// composer's panels use it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { roomAboveCap } from "../src/renderer/src/lib/roomAbove";

vi.mock("../src/renderer/src/i18n", () => ({ translate: (key: string) => key, useI18n: () => ({ t: (key: string) => key }) }));
const { StatusChip } = await import("../src/renderer/src/components/StatusChip");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const src = (p: string) => readFileSync(join(process.cwd(), "src/renderer/src", p), "utf8");

describe("roomAboveCap", () => {
  it("the room above the bottom edge, less the margin", () => expect(roomAboveCap(800, 900, 384)).toBe(784));
  it("never below the old cap (a trigger near the window's top)", () => expect(roomAboveCap(120, 900, 384)).toBe(384));
  it("never past the window, even the floor (a short window scrolls inside)", () => {
    expect(roomAboveCap(380, 400, 384)).toBe(368);
    expect(roomAboveCap(2000, 900, 384)).toBe(868);
  });
});

describe("the status line's chip panel", () => {
  let el: HTMLDivElement, root: Root;
  const realRect = HTMLElement.prototype.getBoundingClientRect;
  beforeEach(() => {
    el = document.createElement("div"); document.body.append(el); root = createRoot(el);
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const bottom = this.matches("[data-popover]") ? 700 : 720;
      return { top: bottom - 20, bottom, left: 0, right: 20, width: 20, height: 20, x: 0, y: bottom - 20, toJSON: () => ({}) } as DOMRect;
    };
  });
  afterEach(() => { act(() => root.unmount()); el.remove(); HTMLElement.prototype.getBoundingClientRect = realRect; });

  it("grows to the room above the status line instead of stopping at 20rem", () => {
    act(() => root.render(h(StatusChip, { open: true, onOpenChange: () => {}, label: "Alarms", children: h("p", null, "rows") })));
    const panel = el.querySelector<HTMLElement>("[data-popover]")!;
    expect(panel.style.maxHeight).toBe(`${700 - 16}px`);
    expect(panel.className).not.toContain("max-h-80");
  });
});

describe("the composer's panels and upward pickers", () => {
  it("no fixed max-h cap on an upward panel that can grow", () => {
    expect(src("components/ComposerPanels.tsx")).toMatch(/useRoomAbove\(/);
    expect(src("components/ComposerPanels.tsx")).not.toMatch(/max-h-96|max-h-\[60vh\]/);
    expect(src("components/Menu.tsx")).toMatch(/roomAboveCap\(anchor\.top - 6/);
  });
});
