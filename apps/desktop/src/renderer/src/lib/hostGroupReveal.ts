// A link to one host group (a host card's group tag; long lists batch 2, review 2026-12-19): a group among the first five is
// on the 主机 page's 分组 card; any other opens 分组 › 全部, which turns to the group's page and scrolls to its row (once
// per link: `n` counts the requests).
import { create } from "zustand";
import { ON_PAGE } from "./listPages";

export const useHostGroupReveal = create<{ id: string | null; n: number }>(() => ({ id: null, n: 0 }));

/** True when the group's row is on the card (its index in your order is below ON_PAGE). */
export const groupOnCard = (index: number) => index >= 0 && index < ON_PAGE;

/** Ask 分组 › 全部 to show this group (the caller opens the sub-page). */
export function revealHostGroup(id: string): void {
  useHostGroupReveal.setState((s) => ({ id, n: s.n + 1 }));
}
