// 消息搜索 as a page (owner 2026-11-26; was 查找旧任务, renamed owner 2026-12-05): the sidebar's 在页面中打开 opens it with
// the current text; filters, results newest first (flat or by agent), the selected result's turn previewed, 打开对话 at
// that turn. Hosts with cutex session-search-v1 (the preview also needs history-turn-read; without it the search's
// excerpt shows). Its own nav entry (owner 2026-12-05: a Shelf page of its own) gives the page its icon on the Rail and
// lists it in the Shelf's ＋ and the window bar's 「⋯ 更多」 (pinnable there); a Shelf restores it with its search.
import { ICONS } from "@cutex-desktop/ui-icons";
import { pageTitle } from "../react";
import { defineModule } from "../slots";
import { SESSION_SEARCH_FEATURE } from "../../../../shared/sessionSearch";
import { SESSION_SEARCH_PAGE, searchPageRefParams } from "../../lib/sessionSearchPage";
import { lazyPage } from "../../lib/lazyPage";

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
});
