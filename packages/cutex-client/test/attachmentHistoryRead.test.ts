// owner-attachment-history-read-v1 (contract docs/owner-attachment-forward-v1.md at cutex dc7d6826): the structured
// attachmentRefs of a historical owner message, and the recipient's received-images read.
import { describe, expect, it, vi } from "vitest";
import { CutexClient } from "../src/index";
import { attachmentUuid, ownerMessageRefs } from "../src/attachmentRefs";

const U1 = "11111111-1111-4111-8111-111111111111";
const R1 = `cutex:attachment/${U1}`;
const R2 = "cutex:attachment/22222222-2222-4222-8222-222222222222";
const R3 = "cutex:attachment/33333333-3333-4333-8333-333333333333";

describe("ownerMessageRefs", () => {
  const content = [
    { type: "text", text: "看图" },
    { type: "localImage", path: "/snap/a.png" },
    { type: "text", text: `附件引用：${R1}` },
    { type: "image", url: "data:image/png;base64,AA" },
    { type: "text", text: `附件引用：${R2}` },
  ];

  it("prefers the structured field (inputIndex into the input without the ref text parts) and drops those parts", () => {
    const out = ownerMessageRefs(content, [{ ref: R3, mime: "image/png", size: 3, inputIndex: 1 }, { ref: R2, mime: "image/png", size: 2, inputIndex: 2 }]);
    expect(out.refs).toEqual([R3, R2]);
    expect(out.content.map((p) => p.type)).toEqual(["text", "localImage", "image"]);
  });

  it("reads the field alone (no text parts), and an image it does not name keeps its text pairing", () => {
    expect(ownerMessageRefs([{ type: "text", text: "x" }, { type: "image", url: "u" }], [{ ref: R1, mime: "", size: 0, inputIndex: 1 }]).refs).toEqual([R1]);
    expect(ownerMessageRefs(content, [{ ref: R3, mime: "", size: 0, inputIndex: 2 }]).refs).toEqual([R1, R3]);
  });

  it("falls back to the text pairing when the field is absent, malformed or points at something other than an image", () => {
    expect(ownerMessageRefs(content, undefined).refs).toEqual([R1, R2]);
    expect(ownerMessageRefs(content, [{ ref: "art-1", inputIndex: 1 }]).refs).toEqual([R1, R2]);
    expect(ownerMessageRefs(content, [{ ref: R3, mime: "", size: 0, inputIndex: 0 }]).refs).toEqual([R1, R2]);
    expect(ownerMessageRefs(content, [{ ref: R3, mime: "", size: 0, inputIndex: 9 }]).refs).toEqual([R1, R2]);
    expect(ownerMessageRefs(content, [{ ref: R3, mime: "", size: 0, inputIndex: 1 }, { ref: R2, mime: "", size: 0, inputIndex: 1 }]).refs).toEqual([R1, R2]);
  });
});

describe("attachmentUuid", () => {
  it("takes the canonical lowercase UUID only", () => {
    expect(attachmentUuid(R1)).toBe(U1);
    expect(attachmentUuid(R1.toUpperCase())).toBeNull();
    expect(attachmentUuid("cutex:attachment/abcdefab-1111-4111-8111-111111111111")).toBe("abcdefab-1111-4111-8111-111111111111");
    expect(attachmentUuid("cutex:attachment/ABCDEFAB-1111-4111-8111-111111111111")).toBeNull();
    expect(attachmentUuid("cutex:attachment/abc")).toBeNull();
    expect(attachmentUuid(`cutex:attachment/${U1}/../x`)).toBeNull();
    expect(attachmentUuid(U1)).toBeNull();
    expect(attachmentUuid(null)).toBeNull();
  });
});

function client(answer: (url: URL) => Response) {
  const fetch = vi.fn(async (input: string | URL | Request) => answer(new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)));
  return { api: new CutexClient({ baseUrl: "https://host.example:1", token: "owner-token" }, { fetch: fetch as typeof globalThis.fetch, clientId: "test" }), fetch };
}
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);

describe("receivedImage", () => {
  it("reads GET /v2/sessions/{recipient}/received-images/{uuid} as bytes + MIME", async () => {
    const { api, fetch } = client(() => new Response(png, { headers: { "Content-Type": "image/png" } }));
    expect(await api.receivedImage("cutex.eva", R1)).toEqual({ bytes: png, mime: "image/png", size: png.length });
    expect(String(fetch.mock.calls[0]![0])).toBe(`https://host.example:1/v2/sessions/cutex.eva/received-images/${U1}`);
  });

  it("404 and a non-image answer are null; a ref that is not a canonical UUID or a bad session never goes out", async () => {
    expect(await client(() => new Response("{}", { status: 404 })).api.receivedImage("cutex.eva", R1)).toBeNull();
    expect(await client(() => new Response("<html>", { headers: { "Content-Type": "text/html" } })).api.receivedImage("cutex.eva", R1)).toBeNull();
    const { api, fetch } = client(() => new Response(png));
    await expect(api.receivedImage("cutex.eva", R1.toUpperCase())).rejects.toThrow("bad attachment ref");
    await expect(api.receivedImage("cutex.eva", `cutex:attachment/${U1}/../../x`)).rejects.toThrow("bad attachment ref");
    await expect(api.receivedImage("../x", R1)).rejects.toThrow("bad session id");
    expect(fetch).not.toHaveBeenCalled();
  });
});
