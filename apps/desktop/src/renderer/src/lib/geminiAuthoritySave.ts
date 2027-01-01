// Saving the Gemini 「Cutex 接管 / agy 原生」 choice (lib/geminiAuthority). The update goes through the store's session
// action (unfenced: cutex takes only the four keys) and its result `acpApproval` (the same shape as the session's)
// replaces the local copy at once, so the panel and the chip show cutex's answer without waiting for a refresh.
import type { SessionResource } from "@cutex-desktop/protocol";
import { useApp } from "../store";
import { GEMINI_AUTHORITY_METHOD, geminiApprovalFrom, geminiAuthorityParams, type GeminiAuthorityPatch } from "./geminiAuthority";

export async function saveGeminiAuthority(hostId: string, sessionId: string, patch: GeminiAuthorityPatch): Promise<void> {
  const result = await useApp.getState().sessionAction(sessionId, GEMINI_AUTHORITY_METHOD, geminiAuthorityParams(patch), hostId);
  const next = (result as { acpApproval?: unknown } | null | undefined)?.acpApproval;
  if (geminiApprovalFrom(next)) useApp.getState().patchSessionResource(sessionId, hostId, { acpApproval: next } as Partial<SessionResource>);
}
