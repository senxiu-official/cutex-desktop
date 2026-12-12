#!/usr/bin/env node
// 时间线条目全览 (owner 2026-12-05): build the mock-only gallery page (src/renderer/timeline-gallery.html →
// src/renderer/src/dev/timelineGallery) into static files. No host is contacted: the page runs on the mock bridge.
//
//   node scripts/export-timeline-gallery.mjs [--out <dir>]
//
// Default output: <checkout>/.claude/previews/timeline-gallery (the Director board serves .claude/previews/<dir>/
// as static files: cutex:service/cutex-e-director-board/previews/timeline-gallery/). Asset URLs are relative
// (base "./"), so the folder works under any sub-path. Run it again after adding cases; it replaces the folder.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const at = args.indexOf("--out");
const checkout = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: app, encoding: "utf8" }).trim();
const out = resolve(at >= 0 && args[at + 1] ? args[at + 1] : join(checkout, ".claude/previews/timeline-gallery"));
// The folder is replaced: only ever one named for the gallery.
if (basename(out) !== "timeline-gallery") {
  console.error(`refusing to replace ${out}: the output folder must be named timeline-gallery`);
  process.exit(2);
}
if (existsSync(out)) rmSync(out, { recursive: true, force: true });

await build({
  configFile: resolve(app, "vite.preview.config.ts"),
  // Only errors: the app's usual chunking notes are noise here.
  logLevel: "error",
  // The app's public folder (avatars, ~60 MB) is not needed by the gallery's rows.
  publicDir: false,
  build: {
    outDir: out,
    emptyOutDir: true,
    chunkSizeWarningLimit: 100_000,
    // One stylesheet, inlined below: the board serves .css as application/octet-stream, which Chromium may refuse
    // to apply; lazy chunks then load no CSS of their own.
    cssCodeSplit: false,
    rollupOptions: { input: { gallery: resolve(app, "src/renderer/timeline-gallery.html") } },
  },
});

// The folder's own address opens the page; the stylesheet goes inline (the page CSP allows inline styles).
let html = readFileSync(join(out, "timeline-gallery.html"), "utf8");
html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/([^"]+\.css)"[^>]*>/g, (_, href) => {
  const css = readFileSync(join(out, href), "utf8");
  unlinkSync(join(out, href));
  // A literal "</style" inside the CSS would end the element: CSS-escape its "<".
  return `<style>${css.replace(/<\/style/gi, "\\3C/style")}</style>`;
});
writeFileSync(join(out, "index.html"), html);
unlinkSync(join(out, "timeline-gallery.html"));
const size = (dir) => readdirSync(dir).reduce((n, f) => { const p = join(dir, f); const s = statSync(p); return n + (s.isDirectory() ? size(p) : s.size); }, 0);
console.log(`timeline gallery → ${out} (${(size(out) / 1048576).toFixed(1)} MB)`);
