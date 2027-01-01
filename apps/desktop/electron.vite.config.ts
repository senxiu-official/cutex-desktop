import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { bundledPortraitStarter } from "./scripts/portraitCollectionsBuild";
import { appearanceProof } from "./scripts/appearanceAssetsBuild";
import { katexFontInlineLimit } from "./scripts/katexFonts";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";

// Workspace packages are TS sources; bundle them instead of externalizing.
const workspace = ["@cutex-desktop/protocol", "@cutex-desktop/plugin-sdk", "@cutex-desktop/cutex-client", "@cutex-desktop/opaque-frame", "@cutex-desktop/browser-protocol", "@cutex-desktop/browser-cdp", "@cutex-desktop/ui-icons"];
const isPreviewMock = (id: string) => /[\\/]src[\\/]renderer[\\/]src[\\/](dev[\\/]|modules[\\/][^\\/]+[\\/]mock(?:\.[A-Za-z][A-Za-z0-9]*)?\.ts$)/.test(id);

export default defineConfig({
  main: {
    // Portable packages contain only out/: ship the fixed daemon HTTP parser in
    // the main bundle rather than requiring an absent runtime node_modules.
    plugins: [externalizeDepsPlugin({ exclude: [...workspace, "undici"] }), appearanceProof(__dirname)],
    build: {
      rollupOptions: {
        input: resolve(__dirname, "src/main/index.ts"),
        output: { format: "cjs", entryFileNames: "[name].cjs" },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: workspace })],
    build: {
      rollupOptions: {
        // The big alert window (main/ownerAlert.ts) and the other main-drawn windows have their own narrow preloads.
        input: { index: resolve(__dirname, "src/preload/index.ts"), ownerAlert: resolve(__dirname, "src/preload/ownerAlert.ts"), deskPet: resolve(__dirname, "src/preload/deskPet.ts"), presenter: resolve(__dirname, "src/preload/presenter.ts"), voiceMedia: resolve(__dirname, "src/preload/voiceMedia.ts") },
        // Sandboxed preloads must be CommonJS.
        output: { format: "cjs", entryFileNames: "[name].cjs" },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    plugins: [bundledPortraitStarter(resolve(__dirname, "src/renderer")), react(), tailwindcss(), {
      name: "dev-renderer-hmr-csp",
      apply: "serve",
      transformIndexHtml: html => html.replace("connect-src 'self'", "connect-src 'self' ws://localhost:*"),
    }],
    resolve: {
      alias: { "@": resolve(__dirname, "src/renderer/src") },
    },
    build: {
      // pdf.js CMaps / fonts / wasm (lib/pdfjs.ts) stay separate files, read only when a PDF needs one.
      assetsInlineLimit: (file: string) => (/[\\/]pdfjs-dist[\\/]/.test(file) ? false : katexFontInlineLimit(file)),
      rollupOptions: {
        plugins: [{
          name: "exclude-preview-mocks",
          generateBundle(_, bundle) {
            // Check what survived tree shaking, including mock files emitted as URL assets.
            for (const output of Object.values(bundle)) {
              const files = output.type === "asset"
                ? output.originalFileNames.map((name) => resolve(__dirname, "src/renderer", name))
                : Object.keys(output.modules).filter((id) => output.modules[id]!.renderedLength > 0);
              const leaked = files.find((id) => isPreviewMock(id.split("?", 1)[0]!));
              if (leaked) this.error(`Preview mock in ${output.fileName}: ${leaked}`);
            }
          },
        }],
        input: { index: resolve(__dirname, "src/renderer/index.html"), ownerAlert: resolve(__dirname, "src/renderer/owner-alert.html"), deskPet: resolve(__dirname, "src/renderer/desk-pet.html"), presenter: resolve(__dirname, "src/renderer/presenter.html"), voiceMedia: resolve(__dirname, "src/renderer/voice-media.html") },
        // The preview mocks (dev/, modules/<id>/mock.ts and its mock.<name>.ts files) only run from installMockBridge(),
        // which bridge.ts calls under import.meta.env.DEV: declare them side-effect free so a
        // production build drops them entirely (their top-level data would otherwise be kept).
        treeshake: { moduleSideEffects: (id) => !isPreviewMock(id) },
      },
    },
  },
});
