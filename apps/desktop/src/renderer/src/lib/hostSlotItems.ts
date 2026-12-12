// Items of an app-layer slot for one host (contract 1.37, §34: `delegation.context`, `approval.routingField`): module
// on, item shown, and that host has the module's / item's capabilities (as the project slots, lib/projectAddonsView).
// No module names.
import { useMemo } from "react";
import { useSlot } from "../modules/react";
import type { AppSlotEntry } from "../modules/slots";
import { useHostEntryGate } from "./hostGatingView";

type HostSlot = "delegation.context" | "approval.routingField";

/** Hook: the slot's items shown for `hostId`, by order (then id). */
export function useHostSlotItems<S extends HostSlot>(slot: S, hostId: string): readonly AppSlotEntry<S>[] {
  const entries = useSlot(slot);
  const onHost = useHostEntryGate(hostId);
  return useMemo(
    () => entries.filter((e) => e.mode === "show" && onHost(e)).sort((a, b) => a.item.order - b.item.order || a.item.id.localeCompare(b.item.id)),
    [entries, onHost],
  );
}
