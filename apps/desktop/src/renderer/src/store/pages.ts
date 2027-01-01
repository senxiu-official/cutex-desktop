import type { ItemId, PageParams } from "../modules/types";
import type { MainView, ProfilePage } from "./types";

export const SETTINGS_PAGE: ItemId = "shell.settings";
/** The draft page of 新工作 (quick-chats module); newQuickChat opens it. */
export const DRAFT_CHAT_PAGE: ItemId = "quick-chats.draft";
/** 新建{{agent}} (agent-config module): like 新工作 it covers the conversation column, never a Shelf pane (design 038). */
export const NEW_AGENT_PAGE: ItemId = "agent-config.newAgent";
/** Pages that take the focused conversation column (design 038) whatever 页面打开位置 says. */
export const isColumnPage = (page: string): boolean => page === DRAFT_CHAT_PAGE || page === NEW_AGENT_PAGE;
/** The open page's id, or null in the conversation. */
export const pageOf = (view: MainView): ItemId | null => (view.kind === "page" ? view.page : null);
/** Settings → Profiles sub-page from the settings page params. */
export function profilePageOf(params: PageParams): ProfilePage | undefined {
  if (params.tab !== "profiles") return undefined;
  return params.create ? { kind: "new" } : params.profile ? { kind: "profile", name: params.profile } : undefined;
}
