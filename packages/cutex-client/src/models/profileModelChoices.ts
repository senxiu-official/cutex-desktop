// The models a Profile offers when it is @-mentioned (Profile → model → effort): the same catalog / default / variant /
// discovery sources and Claude folding as the desktop's new-agent model panel. Pure: the caller reads the Profile
// (`GET /v2/profiles`) and its catalog (`GET /v2/profiles/{p}/models`) and passes its own labels.
import { claudeCatalogChoices, isClaudeCatalog, type ClaudeLabelKey } from "./claudeModels";
import { rowResolution, type AliasFields } from "./modelResolution";
import { defaultVariantOf, primaryVariantOwnsDefaults, variantsOf, variantsOn, type VariantLike } from "./profileVariants";
import { runtimeModelChoices, variantCatalogRows, variantSelectedModel } from "./runtimeModels";

export interface ProfileMentionModel { id: string | null; name: string; isDefault: boolean; efforts: string[]; defaultEffort: string | null; /** Claude alias rows: 「跟随最新」. */ tag?: string }

/** A Profile as read here (`GET /v2/profiles` rows). */
export interface ModelProfileLike {
  id: string;
  name: string;
  model?: string | null;
  cliKind?: string | null;
  runtimeVariants?: readonly VariantLike[] | null;
  defaultVariant?: string | null;
}

/** One catalog row as read here (`GET /v2/profiles/{p}/models` → `models[]`). */
export type CatalogRowLike = { id: string; displayName?: string | null; supportedReasoningEfforts?: readonly string[] | null; defaultReasoningEffort?: string | null; reasoningEffort?: unknown } & AliasFields;

/** A Profile's catalog as read here (`GET /v2/profiles/{p}/models`). */
export interface ModelsViewLike {
  selectedModel: string | null;
  models: readonly CatalogRowLike[];
  discovery?: { models?: readonly string[] | null } | null;
  modelsSource?: { kind?: string | null } | null;
}

/** The labels the choices need: the Claude folding's and 「默认」 (`mention.profileDefault`). */
export type ProfileModelLabel = (key: ClaudeLabelKey | "mention.profileDefault", vars?: Record<string, string | number>) => string;

/** Same catalog/default/variant/discovery sources and Claude folding as new-agent LaunchModelPanel. */
export function profileMentionModelChoices(
  profile: ModelProfileLike, catalog: ModelsViewLike | null, features: ReadonlySet<string>,
  label: ProfileModelLabel, runtime?: string | null,
): ProfileMentionModel[] {
  const variant = variantsOn(features)
    ? ((runtime ? variantsOf(profile)?.find(v => v.runtime === runtime) : null) ?? defaultVariantOf(profile))
    : null;
  const secondary = !!variant && (!variant.primary || primaryVariantOwnsDefaults(variant.runtime));
  const variantRows = secondary ? variantCatalogRows(variant) : [];
  // A secondary variant reads its own catalog (none: no view, as the desktop's variantCatalogView).
  const view: ModelsViewLike | null = secondary ? (variantRows.length ? { selectedModel: variantSelectedModel(variant, variantRows), models: variantRows } : null) : catalog;
  const selected = view?.selectedModel ?? (secondary ? variant?.defaults.model : profile.model) ?? null;
  const models = view?.models ?? [];
  const kind = variant?.runtime ?? profile.cliKind;
  const extra = [
    ...(models.length ? [] : runtimeModelChoices(kind, null, selected) ?? []),
    ...(view?.discovery?.models ?? []), ...(selected ? [selected] : []),
  ].filter((id, i, all) => all.indexOf(id) === i && !models.some(m => m.id === id));
  const rows: CatalogRowLike[] = [...models, ...extra.map(id => ({ id, displayName: null }))];
  const folded = isClaudeCatalog(view)
    // `option`: 「Opus 5.5 · 跟随最新」 where the alias reads like a fixed row of the same version.
    ? claudeCatalogChoices(rows, selected, label).map(m => ({ id: m.id, name: m.option, ...(m.tag ? { tag: m.tag } : {}) }))
    : rows.map(m => ({ id: m.id, name: m.displayName ?? m.id }));
  return [
    ...(selected ? [] : [{ id: null, name: label("mention.profileDefault"), isDefault: true, efforts: [], defaultEffort: null }]),
    ...folded.map(m => {
      const metadata = models.find(row => row.id === m.id);
      return { ...m, isDefault: m.id === selected,
        efforts: [...new Set(metadata?.supportedReasoningEfforts ?? [])],
        // What 「不指定」 runs with: the host's resolution for the row (an explicit level), else the catalog's.
        defaultEffort: (rowResolution(metadata) ? rowResolution(metadata)!.value : metadata?.defaultReasoningEffort) ?? null };
    }),
  ].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}
