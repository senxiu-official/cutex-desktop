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

/** Hook: the 概览 cards for a project on `hostId`, by order (then id). */
export function useProjectOverviewCards(hostId: string): readonly ProjectOverviewCardEntry[] {
  const entries = useSlot("project.overviewCard");
  const onHost = useHostEntryGate(hostId);
  return useMemo(
    () => entries.filter((e) => e.mode === "show" && onHost(e)).sort((a, b) => a.item.order - b.item.order || a.item.id.localeCompare(b.item.id)),
    [entries, onHost],
  );
}
