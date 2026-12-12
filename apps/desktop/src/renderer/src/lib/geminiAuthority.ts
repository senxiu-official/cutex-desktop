// Who approves a Gemini (Antigravity) agent's own tools (owner decision 2026-12-10): 「Cutex 接管」 (default: every tool
// request comes to cutex and follows the session's access setting) or 「agy 原生」 (agy decides by its own mode). Pure:
// shape checks, labels and the update request. Components read it, never the raw session.
//
// Contract: docs/acp-approval-authority.md (gemini-runtime). The saved choice (`authority`, `nativeMode`) can differ
// from what the running agy applied (`effective*`) until the current turn ends; `pending` = could not apply now, it
// applies at the next start. `skipPermissions` is the running process's flag, `skipPermissionsPending` its target.

import type { RawItem } from "./timeline";

/** Host feature that offers the choice. Nothing shows on a host without it. */
export const GEMINI_AUTHORITY_FEATURE = "acp-approval-authority-v1";
/** Owner-only update of the session's `acpApproval` (main checks its keys: shared/geminiAuthority). */
export { GEMINI_AUTHORITY_METHOD } from "../../../shared/geminiAuthority";

export type GeminiAuthority = "cutex" | "native";

/** The session's `acpApproval` as cutex reports it (GET and the update result share this shape). */
export interface GeminiApprovalState {
  /** The owner's saved choice. */
  authority: GeminiAuthority;
  /** The owner has chosen (or dismissed the prompt: cutex); the one-time prompt never shows again on any device. */
  authorityChosen: boolean;
  /** This session's agy can take native approval (Kimi / DSH: false, nothing shows). */
  nativeSupported: boolean;
  /** agy's published native modes, in its order (never a list this app makes up). */
  nativeModes: string[];
  /** agy's own names for its modes, by id. */
  nativeModeNames: Record<string, string>;
  /** The saved native mode; null = not chosen yet (agy uses `default`). */
  nativeMode: string | null;
  /** What the running agy applied; null while offline. */
  effectiveAuthority: GeminiAuthority | null;
  effectiveNativeMode: string | null;
  /** A saved change could not be applied now; it applies at the next start (or when the native session resumes). */
  pending: boolean;
  /** agy's 跳过审批 as the running process has it (false while offline). */
  skipPermissions: boolean;
  /** The 跳过审批 value waiting for a restart (null = none waiting). */
  skipPermissionsPending: boolean | null;
}

const str = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const authorityOf = (v: unknown): GeminiAuthority | null => (v === "cutex" || v === "native" ? v : null);

/** The session's state, or null when the host did not send a well-formed one (nothing shows then). */
export function geminiApprovalOf(session: unknown): GeminiApprovalState | null {
  return geminiApprovalFrom((session as { acpApproval?: unknown } | null | undefined)?.acpApproval);
}

/** A raw `acpApproval` (the session field or the update result's), or null when malformed. */
export function geminiApprovalFrom(raw: unknown): GeminiApprovalState | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const authority = authorityOf(v.authority);
  if (!authority) return null;
  const names: Record<string, string> = {};
  if (v.nativeModeNames && typeof v.nativeModeNames === "object") {
    for (const [id, name] of Object.entries(v.nativeModeNames as Record<string, unknown>)) if (str(name)) names[id] = name;
  }
  return {
    authority,
    authorityChosen: v.authorityChosen === true,
    nativeSupported: v.nativeSupported === true,
    nativeModes: Array.isArray(v.nativeModes) ? v.nativeModes.filter(str) : [],
    nativeModeNames: names,
    nativeMode: str(v.nativeMode) ? v.nativeMode : null,
    effectiveAuthority: authorityOf(v.effectiveAuthority),
    effectiveNativeMode: str(v.effectiveNativeMode) ? v.effectiveNativeMode : null,
    pending: v.pending === true,
    skipPermissions: v.skipPermissions === true,
    skipPermissionsPending: typeof v.skipPermissionsPending === "boolean" ? v.skipPermissionsPending : null,
  };
}

/** Whether this agent offers the choice: a Gemini agent whose agy supports it, on a host with the feature. */
export function geminiAuthorityShown(runtime: string | null | undefined, features: ReadonlySet<string>, state: GeminiApprovalState | null): state is GeminiApprovalState {
  return runtime === "antigravity" && features.has(GEMINI_AUTHORITY_FEATURE) && !!state?.nativeSupported;
}

/** The one-time prompt: shown after the owner's first message while the owner has not chosen. */
export function geminiAuthorityPromptDue(state: GeminiApprovalState | null, ownerHasWritten: boolean): boolean {
  return !!state && state.nativeSupported && !state.authorityChosen && ownerHasWritten;
}

export type GeminiAuthorityPatch = { authority?: GeminiAuthority; nativeMode?: string; skipPermissions?: boolean };

/** The update request: `authorityChosen` is set by every owner write (picking, or dismissing the prompt = cutex). */
export function geminiAuthorityParams(patch: GeminiAuthorityPatch): Record<string, unknown> {
  return { ...patch, authorityChosen: true };
}

/** The saved native mode as agy runs it (null = agy's `default`). */
export function savedNativeMode(state: GeminiApprovalState): string {
  return state.nativeMode ?? "default";
}

/** What the agent runs with now: the effective values while online, the saved ones while offline. */
export function geminiEffective(state: GeminiApprovalState): { authority: GeminiAuthority; nativeMode: string } {
  if (!state.effectiveAuthority) return { authority: state.authority, nativeMode: savedNativeMode(state) };
  return { authority: state.effectiveAuthority, nativeMode: state.effectiveNativeMode ?? "default" };
}

/**
 * How the saved choice waits: "turn" = applies when the current turn ends, "start" = could not apply now, applies at
 * the next start, null = in effect.
 */
export function geminiChoiceWaiting(state: GeminiApprovalState): "turn" | "start" | null {
  if (state.pending) return "start";
  if (!state.effectiveAuthority) return null;
  const effective = geminiEffective(state);
  if (effective.authority !== state.authority) return "turn";
  return state.authority === "native" && effective.nativeMode !== savedNativeMode(state) ? "turn" : null;
}

/** The 跳过审批 note: "on" = turns on at the restart, "off" = agy still skips until the restart, null = none. */
export function geminiSkipWaiting(state: GeminiApprovalState): "on" | "off" | null {
  if (state.skipPermissionsPending === null || state.skipPermissionsPending === state.skipPermissions) return null;
  return state.skipPermissionsPending ? "on" : "off";
}

/** Known native modes have words; any other id shows agy's own name for it (the id only when agy gave none). */
export const KNOWN_NATIVE_MODES = ["default", "accept-edits", "auto", "plan"] as const;
export function nativeModeKey(mode: string): string | null {
  return (KNOWN_NATIVE_MODES as readonly string[]).includes(mode) ? `antigravity.authority.mode.${mode}` : null;
}

/** The permission chip in native mode: 「agy · auto」, the mode the running agy applied. */
export function nativeChipText(state: GeminiApprovalState): string {
  return `agy · ${geminiEffective(state).nativeMode}`;
}

/**
 * A tool item agy allowed by itself: `approvedBy: "agy"`. Backend 5a2b7966 does not send it yet (ACP tool events carry no
 * reliable approval source); the line is ready for when it does and shows nothing until then.
 */
export function approvedByAgy(item: RawItem): boolean {
  return (item as { approvedBy?: unknown }).approvedBy === "agy";
}
