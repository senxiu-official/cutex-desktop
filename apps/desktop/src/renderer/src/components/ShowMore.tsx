// 「再显示 N 个（共 M 个）」 under a long list (docs/ui/long-list.md): the next page of rows, from the 改动 card's
// (modules/workspace Changes). Nothing when every row is on screen.
import type { CSSProperties } from "react";
import { useI18n } from "../i18n";
import { LIST_PAGE } from "../lib/longList";

export function ShowMore({ shown, total, page = LIST_PAGE, onMore, className = "py-1.5", style }: { shown: number; total: number; page?: number; onMore(): void; className?: string; style?: CSSProperties }) {
  const { t, locale } = useI18n();
  if (total <= shown) return null;
  return (
    <button type="button" data-list-more="" onClick={onMore} style={style} className={`press w-full text-left text-xs text-accent hover:underline ${className}`}>
      {t("list.showMore", { n: Math.min(page, total - shown).toLocaleString(locale), total: total.toLocaleString(locale) })}
    </button>
  );
}
