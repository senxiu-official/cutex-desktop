// Model choices of the ACP runtimes' variants (docs/design/048, 049), pure: DSH's fallback list and efforts, the
// model ids a runtime offers from a catalog, and a variant's own catalog (`runtimeVariants[].models`) as rows.
// cutex says which models DSH offers: an existing chat's `model/list` and a DSH Profile's `GET /v2/profiles/{p}/models`.
// Forms without either fall back to the list DSH 0.2.1-rc.3 reports over `model/list`.
import type { VariantLike } from "./profileVariants";

/** DSH 0.2.1-rc.3 `model/list` (r265 C1): `deepseek-flash` (default; text + image) and `deepseek-v4-pro` (text). */
export const DSH_FALLBACK_MODELS: readonly string[] = ["deepseek-flash", "deepseek-v4-pro"];
/** What DSH marks as its default model (first of the fallback list). */
export const DSH_DEFAULT_MODEL = DSH_FALLBACK_MODELS[0]!;
/** DSH reasoning levels (DeepSeek's models share them; cutex validates the same four). */
export const DSH_EFFORTS = ["off", "low", "high", "max"] as const;
export type DshEffort = (typeof DSH_EFFORTS)[number];

type CatalogLike = { models?: readonly { id: string }[] | null } | null | undefined;

/**
 * Model ids to offer for a DSH Profile or variant: the catalog cutex returned when it has rows, else the fallback;
 * `keep` (the stored / current value, e.g. an older `deepseek-v4-flash`) is always kept so a choice is never lost.
 */
export function dshModelIds(catalog: CatalogLike, keep?: string | null): string[] {
  const listed = (catalog?.models ?? []).map((m) => m.id).filter((id) => typeof id === "string" && id.trim() !== "");
  const ids = listed.length ? listed : [...DSH_FALLBACK_MODELS];
  const current = keep?.trim();
  return current && !ids.includes(current) ? [...ids, current] : ids;
}

/** A DSH effort value, or undefined for anything else (main checks again). */
export function dshEffortOf(value: string | null | undefined): DshEffort | undefined {
  return (DSH_EFFORTS as readonly string[]).includes(value ?? "") ? (value as DshEffort) : undefined;
}

/** Effort ids from a model row: cutex sends ids; the adapter's raw rows carry `{reasoningEffort, description}`. */
export function effortIds(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const ids = list.map((e) => (typeof e === "string" ? e : e && typeof e === "object" && typeof (e as { reasoningEffort?: unknown }).reasoningEffort === "string" ? (e as { reasoningEffort: string }).reasoningEffort : ""));
  return [...new Set(ids.filter((id) => id.trim() !== ""))];
}

/**
 * The model ids a select offers, or null when the runtime takes free text here. DSH always has a list (fallback);
 * Kimi only when cutex sent a catalog (`models` of the variant / account). `keep` is never dropped.
 */
export function runtimeModelChoices(runtime: string | null | undefined, catalog: CatalogLike, keep?: string | null): string[] | null {
  if (runtime === "dsh") return dshModelIds(catalog, keep);
  if (runtime !== "kimi" && runtime !== "antigravity") return null;
  const ids = (catalog?.models ?? []).map((m) => m.id).filter((id) => typeof id === "string" && id.trim() !== "");
  if (!ids.length) return null;
  const current = keep?.trim();
  return current && !ids.includes(current) ? [...ids, current] : ids;
}

/** One row of a variant's own catalog, as the model choices read it (the desktop adds its catalog row fields). */
export interface VariantCatalogRow { id: string; displayName: string | null; inputModalities: string[]; supportedReasoningEfforts: string[]; defaultReasoningEffort: string | null; isDefault: boolean }

/** A variant's own catalog (`runtimeVariants[].models`: DSH, a Kimi account's models) as rows. */
export function variantCatalogRows(v: Pick<VariantLike, "models"> | null | undefined): VariantCatalogRow[] {
  return (v?.models ?? []).filter((m) => typeof m.id === "string" && m.id.trim()).map((m) => ({
    id: m.id, displayName: m.displayName ?? null, inputModalities: m.inputModalities ?? ["text"], supportedReasoningEfforts: effortIds(m.supportedReasoningEfforts),
    defaultReasoningEffort: m.defaultReasoningEffort ?? null, isDefault: !!m.isDefault,
  }));
}

/** The model a variant's catalog selects: its default model, else the catalog's default row. */
export function variantSelectedModel(v: Pick<VariantLike, "defaults"> | null | undefined, rows: readonly VariantCatalogRow[]): string | null {
  return v?.defaults.model ?? rows.find((m) => m.isDefault)?.id ?? null;
}
