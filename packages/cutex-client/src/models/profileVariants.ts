// A Profile's runtime variants (cutex `profile-runtime-variants`, docs/design/048): which variant is the default and
// which runtimes keep their model defaults on the variant. Structural types: only the fields read here.

export const PROFILE_RUNTIME_VARIANTS_FEATURE = "profile-runtime-variants";

export function variantsOn(features: ReadonlySet<string>): boolean {
  return features.has(PROFILE_RUNTIME_VARIANTS_FEATURE);
}

/** One variant as read here (the desktop's ProfileRuntimeVariant and the phone's profile rows fit). */
export interface VariantLike {
  id: string;
  runtime: string;
  primary: boolean;
  defaults: { model?: string | null };
  models?: readonly VariantModelLike[] | null;
}
/** One model of a variant's catalog (`runtimeVariants[].models`). */
export interface VariantModelLike {
  id: string;
  displayName?: string | null;
  inputModalities?: string[];
  supportedReasoningEfforts?: unknown;
  defaultReasoningEffort?: string | null;
  isDefault?: boolean;
}

/** A Profile whose own (primary) variant owns the model / effort defaults, edited in its variant row: Kimi-kind and
 *  Antigravity-kind Profiles have no Profile model fields. */
export function primaryVariantOwnsDefaults(runtime: string): boolean {
  return runtime === "kimi" || runtime === "antigravity";
}

/** Display order of the runtime rows. */
export const VARIANT_ORDER: readonly string[] = ["codex", "dsh", "kimi", "antigravity", "claude"];
const ORDER = VARIANT_ORDER;

/** The profile's variants as cutex lists them, primary first; null on an older host. */
export function variantsOf<V extends VariantLike>(p: { runtimeVariants?: readonly V[] | null } | null | undefined): V[] | null {
  const list = p?.runtimeVariants;
  if (!Array.isArray(list) || !list.length) return null;
  return [...list].sort((a, b) => Number(b.primary) - Number(a.primary) || ORDER.indexOf(a.runtime) - ORDER.indexOf(b.runtime));
}

/** The variant new agents get when none is picked. */
export function defaultVariantOf<V extends VariantLike>(p: { runtimeVariants?: readonly V[] | null; defaultVariant?: string | null } | null | undefined): V | null {
  const list = variantsOf(p);
  if (!list) return null;
  return list.find((v) => v.id === p?.defaultVariant) ?? list.find((v) => v.primary) ?? list[0]!;
}
