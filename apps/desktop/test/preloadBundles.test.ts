// @vitest-environment node
// Every preload entry bundles to one file. Sandboxed preloads can require only "electron" (and a few built-ins), so a
// module two preload entries share must not become ./chunks/*.cjs: the app window's preload then fails to load and
// the window never leaves its splash (r349, 684241ade: index and voiceMedia both imported shared/voice).
import { builtinModules } from "node:module";
import { resolve } from "node:path";
import { build, type Rollup } from "vite";
import { describe, expect, it } from "vitest";
import config from "../electron.vite.config";
import * as voice from "../src/shared/voice";
import * as voiceMediaChannels from "../src/preload/voiceMediaChannels";

const root = resolve(__dirname, "..");

type PreloadRollup = { input: Record<string, string>; output: Rollup.OutputOptions };
const preloadRollup = (): PreloadRollup => {
  const preload = (config as { preload?: { build?: { rollupOptions?: PreloadRollup } } }).preload;
  const options = preload?.build?.rollupOptions;
  if (!options) throw new Error("electron.vite.config has no preload rollupOptions");
  return options;
};

// Like electron-vite's externalizeDepsPlugin for this build: only electron and node built-ins stay outside; the
// workspace packages and our own sources are bundled.
const external = (id: string) => id === "electron" || id.startsWith("electron/") || id.startsWith("node:") || builtinModules.includes(id);

describe("preload bundles", () => {
  it("bundles every preload entry to one file with no relative require", async () => {
    const { input, output } = preloadRollup();
    expect(Object.keys(input).length).toBeGreaterThan(1);
    const result = (await build({
      configFile: false,
      root,
      logLevel: "silent",
      resolve: { alias: { "@": resolve(root, "src/renderer/src") } },
      build: {
        write: false,
        minify: false,
        emptyOutDir: false,
        copyPublicDir: false,
        modulePreload: false,
        rollupOptions: { input, external, output: { ...output, chunkFileNames: "chunks/[name]-[hash].cjs" } },
      },
    })) as Rollup.RollupOutput | Rollup.RollupOutput[];
    const files = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).filter((f): f is Rollup.OutputChunk => f.type === "chunk");
    const shared = files.filter((f) => !f.isEntry).map((f) => f.fileName);
    expect(shared, "shared chunks between preload entries").toEqual([]);
    expect(files.map((f) => f.fileName).sort()).toEqual(Object.keys(input).map((name) => `${name}.cjs`).sort());
    for (const file of files) {
      expect(file.code, `${file.fileName} requires a relative file`).not.toMatch(/require\(\s*["']\.\.?\//);
    }
  }, 120_000);

  it("keeps the voice media window's channels equal to shared/voice", () => {
    expect(voiceMediaChannels.VOICE_MEDIA_CHANNEL).toBe(voice.VOICE_MEDIA_CHANNEL);
    expect(voiceMediaChannels.VOICE_MEDIA_COMMAND).toBe(voice.VOICE_MEDIA_COMMAND);
  });
});
