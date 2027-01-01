// A list that is its page (docs/ui/long-list.md §3): a bar that stays at the top while the rows scroll (filter, the
// list's own ranges with their counts, what it is ordered by), the rows in one card with group titles that stay under the
// bar, and the pager at the bottom (ListPager). The settings sub-page's title and 「‹ back」 come from the shell.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { useSurfaceBehind } from "../lib/surfaceBehind";
import { resizeObserverFor } from "../lib/ownerWindow";
import { IN_PLACE_LIST, revealListStart, scrollListTop } from "../lib/listPages";
import { Card, EmptyState, Segmented, TextInput } from "./settings/Form";

export type ListScope<T extends string> = { value: T; label: string; n: number };

export function ListSubPage<T extends string>({ id, query, onQuery, placeholder, scopes, filters, order, view, notice, pager, empty, children }: {
  /** The list's anchor (settingsAnchorId), for settings search and links. */
  id?: string;
  query: string;
  onQuery(query: string): void;
  placeholder?: string;
  scopes?: { value: T; options: readonly ListScope<T>[]; onChange(value: T): void };
  /** The page's own filters that are not counted ranges (a state switch with its own labels): in the bar after the ranges, so the page has one bar that stays. */
  filters?: ReactNode;
  /** What the rows are ordered by (list.order.*). */
  order: string;
  /** The list's view (usePagedList `view`): another filter, range, order or page size goes back to the first row. */
  view?: string;
  /** A message that must stay in view (a failure about a row not on screen): a full-width line in the bar. */
  notice?: ReactNode;
  pager?: ReactNode;
  /** Shown instead of the rows when there are none (after the filter: settings.filterNone). */
  empty?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const [barHeight, setBarHeight] = useState(0);
  const bg = useSurfaceBehind(bar);
  // Another view starts at its first row (review 3dd355ca4 P2-1: 50 a page or a filter left the list scrolled mid-way).
  const [section, setSection] = useState<HTMLElement | null>(null);
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    scrollListTop(section?.querySelector("[data-list-subpage-bar]") ?? null);
  }, [view, section]);
  // Opened in place (IN_PLACE_LIST around it): its start comes into view now, and once more after the frame in case the
  // browser's scroll anchoring moved it again (review adabe3fc2 P2: the view showed the list's end).
  useLayoutEffect(() => {
    const start = section?.closest(IN_PLACE_LIST);
    if (!start) return;
    revealListStart(start);
    const win = start.ownerDocument.defaultView;
    const frame = win?.requestAnimationFrame(() => revealListStart(start));
    return () => { if (frame !== undefined) win?.cancelAnimationFrame(frame); };
  }, [section]);
  useLayoutEffect(() => {
    if (!bar) return;
    const read = () => setBarHeight(bar.offsetHeight);
    read();
    const watch = resizeObserverFor(bar, read);
    if (!watch) return;
    watch.observe(bar);
    return () => watch.disconnect();
  }, [bar]);
  return (
    <section ref={setSection} id={id} data-list-subpage="" style={{ "--list-bar-h": `${barHeight}px` } as React.CSSProperties}>
      <div ref={setBar} role="search" className="sticky top-0 z-[6] -mx-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 py-2" style={bg ? { background: bg } : undefined} data-list-subpage-bar="">
        <span data-settings-list-filter=""><TextInput search value={query} onChange={onQuery} width="w-64" label={t("settings.filter")} placeholder={placeholder ?? t("settings.filter")} /></span>
        {scopes && <Segmented<T> value={scopes.value} label={t("list.scope")} options={scopes.options.map((s) => ({ value: s.value, label: `${s.label} ${s.n}` }))} onChange={scopes.onChange} />}
        {filters}
        <span className="ml-auto text-xs text-subtle" data-list-order="">{order}</span>
        {notice && <div role="alert" className="flex w-full flex-col gap-0.5 text-xs text-danger-text" data-list-subpage-notice="">{notice}</div>}
      </div>
      <Card>{empty ?? children}</Card>
      {/* Under an empty result too: a host-paged list may have more pages to read (review 3dd355ca4 P3). */}
      {pager}
    </section>
  );
}

/** A group's title inside a ListSubPage card (a host, a day): stays under the bar while its rows scroll by. */
export function ListGroupHead({ children, n }: { children: ReactNode; n?: number }) {
  return (
    <div className="sticky z-[4] -mx-4 flex items-center gap-1.5 border-b border-border bg-surface px-4 pt-2.5 pb-1.5 text-xs font-medium text-muted" style={{ top: "var(--list-bar-h, 0px)" }} data-list-group="">
      {children}{n !== undefined && <span className="font-normal tabular-nums text-subtle">{n}</span>}
    </div>
  );
}

/** Nothing in the list or nothing the filter keeps (`loadedOnly`: in the pages read so far, a host-paged list). */
export function ListSubPageEmpty({ filtered, loadedOnly = false, children }: { filtered: boolean; loadedOnly?: boolean; children: ReactNode }) {
  const { t } = useI18n();
  return <EmptyState>{filtered ? t(loadedOnly ? "list.noneLoaded" : "settings.filterNone") : children}</EmptyState>;
}
