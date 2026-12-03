// Settings → 外观 → 字体 → 中文字体包 (one row of the 字体 card, owner 2026-11-28) 下载并安装: the button, the progress
// from main's pushes (bar, bytes, 取消), plain-word errors, 继续下载 after an interruption (not after a refused archive),
// the button gone once everything is installed; and picking a pack font that is not downloaded: the download starts,
// the font in use stays, the row shows the progress, then switches by itself; a failure offers 重试, 取消 drops it.
// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { FontPackDownload, FontPackState } from "../src/shared/fontCatalog";

vi.mock("../src/renderer/src/bridge", () => ({ api: {}, bridge: (globalThis as { cutex?: unknown }).cutex ?? {}, onEvent: () => () => {}, cleanIpcMessage: (m: string) => m }));
vi.mock("../src/renderer/src/i18n", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useI18n: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join(",")})` : key), locale: "zh-CN" }),
}));

const g = globalThis as { cutex?: { fontPack: Record<string, unknown> }; IS_REACT_ACT_ENVIRONMENT?: boolean };
const fake = vi.hoisted(() => ({ installed: 0, download: undefined as FontPackDownload | undefined, push: null as ((s: FontPackState) => void) | null, downloads: 0, cancels: 0 }));
let section: typeof import("../src/renderer/src/components/settings/FontPackSettings");
let catalog: typeof import("../src/shared/fontCatalog");
const state = (): FontPackState => ({
  families: catalog.PACK_FONTS.map((e) => ({ id: e.id, installed: fake.installed ? e.faces.length : 0, total: e.faces.length, bytes: 1 })),
  ...(fake.download ? { download: fake.download } : {}),
});
beforeAll(async () => {
  g.IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { FontFace?: unknown }).FontFace = class {};
  Object.defineProperty(document, "fonts", { value: { add: () => {}, delete: () => {} }, configurable: true });
  catalog = await import("../src/shared/fontCatalog");
  g.cutex = {
    fontPack: {
      state: async () => state(),
      import: async () => ({ canceled: true, imported: [], refused: [], state: state() }),
      remove: async () => state(),
      openFolder: async () => {},
      download: async () => { fake.downloads++; return state(); },
      cancelDownload: async () => { fake.cancels++; },
      onState: (l: (s: FontPackState) => void) => { fake.push = l; return () => {}; },
    },
  };
  section = await import("../src/renderer/src/components/settings/FontPackSettings");
}, 30_000);

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});
async function mount(): Promise<HTMLElement> {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(h(section.FontPackRow)));
  return host;
}
const push = async (download: FontPackDownload | undefined, installed = 0) => {
  fake.download = download;
  fake.installed = installed;
  await act(async () => fake.push!(state()));
};
const buttons = (host: HTMLElement) => [...host.querySelectorAll("button")].map((b) => b.textContent ?? "").filter((t) => t.startsWith("appearance.fontPack"));

describe("中文字体包 下载并安装", () => {
  it("offers 下载并安装 first, with 导入字体包… as the fallback, and the pack size in the hint", async () => {
    const host = await mount();
    for (const b of ["appearance.fontPack.download", "appearance.fontPack.import", "appearance.fontPack.openFolder"]) expect(buttons(host)).toContain(b);
    expect(host.querySelector("[data-font-pack-status]")!.textContent).toBe("appearance.fontPack.line.missing(83.8 MiB)");
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "appearance.fontPack.download")!.click());
    expect(fake.downloads).toBe(1);
  });

  it("shows main's progress with a bar and 取消, then 核对 / 安装 without 取消", async () => {
    const host = await mount();
    await push({ phase: "downloading", received: 21_956_608, total: 87_826_432 });
    const bar = host.querySelector("[role=progressbar]")!;
    expect(bar.getAttribute("aria-valuenow")).toBe("25");
    expect(host.textContent).toContain("appearance.fontPack.progress.downloading(20.9 MiB,83.8 MiB)");
    const cancel = [...host.querySelectorAll("button")].find((b) => b.textContent === "appearance.fontPack.cancel")!;
    // While it runs, 下载 / 导入 wait.
    expect([...host.querySelectorAll("button")].find((b) => b.textContent === "appearance.fontPack.download")!.disabled).toBe(true);
    await act(async () => cancel.click());
    expect(fake.cancels).toBe(1);
    await push({ phase: "verifying", received: 87_826_432, total: 87_826_432 });
    expect(host.querySelector("[data-font-pack-download]")!.getAttribute("data-font-pack-download")).toBe("verifying");
    expect(buttons(host)).not.toContain("appearance.fontPack.cancel");
  });

  it("explains a failure in plain words; an interruption offers 继续下载, a refused archive a fresh download", async () => {
    const host = await mount();
    await push({ phase: "failed", received: 31_457_280, total: 87_826_432, error: "network" });
    expect(host.textContent).toContain("appearance.fontPack.error.network");
    expect(buttons(host)).toContain("appearance.fontPack.resume");
    await push({ phase: "failed", received: 87_826_432, total: 87_826_432, error: "mismatch" });
    expect(host.textContent).toContain("appearance.fontPack.error.mismatch");
    expect(buttons(host)).toContain("appearance.fontPack.download");
    expect(buttons(host)).not.toContain("appearance.fontPack.resume");
    await push({ phase: "failed", received: 0, total: 87_826_432, error: "proxyAuth" });
    expect(host.textContent).toContain("appearance.fontPack.error.proxyAuth");
  });

  it("drops the download button once every family is installed", async () => {
    const host = await mount();
    await push(undefined, 1);
    expect(buttons(host)).not.toContain("appearance.fontPack.download");
    expect(host.querySelector("[data-font-pack-status]")!.getAttribute("data-font-pack-status")).toBe("imported");
    expect(buttons(host)).toContain("appearance.fontPack.removeShort");
  });
});

describe("picking a pack font that is not downloaded", () => {
  it("downloads, keeps the current font, shows the progress under the row, then switches", async () => {
    const pack = await import("../src/renderer/src/lib/fontPack");
    const appearance = await import("../src/renderer/src/lib/appearance");
    const rows = await import("../src/renderer/src/components/settings/AppearanceRows");
    pack.resetPackFontPicksForTest();
    await push(undefined, 0);
    const family = catalog.PACK_FONTS[1]!.family;
    const before = appearance.getAppearance().cjkFont;
    const host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root!.render(h(rows.FontRow, { field: "cjkFont", label: "CJK", value: before, fonts: [family], onChange: (v: string) => appearance.setAppearance({ cjkFont: v }) })));
    const downloads = fake.downloads;
    await act(async () => { expect(pack.pickPackFont("cjkFont", family)).toBe(false); });
    expect(fake.downloads).toBe(downloads + 1);
    expect(appearance.getAppearance().cjkFont).toBe(before);
    await push({ phase: "downloading", received: 43_913_216, total: 87_826_432 });
    expect(host.querySelector("[data-font-pack-pick]")!.getAttribute("data-font-pack-pick")).toBe("downloading");
    expect(host.querySelector("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("50");
    // A failure: why, 重试 starts it again.
    await push({ phase: "failed", received: 43_913_216, total: 87_826_432, error: "network" });
    expect(host.querySelector("[data-font-pack-pick]")!.getAttribute("data-font-pack-pick")).toBe("failed");
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "appearance.fontPack.retry")!.click());
    expect(fake.downloads).toBe(downloads + 2);
    // Installed: the row switches and the progress goes.
    await push(undefined, 1);
    expect(appearance.getAppearance().cjkFont).toBe(family);
    expect(host.querySelector("[data-font-pack-pick]")).toBeNull();
  });

  it("an installed pack font or another font is picked at once; 取消 drops the waiting pick", async () => {
    const pack = await import("../src/renderer/src/lib/fontPack");
    pack.resetPackFontPicksForTest();
    await push(undefined, 1);
    expect(pack.pickPackFont("uiFont", catalog.PACK_FONTS[0]!.family)).toBe(true);
    expect(pack.pickPackFont("uiFont", "Inter")).toBe(true);
    await push(undefined, 0);
    expect(pack.pickPackFont("uiFont", catalog.PACK_FONTS[0]!.family)).toBe(false);
    const cancels = fake.cancels;
    pack.dropPackFontPick("uiFont", true);
    expect(fake.cancels).toBe(cancels + 1);
  });
});
