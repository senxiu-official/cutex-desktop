// @vitest-environment jsdom
// The remembered cover in IndexedDB (owner 2026-12-02: 4K covers): the image whole (past localStorage's ~900k), only a
// pointer in localStorage, an old-key entry moved over and the old key removed, and a new start reading it back before
// the first render.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";

const big = (n: number) => `data:image/jpeg;base64,${"A".repeat(n)}`;
const OLD_KEY = "cutex-desktop.deskBackdrop";
const META_KEY = "cutex-desktop.deskBackdrop.v2";

/** A new window: fresh modules over the same IndexedDB and localStorage. */
async function start() {
  vi.resetModules();
  const db = await import("../src/renderer/src/modules/home/coverDb");
  await db.coverDbLoaded;
  const backdrop = await import("../src/renderer/src/modules/home/backdrop");
  return { db, backdrop };
}
const committed = () => new Promise((r) => setTimeout(r, 30));

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("remembered cover in IndexedDB", () => {
  it("a 4K cover is kept whole (no shrinking) and read back on the next start; localStorage holds a pointer", async () => {
    const { db, backdrop } = await start();
    expect(db.coverDbActive()).toBe(true);
    const cover = big(2_700_000);
    const shrink = vi.fn(async () => "data:image/jpeg;base64,SMALL");
    await backdrop.rememberBackdrop({ kind: "cover", hostId: "local", etag: "e1", dataUrl: cover, exact: true }, shrink);
    await committed();
    expect(shrink).not.toHaveBeenCalled();
    expect(localStorage.getItem(META_KEY)!.length).toBeLessThan(200);
    expect(localStorage.getItem(OLD_KEY)).toBeNull();
    const next = await start();
    expect(next.backdrop.cachedBackdrop()).toEqual({ kind: "cover", hostId: "local", etag: "e1", dataUrl: cover, exact: true });
    expect(next.backdrop.cachedCoverFor("local", "e1")).toBe(cover);
  });

  it("moves an old-key entry over, then removes the old key", async () => {
    const cover = big(800_000);
    localStorage.setItem(OLD_KEY, JSON.stringify({ kind: "cover", hostId: "h", etag: "e9", dataUrl: cover, exact: true }));
    const { backdrop } = await start();
    expect(backdrop.cachedBackdrop()).toEqual({ kind: "cover", hostId: "h", etag: "e9", dataUrl: cover, exact: true });
    await committed();
    expect(localStorage.getItem(OLD_KEY)).toBeNull();
    const next = await start();
    expect(next.backdrop.cachedCoverFor("h", "e9")).toBe(cover);
  });

  it("another background forgets the image; a pointer whose image is missing shows no image (never a wrong one)", async () => {
    const { backdrop } = await start();
    await backdrop.rememberBackdrop({ kind: "cover", hostId: "local", etag: "e1", dataUrl: big(10), exact: true });
    await backdrop.rememberBackdrop({ kind: "art", provider: "kimi" });
    await committed();
    expect((await start()).backdrop.cachedBackdrop()).toEqual({ kind: "art", provider: "kimi" });
    localStorage.setItem(META_KEY, JSON.stringify({ kind: "cover", hostId: "local", etag: "e7" }));
    expect((await start()).backdrop.cachedBackdrop()).toEqual({ kind: "cover", hostId: "local", etag: "e7", dataUrl: null });
  });

  it("without IndexedDB, the old localStorage way (and its cap) stays", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const { db, backdrop } = await start();
    expect(db.coverDbActive()).toBe(false);
    expect(backdrop.coverCacheMax()).toBe(backdrop.COVER_CACHE_MAX);
    await backdrop.rememberBackdrop({ kind: "cover", hostId: "local", etag: "e1", dataUrl: big(100), exact: true });
    expect(JSON.parse(localStorage.getItem(OLD_KEY)!).dataUrl).toBe(big(100));
  });
});
