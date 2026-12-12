// The owner's 附件引用 lines (owner 2026-12-04: they showed in the owner's bubble after sending images). cutex inserts a
// text part `附件引用：<ref>` after each image of the transport input (src/management/v2/owner_images.rs
// project_owner_input); the runtime adapters then shape the history userMessage differently:
// - Native Codex: the parts as sent, a ref part right after its image;
// - Claude (cute_claude inputs.parse_turn_input + store/busy_delivery): all text parts joined with "\n" as one text,
//   then the display images;
// - Kimi / Gemini (kimi-runtime server → runtime.prompt) and DSH (dsh-runtime server; reloaded via nativeProjection):
//   the text parts joined with "\n", then the images (Kimi: `[image]` text for a data-URL image).
// The lines go from the shown text, each image keeps its ref (转发 uses it), and a message without images keeps its text.
import { describe, expect, it } from "vitest";
import { ownerContentRefs, ownerMessageRefs } from "../src/attachmentRefs";

const A = "cutex:attachment/6a6d4cf0-5d60-4a8d-afc4-1f0f7eef0b52";
const B = "cutex:attachment/2d2d19da-333a-4fd4-89b1-76ed20a9656a";
const C = "cutex:attachment/33333333-3333-4333-8333-333333333333";
const SAID = "你觉得做成cesc这种风格的模型-component会不会更好看一点";
const img = (p: string) => ({ type: "localImage", path: p });
const texts = (content: { type: string; text?: unknown }[]) => content.filter((p) => p.type === "text").map((p) => p.text);

describe("joined-text history shapes", () => {
  it("Claude: text first, then the images (the owner's screenshot)", () => {
    const content = [{ type: "text", text: `${SAID}\n附件引用：${A}\n附件引用：${B}`, text_elements: [] }, img("/a.png"), img("/b.png")];
    const parsed = ownerContentRefs(content);
    expect(texts(parsed.content)).toEqual([SAID]);
    expect(parsed.refs).toEqual([A, B]);
    expect(parsed.content[0]).toMatchObject({ text_elements: [] });
  });

  it("images sent before the text: the ref lines lead the joined text", () => {
    const parsed = ownerContentRefs([{ type: "text", text: `附件引用：${A}\n附件引用：${B}\n${SAID}` }, img("/a.png"), img("/b.png")]);
    expect(texts(parsed.content)).toEqual([SAID]);
    expect(parsed.refs).toEqual([A, B]);
  });

  it("images only: the text part made of ref lines goes; the images keep their order", () => {
    const parsed = ownerContentRefs([{ type: "text", text: `附件引用：${A}\n附件引用：${B}` }, img("/a.png"), img("/b.png")]);
    expect(parsed.content).toEqual([img("/a.png"), img("/b.png")]);
    expect(parsed.refs).toEqual([A, B]);
  });

  it("text between images: the lines in the middle go, blank edges are trimmed, inner lines stay", () => {
    const parsed = ownerContentRefs([{ type: "text", text: `第一段\n\n附件引用：${A}\n第二段\n附件引用：${B}\n` }, img("/a.png"), img("/b.png")]);
    expect(texts(parsed.content)).toEqual(["第一段\n\n第二段"]);
    expect(parsed.refs).toEqual([A, B]);
  });

  it("DSH / Kimi reloaded: text then localImage parts with metadata; Kimi's data-URL image as `[image]` text", () => {
    const dsh = ownerContentRefs([{ type: "text", text: `${SAID}\n附件引用：${A}` }, { type: "localImage", path: "/a.png", dshAttachment: { mime: "image/png" } }]);
    expect(texts(dsh.content)).toEqual([SAID]);
    expect(dsh.refs).toEqual([A]);
    // No image part: only the structured field (history-read-v1) says the line is a ref.
    const kimi = [{ type: "text", text: `${SAID}\n附件引用：${A}` }, { type: "text", text: "[image]" }];
    expect(texts(ownerContentRefs(kimi).content)).toEqual([`${SAID}\n附件引用：${A}`, "[image]"]);
    expect(texts(ownerMessageRefs(kimi, [{ ref: A, mime: "image/png", size: 1, inputIndex: 1 }]).content)).toEqual([SAID, "[image]"]);
  });

  it("Native Codex parts still pair by adjacency, and are not counted twice", () => {
    const parsed = ownerContentRefs([{ type: "text", text: SAID }, img("/a.png"), { type: "text", text: `附件引用：${A}` }, img("/b.png"), { type: "text", text: `附件引用：${B}` }]);
    expect(texts(parsed.content)).toEqual([SAID]);
    expect(parsed.refs).toEqual([A, B]);
  });

  it("mixed: one adjacent, one in the joined text — each image keeps its own ref", () => {
    const parsed = ownerContentRefs([{ type: "text", text: `${SAID}\n附件引用：${B}` }, img("/a.png"), { type: "text", text: `附件引用：${A}` }, img("/b.png")]);
    expect(parsed.refs).toEqual([A, B]);
    expect(texts(parsed.content)).toEqual([SAID]);
  });
});

describe("what stays", () => {
  it("a message without images keeps the owner's literal 附件引用 line", () => {
    const content = [{ type: "text", text: `看这个：\n附件引用：${A}` }];
    expect(ownerContentRefs(content).content).toEqual(content);
    expect(ownerMessageRefs(content, undefined).content).toEqual(content);
  });

  it("only whole lines: a ref quoted inside a sentence stays", () => {
    const parsed = ownerContentRefs([{ type: "text", text: `这行有 附件引用：${A} 在中间` }, img("/a.png")]);
    expect(texts(parsed.content)).toEqual([`这行有 附件引用：${A} 在中间`]);
    expect(parsed.refs).toEqual([null]);
  });

  it("with structured refs, only lines naming this message's refs go", () => {
    const content = [{ type: "text", text: `${SAID}\n附件引用：${C}\n附件引用：${A}` }, img("/a.png")];
    const parsed = ownerMessageRefs(content, [{ ref: A, mime: "image/png", size: 1, inputIndex: 1 }]);
    expect(texts(parsed.content)).toEqual([`${SAID}\n附件引用：${C}`]);
    expect(parsed.refs).toEqual([A]);
  });

  it("structured refs index the content without the ref text (Claude: text first, then the images)", () => {
    const content = [{ type: "text", text: `${SAID}\n附件引用：${A}\n附件引用：${B}` }, img("/a.png"), img("/b.png")];
    const parsed = ownerMessageRefs(content, [{ ref: A, mime: "image/png", size: 1, inputIndex: 1 }, { ref: B, mime: "image/png", size: 1, inputIndex: 2 }]);
    expect(parsed.refs).toEqual([A, B]);
    expect(texts(parsed.content)).toEqual([SAID]);
  });
});

// Owner 2026-12-05: an image sent while a Claude agent was mid-turn showed 「附件引用：…」 under it. cutex steers a Claude
// turn with path text (image_steering.rs claude_path_text): each image is one `[Image supplied as a file path …]` line,
// then cutex's ref line — whole lines in the text, no image parts.
describe("Claude mid-turn steer (path-text images)", () => {
  const path = (p: string) => `[Image supplied as a file path on this agent's host; use your image-reading tool to inspect it. Path is a JSON string: ${JSON.stringify(p)}]`;
  const WIN = String.raw`C:\Users\owner\.cutex\runtime\owner-image-forward\recipients\cutex.director\ab12.png`;

  it("one image: the ref line goes, the path line stays (the desktop draws it as the image)", () => {
    const parsed = ownerContentRefs([{ type: "text", text: `${path(WIN)}\n附件引用：${A}` }]);
    expect(texts(parsed.content)).toEqual([path(WIN)]);
    expect(parsed.refs).toEqual([]);
  });

  it("several images with the owner's words: every ref line goes, words and path lines keep their order", () => {
    const parsed = ownerContentRefs([{ type: "text", text: `${SAID}\n${path("/a.png")}\n附件引用：${A}\n${path("/b.png")}\n附件引用：${B}` }]);
    expect(texts(parsed.content)).toEqual([`${SAID}\n${path("/a.png")}\n${path("/b.png")}`]);
  });

  it("history read (structured refs) of the same steer: only this message's refs go", () => {
    const parsed = ownerMessageRefs([{ type: "text", text: `${path("/a.png")}\n附件引用：${A}\n附件引用：${C}` }], [{ ref: A, inputIndex: 0 }]);
    expect(texts(parsed.content)).toEqual([`${path("/a.png")}\n附件引用：${C}`]);
  });

  it("not a path-text line (a near match, a quotation) keeps the owner's literal ref line", () => {
    for (const text of [`[Image supplied as a file path: /a.png]\n附件引用：${A}`, `see ${path("/a.png")}\n附件引用：${A}`]) {
      expect(texts(ownerContentRefs([{ type: "text", text }]).content)).toEqual([text]);
    }
  });
});
