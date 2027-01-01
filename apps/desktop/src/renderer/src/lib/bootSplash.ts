// 启动图标 (owner 2026-12-19: 「做一个小的开启图标，只要 App 图标，在加载所有东西之前」): index.html carries only the app
// icon on the window's colour until React's first render replaces #root's contents; public/boot-splash.js, run before
// the bundle, applies what the last run kept here (the chosen 外观 → 应用图标 style's picture, the window colour of each
// light / dark), so the first frame matches the owner's theme and icon. Nothing here is on the start path.
//
// Review of 52cc48c62: the colour is kept per scheme with the palette it was taken under, so 跟随系统 after the OS
// switched while the app was closed picks the matching one (or none: the page's own colours); the picture is checked
// as a real PNG within a size limit on write and at start, kept for the style it was taken of, and replaced as soon as
// the style changes.
import { DEFAULT_APP_ICON } from "../../../shared/appIcons";
import { appIconLook, loadAppIcon, subscribeAppIcon } from "./appIcon";

/** What public/boot-splash.js shows before the bundle loads: the chosen style's 256 px picture (none: the default's). */
export const BOOT_ICON_KEY = "cutex-desktop.bootIcon";
/** The style that picture is of; boot-splash.js uses it only while it is still the chosen one (lib/appIcon's key). */
export const BOOT_STYLE_KEY = "cutex-desktop.bootIconStyle";
/** Per scheme: `<#rrggbb> <palette>`, the window colour (TitleBar's `--win`) and that scheme's palette setting then. */
export const BOOT_BACKGROUND_KEYS = { light: "cutex-desktop.bootBackground.light", dark: "cutex-desktop.bootBackground.dark" } as const;
/** The palette settings (lib/theme) the colour depends on; boot-splash.js reads the same keys. */
const PALETTE_KEYS = { light: "cutex-desktop.lightPalette", dark: "cutex-desktop.darkPalette" } as const;
/** 52cc48c62's single colour (any scheme): removed on the next write. */
const OLD_BACKGROUND_KEY = "cutex-desktop.bootBackground";
/** The kept picture's limit as a data URL (the largest bundled 256 px style is ~98 k characters). */
export const BOOT_ICON_MAX = 200_000;

const PNG_PREFIX = "data:image/png;base64,";

/**
 * A PNG data URL within the limit whose bytes start with the PNG signature and an IHDR chunk; boot-splash.js runs the
 * same check before it uses a kept picture (test/bootSplash.test.ts runs both on the same inputs).
 */
export function validBootIcon(url: unknown): url is string {
  if (typeof url !== "string" || url.length > BOOT_ICON_MAX || url.indexOf(PNG_PREFIX) !== 0) return false;
  const data = url.slice(PNG_PREFIX.length);
  if (data.length < 24 || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  let head: string;
  try {
    head = atob(data.slice(0, 24));
  } catch {
    return false;
  }
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < sig.length; i++) if (head.charCodeAt(i) !== sig[i]) return false;
  return head.slice(12, 16) === "IHDR";
}

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** Keep the window colour of the scheme now in effect, with that scheme's palette setting (a 6-digit hex colour only). */
export function rememberBootBackground(scheme: "light" | "dark", color: string): void {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return;
  const value = `${color.toLowerCase()} ${read(PALETTE_KEYS[scheme]) ?? ""}`;
  try {
    if (localStorage.getItem(BOOT_BACKGROUND_KEYS[scheme]) !== value) localStorage.setItem(BOOT_BACKGROUND_KEYS[scheme], value);
    localStorage.removeItem(OLD_BACKGROUND_KEY);
  } catch {
    // storage off: the window colour main paints
  }
}

const forget = () => {
  try {
    localStorage.removeItem(BOOT_ICON_KEY);
    localStorage.removeItem(BOOT_STYLE_KEY);
  } catch {
    // storage off
  }
};

/**
 * Keep the start-up icon (index.html, owner 2026-12-19) in step with the style: the default style needs nothing (the
 * page carries it), another style's picture is kept as a data URL for the next start. Follows every change at once
 * (subscribed now); the first check runs when the browser is idle after start. A kept picture that fails the check is
 * read again. `load` is the picture's bytes (tests stand in); `later` schedules the first check.
 */
export function rememberBootIcon(
  load: (url: string) => Promise<Blob> = async (url) => (await fetch(url)).blob(),
  later: (run: () => void) => void = (run) => (typeof requestIdleCallback === "function" ? void requestIdleCallback(run, { timeout: 3000 }) : void setTimeout(run, 0)),
): () => void {
  let token = 0;
  let stopped = false;
  const sync = () => {
    if (stopped) return;
    const id = loadAppIcon();
    const mine = ++token;
    if (id === DEFAULT_APP_ICON) return forget();
    if (read(BOOT_STYLE_KEY) === id && validBootIcon(read(BOOT_ICON_KEY))) return;
    // The style changed: the old picture goes now (boot-splash.js would skip it anyway), the new one when read.
    forget();
    void load(appIconLook(id).url(256)).then((blob) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    })).then((url) => {
      // A later change wins; only a real PNG within the limit is kept.
      if (stopped || mine !== token || !validBootIcon(url)) return;
      try {
        localStorage.setItem(BOOT_ICON_KEY, url);
        localStorage.setItem(BOOT_STYLE_KEY, id);
      } catch {
        forget();
      }
    }).catch(() => {});
  };
  const off = subscribeAppIcon(sync);
  later(sync);
  return () => {
    stopped = true;
    off();
  };
}
