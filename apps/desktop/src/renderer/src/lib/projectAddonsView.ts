// Store / module-host side of the v1.35 project slots (docs/desktop-modules.md §32): the `project.page` and
// `project.overviewCard` items shown for a project on one host — module on, item shown, and the *project's* host has
// the module's / item's capabilities (as `project.tab`, lib/projectTabsView). No module names.
import { useMemo } from "react";
import { appModules } from "../modules/app";
import { useSlot } from "../modules/react";
import type { AppSlotEntry } from "../modules/slots";
import { entryGateNow, useHostEntryGate } from "./hostGatingView";
import type { ProjectPageEntry } from "./projectPages";

export type ProjectOverviewCardEntry = AppSlotEntry<"project.overviewCard">;

/** Hook: the `project.page` items for a project on `hostId` (projectPageTabs orders them and drops clashes). */
export function useProjectAddonPages(hostId: string): readonly ProjectPageEntry[] {
  const entries = useSlot("project.page");
  const onHost = useHostEntryGate(hostId);
  return useMemo(() => entries.filter((e) => e.mode === "show" && onHost(e)), [entries, onHost]);
}

/** Non-React (menus): the same pages now. */
export function projectAddonPagesNow(hostId: string): readonly ProjectPageEntry[] {
  let entries: readonly ProjectPageEntry[];
  try {
    entries = appModules().snapshot("project.page");
  } catch {
    entries = [];
  }
  return entries.filter((e) => e.mode === "show" && entryGateNow(hostId, e).ok);
}

// App-internal (built-in modules only, not the public contract): 概览 cards that lead the page — above 进行中 rather
// than after the app's own sections, where every other `project.overviewCard` goes (§32). The 议程 card (owner
// 2026-12-11); it still shows only while its useShown says so. Registered once, at module load, before any render.
const leadCards = new Set<string>();
/** Marks a built-in module's 概览 card (by item id) as leading the page. */
export function setOverviewCardLead(id: string): void {
  leadCards.add(id);
}
/** Where a 概览 card goes: "lead" above the app's own sections, "rest" after them. */
export type OverviewCardPlace = "lead" | "rest";

/** Hook: the 概览 cards for a project on `hostId` in `place`, by order (then id). */
export function useProjectOverviewCards(hostId: string, place: OverviewCardPlace = "rest"): readonly ProjectOverviewCardEntry[] {
  const entries = useSlot("project.overviewCard");
  const onHost = useHostEntryGate(hostId);
  return useMemo(
    () =>
      entries
        .filter((e) => e.mode === "show" && onHost(e) && leadCards.has(e.item.id) === (place === "lead"))
        .sort((a, b) => a.item.order - b.item.order || a.item.id.localeCompare(b.item.id)),
    [entries, onHost, place],
  );
}
