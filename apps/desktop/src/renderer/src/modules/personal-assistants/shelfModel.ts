// The 今日 Shelf (owner 2026-11-29, review pa-shelf-redesign): one right view for an assistant. Its tabs lie flat when
// they fit (owner 2026-11-29: 「我觉得完全可以平铺出来」): 今日 · 项目 · 请求 · 定期任务 · 笔记 · 设置 · 权限 · 历史; a
// narrower tab row groups the last six under 管理 with a second row (`flatShelfTabs`). The selected tab is one state
// either way (设置 flat = 管理 › 设置). This file: which tab is shown (kept here so the header, the title-bar popover
// and the sidebar can open a given tab), the last management tab (the header's 管理 and an old 「manage」 open go
// back to it) and the quick-add target. Non-component exports only (Fast Refresh).
// À LA UNE (owner 2026-11-29) shows the same tabs in the main area too; the right side and the main area each keep their
// own tab, filters and quick-add (`useMainShelf`), the components reading the one of their place (`ShelfStoreContext`).
import { createContext, useCallback, useContext } from "react";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import type { TemplateFocus } from "./detailTabs";
import { services } from "../app";
import { rightKindNow } from "./todayModel";

export type ManageTab = "templates" | "notes" | "settings" | "grants" | "contacts" | "history";
export const MANAGE_TABS: readonly ManageTab[] = ["templates", "notes", "settings", "grants", "contacts", "history"];
/**
 * `progress` (进展, owner 2026-12-17): the 「{{agent}}」 page's status panels, a tab only where that page draws this
 * surface for the assistant's own conversation (`progressTabs`); anywhere else it shows as 今日.
 */
export type ShelfTab = "today" | "progress" | "projects" | "requests" | ManageTab;
export const SHELF_TABS: readonly ShelfTab[] = ["today", "projects", "requests", ...MANAGE_TABS];
/** The tabs with 进展 (second, after 今日 — the owner's default 2026-12-17). */
export const PROGRESS_SHELF_TABS: readonly ShelfTab[] = ["today", "progress", "projects", "requests", ...MANAGE_TABS];
/** The tab a surface shows: 进展 only where it has one. */
export const shownShelfTab = (tab: ShelfTab, hasProgress: boolean): ShelfTab => (tab === "progress" && !hasProgress ? "today" : tab);
/** What an entry asks for: a tab, or 「manage」 (the former 管理 tab: its section `manage`, else the last one shown). */
export type ShelfTarget = ShelfTab | "manage";
export const isManageTab = (tab: string): tab is ManageTab => (MANAGE_TABS as readonly string[]).includes(tab);
/** What the quick-add box writes: a reminder (cutex alarm), a note (备忘), a 定期任务, or a message to the assistant. */
export type QuickKind = "reminder" | "note" | "template" | "ask";
export type RequestFilter = "decide" | "open" | "done";

interface ShelfState {
  tab: ShelfTab;
  /** The last management tab shown (定期任务 … 历史). */
  manage: ManageTab;
  requests: RequestFilter;
  /** Only this project's requests (the 项目 tab's 看请求). */
  project: string | null;
  quick: QuickKind;
  /** A 待你确认 request an entry asked for (Ctrl+K, the title-bar popover): its row opens as the card. */
  focusRequest: string | null;
  /** Bumped to focus the quick-add box (an entry 「添加提醒…」). */
  focusQuick: number;
  /** 今日's 完整议程 shown in place (the former page's 议程: today's due requests, calendar, reminders, runs). */
  agenda: boolean;
  /** A 定期任务 to show first on 定期任务 (an owner notice's 打开定期任务), for that assistant. */
  templateFocus: (TemplateFocus & { hostId: string; assistantId: string }) | null;
}

const initialShelf = (): ShelfState => ({ tab: "today", manage: "templates", requests: "decide", project: null, quick: "reminder", focusQuick: 0, focusRequest: null, agenda: false, templateFocus: null });
/** The right side's À LA UNE (the conversation's Shelf; the entries below open it). */
export const usePaShelf = create<ShelfState>(initialShelf);
/** The main area's À LA UNE (the 个人助理 page's place): its own tab and filters. */
export const useMainShelf = create<ShelfState>(initialShelf);
export type ShelfStore = UseBoundStore<StoreApi<ShelfState>>;
/** The store of the place a component is drawn in (À LA UNE provides it; the right side's by default). */
export const ShelfStoreContext = createContext<ShelfStore>(usePaShelf);

/** Reads the shelf state of the component's place. */
export function useShelf<T>(pick: (s: ShelfState) => T): T {
  return useContext(ShelfStoreContext)(pick);
}

export type ShelfPatch = Partial<Omit<ShelfState, "tab">> & { tab?: ShelfTarget };

/** Changes the shelf state of the component's place. */
export function useSetShelf(): (patch: ShelfPatch) => void {
  const store = useContext(ShelfStoreContext);
  return useCallback((patch: ShelfPatch) => setShelfIn(store, patch), [store]);
}

/** The tab an entry's target shows: 「manage」 → its section, else the last management tab. */
export function shelfTabFor(target: ShelfTarget, manage: ManageTab | undefined, last: ManageTab): ShelfTab {
  return target === "manage" ? (manage ?? last) : target;
}

function patchState(store: ShelfStore, patch: ShelfPatch): Partial<ShelfState> {
  const { tab, ...rest } = patch;
  if (tab === undefined) return rest;
  const next = shelfTabFor(tab, rest.manage, store.getState().manage);
  return { ...rest, tab: next, ...(isManageTab(next) ? { manage: next } : {}) };
}

export function setShelfIn(store: ShelfStore, patch: ShelfPatch): void {
  store.setState(patchState(store, patch));
}

/** The right side's shelf state. */
export function setShelf(patch: ShelfPatch): void {
  setShelfIn(usePaShelf, patch);
}

/** Shows the 今日 Shelf on a tab (the conversation's right view — the 「{{agent}}」 page beside the assistant's own). */
export function openShelf(tab: ShelfTarget, patch: Partial<Omit<ShelfState, "tab">> = {}): void {
  setShelf({ ...patch, tab });
  void services.panes.open(rightKindNow(), {}, { focus: true });
}

/** Hysteresis (px) of the flat ↔ grouped switch: back to flat only with this much room to spare, so it doesn't flicker. */
export const FLAT_TABS_SLACK = 24;

/**
 * Whether the nine tabs lie flat (owner 2026-11-29): when their natural widths (`need`) fit the tab row (`width`);
 * else 今日 · 项目 · 请求 · 管理 with the management tabs as a second row. Unmeasured (width 0): flat.
 */
export function flatShelfTabs(wasFlat: boolean, need: number, width: number, slack = FLAT_TABS_SLACK): boolean {
  if (width <= 0 || need <= 0) return wasFlat;
  return wasFlat ? need <= width : need <= width - slack;
}

/**
 * The grouped row (今日 · 进展 · 项目 · 请求 · 管理) when it still does not fit (Astra review of 1c05ebf31 §2: English at
 * ~328 px cut 「Manage」 off): it wraps, so every entry, 管理 included, stays on screen and clickable.
 */
export type ShelfTabsMode = "flat" | "grouped" | "wrap";
export function shelfTabsMode(wasFlat: boolean, need: number, groupedNeed: number, width: number): ShelfTabsMode {
  if (flatShelfTabs(wasFlat, need, width)) return "flat";
  return width > 0 && groupedNeed > width ? "wrap" : "grouped";
}

export function openQuickAdd(kind: QuickKind): void {
  openShelf("today", { quick: kind, focusQuick: usePaShelf.getState().focusQuick + 1 });
}
