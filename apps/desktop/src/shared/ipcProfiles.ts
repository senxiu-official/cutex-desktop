import type { AliasFields } from "@cutex-desktop/cutex-client/models";

/** One quota gauge (cutex `GET /v2/profiles/{profile}/quota`, or derived from codex rate limits). */
export interface QuotaGauge {
  id: string;
  label: string;
  kind: "window" | "balance";
  remainingPercent: number | null;
  balance: string | null;
  /** Unix seconds. */
  resetAt: number | null;
  windowLabel: string | null;
  /** cutex `quota-display-label`: free-text label (e.g. 余额) shown instead of `label`; null / absent otherwise. */
  displayLabel?: string | null;
  observedAt: number | null;
  stale: boolean;
  /** Set when cutex could not resolve the reader config. */
  error?: string | null;
  /** cutex usage-pricing: the currency `balance` is in (CNY / AUD / USD); absent on older cutex. */
  balanceCurrency?: string | null;
  /** cutex usage-pricing: the balance in USD (`rate`: units of balanceCurrency per 1 USD); absent for USD balances. */
  balanceUsd?: { amount: number; rate: number; rateDate?: string | null; rateSource?: string | null } | null;
}

/** cutex quota reader config (stored snake_case; mirrors `src/profiles/quota.rs` Config). */
export interface QuotaReaderConfig {
  enabled: boolean;
  url: string;
  auth: "profile_api_key" | "none";
  label: string;
  refresh_seconds: number;
  /** `used_ratio`: used share 0..1 (cutex `kimi-code-plan`; e.g. the Kimi Code monthly total). */
  mode: "remaining_and_limit" | "used_and_limit" | "remaining_percent" | "used_percent" | "used_ratio" | "balance";
  value_pointer: string;
  limit_pointer: string;
  reset_pointer: string;
  reset_format: "rfc3339" | "unix_seconds" | "unix_millis";
  window_label?: string | null;
  /** cutex `quota-display-label`: 1–6 display columns (CJK = 2) shown instead of `label`; "" clears it on PUT. */
  display_label?: string | null;
  /** cutex `kimi-code-plan`: a window the response may leave out; never read → no gauge. Absent = false. */
  optional?: boolean;
}

/**
 * cutex `profile-generic-switches`: explicit quota readers (`quota-config` `preset`). `usage_endpoint`,
 * `zhipu_coding_plan` and `kimi_code_plan` follow the profile's Base URL; the balance readers use their fixed
 * endpoint.
 */
export type QuotaReaderName = "usage_endpoint" | "deepseek_balance" | "moonshot_balance" | "moonshot_cn_balance" | "zhipu_coding_plan" | "openrouter_key" | "kimi_code_plan";

export interface QuotaConfigView {
  profile: { id: string; name: string };
  /**
   * `custom`, a reader (cutex profile-generic-switches) or `auto`: older cutex's host-based choice; on a
   * cutex with readers only a legacy, read-only leftover (PUT refuses it). A newer cutex may name a
   * reader this build doesn't know (shown by its raw name).
   */
  preset: "custom" | "auto" | QuotaReaderName | (string & {});
  /** profile-generic-switches: the values PUT accepts for `preset` (`custom` + readers). Absent on older cutex. */
  presetOptions?: string[];
  primary: QuotaReaderConfig;
  extras: QuotaReaderConfig[];
  resolvedPrimary: QuotaReaderConfig | null;
  presetError: string | null;
}

export interface ProfileAccountLink {
  accountKey: string;
  basis: "claude-account" | "chatgpt-user" | "api-key" | "manual";
  source: "auto" | "manual";
  secretId: string;
}
export type ProfileAppearanceRevisions = Partial<Record<"color" | "avatarThemes" | "avatarStyle" | "introGreeting" | "avatar" | "introPortrait" | "planLabel", { etag: string | null; updatedAt: string | null }>>;

export type ReasoningSummaryMode = "auto" | "detailed" | "concise" | "none";
/** Codex `web_search` (its WebSearchMode). */
export type WebSearchMode = "disabled" | "cached" | "indexed" | "live";

export interface ProfileConfig {
  model: string | null;
  modelProvider: string | null;
  forcedLoginMethod: string | null;
  modelReasoningEffort: string | null;
  /** Reasoning summaries (Codex `model_reasoning_summary`); null = the model's default (GPT models:
   *  none). Absent from cutex builds that don't expose it (profile-reasoning-summary). */
  modelReasoningSummary?: ReasoningSummaryMode | null;
  /** Codex `tools.update_plan.enabled`: registers the `update_plan` tool (the capsule's 进程); null =
   *  Codex default (off). Absent from cutex builds that don't expose it (profile-update-plan). */
  updatePlanEnabled?: boolean | null;
  /** Codex `web_search`: the built-in web search tool; null = Codex default (cached). Gemini relays
   *  need "disabled" (they refuse built-in tools next to function calls). Absent from cutex builds
   *  that don't expose it (profile-web-search). */
  webSearch?: WebSearchMode | null;
  modelCatalogJson: string | null;
  modelContextWindow: number | null;
  modelAutoCompactTokenLimit: number | null;
  /** profile-model-context-v1 (Native): exclusive with modelAutoCompactTokenLimit (setting one clears the other). */
  modelAutoCompactPercent?: number | null;
  /** profile-model-context-v1 (Native): the one-shot migration marker (read only). */
  modelContextSettingsV1?: boolean;
  providerName: string | null;
  providerBaseUrl: string | null;
  providerEnvKey: string | null;
  providerWireApi: string | null;
  requestMaxRetries: number | null;
  streamMaxRetries: number | null;
  streamIdleTimeoutMs: number | null;
  websocketConnectTimeoutMs: number | null;
  requiresOpenaiAuth: boolean | null;
  supportsWebsockets: boolean | null;
}

/** `reference` / `notApplicable`: Claude rows (the adapter's nominal window; Claude Code decides compaction).
 *  profile-model-context-v1 adds `model` (the row's own setting), `runtimeDefault` and `unsupported`. */
export type ContextSource = "model" | "profile" | "catalog" | "default90Percent" | "runtimeDefault" | "unsupported" | "unknown" | "reference" | "notApplicable" | "preserved" | (string & {});

/** A row's resolved context values with each field's own source (window and compaction are independent). */
export interface ContextEffective {
  contextWindow: number | null;
  contextWindowSource: ContextSource;
  /** Claude: the window is a reference / compaction-calculation window, not server capacity. */
  contextWindowIsReference?: boolean;
  autoCompactTokenLimit: number | null;
  autoCompactTokenLimitSource: ContextSource;
  /** profile-model-context-v1. Null in absolute mode (never derived from two numbers). */
  autoCompactPercent?: number | null;
  autoCompactPercentSource?: ContextSource;
}

/** One layer of a row's context settings (P13 B, docs/model-context-contract.md); a missing / null number = absent. */
export interface ContextValues {
  contextWindow?: number | null;
  autoCompactPercent?: number | null;
  autoCompactTokenLimit?: number | null;
}

/** P13 B: `catalog` = built-in recommendations, `owner` = what the owner set on this model, `preserved` = the old
 *  effective value kept at upgrade where B would have changed it (wins until restored or edited). */
export interface ContextSettingsLayers {
  catalog: ContextValues;
  owner: ContextValues;
  preserved: ContextValues;
}

/** profile-model-context-v1: `reason` is a code (nativeModelContextSettingsV2Required — earlier …V1Required —,
 *  claudeModelContextSettingsV1Required, dshContextSettingsUnsupported, kimiContextSettingsUnsupported) or null. */
export interface ModelContextSupport {
  supported: boolean;
  reason: string | null;
}

export interface CatalogModel extends AliasFields {
  id: string;
  /** cutex profile-model visibility (r300-kit): `hide` = left out of the composer's model menu, still listed and
   *  editable on the Profile page (lib/modelVisibility). Absent on older cutex. */
  visibility?: "list" | "hide";
  /** The owner chose `visibility` (false: the backend default, e.g. non-chat models start hidden). */
  visibilityOwnerSet?: boolean;
  /** Row revision for `expectedRevision`: an opaque 64-character hex string (a stale one answers 409 revision_conflict). */
  revision?: string | null;
  /** Codex `modelSpecialty` (search, image, …) when the provider metadata names one. */
  modelSpecialty?: string | null;
  /** Mock / pre-contract spelling of `visibility: "hide"` (read only). */
  hidden?: boolean;
  /** Actual upstream model for a named configuration; absent/null for ordinary model rows. */
  requestModel?: string | null;
  /** cutex `profile-model-display-names`: this profile's name for the entry (null = none). */
  entryDisplayName?: string | null;
  displayName: string | null;
  contextWindow: number | null;
  maxContextWindow: number | null;
  autoCompactTokenLimit: number | null;
  /** profile-model-context-v1: the row's own auto-compact share (exclusive with autoCompactTokenLimit). */
  autoCompactPercent?: number | null;
  effectiveContextWindowPercent: number | null;
  inputModalities: string[];
  supportedReasoningEfforts: string[];
  defaultReasoningEffort: string | null;
  isDefault: boolean;
  discovered: boolean;
  effective: ContextEffective;
  /** P13 B: the row's layers. Present: the flat numbers above are catalog recommendations, not owner settings. */
  contextSettings?: ContextSettingsLayers;
  /** P13 B: resolved defaults for the labels — `model` as if this row's own setting were cleared (keeps the Profile's),
   *  `profile` as if the Profile's were cleared too. Null numbers = not known (show 默认 without a number). */
  defaultValues?: { model: ContextEffective; profile: ContextEffective };
  /** Claude reference rows: `alias` / `pinned` / `default` / `custom`; absent on Codex rows. */
  kind?: string;
  /** Claude reference rows: false when the model's effort levels are unknown (aliases); true + no levels = it has none. */
  effortSupportKnown?: boolean;
  /** cutex resolved-reasoning-effort: the owner's own level for this model (null = none). */
  modelReasoningEffort?: string | null;
  /** cutex resolved-reasoning-effort: the resolution a new agent on this row gets (read with cutex-client models/modelResolution). */
  reasoningEffort?: unknown;
}

/**
 * Where a profile's model list came from (cutex `/models` → `modelsSource`):
 * `catalog` (editable model catalog), `nativeCache` (cute-codex models_cache.json), `nativeBundled`
 * (the list compiled into cute-codex), `claudeAliases`. Newer cutex adds `native` (the installed
 * cute-codex) and `notInBundled` (cached slugs missing from the compiled list).
 */
export interface ModelsSource {
  kind: "catalog" | "nativeCache" | "nativeBundled" | "claudeReference" | "claudeAliases" | "overlay" | (string & {});
  /** `claudeReference`: the adapter catalog's date. */
  updatedAt?: string | null;
  clientVersion?: string | null;
  fetchedAt?: string | null;
  cliSha256?: string | null;
  native?: { version?: string | null; cliSha256?: string | null } | null;
  notInBundled?: string[] | null;
  /** `overlay` (cutex `profile-catalog-overlay`): the live upstream list the profile's edits apply to; null when unavailable. */
  upstream?: ModelsSource | null;
}

/** cutex `profile-catalog-overlay`: an edited entry whose model (or a configuration's base model) left upstream. */
export interface UnavailableModel {
  id: string;
  requestModel: string | null;
  displayName: string | null;
  entryDisplayName?: string | null;
  reason: "baseModelMissing" | "modelMissing" | (string & {});
}

export interface ProfileModelsView {
  profile: { id: string; name: string };
  catalogSupported: boolean;
  /** Requires both profile-model-variants and a compatible native runtime. */
  modelVariantsSupported?: boolean;
  /** cutex profile-model visibility: this Profile's rows take `visibility` writes (absent on older cutex). */
  modelVisibilitySupported?: boolean;
  /** Older daemons only expose editable catalogs for API-key discovery. */
  discoverySupported?: boolean;
  /** Absent on older cutex. */
  modelsSource?: ModelsSource | null;
  /** Why `models` is empty (e.g. no native cache yet); absent on older cutex. */
  modelsUnavailableReason?: string | null;
  catalogPresent: boolean;
  /** cutex `profile-catalog-overlay`: the list follows upstream (official profiles); edits are kept as this profile's overlay. */
  followsUpstream?: boolean;
  catalogOverlay?: { entries: number; migratedFrom: string | null } | null;
  unavailableModels?: UnavailableModel[];
  selectedModel: string | null;
  /** false: the runtime decides compaction itself (Claude profiles); absent on older cutex. */
  autoCompactApplies?: boolean;
  /** profile-model-context-v1: the selected Native supports the unified settings (Claude: false; see the support). */
  modelContextSettingsV1Supported?: boolean;
  /** profile-model-context-v1: this Profile's migration marker. */
  modelContextSettingsV1?: boolean;
  modelContextSettingsSupport?: ModelContextSupport;
  profileOverrides: { modelContextWindow: number | null; modelAutoCompactTokenLimit: number | null };
  /** P13 B: the Profile controls' default labels — the selected model's `defaultValues.profile` (byModel: every row's). */
  profileDefaultValues?: { selectedModel: string | null; selected: ContextEffective | null; byModel?: Record<string, ContextEffective> };
  discovery: { sourceUrl: string; fetchedAt: string; models: string[] } | null;
  models: CatalogModel[];
  unsupportedModelFields: string[];
  precedence: unknown;
}

export type CatalogModelPatch = Partial<Pick<CatalogModel, "requestModel" | "displayName" | "contextWindow" | "maxContextWindow" | "autoCompactTokenLimit" | "autoCompactPercent" | "effectiveContextWindowPercent" | "inputModalities" | "supportedReasoningEfforts" | "defaultReasoningEffort" | "visibility">> & {
  /** With `visibility`: the row's `revision` (opaque hex string); cutex answers 409 revision_conflict when it is stale. */
  expectedRevision?: string;
  /** P13 B: drop the row's upgrade-preserved window / compaction (the owner's own setting shows again). A separate
   *  request: never together with an edit of the same field (cutex refuses it). */
  restorePreservedContextWindow?: true;
  restorePreservedAutoCompaction?: true;
};

/** cutex resolved-reasoning-effort: Claude `model/list` rows carry the SDK alias resolution (cutex-client models/modelResolution). */
export interface ModelOption extends AliasFields {
  id: string;
  model: string;
  displayName: string;
  description: string;
  efforts: string[];
  defaultEffort: string;
  isDefault: boolean;
  /** cute-codex InputModality tags ("text", "image", …). */
  inputModalities: string[];
  /** The model's Fast service tier id (`priority`) from `serviceTiers`; null / absent = no Fast mode (shared/fastMode). */
  fastTier?: string | null;
  /** The model's tiers above standard (Fast / Ultrafast) from `serviceTiers` (shared/fastMode speedTiersOf); absent on older mains. */
  speedTiers?: import("./fastMode").SpeedTier[];
  /** Hidden from the composer's model menu (listed with `includeHidden`, so a hidden current model is not 「不支持」). */
  hidden?: boolean;
  /** Codex `Model.modelSpecialty` (search, image, …), when the backend fills it: the menu puts it under 专用模型. */
  specialty?: string;
}
