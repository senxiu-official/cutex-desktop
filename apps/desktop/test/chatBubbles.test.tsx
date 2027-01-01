// @vitest-environment jsdom
// 聊天气泡 (owner 2026-12-07; contract 1.36 §33; format Waveline BUBBLE-PLAN.md `cutex-bubble` v1; host chat-bubbles-v1):
// - the shell (components/SkinnedBubble): without a `timeline.bubbleSkin` item, or when it returns null, the bubble is
//   the plain element it was; with a skin, the same element (and its data-* / handlers / content) gains the body layer
//   under the text, the overlay above it, then the failure ring above both; layers take no pointer events; the overlay
//   plays only on hover when asked and never under reduced motion; the box is the skin's;
// - the skin (cutex-client/bubble): the pack's padding replaces the bubble's, `safe` is not
//   added (the owner's ruling: the figure may cover text), the other side mirrors (layers flipped, padding swapped),
//   a narrow column cuts outsets past 12 px, the overlay starts on its cover frame, an unreadable text colour gives way;
// - the pack check before anything is drawn or uploaded, and main's import (dialog → check → raw upload).
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { deflateSync } from "node:zlib";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: {}, apiFor: () => ({}), onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
const electron = vi.hoisted(() => ({ picked: { canceled: false, filePaths: [] as string[] } }));
vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: () => null }, dialog: { showOpenDialog: async () => electron.picked } }));
vi.mock("../src/main/appWindows", () => ({ appWindows: () => [] }));
// The module store's host calls (only the change-event test answers them).
const hostCalls = vi.hoisted(() => ({ log: [] as string[], bytes: null as null | ((sha: string) => Promise<unknown>), library: null as null | (() => Promise<unknown>), pickFiles: null as null | (() => Promise<unknown>), importFile: null as null | ((token: string) => Promise<unknown>), colors: null as null | ((sha: string) => Promise<unknown>), setColors: null as null | ((sha: string, patch: unknown) => Promise<unknown>) }));
vi.mock("../src/renderer/src/lib/hostLists", async (orig) => ({
  ...(await orig<object>()),
  hostApi: (hostId: string) => ({
    chatBubbles: async () => (hostCalls.log.push(`${hostId} library`), hostCalls.library ? hostCalls.library() : { ok: true, value: [] }),
    userAppearance: async (u: "me" | { userId: string }) => (hostCalls.log.push(`${hostId} user ${u === "me" ? "me" : u.userId}`), { ok: true, value: { id: u === "me" ? "owner" : u.userId, chatBubble: null, chatBubbleEnabled: true } }),
    users: async () => ({ users: [] }),
    paGet: async (id: string) => (hostCalls.log.push(`${hostId} pa ${id}`), null),
    chatBubbleBytes: (sha: string) => hostCalls.bytes!(sha),
    pickChatBubbleFiles: () => hostCalls.pickFiles!(),
    importChatBubbleFile: (token: string) => (hostCalls.log.push(`${hostId} import ${token}`), hostCalls.importFile!(token)),
    bubbleColors: (sha: string) => (hostCalls.log.push(`${hostId} colors ${sha.slice(0, 4)}`), hostCalls.colors!(sha)),
    setBubbleColors: (sha: string, patch: unknown) => (hostCalls.log.push(`${hostId} setColors ${sha.slice(0, 4)} ${JSON.stringify(patch)}`), hostCalls.setColors!(sha, patch)),
  }),
}));
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const scratch = mkdtempSync(join(tmpdir(), "cutex-bubble-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
/** The file the owner "picks" in main's dialog. */
function pick(bytes: Uint8Array): void {
  const file = join(scratch, "x.cutexbubble");
  writeFileSync(file, bytes);
  electron.picked = { canceled: false, filePaths: [file] };
}

const { startAppModules } = await import("../src/renderer/src/modules/app");
const { defineModule } = await import("../src/renderer/src/modules/slots");
const { SkinnedBubble, NARROW_BUBBLE_COLUMN } = await import("../src/renderer/src/components/SkinnedBubble");
const fmt = await import("@cutex-desktop/cutex-client/bubble");
const shared = await import("../src/shared/chatBubbles");
const { storedZip } = await import("../src/renderer/src/modules/chat-bubbles/mock");
const { chatBubblesApi } = await import("../src/main/chatBubblesApi");
import type { BubbleSkinTarget, BubbleSkinView } from "../src/renderer/src/modules/slots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── fixtures: a real (tiny) PNG, packs with the prototype manifests' geometry ──
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
  return out;
}
function png(w: number, h: number, extra: Uint8Array[] = []): Uint8Array {
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
  const raw = new Uint8Array(h * (1 + w * 4));
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), ...extra, chunk("IDAT", new Uint8Array(deflateSync(raw))), chunk("IEND", new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const part of parts) { out.set(part, p); p += part.length; }
  return out;
}
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const PIXEL = { format: "cutex-bubble", formatVersion: 1, id: "example.animated", name: "像素", version: "1.0.0", private: true, density: 2, side: "right", mirror: "flip",
  light: { body: { image: "body.png", nine: { top: 56, right: 62, bottom: 54, left: 64 } }, padding: { top: 17, right: 22, bottom: 17, left: 22 }, text: { color: "#000000", link: "#000000" }, surface: "#FFFFFF", safe: { top: 0, right: 0, bottom: 14, left: 0 },
    outset: { top: 0, right: 30, bottom: 6, left: 0 }, anim: { frames: { dir: "frames", count: 3 }, frameMs: 100, loops: 0, cover: 2 } } };
const CAT = { format: "cutex-bubble", formatVersion: 1, id: "example.static", name: "猫", version: "1.0.0", private: true, density: 2, side: "right", mirror: "flip",
  light: { body: { image: "body.png", nine: { top: 36, right: 60, bottom: 74, left: 66 } }, padding: { top: 17, right: 22, bottom: 17, left: 22 }, text: { color: "#493737", link: "#493737" }, surface: "#FFFFFF80" } };
function zip(manifest: unknown, files: Record<string, Uint8Array> = {}): Uint8Array {
  return storedZip(new Map<string, Uint8Array>([["bubble.json", enc(manifest)], ["body.png", png(128, 112)], ...Object.entries(files)]));
}
const frames = (n: number, w = 128, h = 112) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`frames/${String(i + 1).padStart(4, "0")}.png`, png(w, h)]));
const code = async (bytes: Uint8Array) => fmt.openBubbleZip(bytes).then(() => "ok", (e) => fmt.bubbleErrorCode(e));

describe("pack check (cutex-client/bubble)", () => {
  it("opens the prototype manifests: sizes, frames in order, the sha256 of the file", async () => {
    const bytes = zip(PIXEL, frames(3));
    const opened = await fmt.openBubbleZip(bytes);
    expect(opened.pack.manifest.light.size).toEqual([128, 112]);
    expect(opened.pack.manifest.light.anim?.frames).toEqual(["frames/0001.png", "frames/0002.png", "frames/0003.png"]);
    expect(opened.pack.manifest.dark).toBe(opened.pack.manifest.light);
    expect(opened.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(opened.sha256).toBe(await fmt.bubbleSha256(bytes));
    expect(await code(zip(CAT))).toBe("ok");
  });
  it("refuses what the desktop must not draw (codes stay as given)", async () => {
    expect(await code(zip({ ...CAT, formatVersion: 2 }))).toBe("format_too_new");
    expect(await code(zip({ ...CAT, format: "cutex-theme" }))).toBe("bad_format");
    expect(await code(zip({ ...CAT, light: { ...CAT.light, body: { image: "gone.png", nine: CAT.light.body.nine } } }))).toBe("missing_file");
    expect(await code(zip({ ...CAT, light: { ...CAT.light, body: { image: "../x.png", nine: CAT.light.body.nine } } }))).toBe("bad_path");
    expect(await code(zip(CAT, { "body.png": new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>") }))).toMatch(/refused_type|unknown_type/);
    expect(await code(zip(CAT, { "body.png": png(128, 112, [chunk("acTL", new Uint8Array(8))]) }))).toBe("animated_png");
    expect(await code(zip(CAT, { "body.png": png(2048, 112) }))).toBe("too_big");
    expect(await code(zip({ ...CAT, light: { ...CAT.light, body: { image: "body.png", nine: { top: 60, right: 64, bottom: 60, left: 64 } } } }))).toBe("nine_too_big");
    expect(await code(zip(PIXEL, { ...frames(2), "frames/0003.png": png(64, 56) }))).toBe("frame_size_mismatch");
    expect(await code(new Uint8Array([1, 2, 3]))).toBe("bad_zip");
  });
});

describe("skin styles (P1 semantics)", () => {
  const url = (p: string) => `blob:${p}`;
  const opts = { mode: "light" as const, url, pageBg: "#ffffff", fallbackText: "#111111" };
  it("the pack's padding replaces the bubble's; safe is not added; outset becomes margin and layer inset; the overlay starts on its cover frame", async () => {
    const { pack } = await fmt.openBubbleZip(zip(PIXEL, frames(3)));
    const s = fmt.bubbleSkin(pack, "k", { ...opts, side: "right" });
    expect(s.box.padding).toBe("17px 22px 17px 22px");
    expect(s.box.margin).toBe("0px 30px 6px 0px");
    expect(s.box.minWidth).toBe("64px");
    expect(s.box.minHeight).toBe("56px");
    expect(s.body).toMatchObject({ zIndex: -1, pointerEvents: "none", inset: "0px -30px -6px 0px" });
    expect(String(s.body!.borderImage)).toContain("56 62 54 64 fill stretch");
    expect(s.body!.borderWidth).toBe("28px 31px 27px 32px");
    expect(s.over).toMatchObject({ zIndex: 1, pointerEvents: "none" });
    expect(String(s.over!.borderImage)).toContain("blob:frames/0002.png");
    expect(s.mirror).toBe(false);
  });
  it("the other side mirrors: layers flipped, padding / outset swapped, text not flipped", async () => {
    const { pack } = await fmt.openBubbleZip(zip({ ...PIXEL, light: { ...PIXEL.light, padding: { top: 10, right: 30, bottom: 10, left: 12 } } }, frames(3)));
    const s = fmt.bubbleSkin(pack, "k", { ...opts, side: "left" });
    expect(s.mirror).toBe(true);
    expect(s.body!.transform).toBe("scaleX(-1)");
    expect(s.box.padding).toBe("10px 12px 10px 30px");
    expect(s.box.margin).toBe("0px 0px 6px 30px");
    expect(s.box.transform).toBeUndefined();
  });
  it("a narrow column cuts outsets past 12 px", async () => {
    const { pack } = await fmt.openBubbleZip(zip(PIXEL, frames(3)));
    expect(fmt.bubbleSkin(pack, "k", { ...opts, side: "right", narrow: true }).box.margin).toBe("0px 12px 6px 0px");
  });
  it("text the pack's body cannot carry gives way to the theme's (a half-transparent body on a dark page)", async () => {
    const { pack } = await fmt.openBubbleZip(zip(CAT));
    expect(fmt.bubbleSkin(pack, "k", { ...opts, side: "right" })).toMatchObject({ textOk: true, box: { color: "#493737" } });
    const dark = fmt.bubbleSkin(pack, "k", { ...opts, mode: "dark", side: "right", pageBg: "#161616", fallbackText: "#ececec" });
    expect(dark).toMatchObject({ textOk: false, box: { color: "#ececec", "--bubble-link": "#ececec" } });
  });
});

describe("host replies (chat-bubbles-v1)", () => {
  it("reads library entries and appearance defensively", () => {
    const sha = "a".repeat(64);
    expect(shared.readBubbleEntry({ id: "x", sha256: sha, name: { "zh-CN": "甲" }, version: "1.0.0", private: true, animated: true, bytes: 9, addedAt: "t", usedBy: [{ kind: "personalAssistant", id: "pa1" }, { kind: "other", id: "z" }] }))
      .toMatchObject({ id: "x", usedBy: [{ kind: "personalAssistant", id: "pa1" }] });
    // The manifest's `private` has no effect (owner 2026-12-07): not carried.
    expect(shared.readBubbleEntry({ id: "x", sha256: sha, private: true })).not.toHaveProperty("private");
    expect(shared.readBubbleEntry({ id: "x", sha256: "nope" })).toBeNull();
    expect(shared.readUserAppearance({ user: { id: "owner", chatBubble: { id: "x", sha256: sha }, chatBubbleEnabled: false } })).toEqual({ id: "owner", chatBubble: { id: "x", sha256: sha }, chatBubbleEnabled: false });
    expect(shared.readUserAppearance({ user: { id: "mia", chatBubble: null } })).toEqual({ id: "mia", chatBubble: null, chatBubbleEnabled: true });
  });
});

describe("cutex/chatBubbles/changed (a second device follows without polling)", () => {
  it("re-reads the library and the named selection on a host already read; other hosts and unknown payloads", async () => {
    const { onBubblesChanged, useBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
    const flush = () => new Promise((r) => setTimeout(r, 0));
    useBubbles.setState({ hosts: { local: { library: [], libraryError: null, me: { id: "owner", chatBubble: null, chatBubbleEnabled: true }, meError: null, users: { "u-mia": { id: "u-mia", chatBubble: null, chatBubbleEnabled: true } } } }, packs: {} });
    usePa.setState({ byHost: { local: { assistants: [] } } } as never);
    const run = async (hostId: string, params: unknown) => { hostCalls.log.length = 0; onBubblesChanged(hostId, params); await flush(); return [...hostCalls.log].sort(); };
    expect(await run("local", { area: "library" })).toEqual(["local library"]);
    expect(await run("local", { area: "user", userId: "owner" })).toEqual(["local library", "local user me"]);
    expect(await run("local", { area: "user", userId: "u-mia" })).toEqual(["local library", "local user u-mia"]);
    expect(await run("local", { area: "user", userId: "u-never-drawn" })).toEqual(["local library"]);
    expect(await run("local", { area: "personalAssistant", assistantId: "pa1" })).toEqual(["local library", "local pa pa1"]);
    expect(await run("local", { area: "later" })).toEqual(["local library", "local user me", "local user u-mia"]);
    expect(await run("elsewhere", { area: "library" })).toEqual([]);
    expect(shared.readBubbleChange({ area: "user" })).toBeNull();
  });
});

describe("main's import: dialog → check → raw upload", () => {
  function client() {
    const calls: { url: string; init: RequestInit }[] = [];
    return {
      calls,
      url: (p: string) => `http://host${p}`,
      headers: (x: Record<string, string> = {}) => ({ Authorization: "Bearer t", ...x }),
      request: vi.fn(),
      fetchRaw: vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: "example.static", version: "1.0.0", sha256: url.split("/").pop() }), { status: 201 });
      }),
    };
  }
  it("a quota refusal comes back with the host's limit / usage", async () => {
    pick(zip(CAT));
    const c = client();
    c.fetchRaw.mockImplementationOnce(async () => new Response(JSON.stringify({ error: { code: "bubble_uploader_quota_exceeded", message: "Conflict", retryable: false, details: { limit: { packs: 50, bytes: 209715200 }, usage: { packs: 50, bytes: 1000 } } } }), { status: 409 }));
    expect(await chatBubblesApi(c as never).importChatBubble()).toMatchObject({ ok: false, code: "bubble_uploader_quota_exceeded", quota: { limit: { packs: 50, bytes: 209715200 }, usage: { packs: 50, bytes: 1000 } } });
  });
  it("cancelled: nothing read, nothing sent", async () => {
    electron.picked = { canceled: true, filePaths: [] };
    const c = client();
    expect(await chatBubblesApi(c as never).importChatBubble()).toMatchObject({ ok: false, code: "cancelled" });
    expect(c.calls).toEqual([]);
  });
  it("a pack that fails the check is never uploaded (its code comes back)", async () => {
    pick(zip({ ...CAT, formatVersion: 9 }));
    const c = client();
    expect(await chatBubblesApi(c as never).importChatBubble()).toMatchObject({ ok: false, code: "format_too_new" });
    expect(c.calls).toEqual([]);
  });
  it("a good pack goes up as raw zip bytes to its own digest", async () => {
    const bytes = zip(CAT);
    pick(bytes);
    const sha = await fmt.bubbleSha256(bytes);
    const c = client();
    const r = await chatBubblesApi(c as never).importChatBubble();
    expect(r).toEqual({ ok: true, value: { id: "example.static", version: "1.0.0", sha256: sha } });
    expect(c.calls[0]!.url).toBe(`http://host/v2/appearance/bubbles/${sha}`);
    expect(c.calls[0]!.init).toMatchObject({ method: "POST", headers: { "Content-Type": "application/zip" } });
    expect(c.calls[0]!.init.body).toBeInstanceOf(Uint8Array);
  });
});

// Owner 2026-12-09: 16 private packs at once (气泡库 › 从文件导入… with several files).
describe("batch import: several files, one at a time, every file reported", () => {
  function host(existing: Set<string>) {
    const calls: { url: string; method: string }[] = [];
    return {
      calls,
      url: (p: string) => `http://host${p}`,
      headers: (x: Record<string, string> = {}) => ({ Authorization: "Bearer t", ...x }),
      request: vi.fn(),
      fetchRaw: vi.fn(async (url: string, init: RequestInit) => {
        const sha = url.split("/").pop()!;
        calls.push({ url, method: String(init.method) });
        if (init.method === "HEAD") return new Response(null, { status: existing.has(sha) ? 200 : 404 });
        return new Response(JSON.stringify({ id: "example.static", version: "1.0.0", sha256: sha }), { status: 201 });
      }),
    };
  }
  it("main: a multi-select pick gives tokens and names (never paths); each file is checked, skipped when present, else uploaded", async () => {
    const files = { "new.cutexbubble": zip(CAT), "same.cutexbubble": zip({ ...CAT, id: "example.other" }), "broken.cutexbubble": zip({ ...CAT, formatVersion: 9 }) };
    const paths = Object.entries(files).map(([name, bytes]) => { const p = join(scratch, name); writeFileSync(p, bytes); return p; });
    electron.picked = { canceled: false, filePaths: [...paths, join(scratch, "gone.cutexbubble")] };
    const present = await fmt.bubbleSha256(files["same.cutexbubble"]);
    const c = host(new Set([present]));
    const api = chatBubblesApi(c as never);
    const picked = await api.pickChatBubbleFiles();
    if (!picked.ok) throw new Error(picked.code);
    expect(picked.value.map((f) => f.name)).toEqual(["new.cutexbubble", "same.cutexbubble", "broken.cutexbubble", "gone.cutexbubble"]);
    expect(JSON.stringify(picked.value)).not.toContain(scratch);
    const results = [];
    for (const f of picked.value) results.push(await chatBubblesApi(c as never).importChatBubbleFile(f.token));
    expect(results.map((r) => (r.outcome === "refused" ? r.code : r.outcome))).toEqual(["imported", "present", "format_too_new", "ENOENT"]);
    // The present pack was only asked about; the broken one never left this computer.
    expect(c.calls.filter((x) => x.method === "POST").length).toBe(1);
    expect(c.calls.filter((x) => x.url.endsWith(present)).map((x) => x.method)).toEqual(["HEAD"]);
    // A token works once.
    expect(await api.importChatBubbleFile(picked.value[0]!.token)).toMatchObject({ outcome: "refused", code: "bad_request" });
    electron.picked = { canceled: true, filePaths: [] };
    expect(await api.pickChatBubbleFiles()).toMatchObject({ ok: false, code: "cancelled" });
  });
  it("the store: a refused file does not stop the rest; the summary counts each kind and says where a selection followed", async () => {
    const { importPacks, useBubbles, resetBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    const { BatchImport } = await import("../src/renderer/src/modules/chat-bubbles/Cards");
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    resetBubbles();
    const sha = (n: number) => String(n).repeat(64);
    hostCalls.log = [];
    hostCalls.pickFiles = async () => ({ ok: true, value: ["a", "b", "c", "d"].map((x) => ({ token: `t-${x}`, name: `${x}.cutexbubble` })) });
    const answers: Record<string, unknown> = {
      "t-a": { outcome: "imported", value: { id: "pack.a", version: "1.0.0", sha256: sha(1) } },
      "t-b": { outcome: "refused", code: "bubble_version_conflict", message: "Conflict" },
      "t-c": { outcome: "present", value: { sha256: sha(2) } },
      "t-d": { outcome: "imported", value: { id: "pack.d", version: "2.0.0", sha256: sha(3) } },
    };
    hostCalls.importFile = async (token) => answers[token];
    const entry = (n: number, id: string, usedBy: unknown[] = []) => ({ id, sha256: sha(n), name: id, version: "1", animated: false, bytes: 1024, addedAt: "", usedBy, uploadedBy: "owner" });
    // pack.d 2.0.0: the host moved the owner's selection of 1.x to it.
    hostCalls.library = async () => ({ ok: true, value: [entry(1, "pack.a"), entry(2, "pack.c"), entry(3, "pack.d", [{ kind: "user", id: "owner" }])] });
    expect(await importPacks("local")).toBe(true);
    expect(hostCalls.log.filter((l) => l.includes("import"))).toEqual(["local import t-a", "local import t-b", "local import t-c", "local import t-d"]);
    const batch = useBubbles.getState().hosts.local!.batch!;
    expect(batch).toMatchObject({ total: 4, finished: true });
    expect(batch.items.map((i) => [i.name, i.outcome, i.followed ?? false])).toEqual([["a.cutexbubble", "imported", false], ["b.cutexbubble", "refused", false], ["c.cutexbubble", "present", false], ["d.cutexbubble", "imported", true]]);
    // Nothing here set a selection.
    expect(hostCalls.log.some((l) => l.includes("user"))).toBe(false);
    await act(async () => root.render(h(I18nProvider, null, h(BatchImport, { hostId: "local" }))));
    const text = el.querySelector("[data-bubble-batch=done]")?.textContent ?? "";
    expect(text).toContain("2 imported, 1 already on this host, 1 not imported");
    expect(text).toContain("b.cutexbubble");
    expect(text).toContain("bubble_version_conflict");
    expect(el.querySelectorAll("[data-bubble-batch-item]")).toHaveLength(4);
    expect(el.querySelector("[data-bubble-batch-item=imported]:last-of-type")?.textContent).toContain("Selections of the earlier version now use this one.");
    hostCalls.pickFiles = async () => ({ ok: false, code: "cancelled", message: "" });
    expect(await importPacks("local")).toBe(false);
    hostCalls.library = null;
  });
});

// ── the shell ──
const TARGET: Omit<BubbleSkinTarget, "narrow"> = { hostId: "local", sessionId: "s1", role: "owner", userId: null, assistantId: null };
const SKIN: BubbleSkinView = {
  key: "k:light:right",
  box: { position: "relative", isolation: "isolate", padding: "17px 22px", minHeight: "56px", color: "#000000" },
  body: { position: "absolute", inset: "0px", zIndex: -1, pointerEvents: "none", borderImage: 'url("blob:body") 56 62 54 64 fill stretch' },
  over: { position: "absolute", inset: "0px", zIndex: 1, pointerEvents: "none", borderImage: 'url("blob:f2") 56 62 54 64 fill stretch' },
  frames: ["blob:f1", "blob:f2", "blob:f3"],
  anim: { frameMs: 100, loops: 0, cover: 2, count: 3 },
  outlineRadius: 10,
  playOnHover: false,
};
const fx = { skin: SKIN as BubbleSkinView | null, seen: [] as BubbleSkinTarget[] };
startAppModules([defineModule({ id: "bubble-probe", titleKey: "chat-bubbles.title", contributes: { "timeline.bubbleSkin": [{ id: "bubble-probe.skin", useSkin: (t) => (fx.seen.push(t), fx.skin) }] } })]);

let root: Root, el: HTMLDivElement;
beforeEach(() => {
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  fx.skin = SKIN;
  fx.seen = [];
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.useRealTimers();
});
const draw = (props: Partial<Parameters<typeof SkinnedBubble>[0]> = {}) =>
  act(() => root.render(h(SkinnedBubble, { target: TARGET, className: "plain px-4", skinnedClassName: "skinned", "data-send-bubble": "", onContextMenu: () => {}, ...props } as never, h("span", { "data-content": "" }, "你好"))));
const bubble = () => el.querySelector<HTMLElement>("[data-send-bubble]")!;
const layers = () => [...bubble().children].map((c) => (c as HTMLElement).dataset.skinLayer ?? ((c as HTMLElement).dataset.content !== undefined ? "content" : "?"));

describe("SkinnedBubble (timeline.bubbleSkin host)", () => {
  it("skinned: the same element with body under the content, overlay above, failure ring on top; layers take no pointer events", () => {
    draw({ failed: true });
    expect(layers()).toEqual(["body", "content", "over", "failed"]);
    expect(bubble().className).toBe("skinned");
    expect(bubble().style.padding).toBe("17px 22px");
    expect(bubble().dataset.bubbleSkin).toBe("k:light:right");
    for (const name of ["body", "over", "failed"]) {
      const l = bubble().querySelector<HTMLElement>(`[data-skin-layer="${name}"]`)!;
      expect(l.getAttribute("aria-hidden")).toBe("true");
      expect(l.style.pointerEvents || (l.className.includes("pointer-events-none") ? "none" : "")).toBe("none");
    }
    expect(bubble().querySelector<HTMLElement>('[data-skin-layer="failed"]')!.style.borderRadius).toBe("10px");
    expect(fx.seen.at(-1)).toEqual({ ...TARGET, narrow: false });
  });
  it("not failed: no ring; a static pack: no overlay", () => {
    fx.skin = { ...SKIN, over: null, frames: [], anim: null };
    draw();
    expect(layers()).toEqual(["body", "content"]);
  });
  it("the item returns null (default bubble, unsupported host): the plain element and classes", () => {
    fx.skin = null;
    draw();
    expect(layers()).toEqual(["content"]);
    expect(bubble().className).toBe("plain px-4");
    expect(bubble().getAttribute("style")).toBeNull();
  });
  it("no target (never skinned): plain, and the item is not asked", () => {
    draw({ target: null });
    expect(bubble().className).toBe("plain px-4");
    expect(fx.seen).toEqual([]);
  });
  it("the overlay stays on its cover frame unless hover play is on; then it plays while hovered and returns to the cover", () => {
    vi.useFakeTimers();
    draw();
    const over = () => bubble().querySelector<HTMLElement>('[data-skin-layer="over"]')!;
    act(() => bubble().dispatchEvent(new Event("pointerover", { bubbles: true })));
    act(() => vi.advanceTimersByTime(350));
    expect(over().style.borderImageSource).toBe("");
    fx.skin = { ...SKIN, playOnHover: true };
    draw();
    act(() => { bubble().dispatchEvent(new Event("pointerover", { bubbles: true })); });
    act(() => vi.advanceTimersByTime(100));
    expect(over().style.borderImageSource).toMatch(/blob:f\d/);
    act(() => { bubble().dispatchEvent(new Event("pointerout", { bubbles: true })); });
    expect(over().style.borderImageSource).toBe('url("blob:f2")');
  });
  it("reduced motion: never plays", () => {
    vi.useFakeTimers();
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} })) as never;
    try {
      fx.skin = { ...SKIN, playOnHover: true };
      draw();
      act(() => { bubble().dispatchEvent(new Event("pointerover", { bubbles: true })); });
      act(() => vi.advanceTimersByTime(300));
      expect(bubble().querySelector<HTMLElement>('[data-skin-layer="over"]')!.style.borderImageSource).toBe("");
    } finally {
      window.matchMedia = mm;
    }
  });
  it("narrow is the bubble's column under 360 px", () => {
    expect(NARROW_BUBBLE_COLUMN).toBe(360);
  });
});

describe("whose bubble (module chat-bubbles skin.ts)", () => {
  it("owner: this connection's own pack unless the owner's switch is off; another user: theirs; assistant: its record; unsupported host: none", async () => {
    const { useTargetRef } = await import("../src/renderer/src/modules/chat-bubbles/skin");
    const { useBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    const { usePa } = await import("../src/renderer/src/lib/personalAssistantStore");
    const A = { id: "mine", sha256: "a".repeat(64) }, B = { id: "mia", sha256: "b".repeat(64) }, C = { id: "pa", sha256: "c".repeat(64) };
    useBubbles.setState({ hosts: { local: { library: [], libraryError: null, me: { id: "owner", chatBubble: A, chatBubbleEnabled: true }, meError: null, users: { "u-mia": { id: "u-mia", chatBubble: B, chatBubbleEnabled: true } } } }, packs: {} });
    usePa.setState({ byHost: { local: { assistants: [{ id: "pa1", sessionId: "kai", config: { name: "生活助理", chatBubble: C } }] } } } as never);
    const out: unknown[] = [];
    const Probe = ({ t, supported = true }: { t: Omit<BubbleSkinTarget, "narrow">; supported?: boolean }) => (out.push(useTargetRef(t, supported)), null);
    const run = (t: Omit<BubbleSkinTarget, "narrow">, supported = true) => { act(() => root.render(h(Probe, { t, supported }))); return out.at(-1); };
    expect(run(TARGET)).toEqual(A);
    expect(run({ ...TARGET, userId: "u-mia" })).toEqual(B);
    expect(run({ ...TARGET, role: "assistant", assistantId: "pa1" })).toEqual(C);
    expect(run(TARGET, false)).toBeNull();
    useBubbles.setState((s) => ({ hosts: { local: { ...s.hosts.local!, me: { id: "owner", chatBubble: A, chatBubbleEnabled: false } } } }));
    expect(run(TARGET)).toBeNull();
  });
});

describe("step 3: newer versions, paging, storage limits", () => {
  const OLD = "a".repeat(64), NEW = "b".repeat(64);
  it("library entries carry newerVersion only when well-formed and another pack", () => {
    const base = { id: "example.versioned", sha256: OLD, name: "x", version: "1.0.0", animated: false, bytes: 1, addedAt: "t", usedBy: [] };
    expect(shared.readBubbleEntry({ ...base, newerVersion: { version: "1.1.0", sha256: NEW } })?.newerVersion).toEqual({ version: "1.1.0", sha256: NEW });
    expect(shared.readBubbleEntry({ ...base, newerVersion: { version: "1.1.0", sha256: "nope" } })).not.toHaveProperty("newerVersion");
  });

  it("main follows nextCursor through every page (cutex-client listBubbles), and stops on a repeated cursor", async () => {
    const entry = (c: string) => ({ id: `p.${c}`, sha256: c.repeat(64), name: c, version: "1.0.0", animated: false, bytes: 1, addedAt: "t", usedBy: [] });
    const pages: Record<string, unknown> = {
      "/v2/appearance/bubbles": { bubbles: [entry("a")], nextCursor: "c1" },
      "/v2/appearance/bubbles?after=c1": { bubbles: [entry("b")], nextCursor: "c 2" },
      "/v2/appearance/bubbles?after=c%202": { bubbles: [entry("c")], nextCursor: null },
    };
    const paths: string[] = [];
    const c = { request: vi.fn(async (_m: string, p: string) => (paths.push(p), pages[p])), url: (p: string) => p, headers: () => ({}), fetchRaw: vi.fn() };
    const r = await chatBubblesApi(c as never).chatBubbles();
    expect(r.ok && r.value.map((e) => e.id)).toEqual(["p.a", "p.b", "p.c"]);
    expect(paths).toEqual(Object.keys(pages));
    const loop = { ...c, request: vi.fn(async () => ({ bubbles: [entry("a")], nextCursor: "same" })) };
    const r2 = await chatBubblesApi(loop as never).chatBubbles();
    expect(r2.ok && r2.value.map((e) => e.id)).toEqual(["p.a"]);
    expect(loop.request).toHaveBeenCalledTimes(2);
  });

  it("storage refusals: what was exceeded and the host's own limit / usage (error.details), the code inline", async () => {
    const { bubbleProblem } = await import("../src/renderer/src/modules/chat-bubbles/Cards");
    const t = ((k: string, p?: Record<string, unknown>) => `${k} ${JSON.stringify(p ?? {})}`) as never;
    const MiB = 1024 * 1024;
    const mine = shared.readBubbleQuota({ limit: { packs: 50, bytes: 200 * MiB }, usage: { packs: 50, bytes: 3 * MiB } })!;
    const host = shared.readBubbleQuota({ limit: { packs: null, bytes: 1024 * MiB }, usage: { packs: 130, bytes: 1000 * MiB } })!;
    expect(host.limit.packs).toBeNull();
    expect(shared.readBubbleQuota({ limit: { bytes: 1 } })).toBeNull();
    expect(bubbleProblem(t, "bubble_uploader_quota_exceeded", mine)).toBe(`chat-bubbles.err.uploaderQuota ${JSON.stringify({ packs: 50, size: "200.0 MiB", count: 50, used: "3.0 MiB", code: "bubble_uploader_quota_exceeded" })}`);
    expect(bubbleProblem(t, "bubble_host_quota_exceeded", host)).toContain(`"size":"1024.0 MiB","used":"1000.0 MiB","code":"bubble_host_quota_exceeded"`);
    // An older host without figures: the plain sentence, still with its code.
    expect(bubbleProblem(t, "bubble_uploader_quota_exceeded")).toBe(`chat-bubbles.err.uploaderQuotaPlain {"code":"bubble_uploader_quota_exceeded"}`);
    expect(bubbleProblem(t, "bubble_disk_full")).toContain(`"code":"bubble_disk_full"`);
    expect(bubbleProblem(t, "bubble_storage_conflict")).toContain("chat-bubbles.err.storage");
    expect(bubbleProblem(t, "bubble_library_busy")).toContain(`chat-bubbles.err.busy {"code":"bubble_library_busy"}`);
  });

  it("有新版本 under a selection: 更新 switches it to the newer pack (owner card, a user's own, an assistant's card)", async () => {
    const { BubbleChoice } = await import("../src/renderer/src/modules/chat-bubbles/Picker");
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    const show = (props: Record<string, unknown>) => act(() => root.render(h(I18nProvider, null, h(BubbleChoice as never, { hostId: "local", side: "left", onPick: () => {}, ...props }))));
    const { useBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    const e = (sha: string, version: string, newer?: { version: string; sha256: string }) => ({ id: "example.versioned", sha256: sha, name: "猫", version, animated: false, bytes: 1, addedAt: "", usedBy: [], private: false, ...(newer && { newerVersion: newer }) });
    useBubbles.setState({ hosts: { local: { library: [e(OLD, "1.0.0", { version: "1.1.0", sha256: NEW }), e(NEW, "1.1.0")], libraryError: null, me: null, meError: null, users: {} } }, packs: { [OLD]: { state: "loading" }, [NEW]: { state: "loading" } } });
    const picks: unknown[] = [];
    show({ value: { id: "example.versioned", sha256: OLD }, onPick: (r: unknown) => picks.push(r) });
    const row = el.querySelector(`[data-bubble-newer="${NEW}"]`);
    expect(row?.textContent).toContain("1.1.0");
    act(() => (row!.querySelector("button") as HTMLButtonElement).click());
    expect(picks).toEqual([{ id: "example.versioned", sha256: NEW }]);
    show({ value: { id: "example.versioned", sha256: NEW } });
    expect(el.querySelector("[data-bubble-newer]")).toBeNull();
    show({ value: { id: "example.versioned", sha256: OLD }, disabled: true });
    expect(el.querySelector("[data-bubble-newer]")).toBeNull();
  });

  it("the choice is one row whatever the library holds; 更换… opens the picker, whose search filters by name or id and a pick closes it", async () => {
    const { BubbleChoice } = await import("../src/renderer/src/modules/chat-bubbles/Picker");
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    const { useBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    const sha = (n: number) => n.toString(16).padStart(64, "0");
    const library = Array.from({ length: 30 }, (_, n) => ({ id: `pack.n${n}`, sha256: sha(n + 1), name: n === 7 ? { "zh-CN": "暹罗猫", en: "Siamese" } : `Pack ${n}`, version: "1.0.0", animated: false, bytes: 1, addedAt: "", usedBy: [], private: false }));
    useBubbles.setState({ hosts: { local: { library, libraryError: null, me: null, meError: null, users: {} } }, packs: {} });
    const picks: unknown[] = [];
    await act(async () => root.render(h(I18nProvider, null, h(BubbleChoice, { hostId: "local", side: "left", hostNote: "on host EVA", value: { id: "pack.n3", sha256: sha(4) }, onPick: (r) => picks.push(r) }))));
    // No tiles on the page itself: one preview of the current choice.
    expect(document.querySelector("[data-bubble-picker]")).toBeNull();
    expect(el.querySelector(`[data-bubble-choice="${sha(4)}"]`)?.textContent).toContain("Pack 3");
    act(() => (el.querySelector("[data-bubble-choice] button") as HTMLButtonElement).click());
    const grid = () => document.querySelector("[data-bubble-picker]")!;
    expect(grid().querySelectorAll("[role=radio]")).toHaveLength(31);
    // An assistant's picker says which host's library it lists.
    expect(document.querySelector("[data-bubble-picker-host]")?.textContent).toBe("on host EVA");
    expect(grid().querySelector("[aria-checked=true]")?.textContent).toContain("Pack 3");
    const search = document.querySelector("[data-bubble-picker-dialog] input") as HTMLInputElement;
    const type = (v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, v); search.dispatchEvent(new Event("input", { bubbles: true })); });
    type("siamese");
    expect([...grid().querySelectorAll("[role=radio]")].map((b) => b.textContent)).toEqual([expect.stringContaining("Siamese")]);
    type("pack.n2");
    expect(grid().querySelectorAll("[role=radio]")).toHaveLength(11);
    type("zzz");
    expect(document.querySelector("[data-bubble-picker-dialog]")?.textContent).toContain("No matching bubbles");
    type("");
    act(() => (grid().querySelectorAll("[role=radio]")[0] as HTMLButtonElement).click());
    expect(picks).toEqual([null]);
    expect(document.querySelector("[data-bubble-picker-dialog]")).toBeNull();
  });
});

describe("气泡库: a thumbnail grid; a pack's detail opens on click", () => {
  it("tiles only; the detail has the three previews, 使用中 and 删除 (disabled while in use); no 我的颜色 without chat-bubble-colors-v1", async () => {
    const { LibraryPage } = await import("../src/renderer/src/modules/chat-bubbles/Cards");
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    const { useBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    const skin = await import("../src/renderer/src/modules/chat-bubbles/skin");
    vi.spyOn(skin, "useBubblesSupported").mockReturnValue(true);
    const sha = (n: number) => n.toString(16).padStart(64, "0");
    const entry = (n: number, usedBy: { kind: "user"; id: string }[] = []) => ({ id: `pack.n${n}`, sha256: sha(n), name: `Pack ${n}`, version: "1.0.0", animated: false, bytes: 2048, addedAt: "", usedBy, private: false });
    const library = [entry(1, [{ kind: "user", id: "owner" }]), entry(2)];
    hostCalls.library = async () => ({ ok: true, value: library });
    useBubbles.setState({ hosts: { local: { library, libraryError: null, me: null, meError: null, users: {} } }, packs: {} });
    await act(async () => root.render(h(I18nProvider, null, h(LibraryPage))));
    const tiles = el.querySelectorAll("[data-bubble-library] [data-bubble-row]");
    expect(tiles).toHaveLength(2);
    // Nothing per pack is expanded on the page.
    expect(document.querySelector("[data-theme-preview]")).toBeNull();
    expect(tiles[0]!.querySelector("[data-bubble-in-use]")).not.toBeNull();
    act(() => (tiles[0] as HTMLButtonElement).click());
    const detail = document.querySelector(`[data-bubble-detail="${sha(1)}"]`)!;
    expect(detail.querySelectorAll("[data-theme-preview]")).toHaveLength(3);
    // The host lacks chat-bubble-colors-v1: the whole colour section is left out.
    expect(detail.querySelector("[data-bubble-overrides]")).toBeNull();
    const del = [...detail.querySelectorAll("button")].find((b) => b.textContent === "Delete") as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    act(() => detail.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector("[data-bubble-detail]")).toBeNull();
    act(() => (tiles[1] as HTMLButtonElement).click());
    const del2 = [...document.querySelector(`[data-bubble-detail="${sha(2)}"]`)!.querySelectorAll("button")].find((b) => b.textContent === "Delete") as HTMLButtonElement;
    expect(del2.disabled).toBe(false);
    hostCalls.library = null;
  });
});

describe("pack downloads: a few at a time; a pack still busy is asked again on next use", () => {
  it("at most PACK_FETCHES in flight; bubble_library_busy (after main's retries) → asked again, then ready", async () => {
    vi.useFakeTimers();
    const { ensurePack, useBubbles, resetBubbles, PACK_FETCHES } = await import("../src/renderer/src/modules/chat-bubbles/store");
    resetBubbles();
    const bytes = zip(CAT);
    const sha = await fmt.bubbleSha256(bytes);
    let inFlight = 0, most = 0, busyLeft = 2;
    const pending: (() => void)[] = [];
    hostCalls.bytes = (s) => new Promise((done) => {
      inFlight++; most = Math.max(most, inFlight);
      pending.push(() => { inFlight--; done(s === sha && busyLeft-- > 0 ? { ok: false, code: "bubble_library_busy", message: "" } : s === sha ? { ok: true, value: bytes } : { ok: false, code: "not_found", message: "" }); });
    });
    const others = Array.from({ length: 9 }, (_, i) => String(i + 1).repeat(64));
    ensurePack("local", sha);
    for (const o of others) ensurePack("local", o);
    for (let i = 0; i < 40 && (pending.length || inFlight); i++) { await vi.advanceTimersByTimeAsync(50); pending.splice(0).forEach((f) => f()); await vi.advanceTimersByTimeAsync(2000); }
    // main already retried (busyRetry); the renderer asks again when the pack is next needed.
    for (let k = 0; k < 3 && useBubbles.getState().packs[sha]?.state !== "ready"; k++) {
      await vi.waitFor(() => expect(useBubbles.getState().packs[sha]?.state).not.toBe("loading"));
      ensurePack("local", sha);
      for (let i = 0; i < 10 && (pending.length || inFlight); i++) { await vi.advanceTimersByTimeAsync(50); pending.splice(0).forEach((f) => f()); await vi.advanceTimersByTimeAsync(50); }
    }
    await vi.waitFor(() => expect(useBubbles.getState().packs[sha]?.state).toBe("ready"));
    expect(most).toBeLessThanOrEqual(PACK_FETCHES);
    expect(useBubbles.getState().packs[others[0]!]).toEqual({ state: "error", code: "not_found" });
    hostCalls.bytes = null;
    resetBubbles();
  });
});

describe("an import refusal stays inline next to 从文件导入…", () => {
  it("names the limit, the host's usage and the raw code", async () => {
    const { ImportProblem } = await import("../src/renderer/src/modules/chat-bubbles/Cards");
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    const { useBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    const lib = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, sha256: String(i % 10).repeat(64), name: "x", version: "1", animated: false, bytes: 1024 * 1024, addedAt: "", usedBy: [], private: false, uploadedBy: "owner" }));
    useBubbles.setState({ hosts: { local: { library: lib, libraryError: null, me: { id: "owner", chatBubble: null, chatBubbleEnabled: true }, meError: null, users: {}, importError: { code: "bubble_uploader_quota_exceeded", quota: { limit: { packs: 50, bytes: 200 * 1024 * 1024 }, usage: { packs: 50, bytes: 50 * 1024 * 1024 } } } } }, packs: {} });
    await act(async () => root.render(h(I18nProvider, null, h(ImportProblem, { hostId: "local" }))));
    const text = el.querySelector("[data-bubble-import-error]")?.textContent ?? "";
    expect(text).toContain("bubble_uploader_quota_exceeded");
    expect(text).toMatch(/50/);
    expect(text).toContain("50.0 MiB");
    useBubbles.setState((s) => ({ hosts: { local: { ...s.hosts.local!, importError: null } } }));
    await act(async () => {});
    expect(el.querySelector("[data-bubble-import-error]")).toBeNull();
  });
});

describe("canvas layers (seam-free; cutex-client ninePlan / paintNine)", () => {
  it("with a canvas: body and overlay become canvases sized in device pixels, the mirror drawn in; border-image until painted", async () => {
    const observers: { cb: ResizeObserverCallback; el: Element | null }[] = [];
    const draws: number[][] = [];
    const ops: string[] = [];
    const ctx = { clearRect: () => ops.push("clear"), save: () => {}, restore: () => {}, translate: (x: number) => ops.push(`translate ${x}`), scale: (x: number, y: number) => ops.push(`scale ${x},${y}`), drawImage: (...a: unknown[]) => draws.push(a.slice(1) as number[]) };
    vi.stubGlobal("CanvasRenderingContext2D", function () {});
    vi.stubGlobal("devicePixelRatio", 1.25);
    vi.stubGlobal("ResizeObserver", class { constructor(cb: ResizeObserverCallback) { observers.push({ cb, el: null }); } observe(el: Element) { observers.at(-1)!.el = el; } disconnect() {} unobserve() {} });
    vi.stubGlobal("Image", class { naturalWidth = 128; naturalHeight = 112; onload: (() => void) | null = null; set src(_v: string) { queueMicrotask(() => this.onload?.()); } });
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as never);
    try {
      fx.skin = { ...SKIN, paint: { nine: { top: 36, right: 60, bottom: 74, left: 66 }, density: 2, mirror: true, body: { style: { position: "absolute", inset: "0px", zIndex: -1 }, url: "blob:body" }, over: { style: { position: "absolute", inset: "0px", zIndex: 1 }, url: "blob:f2" } } };
      draw();
      const layers = [...el.querySelectorAll("[data-skin-canvas]")];
      expect(layers.map((l) => l.getAttribute("data-skin-layer"))).toEqual(["body", "over"]);
      const canvas = layers[0]!.querySelector("canvas")!;
      const fallback = layers[0]!.firstElementChild as HTMLElement;
      expect(fallback.style.transform).toBe("scaleX(-1)");
      expect(canvas.style.visibility).toBe("hidden");
      // 1.25: 241.6 × 89.6 CSS px → 302 × 112 device px.
      const ro = observers.find((o) => o.el === canvas)!;
      await act(async () => {
        ro.cb([{ contentRect: { width: 241.6, height: 89.6 }, devicePixelContentBoxSize: [{ inlineSize: 302, blockSize: 112 }] } as never], {} as never);
        await Promise.resolve(); await Promise.resolve();
      });
      expect([canvas.width, canvas.height]).toEqual([302, 112]);
      expect(canvas.style.visibility).toBe("");
      expect(fallback.style.visibility).toBe("hidden");
      expect(ops).toContain("translate 302");
      expect(ops).toContain("scale -1,1");
      // whole device pixels, pieces meeting exactly: 9 pieces, every destination edge an integer
      expect(draws.length).toBe(9);
      for (const d of draws) expect(d.slice(4).every(Number.isInteger)).toBe(true);
    } finally {
      getContext.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("without a canvas (jsdom, older engines): the border-image layers", () => {
    fx.skin = { ...SKIN, paint: { nine: { top: 1, right: 1, bottom: 1, left: 1 }, density: 2, mirror: false, body: { style: {}, url: "blob:body" }, over: null } };
    draw();
    expect(el.querySelector("[data-skin-canvas]")).toBeNull();
    expect(el.querySelector('[data-skin-layer="body"]')).not.toBeNull();
  });
});

describe("overlapping reads: the newest wins", () => {
  it("an older library reply arriving after a newer one is dropped", async () => {
    const { refreshLibrary, useBubbles, resetBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    resetBubbles();
    const entry = (c: string) => ({ id: c, sha256: c.repeat(64), name: c, version: "1", animated: false, bytes: 1, addedAt: "", usedBy: [] });
    const replies: ((v: unknown) => void)[] = [];
    hostCalls.library = () => new Promise((r) => replies.push(r));
    const first = refreshLibrary("local"), second = refreshLibrary("local");
    replies[1]!({ ok: true, value: [entry("a"), entry("b")] });
    await second;
    replies[0]!({ ok: true, value: [entry("a")] });
    await first;
    expect(useBubbles.getState().hosts.local?.library?.map((e) => e.id)).toEqual(["a", "b"]);
    hostCalls.library = null;
    resetBubbles();
  });
});

describe("viewer colours (chat-bubble-colors-v1)", () => {
  const SHA = "c".repeat(64), OTHER = "d".repeat(64);
  const record = (revision: number, light = { text: null as string | null, fill: null as string | null }, packId = "pack.cat") => ({ publisherId: "owner", packId, revision, light, dark: { text: null, fill: null } });

  it("reads page colours as hex with their alpha, and nothing it cannot read (no white guess)", async () => {
    const { cssColorHex } = await import("../src/renderer/src/modules/chat-bubbles/skin");
    expect(cssColorHex("rgb(22, 22, 22)")).toBe("#161616");
    expect(cssColorHex("rgba(22, 22, 22, 0.5)")).toBe("#16161680");
    expect(cssColorHex("rgb(255 255 255 / 40%)")).toBe("#FFFFFF66");
    expect(cssColorHex("rgba(1, 2, 3, 1)")).toBe("#010203");
    expect(cssColorHex("#fafaf5")).toBe("#FAFAF5");
    expect(cssColorHex("#fff")).toBe("#FFFFFF");
    expect(cssColorHex("#ffffff80")).toBe("#FFFFFF80");
    expect(cssColorHex("color(srgb 1 0 0 / 0.5)")).toBe("#FF000080");
    expect(cssColorHex("transparent")).toBe("#00000000");
    expect(cssColorHex("oklch(0.2 0 0)")).toBeNull();
    expect(cssColorHex("")).toBeNull();
  });

  it("saves against the revision read; a stale write keeps the host's record and says conflict; a colour event re-reads only that pack", async () => {
    const { ensureColors, saveColors, onBubblesChanged, useBubbles, resetBubbles, colorsKey } = await import("../src/renderer/src/modules/chat-bubbles/store");
    resetBubbles();
    hostCalls.log = [];
    const held: Record<string, unknown> = { [SHA]: record(3), [OTHER]: record(1, undefined, "pack.dog") };
    hostCalls.colors = async (sha) => ({ ok: true, value: held[sha] });
    ensureColors("local", SHA);
    ensureColors("local", OTHER);
    await vi.waitFor(() => expect(useBubbles.getState().colors[colorsKey("local", SHA)]?.state).toBe("ready"));
    hostCalls.setColors = async (_sha, patch) => ({ ok: true, value: record(4, { text: (patch as { light: { text: string } }).light.text, fill: null }) });
    expect(await saveColors("local", SHA, { light: { text: "#112233" } })).toBe("saved");
    expect(hostCalls.log).toContain(`local setColors cccc {"expectedRevision":3,"light":{"text":"#112233"}}`);
    expect(useBubbles.getState().colors[colorsKey("local", SHA)]).toMatchObject({ state: "ready", value: { revision: 4, light: { text: "#112233" } } });
    // Another device wrote first: nothing of this write applies; the host's current record is shown.
    hostCalls.setColors = async () => ({ ok: false, code: "bubble_colors_revision_conflict", message: "stale", current: record(6, { text: "#7C3AED", fill: null }) });
    expect(await saveColors("local", SHA, { light: { fill: "#FFFFFF" } })).toBe("conflict");
    expect(useBubbles.getState().colors[colorsKey("local", SHA)]).toMatchObject({ value: { revision: 6, light: { text: "#7C3AED", fill: null } } });
    hostCalls.setColors = async () => ({ ok: false, code: "invalid_bubble_color", message: "bad" });
    await expect(saveColors("local", SHA, { light: { text: "#000000" } })).rejects.toMatchObject({ code: "invalid_bubble_color" });
    // The event names publisher and pack id (no values): only that record is read again, nothing else.
    hostCalls.log = [];
    held[SHA] = record(7, { text: "#000000", fill: null });
    onBubblesChanged("local", { area: "colors", userId: "owner", publisherId: "owner", packId: "pack.cat" });
    await vi.waitFor(() => expect(useBubbles.getState().colors[colorsKey("local", SHA)]).toMatchObject({ value: { revision: 7 } }));
    expect(hostCalls.log).toEqual(["local colors cccc"]);
    hostCalls.colors = null;
    hostCalls.setColors = null;
  });

  it("我的颜色: hidden without the capability; a swatch saves the mode's field; a conflict says it changed elsewhere; reasons keep unknown codes", async () => {
    const { BubbleColorsEditor, fallbackWords } = await import("../src/renderer/src/modules/chat-bubbles/Colors");
    const { I18nProvider } = await import("../src/renderer/src/i18n");
    const { resetBubbles } = await import("../src/renderer/src/modules/chat-bubbles/store");
    const skin = await import("../src/renderer/src/modules/chat-bubbles/skin");
    resetBubbles();
    const entry = { id: "pack.cat", sha256: SHA, name: "Cat", version: "1.0.0", animated: false, bytes: 1, addedAt: "", usedBy: [], private: false };
    const supported = vi.spyOn(skin, "useBubbleColorsSupported").mockReturnValue(false);
    await act(async () => root.render(h(I18nProvider, null, h(BubbleColorsEditor, { hostId: "local", entry }))));
    expect(el.querySelector("[data-bubble-overrides]")).toBeNull();
    supported.mockReturnValue(true);
    hostCalls.log = [];
    hostCalls.colors = async () => ({ ok: true, value: record(2) });
    await act(async () => root.render(h(I18nProvider, null, h(BubbleColorsEditor, { hostId: "local", entry, key: "on" }))));
    await vi.waitFor(() => expect(el.querySelector("[data-bubble-overrides]")?.getAttribute("data-bubble-overrides")).toBe("2"));
    expect(el.querySelector("[data-bubble-overrides]")!.textContent).toContain("Transparent");
    // Light first (the app's scheme in jsdom); the first swatch of the text row.
    hostCalls.setColors = async () => ({ ok: false, code: "bubble_colors_revision_conflict", message: "stale", current: record(5, { text: "#7C3AED", fill: null }) });
    await act(async () => el.querySelector<HTMLButtonElement>("[data-bubble-color=text] [data-color-popover-trigger]")!.click());
    // The palette covers the preview above the rows, so it shows its own.
    expect(document.querySelector("[data-color-popover] [data-bubble-colors-preview]")).not.toBeNull();
    const swatch = document.querySelector<HTMLButtonElement>("[data-color-popover] [data-color-swatches] [data-color-swatch]")!;
    await act(async () => swatch.click());
    expect(hostCalls.log.find((l) => l.startsWith("local setColors"))).toMatch(/"expectedRevision":2,"light":\{"text":"#[0-9A-F]{6}"\}/);
    await vi.waitFor(() => expect(el.querySelector("[data-bubble-colors-notice]")?.textContent).toContain("changed on another device"));
    expect(el.querySelector("[data-bubble-overrides]")!.getAttribute("data-bubble-overrides")).toBe("5");
    const t = (k: string, v?: Record<string, unknown>) => (v ? `${k} ${JSON.stringify(v)}` : k);
    expect(fallbackWords(t as never, "pack_text")).toBe("chat-bubbles.colors.fallback.pack");
    expect(fallbackWords(t as never, "unmeasurable")).toBe("chat-bubbles.colors.unmeasurableInfo");
    expect(fallbackWords(t as never, "new_reason")).toBe(`chat-bubbles.colors.fallback.unknown {"code":"new_reason"}`);
    supported.mockRestore();
    hostCalls.colors = null;
    hostCalls.setColors = null;
  });
});
