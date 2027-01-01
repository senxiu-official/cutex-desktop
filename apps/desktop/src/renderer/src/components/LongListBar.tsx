// The bar over a long list (docs/ui/long-list.md): the filter once the list is long (or while it holds a query), what
// the list is ordered by, and — for a list the host pages — that the filter only looks at what is loaded.
// Review 988db6ac8: a fixed order says what it is; an empty result over loaded pages does not read as 「nothing at all」.
import { useI18n } from "../i18n";
import { FILTER_FROM } from "../lib/listFilter";
import type { LongList } from "../lib/longList";
import { TextInput } from "./settings/Form";

/** `order`: what the list is ordered by; left out where a list only gained the filter (长列表 C) and keeps its own order. */
export function LongListBar({ list, order, loadedOnly = false }: { list: Pick<LongList<unknown>, "total" | "query" | "setQuery">; order?: string; loadedOnly?: boolean }) {
  const { t } = useI18n();
  const filtering = list.total > FILTER_FROM || !!list.query;
  if ((list.total < 2 || !order) && !filtering) return null;
  return (
    <div role="search" className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-long-list-bar="">
      {filtering && (
        <span data-settings-list-filter="">
          <TextInput search value={list.query} onChange={list.setQuery} width="w-56" label={t("settings.filter")} placeholder={t("settings.filter")} />
        </span>
      )}
      {order && <span className="text-xs text-subtle" data-list-order="">{order}</span>}
      {filtering && loadedOnly && <span className="text-xs text-subtle" data-list-loaded-only="">{t("list.loadedOnly")}</span>}
    </div>
  );
}

/** Nothing matches: over loaded pages it says so; while row names are still being read it does not claim 「none」. */
export function FilterNone({ loadedOnly = false, resolving = false }: { loadedOnly?: boolean; resolving?: boolean }) {
  const { t } = useI18n();
  return <p className="py-2 text-xs text-subtle" data-list-filter-none={resolving ? "resolving" : loadedOnly ? "loaded" : ""}>{t(resolving ? "list.resolving" : loadedOnly ? "list.noneLoaded" : "settings.filterNone")}</p>;
}
