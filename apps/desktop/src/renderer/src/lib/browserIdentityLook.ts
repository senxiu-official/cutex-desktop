// How a 浏览器身份 looks (owner 2026-12-02): its colour — a theme preset (light / dark pairs in styles.css) or the owner's own
// `#rrggbb`, kept readable by clamping its lightness per theme (--identity-l-min / --identity-l-max) — and its mark: the
// initial, an icon of the folders' set (lib/folderIcons; owner 2026-12-03, one icon set) or one of the first version's,
// or the owner's picture (a small data URL from main). Core (no browser-module import), so Settings → 个人助理 draws the
// same marks as the browser.
import { Building, Gamepad2, House, User, type LucideIcon } from "lucide-react";
import { FOLDER_ICON_BY_ID } from "./folderIcons";
import { isBrowserIdentityPreset, type BrowserIdentityColor, type BrowserIdentityIcon } from "../../../shared/browserIdentity";

/** The CSS colour of an identity; undefined = untinted (the default 个人 until the owner gives it a colour). */
export function browserIdentityCss(color: BrowserIdentityColor | null | undefined): string | undefined {
  if (!color) return undefined;
  if (isBrowserIdentityPreset(color)) return `var(--identity-${color})`;
  return `oklch(from ${color} clamp(var(--identity-l-min), l, var(--identity-l-max)) c h)`;
}

const LEGACY_ICONS: Readonly<Record<string, LucideIcon>> = { user: User, house: House, building: Building, "gamepad-2": Gamepad2 };

/** The lucide icon of an identity's icon id (null: not one this build draws, so the initial shows). */
export function browserIdentityIcon(id: BrowserIdentityIcon | string): LucideIcon | null {
  return FOLDER_ICON_BY_ID.get(id) ?? LEGACY_ICONS[id] ?? null;
}
