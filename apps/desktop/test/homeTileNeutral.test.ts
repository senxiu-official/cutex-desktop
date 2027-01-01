// UI audit P1-13 (040 §2: pages, services and artifacts on the tray / desk are neutral squares, no coloured gradients):
// the desk tiles draw their icon on bg-surface-2 with the vocabulary icon, never an inline gradient.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../src/renderer/src/modules/home/${p}`, import.meta.url), "utf8");
it("no gradient squares on the desk tiles", () => {
  for (const file of ["Tiles.tsx", "tile.ts"]) expect(read(file)).not.toMatch(/linear-gradient|gradientOf/);
  expect(read("Tiles.tsx")).toMatch(/data-home-tile-icon="" className="[^"]*bg-surface-2 text-muted/);
});
