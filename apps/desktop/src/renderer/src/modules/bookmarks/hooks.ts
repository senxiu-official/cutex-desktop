import { useI18n, type MessageKey } from "../../i18n";
import type { CutexRef, SideTabProps } from "../slots";
import { homeBookmarks, refKey, type ListState } from "./model";
import { sidebarOf, useApp } from "../../store";
import { problemKey, useBookmarks } from "./state";
import { useMemoPins } from "./pins/hooks";

export function useBookmarkAction(ref: CutexRef) {
  const { t } = useI18n();
  const active = useBookmarks((s) => s.document.records.some((r) => refKey(r.ref) === refKey(ref)));
  const error = useBookmarks((s) => s.storageError);
  return { active, titleKey: (active ? "bookmarks.active" : "bookmarks.add") as MessageKey, ...(error ? { disabledReason: t(problemKey(error)) } : {}) };
}
/** The card is 备忘 (owner 2026-11-10); its badge counts open 要你做 / 要你定. */
export function useBookmarksTab(props: SideTabProps<ListState>) {
  const { t } = useI18n();
  const { action } = useMemoPins(props);
  return { title: t("bookmarks.memo.title"), ...(action ? { badge: String(action) } : {}) };
}
export function refusalKey(reason: string): MessageKey {
  return ({ gone: "bookmarks.unavailable.gone", reverted: "bookmarks.unavailable.reverted", "module-off": "bookmarks.unavailable.module-off", capability: "bookmarks.unavailable.capability", "host-offline": "bookmarks.unavailable.host-offline", "host-changed": "bookmarks.unavailable.host-changed", "bad-ref": "bookmarks.unavailable.bad-ref", stale: "bookmarks.unavailable.stale" } as Record<string, MessageKey>)[reason] ?? "bookmarks.unavailable.gone";
}
/** 智能体动态's 书签 entry (`GutterItem.useCount`, 2026-12-14): the bookmarks the tool strip's 书签 lists first for this agent. */
export function useAgentBookmarksCount(hostId: string, sessionId: string): number | null {
  const projectId = useApp((s) => sidebarOf(s, hostId)?.hostRows[sessionId]?.projectId ?? undefined);
  return useBookmarks((s) => homeBookmarks(s.document.records, hostId, sessionId, projectId).length);
}
