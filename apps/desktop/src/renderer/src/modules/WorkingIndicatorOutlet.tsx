// The `timeline.workingIndicator` outlet (docs/desktop-modules.md §35, contract 1.38; owner 2026-12-15): the first enabled
// item draws the busy dots and activity words of the timeline's working line, in its own boundary (a crash stays in it).
// No item: `fallback`, the core's dots and words, unchanged. The core line must render without a started module host
// (tests, early paint), so the slot is read from the host only once it has started (startedAppModules, never throws).
import { useSyncExternalStore, type ReactNode } from "react";
import * as app from "./app";
import { ItemBoundary } from "./Outlet";
import type { AppSlotEntry, WorkingIndicatorProps } from "./slots";

type Entries = readonly AppSlotEntry<"timeline.workingIndicator">[];
const NONE: Entries = [];
const noSubscribe = () => () => {};

function startedHost() {
  try {
    return typeof app.startedAppModules === "function" ? app.startedAppModules() : null;
  } catch {
    return null;
  }
}

function useEntries(): Entries {
  const host = startedHost();
  const read = (): Entries => {
    try {
      return host ? host.snapshot("timeline.workingIndicator") : NONE;
    } catch {
      return NONE;
    }
  };
  return useSyncExternalStore(host ? host.subscribe : noSubscribe, read, read);
}

/** Whether a module draws the working line's dots and words now (the line keeps its layout otherwise). */
export function useCustomWorkingIndicator(): boolean {
  return useEntries().length > 0;
}

export function WorkingIndicator({ fallback, ...props }: WorkingIndicatorProps & { fallback: ReactNode }) {
  const entry = useEntries()[0];
  if (!entry) return <>{fallback}</>;
  const Indicator = entry.item.Indicator;
  return (
    <ItemBoundary moduleId={entry.moduleId} resetKey={`${props.hostId}\u0000${props.sessionId ?? ""}`}>
      <Indicator {...props} />
    </ItemBoundary>
  );
}
