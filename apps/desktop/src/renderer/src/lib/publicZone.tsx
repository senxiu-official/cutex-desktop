// 「在公共区打开」 (owner 2026-12-05, 公共区 plan A + across hosts): the one menu item the entries that already have a
// right-click menu put first (report .claude/previews/shelf-public-zone §4: CutexLink, fileMenu, outsideFileMenu, the
// turn summary, the artifact menus, serviceMenu, the Dock, bookmarks, 备忘, delegationMenu, the launchers, the
// title-bar module icons, PA 今天). Each passes its own open; this opens it the usual way, takes the pane that open placed
// or revealed in this window's Shelf (lib/openCapture), and puts it in the 公共区: its page when the pane is alone there, else a page of its
// own, the first of the 公共区. Opened elsewhere (another workspace's Shelf, the system browser): nothing moves.
import { ICONS } from "@cutex-desktop/ui-icons";
import { translate } from "../i18n";
import type { MenuAction } from "./contextMenu";
import { locate, pageToZone, paneToZone, shelfOfPage, type SideLayout } from "./sideLayout";
import { updateLayout } from "./sideLayoutStore";
import { watchOpens } from "./openCapture";
import { currentWindow, inWindow } from "./windowScope";

const MENU_ICON = 14;

/** `layout` with instance `id` in the 公共区 of its Shelf (unchanged when it is there already or not placed). */
export function intoZone(layout: SideLayout, id: string, now: number): SideLayout {
  const at = locate(layout, id);
  const shelf = at ? shelfOfPage(layout, at.page.id) : null;
  if (!at || !shelf || at.page.shared) return layout;
  const alone = at.page.cards.length === 1 && at.card.tabs.length === 1;
  const next = alone ? pageToZone(layout, at.page.id, shelf.id) : paneToZone(layout, { instance: id }, shelf.id, now);
  // A one-off: the kind's remembered page stays as it was.
  return next === layout ? layout : { ...next, overrides: layout.overrides };
}

/**
 * Opens with `open`, then moves what it opened into the 公共区: the instance the side service says this open placed or
 * revealed in this window's Shelf (lib/openCapture), never one guessed from the layout — another window's activation or
 * this window's own meanwhile is not it (external review 2026-12-06, D1). `open` returning a promise: what it opened
 * by the time it settles; else (an entry that drops its promise) the first open within `waitMs`. Failed, or opened
 * elsewhere (another workspace's Shelf, another window, the system browser): nothing moves.
 */
export async function openInZone(open: () => unknown, waitMs = 3000): Promise<void> {
  const win = currentWindow();
  const watch = watchOpens(win);
  try {
    const result = open();
    const pending = !!result && typeof (result as { then?: unknown }).then === "function";
    if (pending) await Promise.resolve(result).catch(() => {});
    const id = watch.opened() ?? (pending ? null : await watch.wait(waitMs));
    if (id) inWindow(win, () => updateLayout((l) => intoZone(l, id, Date.now())));
  } finally {
    watch.stop();
  }
}

/** The menu item: 「在公共区打开」, first in the entry's own right-click menu. */
export function openInZoneEntry(open: () => unknown): MenuAction {
  const Icon = ICONS.openSide;
  return { label: translate("shelf.zone.open"), icon: <Icon size={MENU_ICON} />, onSelect: () => void openInZone(open) };
}
