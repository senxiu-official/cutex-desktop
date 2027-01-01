// The composer's text box (发送区 A, owner 2026-12-24; typing flicker study the same day).
//
// The browser sizes the textarea to its text with `field-sizing: content`, between one line and the cap (15rem, or the
// short pane's `--composer-input-max`, lib/shortPane). The old JS fit wrote `height: auto` and then `scrollHeight px`
// on every keystroke: two style writes and a forced synchronous layout per key, and the heaviest script while typing.
// Native sizing never collapses the box mid-keystroke and does no layout in script. Overlay scrollbars take no width
// (styles.css), and the buttons live in their own row below the text, so the text's width is the same before and after
// the box starts to scroll.
export const COMPOSER_TEXTAREA = "max-h-[min(15rem,var(--composer-input-max,15rem))] min-h-[calc(1lh+0.5rem)] w-full resize-none bg-transparent py-1 outline-none [field-sizing:content]";
/** The mention editor (after an @mention; contenteditable): a block as tall as its text between the same bounds, one
 *  line + padding at least — exactly the textarea's box, so the swap on the first @ does not jump (owner 2026-10-25). */
export const COMPOSER_EDITOR = "max-h-[min(15rem,var(--composer-input-max,15rem))] min-h-[calc(1lh+0.5rem)] w-full min-w-0 overflow-y-auto whitespace-pre-wrap break-words bg-transparent py-1 outline-none";
