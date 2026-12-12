// Store / module-host side of lib/projectTabs.ts: the 项目 page's tabs for a project on one host.
import { useMemo, useSyncExternalStore } from "react";
import { appModules } from "../modules/app";
import { useSlot } from "../modules/react";
import { entryGateNow, useHostEntryGate } from "./hostGatingView";
import { mergeProjectTabs, type ProjectTabEntry, type ProjectTabSlot } from "./projectTabs";

/**
 * App-layer, per project (not part of the module contract): a built-in module whose tab exists only while the project
 * has it switched on on its host (项目议程, docs/desktop-modules.md §34) registers here by tab name. `shown` answers
 * now (false while unknown; it may start a read) and `subscribe` tells when an answer may have changed.
 */
export interface ProjectTabVisibility {
  shown(hostId: string, projectId: string): boolean;
  subscribe(listener: () => void): () => void;
}
const visibility = new Map<string, ProjectTabVisibility>();
const listeners = new Set<() => void>();
let version = 0;
const bump = () => { version++; for (const l of listeners) l(); };
const unsubs = new Map<string, () => void>();

/** Registers (or with null removes) the per-project visibility of module tab `tab`. */
export function setProjectTabVisibility(tab: string, v: ProjectTabVisibility | null): void {
  unsubs.get(tab)?.();
  unsubs.delete(tab);
  if (v) { visibility.set(tab, v); unsubs.set(tab, v.subscribe(bump)); } else visibility.delete(tab);
  bump();
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const versionNow = () => version;
/** Whether an entry's tab shows for this project (no projectId: host-wide lists, unfiltered). */
export const shownIn = (hostId: string, projectId: string | undefined) => (e: Pick<ProjectTabEntry, "item">) => {
  const v = projectId === undefined ? undefined : visibility.get(e.item.tab);
  return !v || v.shown(hostId, projectId!);
};

/** Hook: the 项目 page's tabs for a project on `hostId` (with `projectId`: without tabs that project has switched off). */
export function useProjectTabs(hostId: string, projectId?: string): ProjectTabSlot[] {
  const entries = useSlot("project.tab");
  const onHost = useHostEntryGate(hostId);
  const v = useSyncExternalStore(subscribe, versionNow);
  return useMemo(() => {
    void v;
    return mergeProjectTabs(entries.filter((e) => e.mode === "show" && onHost(e)).filter(shownIn(hostId, projectId)));
  }, [entries, onHost, hostId, projectId, v]);
}

/** Non-React (menus): the same tabs for a project on `hostId` now. */
export function projectTabsNow(hostId: string, projectId?: string): ProjectTabSlot[] {
  let entries: readonly ProjectTabEntry[];
  try {
    entries = appModules().snapshot("project.tab");
  } catch {
    entries = [];
  }
  return mergeProjectTabs(entries.filter((e) => e.mode === "show" && entryGateNow(hostId, e).ok).filter(shownIn(hostId, projectId)));
}
