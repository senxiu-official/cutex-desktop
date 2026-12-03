// Bare desktop widgets (少框, owner 2026-10-24) on a light wallpaper (owner 2026-11-10): the small second line
// (运行中, 成果, host names) has a tighter, darker edge than the title so it stays readable on the light sky.
// Since the text colour can follow the cover (owner 2026-12-02, ./homeInk.test.ts) the edges are variables on the
// desk: white text's sub-line edge stays stronger than its title edge, and both lines use them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(join(__dirname, "../src/renderer/src/modules/home/home.css"), "utf8");
const decl = (name: string) => css.match(new RegExp(`\\n\\s*${name}:([^;]*);`))?.[1] ?? "";
const alphas = (s: string) => [...s.matchAll(/rgba\(16, 24, 48, ([\d.]+)\)/g)].map((m) => Number(m[1]));

it("the bare second line has its own dark edge, stronger than the title's", () => {
  const sub = decl("--home-ink-sub-shadow");
  const title = decl("--home-ink-shadow-dark-edge");
  expect(alphas(sub).length).toBeGreaterThanOrEqual(3);
  expect(Math.max(...alphas(sub))).toBeGreaterThan(Math.max(...alphas(title)));
  expect(css).toMatch(/\.home-bare \.home-sub,\s*\n\.home-clock \.home-sub \{[^}]*text-shadow: var\(--home-ink-sub-shadow\)/);
});
