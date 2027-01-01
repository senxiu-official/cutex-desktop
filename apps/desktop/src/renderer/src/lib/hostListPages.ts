// A list the host pages by cursor, as its own page (docs/ui/long-list.md §3 主机分页的列表): the rows read so far are kept
// and paged here with usePagedList (back is never a new request); 下一页 past the last row read reads the host's next
// page. ‹ › only, sizes up to what one host page holds (`max`, per list); 「共 M 条」 only once the host has nothing
// more. The filter covers the rows read (ListSubPageEmpty loadedOnly).
//
// The hosts take a fixed page with a cursor and no limit (memberRequestsApi, grantsApi): the size chosen here pages the
// rows read, it is not sent. A size above the list's `max` (a remembered 100 where the host gives 50) is corrected.
import { useEffect, useRef, type ComponentProps } from "react";
import type { HostListPager } from "../components/ListPager";
import { PAGE_SIZES, type PageSize, type PagedList } from "./listPages";
import { MEMBER_REQUESTS_PAGE_MAX } from "@cutex-desktop/cutex-client/memberRequests";

/** 共享的访问: the host's mention-grant pages hold 100 roots. */
export const GRANT_PAGE_MAX = 100;
/** 成员请示: the host's member-request pages hold 50 (cutex-client memberRequests MEMBER_REQUESTS_PAGE). */
export const MEMBER_REQUEST_PAGE_MAX = MEMBER_REQUESTS_PAGE_MAX;

/** The sizes a list whose host pages hold `max` offers (no 全部: one request is one host page). */
export function hostPageSizes(max: number): PageSize[] {
  return PAGE_SIZES.filter((n) => n !== 0 && n <= max);
}

/**
 * `loadMore` resolves true when the host's next page was read and added rows; only then does 下一页 move. `source`
 * names what the rows are read from (the host, the project): a change of it is a change of view.
 */
export function useHostPager<T>(list: PagedList<T>, { more, loading, loadMore, max, source = "" }: { more: boolean; loading: boolean; loadMore(): Promise<boolean>; max: number; source?: string }): ComponentProps<typeof HostListPager> {
  const sizes = hostPageSizes(max);
  // A remembered size this list does not offer (全部, or 100 where the host gives 50): the largest it offers.
  if (!sizes.includes(list.size)) list.setSize(sizes[sizes.length - 1]!);
  // The person's latest move (review 4157ce3b3 P2-4): a host page that comes back after they turned back, changed the
  // filter, the range or the size does not move them.
  // Every change of view counts, not only the value it ends on (review f9c359c46 P2-3): a filter typed and cleared
  // again while the page was being read is a move too.
  const intent = useRef(0);
  useEffect(() => { intent.current++; }, [list.view, source]);
  const last = list.page >= list.pages;
  return {
    from: list.from, count: list.rows.length,
    total: more ? undefined : list.matched.length,
    hasPrev: list.page > 1,
    hasNext: !last || (more && !loading),
    onPrev: () => { intent.current++; list.setPage(list.page - 1); },
    onNext: () => {
      const mine = ++intent.current;
      if (!last) { list.setPage(list.page + 1); return; }
      if (!more || loading) return;
      // A last page not yet full fills up where it is; a full one turns to the next.
      const page = list.rows.length < list.size ? list.page : list.page + 1;
      void loadMore().then((added) => { if (added && intent.current === mine) list.setPage(page); }, () => {});
    },
    size: list.size, onSize: (size) => { intent.current++; list.setSize(size); }, max,
  };
}
