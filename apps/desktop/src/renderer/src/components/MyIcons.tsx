import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { useApp } from "../store";
import { avatarFromIcon, iconText, matchingIcons, useIconPacks, type IconItem } from "../lib/iconPacks";
import { PackBitmap } from "./PackBitmap";

type Props = {
  query: string;
  selected?: string;
  pack?: string;
  onPick(item: IconItem): void;
  manage?: boolean;
  hint?: string;
};

/** The same searchable private section inside the project, page, folder and avatar grids. */
export function MyIcons({ query, selected, pack, onPick, manage = true, hint }: Props) {
  const { t, locale } = useI18n();
  const { index, packs } = useIconPacks();
  const [limit, setLimit] = useState(56);
  const matches = useMemo(() => matchingIcons(index.values(), query, pack), [index, query, pack]);
  if (!window.cutex?.iconPacks || (manage && query && !matches.length)) return null;
  const groups = new Map<string, { label: string; items: IconItem[] }>();
  for (const item of matches.slice(0, limit)) {
    const group = item.group && iconText(item.group, locale);
    const id = item.pack.id + "/" + (group ?? "");
    const row = groups.get(id) ?? { label: [!pack && iconText(item.pack.name, locale), group].filter(Boolean).join(" · "), items: [] };
    row.items.push(item);
    groups.set(id, row);
  }
  return (
    <div className="w-full min-w-0" data-my-icons="">
      {manage && <div className="flex items-center justify-between gap-2 px-1 py-0.5">
        <span className="text-xs font-medium text-foreground">{t("iconPacks.mine")}</span>
        <button type="button" onClick={() => useApp.getState().openSettings("appearance", { anchor: "icon-packs" })}
          className="rounded px-1 py-0.5 text-caption text-muted hover:bg-surface-2 hover:text-foreground">{t(packs.length ? "iconPacks.manage" : "iconPacks.import")}</button>
      </div>}
      {matches.length > 0 && hint && <p className="px-1 text-caption text-subtle">{hint}</p>}
      {[...groups].map(([id, group]) => <div key={id}>
        {group.label && <div className="truncate px-1 pt-1 text-caption text-subtle">{group.label}</div>}
        <div className="flex flex-wrap gap-0.5">
          {group.items.map(item => {
            const name = iconText(item.name, locale);
            return <button type="button" key={item.key} data-private-icon={item.key} aria-label={name} aria-pressed={item.key === selected}
              data-tip={name} onClick={() => onPick(item)}
              className={`press flex h-7 w-7 items-center justify-center rounded-md hover:bg-surface-2 ${selected === item.key ? "bg-surface-2 ring-1 ring-accent" : ""}`}>
              <PackBitmap picture={{ key: item.key }} size={20}><span className="text-xs text-muted">{[...name][0]}</span></PackBitmap>
            </button>;
          })}
        </div>
      </div>)}
      {!manage && !matches.length && <p className="p-2 text-xs text-muted">{t("section.lookIconNoMatch")}</p>}
      {matches.length > limit && <button type="button" className="rounded-md px-2 py-1 text-xs hover:bg-surface-2" onClick={() => setLimit(limit + 56)}>{t("iconPacks.more")}</button>}
    </div>
  );
}

export function AvatarIcons({ onPick }: { onPick(src: string): void }) {
  const { t } = useI18n();
  const { packs } = useIconPacks();
  const [query, setQuery] = useState("");
  const [error, setError] = useState(false);
  const choice = useRef(0);
  // A host switch unmounts this picker. A late bitmap must not update its replacement form.
  useEffect(() => () => { choice.current++; }, []);
  if (!window.cutex?.iconPacks) return null;
  return <div className="w-full space-y-1">
    {!!packs.length && <div role="search" aria-label={t("iconPacks.search")}>
      <input value={query} onChange={e => setQuery(e.target.value)} aria-label={t("iconPacks.search")} placeholder={t("iconPacks.search")}
        className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs" />
    </div>}
    <div className="max-h-44 overflow-y-auto p-1">
      <MyIcons query={query} hint={t("iconPacks.avatar")} onPick={async item => {
        const request = ++choice.current;
        const url = await avatarFromIcon(item);
        if (request !== choice.current) return;
        setError(!url);
        if (url) onPick(url);
      }} />
    </div>
    {error && <p role="alert" className="text-xs text-danger">{t("iconPacks.readError")}</p>}
  </div>;
}
