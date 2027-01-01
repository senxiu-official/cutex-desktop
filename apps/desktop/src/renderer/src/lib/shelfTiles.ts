// Which launchers the empty Shelf's launch page shows as tiles (owner 2026-12-04: 「可以，你先做吧」 — trim the page).
// A few launchers the owner rarely uses start hidden; any tile can be hidden (right-click → 从启动页隐藏) and brought back
// (「已隐藏 N 个 · 管理」). Hidden tiles stay launchers: the title bar's ＋ menu, Ctrl+T and ⌘K still offer them.
// Only the owner's differences from the default are stored (ui prefs `shelfTilesHidden`), so a later default applies.
import { getUiPrefs, setUiPref } from "./prefs";

/** Hidden until shown: 全部批注, 备忘, 工作流 (kinds: component ids and `page:<page>`). */
export const DEFAULT_HIDDEN_TILES: readonly string[] = ["notes.list", "bookmarks.list", "page:workflows.page"];

export function isTileHidden(kind: string, choices: Readonly<Record<string, boolean>>): boolean {
  return choices[kind] ?? DEFAULT_HIDDEN_TILES.includes(kind);
}

/** `choices` with `kind` hidden or shown; a choice equal to the default is not stored. */
export function withTileHidden(choices: Readonly<Record<string, boolean>>, kind: string, hidden: boolean): Record<string, boolean> {
  const { [kind]: _old, ...rest } = choices;
  return hidden === DEFAULT_HIDDEN_TILES.includes(kind) ? rest : { ...rest, [kind]: hidden };
}

export function setTileHidden(kind: string, hidden: boolean): void {
  setUiPref("shelfTilesHidden", withTileHidden(getUiPrefs().shelfTilesHidden, kind, hidden));
}

/** Show these tiles again (「全部显示」). */
export function showTiles(kinds: readonly string[]): void {
  let next = getUiPrefs().shelfTilesHidden;
  for (const kind of kinds) next = withTileHidden(next, kind, false);
  setUiPref("shelfTilesHidden", next);
}
