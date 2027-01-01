// @vitest-environment jsdom
// 启动图标 (owner 2026-12-19): the main window's page carries only the app icon until the app's first frame; a classic
// same-origin script swaps in what the last run kept. No new page, no network. Review of 52cc48c62: the colour is kept
// per light / dark (跟随系统 after an OS switch picks the matching one), the picture must be a real PNG within a limit
// and the chosen style's, a bad kept picture heals, and a style change is kept at once.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/bridge", () => ({ bridge: {} }));
const { applyAppIcon } = await import("../src/renderer/src/lib/appIcon");
const { BOOT_BACKGROUND_KEYS, BOOT_ICON_KEY, BOOT_ICON_MAX, BOOT_STYLE_KEY, rememberBootBackground, rememberBootIcon, validBootIcon } = await import("../src/renderer/src/lib/bootSplash");
const { DEFAULT_APP_ICON } = await import("../src/shared/appIcons");

const renderer = join(__dirname, "..", "src", "renderer");
const html = readFileSync(join(renderer, "index.html"), "utf8");
const script = readFileSync(join(renderer, "public", "boot-splash.js"), "utf8");
const flush = () => new Promise((r) => setTimeout(r, 0));
const pngBytes = readFileSync(join(__dirname, "..", "resources", "icons", "icon-16.png"));
const PNG = `data:image/png;base64,${pngBytes.toString("base64")}`;
// A GIF labelled as PNG (the review's case), a truncated PNG, garbage and an oversized picture.
const GIF_AS_PNG = `data:image/png;base64,${Buffer.from("GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04", "latin1").toString("base64")}`;
const TRUNCATED = `data:image/png;base64,${pngBytes.subarray(0, 12).toString("base64")}`;
const ZEROS = "data:image/png;base64,AAAA";
const NOT_BASE64 = "data:image/png;base64,<script>alert(1)</script>==";
const HUGE = `data:image/png;base64,${pngBytes.subarray(0, 24).toString("base64")}${"A".repeat(BOOT_ICON_MAX)}`;

const SPLASH = `<div id="boot-splash"><img id="boot-splash-icon" src="./boot-icon.png"></div>`;
function runScript(osDark = false) {
  document.body.innerHTML = SPLASH;
  const media = vi.spyOn(window, "matchMedia").mockImplementation((q: string) => ({ matches: q.includes("dark") && osDark, media: q }) as MediaQueryList);
  try {
    new Function(script)();
  } finally {
    media.mockRestore();
  }
  return { splash: document.getElementById("boot-splash")!, img: document.getElementById("boot-splash-icon") as HTMLImageElement };
}

beforeEach(() => {
  localStorage.clear();
  applyAppIcon(DEFAULT_APP_ICON);
  // jsdom has no matchMedia: a stand-in the tests replace.
  if (!window.matchMedia) (window as { matchMedia?: unknown }).matchMedia = (q: string) => ({ matches: false, media: q });
});

describe("start-up icon", () => {
  it("sits inside #root (React's first render replaces it), the bundled default picture, then the classic script before the bundle", () => {
    document.documentElement.innerHTML = html.replace(/^<!doctype html>/i, "");
    const root = document.getElementById("root")!;
    const img = root.querySelector<HTMLImageElement>("#boot-splash #boot-splash-icon")!;
    expect(img.getAttribute("src")).toBe("./boot-icon.png");
    expect(img.getAttribute("alt")).toBe("");
    // Nothing but the icon: no text, no progress, no animation.
    expect(root.textContent!.trim()).toBe("");
    expect(root.querySelector("#boot-splash")!.getAttribute("style")).not.toMatch(/animation|transition/);
    const scripts = [...document.querySelectorAll("script")];
    expect(scripts.map((s) => [s.getAttribute("src"), s.getAttribute("type")])).toEqual([["./boot-splash.js", null], ["./src/main.tsx", "module"]]);
    // The page's CSP is unchanged: same-origin scripts only.
    expect(html).toContain("script-src 'self' cutex-module:;");
  });

  it("the default picture is the default style's own 128 px file; the script fetches nothing and survives storage being off", () => {
    expect(readFileSync(join(renderer, "public", "boot-icon.png")).equals(readFileSync(join(__dirname, "..", "resources", "icons", "icon-128.png")))).toBe(true);
    expect(script).not.toMatch(/fetch|XMLHttpRequest|import\(|https?:/);
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("off"); });
    expect(() => runScript()).not.toThrow();
    expect(document.getElementById("boot-splash-icon")!.getAttribute("src")).toBe("./boot-icon.png");
    get.mockRestore();
  });
});

describe("review P2: the colour per light / dark (跟随系统 after an OS switch while closed)", () => {
  it("keeps each scheme's colour with its palette; drops the old single colour", () => {
    localStorage.setItem("cutex-desktop.bootBackground", "#f1f1f3");
    localStorage.setItem("cutex-desktop.lightPalette", "paper");
    rememberBootBackground("light", "#EFEDE5");
    rememberBootBackground("dark", "#0e0e0f");
    rememberBootBackground("dark", "red; x");
    expect(localStorage.getItem(BOOT_BACKGROUND_KEYS.light)).toBe("#efede5 paper");
    expect(localStorage.getItem(BOOT_BACKGROUND_KEYS.dark)).toBe("#0e0e0f ");
    expect(localStorage.getItem("cutex-desktop.bootBackground")).toBeNull();
  });

  it("跟随系统: the OS's scheme now picks its colour, both ways; none kept for it = the page's own colours", () => {
    rememberBootBackground("light", "#f1f1f3");
    expect(runScript(true).splash.style.background).toBe("");
    rememberBootBackground("dark", "#0e0e0f");
    expect(runScript(true).splash.style.background).toBe("rgb(14, 14, 15)");
    expect(runScript(false).splash.style.background).toBe("rgb(241, 241, 243)");
  });

  it("a fixed theme keeps its own colour whatever the OS; a palette changed since is not used", () => {
    rememberBootBackground("light", "#f1f1f3");
    rememberBootBackground("dark", "#0e0e0f");
    localStorage.setItem("cutex-desktop.theme", "light");
    expect(runScript(true).splash.style.background).toBe("rgb(241, 241, 243)");
    localStorage.setItem("cutex-desktop.lightPalette", "mist");
    expect(runScript(true).splash.style.background).toBe("");
    localStorage.setItem(BOOT_BACKGROUND_KEYS.dark, "url(x) ");
    localStorage.setItem("cutex-desktop.theme", "dark");
    expect(runScript().splash.style.background).toBe("");
  });
});

describe("review P2: only a real PNG within the limit; a bad kept picture heals", () => {
  const cases: [string, string, boolean][] = [
    ["a real PNG", PNG, true],
    ["a GIF labelled PNG", GIF_AS_PNG, false],
    ["truncated", TRUNCATED, false],
    ["zero bytes", ZEROS, false],
    ["not base64", NOT_BASE64, false],
    ["over the limit", HUGE, false],
    ["another type", "data:image/svg+xml;base64,PHN2Zy8+", false],
  ];
  it.each(cases)("%s: the app's check and the start script agree", (_name, url, ok) => {
    expect(validBootIcon(url)).toBe(ok);
    applyAppIcon("oil");
    localStorage.setItem(BOOT_STYLE_KEY, "oil");
    localStorage.setItem(BOOT_ICON_KEY, url);
    expect(runScript().img.getAttribute("src")).toBe(ok ? url : "./boot-icon.png");
  });

  it("a kept picture that fails to decode at start: the default comes back and the cache goes", () => {
    applyAppIcon("oil");
    localStorage.setItem(BOOT_STYLE_KEY, "oil");
    localStorage.setItem(BOOT_ICON_KEY, PNG);
    const { img } = runScript();
    expect(img.getAttribute("src")).toBe(PNG);
    img.dispatchEvent(new Event("error"));
    expect(img.getAttribute("src")).toBe("./boot-icon.png");
    expect(localStorage.getItem(BOOT_ICON_KEY)).toBeNull();
    expect(localStorage.getItem(BOOT_STYLE_KEY)).toBeNull();
  });

  it("the same style with a bad kept picture is read again (no same-style skip); a GIF read is not kept", async () => {
    applyAppIcon("oil");
    localStorage.setItem(BOOT_STYLE_KEY, "oil");
    localStorage.setItem(BOOT_ICON_KEY, ZEROS);
    let bytes: Uint8Array = pngBytes;
    const load = vi.fn(async () => new Blob([bytes as BlobPart], { type: "image/png" }));
    const stop = rememberBootIcon(load, (run) => run());
    await vi.waitFor(() => expect(localStorage.getItem(BOOT_ICON_KEY)).toBe(PNG));
    expect(load).toHaveBeenCalledTimes(1);
    stop();
    localStorage.clear();
    applyAppIcon("ink");
    bytes = Buffer.from(GIF_AS_PNG.slice(22), "base64");
    const stop2 = rememberBootIcon(load, (run) => run());
    await flush(); await flush();
    expect(localStorage.getItem(BOOT_ICON_KEY)).toBeNull();
    stop2();
  });
});

describe("review P3: the kept picture follows the chosen style", () => {
  it("a style change is kept at once (before the idle first check); the default keeps nothing", async () => {
    let idle: (() => void) | null = null;
    const load = vi.fn(async () => new Blob([pngBytes as BlobPart], { type: "image/png" }));
    const stop = rememberBootIcon(load, (run) => { idle = run; });
    applyAppIcon("oil");
    await vi.waitFor(() => expect(localStorage.getItem(BOOT_STYLE_KEY)).toBe("oil"));
    expect(localStorage.getItem(BOOT_ICON_KEY)).toBe(PNG);
    // Same style again: not read again.
    idle!();
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    applyAppIcon(DEFAULT_APP_ICON);
    expect(localStorage.getItem(BOOT_ICON_KEY)).toBeNull();
    stop();
  });

  it("first start after an upgrade (a style chosen, nothing kept yet): the idle check keeps it", async () => {
    applyAppIcon("oil");
    let idle: (() => void) | null = null;
    const stop = rememberBootIcon(async () => new Blob([pngBytes as BlobPart], { type: "image/png" }), (run) => { idle = run; });
    expect(localStorage.getItem(BOOT_ICON_KEY)).toBeNull();
    idle!();
    await vi.waitFor(() => expect(localStorage.getItem(BOOT_STYLE_KEY)).toBe("oil"));
    stop();
  });

  it("the start script uses a kept picture only while its style is still the chosen one", () => {
    applyAppIcon("ink");
    localStorage.setItem(BOOT_STYLE_KEY, "oil");
    localStorage.setItem(BOOT_ICON_KEY, PNG);
    expect(runScript().img.getAttribute("src")).toBe("./boot-icon.png");
    applyAppIcon(DEFAULT_APP_ICON);
    localStorage.setItem(BOOT_STYLE_KEY, "oil");
    localStorage.setItem(BOOT_ICON_KEY, PNG);
    expect(runScript().img.getAttribute("src")).toBe("./boot-icon.png");
  });
});
