// Words of the Services overview that are not components (parts.tsx keeps only components for Fast Refresh).
import type { ServiceView } from "../../../../../shared/ipc";
import type { MessageKey, useI18n } from "../../../i18n";
import { withCode } from "../../../lib/unknownCode";
import { lifecycleState } from "../lifecycle";

type T = ReturnType<typeof useI18n>["t"];

const PURPOSE_WORDS: Record<string, MessageKey> = { foreground: "services.purpose.foreground", background: "services.purpose.background" };
/** The purpose words (前台 / 后台), an unknown value with its code. */
export function purposeWords(t: T, purpose: string): string {
  const key = Object.hasOwn(PURPOSE_WORDS, purpose) ? PURPOSE_WORDS[purpose] : undefined;
  return key ? t(key) : withCode(t, t("services.ov.purpose.other"), purpose);
}

/** 「3 天」 / "3 days": how long, in the largest whole unit. */
export function durationWords(t: T, ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m >= 1440) return t("services.ov.days", { n: Math.floor(m / 1440) });
  if (m >= 60) return t("services.ov.hours", { n: Math.floor(m / 60) });
  return t("services.ov.minutes", { n: Math.max(1, m) });
}

/** 已运行 N (a running process); null otherwise. */
export function uptimeWords(t: T, s: ServiceView, now: number): string | null {
  const started = s.process?.startedAt ? Date.parse(s.process.startedAt) : NaN;
  if (!Number.isFinite(started) || lifecycleState(s) !== "running") return null;
  return t("services.ov.uptime", { time: durationWords(t, now - started) });
}
