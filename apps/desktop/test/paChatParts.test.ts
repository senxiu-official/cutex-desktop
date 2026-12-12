// External review D5 (2026-12-06): the personal assistant's bubble split (lib/paChat chatParts) closed a ````-fence at an
// inner ``` line, and a reference link lost its definition when the definition went into another part (each part is its
// own Markdown document). Fences now close only on the same character, at least as long, nothing after; reference
// definitions travel with every text part (and a bubble of only definitions is not drawn).
import { describe, expect, it } from "vitest";
import { chatParts } from "../src/renderer/src/lib/paChat";

describe("fences", () => {
  it("a ```` fence holding a ``` example is one wide block", () => {
    const text = ["````markdown", "Example:", "```js", 'console.log("hello");', "```", "````"].join("\n");
    expect(chatParts(text)).toEqual([{ kind: "wide", text }]);
  });
  it("~~~ fences: a ``` line inside does not close them; a longer ~~~~ closes a ~~~", () => {
    const tilde = ["~~~", "```", "x", "~~~~"].join("\n");
    expect(chatParts(`before\n${tilde}\nafter`)).toEqual([{ kind: "bubble", text: "before" }, { kind: "wide", text: tilde }, { kind: "bubble", text: "after" }]);
  });
  it("a closing line with text after the backticks does not close (it is an opener line)", () => {
    const text = ["```", "```js", "y", "```"].join("\n");
    expect(chatParts(text)).toEqual([{ kind: "wide", text }]);
  });
  it("streaming: an unclosed long fence is wide to the end", () => {
    const text = ["intro", "````md", "```js", "a", "```"].join("\n");
    expect(chatParts(text)).toEqual([{ kind: "bubble", text: "intro" }, { kind: "wide", text: text.slice("intro\n".length) }]);
  });
});

describe("reference links across parts", () => {
  it("the definition after a code block reaches the bubble before it", () => {
    const text = ["Read [guide][doc].", "", "```sh", "echo ok", "```", "", "[doc]: https://example.com/guide"].join("\n");
    const parts = chatParts(text);
    expect(parts.map((p) => p.kind)).toEqual(["bubble", "wide"]);
    expect(parts[0]!.text).toContain("Read [guide][doc].");
    expect(parts[0]!.text).toContain("[doc]: https://example.com/guide");
    // The code block itself is unchanged (a definition inside a fence would show as code).
    expect(parts[1]!.text).toBe(["```sh", "echo ok", "```"].join("\n"));
  });
  it("a definition inside a fence is code, not a definition", () => {
    const parts = chatParts(["See [x][a].", "```", "[a]: https://in-code.example", "```"].join("\n"));
    expect(parts[0]!.text).toBe("See [x][a].");
  });
  it("text without definitions is unchanged", () => {
    expect(chatParts("a\n\n| x |\n|---|\n| 1 |\n\nb").map((p) => p.text)).toEqual(["a", "| x |\n|---|\n| 1 |", "b"]);
  });
});
