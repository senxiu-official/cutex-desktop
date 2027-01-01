// Whether a module is listed to the owner at all (Settings › 模块 and its search): a module whose metadata names
// `listedWith` is listed only while a connected host offers that capability now. Its status alone cannot say so: the
// module engine reports `disabled` before it looks at capabilities, so a module the owner turned off stays `disabled`
// after the last host offering it goes away.
import { useMemo } from "react";
import { useApp } from "../store";
import { moduleMetadata } from "../../../shared/moduleMetadata";
import type { ModuleStatus } from "./types";

type HostFeatures = Pick<ReturnType<typeof useApp.getState>, "daemon" | "features" | "featuresKnown" | "byHost">;

/**
 * The capabilities named by some module's `listedWith` that a host connected now offers (sorted, joined: a stable
 * selector value). A host that went unreachable keeps its last capabilities in the store; it does not count.
 */
function offeredKey(s: HostFeatures, wanted: readonly string[]): string {
  const offers = (f: string) => (s.daemon?.kind === "connected" && s.featuresKnown && s.features.has(f))
    || Object.values(s.byHost ?? {}).some((h) => h.daemon?.kind === "connected" && h.featuresKnown && h.features.has(f));
  return wanted.filter(offers).sort().join("\n");
}

/** Whether `id` is listed, given the statuses and the capabilities connected hosts offer now (useListedFeatures). */
export function moduleListed(id: string, status: ModuleStatus | undefined, offered: ReadonlySet<string>): boolean {
  const need = moduleMetadata(id)?.listedWith;
  if (!need) return true;
  // No status yet, or unavailable (the capability is missing or not read yet): nothing to show.
  if (!status || status.state.kind === "unavailable") return false;
  // Running (or failed while running) means a host offers it; turned off, only while one still does.
  return status.state.kind !== "disabled" || offered.has(need);
}

/** The `listedWith` capabilities connected hosts offer now, for moduleListed; re-renders when that changes. */
export function useListedFeatures(ids: readonly string[]): ReadonlySet<string> {
  const wanted = [...new Set(ids.map((id) => moduleMetadata(id)?.listedWith).filter((f): f is string => !!f))];
  const key = useApp((s) => offeredKey(s, wanted));
  return useMemo(() => new Set(key ? key.split("\n") : []), [key]);
}
