// Long lists batch 2 (owner 2026-12-19, docs/ui/long-list.md §0): a list on a page it shares whose rows carry state that
// a settings sub-page would not have (an open form, a draft, a group of a page that is itself a sub-page). Five rows and
// 「全部（M）›」; 全部 lists every row in place — the sticky filter, pages and 返回. InPlaceList keeps the in-place 全部 and
// 返回; ListCard draws both views (review 1803b20c1: one renderer for the card and the full list).
import { useState, type ComponentProps, type ReactNode } from "react";
import { useI18n } from "../../i18n";
import { ON_PAGE } from "../../lib/listPages";
import { ListCard, type ListGroups } from "../ListCard";
import type { SubPageRow } from "./Form";

export function InPlaceList<T>({ id, items, row, group, text, basis, none, summary, placeholder, effect, away }: {
  /** The list's name (its remembered page size; the in-place list's anchor). */
  id: string;
  /** Every row, in the list's order (the first five are on the page). */
  items: readonly T[];
  row(item: T): ReactNode;
  /** Rows under group titles (ListCard `group`): items in `items` order, a group's rows next to each other. */
  group?: ListGroups<T>;
  /** What the filter matches: the words a row shows. */
  text(item: T): readonly (string | null | undefined)[];
  /** What the five are and the full list's order. */
  basis: string;
  /** The list's name, for the empty filter result. */
  none: string;
  summary?: ReactNode;
  placeholder?: string;
  effect?: ComponentProps<typeof SubPageRow>["effect"];
  /** The rows' failures not readable where they are (ListCard `away`). */
  away?: ComponentProps<typeof ListCard<T>>["away"];
}) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const open = all && items.length > ON_PAGE;
  const list = <ListCard all={open} items={items} id={id} anchor={`${id}-all`} text={text} row={row} group={group} basis={basis} none={none} summary={summary}
    effect={effect} order={basis} placeholder={placeholder} empty={none} away={away} onAll={() => setAll(true)} />;
  if (!open) return list;
  return (
    <div data-in-place-list={id}>
      <button type="button" className="mb-1 text-xs text-accent hover:underline" onClick={() => setAll(false)} data-in-place-back="">{t("settings.back")}</button>
      {list}
    </div>
  );
}
