// `?variants&agy&agyAuthority[=native|pending]`: the Gemini 「Cutex 接管 / agy 原生」 contract
// (docs/acp-approval-authority.md) on Gemini-Lab. Unset: not chosen yet. `=native`: agy decides (mode auto).
// `=pending`: the owner switched to 只规划 and turned 跳过审批 on while agy works: agy still runs auto until the turn
// ends and the skip waits for a restart. Without the parameter the host lacks the feature.
import { GEMINI_AUTHORITY_FEATURE } from "../lib/geminiAuthority";

const query = typeof location !== "undefined" ? new URLSearchParams(location.search) : null;
const scene = query?.get("agyAuthority");
export const GEMINI_AUTHORITY_SCENE = query?.has("agyAuthority") ? (scene === "native" || scene === "pending" ? scene : "unset") : null;
export const GEMINI_AUTHORITY_FEATURES = GEMINI_AUTHORITY_SCENE ? [GEMINI_AUTHORITY_FEATURE] : [];

/** agy's published modes and names (the backend's list; the app never hardcodes it). `deep-review` has no app words. */
const MODES = ["default", "accept-edits", "auto", "plan", "deep-review"];
const NAMES = { default: "Default", "accept-edits": "Accept Edits", auto: "Auto", plan: "Plan", "deep-review": "Deep Review" };
const BASE = { nativeSupported: true, nativeModes: MODES, nativeModeNames: NAMES, pending: false, skipPermissions: false, skipPermissionsPending: null };

export function mockGeminiApproval(): Record<string, unknown> | undefined {
  if (!GEMINI_AUTHORITY_SCENE) return undefined;
  if (GEMINI_AUTHORITY_SCENE === "native") return { ...BASE, authority: "native", authorityChosen: true, nativeMode: "auto", effectiveAuthority: "native", effectiveNativeMode: "auto" };
  if (GEMINI_AUTHORITY_SCENE === "pending") return { ...BASE, authority: "native", authorityChosen: true, nativeMode: "plan", effectiveAuthority: "native", effectiveNativeMode: "auto", skipPermissionsPending: true };
  return { ...BASE, authority: "cutex", authorityChosen: false, nativeMode: null, effectiveAuthority: "cutex", effectiveNativeMode: null };
}

/**
 * The owner's update as the backend applies it: an idle agent switches at once (the `pending` scene stands for a busy
 * one, so its effective values stay); 跳过审批 always waits for agy's restart, and switching back to Cutex clears it.
 */
export function applyGeminiApproval(current: Record<string, unknown> | undefined, params: Record<string, unknown>): Record<string, unknown> {
  const next = { ...(current ?? mockGeminiApproval() ?? {}) };
  if (params.authority === "cutex" || params.authority === "native") next.authority = params.authority;
  if (typeof params.nativeMode === "string") next.nativeMode = params.nativeMode;
  const skipTarget = next.authority === "cutex" ? false : typeof params.skipPermissions === "boolean" ? params.skipPermissions : (next.skipPermissionsPending ?? next.skipPermissions);
  next.skipPermissionsPending = skipTarget === next.skipPermissions ? null : skipTarget;
  if (GEMINI_AUTHORITY_SCENE !== "pending") {
    next.effectiveAuthority = next.authority;
    next.effectiveNativeMode = next.authority === "native" ? (next.nativeMode ?? "default") : null;
  }
  next.authorityChosen = true;
  return next;
}
