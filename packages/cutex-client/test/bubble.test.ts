// Chat bubble packs (cutex-client/bubble): the shared good / bad cases (docs/design/bubble-format/cases.json, also run
// by the host's Rust check), the render styles, the contrast fallback, the frame clock,
// the error words and the host API readers.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assistantBubble, BUBBLE_ERROR_CODES, bubbleErrorCode, bubbleErrorText, bubbleSkin, bubbleTextColor, compositeOver, contrastWarnings,
  createFrameClock, frameIndex, frameSource, nineLayerStyle, ninePlan, paintNine, openBubbleFiles, openBubbleZip, readAppearance, readBubbleEntry, readBubbleRef,
  type BubblePack,
  busyRetry, bubbleRetryTimer, listBubbles, readBubbleChange,
  getBubbleColors, listBubbleColors, normalizeBubbleColor, patchBubbleColors,
  readBubbleColors, readBubbleColorsConflict, type BubbleSkinOptions,
} from "../src/bubble";
import { CutexApiError } from "../src/errors";

const ROOT = join(import.meta.dirname, "../../../docs/design/bubble-format");
const index = JSON.parse(readFileSync(join(ROOT, "cases.json"), "utf8")) as { cases: { name: string; kind: "folder" | "zip"; path: string; expect: string; warnings: string[] }[] };

function folderFiles(dir: string): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else out.set(relative(dir, p).split("\\").join("/"), new Uint8Array(readFileSync(p))); } };
  walk(dir);
  return out;
}
async function open(c: (typeof index.cases)[number]): Promise<BubblePack> {
  const p = join(ROOT, c.path);
  return c.kind === "zip" ? (await openBubbleZip(new Uint8Array(readFileSync(p)))).pack : openBubbleFiles(folderFiles(p));
}
const codesOf = (warnings: string[]) => [...new Set(warnings.map((w) => w.split(":")[0]!))].sort();

describe("shared cases", () => {
  it("cover every error code at least once", () => {
    const expected = new Set(index.cases.map((c) => c.expect));
    expect(BUBBLE_ERROR_CODES.filter((c) => !expected.has(c))).toEqual([]);
    expect([...expected].filter((c) => c !== "ok" && !(BUBBLE_ERROR_CODES as readonly string[]).includes(c))).toEqual([]);
  });
  for (const c of index.cases) {
    it(`${c.name} → ${c.expect}`, async () => {
      if (c.expect === "ok") {
        const pack = await open(c);
        expect(codesOf([...pack.warnings, ...contrastWarnings(pack)])).toEqual(c.warnings);
      } else {
        const code = await open(c).then(() => "ok", (e) => bubbleErrorCode(e));
        expect(code).toBe(c.expect);
      }
    });
  }
});

const good = () => openBubbleFiles(folderFiles(join(ROOT, "cases/good-animated")));
const url = (p: string) => `blob:test/${p}`;

describe("viewer colors", () => {
  const colors = {
    publisherId: "publisher", packId: "fixture", revision: 2,
    light: { text: "#123ABC", fill: "#ABCDEF80" },
    dark: { text: null, fill: null },
  };

  it("accepts canonical hex and rejects alpha text and other CSS", () => {
    expect(normalizeBubbleColor("#123abc", "text")).toBe("#123ABC");
    expect(normalizeBubbleColor("#abcdef80", "fill")).toBe("#ABCDEF80");
    expect(normalizeBubbleColor("#abcdef80", "text")).toBeNull();
    for (const invalid of ["#abc", "#FFFFFF\n", "transparent", "var(--color)", "url(https://example.invalid)"]) {
      expect(normalizeBubbleColor(invalid, "fill")).toBeNull();
    }
    expect(readBubbleColors({ ...colors, light: { text: "#123abc", fill: "#abcdef80" } })).toEqual(colors);
    expect(readBubbleColors({ ...colors, light: { text: "#123abc80", fill: null } })).toBeNull();
    expect(readBubbleColors({ ...colors, revision: -1 })).toBeNull();
  });

  it("reads the conflict and the private change hint", () => {
    expect(readBubbleColorsConflict(new CutexApiError(409, "bubble_colors_revision_conflict", "", false,
      { current: colors }))).toEqual(colors);
    expect(readBubbleColorsConflict(new CutexApiError(409, "other", "", false, { current: colors }))).toBeNull();
    const event = { area: "colors", userId: "viewer", publisherId: "publisher", packId: "fixture" };
    expect(readBubbleChange(event)).toEqual(event);
    expect(readBubbleChange({ ...event, publisherId: null })).toBeNull();
  });

  it("reads a page and patches one field with the expected revision", async () => {
    const sha = "a".repeat(64);
    const calls: unknown[] = [];
    const client = {
      async request<T>(method: string, path: string, body?: unknown): Promise<T> {
        calls.push([method, path, body]);
        return (path.includes("?") ? { colors: [colors], nextCursor: null } : colors) as T;
      },
    };
    expect(await listBubbleColors(client, "publisher/fixture")).toEqual({ colors: [colors], nextCursor: null });
    expect(await getBubbleColors(client, sha)).toEqual(colors);
    const reset = { expectedRevision: 2, light: { text: null } };
    expect(await patchBubbleColors(client, sha, reset)).toEqual(colors);
    expect(calls).toEqual([
      ["GET", "/v2/users/me/bubble-colors?after=publisher%2Ffixture", undefined],
      ["GET", `/v2/users/me/bubble-colors/${sha}`, undefined],
      ["PATCH", `/v2/users/me/bubble-colors/${sha}`, { body: reset }],
    ]);
  });

  function preview(surface: string | undefined, packText: string, link?: string) {
    const pack = good();
    const light = { ...pack.manifest.light, surface, text: { color: packText, link } };
    const dark = { ...pack.manifest.dark, surface: "#000000", text: { color: "#FFFFFF" } };
    return (overrides: Partial<BubbleSkinOptions> = {}) => bubbleSkin(
      { ...pack, manifest: { ...pack.manifest, light, dark } },
      "k",
      { mode: "light", side: "right", url, pageBg: "#FFFFFF", fallbackText: "#111111", ...overrides },
    );
  }

  it("composites a transparent fill beneath art and uses the active mode independently", () => {
    const skin = preview("#FFFFFF40", "#111111", "#888888");
    expect(skin({ colors: { text: "#FFFFFF", fill: "#000000F0" } })).toMatchObject({
      colorFallbackReason: null, linkColorFallback: true,
      box: { color: "#FFFFFF", "--bubble-link": "#FFFFFF", background: "#000000F0" },
    });
    expect(skin({ mode: "dark", colors: { text: "#EEEEEE", fill: "#008800" } })).toMatchObject({
      colorFallbackReason: null, box: { color: "#EEEEEE", background: "#008800" },
    });
  });

  it("clips fill to the inset text box of a pack with transparent margins", () => {
    const pack = openBubbleFiles(folderFiles(join(import.meta.dirname, "fixtures/bubble-fill")));
    const draw = (side: "left" | "right") => bubbleSkin(pack, "k", {
      mode: "light", side, url, pageBg: "#FFFFFF", fallbackText: "#111827",
      colors: { text: null, fill: "#F5BA6080" },
    });
    expect(draw("right")).toMatchObject({
      colorFallbackReason: null,
      box: {
        padding: "12px 14px 12px 16px", background: "#F5BA6080", backgroundClip: "content-box",
        borderRadius: "28px 26px 26px 28px / 24px 24px 24px 24px",
      },
      body: { inset: "-2px -3px -2px -7px" },
    });
    expect(draw("left")).toMatchObject({
      mirror: true,
      box: { padding: "12px 16px 12px 14px", backgroundClip: "content-box" },
      body: { inset: "-2px -7px -2px -3px", transform: "scaleX(-1)" },
    });
  });

  it("reports an unavailable fill when a pack's text box touches an edge", () => {
    const pack = good();
    const light = { ...pack.manifest.light, padding: { ...pack.manifest.light.padding, left: 0 } };
    const skin = bubbleSkin({ ...pack, manifest: { ...pack.manifest, light } }, "k", {
      mode: "light", side: "right", url, pageBg: "#FFFFFF", fallbackText: "#111827",
      colors: { text: "#111827", fill: "#000000" },
    });
    expect(skin).toMatchObject({
      colorFallbackReason: "unmeasurable",
      textOk: true,
      box: { background: "none", color: "#111827" },
    });
  });

  it("falls back through pack text, theme text and the more legible of black or white", () => {
    const whiteOnWhite = { text: "#FFFFFF", fill: null };
    expect(preview("#FFFFFF", "#333333")({ colors: whiteOnWhite })).toMatchObject({
      colorFallbackReason: "pack_text", box: { color: "#333333" },
    });
    expect(preview("#FFFFFF", "#CCCCCC")({ colors: whiteOnWhite })).toMatchObject({
      colorFallbackReason: "theme_text", box: { color: "#111111" },
    });
    expect(preview("#FFFFFF", "#CCCCCC")({ colors: whiteOnWhite, fallbackText: "#AAAAAA" })).toMatchObject({
      colorFallbackReason: "high_contrast_text", box: { color: "#000000" },
    });
    expect(preview("#000000", "#111111")({ colors: { text: "#000000", fill: null } })).toMatchObject({
      colorFallbackReason: "high_contrast_text", box: { color: "#FFFFFF" },
    });
  });

  it("keeps legacy styles through resets and missing contrast inputs, including mirrored layers", () => {
    const skin = preview(undefined, "#222222");
    const legacy = skin({ side: "left" });
    expect(skin({ side: "left", colors: { text: null, fill: null } })).toEqual(legacy);
    expect(skin({ side: "left", colors: { text: "var(--text)", fill: "url(../asset)" } })).toEqual(legacy);
    expect(skin({ side: "left", colors: { text: "#112233", fill: "#FFFFFF" } })).toEqual({
      ...legacy, colorFallbackReason: "unmeasurable",
    });
    expect(legacy).toMatchObject({ mirror: true, box: { background: "none" } });
    expect(preview("#EEEEEE", "#222222")({ pageBg: "var(--page)", colors: { text: "#112233", fill: "#FFFFFF" } }))
      .toMatchObject({ colorFallbackReason: "unmeasurable", box: { background: "none" } });
  });
});

describe("render", () => {
  it("draws on the art's side as is; the other side flips the layers and swaps left / right padding", () => {
    const pack = good();
    const right = bubbleSkin(pack, "k", { mode: "light", side: "right", url, pageBg: "#F2F2F5", fallbackText: "#111111" });
    expect(right.mirror).toBe(false);
    expect(right.box).toMatchObject({ padding: "17px 22px 17px 22px", minWidth: "64px", minHeight: "56px", color: "#000000", position: "relative", isolation: "isolate" });
    expect(right.body).toMatchObject({ zIndex: -1, pointerEvents: "none", borderWidth: "28px 31px 27px 32px", borderImage: 'url("blob:test/body.png") 56 62 54 64 fill stretch' });
    expect(right.over).toMatchObject({ zIndex: 1, borderImage: 'url("blob:test/frames/0001.png") 56 62 54 64 fill stretch' });
    expect(right.frames).toHaveLength(3);
    expect(right.anim).toEqual({ frameMs: 100, loops: 0, cover: 1, count: 3 });
    const asym = openBubbleFiles(folderFiles(join(ROOT, "cases/good-preview-left-center")));
    const flipped = bubbleSkin(asym, "k", { mode: "light", side: "right", url, pageBg: "#F2F2F5", fallbackText: "#111" });
    expect(asym.manifest.side).toBe("left");
    expect(flipped.mirror).toBe(false); // mirror: none
    const left = bubbleSkin(pack, "k", { mode: "light", side: "left", url, pageBg: "#F2F2F5", fallbackText: "#111" });
    expect(left.mirror).toBe(true);
    expect(left.body).toMatchObject({ transform: "scaleX(-1)" });
    expect(frameSource(left, 2)).toBe('url("blob:test/frames/0003.png")');
  });

  it("safe is not yielded by default (owner: the figure may cover a character); outsets shrink on narrow screens", () => {
    const pack = openBubbleFiles(folderFiles(join(ROOT, "cases/good-preview-left-center")));
    const base = { mode: "light" as const, side: "left" as const, url, pageBg: "#F2F2F5", fallbackText: "#111" };
    expect(bubbleSkin(pack, "k", base).box.padding).toBe("17px 22px 17px 22px");
    expect(bubbleSkin(pack, "k", { ...base, yieldSafe: true }).box.padding).toBe("17px 22px 31px 22px");
    expect(bubbleSkin(pack, "k", base).box).toMatchObject({ margin: "0px 4px 6px 0px", textAlign: "center" });
    expect(bubbleSkin(pack, "k", base).outlineRadius).toBe(12);
  });

  it("a layer whose picture has no URL yet is left out", () => {
    const skin = bubbleSkin(good(), "k", { mode: "light", side: "right", url: (p) => (p === "body.png" ? url(p) : undefined), pageBg: "#fff", fallbackText: "#111" });
    expect(skin.body).not.toBeNull();
    expect(skin.over).toBeNull();
    expect(skin.frames).toEqual([]);
  });

  it("canvas layers carry no border-image and no transform; the mirror is drawn, not transformed", () => {
    const pack = good();
    const left = bubbleSkin(pack, "k", { mode: "light", side: "left", url, pageBg: "#F2F2F5", fallbackText: "#111" });
    expect(left.canvas.body?.url).toBe("blob:test/body.png");
    expect(left.canvas.body?.style).not.toHaveProperty("transform");
    expect(left.canvas.body?.style).not.toHaveProperty("borderImage");
    expect(left.canvas.body?.style.zIndex).toBe(-1);
    expect(left.nine).toEqual(pack.manifest.light.body.nine);
    expect(left.density).toBe(pack.manifest.density);
  });

  it("ninePlan: pieces on whole device pixels that meet exactly, at fractional scales", () => {
    const nine = { top: 36, right: 60, bottom: 74, left: 66 };
    for (const scale of [1, 1.25, 2.625, 2.75, 3]) {
      for (const cssW of [150, 150.5, 150.37]) {
        const W = Math.round(cssW * scale), H = Math.round(110 * scale);
        const pieces = ninePlan({ width: 160, height: 140 }, nine, 2, W, H, scale);
        expect(pieces).toHaveLength(9);
        for (const p of pieces) for (const v of [p.dx, p.dy, p.dw, p.dh]) expect(Number.isInteger(v)).toBe(true);
        // Columns tile [0, W] and rows tile [0, H] with no gap or overlap.
        const cols = [...new Set(pieces.map((p) => `${p.dx}:${p.dw}`))].map((c) => c.split(":").map(Number) as [number, number]).sort((a, b) => a[0] - b[0]);
        expect(cols[0]![0]).toBe(0);
        for (let i = 1; i < cols.length; i++) expect(cols[i]![0]).toBe(cols[i - 1]![0] + cols[i - 1]![1]);
        expect(cols.at(-1)![0] + cols.at(-1)![1]).toBe(W);
        const rows = [...new Set(pieces.map((p) => `${p.dy}:${p.dh}`))].map((c) => c.split(":").map(Number) as [number, number]).sort((a, b) => a[0] - b[0]);
        expect(rows.at(-1)![0] + rows.at(-1)![1]).toBe(H);
        expect(pieces[0]).toMatchObject({ dw: Math.round(33 * scale), dh: Math.round(18 * scale) });
      }
    }
    // Corners that do not fit shrink together (like border-image); empty pieces drop out.
    const small = ninePlan({ width: 160, height: 140 }, nine, 2, 40, 30, 1);
    expect(small.every((p) => p.dx + p.dw <= 40 && p.dy + p.dh <= 30)).toBe(true);
    expect(ninePlan({ width: 160, height: 140 }, nine, 2, 0, 0, 1)).toEqual([]);
  });

  it("paintNine clears, flips about the canvas centre for a mirror, and draws every piece", () => {
    const calls: string[] = [];
    const ctx = {
      clearRect: (...a: number[]) => calls.push(`clear ${a.join(",")}`), save: () => calls.push("save"), restore: () => calls.push("restore"),
      translate: (...a: number[]) => calls.push(`translate ${a.join(",")}`), scale: (...a: number[]) => calls.push(`scale ${a.join(",")}`),
      drawImage: (_i: never, ...a: number[]) => calls.push(`draw ${a.join(",")}`),
    };
    const pieces = ninePlan({ width: 160, height: 140 }, { top: 36, right: 60, bottom: 74, left: 66 }, 2, 394, 289, 2.625);
    paintNine(ctx, {}, pieces, 394, 289, true);
    expect(calls.slice(0, 4)).toEqual(["clear 0,0,394,289", "save", "translate 394,0", "scale -1,1"]);
    expect(calls.filter((c) => c.startsWith("draw"))).toHaveLength(9);
    expect(calls.at(-1)).toBe("restore");
    calls.length = 0;
    paintNine(ctx, {}, pieces, 394, 289, false);
    expect(calls.some((c) => c.startsWith("scale"))).toBe(false);
  });

  it("nine slices draw at slice ÷ density", () => {
    expect(nineLayerStyle("u", { top: 9, right: 6, bottom: 3, left: 12 }, 3).borderWidth).toBe("3px 2px 1px 4px");
  });
});

describe("contrast", () => {
  it("composites the body's surface over the page and falls back below 4.5:1", () => {
    expect(compositeOver("#FFFFFF80", "#000000")).toBe("#808080");
    const cat = { text: { color: "#493737" }, surface: "#FFFFFF40" };
    expect(bubbleTextColor(cat, "#F2F2F5", "#e9e9ec")).toMatchObject({ color: "#493737", ok: true });
    expect(bubbleTextColor(cat, "#1B1B1F", "#e9e9ec")).toMatchObject({ color: "#e9e9ec", link: "#e9e9ec", ok: false });
    expect(bubbleTextColor({ text: { color: "#000000" } }, "#000000", "#fff")).toMatchObject({ ok: true, ratio: null });
  });
});

describe("frame clock", () => {
  it("frame from elapsed time; finite loops stop on the last frame", () => {
    expect(frameIndex(0, 0, 100, 4, 0)).toBe(0);
    expect(frameIndex(0, 950, 100, 4, 0)).toBe(1);
    expect(frameIndex(0, 799, 100, 4, 2)).toBe(3);
    expect(frameIndex(0, 800, 100, 4, 2)).toBe(3);
    expect(frameIndex(0, 99_999, 100, 4, 2)).toBe(3);
  });

  function fakeTime() {
    let now = 0;
    const timers = new Set<{ ms: number; fn: () => void; next: number }>();
    return {
      deps: { now: () => now, every: (ms: number, fn: () => void) => { const t = { ms, fn, next: now + ms }; timers.add(t); return () => timers.delete(t); } },
      advance(ms: number) { const end = now + ms; for (;;) { const due = [...timers].sort((a, b) => a.next - b.next)[0]; if (!due || due.next > end) break; now = due.next; due.next += due.ms; due.fn(); } now = end; },
      timers,
    };
  }

  it("only visible bubbles advance; one timer at the shortest frame time; paused and reduced motion stop it", () => {
    const time = fakeTime();
    const clock = createFrameClock(time.deps);
    const a: number[] = [], b: number[] = [];
    const ha = clock.add({ frameMs: 100, count: 3, loops: 0, cover: 2, show: (i) => a.push(i) });
    const hb = clock.add({ frameMs: 50, count: 2, loops: 0, cover: 1, show: (i) => b.push(i) });
    expect(clock.stats()).toEqual({ entries: 2, running: 0, tickMs: null });
    ha.setVisible(true);
    expect(clock.stats().tickMs).toBe(100);
    time.advance(250);
    expect(a).toEqual([0, 1, 2]);
    expect(b).toEqual([0]);
    hb.setVisible(true);
    expect(clock.stats().tickMs).toBe(50);
    expect(time.timers.size).toBe(1);
    clock.setPaused(true);
    expect(time.timers.size).toBe(0);
    time.advance(500);
    expect(a.at(-1)).toBe(2);
    clock.setPaused(false);
    expect(a.at(-1)).toBe(frameIndex(0, 750, 100, 3, 0));
    clock.setReducedMotion(true);
    expect([a.at(-1), b.at(-1)]).toEqual([1, 0]);
    expect(time.timers.size).toBe(0);
    ha.dispose(); hb.dispose();
    expect(clock.stats().entries).toBe(0);
  });

  it("a finite animation stops the timer after its last frame", () => {
    const time = fakeTime();
    const clock = createFrameClock(time.deps);
    const seen: number[] = [];
    clock.add({ frameMs: 100, count: 3, loops: 1, cover: 1, show: (i) => seen.push(i) }).setVisible(true);
    time.advance(1000);
    expect(seen).toEqual([0, 1, 2]);
    expect(time.timers.size).toBe(0);
  });
});

describe("words and host records", () => {
  const t = (key: string, vars?: Record<string, string | number>) => (key === "w.with" ? `${vars!.words}（${vars!.code}）` : `«${key}»`);
  it("known codes through the app's catalog, unknown ones inline", () => {
    const keys = { prefix: "bubbles.error", other: "bubbles.error.other", with: "w.with" };
    expect(bubbleErrorText(t, keys, "nine_too_big")).toBe("«bubbles.error.nine_too_big»");
    expect(bubbleErrorText(t, keys, "bubble_version_conflict")).toBe("«bubbles.error.other»（bubble_version_conflict）");
  });

  it("selections and library rows read leniently", () => {
    const sha = "a".repeat(64);
    expect(readBubbleRef({ id: "example.blue", sha256: sha })).toEqual({ id: "example.blue", sha256: sha });
    expect(readBubbleRef({ id: "example.blue", sha256: "short" })).toBeNull();
    expect(readAppearance({ user: { id: "u", chatBubble: { id: "example.blue", sha256: sha }, chatBubbleEnabled: false } })).toEqual({ chatBubble: { id: "example.blue", sha256: sha }, chatBubbleEnabled: false });
    expect(readAppearance({ id: "u" })).toEqual({ chatBubble: null, chatBubbleEnabled: true });
    expect(assistantBubble({ config: { chatBubble: { id: "x", sha256: sha } } })).toEqual({ id: "x", sha256: sha });
    expect(readBubbleEntry({ id: "example.blue", sha256: sha, name: "Blue", animated: true, bytes: 4, usedBy: [{ kind: "personalAssistant", id: "pa1" }, { kind: "bot" }], private: true, newerVersion: { version: "1.1.0", sha256: sha } })).toMatchObject({ animated: true, newerVersion: { version: "1.1.0", sha256: sha }, usedBy: [{ kind: "personalAssistant", id: "pa1" }] });
  });
});

const localPack = process.env.CUTEX_BUBBLE_CHECK_FILE;
it.skipIf(!localPack)("validates a local bubble pack", async () => {
  if (!localPack) throw new Error("Set CUTEX_BUBBLE_CHECK_FILE to a local pack.");
  const opened = await openBubbleZip(new Uint8Array(readFileSync(localPack)));
  for (const warning of opened.pack.warnings) console.warn(warning);
});

describe("host API (P3 final contract)", () => {
  const sha = (n: number) => n.toString(16).padStart(64, "0");
  const row = (n: number) => ({ id: `p.${n}`, sha256: sha(n), name: `p${n}`, version: "1.0.0", animated: false, bytes: 1, addedAt: "", usedBy: [] });

  it("lists every page by nextCursor and stops on a repeated cursor", async () => {
    const asked: string[] = [];
    const pages: Record<string, unknown> = {
      "": { bubbles: [row(1), row(2)], nextCursor: "c1" },
      c1: { bubbles: [row(3)], nextCursor: "c2" },
      c2: { bubbles: [row(3), row(4)], nextCursor: "c1" },
    };
    const client = {
      request: async <T,>(_m: string, path: string) => { asked.push(path); const after = new URL(path, "http://h").searchParams.get("after") ?? ""; return pages[after] as T; },
      url: (p: string) => p, headers: () => ({}), fetchRaw: async () => new Response(null),
    };
    const list = await listBubbles(client);
    expect(list.map((e) => e.id)).toEqual(["p.1", "p.2", "p.3", "p.4"]);
    expect(asked).toEqual(["/v2/appearance/bubbles", "/v2/appearance/bubbles?after=c1", "/v2/appearance/bubbles?after=c2"]);
  });

  it("retries bubble_library_busy after retryAfterMs, gives up after four tries, and passes other errors through", async () => {
    const waits: number[] = [];
    const saved = bubbleRetryTimer.wait;
    bubbleRetryTimer.wait = async (ms) => void waits.push(ms);
    try {
      const busy = () => CutexApiError.fromBody(503, { error: { code: "bubble_library_busy", message: "busy", retryable: true, details: { retryAfterMs: 250 } } });
      let n = 0;
      await expect(busyRetry(async () => { if (++n < 3) throw busy(); return "ok"; })).resolves.toBe("ok");
      expect(waits).toHaveLength(2);
      expect(waits[0]).toBeGreaterThanOrEqual(250);
      expect(waits[1]).toBeGreaterThanOrEqual(500);
      n = 0;
      await expect(busyRetry(async () => { n++; throw busy(); })).rejects.toMatchObject({ code: "bubble_library_busy" });
      expect(n).toBe(4);
      n = 0;
      await expect(busyRetry(async () => { n++; throw CutexApiError.fromBody(409, { error: { code: "bubble_uploader_quota_exceeded", message: "" } }); })).rejects.toMatchObject({ code: "bubble_uploader_quota_exceeded" });
      expect(n).toBe(1);
    } finally {
      bubbleRetryTimer.wait = saved;
    }
  });

  it("reads change events", () => {
    expect(readBubbleChange({ area: "library" })).toEqual({ area: "library" });
    expect(readBubbleChange({ area: "user", userId: "u" })).toEqual({ area: "user", userId: "u" });
    expect(readBubbleChange({ area: "personalAssistant", assistantId: "a" })).toEqual({ area: "personalAssistant", assistantId: "a" });
    expect(readBubbleChange({ area: "user" })).toBeNull();
  });
});
