import type { SideTabInfo } from "../modules/slots";
import { findPage, visibleTabs, type SideLayout, type SideViewContext } from "./sideLayout";

export interface Facts { tabs: number; running: number; pending: number; unread: number }
export interface Totals { pending: number; running: number }

export function pageFacts(layout: SideLayout, pageId: string, context: SideViewContext,
  tabInfo: Record<string, SideTabInfo>, totals: ReadonlyMap<string, Totals>, news: boolean): Facts {
  const page = findPage(layout, pageId);
  const result = { tabs: 0, running: 0, pending: 0, unread: 0 };
  for (const card of page?.cards ?? []) {
    for (const id of visibleTabs(layout, card, context)) {
      const kind = layout.instances[id]!.kind;
      const info = tabInfo[id];
      const count = totals.get(kind);
      result.tabs++;
      result.running += count?.running ?? Number(!!info?.busy);
      // WhatsApp's number is unread messages. Other attention badges
      // represent pending items. A tab's unread dot counts once.
      if (kind === "whatsapp.web") result.unread += info?.attention ?? Number(!!info?.unread);
      else {
        result.unread += Number(!!info?.unread);
        result.pending += count?.pending ?? info?.attention ?? 0;
      }
    }
  }
  if (news && !result.unread && !result.pending) result.unread = 1;
  return result;
}

const LETTERS = "ASDFGHJKLQWERTYUIOPZXCVBNM";
export function letterKey(index: number, total: number): string {
  if (total <= LETTERS.length || index < LETTERS.length - 1) return LETTERS[index]!;
  // The last key becomes a prefix only on a very busy screen.
  const next = index - LETTERS.length + 1;
  return "M" + letterKey(next, total - LETTERS.length + 1);
}
