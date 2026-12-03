// Model / reasoning choices of a runtime variant in the Profile forms and the new-agent page (docs/design/048, 049).
// DSH: cutex's catalog or DSH's own fallback list (cutex-client models/runtimeModels), four efforts. Kimi Code: the catalog cutex sends
// (a Kimi account's provisioned models), else free text (API-key variants: the preset's model); five efforts.
// Antigravity (Gemini): only the models the host's official CLI reported, and only the efforts verified per model
// (no fixed list: the effort select follows the chosen model).
// Pure, unit-tested.
import { KIMI_EFFORTS } from "../../../shared/kimiAccounts";
import type { ProfileRuntimeVariant, VariantRuntime } from "../../../shared/profileVariants";
import type { CatalogModel, ProfileModelsView } from "../../../shared/ipc";
import { DSH_DEFAULT_MODEL, DSH_EFFORTS, effortIds, variantCatalogRows, variantSelectedModel } from "@cutex-desktop/cutex-client/models";

/** The reasoning levels a variant of this runtime takes; null = not one of the ACP runtimes (the caller's list). */
export function runtimeEfforts(runtime: VariantRuntime | string | null | undefined): readonly string[] | null {
  if (runtime === "dsh") return DSH_EFFORTS;
  if (runtime === "kimi") return KIMI_EFFORTS;
  // Per model (modelEfforts): an Antigravity variant has no runtime-wide list.
  if (runtime === "antigravity") return [];
  return null;
}

/**
 * The efforts a variant offers for `model` ("" / null = its default model): the runtime's fixed list (DSH, Kimi), else
 * the catalog row's verified ones (Antigravity). Empty = the runtime decides; the select is greyed with a reason.
 */
export function modelEfforts(runtime: VariantRuntime | string | null | undefined, catalog: { models?: readonly { id: string; isDefault?: boolean; supportedReasoningEfforts?: unknown }[] | null } | null | undefined, model?: string | null): string[] {
  const fixed = runtimeEfforts(runtime);
  if (fixed?.length) return [...fixed];
  const rows = catalog?.models ?? [];
  const row = (model ? rows.find((m) => m.id === model) : undefined) ?? rows.find((m) => m.isDefault) ?? null;
  return effortIds(row?.supportedReasoningEfforts);
}

/** The model a select shows when nothing is chosen (DSH: its default; others: none — cutex / Kimi decide). */
export function runtimeDefaultModel(runtime: VariantRuntime | string | null | undefined): string | null {
  return runtime === "dsh" ? DSH_DEFAULT_MODEL : null;
}

/** A variant's own catalog (`runtimeVariants[].models`: DSH, a Kimi account's models) as catalog rows. */
export function variantCatalogModels(v: Pick<ProfileRuntimeVariant, "models"> | null | undefined): CatalogModel[] {
  return variantCatalogRows(v).map((m) => ({
    ...m, contextWindow: null, maxContextWindow: null, autoCompactTokenLimit: null, effectiveContextWindowPercent: null, discovered: false,
    effective: { contextWindow: null, contextWindowSource: "unknown", autoCompactTokenLimit: null, autoCompactTokenLimitSource: "unknown" },
  }));
}

/** The same as a read-only models view for the new-agent model panel (null without rows). */
export function variantCatalogView(profile: { id: string; name: string }, v: Pick<ProfileRuntimeVariant, "models" | "defaults"> | null | undefined): ProfileModelsView | null {
  const models = variantCatalogModels(v);
  if (!models.length) return null;
  return { profile, catalogSupported: false, catalogPresent: true, selectedModel: variantSelectedModel(v, models), profileOverrides: { modelContextWindow: null, modelAutoCompactTokenLimit: null }, discovery: null, models, unsupportedModelFields: [], precedence: null };
}
