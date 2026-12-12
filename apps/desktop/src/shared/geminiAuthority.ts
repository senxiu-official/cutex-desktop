// Gemini 「Cutex 接管 / agy 原生」 (owner decision 2026-12-10): the owner-only update the renderer may send, and the
// check main applies before it reaches cutex (docs/acp-approval-authority.md). The renderer sends no revision fence for
// it (store performSessionAction): cutex takes these four keys only.
export const GEMINI_AUTHORITY_METHOD = "cutex/session/acpApproval/update";

/** Throws unless `params` holds only the known keys with their types (and at least one change). */
export function checkGeminiAuthorityParams(params: Record<string, unknown>): void {
  const allowed = new Set(["authority", "nativeMode", "skipPermissions", "authorityChosen"]);
  for (const key of Object.keys(params)) if (!allowed.has(key)) throw new Error(`acpApproval: key not allowed: ${key}`);
  if ("authority" in params && params.authority !== "cutex" && params.authority !== "native") throw new Error("acpApproval: authority must be cutex or native");
  if ("nativeMode" in params && (typeof params.nativeMode !== "string" || !params.nativeMode || params.nativeMode.length > 64)) throw new Error("acpApproval: nativeMode must be a short string");
  if ("skipPermissions" in params && typeof params.skipPermissions !== "boolean") throw new Error("acpApproval: skipPermissions must be a boolean");
  if ("authorityChosen" in params && params.authorityChosen !== true) throw new Error("acpApproval: authorityChosen can only be set");
  if (!("authority" in params || "nativeMode" in params || "skipPermissions" in params)) throw new Error("acpApproval: nothing to change");
}
