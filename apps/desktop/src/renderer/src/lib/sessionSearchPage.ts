// The search page (modules/session-search, owner 2026-11-26): its page id and params, kept out of the module and the
// sidebar components (Fast Refresh; the sidebar's 在页面中查找 opens it).
import type { PageParams } from "../modules/types";

export const SESSION_SEARCH_PAGE = "session-search.page";

export type SearchLayout = "time" | "agent";

export interface SearchPageParams {
  q: string;
  /** A connection id ("" = every capable host of the view). */
  host: string;
  archived: boolean;
  /** Only this agent (hostKey of host and session id; "" = all). */
  agent: string;
}

export function searchPageParams(params: PageParams): SearchPageParams {
  return { q: (params.q ?? "").slice(0, 128), host: params.host ?? "", archived: params.archived === "1", agent: params.agent ?? "" };
}

/**
 * What a Shelf keeps of the page across a restart (and a link may carry): the text, host and 含已归档 it was opened
 * with, nothing else (owner 2026-12-05: 消息搜索 is a Shelf page of its own; pinned, it comes back with its search).
 */
export function searchPageRefParams(params: PageParams): PageParams {
  const p = searchPageParams(params);
  return { ...(p.q ? { q: p.q } : {}), ...(p.host ? { host: p.host } : {}), ...(p.archived ? { archived: "1" } : {}) };
}
