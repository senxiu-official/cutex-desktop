import { Fragment, memo, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject, type ReactNode } from "react";
import { Icon } from "@cutex-desktop/ui-icons";
import { isImeComposing } from "../lib/ime";
import { Popover } from "./Menu";
import { SettingsGroup } from "./settings/Form";
import { EntityIcon, EntityMention } from "./EntityIcon";
import { entityIconSlot, type EntityRef } from "../lib/entityIcon";
import { useProjectIcons } from "../lib/projectIconSync";
import { useStaggeredCount } from "../lib/useStagger";
import { menuRow } from "../lib/menuRow";

/** `detail`: a quiet second text at the row's end (e.g. an agent's project in the 当前与最近 group).
 * `hiddenUntilSearch`: listed only once something is typed (quick chats in agent pickers).
 * `entity`: the agent / project / Profile the row names, drawn as its icon before the label (and in the trigger).
 * `groupEntity`: what the group names (a project), its icon before the group's header. */
export type SearchablePickerOption = { value: string; label: string; title?: string; group: string; searchText?: string; disabled?: boolean; /** Why it is disabled: the row's hover (a disabled button gets no hover, so its wrapper carries it). */ disabledReason?: string; detail?: string; hiddenUntilSearch?: boolean; entity?: EntityRef | null; groupEntity?: EntityRef | null;
  /** The object `detail` names (an agent's project): its icon before the detail text, which stays the searched words. */
  detailEntity?: EntityRef | null;
  /** An action row (「新项目…」): shown whatever is typed, so it stays at the top while filtering. */
  pinned?: boolean;
  /** A plain icon (＋) in the entity icon slot, for a row that names no entity. */
  icon?: ReactNode };
const searchable = (value: string) => value.normalize("NFKC").toLocaleLowerCase();
import { SEARCH_FIELD as FIELD } from "../lib/searchField";

/** Content only: the enclosing Popover or MenuFlyout owns positioning (and, without `onDismiss`, dismissal).
 * WAI-ARIA: the search field is an editable combobox (it keeps focus: aria-activedescendant names the active
 * option) over a listbox of options, grouped under their headers; a select's trigger (EntitySelect,
 * SearchableSelect) is a combobox whose popup is this listbox (`listboxId`). */
export function SearchablePickerBody({ options, onPick, placeholder, emptyLabel, label, hiddenNote, current, onDismiss, listboxId }: {
  options: readonly SearchablePickerOption[]; onPick(value: string): void;
  placeholder: string; emptyLabel: string; label?: string;
  /** The chosen value (a select's): it starts active, scrolled into view, carries a check and aria-selected. */
  current?: string;
  /** Shown under the list while `hiddenUntilSearch` rows are hidden (gets their count). */
  hiddenNote?: (count: number) => string;
  /** Escape closes this popup only (a Popover's `dismiss`): the key stops here, so a surrounding dialog or form
   *  keeps it. Without it (a context-menu flyout) Escape goes on to the menu, which closes its own level. */
  onDismiss?(): void;
  /** The listbox's id, for the trigger's aria-controls. */
  listboxId?: string;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string | null>(() => current !== undefined && options.some(option => option.value === current && !option.disabled) ? current : null);
  const input = useRef<HTMLInputElement>(null);
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const composing = useRef(false);
  const id = useId();
  const listId = listboxId ?? `${id}-options`;
  const filtered = useMemo(() => {
    const term = searchable(query.trim());
    return term ? options.filter(option => option.pinned || searchable(`${option.label}\n${option.group}\n${option.searchText ?? ""}`).includes(term)) : options.filter(option => !option.hiddenUntilSearch);
  }, [options, query]);
  const hidden = query.trim() ? 0 : options.filter(option => option.hiddenUntilSearch).length;
  const enabled = filtered.filter(option => !option.disabled);
  const selected = enabled.find(option => option.value === active);
  const itemId = (value: string) => `${id}-${encodeURIComponent(value)}`;
  useEffect(() => {
    if (current !== undefined) rows.current.get(current)?.scrollIntoView?.({ block: "nearest" });
    // On open only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // One icon slot for every row (the widest project text icon), so the labels line up (components/EntityIcon).
  const projectIcons = useProjectIcons();
  const iconSlot = useMemo(() => options.some(option => option.entity) ? entityIconSlot(options.map(option => option.entity), projectIcons) : 0, [options, projectIcons]);
  // Icons past the first rows mount a chunk per frame (lib/useStagger).
  const iconRows = useStaggeredCount(filtered.length, !!iconSlot);
  // Consecutive options sharing a group: one listbox group under its header.
  const runs = useMemo(() => {
    const out: { group: string; groupEntity: EntityRef | null; start: number; options: SearchablePickerOption[] }[] = [];
    filtered.forEach((option, index) => {
      const last = out.at(-1);
      if (last && last.group === option.group) last.options.push(option);
      else out.push({ group: option.group, groupEntity: option.groupEntity ?? null, start: index, options: [option] });
    });
    return out;
  }, [filtered]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      if (!onDismiss || composing.current || isImeComposing(event)) return;
      // Only the popup closes: not the dialog around it (preventDefault also keeps a native <dialog>'s cancel).
      event.preventDefault();
      event.stopPropagation();
      onDismiss();
      return;
    }
    event.stopPropagation();
    if (composing.current || isImeComposing(event)) return;
    const inSearch = event.target === input.current;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!enabled.length) return;
      const at = enabled.findIndex(option => option.value === active);
      const next = enabled[event.key === "ArrowDown" ? (at + 1) % enabled.length : (at <= 0 ? enabled.length : at) - 1]!;
      setActive(next.value);
      const row = rows.current.get(next.value);
      if (!inSearch) row?.focus();
      row?.scrollIntoView?.({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = selected ?? enabled[0];
      if (option) onPick(option.value);
    } else if (!inSearch && !event.ctrlKey && !event.metaKey && !event.altKey && Array.from(event.key).length === 1) {
      event.preventDefault();
      setQuery(previous => previous + event.key);
      setActive(null);
      input.current?.focus();
    }
  };

  return <div role="group" aria-label={label} className="flex min-h-0 max-h-[calc(100dvh-48px)] flex-col" onKeyDown={onKeyDown}>
    <div className="sticky top-0 z-10 shrink-0 bg-surface p-1">
      <SettingsGroup navigation agents="none" source="local"><input ref={input} autoFocus data-menu-search="" type="search" aria-label={label ?? placeholder} placeholder={placeholder}
        role="combobox" aria-expanded aria-autocomplete="list" aria-controls={listId} aria-activedescendant={selected ? itemId(selected.value) : undefined}
        value={query} onChange={event => { setQuery(event.target.value); setActive(null); }}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        className={`w-full ${FIELD}`} /></SettingsGroup>
    </div>
    <div className="min-h-0 max-h-[min(24rem,calc(100dvh-8rem))] overflow-y-auto overscroll-contain">
      {!filtered.length && !(hiddenNote && hidden) && <p role="status" className="px-2.5 py-2 text-sm text-subtle">{emptyLabel}</p>}
      <div role="listbox" id={listId} aria-label={label ?? placeholder}>
        {runs.map(run => {
          const items = run.options.map((option, i) => <PickerRow key={option.value} option={option} id={itemId(option.value)} rows={rows} active={selected?.value === option.value}
            iconSlot={iconSlot} showIcon={run.start + i < iconRows} chosen={current !== undefined ? option.value === current : null} onActive={setActive} onPick={onPick} />);
          if (!run.group) return <Fragment key={`run:${run.start}`}>{items}</Fragment>;
          const header = `${id}-group-${run.start}`;
          return <div key={`run:${run.start}`} role="group" aria-labelledby={header}>
            <div id={header} role="presentation" className="px-2.5 pt-2 pb-1 text-xs text-subtle">{run.groupEntity ? <EntityMention entity={run.groupEntity}>{run.group}</EntityMention> : run.group}</div>
            {items}
          </div>;
        })}
      </div>
      {hiddenNote && hidden > 0 && <p role="note" data-picker-hidden="" className="px-2.5 py-2 text-xs text-subtle">{hiddenNote(hidden)}</p>}
    </div>
  </div>;
}

/** One option row. Memoised: its props are stable while other rows change (icons mounting, the active row moving). */
const PickerRow = memo(function PickerRow({ option, id, rows, active, chosen, iconSlot, showIcon, onActive, onPick }: {
  option: SearchablePickerOption; id: string; rows: MutableRefObject<Map<string, HTMLButtonElement>>;
  /** The keyboard-active option (the search field's aria-activedescendant). */
  active: boolean;
  /** A select's list: whether this is its current value (a check, aria-selected); null = no current value
   *  (an add / jump picker), where the active option is the selected one. */
  chosen: boolean | null;
  /** 0 = no option of the list has an icon. */
  iconSlot: number; showIcon: boolean; onActive(value: string): void; onPick(value: string): void;
}) {
  const check = chosen ? <Icon name="checked" className="shrink-0 text-accent" /> : null;
  const row = <button type="button" role="option" id={id} title={option.title} data-value={option.value} disabled={option.disabled} aria-disabled={option.disabled || undefined} aria-description={option.disabled ? option.disabledReason : undefined}
    aria-selected={chosen ?? active}
    ref={node => { if (node) rows.current.set(option.value, node); else rows.current.delete(option.value); }}
    onFocus={() => onActive(option.value)}
    onClick={() => { if (!option.disabled) onPick(option.value); }}
    className={`${menuRow({ active, hover: true, press: false, block: true })} focus:bg-surface-2`}>
    {iconSlot
      ? <span className="flex min-w-0 items-center gap-2">{option.entity && showIcon ? <EntityIcon entity={option.entity} slot={iconSlot} /> : option.icon ? <span className="flex shrink-0 items-center justify-center text-subtle" style={{ width: Math.max(iconSlot, 16), height: 16 }} aria-hidden>{option.icon}</span> : <span className="shrink-0" style={{ width: iconSlot, height: 16 }} aria-hidden />}<span className="min-w-0 flex-1 truncate">{option.label}</span>{option.detail && <Detail option={option} />}{check}</span>
      : option.detail || check
      ? <span className="flex min-w-0 items-baseline gap-2"><span className="min-w-0 flex-1 truncate">{option.label}</span>{option.detail && <span className="max-w-[45%] shrink-0 truncate text-xs text-subtle">{option.detail}</span>}{check}</span>
      : <span className="block truncate">{option.label}</span>}
  </button>;
  return option.disabled && option.disabledReason ? <span className="block [&>button]:pointer-events-none" data-tip={option.disabledReason} data-option-disabled-reason="">{row}</span> : row;
});

export function SearchableSelect({ value, options, onChange, placeholder, emptyLabel, label, disabled, width = "w-56", triggerText, triggerClassName, hiddenNote }: {
  value: string; options: readonly SearchablePickerOption[]; onChange(value: string): void;
  placeholder: string; emptyLabel: string; label: string; disabled?: boolean; width?: string;
  triggerText?: string; triggerClassName?: string; hiddenNote?: (count: number) => string;
}) {
  const selected = options.find(option => option.value === value);
  const text = selected?.label ?? triggerText ?? placeholder;
  const listboxId = useId();
  return <Popover disabled={disabled} triggerLabel={label} triggerTitle={text} width={width} panelScrolls
    triggerProps={{ role: "combobox", "aria-haspopup": "listbox", "aria-controls": listboxId }}
    triggerClassName={triggerClassName ?? `flex items-center justify-between gap-2 ${width} ${FIELD}`}
    trigger={<><span className="inline-flex min-w-0 items-center gap-1.5 align-middle">{selected?.entity && <EntityIcon entity={selected.entity} />}<span className="min-w-0 truncate">{text}</span></span><Icon name="expand" className="shrink-0 text-subtle" /></>}>
    {(_close, dismiss) => <SearchablePickerBody options={options} placeholder={placeholder} emptyLabel={emptyLabel} label={label} listboxId={listboxId}
      hiddenNote={hiddenNote} onDismiss={dismiss} onPick={next => { onChange(next); dismiss(); }} />}
  </Popover>;
}

/** A row's quiet second text; a named object (`detailEntity`) keeps its own icon before it (docs/ui/identity.md B4). */
function Detail({ option }: { option: SearchablePickerOption }) {
  if (!option.detailEntity) return <span className="max-w-[45%] shrink-0 truncate text-xs text-subtle">{option.detail}</span>;
  return (
    <span className="flex max-w-[45%] min-w-0 shrink-0 items-center gap-1 text-xs text-subtle" data-picker-detail-entity={option.detailEntity.kind}>
      <EntityIcon entity={option.detailEntity} />
      <span className="min-w-0 truncate">{option.detail}</span>
    </span>
  );
}
