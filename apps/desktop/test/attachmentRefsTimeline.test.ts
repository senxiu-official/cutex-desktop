// Owner image references and forwarded images in the desktop timeline (owner-attachment-forward-v1).
import { describe, expect, it } from "vitest";
import { entryFromItem, parseExternalInput, type RawItem } from "../src/renderer/src/lib/timeline";
import { forwardedRefsOf } from "../src/renderer/src/lib/taskRows";
import { findOwnerImage } from "../src/renderer/src/lib/attachmentRefs";

const R1 = "cutex:attachment/11111111-1111-4111-8111-111111111111";

describe("owner message refs", () => {
  it("puts each image's ref on the image and keeps the 附件引用 line out of the text", () => {
    const item = { type: "userMessage", id: "u1", content: [{ type: "text", text: "看图" }, { type: "localImage", path: "/snap/a.png" }, { type: "text", text: `附件引用：${R1}` }] } as RawItem;
    const entry = entryFromItem(item, "t1");
    expect(entry).toMatchObject({ kind: "user", text: "看图", images: [{ kind: "path", path: "/snap/a.png", attachmentRef: R1 }] });
  });

  it("prefers the structured attachmentRefs of history-read-v1 (inputIndex into the input without the ref text)", () => {
    const R2 = "cutex:attachment/22222222-2222-4222-8222-222222222222";
    const both = { type: "userMessage", id: "u3", content: [{ type: "text", text: "看图" }, { type: "localImage", path: "/a.png" }, { type: "text", text: `附件引用：${R1}` }], attachmentRefs: [{ ref: R2, mime: "image/png", size: 3, inputIndex: 1 }] } as RawItem;
    expect(entryFromItem(both, "t1")).toMatchObject({ kind: "user", text: "看图", images: [{ kind: "path", path: "/a.png", attachmentRef: R2 }] });
    const only = { type: "userMessage", id: "u4", content: [{ type: "text", text: "图" }, { type: "localImage", path: "/b.png" }], attachmentRefs: [{ ref: R1, mime: "image/png", size: 3, inputIndex: 1 }] } as RawItem;
    expect(entryFromItem(only, "t1")).toMatchObject({ kind: "user", text: "图", images: [{ kind: "path", path: "/b.png", attachmentRef: R1 }] });
  });

  it("leaves an older message as it was", () => {
    const entry = entryFromItem({ type: "userMessage", id: "u2", content: [{ type: "text", text: "hi" }, { type: "localImage", path: "/a.png" }] } as RawItem, "t1");
    expect(entry).toMatchObject({ kind: "user", text: "hi", images: [{ kind: "path", path: "/a.png" }] });
    expect((entry as { images: { attachmentRef?: string }[] }).images[0]!.attachmentRef).toBeUndefined();
  });
});

describe("forwarded images", () => {
  it("reads a forwarded image and the text-only fallback status", () => {
    const item = {
      type: "functionCallOutput", id: "x1", name: "external_event",
      output: JSON.stringify({ source: { kind: "agent", id: "dir" }, type: "message", text: `Message Type: MESSAGE\nPayload:\n看图\n附件：${R1}（此模型无法看图）`, images: [{ attachmentRef: R1, mime: "image/png", size: 3, origin: { kind: "owner", sessionId: "dir", messageId: "m" } }] }),
      externalInputView: { schema: "cutex.agent-message.v1", data: { senderId: "dir", senderName: "Dir" } },
    } as RawItem;
    const m = parseExternalInput(item)!;
    expect(m.text).toBe("看图");
    expect(m.images).toEqual([{ ref: R1, mime: "image/png", size: 3, origin: { kind: "owner", sessionId: "dir", messageId: "m", hostId: null, hostLabel: null }, unsupported: true }]);
  });

  it("lists a delegate / tell call's image refs; other tools have none", () => {
    expect(forwardedRefsOf({ type: "mcpToolCall", id: "m", server: "cutex", tool: "agent_tell", arguments: { to: "a", text: "t", attachments: [R1, "art-1"] } } as RawItem)).toEqual([R1]);
    expect(forwardedRefsOf({ type: "mcpToolCall", id: "m", server: "cutex", tool: "artifact_publish", arguments: { attachments: [R1] } } as RawItem)).toEqual([]);
  });

  it("finds the owner's original in a loaded conversation, its source first", () => {
    const image = { kind: "path" as const, path: "/a.png", attachmentRef: R1 };
    const timeline = (images: unknown[]) => ({ entries: new Map([["u", { kind: "user", id: "u", text: "", turnId: "t", images }]]) });
    const s = { sessions: { "h\ndir": { timeline: timeline([image]) }, "h\nother": { timeline: timeline([]) }, "x\ndir": { timeline: timeline([{ ...image, path: "/other-host.png" }]) } } } as never;
    expect(findOwnerImage(s, "h", R1, "dir")).toEqual(image);
    expect(findOwnerImage(s, "h", R1, null)).toEqual(image);
    expect(findOwnerImage(s, "h", "cutex:attachment/none", "dir")).toBeNull();
  });
});

describe("joined-text history (Claude / Kimi / Gemini / DSH adapters, owner 2026-12-04)", () => {
  const A = "cutex:attachment/6a6d4cf0-5d60-4a8d-afc4-1f0f7eef0b52";
  const B = "cutex:attachment/2d2d19da-333a-4fd4-89b1-76ed20a9656a";
  const item = { type: "userMessage", id: "u9", content: [{ type: "text", text: `会不会更好看一点\n附件引用：${A}\n附件引用：${B}`, text_elements: [] }, { type: "localImage", path: "/a.png" }, { type: "localImage", path: "/b.png" }] } as RawItem;

  it("the bubble shows only the owner's text; each image keeps its ref", () => {
    expect(entryFromItem(item, "t1")).toMatchObject({ kind: "user", text: "会不会更好看一点", images: [{ kind: "path", path: "/a.png", attachmentRef: A }, { kind: "path", path: "/b.png", attachmentRef: B }] });
  });

  it("the activity line and 编辑并重发 text leave the lines out too", async () => {
    const { userText } = await import("../src/renderer/src/lib/timeline");
    expect(userText(item)).toBe("会不会更好看一点");
    expect(userText({ type: "userMessage", id: "u10", content: [{ type: "text", text: `原文\n附件引用：${A}` }] } as RawItem)).toBe(`原文\n附件引用：${A}`);
  });
});

// Owner 2026-12-05 (attachment-ref-leak-midturn): an image sent while the Director (Claude) was mid-turn showed the image
// with 以文件路径插入 and, under it, a bubble 「附件引用：cutex:attachment/…」. cutex steers Claude with path text: the
// image is a `[Image supplied as a file path …]` line, followed by the ref line, in the userMessage text.
describe("Claude mid-turn image steer", () => {
  const RA = "cutex:attachment/fa8cc974-3075-4897-ab07-84a41a11470a";
  const RB = "cutex:attachment/22222222-2222-4222-8222-222222222222";
  const line = (p: string) => `[Image supplied as a file path on this agent's host; use your image-reading tool to inspect it. Path is a JSON string: ${JSON.stringify(p)}]`;
  const P1 = String.raw`C:\Users\owner\.cutex\runtime\owner-image-forward\recipients\cutex.director\0f3a.png`;
  const P2 = String.raw`C:\Users\owner\.cutex\runtime\owner-image-forward\recipients\cutex.director\9b2c.png`;
  const shown = async (text: string) => {
    const { pathTextImages } = await import("../src/renderer/src/lib/pathTextImages");
    const entry = entryFromItem({ type: "userMessage", id: "steer", content: [{ type: "text", text }] } as RawItem, "t1") as { text: string };
    return { entry, display: pathTextImages(entry.text) };
  };

  it("one image: no 附件引用 bubble, the image shows as inserted by path", async () => {
    const { display } = await shown(`${line(P1)}\n附件引用：${RA}`);
    expect(display.text).toBe("");
    expect(display.images).toEqual([{ kind: "path", path: P1, delivery: "pathText" }]);
  });

  it("several images with words: only the words stay as text, each image shows", async () => {
    const { display } = await shown(`看这两张\n${line(P1)}\n附件引用：${RA}\n${line(P2)}\n附件引用：${RB}`);
    expect(display.text).toBe("看这两张");
    expect(display.images.map((i) => (i as { path: string }).path)).toEqual([P1, P2]);
  });

  it("the model input is untouched: 编辑并重发 / activity text keeps the path lines (they are the input), not the refs", async () => {
    const { userText } = await import("../src/renderer/src/lib/timeline");
    expect(userText({ type: "userMessage", id: "s", content: [{ type: "text", text: `${line(P1)}\n附件引用：${RA}` }] } as RawItem)).toBe(line(P1));
  });
});
