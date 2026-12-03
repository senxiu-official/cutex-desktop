// The words of a speed tier (lib/agentSpeed, the composer's speed menu): the desktop's name for the kind, the catalog's
// own name when it differs, the usage multiplier when the backend reports one, and the catalog's description.
import type { SpeedKind, SpeedTier } from "../../../shared/fastMode";
import type { MessageKey } from "../i18n";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function speedName(t: T, kind: SpeedKind | null): string {
  return t(kind ? `speed.${kind}` : "speed.standard");
}

/** The multiplier line: 「用量约为标准的 6 倍」, or that the host does not say. */
export function speedMultiplierText(t: T, tier: SpeedTier | null): string {
  return tier?.usageMultiplier != null ? t("speed.multiplier", { n: +tier.usageMultiplier.toFixed(2) }) : t("speed.multiplierUnknown");
}

export function speedTipLines(t: T, kind: SpeedKind, tier: SpeedTier | null): string[] {
  const name = speedName(t, kind);
  const catalogName = tier?.name && tier.name.toLowerCase() !== name.toLowerCase() ? ` (${tier.name})` : "";
  return [t("speed.markTip", { name: name + catalogName }), speedMultiplierText(t, tier), ...(tier?.description ? [tier.description] : [])];
}
