// The failures of a long list's rows that are not readable where they are (lib/failedAway), above the list. On a card
// (`sticky`): it stays at the top of the view while the card is on screen (review 5d2720432 P2-1), on the page's own
// background so the rows scroll under it; in a ListSubPage the bar's `notice` holds the same lines instead.
import { useLayoutEffect, useState } from "react";
import { useOwnerWindow } from "../lib/ownerContext";
import { Icon } from "@cutex-desktop/ui-icons";
import { useSurfaceBehind } from "../lib/surfaceBehind";
import { useI18n } from "../i18n";
import { FAILED_AWAY_RESIZED, type FailedAwayNote } from "../lib/failedAway";

/** One failure: `full` (opened) wraps its whole text — name and reason — instead of cutting it to one line. Folded, a
 *  `name` is capped at 40% of the line so a long one cannot push the reason out (review 7d2b22e99 P3). */
function Line({ note, attr, full }: { note: FailedAwayNote; attr: string; full: boolean }) {
  return (
    <span className={`flex min-w-0 gap-1.5 ${full ? "items-start" : "items-center"}`} {...{ [attr]: note.id }}>
      {full ? <span className="min-w-0 break-words whitespace-normal" data-failed-away-text="">{note.name}{note.name ? " " : null}{note.text}</span>
        : note.name ? <span className="flex min-w-0 flex-1 gap-1"><span className="max-w-[40%] shrink-0 truncate" data-failed-away-name="">{note.name}</span><span className="min-w-0 flex-1 truncate" data-failed-away-text="">{note.text}</span></span>
        : <span className="min-w-0 truncate" data-failed-away-text="">{note.text}</span>}
      <button type="button" className="shrink-0 text-subtle hover:text-foreground" aria-label={note.dismiss} title={note.dismiss} onClick={note.onDismiss}><Icon name="close" size="xs" /></button>
    </span>
  );
}

/** The lines (also a ListSubPage `notice`, given only when there are notes). Folded: one line, which may be cut — the
 *  first failure, and 「+N」 for the others or 展开 for a single one. Opened: every failure in full (name and reason
 *  wrapped, review adeaf698c P2: a long name pushed the reason out) in a box of its own height that scrolls, so the
 *  filter, the rows, 全部 and the pager stay usable (review 9585655f1 P2-1); 收起 folds it back. */
export function FailedAwayLines({ notes, attr }: { notes: readonly FailedAwayNote[]; attr: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const win = useOwnerWindow();
  // Opened, folded, a note added or closed: the lines under a stuck card note are measured again (review 1803b20c1 P2).
  useLayoutEffect(() => { win.dispatchEvent(new Event(FAILED_AWAY_RESIZED)); }, [open, notes.length, win]);
  if (!notes.length) return null;
  const more = notes.length - 1;
  return (
    <span className="flex min-w-0 flex-col gap-0.5" data-failed-away-count={notes.length}>
      <span className="flex min-w-0 items-center gap-2">
        {open ? <span className="min-w-0 truncate">{t("list.failedN", { n: notes.length })}</span> : <Line note={notes[0]!} attr={attr} full={false} />}
        <button type="button" className="shrink-0 text-accent hover:underline" aria-expanded={open} data-failed-away-more="" onClick={() => setOpen((v) => !v)}>{open ? t("list.fold") : more > 0 ? t("list.moreN", { n: more }) : t("list.failedOpen")}</button>
      </span>
      {open && <span className="flex max-h-24 min-w-0 flex-col gap-1 overflow-y-auto overscroll-contain" data-failed-away-all="">{notes.map((n) => <Line key={n.id} note={n} attr={attr} full />)}</span>}
    </span>
  );
}

/** Above a card's rows: sticky at the top of the view while the card is on screen. */
export function FailedAwayNotes({ notes, attr }: { notes: readonly FailedAwayNote[]; attr: string }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const bg = useSurfaceBehind(el);
  if (!notes.length) return null;
  return (
    <div ref={setEl} role="alert" className="sticky top-0 z-[6] -mx-1 mb-2 flex flex-col gap-0.5 px-1 py-1.5 text-xs text-danger-text" style={bg ? { background: bg } : undefined} data-failed-away="">
      <FailedAwayLines notes={notes} attr={attr} />
    </div>
  );
}
