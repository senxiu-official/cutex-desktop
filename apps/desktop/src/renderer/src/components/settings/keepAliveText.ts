// 后台页面保留's words (KeepAliveSettings): fixed keys per class and tier, and the 离开后保留 choices. Non-component file.
import type { MessageKey } from "../../i18n";
import type { KeepClass, KeepTier } from "../../lib/keepAlivePolicy";

const CLASS_KEYS: Record<KeepClass, MessageKey> = {
  native: "shell.keep.class.native", site: "shell.keep.class.site", tab: "shell.keep.class.tab", service: "shell.keep.class.service", preview: "shell.keep.class.preview",
};
const TIER_KEYS: Record<KeepTier, MessageKey> = { save: "shell.keep.save", standard: "shell.keep.standard", loose: "shell.keep.loose" };

export const keepClassKey = (cls: KeepClass): MessageKey => CLASS_KEYS[cls];
export const keepTierKey = (tier: KeepTier): MessageKey => TIER_KEYS[tier];

/** Minutes offered for 离开后保留 (5 min – 24 h) and 不限; a stored value between them is offered too. */
const IDLE_STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 240, 480, 720, 1440];

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
export function idleLabel(min: number | null, t: T): string {
  if (min === null) return t("shell.keep.idleNone");
  return min % 60 === 0 ? t("shell.keep.hours", { n: min / 60 }) : t("shell.keep.minutes", { n: min });
}
export function idleChoices(current: number | null, t: T): { value: string; label: string }[] {
  const steps = current !== null && !IDLE_STEPS.includes(current) ? [...IDLE_STEPS, current].sort((a, b) => a - b) : IDLE_STEPS;
  return [...steps.map((m) => ({ value: String(m), label: idleLabel(m, t) })), { value: "none", label: idleLabel(null, t) }];
}
