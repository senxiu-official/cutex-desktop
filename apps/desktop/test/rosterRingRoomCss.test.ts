// @vitest-environment jsdom
// docs/ui/sidebar-status.md: a group's first agent row keeps room for its running ring, or the sticky group title (z-index 3)
// covers the ring's top. Always reserved (nothing moves when a turn starts); a two-line row's padding holds it except at 紧凑.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../src/renderer/src/styles.css"), "utf8");
const start = css.indexOf("/* A group's first agent row keeps room for its running ring");
const end = css.indexOf("/* The list has no padding of its own", start);
const style = document.createElement("style");
style.textContent = css.slice(start, end);
document.head.append(style);

function roster(rows: string): HTMLElement {
  document.body.innerHTML = `<nav data-sidebar-roster="roster"><section><div data-stick="project">cutex-desktop</div><div class="pl-4">${rows}</div></section></nav>`;
  return document.body;
}
const margin = (el: Element | null) => getComputedStyle(el as Element).marginTop;
afterEach(() => { document.documentElement.removeAttribute("data-density"); document.body.innerHTML = ""; });

it("keeps the rules in the stylesheet", () => {
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
});

it("a one-line or compact first row gets 4 px under the title; the next rows nothing", () => {
  const body = roster(`<div data-row-key="a" data-row-compact=""></div><div data-row-key="b" data-row-compact=""></div>`);
  expect(margin(body.querySelector('[data-row-key="a"]'))).toBe("4px");
  expect(margin(body.querySelector('[data-row-key="b"]'))).not.toBe("4px");
});

it("a two-line first row needs none, except at 紧凑 density", () => {
  const body = roster(`<div data-row-key="a" data-row-im=""></div>`);
  expect(margin(body.querySelector('[data-row-key="a"]'))).toBe("0px");
  document.documentElement.setAttribute("data-density", "compact");
  expect(margin(body.querySelector('[data-row-key="a"]'))).toBe("4px");
});
