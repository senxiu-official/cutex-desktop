// 返回上一页 for the Shelves (lib/shelfHistory: the model): records each Shelf's stops as the owner moves on, per window and
// per focused conversation (each conversation has its own Shelf), and shows them again on back — the header's ←
// (components/side/ShelfBack), Alt+← with focus in a Shelf, the mouse's back button over one. A Shelf that closes
// forgets its stops; switching conversations is not a move (the other conversation's Shelf keeps its own). The
// Settings Shelf has one list of its own, emptied when it closes. In memory only.
import { create } from "zustand";
import { translate } from "../i18n";
import { beforeProfileExit, useSettingsShelf, openSettingsShelf, closeSettingsShelf } from "./settingsShelf";
import { setSettingsHost, settingsHostChoice, subscribeSettingsHost } from "./settingsHost";
import { liveConversation, updateLayout, useConvShelfVersion, useSide, type SideStoreState } from "./sideLayoutStore";
import { findPage, findShelf, shelvesOf, type SideLayout } from "./sideLayout";
import { pageLabel } from "./sideActions";
import { sideRegistry } from "./sideComponents";
import { queryAppWindows } from "./appWindowSet";
import { currentWindow, windowStore, type WindowKey } from "./windowScope";
import { restoreScrollMarks, scrollMarksOf, type ScrollMarksCancel } from "./scrollMarks";
import {
  backTarget,
  navigated,
  pushStop,
  restoreStop,
  sameSettingsStop,
  sameView,
  settingsNavigated,
  stopValid,
  viewOfShelf,
  type SettingsStop,
  type SettingsView,
  type ShelfStop,
} from "./shelfHistory";

interface ShelfHistoryState {
  /** By `historyKey` (conversation + Shelf). */
  stacks: Readonly<Record<string, readonly ShelfStop[]>>;
}

export const useShelfHistory = windowStore(() => create<ShelfHistoryState>(() => ({ stacks: {} })));
/** The Settings Shelf's stops (one Settings Shelf for the app). */
export const useSettingsHistory = create<{ stops: readonly SettingsStop[] }>(() => ({ stops: [] }));

export const historyKey = (conv: string | null, shelfId: string): string => `${conv ?? ""}\n${shelfId}`;

const instanceRoot = (id: string) => queryAppWindows(`[data-side-instance="${CSS.escape(id)}"]:not([aria-hidden])`);
const settingsColumn = () => queryAppWindows("[data-settings-shelf] [data-settings-page-column]");

function tabTitle(layout: SideLayout, id: string | null): string | null {
  if (!id) return null;
  const info = useSide.getState().tabInfo[id]?.title;
  if (info) return info;
  const kind = layout.instances[id]?.kind;
  const entry = kind ? sideRegistry().get(kind) : undefined;
  return entry ? translate(entry.item.titleKey) : null;
}

/** The name of what `shelfId` showed in `prev` (the tab that was replaced, else the page). */
function stopLabel(prev: SideLayout, next: SideLayout, shelfId: string): string {
  const before = findShelf(prev, shelfId);
  const page = findPage(prev, before?.active);
  if (!page) return "";
  const after = findShelf(next, shelfId);
  if (after?.active === page.id) {
    const nowPage = findPage(next, page.id);
    const changed = page.cards.find((c) => nowPage?.cards.find((x) => x.id === c.id)?.active !== c.active);
    const title = tabTitle(prev, changed?.active ?? null);
    if (title) return title;
  }
  if (page.cards.length === 1) return tabTitle(prev, page.cards[0]!.active) ?? pageLabel(page);
  return pageLabel(page);
}

function scrollOf(tabs: Readonly<Record<string, string | null>>): Record<string, number[]> | undefined {
  const out: Record<string, number[]> = {};
  for (const id of Object.values(tabs)) {
    const marks = id ? scrollMarksOf(instanceRoot(id)) : null;
    if (id && marks) out[id] = marks;
  }
  return Object.keys(out).length ? out : undefined;
}

let replaying = 0;
const seenConv = new Map<WindowKey, string | null>();

function onSide(s: SideStoreState, prev: SideStoreState): void {
  if (s.layout === prev.layout) return;
  const win = currentWindow();
  const conv = liveConversation();
  // Another conversation's Shelf came in (or the first layout): not a move.
  if (!seenConv.has(win) || seenConv.get(win) !== conv) {
    seenConv.set(win, conv);
    return;
  }
  if (replaying) return;
  let stacks = useShelfHistory.getState().stacks;
  const start = stacks;
  for (const shelf of shelvesOf(prev.layout)) {
    const key = historyKey(conv, shelf.id);
    if (!findShelf(s.layout, shelf.id)) {
      // Closed: its stops go.
      if (stacks[key]) {
        const { [key]: _gone, ...rest } = stacks;
        stacks = rest;
      }
      continue;
    }
    if (!navigated(prev.layout, s.layout, shelf.id)) continue;
    const view = viewOfShelf(prev.layout, shelf.id);
    if (!view) continue;
    const stop: ShelfStop = { ...view, label: stopLabel(prev.layout, s.layout, shelf.id), scroll: scrollOf(view.tabs), at: Date.now() };
    stacks = { ...stacks, [key]: pushStop(stacks[key] ?? [], stop, sameView) };
  }
  if (stacks !== start) useShelfHistory.setState({ stacks });
}

/** The stop back would show for `shelfId` in the focused conversation (null: none). */
export function shelfBackStop(shelfId: string): ShelfStop | null {
  const layout = useSide.getState().layout;
  const stack = useShelfHistory.getState().stacks[historyKey(liveConversation(), shelfId)] ?? [];
  return backTarget(stack, (stop) => stopValid(layout, shelfId, stop))?.stop ?? null;
}

let cancelScroll: ScrollMarksCancel[] = [];

/** 返回上一页 in `shelfId`: shows its newest stop that still exists. False: nothing to go back to. */
export function goShelfBack(shelfId: string): boolean {
  const layout = useSide.getState().layout;
  const key = historyKey(liveConversation(), shelfId);
  const target = backTarget(useShelfHistory.getState().stacks[key] ?? [], (stop) => stopValid(layout, shelfId, stop));
  if (!target) return false;
  useShelfHistory.setState((st) => ({ stacks: { ...st.stacks, [key]: target.rest } }));
  replaying++;
  try {
    updateLayout((l) => restoreStop(l, target.stop, Date.now()));
  } finally {
    replaying--;
  }
  for (const cancel of cancelScroll) cancel();
  cancelScroll = Object.entries(target.stop.scroll ?? {}).map(([id, marks]) => restoreScrollMarks(() => instanceRoot(id), marks));
  return true;
}

/** The stop back would show in this Shelf (re-renders when the stops, the layout or the focused conversation change). */
export function useShelfBack(shelfId: string | null): ShelfStop | null {
  const stacks = useShelfHistory((s) => s.stacks);
  const layout = useSide((s) => s.layout);
  useConvShelfVersion((s) => s.n);
  if (!shelfId) return null;
  const stack = stacks[historyKey(liveConversation(), shelfId)] ?? [];
  return backTarget(stack, (stop) => stopValid(layout, shelfId, stop))?.stop ?? null;
}

// ── Settings Shelf ────────────────────────────────────────────────────────────────────────────────

const settingsNow = (): SettingsView => {
  const s = useSettingsShelf.getState();
  return { open: s.open, params: s.params, host: settingsHostChoice() };
};

/** Settings as of the last settled change, with what its page showed then (read before the new page renders). */
let settled: SettingsView | null = null;
let shown: { label: string; scroll?: number[] } | null = null;
let flushing = false;
let settingsReplay = false;

function captureSettings(): { label: string; scroll?: number[] } {
  const crumbs = queryAppWindows("[data-settings-shelf] [data-settings-crumbs]");
  const last = crumbs?.lastElementChild?.textContent?.trim();
  const label = last || queryAppWindows("[data-settings-head]")?.textContent?.trim() || translate("settings.title");
  const scroll = scrollMarksOf(settingsColumn()) ?? undefined;
  return { label, scroll };
}

/** A jump changes the host and the page one after the other (lib/peerLinksNav): one stop for the pair. */
function onSettingsChange(): void {
  settled ??= settingsNow();
  if (!flushing) {
    flushing = true;
    shown = settled.open ? captureSettings() : null;
    queueMicrotask(flushSettings);
  }
}

function flushSettings(): void {
  flushing = false;
  const prev = settled ?? settingsNow();
  const next = settingsNow();
  settled = next;
  if (!next.open) {
    settingsReplay = false;
    if (useSettingsHistory.getState().stops.length) useSettingsHistory.setState({ stops: [] });
    return;
  }
  if (settingsReplay) {
    settingsReplay = false;
    return;
  }
  if (!settingsNavigated(prev, next)) return;
  const stop: SettingsStop = prev.open
    ? { closed: false, params: prev.params, host: prev.host, label: shown?.label ?? "", scroll: shown?.scroll, at: Date.now() }
    : { closed: true, params: next.params, host: next.host, label: "", at: Date.now() };
  useSettingsHistory.setState((s) => ({ stops: pushStop(s.stops, stop, sameSettingsStop) }));
}

/** The Settings Shelf's back stop (null: none). */
export function useSettingsBack(): SettingsStop | null {
  return useSettingsHistory((s) => s.stops[s.stops.length - 1] ?? null);
}

/** 返回上一页 in the Settings Shelf: the page before, or closed again when a jump opened it. */
export function goSettingsBack(): boolean {
  const stops = useSettingsHistory.getState().stops;
  const stop = stops[stops.length - 1];
  if (!stop) return false;
  beforeProfileExit(() => {
    if (useSettingsHistory.getState().stops === stops) restoreSettingsStop(stops, stop);
  });
  return true;
}

function restoreSettingsStop(stops: readonly SettingsStop[], stop: SettingsStop): void {
  useSettingsHistory.setState({ stops: stops.slice(0, -1) });
  if (stop.closed) {
    closeSettingsShelf();
    return;
  }
  settingsReplay = true;
  setSettingsHost(stop.host);
  openSettingsShelf(stop.params);
  // Nothing changed (already there): no flush will clear the mark.
  if (!flushing) settingsReplay = false;
  for (const cancel of cancelScroll) cancel();
  cancelScroll = stop.scroll ? [restoreScrollMarks(settingsColumn, stop.scroll)] : [];
}

/** Starts recording (App start); returns the stop. */
export function startShelfHistory(): () => void {
  const offs = [
    useSide.subscribe(onSide),
    useSettingsShelf.subscribe((s, prev) => {
      if (s.open !== prev.open || s.params !== prev.params) onSettingsChange();
    }),
    subscribeSettingsHost(() => {
      if (useSettingsShelf.getState().open) onSettingsChange();
    }),
  ];
  settled = settingsNow();
  return () => {
    for (const off of offs) off();
    seenConv.clear();
    settled = null;
  };
}
