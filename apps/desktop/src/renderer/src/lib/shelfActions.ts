// Shelf actions (owner 2026-12-02: 「Shelf 里有百度网盘为啥没有 WhatsApp」): a tile on the empty Shelf's launch page that
// runs something instead of opening a component of its own — WhatsApp's tile opens / focuses the owner's WhatsApp
// browser tab (or starts 打开 WhatsApp's binding), not a page of its own. A built-in module registers one while it is on
// (like lib/serviceOpeners) and the tile goes with the module. Not part of the module contract: `side.component`
// launchers stay the way third-party modules add a Shelf tile.
// Everywhere 百度网盘's launcher shows, an action shows too (owner 2026-12-02): the empty Shelf, the title bar's ＋ menu
// and pinned launchers, the empty column's menu, 「＋ 打开 Shelf」 and Ctrl+T. Pinning one puts a button in the title bar
// that runs it (no badge, never 按下: it has no card); it has no 「新…」.
import type { ComponentType } from "react";
import { create } from "zustand";
import type { MessageKey } from "../i18n";
import type { ModuleServices } from "../modules/slots";

export interface ShelfAction {
  id: string;
  titleKey: MessageKey;
  Icon: ComponentType<{ size?: number; "aria-hidden"?: boolean | "true" }>;
  /** The empty Shelf's section, as `side.component` launchers declare it; "page" = among the 页面 tiles. */
  category: "content" | "tool" | "page";
  /**
   * Launcher kinds this tile stands in for (owner 2026-12-04, trimming the empty Shelf): while the action shows they are
   * left out of the launchers (e.g. 项目 opens the 项目页, so the projects list's page tile goes; the list stays reachable
   * from the 项目页's picker and ⌘K).
   */
  replaces?: readonly string[];
  /** Among the section's launchers (`launcher.order`). */
  order: number;
  /** False = no tile now (e.g. this desktop has no WhatsApp watcher). Read when the launch page draws. */
  available?(): boolean;
  /** `side.open` places as any open does (an existing tab is shown where it is, not copied into this page). */
  run(side: Pick<ModuleServices["side"], "open">): unknown;
}

/** The launcher kind of an action (lib/sideMenus `launchable`): never a component id (those carry no colon). */
export const SHELF_ACTION_PREFIX = "action:";

export const useShelfActions = create<{ actions: readonly ShelfAction[] }>(() => ({ actions: [] }));

/** Register while the owning module runs; the returned function removes it (only that registration). */
export function registerShelfAction(action: ShelfAction): () => void {
  useShelfActions.setState((s) => ({ actions: [...s.actions.filter((a) => a.id !== action.id), action] }));
  return () => useShelfActions.setState((s) => ({ actions: s.actions.filter((a) => a !== action) }));
}

/** The actions with a tile now. */
export function shownShelfActions(actions: readonly ShelfAction[]): ShelfAction[] {
  return actions.filter((a) => {
    try {
      return a.available?.() ?? true;
    } catch {
      return false;
    }
  });
}
