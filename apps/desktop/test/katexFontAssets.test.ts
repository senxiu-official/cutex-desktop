// @vitest-environment node
import { createRequire } from "node:module";
import { build, type Rollup } from "vite";
import { describe, expect, it } from "vitest";
import electron from "../electron.vite.config";
import preview from "../vite.preview.config";

const stylesheet = createRequire(import.meta.url).resolve("katex/dist/katex.min.css");

describe.each([
  { target: "renderer", limit: electron.renderer?.build?.assetsInlineLimit, pdf: false },
  { target: "preview", limit: preview.build?.assetsInlineLimit, pdf: undefined },
])("$target KaTeX fonts", ({ limit, pdf }) => {
  it("emits the small Size3 face as a file and keeps data URLs out of the font CSS", async () => {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      build: {
        assetsInlineLimit: limit, write: false, copyPublicDir: false,
        rollupOptions: { input: stylesheet },
      },
    }) as Rollup.RollupOutput;
    const css = result.output.find((item) => item.type === "asset" && item.fileName.endsWith(".css"));
    if (css?.type !== "asset") throw new Error("Missing KaTeX stylesheet");
    const size3 = result.output.find((item) => /KaTeX_Size3-Regular-.*\.woff2$/.test(item.fileName));
    expect(size3?.type).toBe("asset");
    expect(String(css.source)).toContain(size3!.fileName);
    expect(String(css.source)).not.toMatch(/url\(\s*["']?data:/i);
  });

  it("handles Windows font paths without changing other asset decisions", () => {
    if (typeof limit !== "function") throw new Error("Missing asset inline policy");
    const small = Buffer.alloc(16);
    for (const ext of ["woff2", "woff", "ttf"]) {
      expect(limit("C:\\node_modules\\katex\\dist\\fonts\\KaTeX_Main-Regular." + ext, small)).toBe(false);
    }
    expect(limit("/node_modules/pdfjs-dist/cmaps/fixture.bcmap", small)).toBe(pdf);
    expect(limit("/node_modules/katex/dist/fonts/icon.svg", small)).toBeUndefined();
    expect(limit("/other/dist/fonts/KaTeX_Main-Regular.woff2", small)).toBeUndefined();
  });
});
