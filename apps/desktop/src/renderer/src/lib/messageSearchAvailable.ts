// Whether 消息搜索 (modules/session-search) can open now: its module on and a host with session search in view. Kept
// apart from lib/messageSearch (which opens it, through the workspaces) so light callers such as ⌘K import only this.
import { useSlot } from "../modules/react";
import { SESSION_SEARCH_PAGE } from "./sessionSearchPage";

export function useMessageSearchAvailable(): boolean {
  return useSlot("main.page").some((e) => e.item.id === SESSION_SEARCH_PAGE && e.mode === "show");
}
