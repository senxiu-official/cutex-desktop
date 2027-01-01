// @vitest-environment jsdom
// Popover panelScrolls (owner 2026-12-15, 规则 popover): a panel that scrolls inside itself (its own capped body / list)
// gets a popover that does not scroll too — no second scroll bar for pixels the wheel could not reach. Default
// popovers keep scrolling themselves with their edge fade and 「更多」 footer.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Popover } from "../src/renderer/src/components/Menu";
let el: HTMLDivElement, root: Root;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { el = document.createElement("div"); document.body.append(el); root = createRoot(el); });
afterEach(() => { act(() => root.unmount()); el.remove(); });
const open = (panelScrolls?: boolean) => {
  act(() => root.render(h(Popover, { fitViewport: false, panelScrolls, trigger: "Rules", children: () => h("p", null, "body") })));
  act(() => el.querySelector("button")!.click());
  return document.querySelector<HTMLElement>("[data-popover]")!;
};

it("a self-scrolling panel: the popover is a non-scrolling flex column held to the viewport", () => {
  const p = open(true);
  expect(p.className).toContain("overflow-hidden");
  expect(p.className).toContain("flex-col");
  expect(p.className).not.toContain("overflow-y-auto");
  expect(p.className).not.toContain("float-scroll");
  expect(p.style.maxHeight).toBe("calc(100dvh - 32px)");
});

it("default: the popover scrolls itself, capped at 24rem", () => {
  const p = open();
  expect(p.className).toContain("overflow-y-auto");
  expect(p.className).toContain("float-scroll");
  expect(p.style.maxHeight).toMatch(/^min\(24rem, (calc\()?100dvh - 32px\)?\)$/);
});
