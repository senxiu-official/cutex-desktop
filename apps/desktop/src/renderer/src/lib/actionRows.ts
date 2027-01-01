// The rows components/ActionRows draws from a menu list (kept apart from the component for Fast Refresh).
import type { MenuAction, MenuEntry } from "./contextMenu";

/** The actions of a menu list, submenus opened out (static submenus only; separators and empty rows dropped). */
export function actionRows(entries: readonly MenuEntry[]): MenuAction[] {
  const out: MenuAction[] = [];
  for (const e of entries) {
    if (!e || typeof e !== "object") continue;
    if (Array.isArray(e.submenu)) out.push(...actionRows(e.submenu));
    else if (!e.submenu && !e.note) out.push(e);
  }
  return out;
}
