// owner-attachment-forward-v1 parsing shared by the desktop and the phone (contract
// D:/at/attfw-legacy/docs/owner-attachment-forward-v1.md; history shapes from cutex 324c251a / Native r73 / Claude r65).
import { describe, expect, it } from "vitest";
import { forwardedImages, ownerContentRefs, readAttachmentRefs, toolAttachmentRefs } from "../src/attachmentRefs";

const R1 = "cutex:attachment/11111111-1111-4111-8111-111111111111";
const R2 = "cutex:attachment/22222222-2222-4222-8222-222222222222";

describe("owner attachment refs", () => {
  it("reads the receipt / event attachmentRefs and drops malformed ones", () => {
    expect(readAttachmentRefs([{ ref: R1, mime: "image/png", size: 10, inputIndex: 1 }, { ref: "art-1", inputIndex: 0 }, { ref: R2, inputIndex: -1 }])).toEqual([{ ref: R1, mime: "image/png", size: 10, inputIndex: 1 }]);
    expect(readAttachmentRefs(undefined)).toEqual([]);
  });

  it("pairs each image of a history userMessage with the 附件引用 text after it and drops that text", () => {
    const content = [
      { type: "text", text: "看图" },
      { type: "localImage", path: "/snap/a.png" },
      { type: "text", text: `附件引用：${R1}` },
      { type: "image", url: "data:image/png;base64,AA" },
      { type: "text", text: "第二张没有引用" },
    ];
    const { content: shown, refs } = ownerContentRefs(content);
    expect(refs).toEqual([R1, null]);
    expect(shown.map((p) => p.type)).toEqual(["text", "localImage", "image", "text"]);
    expect(shown[3]!.text).toBe("第二张没有引用");
    // A message without refs is unchanged.
    expect(ownerContentRefs([{ type: "text", text: `附件引用：${R1}` }]).content).toHaveLength(1);
  });
});

describe("forwarded images", () => {
  it("reads Native `images` and Claude `attachments` with their origin", () => {
    const origin = { kind: "owner", sessionId: "cutex.dir", messageId: "m1" };
    const native = forwardedImages({ images: [{ attachmentRef: R1, mime: "image/png", size: 5, origin }] }, undefined, "hi");
    expect(native.images).toEqual([{ ref: R1, mime: "image/png", size: 5, origin: { ...origin, hostId: null, hostLabel: null }, unsupported: false }]);
    const claude = forwardedImages({ attachments: [{ attachmentRef: R2, mime: "image/jpeg", size: 7, origin: { ...origin, hostId: "inst-b", hostLabel: "Remote" } }] }, undefined, "hi");
    expect(claude.images[0]!.origin?.hostLabel).toBe("Remote");
  });

  it("marks the text-only fallback lines as 此模型无法看图 and takes them out of the text", () => {
    const text = `看这张图\n附件：${R1}（此模型无法看图）`;
    const r = forwardedImages({}, [R1], text);
    expect(r.text).toBe("看这张图");
    expect(r.images).toEqual([{ ref: R1, mime: null, size: null, origin: null, unsupported: true }]);
    // A message without images keeps its text as is.
    expect(forwardedImages({}, undefined, "plain\n附件：art-1")).toEqual({ images: [], text: "plain\n附件：art-1" });
  });

  it("lists the owner image refs of a delegate / tell call (art- IDs are not images)", () => {
    expect(toolAttachmentRefs({ attachments: ["art-123", R1, R1, R2] })).toEqual([R1, R2]);
    expect(toolAttachmentRefs({})).toEqual([]);
  });
});
