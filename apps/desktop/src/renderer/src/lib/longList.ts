// 长列表 (docs/ui/long-list.md, Director 12-18): one order per kind of list — events newest first, resources by name —
// a filter once the list outgrows a glance (lib/listFilter FILTER_FROM, the settings ListFilter), and 「再显示 N 个」
// a page at a time (components/ShowMore). No virtualisation. A list the host already pages keeps its own 「更多」.
import { useState } from "react";
import { matchesFilter } from "./listFilter";

/** Rows shown before 「再显示 N 个（共 M 个）」. */
export const LIST_PAGE = 50;

/** Resources (services, identities, MCP servers): by name, as a person reads them (「a2」 before 「a10」, case-blind). */
export function byName<T>(name: (item: T) => string, locale?: string): (a: T, b: T) => number {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return (a, b) => collator.compare(name(a), name(b));
}

const millis = (at: string | number | null | undefined): number | null => {
  if (typeof at === "number") return Number.isFinite(at) ? at : null;
  if (!at) return null;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? ms : null;
};

/** Events (runs, requests, grants): newest first; a row without a readable time last, in the order given. */
export function byNewest<T>(at: (item: T) => string | number | null | undefined): (a: T, b: T) => number {
  return (a, b) => {
    const x = millis(at(a));
    const y = millis(at(b));
    if (x === null || y === null) return x === null ? (y === null ? 0 : 1) : -1;
    return y - x;
  };
}

export type LongList<T> = {
  query: string;
  setQuery(query: string): void;
  /** Every row, before the filter. */
  total: number;
  /** The rows the filter keeps, in order. */
  matched: readonly T[];
  /** The rows on screen. */
  shown: readonly T[];
  /** Show the next page. */
  more(): void;
};

/**
 * A list's order, filter and pages. `text`: what the filter matches (the names a person sees, not ids alone).
 * Every change of the query starts again at the first page (clearing it too: review 988db6ac8). 「更多」 adds one page to
 * what is on screen. `reveal`: a row that must be on screen (one a link opened), so the rows grow to reach it.
 */
export function useLongList<T>(items: readonly T[], { text, compare, page = LIST_PAGE, reveal }: { text(item: T): readonly (string | null | undefined)[]; compare?: (a: T, b: T) => number; page?: number; reveal?(item: T): boolean }): LongList<T> {
  const [query, setQueryState] = useState("");
  const [extra, setExtra] = useState(0);
  const setQuery = (next: string) => {
    setQueryState(next);
    setExtra(0);
  };
  // Per render, not memoised: names a row shows can arrive after the items (an artifact's name, an agent's), and the
  // lists here are hundreds of rows at most.
  const ordered = compare ? [...items].sort(compare) : items;
  const matched = query.trim() ? ordered.filter((item) => matchesFilter(query, ...text(item))) : ordered;
  const at = reveal ? matched.findIndex(reveal) : -1;
  const base = Math.max(page, at + 1);
  const limit = base + extra;
  return {
    query, setQuery, total: items.length, matched, shown: matched.slice(0, limit),
    // From the rows on screen: 「再显示 50 个」 shows exactly that many more (review 988db6ac8: a linked row's reach was
    // rounded up to whole pages first).
    more: () => setExtra(Math.min(matched.length, limit) + page - base),
  };
}
