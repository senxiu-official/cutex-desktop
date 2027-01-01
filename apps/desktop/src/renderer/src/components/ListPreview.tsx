// A list on a page it shares (docs/ui/long-list.md §0, owner 2026-12-19): up to ON_PAGE rows (the caller picks them),
// what they were chosen by, and 「全部（M）›」 with a one-line summary to the list's own page. 「全部」 is there whenever a
// row is not on the card (review 3dd355ca4 P2-2: five identities with two in use, or one archived, left no way in); with
// none of the chosen kind on the card, `none` says so instead of the basis.
import type { ComponentProps, ReactNode } from "react";
import { useI18n } from "../i18n";
import { SubPageRow } from "./settings/Form";

export function ListPreview({ total, shown, basis, none, summary, effect, onAll, head, aside, children }: {
  /** Every row of the list. */
  total: number;
  /** The rows on the card (children). */
  shown: number;
  /** Why these rows (「最近使用，开着标签的在前」): shown when some rows are left out. */
  basis: string;
  /** No row qualifies for the card but the list has some (「没有在用的身份」). */
  none: string;
  summary?: ReactNode;
  /** What the rows do (SubPageRow `effect`), so the card keeps its tags. */
  effect?: ComponentProps<typeof SubPageRow>["effect"];
  onAll(): void;
  /** Above the rows, sticky within them (a card's FailedAwayNotes): it stops above 「全部」, so it never covers it
   *  (review 1803b20c1 P3). */
  head?: ReactNode;
  /** At the right of the basis line, over the rows' own controls (a column's title). */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const more = total > shown;
  return (
    <div data-list-preview={total} data-list-preview-shown={shown}>
      <div data-list-preview-rows="">
        {head}
        {(more || aside) && (
          <div className="flex min-w-0 flex-wrap items-end gap-x-3 pt-2 pb-0.5 text-xs text-subtle">
            {more && <p data-list-basis={shown ? "" : "none"}>{shown ? basis : none}</p>}
            {aside && <div className="ml-auto" data-list-aside="">{aside}</div>}
          </div>
        )}
        {children}
      </div>
      {more && <SubPageRow title={t("list.all", { n: total })} summary={summary} effect={effect} onOpen={onAll} />}
    </div>
  );
}
