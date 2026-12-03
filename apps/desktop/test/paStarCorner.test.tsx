// The 个人助理 window-bar icon (owner 2026-11-29): its count badge keeps the top right, so while a count shows the
// 十字星 moves to the bottom right; with no count it stays at S1 top right. Both icon styles (person + 十字星 /
// bow + 十字星). Elsewhere the assistant icon keeps the star top right.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
const waiting = vi.hoisted(() => ({ n: 0 }));
vi.mock("../src/renderer/src/modules/personal-assistants/useAssistantsBadge", () => ({ useAssistantsWaiting: () => waiting.n, useAssistantsBadge: () => null }));
import { AssistantNavIcon } from "../src/renderer/src/modules/personal-assistants/AssistantNavIcon";
import { AssistantIcon } from "../src/renderer/src/components/AgentIcons";
import { resetTerm, setTerm } from "../src/renderer/src/lib/terms";
import { setUiPref } from "../src/renderer/src/lib/prefs";

afterEach(() => { waiting.n = 0; resetTerm("en", "agent"); setUiPref("agentIconStyle", "auto"); });

/** The icon's name, star corner and where its four-point star path sits (centre). */
function read(html: string) {
  const name = /data-agent-icon="([^"]+)"/.exec(html)?.[1];
  const star = /data-star="([^"]+)"/.exec(html)?.[1];
  const d = [...html.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]!).find((p) => p.endsWith("Z") && (p.match(/Q/g) ?? []).length === 4)!;
  const nums = d.match(/-?\d*\.?\d+/g)!.map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  return { name, star, cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2 };
}
const nav = () => read(renderToStaticMarkup(h(AssistantNavIcon, { size: 16 })));

for (const style of ["default", "maid"] as const) {
  describe(`${style} icons`, () => {
    const setup = () => { if (style === "maid") setTerm("en", "agent", "one", "Maid"); };
    const name = style === "maid" ? "maid-assistant" : "person-star";
    it("no count: the 十字星 top right (S1)", () => {
      setup();
      const r = nav();
      expect(r).toMatchObject({ name, star: "top" });
      expect(r.cx).toBeGreaterThan(17);
      expect(r.cy).toBeLessThan(7);
    });
    it("a count: the 十字星 bottom right, the badge keeps the top right", () => {
      setup();
      waiting.n = 3;
      const r = nav();
      expect(r).toMatchObject({ name, star: "bottom" });
      expect(r.cx).toBeGreaterThan(17);
      expect(r.cy).toBeGreaterThan(17);
      // Back to top right once the count clears.
      waiting.n = 0;
      expect(nav().star).toBe("top");
    });
    it("other surfaces keep the star top right", () => {
      setup();
      waiting.n = 3;
      expect(read(renderToStaticMarkup(h(AssistantIcon, { size: 16 }))).star).toBe("top");
    });
  });
}

it("the window-bar entry registers the badge-aware icon", () => {
  const src = readFileSync(join(__dirname, "../src/renderer/src/modules/personal-assistants/index.ts"), "utf8");
  expect(src).toMatch(/id: "personal-assistants\.nav"[^\n]*icon: AssistantNavIcon,[^\n]*useBadge: useAssistantsBadge/);
});
