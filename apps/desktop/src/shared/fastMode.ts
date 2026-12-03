// Fast mode (cute-codex service tiers, cutex `session-fast-mode`).
//
// The native `/fast` toggles the thread's service tier between the model's Fast tier (catalog id
// `priority`, name "Fast") and the explicit standard sentinel `default`. cutex mirrors the tier from
// `thread/settings/updated` into the session record and sends it again on every resume, so the
// choice survives runtime restarts. Older cutex lacks the capability: the desktop then hides the
// toggle (a native-only change would silently reset on the next restart).

export const SESSION_FAST_MODE_FEATURE = "session-fast-mode";

/** The explicit standard tier ("Fast off"); null would fall back to the profile's `service_tier`. */
export const STANDARD_SERVICE_TIER = "default";

/** Legacy request alias the native normalizes to `priority`. */
const LEGACY_FAST_TIER = "fast";

interface ModelTiers {
  serviceTiers?: ReadonlyArray<{ id: string; name: string }> | null;
  /** Deprecated native field: `["fast"]` on catalogs that predate `serviceTiers`. */
  additionalSpeedTiers?: ReadonlyArray<string> | null;
}

/** The model's Fast tier id from native `model/list`, null when the model has none (like the TUI). */
export function fastTierOf(model: ModelTiers): string | null {
  const tiers = model.serviceTiers ?? [];
  const named = tiers.find((tier) => tier.name.toLowerCase() === LEGACY_FAST_TIER);
  if (named) return named.id;
  if (tiers.some((tier) => tier.id === "priority")) return "priority";
  if (model.additionalSpeedTiers?.includes(LEGACY_FAST_TIER)) return "priority";
  return null;
}

/** Whether the thread's selected tier is the model's Fast tier. */
export function isFastTier(serviceTier: unknown, fastTier: string | null | undefined): boolean {
  if (!fastTier || typeof serviceTier !== "string") return false;
  return serviceTier === fastTier || (serviceTier === LEGACY_FAST_TIER && fastTier === "priority");
}

/** `thread/settings/update` patch that flips Fast mode. */
export function fastModePatch(on: boolean, fastTier: string): { serviceTier: string } {
  return { serviceTier: on ? fastTier : STANDARD_SERVICE_TIER };
}

// ---------- speed tiers (owner 2026-12-02: 标准 / 快速 / 极速) ----------
//
// Native r71 lists each model's tiers in `model/list.serviceTiers` (id / name / description): `priority` is Fast,
// `ultrafast` is Ultrafast (request value `service_tier: "ultrafast"`). Only what the catalog lists is offered; the
// tier's name and description come from it. The usage multiplier is read from the row when the backend sends one
// (`usageMultiplier`, not in native r71 yet) and never assumed here.

export type SpeedKind = "fast" | "ultrafast";

export interface SpeedTier {
  /** The catalog id sent as `serviceTier`. */
  id: string;
  kind: SpeedKind;
  /** The catalog's name ("Fast", "Ultrafast"); the desktop shows its own word for the kind, this in the tip. */
  name: string;
  description: string;
  /** How many times the standard usage this tier uses, when the backend says so; null = not reported. */
  usageMultiplier: number | null;
}

const ULTRAFAST = "ultrafast";

interface CatalogTier { id: string; name: string; description?: string | null; usageMultiplier?: unknown }

/** The kind a tier id (or catalog name) is: Fast (`priority` / `fast`), Ultrafast, else none (standard / flex / unknown). */
export function speedKindOf(tier: unknown, name?: string | null): SpeedKind | null {
  if (typeof tier !== "string") return null;
  const id = tier.toLowerCase(), label = (name ?? "").toLowerCase();
  if (id === ULTRAFAST || label === ULTRAFAST) return "ultrafast";
  if (id === "priority" || id === LEGACY_FAST_TIER || label === LEGACY_FAST_TIER) return "fast";
  return null;
}

/** The model's speed tiers above standard, in catalog order (Fast before Ultrafast when both are listed). */
export function speedTiersOf(model: { serviceTiers?: ReadonlyArray<CatalogTier> | null; additionalSpeedTiers?: ReadonlyArray<string> | null; availableServiceTiers?: unknown }): SpeedTier[] {
  // cutex r311 (wire reviewed 2026-12-02): `availableServiceTiers` — the paid tiers this runtime and workspace allow
  // ({id, name, description}, canonical ids `priority` / `ultrafast`); an empty list = Standard only. Absent (older
  // hosts): the catalog's `serviceTiers`, as before.
  const available = Array.isArray(model.availableServiceTiers) ? (model.availableServiceTiers as unknown[]).filter((v): v is CatalogTier => !!v && typeof v === "object" && typeof (v as CatalogTier).id === "string") : null;
  const out: SpeedTier[] = [];
  for (const tier of available ?? model.serviceTiers ?? []) {
    const kind = speedKindOf(tier.id, typeof tier.name === "string" ? tier.name : null);
    if (!kind || out.some((t) => t.kind === kind)) continue;
    const m = tier.usageMultiplier;
    out.push({ id: tier.id, kind, name: typeof tier.name === "string" ? tier.name : tier.id, description: typeof tier.description === "string" ? tier.description : "", usageMultiplier: typeof m === "number" && Number.isFinite(m) && m > 0 ? m : null });
  }
  if (!out.length && !available && model.additionalSpeedTiers?.includes(LEGACY_FAST_TIER)) out.push({ id: "priority", kind: "fast", name: "Fast", description: "", usageMultiplier: null });
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "fast" ? -1 : 1));
}

/** The tier a thread runs at, as one of the model's tiers (null = standard, or a tier the model does not list). */
export function currentSpeedTier(serviceTier: unknown, tiers: readonly SpeedTier[] | null | undefined): SpeedTier | null {
  if (typeof serviceTier !== "string") return null;
  const kind = speedKindOf(serviceTier);
  return (tiers ?? []).find((t) => t.id === serviceTier) ?? (kind ? (tiers ?? []).find((t) => t.kind === kind) ?? null : null);
}

/** `thread/settings/update` patch for a speed choice: a tier id, or the explicit standard sentinel. */
export function speedPatch(tier: SpeedTier | null): { serviceTier: string } {
  return { serviceTier: tier ? tier.id : STANDARD_SERVICE_TIER };
}
