// Mock cutex chat-bubbles-v1 for the preview (P3 draft shape: the library, pack bytes, the caller's appearance with the
// owner's switch, other users' appearance). The packs are PLACEHOLDER art drawn here at install (no real bubble
// material): their manifests copy the geometry of Waveline's three prototype packs (bubble-proto: an animated one
// with a figure lying in the bottom-right corner, an animated one with a half-transparent body and a figure in the
// bottom-left, a static one with corner ornaments), plus a plain white, centred one (the owner's second example).
// `importChatBubble` adds one more pack (the preview has no file dialog); the 气泡库's batch import picks the files of
// BATCH (one each: new, already there, a newer version of the owner's pack, a broken file, one over 4 MB; `?bubbleSlow`
// stretches each file for a progress screenshot). Dev hook for local screenshots with real
// packs kept outside the repo: `globalThis.__cutexMockBubbles.add(base64)`.
// Viewer colours (chat-bubble-colors-v1): one record per viewer and (publisher, pack id), kept across versions;
// `?bubbleNoColors` leaves the capability out, `?bubbleColorConflict` makes the next write stale once (409).
import type { DesktopApi, JobResult } from "../../../../shared/ipc";
import type { MockCore, ModuleMock } from "../../dev/mockTypes";
import { BUBBLE_CHANGED_EVENT, CHAT_BUBBLE_COLORS_FEATURE, CHAT_BUBBLES_FEATURE, normalizeBubbleColor, type AppearanceUser, type BubbleColors, type BubbleColorsPatch, type BubbleColorsWrite, type BubbleLibraryEntry, type BubbleRef, type UserAppearance, type UserAppearancePatch } from "../../../../shared/chatBubbles";
import { bubbleErrorCode, openBubbleZip } from "@cutex-desktop/cutex-client/bubble";

const ok = <T,>(value: T): JobResult<T> => ({ ok: true, value });
const fail = <T,>(code: string): JobResult<T> => ({ ok: false, code, message: code });
const delay = () => new Promise((r) => setTimeout(r, 80));

// ── A stored (uncompressed) zip ──
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function storedZip(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [], dirs: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = enc.encode(name), crc = crc32(data);
    const l = new Uint8Array(30 + n.length), lv = new DataView(l.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, n.length, true); l.set(n, 30);
    const d = new Uint8Array(46 + n.length), dv = new DataView(d.buffer);
    dv.setUint32(0, 0x02014b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 20, true); dv.setUint32(16, crc, true); dv.setUint32(20, data.length, true); dv.setUint32(24, data.length, true); dv.setUint16(28, n.length, true); dv.setUint32(42, offset, true); d.set(n, 46);
    locals.push(l, data); dirs.push(d);
    offset += l.length + data.length;
  }
  const dirSize = dirs.reduce((s, d) => s + d.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.size, true); ev.setUint16(10, files.size, true); ev.setUint32(12, dirSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + dirSize + 22);
  let p = 0;
  for (const part of [...locals, ...dirs, end]) { out.set(part, p); p += part.length; }
  return out;
}

// ── Placeholder art (128 × 112 source px, density 2) ──
type Ctx = OffscreenCanvasRenderingContext2D;
async function png(draw: (c: Ctx) => void, w = 128, h = 112): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(w, h);
  draw(canvas.getContext("2d")!);
  return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
}
function round(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.roundRect(x, y, w, h, r);
}
function star(c: Ctx, x: number, y: number, r: number, fill: string) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); }
  c.closePath(); c.fillStyle = fill; c.fill();
}
function frameBody(c: Ctx, { fill, a, b, width }: { fill: string; a: string; b: string; width: number }) {
  const g = c.createLinearGradient(0, 0, 128, 112); g.addColorStop(0, a); g.addColorStop(1, b);
  round(c, 10, 10, 108, 92, 26); c.fillStyle = fill; c.fill(); c.lineWidth = width; c.strokeStyle = g; c.stroke();
}
/** A placeholder figure (pink hair), lying (bottom-right corner) or sitting (bottom-left), bobbing by `t` (0–1). */
function figure(c: Ctx, x: number, y: number, t: number, lying: boolean) {
  const bob = Math.round(Math.sin(t * Math.PI * 2) * 2);
  c.save(); c.translate(x, y + bob);
  if (lying) { c.fillStyle = "#fff4fb"; c.strokeStyle = "#e7a6d8"; c.lineWidth = 2; c.beginPath(); c.ellipse(26, 14, 18, 8, 0, 0, Math.PI * 2); c.fill(); c.stroke(); }
  c.fillStyle = "#f7a8d6"; c.beginPath(); c.arc(lying ? 6 : 14, 8, 13, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#ffe7d6"; c.beginPath(); c.arc(lying ? 6 : 14, 11, 9.5, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#4a3a5c"; const ex = lying ? 6 : 14, blink = t > 0.45 && t < 0.55;
  for (const dx of [-3.5, 3.5]) { c.beginPath(); if (blink) c.rect(ex + dx - 2, 11, 4, 1); else c.arc(ex + dx, 11, 1.6, 0, Math.PI * 2); c.fill(); }
  c.restore();
}
function catFace(c: Ctx, x: number, y: number, t: number) {
  const tilt = Math.sin(t * Math.PI * 2) * 0.12;
  c.save(); c.translate(x + 14, y + 14); c.rotate(tilt);
  c.fillStyle = "#e9d6c0"; c.beginPath(); c.arc(0, 0, 13, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#6b4f3f"; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 11, -6); c.lineTo(s * 6, -16); c.lineTo(s * 2, -10); c.fill(); }
  c.beginPath(); c.ellipse(0, 4, 6, 5, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#3b6fb3"; for (const s of [-1, 1]) { c.beginPath(); c.arc(s * 5, -2, 2, 0, Math.PI * 2); c.fill(); }
  c.restore();
}

interface Fixture { manifest: Record<string, unknown>; files: () => Promise<Map<string, Uint8Array>> }

const FIXTURES: Fixture[] = [
  {
    // Geometry of the prototype `pixel` pack: animated 44 frames, the figure in the overlay's bottom-right corner.
    manifest: { format: "cutex-bubble", formatVersion: 1, id: "mock.lying-figure", name: { "zh-CN": "躺着的小人（占位）", en: "Lying figure (placeholder)" }, version: "1.0.0", density: 2, side: "right", mirror: "flip",
      light: { body: { image: "body.png", nine: { top: 56, right: 62, bottom: 54, left: 64 } }, padding: { top: 17, right: 22, bottom: 17, left: 22 }, text: { color: "#2b2236", link: "#7a3fb8" }, surface: "#FFFFFF", safe: { top: 0, right: 0, bottom: 14, left: 0 },
        anim: { frames: { dir: "frames", count: 44 }, frameMs: 100, loops: 0, cover: 1 } } },
    files: async () => {
      const m = new Map<string, Uint8Array>();
      m.set("body.png", await png((c) => { frameBody(c, { fill: "#ffffff", a: "#e7a6d8", b: "#a98bf0", width: 4 }); star(c, 14, 14, 8, "#ffc94d"); c.lineWidth = 2.2; c.strokeStyle = "#a98bf0"; c.strokeRect(106, 4, 8, 8); c.fillStyle = "#b9a2f5"; c.beginPath(); c.arc(8, 92, 3, 0, Math.PI * 2); c.fill(); }));
      for (let i = 0; i < 44; i++) m.set(`frames/${String(i + 1).padStart(4, "0")}.png`, await png((c) => figure(c, 76, 74, i / 44, true)));
      return m;
    },
  },
  {
    // Geometry of the prototype `cat` pack: animated 24 frames, a half-transparent body, the figure bottom-left.
    manifest: { format: "cutex-bubble", formatVersion: 1, id: "mock.cat", name: { "zh-CN": "小猫（占位）", en: "Cat (placeholder)" }, version: "1.0.0", density: 2, side: "right", mirror: "flip",
      light: { body: { image: "body.png", nine: { top: 36, right: 60, bottom: 74, left: 66 } }, padding: { top: 17, right: 22, bottom: 17, left: 22 }, text: { color: "#493737", link: "#493737" }, surface: "#FFFFFFBF",
        anim: { frames: { dir: "frames", count: 24 }, frameMs: 100, loops: 0, cover: 1 } } },
    files: async () => {
      const m = new Map<string, Uint8Array>();
      m.set("body.png", await png((c) => { round(c, 10, 10, 108, 92, 22); c.fillStyle = "rgba(255,255,255,0.75)"; c.fill(); c.lineWidth = 3; c.strokeStyle = "#b89a83"; c.stroke(); }));
      for (let i = 0; i < 24; i++) m.set(`frames/${String(i + 1).padStart(4, "0")}.png`, await png((c) => catFace(c, 4, 74, i / 24)));
      return m;
    },
  },
  {
    // Geometry of the prototype `pink` pack: static, ornaments drawn into the corners.
    manifest: { format: "cutex-bubble", formatVersion: 1, id: "mock.pink-stars", name: { "zh-CN": "粉色星星（占位）", en: "Pink stars (placeholder)" }, version: "1.0.0", density: 2, side: "right", mirror: "flip",
      light: { body: { image: "body.png", nine: { top: 48, right: 72, bottom: 62, left: 54 } }, padding: { top: 17, right: 22, bottom: 17, left: 22 }, text: { color: "#000000", link: "#b0306f" }, surface: "#FFF0F7" } },
    files: async () => new Map([["body.png", await png((c) => { frameBody(c, { fill: "#fff0f7", a: "#f48cc8", b: "#f7b6dc", width: 4 }); star(c, 16, 16, 9, "#ffd36e"); star(c, 110, 96, 7, "#f29bd6"); star(c, 100, 14, 5, "#c6b3ff"); })]]),
  },
];
/** `?bubbleMine=night`: a dark bubble in the light theme (its light variant is dark), for mention chips on a dark body. */
const NIGHT: Fixture = {
  manifest: { format: "cutex-bubble", formatVersion: 1, id: "mock.night", name: { "zh-CN": "夜色（占位）", en: "Night (placeholder)" }, version: "1.0.0", density: 2, side: "right", mirror: "flip",
    light: { body: { image: "body.png", nine: { top: 40, right: 40, bottom: 40, left: 40 } }, padding: { top: 12, right: 20, bottom: 12, left: 20 }, text: { color: "#ece8f3", link: "#8fd3ff" }, surface: "#232034" } },
  files: async () => new Map([["body.png", await png((c) => { round(c, 10, 10, 108, 92, 26); c.fillStyle = "#232034"; c.fill(); c.lineWidth = 2; c.strokeStyle = "#5b5478"; c.stroke(); })]]),
};
/** The owner's second example: plain white, content centred. Added by 从文件导入… in the preview. */
const IMPORTED: Fixture = {
  manifest: { format: "cutex-bubble", formatVersion: 1, id: "mock.plain-centred", name: { "zh-CN": "纯白居中（占位）", en: "Plain centred (placeholder)" }, version: "1.0.0", density: 2, side: "right", mirror: "flip",
    light: { body: { image: "body.png", nine: { top: 40, right: 40, bottom: 40, left: 40 } }, padding: { top: 12, right: 20, bottom: 12, left: 20 }, align: "center", text: { color: "#2b2236" }, surface: "#FFFFFF" },
    dark: { body: { image: "dark/body.png", nine: { top: 40, right: 40, bottom: 40, left: 40 } }, text: { color: "#ece8f3" }, surface: "#2F2B38" } },
  files: async () => new Map([
    ["body.png", await png((c) => { c.shadowColor = "rgba(90,75,122,0.18)"; c.shadowBlur = 6; c.shadowOffsetY = 2; round(c, 10, 10, 108, 92, 26); c.fillStyle = "#ffffff"; c.fill(); c.shadowColor = "transparent"; c.lineWidth = 2; c.strokeStyle = "#ece9f2"; c.stroke(); })],
    ["dark/body.png", await png((c) => { round(c, 10, 10, 108, 92, 26); c.fillStyle = "#2f2b38"; c.fill(); c.lineWidth = 2; c.strokeStyle = "#4a4458"; c.stroke(); })],
  ]),
};

interface Stored { entry: Omit<BubbleLibraryEntry, "usedBy">; bytes: Uint8Array }
const packs = new Map<string, Stored>();
const uploader = () => (meId());
const meId = () => (typeof location !== "undefined" && new URLSearchParams(location.search).has("nonowner") ? "u-5f1c2a9e0b7d" : "owner");
const appearance = new Map<string, UserAppearance>();
const mine = () => appearance.get(meId()) ?? { id: meId(), chatBubble: null, chatBubbleEnabled: true };

async function store(bytes: Uint8Array, by: string = uploader()): Promise<Stored> {
  const opened = await openBubbleZip(bytes);
  const m = opened.pack.manifest;
  const stored: Stored = { bytes, entry: { id: m.id, sha256: opened.sha256, name: m.name, version: m.version, formatVersion: m.formatVersion, uploadedBy: by, animated: !!(m.light.anim || m.dark.anim), bytes: bytes.length, addedAt: new Date().toISOString() } };
  packs.set(opened.sha256, stored);
  return stored;
}
async function build(f: Fixture, by?: string, version?: string): Promise<Stored> {
  const files = await f.files();
  files.set("bubble.json", new TextEncoder().encode(JSON.stringify(version ? { ...f.manifest, version } : f.manifest, null, 2)));
  return store(storedZip(files), by);
}

const query = (k: string) => typeof location !== "undefined" && new URLSearchParams(location.search).has(k);
const MIA = "u-5f1c2a9e0b7d";
/** a > b as semver (numeric parts; enough for the fixtures). */
function newerThan(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
/** The host's `newerVersion`: the latest pack of the same series (uploader + manifest id), when later than this one. */
function newerOf(e: Stored["entry"]): { version: string; sha256: string } | undefined {
  let best: Stored["entry"] | null = null;
  for (const s of packs.values()) if (s.entry.id === e.id && s.entry.uploadedBy === e.uploadedBy && newerThan(s.entry.version, (best ?? e).version)) best = s.entry;
  return best ? { version: best.version, sha256: best.sha256 } : undefined;
}

let ready: Promise<void> | null = null;
function install(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    if (typeof OffscreenCanvas === "undefined") return;
    // `?bubbleNewer`: Mia published the cat and then 1.1.0 of it; the owner still wears 1.0.0 (the host moves only
    // the uploader's own selection), so the owner's card and the library offer 有新版本.
    const newer = query("bubbleNewer");
    const [lying, cat] = await Promise.all(FIXTURES.map((f, i) => build(f, newer && i === 1 ? MIA : undefined)));
    if (newer) {
      await build(FIXTURES[1]!, MIA, "1.1.0");
      appearance.set("owner", { id: "owner", chatBubble: { id: cat!.entry.id, sha256: cat!.entry.sha256 }, chatBubbleEnabled: true });
    }
    // Mia (a shared user) wears the cat; the owner starts on the default look (the cards pick one).
    appearance.set("u-5f1c2a9e0b7d", { id: "u-5f1c2a9e0b7d", chatBubble: { id: cat!.entry.id, sha256: cat!.entry.sha256 }, chatBubbleEnabled: true });
    if (typeof location !== "undefined" && new URLSearchParams(location.search).has("bubbleMine")) {
      const wear = new URLSearchParams(location.search).get("bubbleMine") === "night" ? await build(NIGHT) : lying!;
      appearance.set("owner", { id: "owner", chatBubble: { id: wear.entry.id, sha256: wear.entry.sha256 }, chatBubbleEnabled: true });
    }
  })();
  (globalThis as { __cutexMockBubbles?: unknown }).__cutexMockBubbles = {
    async add(base64: string) { const s = await store(Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0))); return { id: s.entry.id, sha256: s.entry.sha256 }; },
  };
  return ready;
}

const usedBy = (sha: string) => [...appearance.values()].filter((a) => a.chatBubble?.sha256 === sha).map((a) => ({ kind: "user" as const, id: a.id }));
// No per-pack visibility (owner 2026-12-07): every caller sees every pack.
const visible = (_s: Stored) => true;
const userKey = (u: AppearanceUser) => (u === "me" ? meId() : u.userId);

/** The batch pick's files and what each one does on import. */
const BATCH = [
  { name: "plain-centred.cutexbubble", run: () => build(IMPORTED) },
  { name: "pink-stars-copy.cutexbubble", present: "mock.pink-stars" },
  { name: "lying-figure-1.1.0.cutexbubble", run: () => build(FIXTURES[0]!, undefined, "1.1.0") },
  { name: "half-downloaded.cutexbubble", code: "bad_zip" },
  { name: "huge-animation.cutexbubble", code: "too_big" },
] as const;
const batchTokens = new Map<string, (typeof BATCH)[number]>();

// ── Viewer colours ──
const colorRecords = new Map<string, BubbleColors>();
let conflictOnce = query("bubbleColorConflict");
const colorKey = (s: Stored) => `${meId()}\0${s.entry.uploadedBy ?? "owner"}\0${s.entry.id}`;
function colorsOf(s: Stored): BubbleColors {
  return colorRecords.get(colorKey(s)) ?? { publisherId: s.entry.uploadedBy ?? "owner", packId: s.entry.id, revision: 0, light: { text: null, fill: null }, dark: { text: null, fill: null } };
}

/** The host's series migration (chat-bubbles-v1): a newer version moves its uploader's own selection to it. */
function migrate(s: Stored): void {
  for (const [id, a] of appearance) {
    const old = a.chatBubble && packs.get(a.chatBubble.sha256);
    if (id === s.entry.uploadedBy && old && old.entry.id === s.entry.id && old.entry.uploadedBy === s.entry.uploadedBy && newerThan(s.entry.version, old.entry.version))
      appearance.set(id, { ...a, chatBubble: { id: s.entry.id, sha256: s.entry.sha256 } });
  }
}

// The host announces committed changes (`cutex/chatBubbles/changed`); the remote mocks have no core and stay quiet.
let core: MockCore | null = null;
const changed = (params: Record<string, unknown>) => { const c = core; if (c) setTimeout(() => c.emitHost(BUBBLE_CHANGED_EVENT, params), 30); };

const api: Partial<DesktopApi> = {
  async chatBubbles() {
    await install(); await delay();
    return ok([...packs.values()].filter(visible).map((s) => { const n = newerOf(s.entry); return { ...s.entry, usedBy: usedBy(s.entry.sha256), ...(n && { newerVersion: n }) }; }));
  },
  async chatBubbleBytes(sha256: string) {
    await install(); await delay();
    const s = packs.get(sha256);
    return s && visible(s) ? ok(s.bytes.slice()) : fail("not_found");
  },
  async importChatBubble() {
    await install(); await delay();
    // `?bubbleQuota`: the uploader's limit is reached (409, not retryable).
    if (query("bubbleQuota")) {
      const own = [...packs.values()].filter((s) => s.entry.uploadedBy === uploader());
      return { ok: false, code: "bubble_uploader_quota_exceeded", message: "Conflict", quota: { limit: { packs: 50, bytes: 200 * 1024 * 1024 }, usage: { packs: own.length, bytes: own.reduce((n, s) => n + s.bytes.length, 0) } } };
    }
    try {
      const s = await build(IMPORTED);
      changed({ area: "library" });
      return ok({ id: s.entry.id, version: s.entry.version, sha256: s.entry.sha256 });
    } catch (e) {
      return fail(bubbleErrorCode(e));
    }
  },
  async pickChatBubbleFiles() {
    await install(); await delay();
    batchTokens.clear();
    return ok(BATCH.map((f, i) => { const token = `mock-file-${i}`; batchTokens.set(token, f); return { token, name: f.name }; }));
  },
  async importChatBubbleFile(token: string) {
    await install(); await delay();
    if (query("bubbleSlow")) await new Promise((r) => setTimeout(r, 1500));
    const f = batchTokens.get(token);
    batchTokens.delete(token);
    if (!f) return { outcome: "refused" as const, code: "bad_request", message: "unknown file token" };
    if ("code" in f) return { outcome: "refused" as const, code: f.code, message: f.code };
    if ("present" in f) {
      const s = [...packs.values()].find((p) => p.entry.id === f.present);
      if (s) return { outcome: "present" as const, value: { sha256: s.entry.sha256 } };
    }
    try {
      const s = await (f as { run: () => Promise<Stored> }).run();
      migrate(s);
      changed({ area: "library" });
      return { outcome: "imported" as const, value: { id: s.entry.id, version: s.entry.version, sha256: s.entry.sha256 } };
    } catch (e) {
      return { outcome: "refused" as const, code: bubbleErrorCode(e), message: String(e) };
    }
  },
  async deleteChatBubble(sha256: string) {
    await install(); await delay();
    if (!packs.has(sha256)) return fail("not_found");
    if (usedBy(sha256).length) return fail("bubble_in_use");
    packs.delete(sha256);
    changed({ area: "library" });
    return ok({ deleted: true as const });
  },
  async userAppearance(user: AppearanceUser) {
    await install(); await delay();
    const id = userKey(user);
    return ok(appearance.get(id) ?? { id, chatBubble: null, chatBubbleEnabled: true });
  },
  async bubbleColors(sha256: string) {
    await install(); await delay();
    const s = packs.get(sha256);
    return s ? ok(colorsOf(s)) : fail<BubbleColors>("bubble_not_found");
  },
  async setBubbleColors(sha256: string, patch: BubbleColorsPatch): Promise<BubbleColorsWrite> {
    await install(); await delay();
    const s = packs.get(sha256);
    if (!s) return { ok: false, code: "bubble_not_found", message: "bubble_not_found" };
    let before = colorsOf(s);
    if (conflictOnce) {
      // Another device wrote first: its colours are what the host holds now.
      conflictOnce = false;
      before = { ...before, revision: before.revision + 1, light: { ...before.light, text: "#7C3AED" } };
      colorRecords.set(colorKey(s), before);
    }
    if (patch.expectedRevision !== before.revision) return { ok: false, code: "bubble_colors_revision_conflict", message: "stale", current: before };
    const mode = (now: BubbleColors["light"], p: Partial<BubbleColors["light"]> | undefined) => {
      if (!p) return now;
      const out = { ...now };
      for (const k of ["text", "fill"] as const) if (p[k] !== undefined) out[k] = p[k] === null ? null : normalizeBubbleColor(p[k], k);
      return out;
    };
    const next = { ...before, light: mode(before.light, patch.light), dark: mode(before.dark, patch.dark) };
    if (JSON.stringify(next) === JSON.stringify(before)) return { ok: true, value: before };
    const saved = { ...next, revision: before.revision + 1 };
    colorRecords.set(colorKey(s), saved);
    changed({ area: "colors", userId: meId(), publisherId: saved.publisherId, packId: saved.packId });
    return { ok: true, value: saved };
  },
  async setUserAppearance(user: AppearanceUser, patch: UserAppearancePatch) {
    await install(); await delay();
    const id = userKey(user);
    if (user !== "me" && meId() !== "owner") return fail("forbidden");
    const before = id === meId() ? mine() : appearance.get(id) ?? { id, chatBubble: null, chatBubbleEnabled: true };
    let chatBubble: BubbleRef | null = before.chatBubble;
    if (patch.chatBubble !== undefined) {
      const s = patch.chatBubble ? packs.get(patch.chatBubble.sha256) : null;
      if (patch.chatBubble && (!s || !visible(s) || s.entry.id !== patch.chatBubble.id)) return fail("bubble_not_found");
      chatBubble = patch.chatBubble;
    }
    const next = { id, chatBubble, chatBubbleEnabled: id === "owner" && typeof patch.chatBubbleEnabled === "boolean" ? patch.chatBubbleEnabled : before.chatBubbleEnabled };
    appearance.set(id, next);
    changed({ area: "user", userId: id });
    return ok(next);
  },
};

export const mock: ModuleMock = {
  api: (c) => { core = c; return api; },
  remote: () => api,
  start: () => void install(),
  features: { new: query("bubbleNoColors") ? [CHAT_BUBBLES_FEATURE] : [CHAT_BUBBLES_FEATURE, CHAT_BUBBLE_COLORS_FEATURE] },
};
