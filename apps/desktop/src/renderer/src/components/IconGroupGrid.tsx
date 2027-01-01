// The grouped line-icon grid every icon picker shows (owner 2026-12-16, board #42 「各入口可选范围不一样」): the project
// icon picker's 图标 tab and the Shelf page's 名称和图标 popover. Groups come from lib/folderIcons (searchFolderIcons, or
// a wrapper that puts the choice in use first: lib/projectIcons projectIconGroups, lib/shelfIcons pageIconGroups);
// a group of id `current` / `matched` has no heading. Icons draw at the vocabulary's `md` tier (packages/ui-icons).
import { Icon } from "@cutex-desktop/ui-icons";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../i18n";
import { iconGroupKey } from "../lib/folderIcons";

export interface IconGridGroup {
  id: string;
  icons: readonly { id: string; Icon: LucideIcon }[];
}

export function IconGroupGrid({ groups, selected, onPick, empty, data }: {
  groups: readonly IconGridGroup[];
  /** The chosen id (null: none shown selected). */
  selected: string | null;
  onPick(id: string): void;
  /** Shown when no group is left (a search with no match). */
  empty: string;
  /** The attribute each icon button carries with its id (tests and probes find a choice by it). */
  data: `data-${string}`;
}) {
  const { t } = useI18n();
  return (
    <>
      {groups.map((g) => (
        <section key={g.id} data-icon-group={g.id} className="w-full">
          {iconGroupKey(g.id) && <p className="px-1 pt-1 text-caption text-subtle">{t(iconGroupKey(g.id)!)}</p>}
          <div className="flex flex-wrap gap-0.5">
            {g.icons.map((i) => {
              const on = selected === i.id;
              return (
                <button
                  key={i.id}
                  type="button"
                  {...{ [data]: i.id }}
                  data-tip={i.id}
                  aria-label={i.id}
                  aria-pressed={on}
                  onClick={() => onPick(i.id)}
                  className={`press flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground ${on ? "bg-surface-2 text-foreground ring-1 ring-accent" : ""}`}
                >
                  <Icon icon={i.Icon} size="md" />
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {groups.length === 0 && <p className="w-full px-1 py-6 text-center text-xs text-subtle">{empty}</p>}
    </>
  );
}
