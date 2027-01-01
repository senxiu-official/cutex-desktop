// A 接下来 row's text as a focusable trigger (cross-review of 040eefe42): hover or keyboard focus shows the app tip
// (the text up to ROW_TIP_MAX and the exact time, only while the row text is cut off); a click / Enter opens the whole
// text in the anchored panel 查看原因 uses (components/AnchoredPanel), selectable, with 复制. Esc gives focus back.
import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { rowTip } from "../lib/queueRowTime";
import { AnchoredPanel } from "./AnchoredPanel";
import { isElement } from "../lib/ownerWindow";

/** A click inside a chip of the text (it has its own action), not on the text itself. */
function fromChip(event: MouseEvent<HTMLElement>): boolean {
  const chip = isElement(event.target) ? event.target.closest("button, a, [role=link], [role=button]") : null;
  return !!chip && chip !== event.currentTarget;
}

export function RowFullText({ full, note = null, exact, className = "", children }: { full: string; /** Said under the text, not copied (e.g. only cutex's preview is here). */ note?: string | null; exact?: string | null; className?: string; children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const text = full.replace(/^[\s⏎↵]+|[\s⏎↵]+$/gu, "");
  return <>
    {/* Not a <button>: the text may hold chips with their own action (an agent / project mention, components/RowMentionText).
        A click or key on one is that chip's alone; the rest of the text opens the whole text. */}
    <span role="button" tabIndex={0} ref={anchor} aria-expanded={open} aria-haspopup="dialog"
      onClick={(event) => { event.stopPropagation(); if (!fromChip(event)) setOpen((o) => !o); }}
      onKeyDown={(event) => {
        if ((event.key !== "Enter" && event.key !== " ") || event.target !== event.currentTarget) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen((o) => !o);
      }}
      className={`min-w-0 cursor-default rounded-sm text-left focus-visible:outline focus-visible:outline-accent ${className}`}
      data-tip={rowTip(text, exact)} data-tip-overflow="" data-testid="row-text">
      {children}
    </span>
    {open && <AnchoredPanel anchor={anchor} side="above" label={t("queue.row.fullText")} onClose={(refocus) => { setOpen(false); if (refocus) anchor.current?.focus(); }} className="w-96" data-row-full-text="">
      {/* React bubbles portal events to the row: a text drag / click in here must not start the row's drag or keys. */}
      <div className="space-y-2 p-3 text-caption" onClick={(e) => e.stopPropagation()} onDragStart={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <div className="selectable max-h-72 overflow-auto whitespace-pre-wrap break-words text-foreground" data-testid="row-full-text">{text}</div>
        {note && <div className="text-subtle" data-testid="row-full-note">{note}</div>}
        <div className="flex items-center gap-2">
          {exact && <span className="flex-1 text-subtle tabular-nums">{exact}</span>}
          <button type="button" onClick={() => void navigator.clipboard?.writeText(text)} className="ml-auto rounded-md bg-surface-2 px-2 py-0.5 text-xs text-foreground hover:text-accent" data-panel-row="" data-testid="row-full-copy">{t("menu.copy")}</button>
        </div>
      </div>
    </AnchoredPanel>}
  </>;
}

/** The age on a row, focusable so keyboard users get its exact-time tip too. */
export function RowAge({ age, exact, className = "" }: { age: string | null; exact: string | null; className?: string }) {
  if (!age) return null;
  return <span tabIndex={0} className={`shrink-0 rounded-sm pl-1 text-caption font-normal whitespace-nowrap text-subtle tabular-nums focus-visible:outline focus-visible:outline-accent ${className}`} data-tip={exact ?? undefined} data-testid="row-age">{age}</span>;
}
