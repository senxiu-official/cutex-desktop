// Tabs one agent holds on one host (owner 2026-12-02: leases last across turns, so the owner sees what each agent
// still holds — the Maid row's 「持有 N 个标签」 and the message record's 「显示这个标签」). Read from main's views only.
import { useMemo, useSyncExternalStore } from "react";
import type { BrowserTabView } from "../../../../shared/browser";
import { browserCache } from "./browserCache";

/** Attached tabs of host `hostId` whose lease is agent `sessionId`'s, in a stable order (tab key). */
export function agentHeldTabs(hostId: string, sessionId: string, views: Iterable<Readonly<BrowserTabView>> = browserCache.all()): Readonly<BrowserTabView>[] {
  const held: Readonly<BrowserTabView>[] = [];
  for (const view of views) if (view.hostId === hostId && view.status === "attached" && view.lease?.sessionId === sessionId) held.push(view);
  return held.sort((a, b) => a.tabKey < b.tabKey ? -1 : a.tabKey > b.tabKey ? 1 : 0);
}

/** The held tab that asks the owner to show it (main's 「显示这个标签」 notice), if any. */
export function agentTabAskingShow(hostId: string, sessionId: string, views?: Iterable<Readonly<BrowserTabView>>): Readonly<BrowserTabView> | null {
  return agentHeldTabs(hostId, sessionId, views).find(view => view.ownerNotices?.some(notice => notice.kind === "show")) ?? null;
}

function signature(hostId: string | null, sessionId: string | null): string {
  if (!hostId || !sessionId) return "";
  return JSON.stringify(agentHeldTabs(hostId, sessionId).map(view => [view.tabKey, view.title, view.url, view.lease?.leaseId,
    view.ownerNotices?.some(notice => notice.kind === "show") ? 1 : 0, !!view.nativeReturning]));
}

/** agentHeldTabs as a hook: re-renders only when the held set (or a title / show request) changes. */
export function useAgentHeldTabs(hostId: string | null, sessionId: string | null): Readonly<BrowserTabView>[] {
  const snapshot = () => signature(hostId, sessionId);
  const key = useSyncExternalStore(browserCache.subscribe, snapshot, snapshot);
  // key stands for the held set: a new key, a new list.
  return useMemo(() => hostId && sessionId ? agentHeldTabs(hostId, sessionId) : [], [key, hostId, sessionId]);
}
