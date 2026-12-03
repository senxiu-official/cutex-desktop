// The compact table of a 待清理 category: what / who → whom / age / state / action, one line per item.
// A click on a row (or Enter / Space on it) opens its details under it (full text, last error, warnings);
// the action column's buttons act without opening it. In a narrow pane (the Settings shelf beside a
// conversation) the five columns would leave 内容 no room: there 内容 sits over 谁 → 谁 and 状态 over 已等
// (two-line rows, still one row per item). Very narrow (owner 2026-12-03: no table scrolls sideways or squeezes its
// name away) 内容 takes the row with 谁 → 谁 · 状态 · 已等 under it, beside the action.
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { DataTable, type Column } from "../../components/DataTable";
import { useI18n } from "../../i18n";
import { useSizeFlags, widthBelow } from "../../lib/sizeFlags";

export interface CleanupCells {
  what: ReactNode;
  /** Tooltip of the 内容 cell (the whole text when the cell truncates it). */
  whatTitle?: string;
  who: ReactNode;
  whoTitle?: string;
  age: ReactNode;
  state: ReactNode;
  action?: ReactNode;
}

/** Below 35rem the table stacks its columns in two; below 24rem everything but the action goes under 内容. */
const LAYOUT = { stacked: widthBelow(35), single: widthBelow(24) };
type Layout = "wide" | "stacked" | "single";

export function CleanupTable<T>({ rows, rowKey, cells, details, testId, foldPrefix, actionWidth = "5rem" }: {
  rows: readonly T[];
  rowKey(row: T): string;
  cells(row: T): CleanupCells;
  /** The row's details (null: the row does not open). */
  details(row: T): ReactNode | null;
  testId: string;
  foldPrefix: string;
  actionWidth?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // Unmeasured (no layout, a hidden tab) keeps the wide table.
  const [box, flags] = useSizeFlags(LAYOUT);
  const layout: Layout = flags.single ? "single" : flags.stacked ? "stacked" : "wide";
  const toggle = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const memo = new Map<T, CleanupCells>();
  const cellsOf = (row: T) => {
    let c = memo.get(row);
    if (!c) memo.set(row, (c = cells(row)));
    return c;
  };
  const what = (r: T) => <span className="block truncate leading-5" title={cellsOf(r).whatTitle}>{cellsOf(r).what}</span>;
  const who = (r: T) => <span className="block truncate text-xs leading-4 text-muted" title={cellsOf(r).whoTitle}>{cellsOf(r).who}</span>;
  const age = (r: T) => <span className="block truncate text-xs leading-4 text-subtle">{cellsOf(r).age}</span>;
  const state = (r: T) => <span className="block truncate text-xs leading-4 text-subtle">{cellsOf(r).state}</span>;
  const columns: Column<T>[] = [
    ...(layout === "wide"
      ? [
          { key: "what", header: t("agent-bus.cleanup.col.what"), cell: what },
          { key: "who", header: t("agent-bus.cleanup.col.who"), width: "28%", cell: who },
          { key: "age", header: t("agent-bus.cleanup.col.age"), width: "4.5rem", cell: age },
          { key: "state", header: t("agent-bus.cleanup.col.state"), width: "6rem", cell: state },
        ]
      : layout === "stacked"
      ? [
          { key: "what", header: `${t("agent-bus.cleanup.col.what")} · ${t("agent-bus.cleanup.col.who")}`, cell: (r: T) => <>{what(r)}{who(r)}</> },
          { key: "state", header: `${t("agent-bus.cleanup.col.state")} · ${t("agent-bus.cleanup.col.age")}`, width: "6.5rem", cell: (r: T) => <>{state(r)}{age(r)}</> },
        ]
      : [
          {
            key: "what",
            header: t("agent-bus.cleanup.col.what"),
            cell: (r: T) => (
              <>
                {what(r)}
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs leading-4 text-subtle">
                  <span className="min-w-0 max-w-full truncate text-muted" title={cellsOf(r).whoTitle}>{cellsOf(r).who}</span>
                  <span aria-hidden>·</span>
                  <span className="min-w-0 max-w-full truncate">{cellsOf(r).state}</span>
                  <span aria-hidden>·</span>
                  <span className="min-w-0 max-w-full truncate">{cellsOf(r).age}</span>
                </span>
              </>
            ),
          },
        ]),
    {
      key: "action",
      header: <span className="sr-only">{t("agent-bus.cleanup.col.action")}</span>,
      width: actionWidth,
      align: "right",
      // Buttons act on their own; a click here never opens the row.
      cell: (r) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {cellsOf(r).action}
        </div>
      ),
    },
  ];
  return (
    <div ref={box} data-testid={testId} data-layout={layout}>
      <DataTable
        columns={columns}
        groups={[{ key: "all", label: null, rows: [...rows] }]}
        rowKey={rowKey}
        foldPrefix={foldPrefix}
        rowProps={(row) => {
          const key = rowKey(row);
          if (details(row) === null) return { "data-row-id": key, "data-testid": `${testId}-row` };
          const expanded = open.has(key);
          return {
            className: "cursor-pointer",
            tabIndex: 0,
            "aria-expanded": expanded,
            "data-row-id": key,
            "data-testid": `${testId}-row`,
            onClick: () => toggle(key),
            onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
              if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
              e.preventDefault();
              toggle(key);
            },
          };
        }}
        after={(row) =>
          open.has(rowKey(row)) ? (
            <tr className="border-b border-border/60" data-testid={`${testId}-details`}>
              <td colSpan={columns.length} className="bg-surface-2/40 px-3 py-2 text-xs">
                {details(row)}
              </td>
            </tr>
          ) : null
        }
      />
    </div>
  );
}
