// Single-choice cards (docs/ui/choice-controls.md; UI audit P1-9): ChoiceGroup is the radiogroup (arrow keys / Home / End
// move to and pick the next usable card), ChoiceCard one choice. A card that cannot be picked says why (ReasonButton).
import type { KeyboardEvent, ReactNode } from "react";
import { radioKeyTarget } from "../lib/formA11y";
import { CHOICE_CARD, CHOICE_FRAME, choiceCardFace } from "../lib/choiceCard";
import { ReasonButton, type ReasonButtonProps } from "./ReasonButton";

const usable = (el: HTMLElement) => el.getAttribute("aria-disabled") !== "true" && !(el as HTMLButtonElement).disabled;

/** Arrow keys between the group's usable cards (each press picks, as native radios do). */
function onGroupKey(e: KeyboardEvent<HTMLDivElement>) {
  const cards = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")].filter((el) => el.closest("[role=radiogroup]") === e.currentTarget);
  const at = cards.indexOf(e.target as HTMLElement);
  if (at < 0) return;
  let next = radioKeyTarget(e.key, at, cards.length);
  if (next === null) return;
  e.preventDefault();
  const step = e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "End" ? -1 : 1;
  for (let tries = 0; tries < cards.length && !usable(cards[next]!); tries += 1) next = (next + step + cards.length) % cards.length;
  const card = cards[next]!;
  if (!usable(card)) return;
  card.focus();
  card.click();
}

export function ChoiceGroup({ label, className = "", children, ...data }: { label: string; className?: string; children: ReactNode } & { [key: `data-${string}`]: string | undefined }) {
  return (
    <div {...data} role="radiogroup" aria-label={label} onKeyDown={onGroupKey} className={className}>
      {children}
    </div>
  );
}

export type ChoiceCardProps = Omit<ReasonButtonProps, "role" | "title" | "children"> & {
  checked: boolean;
  /** The choice's name (one line, the card's accessible name). */
  label: ReactNode;
  /** What it means, in one plain line. */
  hint?: ReactNode;
  /** Before the text (an Icon at its default size). */
  icon?: ReactNode;
  /** After the text (a status Tag). */
  trailing?: ReactNode;
  /** More lines under the hint (a model name, a ready mark). */
  children?: ReactNode;
  /** Shown under the chosen card, in one frame with it: what to do next for this choice. */
  detail?: ReactNode;
};

export function ChoiceCard({ checked, label, hint, icon, trailing, children, detail, className = "", ...rest }: ChoiceCardProps) {
  const framed = checked && detail !== undefined && detail !== null && detail !== false;
  const card = (
    <ReasonButton {...rest} role="radio" aria-checked={checked} data-choice-card="" className={`${CHOICE_CARD} ${choiceCardFace(checked, framed)} ${framed ? "w-full" : ""} ${className}`}>
      {icon && <span className="mt-0.5 shrink-0 text-muted">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ui font-medium text-foreground">{label}</span>
        {hint && <span className="block">{hint}</span>}
        {children}
      </span>
      {trailing && <span className="shrink-0">{trailing}</span>}
    </ReasonButton>
  );
  // One wrapper either way (layout-neutral `contents` while unframed): the card button keeps its DOM node when the
  // detail opens, so the focus an arrow key just gave it stays there (review P1-9 P2-3).
  return (
    <div className={framed ? CHOICE_FRAME : "contents"} data-choice-frame={framed ? "" : undefined}>
      {card}
      {framed && <div className="px-3 pt-1 pb-2.5" data-choice-detail="">{detail}</div>}
    </div>
  );
}
