import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { APP_NAME } from "../src/shared/brand";

it.each(["index", "desk-pet", "voice-media", "owner-alert", "presenter", "font-routing", "settings-variants", "timeline-gallery"])(
  "%s uses the desktop brand before the renderer starts",
  (page) => {
    const html = readFileSync(new URL(`../src/renderer/${page}.html`, import.meta.url), "utf8");
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    expect(title?.split(" ")[0]).toBe(APP_NAME);
  },
);
