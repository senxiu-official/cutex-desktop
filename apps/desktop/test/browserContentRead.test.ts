import { describe, expect, it, vi } from "vitest";
import type { BrowserContentQuery, BrowserOperationResult } from "@cutex-desktop/browser-protocol";
import { createBrowserModelAdapter } from "../src/main/browser/modelAdapter";
import { MODEL_SNAPSHOT_BYTES } from "../src/main/browser/modelOutput";
import { validateRelayResult, type RelayCommand } from "../src/main/browser/relayTypes";

const query = { format: "text", maxChars: 256 } as const;
const snapshot = { kind: "tab.snapshot" as const, pageGeneration: 1, snapshotId: 1, nodes: [], url: "about:blank", truncated: false };
function fixture() {
  const tab = { guestId: "t", url: "https://fixture.test/page", pageGeneration: 1, title: "mock" };
  const source = { text: "🌐A".repeat(300), pageGeneration: 1, snapshotId: 2, embeddedFrames: true, scopeId: "0".repeat(32) };
  const ref = { ref: "ok", name: "Page", role: "main" };
  const ax = { ...snapshot, nodes: [ref, { ...ref, ref: "budget", name: "x".repeat(64000) + "x".repeat(1000) }] };
  const provider = {
    readContent: vi.fn(async () => source), hasGrant: vi.fn(() => true),
    controlView: vi.fn(() => ({ grantee: "Agent", state: "granted" as "granted" | "paused", operating: false })),
    snapshot: vi.fn(async () => ax), find: vi.fn(async () => ax), action: vi.fn(), navigate: vi.fn(), screenshot: vi.fn(), release: vi.fn(),
  };
  const coverage = vi.fn(() => true), contentRead = vi.fn(() => true);
  const adapter = createBrowserModelAdapter({ provider, tabs: () => [tab, { ...tab, guestId: "other" }],
    decodeImage: vi.fn(), contentRead, snapshotCoverage: coverage });
  const read = async (content: BrowserContentQuery = query, id = tab.guestId, check?: () => void) => {
    const result = await adapter.execute(id, { kind: "tab.snapshot", content }, {}, check);
    if (result.kind !== "tab.snapshot" || !result.content) throw Error("expected content");
    return { ...result, content: result.content };
  };
  return { adapter, provider, read, source, coverage, contentRead, tab };
}
describe("leased content pages", () => {
  it.each(["text", "table", "code", "json"] as const)("reassembles %s by code points without splits", async format => {
    const f = fixture();
    f.source.text = "a".repeat(255) + "📜\n\t中文😀".repeat(411);
    let cursor: string | undefined, joined = "";
    do {
      const result = await f.read({ ...query, format, ...(cursor && { cursor }) });
      expect(result).toMatchObject({ nodes: [], url: f.tab.url, coverage: { reason: "embedded_frames" },
        content: { offset: [...joined].length, format }, truncated: !!result.content.nextCursor });
      expect(result).not.toHaveProperty("scopeId");
      expect(result.content.text).not.toMatch(/[\ud800-\udfff]/u);
      expect([...result.content.text].length).toBeLessThanOrEqual(query.maxChars);
      joined += result.content.text;
      cursor = result.content.nextCursor;
    } while (cursor);
    expect(joined).toBe(f.source.text);
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it("adjusts for both serialized and wrapper bytes and advances by the delivered prefix only", async () => {
    const f = fixture();
    f.source.text = "\x01".repeat(9000);
    f.tab.url = "https://fixture.test/" + "号".repeat(4000);
    f.coverage.mockReturnValue(false);
    const first = await f.read({ format: "text" });
    expect(first).not.toHaveProperty("coverage");
    expect(first.content.text.length).toBeLessThan(8192);
    expect(Buffer.byteLength(JSON.stringify(JSON.stringify(first)))).toBeLessThanOrEqual(MODEL_SNAPSHOT_BYTES);
    const next = await f.read({ format: "text", cursor: first.content.nextCursor });
    expect(next.content.offset).toBe(first.content.text.length);
    expect(first.content.text + next.content.text).toBe(f.source.text);
  });
  it.each(["heading", "format", "maxChars", "scope", "tab", "lease", "page", "URL", "identity", "contents", "frames", "replay", "restart"])
  ("invalidates changed %s", async change => {
    const f = fixture(), cursor = (await f.read()).content.nextCursor;
    const next: BrowserContentQuery = { ...query, cursor };
    if (change === "heading") next.heading = "another";
    if (change === "format") next.format = "code";
    if (change === "maxChars") delete next.maxChars;
    if (change === "scope") next.scope = "document";
    if (change === "page") f.tab.pageGeneration++;
    if (change === "URL") f.tab.url += "/new";
    if (change === "identity") f.source.scopeId = "1".repeat(32);
    if (change === "contents") f.source.text += "!";
    if (change === "frames") f.source.embeddedFrames = false;
    if (change === "replay") await f.read(next);
    if (change === "restart") await f.read();
    await expect((change === "lease" ? fixture() : f).read(next, change === "tab" ? "other" : "t"))
      .rejects.toMatchObject({ code: "stale_ref" });
    if (change === "contents") {
      f.source.text = f.source.text.slice(0, -1);
      await expect(f.read(next)).rejects.toMatchObject({ code: "stale_ref" });
    }
  });
  it("cannot race a cursor twice or retain unbounded series", async () => {
    const f = fixture();
    const cursor = (await f.read()).content.nextCursor;
    const a = f.read({ ...query, cursor });
    await expect(f.read({ ...query, cursor })).rejects.toMatchObject({ code: "stale_ref" });
    const next = (await a).content.nextCursor;
    for (let i = 0; i < 8; i++) await f.read({ ...query, heading: String(i) });
    await expect(f.read({ ...query, cursor: next })).rejects.toMatchObject({ code: "stale_ref" });
  });
  it.each(["tab.snapshot", "tab.find"] as const)("retains only refs returned by %s", async kind => {
    const f = fixture();
    const scoped = { ...query, within: "ok" };
    await expect(f.read(scoped)).rejects.toMatchObject({ code: "stale_ref" });
    await f.adapter.execute("t", kind === "tab.snapshot" ? { kind } : { kind, query: { role: "main" } }, {});
    await expect(f.read({ ...query, within: "budget" })).rejects.toMatchObject({ code: "stale_ref" });
    const first = await f.read(scoped);
    expect((await f.read({ ...scoped, cursor: first.content.nextCursor })).content.offset).toBe(256);
    expect(f.provider.readContent).toHaveBeenCalledTimes(2);
    expect(f.provider.snapshot).toHaveBeenCalledTimes(kind === "tab.snapshot" ? 1 : 0);
  });
  it.each(["access", "lease", "paused", "document", "support"])("discards observation after loss of %s", async loss => {
    const f = fixture();
    let denied = false;
    f.provider.readContent.mockImplementationOnce(async () => {
      if (loss === "lease") f.provider.hasGrant.mockReturnValue(false);
      if (loss === "paused") f.provider.controlView.mockReturnValue({ state: "paused", grantee: "", operating: false });
      if (loss === "document") f.tab.pageGeneration++;
      if (loss === "support") f.contentRead.mockReturnValue(false);
      denied = loss === "access";
      return f.source;
    });
    await expect(f.read(query, "t", () => { if (denied) throw Error("revoked"); })).rejects.toThrow();
    expect(f.provider.readContent).toHaveBeenCalledOnce();
    expect(f.provider.action).not.toHaveBeenCalled();
  });
  it.each(["http://127.0.0.1:8080/admin", "http://localhost:3000/", "http://[::1]:4000/"])
  ("keeps loopback examples intact across code pages %#", async address => {
    const f = fixture();
    f.source.text = " ".repeat(241) + "curl " + address + "\n";
    const code = { ...query, format: "code" as const };
    const first = await f.read(code);
    const second = await f.read({ ...code, cursor: first.content.nextCursor });
    expect(first.content.text + second.content.text).toBe(f.source.text);
  });
  it.each(["busy", "deadline_exceeded"])("retries a cursor after %s exactly once", async code => {
    const f = fixture();
    const next = { ...query, cursor: (await f.read()).content.nextCursor };
    f.provider.readContent.mockRejectedValueOnce({ code });
    await expect(f.read(next)).rejects.toMatchObject({ code });
    expect((await f.read(next)).content.offset).toBe(256);
    await expect(f.read(next)).rejects.toMatchObject({ code: "stale_ref" });
  });
  it("does not restore a failed continuation over a newer series", async () => {
    const f = fixture();
    const old = { ...query, cursor: (await f.read()).content.nextCursor };
    let fail!: () => void;
    f.provider.readContent.mockImplementationOnce(() => new Promise((_, reject) => { fail = () => reject({ code: "busy" }); }));
    const pending = f.read(old);
    const cursor = (await f.read()).content.nextCursor;
    fail();
    await expect(pending).rejects.toMatchObject({ code: "busy" });
    await expect(f.read(old)).rejects.toMatchObject({ code: "stale_ref" });
    expect((await f.read({ ...query, cursor })).content.offset).toBe(256);
  });
  it.each(["/__cutex/auth?ticket=x",
    "x.svc.localhost:3000", "%252f%255f%255fcutex%252fauth", "cutex_ticket=q"])("denies a private endpoint before paging %#", async address => {
    const f = fixture();
    f.source.text = "x".repeat(250) + " " + address;
    await expect(f.read()).rejects.toMatchObject({ code: "permission_denied" });
  });
});
describe("strict result pairing", () => {
  const page = { format: "text", text: "ok", offset: 0 };
  const cmd = (content?: BrowserContentQuery) => ({ operation: { kind: "tab.snapshot", content } }) as RelayCommand;
  it.each([
    [undefined, { ...snapshot, content: page }], [query, snapshot],
    [query, { ...snapshot, content: { ...page, format: "json" } }],
    [query, { ...snapshot, content: { ...page, text: "x".repeat(257) } }],
    [query, { ...snapshot, content: { ...page, offset: 50 } }],
    [{ ...query, cursor: "a" }, { ...snapshot, content: page }],
    [{ ...query, cursor: "a" }, { ...snapshot, content: { ...page, offset: 1, text: "" } }],
    [{ ...query, cursor: "a" }, { ...snapshot, truncated: true, content: { ...page, offset: 1, nextCursor: "a" } }],
  ] as const)("refuses mismatched content %#", (content, value) => {
    expect(() => validateRelayResult(value as BrowserOperationResult, cmd(content))).toThrow("invalid_result");
  });
});
