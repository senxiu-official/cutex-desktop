import { describe, expect, it } from "vitest";
import { codeRanges, ownerMessageLinks } from "../src/renderer/src/lib/ownerMessageLinks";

const ART = "cutex:artifact/af-40c3c9a8c1f347208b1364c852352ee6@1";

describe("cutex links in the owner's messages", () => {
  it("an artifact link (the owner's 12-12 example) and an agent link", () => {
    const text = `[agenda-guidance-gemini-final.md v1](${ART}) 可以作为终稿了，给 [Eva](cutex:agent/eva) 看`;
    const links = ownerMessageLinks(text);
    expect(links.map((l) => [l.label, l.target.kind, l.target.key])).toEqual([
      ["agenda-guidance-gemini-final.md v1", "artifact", "af-40c3c9a8c1f347208b1364c852352ee6@1"],
      ["Eva", "agent", "eva"],
    ]);
    expect(text.slice(links[0]!.start, links[0]!.end)).toBe(links[0]!.raw);
  });
  it("labels are unescaped", () => {
    expect(ownerMessageLinks(`[a\\[1\\] v2](${ART})`)[0]!.label).toBe("a[1] v2");
  });
  it("stays text in inline code, a fence (closed or not), escaped or as an image", () => {
    expect(ownerMessageLinks(`看 \`[x](${ART})\``)).toEqual([]);
    expect(ownerMessageLinks(`\`\`\`\n[x](${ART})\n\`\`\`\n`)).toEqual([]);
    expect(ownerMessageLinks(`~~~md\n[x](${ART})`)).toEqual([]);
    expect(ownerMessageLinks(`\\[x](${ART})`)).toEqual([]);
    expect(ownerMessageLinks(`![x](${ART})`)).toEqual([]);
    // After a fence closes, links render again.
    expect(ownerMessageLinks(`\`\`\`\ncode\n\`\`\`\n[x](${ART})`)).toHaveLength(1);
  });
  it("not cutex: links, bare ones and other text are left alone", () => {
    expect(ownerMessageLinks("[site](https://example.com) and [a](b)")).toEqual([]);
    expect(ownerMessageLinks(`see ${ART}`)).toEqual([]);
    expect(ownerMessageLinks("[x](cutex:artifact/)")).toEqual([]);
  });
  it("skips ranges other chips already hold", () => {
    const text = `[@Eva](cutex:agent/eva) [r v1](${ART})`;
    expect(ownerMessageLinks(text, [{ start: 0, end: 23 }]).map((l) => l.target.kind)).toEqual(["artifact"]);
  });
  it("code ranges", () => {
    expect(codeRanges("a `b` c")).toEqual([[2, 5]]);
    expect(codeRanges("```\nx\n```")).toEqual([[0, 9]]);
  });
});
