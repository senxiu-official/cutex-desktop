import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = (p: string) => readFileSync(new URL(`../src/renderer/src/${p}`, import.meta.url), "utf8");

describe("mention chips follow a skinned bubble's colours (owner 2026-12-11)", () => {
  it("every chip carries the shared data-mention-chip hook", () => {
    expect(src("components/AgentMentionChip.tsx")).toContain('data-mention-chip="inline"');
    for (const f of ["ProfileMentionChip", "ProjectMentionChip", "ArtifactMentionChip"]) expect(src(`components/${f}.tsx`)).toContain('data-mention-chip="boxed"');
  });
  it("styles.css recolours them only inside [data-bubble-skin], from the bubble link colour", () => {
    const css = src("styles.css");
    expect(css).toContain("[data-bubble-skin] [data-mention-chip] { color: var(--bubble-link, currentColor); }");
    expect(css).toMatch(/\[data-bubble-skin\] \[data-mention-chip="boxed"\] \{\s*background: color-mix\(in srgb, currentColor/);
    expect(css).not.toMatch(/^\[data-mention-chip/m);
  });
});
