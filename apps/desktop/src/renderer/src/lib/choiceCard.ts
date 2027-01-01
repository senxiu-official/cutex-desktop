// The one single-choice card (docs/ui/choice-controls.md; UI audit P1-9): a bordered card per choice, the chosen one on the
// accent face. Used where each choice needs a line of its own (开始使用's host / Profile / setup choices, 新建智能体's
// project kind); a short settings choice stays a RadioList, a dialog's scope choice the delegation CHOICE row.

/** Every card: frame, padding, text, focus ring; a blocked or disabled one is dimmed and keeps no hover. */
export const CHOICE_CARD =
  "flex min-w-0 items-start gap-2 rounded-ctl border px-3 py-2 text-left text-meta text-muted transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-50";

/** A card's face by state. `framed`: the chosen card sits in the frame that also holds its detail, so it draws none. */
export function choiceCardFace(checked: boolean, framed = false): string {
  if (checked) return framed ? "border-transparent bg-transparent" : "border-accent bg-accent-soft";
  return "border-border bg-background hover:bg-hover aria-disabled:hover:bg-background disabled:hover:bg-background";
}

/** The chosen card and its detail (what to do next for that choice) in one accent frame. */
export const CHOICE_FRAME = "rounded-ctl border border-accent bg-accent-soft";
