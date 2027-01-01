// Opening 消息搜索 (modules/session-search) from anywhere (owner 2026-12-14, search entries design A): the sidebar's
// 消息搜索 button and its 「在消息记录里搜「…」」 line, ⌘K's last row, the conversation search's 「在全部会话里搜」 and the
// `messageSearch` key (default Ctrl+Shift+K). A plain open shows the page in the main area, whatever 页面打开位置 says;
// Ctrl/⌘ (lib/openModifiers) puts it in a Shelf, as every other page entry does (lib/navEntries runNav).
import { appModules } from "../modules/app";
import type { ItemId } from "../modules/types";
import { useApp } from "../store";
import { PLAIN_OPEN, type OpenModifiers } from "./openModifiers";
import { openRef } from "./workspaces";
import { leaveCoveringSettings } from "./openSettings";
import { SESSION_SEARCH_PAGE } from "./sessionSearchPage";

export interface MessageSearchOpen {
  /** The text to search for at once (trimmed, at most 128 characters; empty: the page opens with an empty field). */
  q?: string;
  /** Only this host (a connection id). */
  host?: string;
  /** Only this agent (lib/hostKeys hostKey of host and session id). */
  agent?: string;
}

/** The page's params for these choices (empty ones left out). */
export function messageSearchParams(open: MessageSearchOpen): Record<string, string> {
  const q = (open.q ?? "").trim().slice(0, 128);
  return { ...(q ? { q } : {}), ...(open.host ? { host: open.host } : {}), ...(open.agent ? { agent: open.agent } : {}) };
}

export { useMessageSearchAvailable } from "./messageSearchAvailable";

/** True while 消息搜索 can open, read once (key handlers). */
export function messageSearchAvailableNow(): boolean {
  return appModules().snapshot("main.page").some((e) => e.item.id === SESSION_SEARCH_PAGE && e.mode === "show");
}

/**
 * Opens 消息搜索: in the main area, or with Ctrl/⌘ in a Shelf. Settings in front leaves first.
 * The main area is the page over the focused conversation column (store `view`), set here directly: services.ui.openPage
 * follows 页面打开位置, whose default puts every page in the Shelf, and the owner chose the main area for this page
 * (2026-12-14). The global rule is left as it is.
 */
export function openMessageSearch(open: MessageSearchOpen = {}, mods: OpenModifiers = PLAIN_OPEN, anchor?: HTMLElement | null): void {
  const params = messageSearchParams(open);
  leaveCoveringSettings(() => {
    if (!mods.newInstance) return void useApp.setState({ view: { kind: "page", page: SESSION_SEARCH_PAGE as ItemId, params } });
    void openRef({ kind: "page", hostId: useApp.getState().hosts?.active ?? "local", key: SESSION_SEARCH_PAGE }, "beside", { pageParams: params });
  }, anchor);
}

/** The text selected in this window, if it is short enough to search for (one line, at most 128 characters). */
export function selectedSearchText(win: Window): string {
  const active = win.document.activeElement;
  // Text selected inside a field is being edited, not quoted.
  if (active && (/^(INPUT|TEXTAREA)$/.test(active.tagName) || (active as HTMLElement).isContentEditable)) return "";
  const text = win.getSelection()?.toString().trim() ?? "";
  return text && text.length <= 128 && !/[\r\n]/.test(text) ? text : "";
}
