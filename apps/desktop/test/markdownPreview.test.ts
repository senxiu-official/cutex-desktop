// A cut delegation preview renders only Markdown that is whole (owner 2026-12-20; review of 5a0d1d51c): the cut is
// detected the way cutex makes it (300 Unicode scalars ending 「…」), whole blocks stay Markdown, the cut block is plain
// text, and nothing inside a URL or code is rewritten. Collapsed rows read the words line by line (markdownLine).
import { describe, expect, it, vi } from "vitest";
import { cutPreview, isCutPreview, previewParts } from "../src/renderer/src/lib/markdownPreview";

// markdownRow's reference names read the store; markdownLine itself is pure.
vi.mock("../src/renderer/src/lib/rowPreview", () => ({ previewRefText: (text: string) => text }));
const { markdownLine, markdownRow } = await import("../src/renderer/src/lib/markdownLine");

/** cutex's preview of `head` padded past 300 characters with `filler` (asks truncate_chars). */
const cut = (head: string, filler = "x") => cutPreview(head + filler.repeat(400));
const words = (text: string) => markdownLine(text).replace(/\s+/g, " ").trim();

describe("cutPreview / isCutPreview", () => {
  it("cuts as cutex does, by Unicode scalar, never inside a character", () => {
    const preview = cutPreview("a".repeat(298) + "🚦" + "bb");
    expect(Array.from(preview)).toHaveLength(300);
    expect(preview.endsWith("🚦…")).toBe(true);
    expect(cutPreview("  short  ")).toBe("short");
    expect(isCutPreview(cutPreview("x".repeat(500)))).toBe(true);
  });

  it("a short text ending with its own 「…」 was not cut: its last line stays", () => {
    const text = "任务状态\n请勿合并，等负责人确认…";
    expect(isCutPreview(text)).toBe(false);
    expect(previewParts(text)).toEqual({ markdown: text, tail: null, cut: false });
  });
});

describe("previewParts", () => {
  it("the owner's screenshot: whole blocks and the table's whole rows render; the cut row does not", () => {
    const head = "共 **3** 处调用 flush，统一加 `expectedRevision` 即可。\n\n| 位置 | 状态 |\n| --- | --- |\n| `server.rs:3830` | 未校验 |\n| `user_input.rs:212` | 已校验 |\n| queue 面板 | ";
    const parts = previewParts(cut(head, "很长的说明"));
    expect(parts).toEqual({ markdown: "共 **3** 处调用 flush，统一加 `expectedRevision` 即可。\n\n| 位置 | 状态 |\n| --- | --- |\n| `server.rs:3830` | 未校验 |\n| `user_input.rs:212` | 已校验 |", tail: null, cut: true });
  });

  it("the same preview rendered again gives the same parts (the parser's cached blocks are not consumed)", () => {
    const text = cut("Done **3**.\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | ", "4");
    const first = previewParts(text);
    expect(first.markdown).toContain("| 1 | 2 |");
    expect(previewParts(text)).toEqual(first);
    expect(previewParts(text)).toEqual(first);
  });

  it("a table header alone (any delimiter style) is no table", () => {
    expect(previewParts(cut("Results:\n\n| a | b |\n| - | - |\n| ", "1"))).toMatchObject({ markdown: "Results:", tail: null });
    expect(previewParts(cut("Results:\n\na | b\n--- | ---\n", "1 | "))).toMatchObject({ markdown: "Results:", tail: null });
  });

  it("a URL or code in the cut block is never rewritten and never Markdown (plain text, no link)", () => {
    const head = "See [the doc](https://docs.example.invalid/a__b) and `x__y` then ";
    const parts = previewParts(cut(head));
    expect(parts.markdown).toBe("");
    expect(parts.tail!.startsWith(head)).toBe(true);
    const half = previewParts(cut("Done.\n\nDetails in [review](https://docs.example.invalid/review/", "cut"));
    expect(half.markdown).toBe("Done.");
    expect(half.tail).toMatch(/^Details in \[review\]\(https:\/\/docs\.example\.invalid\/review\/cut/);
  });

  it("a whole block before the cut keeps every character of its URLs and code", () => {
    const head = "Link: <https://docs.example.invalid/a__b?q=x__y> and `x__y` and \\`escaped\\`.\n\n";
    expect(previewParts(cut(head, "y ")).markdown).toBe(head.trimEnd());
  });

  it("a code block keeps its whole lines and is closed; a table-like line in it is code, not a header", () => {
    expect(previewParts(cut("Run:\n\n```text\n| 已提交 | 3 |\npnpm test\n", "pnpm lint\n"))).toMatchObject({ markdown: expect.stringMatching(/^Run:\n\n```text\n\| 已提交 \| 3 \|\npnpm test\n(pnpm lint\n)+```$/), tail: null });
  });

  it("a heading over `---` where the cut fell is no table: its words stay (plain text)", () => {
    // 7 + 287 + 5 = 299: the cut falls right after the underline.
    const parts = previewParts(cutPreview("Done.\n\n" + "Next steps ".repeat(26) + "x" + "\n---\n" + "more ".repeat(20)));
    expect(parts.markdown).toBe("Done.");
    expect(parts.tail).toMatch(/^Next steps .*x\n---$/s);
  });

  it("a fence with a language name later is a new block, not the close of the cut one", () => {
    expect(previewParts(cut("x\n\n```js\na\n```\n\n```py\nb\n", "c\n")).markdown).toMatch(/^x\n\n```js\na\n```\n\n```py\nb\n(c\n)+```$/);
  });
});

describe("markdownLine", () => {
  it("words of headings, lists, tables and links; code and URLs keep every character", () => {
    expect(words("## Done\n- **3** calls in `server.rs`\n- see [the doc](cutex:artifact/art-1)")).toBe("Done 3 calls in server.rs see the doc");
    expect(words("| 衣装 | 审核卡 |\n| --- | --- |\n| 钻石之花 | `56010603` |")).toBe("衣装 · 审核卡 钻石之花 · 56010603");
    expect(words("`x__y` at https://a.invalid/p?q=a__b __bold__")).toBe("x__y at https://a.invalid/p?q=a__b bold");
  });

  it("a collapsed row that starts with a code block keeps the code and what follows (markdownRow)", () => {
    expect(markdownRow("```sh\npnpm test\n```\n重要结论：可以合并")).toBe("pnpm test 重要结论：可以合并");
    expect(markdownRow("- **3** calls\n\n| a | b |\n| --- | --- |\n| 1 | 2 |")).toBe("3 calls a · b 1 · 2");
  });

  it("a code block's lines are code: no emphasis or link marks are taken out of them, in a quote too", () => {
    expect(words("```py\ndef f(**kwargs): return [a](b) | c\n```\nok")).toBe("def f(**kwargs): return [a](b) | c ok");
    expect(words("> ```\n> x__y__z\n> ```\n> **done**")).toBe("x__y__z done");
    // A fence with a language name inside a block is code, not its close.
    expect(words("```md\na\n```js\nb\n```\nafter")).toBe("a ```js b after");
  });

  it("emphasis over a list item's line break, and nested list markers, read as words; never over a blank line", () => {
    expect(words("- **first\n  second**\n    - nested *it*")).toBe("first second nested it");
    expect(words("**a\n\nb**")).toBe("**a b**");
  });
});
