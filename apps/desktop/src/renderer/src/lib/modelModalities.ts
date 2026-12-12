import type { SessionResource } from "@cutex-desktop/protocol";
import { modelOf, profileOf } from "./agentList";

/**
 * Whether a model takes images (owner 2026-12-11, DS-owner-test). An explicit list decides: `[text]` refuses.
 * A list that is absent or empty is unknown — the native reads a catalog row without `input_modalities` as
 * text + image — so the desktop allows and the runtime refuses if it must. `unknown` overrides that for callers
 * that need cutex's word first (DSH before the agent exists).
 */
export function modalitiesAllowImages(list: readonly string[] | null | undefined, unknown = true): boolean {
  if (!list || list.length === 0) return unknown;
  return list.includes("image");
}

/** cutex r331 `runtime.effectiveModel`: the model the connected Native reported; null when not observed or older cutex. */
export function effectiveModelOf(s: Pick<SessionResource, "runtime"> | null | undefined): string | null {
  const v = s?.runtime?.effectiveModel;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/**
 * The model an agent runs now: what the Native reported (r331), else its live thread settings, else what cutex
 * says (lib/agentList modelOf). The launch binding is the creation choice, not the running model.
 */
export function agentModelNow(s: SessionResource): string | null {
  const effective = effectiveModelOf(s);
  if (effective) return effective;
  const live = (s.runtime?.threadSettings as { model?: unknown } | null | undefined)?.model;
  return typeof live === "string" && live.trim() ? live.trim() : modelOf(s);
}

/** The Profile an agent's running catalog belongs to (r331 `modelCatalog.profileId`), else the one it launches with. */
function agentOfProfile(s: SessionResource, profile: { id: string; name: string }): boolean {
  const launched = s.runtime?.modelCatalog?.profileId;
  if (launched) return launched === profile.id;
  const p = profileOf(s);
  return p !== null && (p === profile.id || p === profile.name);
}

/**
 * The Profile's agents per model row (Profile models page): which row each agent actually uses, so an edit to a
 * row no agent uses is visible. Agents whose model matches no row are left out.
 */
export function agentsByModelRow(sessions: readonly SessionResource[], profile: { id: string; name: string }, rowIds: readonly string[]): Map<string, SessionResource[]> {
  const out = new Map<string, SessionResource[]>();
  const ids = new Set(rowIds);
  for (const s of sessions) {
    if (!agentOfProfile(s, profile)) continue;
    const model = agentModelNow(s);
    if (!model || !ids.has(model)) continue;
    out.set(model, [...(out.get(model) ?? []), s]);
  }
  return out;
}
