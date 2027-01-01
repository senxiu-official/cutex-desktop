// Pure helpers of the 工作流 page (no React / store): unit-tested in test/workflowsReviewFixes.test.ts.

import { uiFailure, uiFailureCode, type UiTranslate } from "../../lib/uiFailure";

export function workflowFailure(t: UiTranslate, error: unknown, write = false): string {
  switch (uiFailureCode(error)) {
    case "run_not_found":
    case "workflow_run_not_found": return t("workflows.runGone");
    case "approval_not_pending": return t("workflows.alreadyDecided");
    case "session_not_found": return t("refusal.session_not_found");
    default: return uiFailure(t, error, write ? "actionFailure.uncertain" : "actionFailure.reasonUnavailable");
  }
}

/**
 * Runs waiting for approval open by themselves, once each: `seen` holds the ids already opened that
 * way, so a run the owner collapsed stays collapsed on the next poll. Returns the ids to open now
 * (empty = nothing to do) and the new `seen`.
 */
export function autoExpandWaiting(waiting: readonly string[], seen: ReadonlySet<string>): { open: string[]; seen: ReadonlySet<string> } {
  const open = waiting.filter((id) => !seen.has(id));
  return open.length === 0 ? { open, seen } : { open, seen: new Set([...seen, ...open]) };
}

/**
 * What the run list shows: `loading` before the first answer, the `list` when there are rows to show, `empty` only
 * after a successful read with nothing to show, else nothing beyond the read error (never "no runs" for a failed read).
 */
export function runListView(loaded: boolean, error: string | null, shown: number): "loading" | "list" | "empty" | "error" {
  if (!loaded) return "loading";
  if (shown > 0) return "list";
  return error ? "error" : "empty";
}
