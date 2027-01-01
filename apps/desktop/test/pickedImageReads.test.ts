import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PickedImageReads } from "../src/main/pickedImageReads";
import { MAX_IMAGE_BYTES } from "../src/shared/ipc";

let root: string;
let reads: PickedImageReads;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "cutex-picked-"));
  reads = new PickedImageReads();
});
afterEach(async () => {
  vi.useRealTimers();
  await reads.clear();
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

it("keeps ten large previews out of the selection reply and returns bounded, single-use chunks", async () => {
  const path = join(root, "test.png");
  await writeFile(path, Buffer.alloc(MAX_IMAGE_BYTES, 17));
  const picks = await Promise.all(Array.from({ length: 10 }, () => reads.add(path, MAX_IMAGE_BYTES)));
  expect(JSON.stringify(picks).length).toBeLessThan(8192);
  expect(picks.every(p => p.preview === null && p.ticket && !p.shrunk)).toBe(true);
  const ticket = picks[0]!.ticket!;
  await expect(reads.next(path)).rejects.toThrow("image_unavailable");
  await expect(new PickedImageReads().next(ticket)).rejects.toThrow("image_unavailable");
  let bytes = 0;
  while (bytes < MAX_IMAGE_BYTES) {
    const part = await reads.next(ticket);
    expect(part.buffer.byteLength).toBeLessThanOrEqual(512 * 1024);
    expect(part[0]).toBe(17);
    bytes += part.byteLength;
  }
  expect(bytes).toBe(MAX_IMAGE_BYTES);
  await expect(reads.next(ticket)).rejects.toThrow("image_unavailable");
});

it("abandons only listed tickets in this connection, including a read in flight", async () => {
  const path = join(root, "partial.png");
  await writeFile(path, Buffer.alloc(600_000));
  const [first, next, keep] = await Promise.all([1, 2, 3].map(async () => (await reads.add(path, MAX_IMAGE_BYTES)).ticket!));
  const tickets = [first!, next!];
  await new PickedImageReads().releaseMany(tickets);
  await reads.releaseMany(Array(11).fill(first));
  await reads.releaseMany([first, null]);
  expect((await reads.next(first!)).length).toBe(512 * 1024);
  const pending = expect(reads.next(first!)).rejects.toThrow("image_unavailable");
  await reads.releaseMany(tickets);
  await pending;
  await reads.releaseMany(tickets);
  await expect(reads.next(next!)).rejects.toThrow("image_unavailable");
  expect((await reads.next(keep!)).length).toBe(512 * 1024);
});

it("expires abandoned choices and drops tickets on host replacement", async () => {
  const path = join(root, "large.jpg");
  await writeFile(path, "abc");
  vi.useFakeTimers();
  const selected = await reads.add(path, 2);
  expect(selected).toMatchObject({ shrunk: true, mime: "image/jpeg" });
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  await expect(reads.next(selected.ticket!)).rejects.toThrow("image_unavailable");
  const again = await reads.add(path, 3);
  await reads.clear();
  await expect(reads.next(again.ticket!)).rejects.toThrow("image_unavailable");
});
