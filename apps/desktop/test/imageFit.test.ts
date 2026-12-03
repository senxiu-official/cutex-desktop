// @vitest-environment jsdom
// Shrink instead of refuse (owner 2026-12-02 「图片不能超过 2MB——你不能内置一个小的算法直接压缩吗」): the renderer fitter
// (lib/imageFit.ts) and main's nativeImage twin (main/imageShrink.ts). Encoders are fakes whose output size follows the
// pixel count and quality, so the steps (edge → quality → smaller edge) and the type choice are what is tested.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fitImage, IMAGE_SOURCE_MAX_BYTES, ImageFitError } from "../src/renderer/src/lib/imageFit";
import { shrinkImage } from "../src/main/imageShrink";

const fake = vi.hoisted(() => ({ alpha: false, w: 4000, h: 3000, failDecode: false, encodes: [] as { type: string; q: number | undefined; w: number; h: number }[] }));

class FakeBitmap { constructor(public width: number, public height: number) {} close() {} }
class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext() {
    const self = this;
    return { drawImage() {}, imageSmoothingQuality: "low", getImageData: () => ({ data: new Uint8ClampedArray(self.width * self.height * 4).fill(fake.alpha ? 128 : 255) }) };
  }
  async convertToBlob({ type, quality }: { type: string; quality?: number }) {
    fake.encodes.push({ type, q: quality, w: this.width, h: this.height });
    // ~1 byte per pixel at q 0.9 for lossy, 3 for PNG.
    const bytes = type === "image/png" ? this.width * this.height * 3 : Math.round(this.width * this.height * (quality ?? 1) / 0.9);
    return new Blob([new Uint8Array(bytes)], { type });
  }
}

beforeEach(() => {
  Object.assign(fake, { alpha: false, w: 4000, h: 3000, failDecode: false, encodes: [] });
  vi.stubGlobal("OffscreenCanvas", FakeCanvas);
  vi.stubGlobal("createImageBitmap", async (src: unknown, opts?: { resizeWidth: number; resizeHeight: number }) => {
    if (fake.failDecode) throw new Error("decode");
    return opts ? new FakeBitmap(opts.resizeWidth, opts.resizeHeight) : new FakeBitmap(fake.w, fake.h);
  });
});
afterEach(() => vi.unstubAllGlobals());

const file = (bytes: number, type = "image/jpeg") => new Blob([new Uint8Array(bytes)], { type });

describe("renderer fitImage", () => {
  it("keeps a file that already fits", async () => {
    fake.w = 800; fake.h = 600;
    const f = file(100_000);
    const r = await fitImage(f, { maxEdge: 2048, maxBytes: 2_000_000 });
    expect(r).toMatchObject({ blob: f, changed: false, width: 800, height: 600 });
    expect(fake.encodes).toEqual([]);
  });

  it("a 12 MP photo: longest edge first, then quality down until it fits — JPEG for an opaque picture", async () => {
    const r = await fitImage(file(9_000_000), { maxEdge: 2560, maxBytes: 4_500_000 });
    expect(r).toMatchObject({ type: "image/jpeg", width: 2560, height: 1920, changed: true });
    expect(r.blob.size).toBeLessThanOrEqual(4_500_000);
    expect(fake.encodes.map((e) => e.q)).toEqual([0.9, 0.82]);
  });

  it("past the last quality step it shrinks further instead of refusing", async () => {
    const r = await fitImage(file(9_000_000), { maxEdge: 2048, maxBytes: 300_000 });
    expect(r.blob.size).toBeLessThanOrEqual(300_000);
    expect(r.width).toBeLessThan(2048);
  });

  it("transparency stays WebP (or PNG where WebP isn't accepted)", async () => {
    fake.alpha = true;
    expect((await fitImage(file(9_000_000, "image/png"), { maxEdge: 1024, maxBytes: 900_000 })).type).toBe("image/webp");
    const png = await fitImage(file(9_000_000, "image/png"), { maxEdge: 1024, maxBytes: 900_000, types: ["image/png", "image/jpeg"] });
    expect(png.type).toBe("image/png");
    expect(png.blob.size).toBeLessThanOrEqual(900_000);
  });

  it("respects the destination's types and keepOriginal: false", async () => {
    fake.w = 500; fake.h = 500;
    const r = await fitImage(file(10_000, "image/jpeg"), { maxEdge: 1024, maxBytes: 1_000_000, types: ["image/webp"], keepOriginal: false });
    expect(r).toMatchObject({ type: "image/webp", changed: true });
  });

  it("refuses only an extreme source or one that does not decode", async () => {
    await expect(fitImage(file(IMAGE_SOURCE_MAX_BYTES + 1), { maxEdge: 10, maxBytes: 10 })).rejects.toMatchObject({ code: "tooLarge" });
    fake.failDecode = true;
    await expect(fitImage(file(10), { maxEdge: 10, maxBytes: 10 })).rejects.toBeInstanceOf(ImageFitError);
  });
});

describe("main shrinkImage (nativeImage)", () => {
  const native = (w: number, h: number, alpha = false): Electron.NativeImage => ({
    isEmpty: () => false,
    getSize: () => ({ width: w, height: h }),
    resize: ({ width, height }: { width: number; height: number }) => native(width, height, alpha),
    toBitmap: () => Buffer.alloc(Math.min(w * h, 4096) * 4, alpha ? 128 : 255),
    toPNG: () => Buffer.alloc(w * h * 3),
    toJPEG: (q: number) => Buffer.alloc(Math.round((w * h * q) / 90)),
  }) as unknown as Electron.NativeImage;

  it("JPEG for an opaque photo, edge then quality", () => {
    const r = shrinkImage(() => native(4000, 3000), Buffer.alloc(10), { maxEdge: 2048, maxBytes: 3_000_000 })!;
    expect(r).toMatchObject({ type: "image/jpeg", width: 2048, height: 1536 });
    expect(r.bytes.length).toBeLessThanOrEqual(3_000_000);
  });

  it("PNG when transparent or required, shrinking until it fits", () => {
    const r = shrinkImage(() => native(4000, 3000, true), Buffer.alloc(10), { maxEdge: 4096, maxBytes: 5_000_000 })!;
    expect(r.type).toBe("image/png");
    expect(r.bytes.length).toBeLessThanOrEqual(5_000_000);
    expect(shrinkImage(() => native(3000, 3000), Buffer.alloc(10), { maxEdge: 4096, maxBytes: 5_000_000, png: true })!.type).toBe("image/png");
  });

  it("null for undecodable bytes", () => {
    expect(shrinkImage(() => ({ isEmpty: () => true }) as unknown as Electron.NativeImage, Buffer.alloc(10), { maxEdge: 10, maxBytes: 10 })).toBeNull();
  });
});
