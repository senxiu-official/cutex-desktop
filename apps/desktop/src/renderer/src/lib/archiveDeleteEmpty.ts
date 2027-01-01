// cutex `session-delete-empty-on-archive` (settings archiveDeleteEmpty, default on): an archive of a session that never
// received input deletes it for good (no restore). A busy or referenced session (Director / Operator / owned services)
// is archived as usual: cutex refuses the delete and falls back (src/management/v2/session_delete.rs dispatch_retire).
// Bulk archive confirmations say so for the hosts where it applies (bugs §1).
import type { SessionResource } from "@cutex-desktop/protocol";
import { runtimeOf } from "./agentList";
import { apiFor } from "../bridge";
import type { MessageKey } from "../i18n";
import { featuresOf, useApp } from "../store";

/** cutex capability (= lib/menus SESSION_FEATURES.deleteEmpty; not imported: menus imports half the app). */
export const DELETE_EMPTY_FEATURE = "session-delete-empty-on-archive";

/** `on` the host deletes empty sessions on archive, `off` it does not (or cannot), `unknown` its setting was unreadable. */
export type DeleteEmptyState = "on" | "off" | "unknown";

export async function hostDeletesEmptyOnArchive(hostId: string): Promise<DeleteEmptyState> {
  if (!featuresOf(useApp.getState(), hostId).has(DELETE_EMPTY_FEATURE)) return "off";
  try {
    return (await apiFor(hostId).getSettings()).archiveDeleteEmpty === false ? "off" : "on";
  } catch {
    return "unknown";
  }
}

/** Only cutex knows whether there was input or a pending reference. Never infer deletion from turn counts. */
export function mayDeleteOnArchive(session: SessionResource): boolean {
  return runtimeOf(session) === "codex" && !session.runtime.activeTurnId;
}

/** Keep a deferred operation tied to the reviewed revision and runtime. */
export function retireParams(session: SessionResource) {
  return { reason: "desktop", expectedRevision: session.revision, expectedRuntimeGeneration: session.runtime.runtimeGeneration };
}

/** The confirmation's extra paragraph for that state; null when nothing can be deleted. */
export function deleteEmptyNoteKey(state: DeleteEmptyState): MessageKey | null {
  return state === "on" ? "agents.archiveDeletesEmpty" : state === "unknown" ? "agents.archiveMayDeleteEmpty" : null;
}

/** cutex's retire answer: `{deleted: true}` when it deleted an empty session instead. */
export function retireDeleted(reply: unknown): boolean {
  return (reply as { deleted?: unknown } | null)?.deleted === true;
}
