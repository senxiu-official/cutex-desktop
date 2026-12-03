// Hiding a Profile's model from the composer's model menu (owner 2026-11-29). cutex keeps `visibility: "list" | "hide"`
// on each catalogue row (r300-kit, feat/profile-model-picker): the Profile page lists hidden rows with 「已隐藏」, the
// menu leaves them out unless one is the current model, and an agent on a hidden model is not 「不支持」 (main lists
// models with `includeHidden`). Non-chat models start hidden (backend default; `visibilityOwnerSet` false).
//
// Gate: capabilities `features.profileModelVisibility` (main adds MODEL_VISIBILITY_FEATURE to the feature list) and,
// on the Profile page, the view's `modelVisibilitySupported`. An older host shows no hide action anywhere.
// A running Native may keep the catalogue it started with, so the menu overlays the Profile's current visibility by
// model id (lib/profileVisibility). Writes carry the row's `revision`; a stale one (409) re-reads and retries once.
import type { CatalogModel, CatalogModelPatch, DaemonApi, ProfileModelsView } from "../../../shared/ipc";

/** Feature-list name main derives from capabilities `features.profileModelVisibility`. */
export const MODEL_VISIBILITY_FEATURE = "profile-model-visibility";
/** The capabilities flag (cutex r300-kit). */
export const MODEL_VISIBILITY_FLAG = "profileModelVisibility";

export function canHideModels(features: ReadonlySet<string>): boolean {
  return features.has(MODEL_VISIBILITY_FEATURE);
}

/** The Profile page may write visibility: host capability and the view says so. */
export function viewCanHide(features: ReadonlySet<string>, view: Pick<ProfileModelsView, "modelVisibilitySupported">): boolean {
  return canHideModels(features) && view.modelVisibilitySupported === true;
}

/** A catalogue row hidden from the menu (`hidden` = the pre-contract mock field, still read). */
export function rowHidden(row: Pick<CatalogModel, "visibility" | "hidden">): boolean {
  return row.visibility ? row.visibility === "hide" : row.hidden === true;
}

/** The model-entry PATCH that hides / shows one row, fenced by its revision when known. */
export function visibilityPatch(hidden: boolean, revision?: string | null): CatalogModelPatch {
  return { visibility: hidden ? "hide" : "list", ...(revision != null ? { expectedRevision: revision } : {}) };
}

/** cutex's `409 revision_conflict` for a stale `expectedRevision` (only the message survives the IPC hop, as
 *  `revision_conflict: …`); the looser text matches stay as a fallback. */
export function isStaleRevision(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /(^|[^\w])revision_conflict\b/.test(message) || /\b409\b|conflict|stale|expected_?revision/i.test(message);
}

/** Sets one row's visibility; on a stale revision re-reads the Profile and tries once more if it still differs. */
export async function setModelVisibility(api: Pick<DaemonApi, "patchModel" | "profileModels">, profile: string, row: Pick<CatalogModel, "id" | "revision">, hidden: boolean): Promise<ProfileModelsView> {
  try {
    return await api.patchModel(profile, row.id, visibilityPatch(hidden, row.revision));
  } catch (error) {
    if (!isStaleRevision(error)) throw error;
    const fresh = await api.profileModels(profile);
    const now = fresh.models.find((m) => m.id === row.id);
    if (!now || rowHidden(now) === hidden) return fresh;
    return api.patchModel(profile, row.id, visibilityPatch(hidden, now.revision));
  }
}
