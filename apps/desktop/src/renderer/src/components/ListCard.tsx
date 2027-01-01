// One list, two places (docs/ui/long-list.md §0 / §3): on a page it shares, the first ON_PAGE rows (`pick`, by default
// the list's own order) with what they were chosen by and 「全部（M）›」 (ListPreview); on its own sub-page (`all`), the
// filter bar, the rows and the pager (ListSubPage + usePagedList + ListPager). Both draw the same rows with `row`.
import type { ComponentProps, ReactNode } from "react";
import type { FailedAwayNote } from "../lib/failedAway";
import { FailedAwayLines, FailedAwayNotes } from "./FailedAwayNotes";
import { ON_PAGE, usePagedList } from "../lib/listPages";
import { FilterNone } from "./LongListBar";
import { ListPreview } from "./ListPreview";
import { ListPager } from "./ListPager";
import { ListGroupHead, ListSubPage, ListSubPageEmpty } from "./ListSubPage";

type Preview = ComponentProps<typeof ListPreview>;

/**
 * Rows under group titles (a member's checkouts): items next to each other with the same `key` share one title, `head`
 * of the first. On the card a plain title over its rows; on the full list a ListGroupHead that stays under the bar.
 * `rows` holds a group's rows (a <ul> for <li> rows; `all`: the full list); `attr` marks each group with its key.
 */
export type ListGroups<T> = { key(item: T): string; head(item: T): ReactNode; rows?(nodes: ReactNode, all: boolean): ReactNode; attr?: string };

export function ListCard<T>({ all, items, id, anchor, text, compare, pick, row, group, basis, none, summary, effect, onAll, order, placeholder, empty, away, resolving = false }: {
  /** The sub-page (else the card). */
  all: boolean;
  items: readonly T[];
  /** The list's name for its remembered page size. */
  id: string;
  /** The sub-page list's anchor (settingsAnchorId), for settings search and links. */
  anchor?: string;
  /** What the filter matches: the words a row shows. */
  text(item: T): readonly (string | null | undefined)[];
  compare?: (a: T, b: T) => number;
  /** The card's rows (at most ON_PAGE), from the ordered list; default the first ON_PAGE. */
  pick?(ordered: readonly T[]): readonly T[];
  row(item: T): ReactNode;
  /** Rows under group titles (ListGroups). */
  group?: ListGroups<T>;
  /** Why the card shows these (「按名称」「最新」). */
  basis: string;
  /** The card shows none though the list has some. */
  none?: string;
  summary?: ReactNode;
  effect?: Preview["effect"];
  onAll(): void;
  /** What the sub-page is ordered by (list.order.*). */
  order: string;
  placeholder?: string;
  /** Nothing in the list at all (the sub-page; the card's caller says its own). */
  empty: ReactNode;
  /**
   * The rows' failures that are not readable where they are (lib/failedAway): `notes` given the rows drawn (the card's or
   * the page's). On the sub-page the bar's lines; on the card FailedAwayNotes, stuck at the top of the view over the
   * rows while any is on screen and stopping above 「全部」 (review e4eedff49 P2, 1803b20c1 P3). `attr` marks the notes.
   */
  away?: { attr: string; notes(rows: readonly T[]): readonly FailedAwayNote[] };
  /** Words the filter matches are still being read (a host's owner): not 「none」 yet (docs/ui/long-list.md §2). */
  resolving?: boolean;
}) {
  const list = usePagedList(items, { id, text, compare });
  if (!all) {
    const ordered = compare ? [...items].sort(compare) : items;
    const shown = (pick ? pick(ordered) : ordered).slice(0, ON_PAGE);
    const notes = away?.notes(shown) ?? [];
    return (
      <ListPreview total={items.length} shown={shown.length} basis={basis} none={none ?? basis} summary={summary} effect={effect} onAll={onAll}
        head={away && notes.length ? <FailedAwayNotes notes={notes} attr={away.attr} /> : undefined}>
        {drawn(shown, row, group, false)}
      </ListPreview>
    );
  }
  return (
    <ListSubPage id={anchor} query={list.query} onQuery={list.setQuery} placeholder={placeholder} order={order} view={list.view} notice={away && notesOf(away, list.rows)}
      empty={list.matched.length ? undefined : resolving && list.query.trim() ? <FilterNone resolving /> : <ListSubPageEmpty filtered={!!list.query.trim() && items.length > 0}>{empty}</ListSubPageEmpty>}
      pager={<ListPager list={list} />}>
      {drawn(list.rows, row, group, true)}
    </ListSubPage>
  );
}

function notesOf<T>(away: { attr: string; notes(rows: readonly T[]): readonly FailedAwayNote[] }, rows: readonly T[]): ReactNode {
  const notes = away.notes(rows);
  return notes.length ? <FailedAwayLines notes={notes} attr={away.attr} /> : undefined;
}

function drawn<T>(items: readonly T[], row: (item: T) => ReactNode, group: ListGroups<T> | undefined, all: boolean): ReactNode {
  if (!group) return items.map(row);
  const runs: { key: string; items: T[] }[] = [];
  for (const item of items) {
    const key = group.key(item);
    const last = runs.at(-1);
    if (last?.key === key) last.items.push(item);
    else runs.push({ key, items: [item] });
  }
  return runs.map((run, i) => {
    const nodes = run.items.map(row);
    const body = group.rows ? group.rows(nodes, all) : nodes;
    const mark = group.attr ? { [group.attr]: run.key } : {};
    const head = group.head(run.items[0]!);
    return all
      ? <div key={`${i}:${run.key}`} {...mark}><ListGroupHead>{head}</ListGroupHead>{body}</div>
      : <div key={`${i}:${run.key}`} className="mt-3" {...mark}><div className="flex min-w-0 text-xs font-medium">{head}</div>{body}</div>;
  });
}
