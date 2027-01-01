// 侧栏底部 (owner 2026-12-05 「侧栏最底下东西太多」): what the system rows under the folders become in each mode
// (UiPrefs.sidebarBottom). Pure, so the three modes are unit-tested; components/Sidebar draws the result.
//   separate — 未分组, each host's 独立智能体, 更早的项目 and 快速对话 each on a row (as before).
//   merged   — 更早的项目 folds into the bottom of 未分组 (when there is a 未分组 row); every host's 独立智能体 under
//              one row, a light host sub-header each (only when more than one host has some); 快速对话 unchanged.
//   compact  — 未分组 (with 更早的项目), 独立智能体 and 快速对话 become one row of icon + number at the bottom; one
//              opens in place above it with the merged content. While searching, everything shows as merged.
// Which projects go into 更早的项目 is not decided here (lib/sidebarLayout keeps its rule: starred, open or wanting
// the owner never do).
import type { SidebarBottom } from "./prefs";

export type BottomItem = "ungrouped" | "older" | "independent" | "chats";

export interface BottomInput {
  mode: SidebarBottom;
  /** There is a 未分组 row (folders exist and some projects are in none). */
  ungrouped: boolean;
  older: number;
  /** 独立智能体 groups (one per host) not starred to the top. */
  independentHosts: number;
  chats: number;
  searching: boolean;
}

export interface BottomPlan {
  /** The effective mode (compact shows as merged while searching). */
  mode: SidebarBottom;
  /** 更早的项目 drawn inside 未分组 instead of its own row. */
  olderInUngrouped: boolean;
  /** The hosts' 独立智能体 under one row with host sub-headers. */
  hostLayer: boolean;
  /** compact: the icons of the bottom row, in order. */
  compact: BottomItem[];
}

export function bottomPlan(i: BottomInput): BottomPlan {
  const mode = i.mode === "compact" && i.searching ? "merged" : i.mode;
  if (mode === "separate") return { mode, olderInUngrouped: false, hostLayer: false, compact: [] };
  const olderInUngrouped = i.ungrouped && i.older > 0;
  const hostLayer = i.independentHosts > 1;
  if (mode === "merged") return { mode, olderInUngrouped, hostLayer, compact: [] };
  const compact: BottomItem[] = [];
  if (i.ungrouped) compact.push("ungrouped");
  else if (i.older > 0) compact.push("older");
  if (i.independentHosts > 0) compact.push("independent");
  if (i.chats > 0) compact.push("chats");
  return { mode, olderInUngrouped, hostLayer, compact };
}

/** The merged 独立智能体 row's totals: who is online / running and what wants the owner, over every host. */
export function independentTotals(layouts: readonly { onlineCount: number; runningCount: number; needsYouCount: number }[]): { online: number; running: number; needs: number } {
  return layouts.reduce((t, l) => ({ online: t.online + l.onlineCount, running: t.running + l.runningCount, needs: t.needs + l.needsYouCount }), { online: 0, running: 0, needs: 0 });
}

/**
 * A group that holds the conversation being viewed opens once when the selection moves into it (folded again by
 * hand, it stays folded until the selection leaves and comes back). `was`: whether it held the selection before.
 */
export function opensOnSelect(was: boolean, has: boolean, open: boolean): boolean {
  return has && !was && !open;
}

/** The compact item that holds the conversation being viewed, if any (it opens when the selection moves into it). */
export function compactItemOf(holders: Partial<Record<BottomItem, boolean>>, items: readonly BottomItem[]): BottomItem | null {
  return items.find((i) => holders[i]) ?? null;
}
