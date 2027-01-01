// The owner's typing, so a background event never takes the keyboard from it (P0 2026-12-28: 「输入的时候经常被打断」).
// Only the owner's own action moves the focus. Something that appears by itself (an agent's approval / question card)
// waits until the owner has stopped typing, and then takes the focus only from nowhere: the body, an element that is
// gone or hidden, or itself — never from a field the owner is in.
import { useEffect, useState } from "react";

/** Marks an interaction card (components/InteractionDock Card): keys typed inside one do not count as typing. */
export const INTERACTION_CARD = "data-interaction-card";
/** How long after the owner's last keystroke in a text field they still count as typing. */
export const OWNER_TYPING_IDLE_MS = 1500;

const lastKey = new WeakMap<Document, number>();
const watched = new WeakSet<Document>();

function editable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  return !!el.closest("textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), [contenteditable]:not([contenteditable=false])");
}

/** Watch the owner's keystrokes in text fields of this document (idempotent). */
export function watchOwnerTyping(doc: Document | null | undefined): void {
  if (!doc || watched.has(doc)) return;
  watched.add(doc);
  doc.addEventListener("keydown", (event) => {
    // Script-made events (an agent, a test) are not the owner's; modifier-only presses are not typing.
    if (!event.isTrusted || ["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(event.key)) return;
    record(doc, event.target);
  }, true);
}

/**
 * A keystroke in a text field, a card's own included: a card that goes away unanswered (answered elsewhere, the turn
 * interrupted) must not hand the next one — an approval — the Enter the owner meant for it (review P2 2026-12-28).
 */
function record(doc: Document, target: EventTarget | null): void {
  if (editable(target)) lastKey.set(doc, now());
}
/**
 * The owner answered a card themselves (InteractionDock's reply): their typing there is done, so the next card takes
 * the keys at once instead of after OWNER_TYPING_IDLE_MS (review P3 2026-12-28).
 */
export function ownerAnsweredCard(doc: Document | null | undefined): void {
  if (doc) lastKey.delete(doc);
}
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** Has the owner typed in a text field of this document within `ms`? */
export function ownerTypingRecently(doc: Document | null | undefined, ms = OWNER_TYPING_IDLE_MS): boolean {
  const at = doc ? lastKey.get(doc) : undefined;
  return at !== undefined && now() - at < ms;
}

/** Test seam: the owner's keystroke now, in `target` (default: the focused element; jsdom key events are not trusted). */
export function noteOwnerKeystroke(doc: Document, target: EventTarget | null = doc.activeElement): void {
  watchOwnerTyping(doc);
  record(doc, target);
}

/**
 * Where the focus may be taken from by something that appeared by itself: nowhere in particular (the body, nothing),
 * an element that is gone or no longer shown (the composer the card replaces), or inside `own`.
 */
export function focusIsFree(doc: Document, own: Element | null): boolean {
  const active = doc.activeElement as HTMLElement | null;
  if (!active || active === doc.body || active === doc.documentElement || !active.isConnected) return true;
  if (own && own.contains(active)) return true;
  return typeof active.getClientRects === "function" && active.getClientRects().length === 0;
}

/**
 * True from the moment `trigger` turns on while the owner is typing in `doc`, until they have stopped for
 * OWNER_TYPING_IDLE_MS. The caller keeps what the owner types into (the composer) as it was meanwhile.
 */
export function useOwnerTypingHold(trigger: boolean, doc: Document | null | undefined): boolean {
  watchOwnerTyping(doc);
  const [hold, setHold] = useState(() => trigger && ownerTypingRecently(doc));
  const [seen, setSeen] = useState(trigger);
  // Adjusted during render (not in an effect): the composer must not be hidden for even one frame.
  if (trigger !== seen) {
    setSeen(trigger);
    setHold(trigger && ownerTypingRecently(doc));
  }
  useEffect(() => {
    if (!hold) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => { if (ownerTypingRecently(doc)) timer = setTimeout(check, 250); else setHold(false); };
    timer = setTimeout(check, 250);
    return () => clearTimeout(timer);
  }, [hold, doc]);
  return trigger && hold;
}
