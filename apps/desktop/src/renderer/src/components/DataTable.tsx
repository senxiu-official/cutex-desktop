// The app's light list table (Tasks, Services): a quiet column header, optional foldable group
// rows (projects), hairline rows. No cards. Fold state is remembered in ui prefs. Optional: sortable column
// headers (`sort` + Column.sortable; the caller owns and persists the order) and per-row attributes (`rowProps`,
// e.g. roving focus and keys for a keyboard-navigable list).
// Headers never wrap (a cut one is whole in its hover). `fit` (owner 2026-12-03: tables needed a horizontal
// scrollbar): when the table is narrower than its fixed columns plus `fit` rem for the flexible one, the columns
// marked `narrow: "second"` move to a second line under the flexible column's cell (`"hide"` ones leave), so no
// width scrolls sideways and the flexible column (the name) stays visible. Where even that row leaves the flexible
// column less than `fit`, the `narrow: "tight"` columns (a status) lead the second line too. Measured with lib/sizeFlags.
import { Fragment, useMemo, type HTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { ArrowDown } from "lucide-react";
import { toggleFolded, useUiPrefs } from "../lib/prefs";
import { VirtualTableBody } from "./VirtualTableBody";
import { ICONS, Icon } from "@cutex-desktop/ui-icons";
import { useSizeFlags, type SizeTest } from "../lib/sizeFlags";

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** CSS width; omit for the flexible column. */
  width?: string;
  align?: "right";
  /** The header sorts by this column when the table has `sort`. */
  sortable?: boolean;
  cell(row: T): ReactNode;
  /**
   * With DataTable `fit`, when the row does not fit: `second` = on the flexible column's second line, `hide` = left out,
   * `tight` = stays a column (at `narrowWidth`) until even that row does not fit, then leads the second line.
   */
  narrow?: "second" | "hide" | "tight";
  /** With DataTable `fit`, the column's width when the row does not fit (e.g. a status column that gives the name room). */
  narrowWidth?: string;
  /** The cell on that second line, when it needs words the header gave (e.g. 「用时 12s」); else `cell`. Empty = left out. */
  secondCell?(row: T): ReactNode;
  /** The header's hover when `header` is not plain text (a cut header shows whole there). */
  headerTitle?: string;
}

/**
 * The width (rem) the row needs: the fixed columns (`rem` widths; `%` ones as a share of the table) plus `fit` rem for
 * the flexible column. Infinity when the percentages leave nothing.
 */
export function fitWidthRem(columns: readonly Pick<Column<unknown>, "width">[], fit: number): number {
  let rem = fit;
  let share = 0;
  for (const c of columns) {
    const w = c.width?.trim() ?? "";
    const m = /^([\d.]+)(rem|%)$/.exec(w);
    if (!m) continue;
    if (m[2] === "%") share += Number(m[1]) / 100;
    else rem += Number(m[1]);
  }
  return share >= 1 ? Infinity : rem / (1 - share);
}

export interface TableSort {
  key: string;
  desc: boolean;
  onSort(key: string): void;
}

export interface RowGroup<T> {
  key: string;
  /** null = no group row (flat list). */
  label: ReactNode | null;
  rows: T[];
}

export function DataTable<T>({
  columns,
  groups,
  rowKey,
  foldPrefix,
  hideHeader,
  onRowContextMenu,
  after,
  virtualize = false,
  sort,
  rowProps,
  fit,
}: {
  columns: Column<T>[];
  groups: RowGroup<T>[];
  rowKey(row: T): string;
  foldPrefix: string;
  hideHeader?: boolean;
  onRowContextMenu?(e: MouseEvent, row: T): void;
  /** Extra full-width content under a row (e.g. service logs). */
  after?(row: T): ReactNode;
  /** Opt in to measured rows in the nearest page scroller. */
  virtualize?: boolean;
  /** Clickable headers of the `sortable` columns (aria-sort on the sorted one). */
  sort?: TableSort;
  /** Extra attributes of a data row (`className` is added to the table's own). */
  rowProps?(row: T): HTMLAttributes<HTMLTableRowElement> & Record<`data-${string}`, string | undefined>;
  /** Rem the flexible column needs at least: below the row's total width the `narrow` columns fold (see the top). */
  fit?: number;
}) {
  const folded = useUiPrefs().foldedGroups;
  const need = fit === undefined ? 0 : fitWidthRem(columns, fit);
  const narrowed = (c: Column<T>) => (c.narrowWidth ? { ...c, width: c.narrowWidth } : c);
  const needTight = fit === undefined ? 0 : fitWidthRem(columns.filter((c) => !c.narrow || c.narrow === "tight").map(narrowed), fit);
  // "Below" tests: false until measured (and in tests without layout), so the row layout shows then.
  const tests = useMemo<Record<"narrow" | "tight", SizeTest>>(
    () => ({ narrow: (box, rem) => box.width < need * rem, tight: (box, rem) => box.width < needTight * rem }),
    [need, needTight],
  );
  const [fitRef, fitFlags] = useSizeFlags(tests);
  const stacked = fit !== undefined && fitFlags.narrow;
  const tight = stacked && fitFlags.tight && columns.some((c) => c.narrow === "tight");
  const main = stacked ? columns.find((c) => !c.width)?.key : undefined;
  const seconds = stacked ? [...(tight ? columns.filter((c) => c.narrow === "tight") : []), ...columns.filter((c) => c.narrow === "second")] : [];
  const shownColumns = stacked ? columns.filter((c) => !c.narrow || (c.narrow === "tight" && !tight)).map(narrowed) : columns;
  const cellOf = (c: Column<T>, row: T) =>
    c.key === main && seconds.length > 0 ? (
      <div className="flex min-w-0 flex-col py-1">
        <div className="min-w-0">{c.cell(row)}</div>
        <div data-table-second="" className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-caption/[inherit] text-subtle">
          {seconds
            .map((sc) => [sc.key, (sc.secondCell ?? sc.cell)(row)] as const)
            .filter(([, node]) => node != null && node !== false && node !== "")
            .map(([key, node], i) => (
              <Fragment key={key}>
                {i > 0 && <span aria-hidden>·</span>}
                <span className="inline-flex min-w-0 max-w-full items-center">{node}</span>
              </Fragment>
            ))}
        </div>
      </div>
    ) : (
      c.cell(row)
    );
  const align = (c: Column<T>) => (c.align === "right" ? "text-right" : "text-left");
  const groupRow = (g: RowGroup<T>, foldKey: string, isFolded: boolean) => (
    <tr className="cursor-pointer select-none" onClick={() => toggleFolded(foldKey)}>
      <td colSpan={shownColumns.length} className="px-2 pt-4 pb-1 text-xs font-medium text-muted hover:text-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Icon name={isFolded ? "collapsed" : "expand"} size="xs" className="text-subtle" />
          {g.label}
          <span className="font-normal text-subtle">{g.rows.length}</span>
        </span>
      </td>
    </tr>
  );
  const dataRow = (row: T) => {
    const { className, ...extra } = rowProps?.(row) ?? {};
    return (
    <Fragment>
      <tr {...extra} className={`group border-b border-border/60 hover:bg-surface-2/40 ${className ?? ""}`} onContextMenu={onRowContextMenu ? (e) => onRowContextMenu(e, row) : undefined}>
        {shownColumns.map((c) => (
          <td key={c.key} className={`h-9 overflow-hidden px-2 ${align(c)}`}>
            {cellOf(c, row)}
          </td>
        ))}
      </tr>
      {after?.(row)}
    </Fragment>
    );
  };
  const header = (c: Column<T>) => {
    const title = c.headerTitle ?? (typeof c.header === "string" && c.header ? c.header : undefined);
    if (!sort || !c.sortable) return <span className="block truncate" title={title}>{c.header}</span>;
    const on = sort.key === c.key;
    const Arrow = sort.desc ? ArrowDown : ICONS.send;
    return (
      <button type="button" onClick={() => sort.onSort(c.key)} className={`inline-flex max-w-full items-center gap-0.5 rounded hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent ${c.align === "right" ? "flex-row-reverse" : ""} ${on ? "text-foreground" : ""}`}>
        <span className="truncate" title={title}>{c.header}</span>
        {on && <Arrow size={11} className="shrink-0" aria-hidden />}
      </button>
    );
  };
  const table = (
    <table className="w-full table-fixed border-collapse text-sm">
      <colgroup>
        {shownColumns.map((c) => (
          <col key={c.key} style={c.width ? { width: c.width } : undefined} />
        ))}
      </colgroup>
      {!hideHeader && (
        <thead>
          <tr className="border-b border-border text-caption/[inherit] text-subtle">
            {shownColumns.map((c) => (
              <th key={c.key} aria-sort={sort && c.sortable ? (sort.key === c.key ? (sort.desc ? "descending" : "ascending") : "none") : undefined} className={`overflow-hidden whitespace-nowrap px-2 pb-1.5 font-normal ${align(c)}`}>
                {header(c)}
              </th>
            ))}
          </tr>
        </thead>
      )}
      {virtualize ? <VirtualTableBody columnCount={shownColumns.length} items={groups.flatMap((g) => {
        const foldKey = `${foldPrefix}:${g.key}`;
        const isFolded = g.label !== null && folded.includes(foldKey);
        return [
          ...(g.label !== null ? [{ key: `group:${g.key}`, kind: "group" as const, render: () => groupRow(g, foldKey, isFolded) }] : []),
          ...(!isFolded ? g.rows.map((row) => ({ key: `row:${g.key}:${rowKey(row)}`, kind: "row" as const, render: () => dataRow(row) })) : []),
        ];
      })} /> : <tbody>
        {groups.map((g) => {
          const foldKey = `${foldPrefix}:${g.key}`;
          const isFolded = g.label !== null && folded.includes(foldKey);
          return (
            <Fragment key={g.key}>
              {g.label !== null && (
                groupRow(g, foldKey, isFolded)
              )}
              {!isFolded &&
                g.rows.map((row) => (
                  <Fragment key={rowKey(row)}>
                    {dataRow(row)}
                  </Fragment>
                ))}
            </Fragment>
          );
        })}
      </tbody>}
    </table>
  );
  if (fit === undefined) return table;
  return <div ref={fitRef} data-table-fit={tight ? "tight" : stacked ? "stacked" : "row"} className="min-w-0">{table}</div>;
}

