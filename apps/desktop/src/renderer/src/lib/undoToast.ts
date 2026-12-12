// Recoverable actions act at once and offer 撤销 instead of a click-twice / dialog confirmation (owner 2026-12-05:
// 「二次确认太过分」; inventory .claude/previews/confirm-trim/inventory.md). The window's one toast
// (lib/shelves showShelfToast, components/side/ShelfToast: 7 s, one at a time, in the window it happened in).
import { translate } from "../i18n";
import { showShelfToast } from "./shelves";

/** Done already; 撤销 runs `undo` (the inverse call). A failing undo says so in a toast of its own. */
export function offerUndo(text: string, undo: () => unknown): void {
  showShelfToast(text, () => {
    void (async () => {
      try {
        await undo();
      } catch (error) {
        showShelfToast(translate("undoToast.failed", { error: error instanceof Error ? error.message : String(error) }));
      }
    })();
  });
}

/**
 * For an action with no inverse call: `commit` runs when the toast goes without 撤销 (its 7 s, its ×, the next toast,
 * the window closing); 撤销 runs `cancelled` instead (put back what the UI hid).
 */
export function deferWithUndo(text: string, commit: () => unknown, cancelled?: () => void): void {
  showShelfToast(text, () => cancelled?.(), () => void Promise.resolve().then(commit).catch((error) => showShelfToast(translate("undoToast.failed", { error: error instanceof Error ? error.message : String(error) }))));
}
