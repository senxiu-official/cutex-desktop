// 接下来 keeps still while rows come and go quickly (owner 2026-12-09: a busy host's 「主机正忙，等待发送」 hold flipping on
// and off every second shook the conversation). The tray sits right above the input box, so every change of its height
// moves the timeline's bottom edge. Rows still appear at once; a row that leaves keeps its space for STEADY_GRACE_MS (a
// row coming back in that time changes nothing), and a tray that empties stays for that time before it goes. The pure
// rules, shared by the desktop's QueuePanel (renderer lib/steadyTray) and the phone's (cutex-mobile lib/steadyTray),
// which measure and hold.

export const STEADY_GRACE_MS = 2000;
/** The tallest a leaving row is taken to be (a 24 px row, or a row with its two-line note). */
export const MAX_ROW_PX = 48;

/**
 * The height the tray keeps after `rows` went down: the height it had before (null = no hold). `natural`: the tray's
 * height without a hold now. `maxRowPx`: the tallest a leaving row can be (the phone's rows are taller).
 */
export function heldHeight(prev: { rows: number; height: number }, rows: number, natural: number, maxRowPx = MAX_ROW_PX): number | null {
  if (!(rows < prev.rows && natural < prev.height - 0.5)) return null;
  // Never more than the rows that left could have taken (a height recorded before a same-count change can be stale).
  return Math.min(prev.height, natural + maxRowPx * (prev.rows - rows));
}

/** Whether a tray that went empty still shows: until `ms` after it last had something. */
export function lingers(lastPresentAt: number | null, now: number, ms = STEADY_GRACE_MS): boolean {
  return lastPresentAt !== null && now - lastPresentAt < ms;
}
