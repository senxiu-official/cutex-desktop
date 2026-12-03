// cutex `session-avatar-pictures` (r304 contract via r300-kit 2026-11-29): upload body, reply, GET by version with
// If-None-Match.
import { describe, expect, it } from "vitest";
import { CutexClient, effectiveAvatar, NOT_MODIFIED, pictureVersionOf, sessionAvatarBody, sessionAvatarResult } from "../src/index";

const V = "a".repeat(64);
const b64 = (n: number) => Buffer.alloc(n, 7).toString("base64");

function client(reply: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => { calls.push({ url: String(input), init }); return reply(String(input), init); }) as typeof globalThis.fetch;
  return { c: new CutexClient({ baseUrl: "http://h:1", token: "tok" }, { fetch, clientId: "c" }), calls };
}

describe("upload body", () => {
  it("keeps exactly the contract fields", () => {
    expect(sessionAvatarBody({ expectedRevision: 4, contentType: "image/webp", data: b64(100), extra: 1 } as never)).toEqual({ expectedRevision: 4, contentType: "image/webp", data: b64(100) });
  });
  it("refuses another type, bad base64, more than 64 KiB raw, a bad revision", () => {
    expect(() => sessionAvatarBody({ expectedRevision: 1, contentType: "image/gif" as never, data: b64(10) })).toThrow();
    expect(() => sessionAvatarBody({ expectedRevision: 1, contentType: "image/png", data: "not base64!" })).toThrow();
    expect(() => sessionAvatarBody({ expectedRevision: 1, contentType: "image/png", data: b64(64 * 1024 + 1) })).toThrow(/too large/);
    expect(sessionAvatarBody({ expectedRevision: 1, contentType: "image/png", data: b64(64 * 1024) }).data).toBe(b64(64 * 1024));
    expect(() => sessionAvatarBody({ expectedRevision: -1, contentType: "image/png", data: b64(10) })).toThrow();
  });
  it("the reply must carry a picture avatar with a version", () => {
    const ok = { cutexSessionId: "s1", revision: 5, avatarMode: "fixed", avatar: { kind: "picture", value: V, version: V } };
    expect(sessionAvatarResult(ok)).toEqual(ok);
    expect(() => sessionAvatarResult({ ...ok, avatar: { kind: "emoji", value: "🦊" } })).toThrow();
    expect(pictureVersionOf({ kind: "picture", value: V, version: V })).toBe(V);
    expect(pictureVersionOf({ kind: "picture", value: "nope" })).toBeNull();
    expect(pictureVersionOf({ kind: "icon", value: "desktop-picture:x" })).toBeNull();
  });
});

describe("client routes", () => {
  it("PUT /v2/sessions/{id}/avatar with the body", async () => {
    const { c, calls } = client(() => new Response(JSON.stringify({ cutexSessionId: "s 1", revision: 9, avatarMode: "fixed", avatar: { kind: "picture", value: V, version: V } }), { status: 200 }));
    const r = await c.putSessionAvatar("s 1", { expectedRevision: 8, contentType: "image/png", data: b64(20) });
    expect(calls[0]!.url).toBe("http://h:1/v2/sessions/s%201/avatar");
    expect(calls[0]!.init.method).toBe("PUT");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ expectedRevision: 8, contentType: "image/png", data: b64(20) });
    expect(r.revision).toBe(9);
  });
  it("GET ?version=, If-None-Match only when asked, 304 → NOT_MODIFIED, 404 → null", async () => {
    let status = 200;
    const { c, calls } = client(() => status === 200 ? new Response(Buffer.from([1, 2, 3]), { status, headers: { "content-type": "image/webp", etag: `"${V}"` } }) : new Response(null, { status }));
    const got = await c.sessionAvatarPicture("s1", V);
    expect(calls[0]!.url).toBe(`http://h:1/v2/sessions/s1/avatar?version=${V}`);
    expect((calls[0]!.init.headers as Record<string, string>)["If-None-Match"]).toBeUndefined();
    expect(got).toMatchObject({ contentType: "image/webp", data: Buffer.from([1, 2, 3]).toString("base64") });
    status = 304;
    expect(await c.sessionAvatarPicture("s1", V, { ifNoneMatch: V })).toBe(NOT_MODIFIED);
    expect((calls[1]!.init.headers as Record<string, string>)["If-None-Match"]).toBe(`"${V}"`);
    status = 404;
    expect(await c.sessionAvatarPicture("s1", V)).toBeNull();
    await expect(c.sessionAvatarPicture("s1", "short")).rejects.toThrow();
  });
});

describe("peer agent picture proxy (peer-agent-avatar-pictures)", () => {
  it("GET /v2/peers/{peerId}/agents/{id}/avatar?version=; 404 / 403 → null; 502 throws", async () => {
    let status = 200;
    const { c, calls } = client(() => status === 200 ? new Response(Buffer.from([4, 5]), { status, headers: { "content-type": "image/png" } }) : new Response(JSON.stringify({ error: { code: status === 502 ? "peer_avatar_unavailable" : "avatar_not_found", message: "x" } }), { status }));
    expect(await c.peerAgentAvatarPicture("peer a", "s 1", V)).toMatchObject({ contentType: "image/png", data: Buffer.from([4, 5]).toString("base64") });
    expect(calls[0]!.url).toBe(`http://h:1/v2/peers/peer%20a/agents/s%201/avatar?version=${V}`);
    status = 404; expect(await c.peerAgentAvatarPicture("p", "s", V)).toBeNull();
    status = 403; expect(await c.peerAgentAvatarPicture("p", "s", V)).toBeNull();
    status = 502; await expect(c.peerAgentAvatarPicture("p", "s", V)).rejects.toThrow(/peer_avatar_unavailable/);
    await expect(c.peerAgentAvatarPicture("p", "s", "short")).rejects.toThrow();
  });
});

describe("opt-in header on direct session reads (contract after the r47 review)", () => {
  const ok = () => new Response(JSON.stringify({ sessions: [], items: [] }), { status: 200 });
  const hdr = (init: RequestInit) => (init.headers as Record<string, string>)["X-Cutex-Session-Avatar-Pictures"];
  it("only once the host's capability is known, and on the page only with resources", async () => {
    const { c, calls } = client(ok);
    await c.sessions("active");
    expect(hdr(calls[0]!.init)).toBeUndefined();
    c.setSessionAvatarPictures(true);
    await c.sessions("active");
    await c.session("s1");
    await c.sessionPage({ include: "resource" } as never);
    await c.sessionPage({} as never);
    await c.bootstrap("s1").catch(() => undefined);
    expect(calls.slice(1).map((x) => [x.url.replace("http://h:1", "").split("?")[0], hdr(x.init) ?? null])).toEqual([
      ["/v2/sessions", "1"], ["/v2/sessions/s1", "1"], ["/v2/sessions/page", "1"], ["/v2/sessions/page", null], ["/v2/sessions/s1/bootstrap", "1"],
    ]);
  });
});

describe("effectiveAvatar", () => {
  const P = { kind: "picture" as const, value: V, version: V }, E = { kind: "emoji" as const, value: "🦊" };
  it("avatarPicture wins over the legacy avatar (shared records), keeping it as the fallback", () => {
    expect(effectiveAvatar({ avatar: E, avatarPicture: P })).toEqual({ ...P, fallback: E });
  });
  it("an opted-in read: the picture in avatar with avatarFallback", () => {
    expect(effectiveAvatar({ avatar: P, avatarFallback: E })).toEqual({ ...P, fallback: E });
    expect(effectiveAvatar({ avatar: P })).toEqual({ ...P, fallback: null });
    // An already shaped picture keeps the fallback it carries.
    expect(effectiveAvatar({ avatar: { ...P, fallback: E } })).toEqual({ ...P, fallback: E });
  });
  it("a null avatarPicture clears the picture; legacy records are unchanged", () => {
    expect(effectiveAvatar({ avatar: E, avatarPicture: null })).toBe(E);
    expect(effectiveAvatar({ avatar: null })).toBeNull();
    expect(effectiveAvatar({})).toBeUndefined();
  });
});
