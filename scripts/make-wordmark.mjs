// node scripts/make-wordmark.mjs <owner-rgba.png> <public-assets-directory>
// Only the 2x renderer copy belongs in the desktop bundle.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng, encodePng, resize } from "./lib/pngIcon.mjs";

const [, , source, publicAssets] = process.argv;
if (!source || !publicAssets) throw new Error("Expected an RGBA PNG and public asset directory");
const { width, height, px } = decodePng(readFileSync(source));
let left = width, top = height, right = -1, bottom = -1;
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  if (!px[4 * (y * width + x) + 3]) continue;
  left = Math.min(left, x);
  right = Math.max(right, x);
  top = Math.min(top, y);
  bottom = Math.max(bottom, y);
}
if (right < left) throw new Error("Empty wordmark");
const w = right - left + 1, h = bottom - top + 1;
const padding = Math.ceil(w / 100);
const paddedWidth = w + 2 * padding, paddedHeight = h + 2 * padding;
const pixels = Buffer.alloc(paddedWidth * paddedHeight * 4);
for (let y = 0; y < h; y++) {
  const start = ((top + y) * width + left) * 4;
  px.copy(pixels, ((y + padding) * paddedWidth + padding) * 4, start, start + w * 4);
}
function emit(dir, size) {
  const rows = Math.max(1, Math.round(size * paddedHeight / paddedWidth));
  const out = resize({ width: paddedWidth, height: paddedHeight, px: pixels }, size, rows);
  for (let i = 0; i < out.length; i += 4) if (!out[i + 3]) out.fill(0, i, i + 3);
  const file = join(dir, "tethys-une-wordmark.png");
  const png = encodePng(out, size, rows);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, png);
  console.log(file, size, rows, png.length);
}
emit(fileURLToPath(new URL("../apps/desktop/src/renderer/src/assets/brand/", import.meta.url)), 480);
emit(publicAssets, 960);
