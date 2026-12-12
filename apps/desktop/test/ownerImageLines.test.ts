// 接下来 / queue rows of an owner message steered into a Claude turn (owner 2026-12-05, attachment-ref-leak-midturn): the
// row's preview drops cutex's 附件引用 line and reads the path-text image line as [图片]; display only.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/store", () => ({ useApp: Object.assign(() => null, { getState: () => ({}) }) }));
vi.mock("../src/renderer/src/lib/agentLook", () => ({ agentIndex: () => new Map() }));
vi.mock("../src/renderer/src/lib/refWords", () => ({ refWord: (kind: string) => ({ image: "图片", attachment: "附件" })[kind] ?? null }));
const { ownerImageLines, previewRefText, rowPreview } = await import("../src/renderer/src/lib/rowPreview");

const RA = "cutex:attachment/fa8cc974-3075-4897-ab07-84a41a11470a";
const RB = "cutex:attachment/22222222-2222-4222-8222-222222222222";
const line = (p: string) => `[Image supplied as a file path on this agent's host; use your image-reading tool to inspect it. Path is a JSON string: ${JSON.stringify(p)}]`;
const P1 = String.raw`C:\Users\owner\.cutex\runtime\owner-image-forward\recipients\cutex.director\0f3a.png`;

describe("owner image lines in one-line previews", () => {
  it("one image: [图片], no ref", () => {
    expect(rowPreview(`${line(P1)}\n附件引用：${RA}`)).toBe("[图片]");
  });

  it("several images with words; native image parts' joined ref lines too", () => {
    expect(rowPreview(`看这两张\n${line(P1)}\n附件引用：${RA}\n${line("/b.png")}\n附件引用：${RB}`)).toBe("看这两张 [图片] [图片]");
    expect(rowPreview(`看图\n附件引用：${RA}`)).toBe("看图");
  });

  it("only whole lines: a ref inside a sentence keeps its compact word; other text as written", () => {
    expect(previewRefText(`见 附件引用：${RA} 那张`)).toBe("见 附件引用：[附件] 那张");
    expect(ownerImageLines("普通文字")).toBe("普通文字");
    expect(ownerImageLines(`[Image supplied as a file path: /a.png]`)).toBe(`[Image supplied as a file path: /a.png]`);
  });
});
