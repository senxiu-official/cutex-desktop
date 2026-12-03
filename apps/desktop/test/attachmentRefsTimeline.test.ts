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
