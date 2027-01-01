// Errors of the notes routes as shown: an older cutex without `/v2/notes` (route_not_found / 404)
// reads as the calm "needs a newer cutex" text, never the raw code. The gutter / launchers / actions
// already hide on such a host (lib/hostGatingView.ts); this is the safety net.
import { uiFailure, uiFailureCode, type UiTranslate } from "../../lib/uiFailure";
import { isRouteMissing } from "../../lib/hostGating";

export function noteErrorText(error: string | null | undefined, t: UiTranslate, mode: "edit" | "read" | "action" = "read"): string | null {
  if (!error) return null;
  const code = uiFailureCode(error);
  if (code === "route_not_found" || (!code && isRouteMissing(error))) return t("notes.unsupportedHost");
  if (code === "note_not_found") return t("notes.missing");
  if (code === "note_revision_conflict") return t(mode === "edit" ? "notes.conflict" : "toolError.revision_conflict");
  if (error === "reverted") return t("notes.reverted");
  if (error === "gone" || error === "stale") return t("notes.sourceUnknown");
  return uiFailure(t, error, mode === "read" ? "hostAction.readFailed" : "actionFailure.uncertain");
}
