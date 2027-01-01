// Recoverable actions act at once and offer 撤销 instead of a click-twice / dialog confirmation (owner 2026-12-05:
// 「二次确认太过分」; inventory .claude/previews/confirm-trim/inventory.md). The window's one toast
// (lib/shelves showShelfToast, components/side/ShelfToast: 7 s, one at a time, in the window it happened in).
import { translate } from "../i18n";
import { dismissShelfToast, showShelfToast, useShelfToast } from "./shelves";

/** The 撤销 of toasts offered under a key, so a later action that makes the undo impossible can take it back. */
const keyed = new Map<string, () => void>();

/** Done already; 撤销 runs `undo` (the inverse call). A failing undo says so in a toast of its own.
 *  `key`: {@link withdrawUndo} with the same key removes this toast while it still offers 撤销. */
export function offerUndo(text: string, undo: () => unknown, key?: string): void {
  const run = () => {
    if (key && keyed.get(key) === run) keyed.delete(key);
    void (async () => {
      try {
        await undo();
      } catch (error) {
        showShelfToast(translate("undoToast.failed", { error: error instanceof Error ? error.message : String(error) }));
      }
    })();
  };
  if (key) keyed.set(key, run);
  showShelfToast(text, run);
}

/** The undo offered under `key` can no longer work (e.g. its undo records were given up): its toast goes now instead of
 *  failing when 撤销 is pressed. Nothing happens when that toast is gone or replaced already. */
export function withdrawUndo(key: string): void {
  const run = keyed.get(key);
  keyed.delete(key);
  const shown = useShelfToast.getState().toast;
  if (run && shown?.undo === run) dismissShelfToast(shown.id);
}

/**
 * For an action with no inverse call: `commit` runs when the toast goes without 撤销 (its 7 s, its ×, the next toast,
 * the window closing); 撤销 runs `cancelled` instead (put back what the UI hid).
 */
export function deferWithUndo(text: string, commit: () => unknown, cancelled?: () => void): void {
  showShelfToast(text, () => cancelled?.(), () => void Promise.resolve().then(commit).catch((error) => showShelfToast(translate("undoToast.failed", { error: error instanceof Error ? error.message : String(error) }))));
}
