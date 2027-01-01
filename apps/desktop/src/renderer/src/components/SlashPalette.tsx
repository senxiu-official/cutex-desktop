// Popup above the composer for the slash-command palette and @-file mentions: title, rows of
// "sigil+name  muted description", the keyboard-selected row highlighted, footer hint.
// Keyboard handling lives in the Composer (the textarea keeps focus).
import { useEffect, useRef, type ReactNode, Fragment } from "react";
import { Icon } from "@cutex-desktop/ui-icons";


export interface PaletteRow {
  key: string;
  label: string;
  description?: string;
  disabled?: boolean;
  /** Small trailing tag (e.g. "skill"). */
  tag?: string;
  group?: string;
  icon?: ReactNode;
  /** Right after the label (an agent row's profile chip, components/AgentProfileChip). */
  meta?: ReactNode;
  ariaLabel?: string;
}

export function SlashPalette({
  title,
  rows,
  selected,
  empty,
  footer,
  onHover,
  onPick,
  listId,
  header,
}: {
  title: string;
  /** Under the title, outside the listbox (the @ list's category strip). */
  header?: ReactNode;
  rows: PaletteRow[];
  selected: number;
  empty: string;
  footer?: string;
  onHover(index: number): void;
  onPick(index: number): void;
  listId?: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <div data-popover="" className="float absolute right-0 bottom-full left-0 z-[160] mb-1.5 p-1" onMouseDown={(e) => e.preventDefault()}>
      <div className="px-2.5 pt-1.5 pb-1 text-xs text-subtle">{title}</div>
      {header}
      <div ref={list} id={listId} role="listbox" aria-label={title} className="float-scroll max-h-64 overflow-y-auto">
        {rows.length === 0 && <p className="px-2.5 py-1.5 text-sm text-subtle">{empty}</p>}
        {rows.map((row, i) => (<Fragment key={row.key}>
          {row.group && row.group !== rows[i - 1]?.group && <div role="presentation" className="px-2.5 pt-2 pb-1 text-xs font-medium text-subtle">{row.group}</div>}
          <button
            id={listId ? `${listId}-${i}` : undefined}
            type="button"
            data-index={i}
            role="option"
            aria-label={row.ariaLabel}
            aria-selected={i === selected}
            onMouseMove={() => i !== selected && onHover(i)}
            onClick={() => onPick(i)}
            className={`flex w-full items-baseline gap-2.5 rounded-lg px-2.5 py-1.5 text-left ${i === selected ? "bg-surface-2" : ""} ${row.disabled ? "opacity-50" : ""}`}
          >
            {row.icon && <span aria-hidden="true" className="shrink-0 self-center">{row.icon}</span>}
            <span className="min-w-0 max-w-[60%] truncate text-sm text-foreground">{row.label}</span>
            {row.meta && <span className="inline-flex min-w-0 max-w-[30%] shrink">{row.meta}</span>}
            {row.description && <span className="min-w-0 flex-1 truncate text-sm text-subtle">{row.description}</span>}
            {row.tag && <span className="ml-auto shrink-0 rounded bg-surface-2 px-1.5 py-px text-caption/[inherit] text-muted">{row.tag}</span>}
          </button>
        </Fragment>))}
      </div>
      {footer && (
        <div className="mt-1 flex items-center gap-2 border-t border-border px-2.5 pt-1.5 pb-1 text-xs text-subtle">
          <Icon name="info" className="shrink-0" />
          <span>{footer}</span>
        </div>
      )}
    </div>
  );
}
