import { create } from "zustand";
import type { MemoryHost } from "@cutex-desktop/cutex-client";
import type { SidebarDoc, LayoutHost } from "./userLayoutModel";
export const useLayoutView = create<{
  doc: SidebarDoc | null; memoryHost: MemoryHost | null; hosts: LayoutHost[]; status: string; error: string | null; migration: boolean; ownerPersonConfirmed: boolean; pending: number;
}>(() => ({ doc: null, memoryHost: null, hosts: [], status: "local", error: null, migration: false, ownerPersonConfirmed: true, pending: 0 }));

/** How long a write may be on its way before 「布局改动暂存本机」 shows (owner 2026-12-02: it flashed on every fold). */
export const LAYOUT_PENDING_NOTICE_MS = 5000;

/**
 * The status line under the sidebar, or null: 记忆主机 missing / unsupported as before; 「暂存本机」 only while that host is
 * not reachable (offline, loading), a write failed, or writes have been waiting LAYOUT_PENDING_NOTICE_MS — never for
 * the normal write that is still on its way. `pendingForMs`: how long the queue has been non-empty (0 when it is empty).
 */
export function layoutStatusKey(s: { memoryHost: MemoryHost | null; status: string; error: string | null; pending: number }, pendingForMs: number): "layoutMemory.missing" | "layoutMemory.unsupported" | "layoutMemory.offline" | null {
  if (!s.memoryHost) return null;
  if (s.status === "missing") return "layoutMemory.missing";
  if (s.status === "unsupported") return "layoutMemory.unsupported";
  if (s.status !== "synced" || s.error) return "layoutMemory.offline";
  return s.pending > 0 && pendingForMs >= LAYOUT_PENDING_NOTICE_MS ? "layoutMemory.offline" : null;
}
