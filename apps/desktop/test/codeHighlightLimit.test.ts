import { describe, expect, it, vi } from "vitest";
import { boundedCodePlugin, HIGHLIGHT_MAX_CHARS, HIGHLIGHT_MAX_LINE_CHARS, highlightable, plainCode, STREAM_HIGHLIGHT_CHARS } from "../src/renderer/src/lib/codeHighlightLimit";

it("renders every new line of a large incomplete fence as plain tokens and highlights on close", () => {
  const colored = plainCode("colored");
  const plugin = { highlight: vi.fn((_options: { code: string; isIncomplete: boolean }) => colored) };
  const bounded = boundedCodePlugin(plugin, plainCode);
  expect(bounded.highlight({ code: "short", isIncomplete: true })).toBe(colored);
  let code = "let x = 1;\n".repeat(Math.ceil(STREAM_HIGHLIGHT_CHARS / 10));
  for (let i = 0; i < 40; i++) {
    code += "\n// line " + i;
    const result = bounded.highlight({ code, isIncomplete: true });
    expect(result.tokens.map(line => line.map(token => token.content).join("")).join("\n")).toBe(code);
  }
  expect(plugin.highlight).toHaveBeenCalledTimes(1);
  expect(bounded.highlight({ code, isIncomplete: false })).toBe(colored);
  const over = "y".repeat(HIGHLIGHT_MAX_LINE_CHARS + 1);
  expect(bounded.highlight({ code: over, isIncomplete: false })).toEqual(plainCode(over));
  expect(plugin.highlight).toHaveBeenCalledTimes(2);
});

describe("code highlight bounds (owner 2026-12-14: an 18 MB HTML artifact froze the window)", () => {
  it("colours ordinary code and refuses a block with one long line or past the size bound", () => {
    expect(highlightable("const a = 1;\nconst b = 2;\n")).toBe(true);
    expect(highlightable("x".repeat(HIGHLIGHT_MAX_LINE_CHARS))).toBe(true);
    expect(highlightable(`a\n${"x".repeat(HIGHLIGHT_MAX_LINE_CHARS)}\nb`)).toBe(true);
    // An embedded base64 line, first, middle or last.
    expect(highlightable(`${"Q".repeat(HIGHLIGHT_MAX_LINE_CHARS + 1)}\nb`)).toBe(false);
    expect(highlightable(`<script>\nconst M = "${"Q".repeat(5000)}";\n</script>`)).toBe(false);
    expect(highlightable(`a\n${"Q".repeat(HIGHLIGHT_MAX_LINE_CHARS + 1)}`)).toBe(false);
    // Many short lines past the size bound.
    expect(highlightable("abcdefghi\n".repeat(HIGHLIGHT_MAX_CHARS / 10 + 1))).toBe(false);
  });

  it("passes highlightable blocks to the plugin and answers null (plain code) for the rest", () => {
    const result = { tokens: [] };
    const plugin = { name: "shiki" as const, type: "code-highlighter" as const, highlight: vi.fn((_o: { code: string; language: string }, _cb?: (r: typeof result) => void) => result), getThemes: () => ["a", "b"] };
    const bounded = boundedCodePlugin(plugin);
    const cb = vi.fn();
    expect(bounded.highlight({ code: "let a = 1;", language: "ts" }, cb)).toBe(result);
    expect(plugin.highlight).toHaveBeenCalledWith({ code: "let a = 1;", language: "ts" }, cb);
    expect(bounded.highlight({ code: "Q".repeat(HIGHLIGHT_MAX_LINE_CHARS + 1), language: "html" }, cb)).toBeNull();
    expect(plugin.highlight).toHaveBeenCalledTimes(1);
    expect(cb).not.toHaveBeenCalled();
    // Everything else of the plugin is kept.
    expect(bounded.getThemes()).toEqual(["a", "b"]);
    expect(bounded.name).toBe("shiki");
  });
});
