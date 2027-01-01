// 消息搜索 as a page (owner 2026-11-26; was 查找旧任务, renamed owner 2026-12-05). Opened (lib/messageSearch, owner
// 2026-12-14, search entries design A) from the sidebar's 消息搜索 button / 「在消息记录里搜「…」」 line, ⌘K's last row,
// the conversation search's 「在全部会话里搜」 and the `messageSearch` key (Ctrl+Shift+K), with or without text.
// Filters, results newest first (flat or by agent), the selected result's turn previewed, 打开对话 at that turn. Hosts with cutex session-search-v1 (the preview also needs history-turn-read; without it the search's
// excerpt shows). Its own nav entry (owner 2026-12-05: a Shelf page of its own) gives the page its icon on the Rail and
// lists it in the window bar's ＋ (页面) and 「⋯ 更多」 (pinnable there); a Shelf restores it with its search.
import { ICONS } from "@cutex-desktop/ui-icons";
import { pageTitle } from "../react";
import { defineModule } from "../slots";
import { SESSION_SEARCH_FEATURE } from "../../../../shared/sessionSearch";
import { SESSION_SEARCH_PAGE, searchPageRefParams } from "../../lib/sessionSearchPage";
import { lazyPage } from "../../lib/lazyPage";
import { matchesCommand } from "../../lib/keybindings";
import { shortcutKeyUsed } from "../../lib/browserCapture";
import { isImeComposing } from "../../lib/ime";
import { onEveryAppWindow } from "../../lib/appWindowSet";
import { messageSearchAvailableNow, openMessageSearch, selectedSearchText } from "../../lib/messageSearch";
import type { ModuleContext } from "../slots";

/** The `messageSearch` key (default Ctrl+Shift+K / ⇧⌘K) in any app window: the page, with the selected text if any. */
function activate(context: ModuleContext): void {
  if (typeof window === "undefined") return;
  const stop = onEveryAppWindow((win) => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isImeComposing(e) || shortcutKeyUsed(e) || !matchesCommand("messageSearch", e) || !messageSearchAvailableNow()) return;
      e.preventDefault();
      openMessageSearch({ q: selectedSearchText(win) });
    };
    win.addEventListener("keydown", onKey);
    return () => win.removeEventListener("keydown", onKey);
  });
  context.signal.addEventListener("abort", stop, { once: true });
}

const SessionSearchPage = lazyPage(() => import("./SessionSearchPage").then((m) => m.SessionSearchPage));

export default defineModule({
  id: "session-search",
  titleKey: "session-search.title",
  descriptionKey: "session-search.description",
  requires: { capabilities: [SESSION_SEARCH_FEATURE] },
  contributes: {
    "nav.primary": [{ id: "session-search.nav", order: 650, icon: ICONS.messageSearch, titleKey: "session-search.title", unavailable: "hide", target: { page: SESSION_SEARCH_PAGE } }],
    "main.page": [{ id: SESSION_SEARCH_PAGE, Page: SessionSearchPage, useTitle: pageTitle("session-search.title"), refParams: searchPageRefParams }],
  },
  activate,
});
