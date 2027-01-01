// 你 → 你在各主机上 (long lists batch 2, owner 2026-12-19): the order of its hosts.
import { byName } from "./longList";

/** This computer first (unless hidden: a desktop-only machine), then the others by name. */
export function accessHostOrder<T extends { id: string; label: string }>(hosts: readonly T[], hideLocal = false): T[] {
  const named = byName<T>((h) => h.label);
  return hosts.filter((look) => !(hideLocal && look.id === "local")).sort((a, b) => Number(b.id === "local") - Number(a.id === "local") || named(a, b));
}
