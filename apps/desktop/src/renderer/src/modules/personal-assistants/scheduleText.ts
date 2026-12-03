// How a 定期任务 reads (the coordination templates and the assistant's own schedules alike): its rule, and a time in
// the host's local time when its offset is known (else this device's, said so).
import type { useI18n, MessageKey } from "../../i18n";
import type { PaRule } from "../../../../shared/personalAssistants";
import { hostWall } from "../../lib/personalAssistants";
import { formatAbsolute } from "../../lib/time";

type T = ReturnType<typeof useI18n>["t"];

export function ruleText(t: T, rule: PaRule | null): string {
  const r = rule;
  if (!r) return t("personal-assistants.templates.rule.unknown");
  if (r.kind === "daily") return t("personal-assistants.templates.rule.daily", { time: r.time });
  if (r.kind === "weekly") return t("personal-assistants.templates.rule.weekly", { weekday: t(`personal-assistants.templates.weekday.${r.weekday}` as MessageKey), time: r.time });
  return t("personal-assistants.templates.rule.interval", { n: r.hours });
}

/** `bare`: no 主机时间 suffix (a list that says it once). */
export function hostTime(t: T, iso: string, offset: number | null, bare = false): string {
  if (offset !== null) {
    const w = hostWall(iso, offset);
    if (w) {
      const at = `${w.date.slice(5)} ${t(`personal-assistants.templates.weekday.${w.weekday}` as MessageKey)} ${w.time}`;
      return bare ? at : t("personal-assistants.templates.atZone", { at, zone: t("personal-assistants.templates.hostTime") });
    }
  }
  const ms = Date.parse(iso);
  return t("personal-assistants.templates.atZone", { at: Number.isFinite(ms) ? formatAbsolute(Math.floor(ms / 1000)) : iso, zone: t("personal-assistants.templates.deviceTime") });
}
