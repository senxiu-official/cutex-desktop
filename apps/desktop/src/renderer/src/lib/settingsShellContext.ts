// Inside components/settings/SettingsShell: the sections a page declares (for the nav row) and whether a card's title
// row (with its 保存 / 恢复 actions) stays pinned while its card scrolls by (components/settings/Form Section).
import { createContext, useContext, type ReactNode } from "react";

export interface ShellSectionEntry {
  id: string;
  label: string;
  el: HTMLElement;
}

export interface SettingsShellApi {
  register(entry: ShellSectionEntry): () => void;
}

export const SettingsShellContext = createContext<SettingsShellApi | null>(null);

export function useInSettingsShell(): boolean {
  return useContext(SettingsShellContext) !== null;
}

/**
 * Inside a declared section (components/settings/SettingsShell ShellSection) or a card: the cards in it are not nav
 * items of their own. Outside one, a top-level titled card (components/settings/Form Section) is a nav item by its title.
 */
export const ShellGroupContext = createContext(false);

/**
 * The settings page column's fixed head (components/Page PageBody in shell mode): the page header
 * (components/settings/Form SettingsPage) renders there, above the nav row and the scroller.
 */
export const PageHeadSlotContext = createContext<HTMLElement | null>(null);

/**
 * An optional module's settings section (modules/Outlet SettingsSections): the 「模块 · 名字」 tag that says where it
 * comes from (docs/design/settings-rules.md §7). The section's first titled card shows it after its title (components/
 * settings/Form Section); cards inside that one do not repeat it.
 */
export const ModuleSourceContext = createContext<ReactNode>(null);
